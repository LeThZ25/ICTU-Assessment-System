using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using System.Xml;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace backend_api.Services
{
    /// <summary>
    /// Client for the Module 3 AI Agent (RAG Q&amp;A, rubrics, rubric-based grading, question generation).
    /// These endpoints only exist on Module 3 (Render): there is deliberately NO local fallback, a failure is
    /// reported as an error and never replaced by an invented result.
    /// </summary>
    public interface IModule3Client
    {
        Task<Module3Result> GenerateRubricAsync(JsonObject request, CancellationToken ct = default);
        Task<Module3Result> ValidateRubricAsync(JsonNode rubric, string assessmentContext, CancellationToken ct = default);
        Task<Module3Result> GradeAsync(JsonObject request, CancellationToken ct = default);
        Task<Module3Result> GenerateQuestionMatrixAsync(JsonObject request, CancellationToken ct = default);
        Task<Module3Result> UploadDocumentAsync(string filename, byte[] content, CancellationToken ct = default);
        Task<Module3Result> RagRetrieveAsync(string documentId, string question, int topK = 5, CancellationToken ct = default);
        Task<Module3Result> RagAnswerAsync(string documentId, string question, int topK = 5, CancellationToken ct = default);
    }

    public sealed class Module3Result
    {
        public bool Ok { get; init; }
        public int StatusCode { get; init; }
        public string ErrorCode { get; init; } = string.Empty;
        public string Message { get; init; } = string.Empty;
        public JsonNode? Body { get; init; }

        public static Module3Result Fail(int status, string code, string message) =>
            new() { Ok = false, StatusCode = status, ErrorCode = code, Message = message };
    }

    public class Module3Client : IModule3Client
    {
        private readonly HttpClient _http;
        private readonly ILogger<Module3Client> _log;
        private readonly string _baseUrl;
        private readonly TimeSpan _rubricTimeout;
        private readonly TimeSpan _gradeTimeout;
        private readonly TimeSpan _questionTimeout;
        private readonly TimeSpan _ragTimeout;

        public Module3Client(HttpClient http, IConfiguration configuration, ILogger<Module3Client> log)
        {
            _http = http;
            _log = log;
            // An empty AiService:PrimaryUrl (current appsettings.json) still means the Render deployment.
            var configured = configuration["AiService:PrimaryUrl"];
            _baseUrl = (string.IsNullOrWhiteSpace(configured) ? "https://ictu-ai-module3.onrender.com" : configured).TrimEnd('/');
            _rubricTimeout = Seconds(configuration["AiService:RubricTimeoutSeconds"], 120);
            _gradeTimeout = Seconds(configuration["AiService:GradeTimeoutSeconds"], 90);
            _questionTimeout = Seconds(configuration["AiService:QuestionTimeoutSeconds"], 120);
            _ragTimeout = Seconds(configuration["AiService:RagTimeoutSeconds"], 90);
            // Per-call timeouts are enforced with CancellationTokenSource; Render free instances can cold-start slowly.
            _http.Timeout = System.Threading.Timeout.InfiniteTimeSpan;
        }

        private static TimeSpan Seconds(string? raw, int fallback) =>
            TimeSpan.FromSeconds(int.TryParse(raw, out var s) && s > 0 ? s : fallback);

        public Task<Module3Result> GenerateRubricAsync(JsonObject request, CancellationToken ct = default) =>
            PostJsonAsync("/api/rubrics/generate", request, _rubricTimeout, ct);

        public Task<Module3Result> ValidateRubricAsync(JsonNode rubric, string assessmentContext, CancellationToken ct = default) =>
            PostJsonAsync("/api/rubrics/validate",
                new JsonObject { ["rubric"] = rubric.DeepClone(), ["assessment_context"] = assessmentContext },
                TimeSpan.FromSeconds(30), ct);

        public Task<Module3Result> GradeAsync(JsonObject request, CancellationToken ct = default) =>
            PostJsonAsync("/api/grading/grade", request, _gradeTimeout, ct);

        public Task<Module3Result> GenerateQuestionMatrixAsync(JsonObject request, CancellationToken ct = default) =>
            PostJsonAsync("/api/questions/generate-matrix", request, _questionTimeout, ct);

        public async Task<Module3Result> UploadDocumentAsync(string filename, byte[] content, CancellationToken ct = default)
        {
            using var form = new MultipartFormDataContent();
            var byteContent = new ByteArrayContent(content);
            var ext = Path.GetExtension(filename).ToLowerInvariant();
            byteContent.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue(
                ext == ".docx"
                    ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    : "application/pdf");
            form.Add(byteContent, "file", filename);
            return await SendAsync(token => _http.PostAsync($"{_baseUrl}/api/documents/upload", form, token),
                "/api/documents/upload", TimeSpan.FromSeconds(120), ct);
        }

        public Task<Module3Result> RagRetrieveAsync(string documentId, string question, int topK = 5, CancellationToken ct = default) =>
            PostJsonAsync("/api/rag/retrieve",
                new JsonObject { ["document_id"] = documentId, ["question"] = question, ["top_k"] = topK },
                _ragTimeout, ct);

        public Task<Module3Result> RagAnswerAsync(string documentId, string question, int topK = 5, CancellationToken ct = default) =>
            PostJsonAsync("/api/rag/answer",
                new JsonObject { ["document_id"] = documentId, ["question"] = question, ["top_k"] = topK },
                _ragTimeout, ct);

        private async Task<Module3Result> PostJsonAsync(string path, JsonNode body, TimeSpan timeout, CancellationToken ct)
        {
            using var content = JsonContent.Create(body);
            return await SendAsync(token => _http.PostAsync($"{_baseUrl}{path}", content, token), path, timeout, ct);
        }

        private async Task<Module3Result> SendAsync(Func<CancellationToken, Task<HttpResponseMessage>> send, string path,
            TimeSpan timeout, CancellationToken callerToken)
        {
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(callerToken);
            cts.CancelAfter(timeout);
            try
            {
                using var response = await send(cts.Token);
                var raw = await response.Content.ReadAsStringAsync(cts.Token);
                JsonNode? body = null;
                try { body = string.IsNullOrWhiteSpace(raw) ? null : JsonNode.Parse(raw); } catch (JsonException) { }

                if (response.IsSuccessStatusCode)
                    return new Module3Result { Ok = true, StatusCode = (int)response.StatusCode, Body = body };

                // Module 3 error envelope: {"error": {"code": "...", "message": "..."}}
                var code = Module3Payloads.Str(body?["error"]?["code"]) ?? $"HTTP_{(int)response.StatusCode}";
                var message = Module3Payloads.Str(body?["error"]?["message"]) ?? "Dịch vụ AI trả về lỗi.";
                _log.LogWarning("Module 3 {Path} failed: {Status} {Code}", path, (int)response.StatusCode, code);
                return new Module3Result
                {
                    Ok = false, StatusCode = (int)response.StatusCode, ErrorCode = code, Message = message, Body = body
                };
            }
            catch (OperationCanceledException) when (!callerToken.IsCancellationRequested)
            {
                _log.LogWarning("Module 3 {Path} timed out", path);
                return Module3Result.Fail(504, "AI_TIMEOUT",
                    "Dịch vụ AI phản hồi quá lâu (máy chủ Render có thể đang khởi động). Vui lòng thử lại sau ít phút.");
            }
            catch (HttpRequestException ex)
            {
                _log.LogWarning("Module 3 {Path} unreachable: {Message}", path, ex.Message);
                return Module3Result.Fail(503, "AI_UNAVAILABLE", "Không kết nối được dịch vụ AI (Module 3).");
            }
        }
    }

    /// <summary>Helpers to build Module 3 payloads from backend entities.</summary>
    public static class Module3Payloads
    {
        public static JsonObject CourseContext(Models.Subject subject) => new()
        {
            ["course_code"] = string.IsNullOrWhiteSpace(subject.Code) ? null : Trim(subject.Code, 32),
            ["course_name"] = Trim(string.IsNullOrWhiteSpace(subject.Name) ? subject.Code : subject.Name, 200),
            ["chapters"] = new JsonArray(),
            ["clos"] = new JsonArray(),
            ["language"] = "vi"
        };

        /// <summary>Module 3 document ids are UUIDs; legacy short ids from the fallback engine are skipped.</summary>
        public static List<string> AiDocumentIds(IEnumerable<Models.AcademicDocument> docs) =>
            docs.Select(d => d.AiDocId).Where(id => Guid.TryParse(id, out _)).Distinct().Take(5).ToList();

        public static string Trim(string value, int max) => value.Length <= max ? value : value[..max];

        /// <summary>String value of a JSON node, or null when missing / not a string.</summary>
        public static string? Str(JsonNode? node) =>
            node is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;

        public static double? Num(JsonNode? node) =>
            node is JsonValue v && v.TryGetValue<double>(out var d) && double.IsFinite(d) ? d : null;

        /// <summary>submission_ref must match ^[A-Za-z0-9._-]{1,64}$ and must not contain the student name.</summary>
        public static string SubmissionRef(string prefix, int id) => $"{prefix}-{id}";

        /// <summary>True when a document has raw PDF/DOCX bytes on disk or extracted text that can be packaged as DOCX.</summary>
        public static bool CanUploadToModule3(Models.AcademicDocument doc)
        {
            var ext = Path.GetExtension(doc.Filename).ToLowerInvariant();
            if ((ext == ".pdf" || ext == ".docx") && !string.IsNullOrWhiteSpace(doc.FilePath) && File.Exists(doc.FilePath))
                return true;
            return !string.IsNullOrWhiteSpace(doc.ExtractedContentText);
        }

        /// <summary>Uploads (or re-uploads when forceReupload is true) a document to Module 3 and updates doc.AiDocId.</summary>
        /// <summary>
        /// Strips cover/Table-of-Contents lines and section numbering (e.g. "4.2.1", "Bài 8") and samples
        /// substantive explanatory paragraphs evenly across the textbook so the LLM generates self-contained
        /// domain knowledge questions instead of unanswerable "What is in section 4.2.1?" TOC questions.
        /// </summary>
        public static string SelectSubstantiveBodyText(string rawText, int maxChars, string? focusHint = null)
        {
            if (string.IsNullOrWhiteSpace(rawText))
                return string.Empty;

            // Preserve short documents (e.g. brief notes or smoke-test fixtures) after basic section-label cleanup.
            if (rawText.Length <= 1500)
                return rawText.Length > maxChars ? rawText[..maxChars] : rawText;

            var tocDotsRx = new System.Text.RegularExpressions.Regex(@"(\.{3,}|(\.\s){3,}|-{4,})\s*\d*\s*$");
            var tocHeaderRx = new System.Text.RegularExpressions.Regex(@"^\s*(MỤC\s+LỤC|TABLE\s+OF\s+CONTENTS|LỜI\s+NÓI\s+ĐẦU|LỜI\s+MỞ\s+ĐẦU|DANH\s+MỤC\s+HÌNH|DANH\s+MỤC\s+BẢNG)\b", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
            var outlineLineRx = new System.Text.RegularExpressions.Regex(@"^\s*(Bài|Chương|Phần|Mục|Chapter|Section|Lesson)?\s*\d+(\.\d+)*[\.\:\-\)]?\s+[^\.\?\!;]{1,85}(\s+trang\s*\d+|\s+\d{1,4})?\s*$", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
            var leadingSecNumRx = new System.Text.RegularExpressions.Regex(@"^\s*((Bài|Chương|Phần|Mục|Chapter|Section|Lesson)\s+\d+(\.\d+)*[\.\:\-\s]+|\d+\.\d+(\.\d+)*[\.\:\-\)\s]+)", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
            var inlineSubSecRx = new System.Text.RegularExpressions.Regex(@"\b(mục|phần|bài|chương)\s+\d+(\.\d+)*\b", System.Text.RegularExpressions.RegexOptions.IgnoreCase);

            var cleanLines = new List<string>();
            foreach (var rawLine in rawText.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n'))
            {
                var line = rawLine.Trim();
                if (line.Length < 3)
                {
                    cleanLines.Add(string.Empty);
                    continue;
                }
                if (tocDotsRx.IsMatch(line) || tocHeaderRx.IsMatch(line) || outlineLineRx.IsMatch(line))
                    continue;
                // Skip pure page-number lines
                if (int.TryParse(line, out _))
                    continue;

                line = leadingSecNumRx.Replace(line, string.Empty).Trim();
                line = inlineSubSecRx.Replace(line, "nội dung này").Trim();
                if (line.Length >= 4)
                    cleanLines.Add(line);
            }

            // Group consecutive non-empty lines into substantive paragraphs; keep paragraphs with real explanatory prose/code.
            var paragraphs = new List<string>();
            var sb = new StringBuilder();
            void FlushParagraph()
            {
                if (sb.Length == 0) return;
                var p = sb.ToString().Trim();
                sb.Clear();
                // Substantive paragraph: at least 90 chars and contains sentence/code structure (not a list of titles).
                if (p.Length >= 90 && (p.Contains('.') || p.Contains(';') || p.Contains(':') || p.Contains('(') || p.Contains('=')))
                    paragraphs.Add(p);
            }

            foreach (var l in cleanLines)
            {
                if (string.IsNullOrEmpty(l))
                {
                    FlushParagraph();
                }
                else
                {
                    if (sb.Length > 0) sb.Append(' ');
                    sb.Append(l);
                    if (sb.Length >= 750) FlushParagraph();
                }
            }
            FlushParagraph();

            if (paragraphs.Count == 0)
            {
                var fallback = string.Join("\n", cleanLines.Where(x => !string.IsNullOrEmpty(x)));
                if (string.IsNullOrWhiteSpace(fallback)) fallback = rawText;
                return fallback.Length > maxChars ? fallback[..maxChars] : fallback;
            }

            var totalLen = paragraphs.Sum(p => p.Length + 2);
            if (totalLen <= maxChars)
                return string.Join("\n\n", paragraphs);

            var keywords = (focusHint ?? string.Empty)
                .Split(new[] { ' ', ',', ';', '.', ':', '-', '/', '(', ')' }, StringSplitOptions.RemoveEmptyEntries)
                .Select(w => w.Trim().ToLowerInvariant())
                .Where(w => w.Length >= 2)
                .Distinct()
                .ToArray();

            // Sample evenly across the body of the textbook (skipping very early front-matter if book has many paragraphs)
            int startIdx = paragraphs.Count > 12 ? Math.Min(3, paragraphs.Count / 10) : 0;
            var bodyPool = paragraphs.Skip(startIdx).ToList();
            var selectedIndices = new HashSet<int>();
            var chosen = new List<(int idx, string text)>();
            int currentChars = 0;

            if (keywords.Length > 0)
            {
                foreach (var match in bodyPool
                    .Select((p, i) => (p, i, score: keywords.Count(k => p.Contains(k, StringComparison.OrdinalIgnoreCase))))
                    .Where(x => x.score > 0)
                    .OrderByDescending(x => x.score)
                    .ThenBy(x => x.i))
                {
                    if (currentChars + match.p.Length > maxChars * 2 / 3) break;
                    if (selectedIndices.Add(match.i))
                    {
                        chosen.Add((match.i, match.p));
                        currentChars += match.p.Length + 2;
                    }
                }
            }

            // Fill remaining budget evenly across the entire textbook so questions cover diverse lessons/topics
            int targetSlices = Math.Max(8, (maxChars - currentChars) / 500);
            double stride = Math.Max(1.0, (double)bodyPool.Count / targetSlices);
            for (double pos = 0; pos < bodyPool.Count && currentChars < maxChars; pos += stride)
            {
                int idx = Math.Min(bodyPool.Count - 1, (int)Math.Round(pos));
                if (selectedIndices.Add(idx))
                {
                    var p = bodyPool[idx];
                    if (currentChars + p.Length > maxChars && chosen.Count > 0) break;
                    chosen.Add((idx, p));
                    currentChars += p.Length + 2;
                }
            }

            return string.Join("\n\n", chosen.OrderBy(x => x.idx).Select(x => x.text));
        }

        public static async Task<Module3Result?> TryUploadAcademicDocumentAsync(
            Models.AcademicDocument doc, IModule3Client module3, bool forceReupload = false, CancellationToken ct = default, string? focusHint = null)
        {
            if (!forceReupload && Guid.TryParse(doc.AiDocId, out _))
                return null;

            var ext = Path.GetExtension(doc.Filename).ToLowerInvariant();
            var hasRawFile = (ext == ".pdf" || ext == ".docx") && !string.IsNullOrWhiteSpace(doc.FilePath) && File.Exists(doc.FilePath);
            var hasExtractedText = !string.IsNullOrWhiteSpace(doc.ExtractedContentText);

            // Fast & reliable path: strip Table of Contents / section numbers and sample substantive body chapters
            // up to 12,000 chars packaged as OOXML .docx so Render indexes real textbook knowledge in ~2-4s.
            if (hasExtractedText)
            {
                var trimmedText = SelectSubstantiveBodyText(doc.ExtractedContentText!, 12_000, focusHint);
                var docxBytes = BuildMinimalDocxFromText(trimmedText);
                var fastUp = await module3.UploadDocumentAsync("document.docx", docxBytes, ct);
                var fastId = Str(fastUp.Body?["document_id"]);
                if (fastUp.Ok && Guid.TryParse(fastId, out _))
                {
                    doc.AiDocId = fastId!;
                    doc.ChunksCount = (int)(Num(fastUp.Body?["chunks"]) ?? doc.ChunksCount);
                    return fastUp;
                }

                // Retry once with a smaller 6,000-char payload after brief backoff if Gemini Embedding hit HTTP 429.
                if (fastUp.StatusCode == 429 || fastUp.Message.Contains("429", StringComparison.OrdinalIgnoreCase))
                {
                    await Task.Delay(2500, ct);
                    var compactText = SelectSubstantiveBodyText(doc.ExtractedContentText!, 6_000, focusHint);
                    fastUp = await module3.UploadDocumentAsync("document.docx", BuildMinimalDocxFromText(compactText), ct);
                    fastId = Str(fastUp.Body?["document_id"]);
                    if (fastUp.Ok && Guid.TryParse(fastId, out _))
                    {
                        doc.AiDocId = fastId!;
                        doc.ChunksCount = (int)(Num(fastUp.Body?["chunks"]) ?? doc.ChunksCount);
                        return fastUp;
                    }
                    return fastUp;
                }

                if (!hasRawFile)
                    return fastUp;
            }

            if (!hasRawFile)
            {
                return Module3Result.Fail(422, "FILE_MISSING_ON_SERVER",
                    $"Tệp '{doc.Filename}' đã bị mất khỏi ổ đĩa máy chủ (tải lên trước khi cấu hình lưu trữ bền vững). Vui lòng vào mục 'Đề cương & Bài giảng' bấm Xóa rồi tải lại tệp này.");
            }

            var rawBytes = await File.ReadAllBytesAsync(doc.FilePath!, ct);
            var safeExt = ext == ".docx" ? ".docx" : ".pdf";
            var up = await module3.UploadDocumentAsync($"document{safeExt}", rawBytes, ct);
            var newId = Str(up.Body?["document_id"]);
            if (up.Ok && Guid.TryParse(newId, out _))
            {
                doc.AiDocId = newId!;
                doc.ChunksCount = (int)(Num(up.Body?["chunks"]) ?? doc.ChunksCount);
                return up;
            }

            if (string.Equals(up.ErrorCode, "NO_EXTRACTABLE_TEXT", StringComparison.OrdinalIgnoreCase) || !hasExtractedText)
            {
                return Module3Result.Fail(422, "SCANNED_PDF_NO_TEXT",
                    $"Tệp '{doc.Filename}' không có lớp văn bản chữ (ví dụ PDF scan từ ảnh chụp sách) nên không thể trích xuất chữ. Vui lòng dùng tệp PDF có lớp chữ (bôi đen copy được), DOCX hoặc TXT.");
            }
            return up;
        }

        /// <summary>Builds a valid minimal OOXML .docx archive in memory from plain UTF-8 text.</summary>
        public static byte[] BuildMinimalDocxFromText(string text)
        {
            const string wNs = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
            using var ms = new MemoryStream();
            using (var zip = new ZipArchive(ms, ZipArchiveMode.Create, leaveOpen: true))
            {
                var ctEntry = zip.CreateEntry("[Content_Types].xml", CompressionLevel.Fastest);
                using (var s = ctEntry.Open())
                using (var w = new StreamWriter(s, new UTF8Encoding(false)))
                {
                    w.Write("""<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>""");
                }

                var relsEntry = zip.CreateEntry("_rels/.rels", CompressionLevel.Fastest);
                using (var s = relsEntry.Open())
                using (var w = new StreamWriter(s, new UTF8Encoding(false)))
                {
                    w.Write("""<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>""");
                }

                var docEntry = zip.CreateEntry("word/document.xml", CompressionLevel.Fastest);
                using (var s = docEntry.Open())
                using (var xw = XmlWriter.Create(s, new XmlWriterSettings { Encoding = new UTF8Encoding(false), Indent = false }))
                {
                    xw.WriteStartDocument(true);
                    xw.WriteStartElement("w", "document", wNs);
                    xw.WriteStartElement("w", "body", wNs);

                    var normalized = (text ?? string.Empty).Replace("\r\n", "\n").Replace('\r', '\n');
                    foreach (var rawLine in normalized.Split('\n'))
                    {
                        var cleanLine = StripInvalidXmlChars(rawLine);
                        xw.WriteStartElement("w", "p", wNs);
                        if (!string.IsNullOrWhiteSpace(cleanLine))
                        {
                            xw.WriteStartElement("w", "r", wNs);
                            xw.WriteStartElement("w", "t", wNs);
                            xw.WriteAttributeString("xml", "space", null, "preserve");
                            xw.WriteString(cleanLine);
                            xw.WriteEndElement(); // w:t
                            xw.WriteEndElement(); // w:r
                        }
                        xw.WriteEndElement(); // w:p
                    }

                    xw.WriteEndElement(); // w:body
                    xw.WriteEndElement(); // w:document
                    xw.WriteEndDocument();
                }
            }
            return ms.ToArray();
        }

        private static string StripInvalidXmlChars(string input)
        {
            if (string.IsNullOrEmpty(input)) return string.Empty;
            var sb = new StringBuilder(input.Length);
            foreach (var ch in input)
            {
                if (XmlConvert.IsXmlChar(ch))
                    sb.Append(ch);
            }
            return sb.ToString();
        }
    }
}
