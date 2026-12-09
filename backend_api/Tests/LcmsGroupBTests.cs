using System.IO.Compression;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using backend_api.Controllers;
using backend_api.Data;
using backend_api.Models;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using UglyToad.PdfPig.Content;
using UglyToad.PdfPig.Core;
using UglyToad.PdfPig.Fonts.Standard14Fonts;
using UglyToad.PdfPig.Writer;

internal static class LcmsGroupBTests
{
    public static async Task RunAsync(Action<bool, string> check)
    {
        var root = Path.Combine(Path.GetTempPath(), "ictu-group-b-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            var passage = "Transactions guarantee atomicity when recording database changes.\n" +
                "Indexing speeds up queries by reducing the number of records scanned.";
            var rubricText =
                "Transactions guarantee atomicity when recording database changes. A transaction groups several related updates into one operation. " +
                "If one update fails, the database must roll back the entire group to preserve consistency. " +
                "For example, transferring money updates both account balances, so both updates must succeed together." +
                "\n\n" +
                "Indexing speeds up queries by reducing the number of records scanned. An index keeps searchable references to rows and helps locate matching records efficiently. " +
                "A database can use an index on a frequently filtered column instead of reading every row. " +
                "Indexes must also be maintained when records change, so choosing them involves balancing read speed with write overhead.";
            var docx = CreateOfficeFile("word/document.xml",
                "<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body><w:p><w:r><w:t>" +
                passage.Replace("&", "&amp;") + "</w:t></w:r></w:p></w:body></w:document>");
            var pptx = CreateOfficeFile("ppt/slides/slide1.xml",
                "<p:sld xmlns:p=\"http://schemas.openxmlformats.org/presentationml/2006/main\" xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\"><p:cSld><p:spTree><a:p><a:r><a:t>" +
                passage + "</a:t></a:r></a:p></p:spTree></p:cSld></p:sld>");
            var pdfBuilder = new PdfDocumentBuilder();
            var font = pdfBuilder.AddStandard14Font(Standard14Font.Helvetica);
            pdfBuilder.AddPage(PageSize.A4).AddText("Transactions guarantee atomicity in a database.", 12, new PdfPoint(40, 720), font);
            var pdf = pdfBuilder.Build();

            await CheckExtraction("sample.txt", Encoding.UTF8.GetBytes(passage), "Transactions", check);
            await CheckExtraction("sample.docx", docx, "Transactions", check);
            await CheckExtraction("sample.pptx", pptx, "Transactions", check);
            await CheckExtraction("sample.pdf", pdf, "Transactions", check);

            using var connection = new SqliteConnection("Data Source=:memory:");
            connection.Open();
            var options = new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(connection).Options;
            await using var db = new ApplicationDbContext(options);
            await db.Database.EnsureCreatedAsync();
            db.CourseClasses.Add(new CourseClass
            {
                Id = 190, SubjectId = 1, ClassCode = "GROUPB.01", ClassName = "Group B",
                LecturerEmail = "lecturer@ictu.edu.vn"
            });
            db.InClassAssessments.Add(new InClassAssessment { Id = 190, SubjectId = 1, Title = "Rubric exam" });
            await db.SaveChangesAsync();

            using var cache = new MemoryCache(new MemoryCacheOptions());
            var controller = new LecturerController(db, null!, null!)
            {
                ControllerContext = new ControllerContext
                {
                    HttpContext = new DefaultHttpContext
                    {
                        User = new ClaimsPrincipal(new ClaimsIdentity(
                            [new Claim(ClaimTypes.Email, "lecturer@ictu.edu.vn"), new Claim(ClaimTypes.Role, "Lecturer")], "test"))
                    }
                }
            };
            var env = new SmokeEnvironment("Development") { ContentRootPath = root };
            var upload = ParseOk(await controller.UploadSubjectDocument(1, UploadFile("source.txt", Encoding.UTF8.GetBytes(rubricText)), env));
            var documentId = upload.GetProperty("document").GetProperty("Id").GetInt32();
            check(upload.GetProperty("document").GetProperty("ExtractStatus").GetString() == "Extracted" &&
                (await db.Documents.FindAsync(documentId))!.ExtractedContentText!.Contains("Indexing"),
                "B1: document upload persists extracted text");

            var invalid = ParseOk(await controller.UploadSubjectDocument(1, UploadFile("bad.docx", [1, 2, 3]), env));
            var invalidId = invalid.GetProperty("document").GetProperty("Id").GetInt32();
            check(invalid.GetProperty("document").GetProperty("ExtractStatus").GetString() == "Failed" &&
                (await db.Documents.FindAsync(invalidId))!.ExtractedContentText == null,
                "B1: corrupt document is not marked extracted");
            var invalidPdf = ParseOk(await controller.UploadSubjectDocument(1, UploadFile("bad.pdf", [1, 2, 3]), env));
            check(invalidPdf.GetProperty("document").GetProperty("ExtractStatus").GetString() == "Failed",
                "B1: invalid PDF cannot generate a false extracted result");

            var request = new GenerateRubricDto
            {
                SubjectId = 1, DocumentId = documentId, InClassAssessmentId = 190,
                Criteria = [new() { Title = "Transactions", Points = 6 }, new() { Title = "Indexing", Points = 4 }]
            };
            check(await controller.GenerateRubricQuestions(new GenerateRubricDto
            {
                SubjectId = 1, DocumentId = invalidId, InClassAssessmentId = 190,
                Criteria = [new() { Title = "Transactions", Points = 10 }]
            }, cache) is ObjectResult { StatusCode: 409 },
                "B2: failed extraction blocks rubric generation");
            var headingUpload = ParseOk(await controller.UploadSubjectDocument(1,
                UploadFile("headings.txt", Encoding.UTF8.GetBytes("Unit 6: Model architecture.\nOverview of machine learning.")), env));
            check(await controller.GenerateRubricQuestions(new GenerateRubricDto
            {
                SubjectId = 1,
                DocumentId = headingUpload.GetProperty("document").GetProperty("Id").GetInt32(),
                InClassAssessmentId = 190,
                Criteria = [new() { Title = "Knowledge", Points = 10 }]
            }, cache) is ObjectResult { StatusCode: 409 },
                "B2: slide headings alone cannot generate a rubric question");
            check(await controller.GenerateRubricQuestions(new GenerateRubricDto
            {
                SubjectId = 1, DocumentId = documentId, InClassAssessmentId = 190,
                Criteria = [new() { Title = "Duplicate", Points = 6 }, new() { Title = "Duplicate", Points = 4 }]
            }, cache) is BadRequestObjectResult,
                "B2: duplicate rubric criteria rejected");

            var draft = ParseOk(await controller.GenerateRubricQuestions(request, cache));
            var draftId = draft.GetProperty("draftId").GetString()!;
            var questions = draft.GetProperty("questions");
            check(draft.GetProperty("generationMethod").GetString() == "DocumentExcerpt" &&
                questions.GetArrayLength() == 2 &&
                questions[0].GetProperty("QuestionText").GetString()!.Contains("atomicity") &&
                questions[1].GetProperty("QuestionText").GetString()!.Contains("scanned") &&
                questions[0].GetProperty("QuestionText").GetString()!.Contains("Ngữ liệu tham chiếu") &&
                questions[0].GetProperty("Rubric").GetString()!.Contains("6 điểm") &&
                questions[1].GetProperty("Rubric").GetString()!.Contains("4 điểm") &&
                questions[0].GetProperty("Type").GetString() == "essay",
                "B2: grounded draft questions include relevant passages and scoring guides");

            check(await controller.ApproveRubricDraft(new ApproveRubricDraftDto
            {
                DraftId = draftId,
                Questions = [new() { CriterionTitle = "Transactions", Points = 9, Type = "essay", QuestionText = "Wrong score" },
                    new() { CriterionTitle = "Indexing", Points = 4, Type = "essay", QuestionText = "Index question" }]
            }, cache) is BadRequestObjectResult && !await db.RubricCriteria.AnyAsync(),
                "B3: altered rubric points cannot create partial records");
            check(await controller.ApproveRubricDraft(new ApproveRubricDraftDto
            {
                DraftId = draftId,
                Questions = [new() { CriterionTitle = "Transactions", Points = 6, Type = "mcq", QuestionText = "No answer options" },
                    new() { CriterionTitle = "Indexing", Points = 4, Type = "essay", QuestionText = "Index question" }]
            }, cache) is BadRequestObjectResult && !await db.Questions.AnyAsync(q => q.RubricCriterionId != null),
                "B3: malformed multiple-choice question cannot be approved");

            // Simulate a process restart: a new EF context and an empty cache must
            // still be able to approve a previously generated draft.
            await using var restartedDb = new ApplicationDbContext(options);
            using var restartedCache = new MemoryCache(new MemoryCacheOptions());
            var restartedController = new LecturerController(restartedDb, null!, null!)
            {
                ControllerContext = new ControllerContext
                {
                    HttpContext = new DefaultHttpContext
                    {
                        User = new ClaimsPrincipal(new ClaimsIdentity(
                            [new Claim(ClaimTypes.Email, "lecturer@ictu.edu.vn"),
                             new Claim(ClaimTypes.Role, "Lecturer")], "test"))
                    }
                }
            };
            check(await restartedController.ApproveRubricDraft(new ApproveRubricDraftDto
            {
                DraftId = draftId,
                Questions =
                [
                    new() { CriterionTitle = "Transactions", Points = 6, Type = "essay",
                        CloCode = "CLO3", QuestionText = "Explain atomic transactions.",
                        Rubric = questions[0].GetProperty("Rubric").GetString()! },
                    new() { CriterionTitle = "Indexing", Points = 4, Type = "essay",
                        CloCode = "CLO4", QuestionText = "Explain index scans.",
                        Rubric = questions[1].GetProperty("Rubric").GetString()! }
                ]
            }, restartedCache) is OkObjectResult,
                "B3: persisted rubric draft approved with empty cache and fresh DbContext");
            check(await db.RubricCriteria.CountAsync(r => r.InClassAssessmentId == 190) == 2 &&
                await db.Questions.CountAsync(q => q.InClassAssessmentId == 190 && q.IsApproved) == 2 &&
                (await db.RubricCriteria.Where(r => r.InClassAssessmentId == 190).OrderBy(r => r.SortOrder)
                    .Select(r => r.Points).ToListAsync()).SequenceEqual([6d, 4d]),
                "B3: rubric criteria and questions persist together with correct order and points");
            check((await db.Questions.Where(q => q.InClassAssessmentId == 190)
                    .OrderBy(q => q.RubricCriterionId).Select(q => q.CloCode).ToListAsync())
                    .SequenceEqual(["CLO3", "CLO4"]),
                "B3: edited CLO3 and CLO4 are preserved on approved questions");
            check((await db.Questions.Where(q => q.InClassAssessmentId == 190)
                    .OrderBy(q => q.RubricCriterionId).Select(q => q.KeyPoints).ToListAsync())
                    .All(r => !string.IsNullOrWhiteSpace(r) && r.Contains("Hướng dẫn chấm")),
                "B3: scoring guides survive approval and are saved with each essay question");
            check(await controller.ApproveRubricDraft(new ApproveRubricDraftDto { DraftId = draftId }, cache) is NotFoundObjectResult,
                "B3: approved draft cannot be committed twice");

            controller.ControllerContext.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity(
                [new Claim(ClaimTypes.Email, "other@ictu.edu.vn"), new Claim(ClaimTypes.Role, "Lecturer")], "test"));
            check(await controller.GenerateRubricQuestions(request, cache) is ForbidResult,
                "B3: another lecturer cannot generate rubric for this subject");
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    private static async Task CheckExtraction(string name, byte[] bytes, string expected, Action<bool, string> check)
    {
        var path = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N") + Path.GetExtension(name));
        try
        {
            await File.WriteAllBytesAsync(path, bytes);
            check((await backend_api.Services.AcademicDocumentTextExtractor.ReadAsync(path)).Contains(expected),
                $"B1: actual text extracted from {Path.GetExtension(name)}");
        }
        finally { File.Delete(path); }
    }

    private static IFormFile UploadFile(string name, byte[] content) =>
        new FormFile(new MemoryStream(content), 0, content.Length, "file", name);

    private static JsonElement ParseOk(IActionResult response) => response is OkObjectResult ok
        ? JsonSerializer.SerializeToElement(ok.Value)
        : throw new InvalidOperationException($"Expected OK but got {response.GetType().Name}");

    private static byte[] CreateOfficeFile(string entryName, string xml)
    {
        using var stream = new MemoryStream();
        using (var archive = new ZipArchive(stream, ZipArchiveMode.Create, leaveOpen: true))
        {
            using var writer = new StreamWriter(archive.CreateEntry(entryName).Open(), Encoding.UTF8);
            writer.Write(xml);
        }
        return stream.ToArray();
    }
}
