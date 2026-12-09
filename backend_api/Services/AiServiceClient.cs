using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.Extensions.Configuration;

namespace backend_api.Services
{
    public interface IAiServiceClient
    {
        Task<AiUploadResult?> UploadDocumentAsync(string filename, Stream stream);
        Task<AiGenerateResult?> GenerateQuestionsAsync(string subject, string? docId, int numMcq, int numEssay, string difficulty, string? topicFocus = null, string? cloDistribution = null);
        Task<AiGradeResult?> GradeSubmissionAsync(string questionText, string keyPoints, string studentAnswer, string subject);
        Task<string?> OralChatAsync(string studentId, int examId, string message, string context, string currentQuestion = "");
    }

    public class AiServiceClient : IAiServiceClient
    {
        private readonly HttpClient _http;
        private readonly string _primaryUrl;
        private readonly string _fallbackUrl;
        private readonly string? _evaluationDocumentId;

        public AiServiceClient(HttpClient http, IConfiguration configuration)
        {
            _http = http;
            var configuredPrimary = configuration["AiService:PrimaryUrl"];
            _primaryUrl = (string.IsNullOrWhiteSpace(configuredPrimary) ? "https://ictu-ai-module3.onrender.com" : configuredPrimary).TrimEnd('/');
            _fallbackUrl = (configuration["AiService:LocalFallbackUrl"] ?? "http://127.0.0.1:8000").TrimEnd('/');
            _evaluationDocumentId = configuration["AiService:PrimaryEvaluationDocumentId"]?.Trim();
            var timeoutSeconds = int.TryParse(configuration["AiService:TimeoutSeconds"], out int t) && t > 0 ? t : 20;
            _http.Timeout = TimeSpan.FromSeconds(timeoutSeconds);
        }

        public async Task<AiUploadResult?> UploadDocumentAsync(string filename, Stream stream)
        {
            // Read stream into memory byte array so we can reuse stream if fallback is needed
            byte[] fileBytes;
            using (var ms = new MemoryStream())
            {
                await stream.CopyToAsync(ms);
                fileBytes = ms.ToArray();
            }

            // 1. Try Primary Engine (Remote Qwen + ChromaDB Vector Engine)
            if (!string.IsNullOrEmpty(_primaryUrl) && (filename.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase) || filename.EndsWith(".docx", StringComparison.OrdinalIgnoreCase)))
            {
                try
                {
                    using var content = new MultipartFormDataContent();
                    using var byteContent = new ByteArrayContent(fileBytes);
                    content.Add(byteContent, "file", filename);

                    using var cts = new System.Threading.CancellationTokenSource(TimeSpan.FromSeconds(12));
                    using var response = await _http.PostAsync($"{_primaryUrl}/api/documents/upload", content, cts.Token);
                    if (response.IsSuccessStatusCode)
                    {
                        var docJson = await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken: cts.Token);
                        string? docId = docJson.TryGetProperty("document_id", out var idElem) ? idElem.GetString() : null;
                        if (!Guid.TryParse(docId, out _))
                            throw new JsonException("AI upload response does not contain a valid document ID.");
                        int chunks = docJson.TryGetProperty("chunks", out var chElem) ? chElem.GetInt32() : 1;
                        int pages = docJson.TryGetProperty("pages", out var pElem) ? pElem.GetInt32() : 1;

                        return new AiUploadResult
                        {
                            Success = true,
                            Document_Id = docId,
                            Filename = filename,
                            Chunks_Count = chunks,
                            Word_Count = pages * 350,
                            Preview = $"Tài liệu đã được phân tích véc-tơ và nạp vào ChromaDB (Tổng: {chunks} chunks)."
                        };
                    }
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"[AiServiceClient] Primary AI Upload unavailable ({ex.Message}). Auto-routing to Local Engine...");
                }
            }

            if (string.IsNullOrEmpty(_fallbackUrl)) return null;
            try
            {
                using var content = new MultipartFormDataContent();
                using var byteContent = new ByteArrayContent(fileBytes);
                content.Add(byteContent, "file", filename);

                using var response = await _http.PostAsync($"{_fallbackUrl}/api/ai/upload-document", content);
                if (response.IsSuccessStatusCode)
                {
                    var uploaded = await response.Content.ReadFromJsonAsync<AiUploadResult>();
                    return uploaded is { Success: true } && !string.IsNullOrWhiteSpace(uploaded.Document_Id) ? uploaded : null;
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[AiServiceClient] Fallback Upload error: {ex.Message}");
            }

            return null;
        }

        public async Task<AiGenerateResult?> GenerateQuestionsAsync(string subject, string? docId, int numMcq, int numEssay, string difficulty, string? topicFocus = null, string? cloDistribution = null)
        {
            var questions = new List<AiGeneratedQuestion>();
            var primaryDocument = Guid.TryParse(docId, out _);
            // The documented primary route supports document-based multiple choice.
            // The local API accepts topic/CLO constraints and supports both formats.
            if (numMcq > 0 && primaryDocument && !string.IsNullOrEmpty(_primaryUrl) &&
                string.IsNullOrWhiteSpace(topicFocus) && string.IsNullOrWhiteSpace(cloDistribution))
            {
                try
                {
                    var payload = new
                    {
                        document_id = docId,
                        number_of_questions = numMcq,
                        difficulty = difficulty.ToLowerInvariant(),
                        question_type = "multiple_choice"
                    };
                    using var response = await _http.PostAsJsonAsync($"{_primaryUrl}/api/questions/generate", payload);
                    if (response.IsSuccessStatusCode)
                    {
                        var json = await response.Content.ReadFromJsonAsync<JsonElement>();
                        if (json.TryGetProperty("questions", out var items) && items.ValueKind == JsonValueKind.Array)
                        {
                            foreach (var item in items.EnumerateArray())
                            {
                                if (item.ValueKind != JsonValueKind.Object || !item.TryGetProperty("options", out var options) ||
                                    options.ValueKind != JsonValueKind.Array)
                                    continue;
                                var choices = options.EnumerateArray().Select(option =>
                                    option.ValueKind == JsonValueKind.String ? option.GetString()?.Trim() : null).ToArray();
                                if (choices.Length != 4) continue;
                                var correct = ReadString(item, "correct_answer")?.Trim();
                                var matches = choices.Select((choice, index) => (choice, index))
                                    .Where(entry => string.Equals(entry.choice, correct, StringComparison.OrdinalIgnoreCase)).ToArray();
                                if (matches.Length == 1 && correct?.ToUpperInvariant() is not ("A" or "B" or "C" or "D") &&
                                    !string.IsNullOrWhiteSpace(correct))
                                    correct = ((char)('A' + matches[0].index)).ToString();

                                var question = new AiGeneratedQuestion
                                {
                                    Type = "mcq",
                                    Question = ReadString(item, "question") ?? "",
                                    Option_A = choices[0],
                                    Option_B = choices[1],
                                    Option_C = choices[2],
                                    Option_D = choices[3],
                                    Correct_Option = correct,
                                    Explanation = ReadString(item, "expected_answer"),
                                    Difficulty = difficulty,
                                    Clo_Code = ReadString(item, "clo_code") ?? "CLO1",
                                    Bloom_Level = ReadString(item, "bloom_level") ?? "Thông hiểu",
                                    Source = "primary"
                                };
                                if (HasRequiredFields(question) &&
                                    !questions.Any(q => string.Equals(q.Question.Trim(), question.Question.Trim(), StringComparison.OrdinalIgnoreCase)))
                                    questions.Add(question);
                                if (questions.Count == numMcq) break;
                            }
                        }
                    }
                }
                catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException or JsonException or InvalidOperationException)
                {
                    Console.WriteLine($"[AiServiceClient] Primary question generation unavailable ({ex.GetType().Name}).");
                }
            }

            // Document identifiers are scoped to the service that issued them.
            if (!primaryDocument && !string.IsNullOrEmpty(_fallbackUrl) && (numMcq > 0 || numEssay > 0))
            {
                try
                {
                    using var response = await _http.PostAsJsonAsync($"{_fallbackUrl}/api/ai/generate-questions", new
                    {
                        subject,
                        document_id = docId,
                        num_mcq = numMcq,
                        num_essay = numEssay,
                        difficulty,
                        topic_focus = topicFocus,
                        clo_distribution = cloDistribution
                    });
                    if (response.IsSuccessStatusCode &&
                        await response.Content.ReadFromJsonAsync<AiGenerateResult>() is { Success: true, Questions: not null } result)
                    {
                        foreach (var question in result.Questions.Where(HasRequiredFields))
                        {
                            question.Source = question.Source switch
                            {
                                "ai" => "local_ai",
                                "bank" or "heuristic" => "local_template",
                                _ => "local_service"
                            };
                            questions.Add(question);
                        }
                    }
                }
                catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException or JsonException or InvalidOperationException)
                {
                    Console.WriteLine($"[AiServiceClient] Local question generation unavailable ({ex.GetType().Name}).");
                }
            }

            return questions.Count == 0 ? null : new AiGenerateResult
            {
                Success = true,
                Subject = subject,
                Total_Questions = questions.Count,
                Questions = questions
            };
        }

        private static string? ReadString(JsonElement element, string name) =>
            element.ValueKind == JsonValueKind.Object && element.TryGetProperty(name, out var value) &&
            value.ValueKind == JsonValueKind.String ? value.GetString() : null;

        internal static bool HasRequiredFields(AiGeneratedQuestion? question)
        {
            if (question == null || string.IsNullOrWhiteSpace(question.Question) || question.Question.Length > 10000)
                return false;
            if (question.Type == "essay") return !string.IsNullOrWhiteSpace(question.Key_Points);
            if (question.Type != "mcq") return false;

            var options = new[] { question.Option_A, question.Option_B, question.Option_C, question.Option_D };
            return options.All(option => !string.IsNullOrWhiteSpace(option) && option.Length <= 2000) &&
                   options.Select(option => option!.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).Count() == 4 &&
                   new[] { "A", "B", "C", "D" }.Contains(question.Correct_Option?.Trim().ToUpperInvariant());
        }

        public async Task<AiGradeResult?> GradeSubmissionAsync(string questionText, string keyPoints, string studentAnswer, string subject)
        {
            // 1. Try Primary Engine (Remote Module 3: POST /api/evaluations/evaluate)
            if (!string.IsNullOrEmpty(_primaryUrl) && Guid.TryParse(_evaluationDocumentId, out _))
            {
                try
                {
                    var evalPayload = new
                    {
                        document_id = _evaluationDocumentId,
                        question = questionText,
                        student_answer = studentAnswer,
                        expected_answer = string.IsNullOrWhiteSpace(keyPoints) ? "Nội dung chuẩn theo giáo trình" : keyPoints,
                        max_score = 10.0
                    };

                    using var cts = new System.Threading.CancellationTokenSource(TimeSpan.FromSeconds(15));
                    using var response = await _http.PostAsJsonAsync($"{_primaryUrl}/api/evaluations/evaluate", evalPayload, cts.Token);
                    if (response.IsSuccessStatusCode)
                    {
                        var json = await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken: cts.Token);
                        // Missing or malformed scores must not become an invented 7.5/10.
                        if (json.ValueKind != JsonValueKind.Object ||
                            !json.TryGetProperty("score", out var sElem) ||
                            sElem.ValueKind != JsonValueKind.Number ||
                            !sElem.TryGetDouble(out var score) ||
                            !double.IsFinite(score) || score < 0 || score > 10)
                            throw new JsonException("AI evaluation response does not contain a valid score.");
                        string feedback = json.TryGetProperty("feedback", out var fElem) ? fElem.GetString() ?? "AI đã ghi nhận bài làm." : "AI đã ghi nhận bài làm.";

                        return new AiGradeResult
                        {
                            Success = true,
                            Score = Math.Round(score, 1),
                            Ai_Feedback = feedback,
                            Analysis = ReadString(json, "analysis") ?? "",
                            Source = "primary"
                        };
                    }
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"[AiServiceClient] Primary Grade error ({ex.Message}). Auto-routing to Local Engine...");
                }
            }

            if (string.IsNullOrEmpty(_fallbackUrl)) return null;
            try
            {
                var payload = new
                {
                    question_text = questionText,
                    key_points = keyPoints,
                    student_answer = studentAnswer,
                    subject = subject
                };
                using var cts = new System.Threading.CancellationTokenSource(TimeSpan.FromSeconds(15));
                using var response = await _http.PostAsJsonAsync($"{_fallbackUrl}/api/ai/grade-submission", payload, cts.Token);
                if (response.IsSuccessStatusCode)
                {
                    var json = await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken: cts.Token);
                    if (json.ValueKind == JsonValueKind.Object && json.TryGetProperty("score", out var scoreElement) &&
                        scoreElement.ValueKind == JsonValueKind.Number && scoreElement.TryGetDouble(out var score) &&
                        double.IsFinite(score) && score >= 0 && score <= 10)
                    {
                        var grade = json.Deserialize<AiGradeResult>(new JsonSerializerOptions(JsonSerializerDefaults.Web));
                        if (grade is { Success: true } && grade.Source is not ("heuristic" or "unavailable"))
                            return grade;
                    }
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[AiServiceClient] Fallback GradeSubmission error: {ex.Message}");
            }
            return null;
        }

        public async Task<string?> OralChatAsync(string studentId, int examId, string message, string context, string currentQuestion = "")
        {
            if (string.IsNullOrEmpty(_fallbackUrl)) return null;
            try
            {
                var payload = new
                {
                    student_id = studentId,
                    exam_id = examId,
                    user_message = message,
                    current_question = currentQuestion,
                    context = context
                };
                using var response = await _http.PostAsJsonAsync($"{_fallbackUrl}/api/ai/chat-oral-exam", payload);
                if (response.IsSuccessStatusCode)
                {
                    var res = await response.Content.ReadFromJsonAsync<JsonElement>();
                    if (res.TryGetProperty("reply", out var replyElem))
                    {
                        return replyElem.GetString();
                    }
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[AiServiceClient] Fallback OralChat error: {ex.Message}");
            }
            return null;
        }
    }

    public class AiUploadResult
    {
        public bool Success { get; set; }
        public string Document_Id { get; set; } = string.Empty;
        public string Filename { get; set; } = string.Empty;
        public int Chunks_Count { get; set; }
        public int Word_Count { get; set; }
        public string Preview { get; set; } = string.Empty;
    }

    public class AiGenerateResult
    {
        public bool Success { get; set; }
        public string Subject { get; set; } = string.Empty;
        public int Total_Questions { get; set; }
        public List<AiGeneratedQuestion> Questions { get; set; } = new();
    }

    public class AiGeneratedQuestion
    {
        public string? Source { get; set; }
        public string Type { get; set; } = "mcq";
        public string Question { get; set; } = string.Empty;
        public string? Option_A { get; set; }
        public string? Option_B { get; set; }
        public string? Option_C { get; set; }
        public string? Option_D { get; set; }
        public string? Correct_Option { get; set; }
        public string? Explanation { get; set; }
        public string? Key_Points { get; set; }
        public string? Starter_Code { get; set; }
        public string? Test_Cases { get; set; }
        public string? Programming_Language { get; set; } = "sql";
        public string Difficulty { get; set; } = "Medium";
        public string Clo_Code { get; set; } = "CLO1";
        public string Bloom_Level { get; set; } = "Thông hiểu";
        // UI helpers: editable option list and barem text (mapped back to Option_A..D / Key_Points on approval).
        public List<string>? Options { get; set; }
        public string? Rubric { get; set; }
        /// <summary>false when generated from course information only (no reference document): review carefully.</summary>
        public bool? Grounded { get; set; }
    }

    public class AiGradeResult
    {
        public string? Source { get; set; }
        public bool Success { get; set; }
        public double Score { get; set; }
        public string Ai_Feedback { get; set; } = string.Empty;
        public string Analysis { get; set; } = string.Empty;
        public Dictionary<string, double>? Rubric { get; set; }
    }
}
