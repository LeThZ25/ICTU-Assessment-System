using System.Security.Claims;
using System.IO.Compression;
using System.Net;
using System.Text;
using System.Text.Json;
using backend_api.Controllers;
using backend_api.Data;
using backend_api.Hubs;
using backend_api.Models;
using backend_api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;

static void Check(bool condition, string description)
{
    if (!condition) throw new InvalidOperationException($"FAIL: {description}");
    Console.WriteLine($"PASS: {description}");
}

await ReportRegressionTests.RunAsync(Check);
if (args.SequenceEqual(new[] { "--report-rubric-regression" }))
{
    await RubricSnapshotTests.RunAsync(Check);
    return;
}

static string SerializeOk(IActionResult result)
{
    if (result is not OkObjectResult ok) throw new InvalidOperationException($"Expected 200 OK; got {result.GetType().Name}");
    return JsonSerializer.Serialize(ok.Value);
}

static bool HasIndex(SqliteConnection connection, string indexName)
{
    using var cmd = connection.CreateCommand();
    cmd.CommandText = "SELECT count(*) FROM sqlite_master WHERE type = 'index' AND name = $name";
    cmd.Parameters.AddWithValue("$name", indexName);
    return Convert.ToInt64(cmd.ExecuteScalar()) == 1;
}

static bool HasStatus(IActionResult result, int code) => result switch
{
    ObjectResult o => o.StatusCode == code,
    ForbidResult => code == 403,
    _ => false
};

static ClaimsPrincipal LoginAs(string role, string identityClaim, string identityValue) =>
    new(new ClaimsIdentity([new Claim(ClaimTypes.Role, role), new Claim(identityClaim, identityValue)], "test"));

static async Task CheckSourceError(string path, string code, string description)
{
    try
    {
        await CodeSubmissionTextExtractor.ReadAsync(path);
        throw new InvalidOperationException($"FAIL: {description} (unexpected success)");
    }
    catch (CodeSourceException exception)
    {
        Check(exception.Code == code, description);
    }
}

static bool RequiresRole(Type type, string role) =>
    type.GetCustomAttributes(typeof(AuthorizeAttribute), inherit: true)
        .Cast<AuthorizeAttribute>().Any(a =>
            (a.Roles ?? "").Split(',', StringSplitOptions.TrimEntries).Contains(role));

// Guard MVC and SignalR route metadata: direct controller tests do not run middleware.
AdminBootstrapTests.Run(Check);
QuestionDuplicateTests.Run(Check);
Check(RequiresRole(typeof(LecturerController), "Lecturer"), "lecturer routes require lecturer authorization");
Check(RequiresRole(typeof(StudentController), "Student"), "student routes require student authorization");
Check(RequiresRole(typeof(AdminController), "Admin"), "admin routes require administrator authorization");
await ExamOtpLifecycleTests.RunAsync(Check);
SqliteMaintenanceTests.Run(Check);
Check(RequiresRole(typeof(AntiCheatController), "Student"), "anti-cheat reports require student authorization");
Check(typeof(ExamHub).GetCustomAttributes(typeof(AuthorizeAttribute), inherit: true).Length > 0,
    "SignalR exam hub requires authenticated user");
Check(typeof(ExamHub).GetMethod(nameof(ExamHub.JoinLecturerMonitor))!
    .GetCustomAttributes(typeof(AuthorizeAttribute), inherit: true).Cast<AuthorizeAttribute>()
    .Any(a => a.Roles == "Lecturer"), "lecturer monitoring SignalR method requires lecturer role");
Check(typeof(ExamHub).GetMethod(nameof(ExamHub.JoinExamRoom))!
    .GetCustomAttributes(typeof(AuthorizeAttribute), inherit: true).Cast<AuthorizeAttribute>()
    .Any(a => a.Roles == "Student"), "exam room SignalR method requires student role");
Check(typeof(AuthController).GetMethod(nameof(AuthController.Session))!
    .GetCustomAttributes(typeof(AuthorizeAttribute), inherit: true).Length > 0,
    "session information endpoint requires authentication");

// EF's fresh database path, including data-access behavior of lecturer endpoints.
using (var connection = new SqliteConnection("Data Source=:memory:"))
{
    connection.Open();
    var options = new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(connection).Options;
    using var db = new ApplicationDbContext(options);
    db.Database.EnsureCreated();
    SqlitePerformanceIndexes.EnsureCreated(connection);
    SqlitePerformanceIndexes.EnsureCreated(connection);
    SqliteSchemaVersioning.EnsureCurrent(connection);
    SqliteSchemaVersioning.EnsureCurrent(connection);
    using (var verifyMigration = connection.CreateCommand())
    {
        verifyMigration.CommandText = $"SELECT COUNT(*) FROM SchemaMigrations WHERE Version = {SqliteSchemaVersioning.CurrentVersion}";
        Check(Convert.ToInt32(verifyMigration.ExecuteScalar()) == 1,
            "SQLite schema baseline migration is versioned and idempotent");
    }

    // Development demo sign-in must never be exposed to a deployed or remote client.
    var authHttpContext = new DefaultHttpContext();
    authHttpContext.Connection.RemoteIpAddress = IPAddress.Loopback;
    var productionAuth = new AuthController(db, new SmokeEnvironment("Production"))
    {
        ControllerContext = new ControllerContext { HttpContext = authHttpContext }
    };
    Check(HasStatus(await productionAuth.Login(new LoginRequestDto { Email = "gv@ictu.edu.vn" }), 403),
        "demo identity login is blocked in production even from localhost");
    Check(productionAuth.SsoMock(new SsoMockDto { Provider = "Google" }).Result is NotFoundResult,
        "mock SSO endpoint is disabled in production");
    Check(productionAuth.GetSampleAccounts() is NotFoundResult,
        "sample accounts endpoint is disabled in production");
    var missingSsoSettings = new ConfigurationBuilder().Build();
    Check(HasStatus(productionAuth.StartSso("google", missingSsoSettings), 503),
        "SSO login fails safely when provider configuration is missing");
    var invalidGoogleSettings = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
    {
        ["Authentication:Google:ClientId"] = "invalid-client-id",
        ["Authentication:Google:ClientSecret"] = "test-only-secret"
    }).Build();
    Check(HasStatus(productionAuth.StartSso("google", invalidGoogleSettings), 503),
        "SSO login rejects malformed Google OAuth client IDs");
    var validGoogleSettings = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
    {
        ["Authentication:Google:ClientId"] = "123456-testclient.apps.googleusercontent.com",
        ["Authentication:Google:ClientSecret"] = "test-only-secret"
    }).Build();
    Check(productionAuth.StartSso("google", validGoogleSettings) is ChallengeResult,
        "SSO login accepts a valid Google OAuth client ID format");
    authHttpContext.Request.QueryString = new QueryString("?portal=lecturer&email=gv_nguyenvana%40ictu.edu.vn");
    var lecturerChallenge = productionAuth.StartSso("google", validGoogleSettings) as ChallengeResult;
    Check(lecturerChallenge?.Properties?.RedirectUri == "/index.html?signedIn=google" &&
        lecturerChallenge.Properties.GetParameter<string>("login_hint") == "gv_nguyenvana@ictu.edu.vn",
        "Saved Google accounts start a normal SSO challenge with an email hint and a fixed callback destination");
    authHttpContext.Request.QueryString = QueryString.Empty;
    var invalidMicrosoftSettings = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
    {
        ["Authentication:Microsoft:TenantId"] = Guid.NewGuid().ToString(),
        ["Authentication:Microsoft:ClientId"] = "invalid-client-id",
        ["Authentication:Microsoft:ClientSecret"] = "test-only-secret"
    }).Build();
    Check(HasStatus(productionAuth.StartSso("microsoft", invalidMicrosoftSettings), 503),
        "SSO login rejects malformed Microsoft OAuth client IDs");
    Check(productionAuth.StartSso("invalid", missingSsoSettings) is NotFoundResult,
        "unrecognized identity provider is not accepted");
    var devAuth = new AuthController(db, new SmokeEnvironment("Development"))
    {
        ControllerContext = new ControllerContext { HttpContext = authHttpContext }
    };
    authHttpContext.Connection.RemoteIpAddress = IPAddress.Parse("203.0.113.55");
    Check(HasStatus(await devAuth.Login(new LoginRequestDto { Email = "gv@ictu.edu.vn" }), 403),
        "remote client cannot use development demo login");

    Check(HasIndex(connection, "IX_CourseClasses_LecturerEmail_SubjectId"), "lecturer lookup index on new SQLite DB");
    Check(HasIndex(connection, "IX_ExamSessions_ExamId_Status"), "submission-report index on new SQLite DB");
    Check(HasIndex(connection, "IX_CodeSubmissions_ExamRoomSessionId_StudentCode_Status"), "LCMS grading index on new SQLite DB");

    db.CourseClasses.AddRange(
        new CourseClass { Id = 101, SubjectId = 1, ClassCode = "TEST.01", ClassName = "Owned class", LecturerEmail = "Lecturer@ictu.edu.vn" },
        new CourseClass { Id = 102, SubjectId = 2, ClassCode = "TEST.02", ClassName = "Other class", LecturerEmail = "other@ictu.edu.vn" });
    db.ClassEnrollments.Add(new ClassEnrollment { CourseClassId = 101, StudentCode = "SV001", StudentName = "Student one" });
    db.SaveChanges();

    var controller = new LecturerController(db, null!, null!)
    {
        ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(new ClaimsIdentity(
                [new Claim(ClaimTypes.Email, "LECTURER@ICTU.EDU.VN"), new Claim(ClaimTypes.Role, "Lecturer")],
                "test"))
            }
        }
    };

    var subjects = SerializeOk(await controller.GetSubjects());
    Check(subjects.Contains("\"Id\":1") && !subjects.Contains("\"Id\":2"), "lecturer subjects are scoped by login email");

    Check(await controller.CreateClass(new CreateCourseClassDto { ClassCode = "NEW.01", ClassName = "New group", SubjectName = "New subject", Semester = "Học kỳ 3" }) is OkObjectResult,
        "lecturer creates a new subject and class by entering subject name");
    var namedClass = await db.CourseClasses.Include(c => c.Subject).SingleAsync(c => c.ClassCode == "NEW.01");
    Check(namedClass.Subject!.Name == "New subject" && namedClass.LecturerEmail == "LECTURER@ICTU.EDU.VN", "new subject is assigned to authenticated lecturer");
    Check(await controller.CreateClass(new CreateCourseClassDto { ClassCode = "NEW.02", ClassName = "Another group", SubjectName = "New subject" }) is OkObjectResult
        && await db.Subjects.CountAsync(s => s.Name == "New subject") == 1, "owned subject name is reused");
    Check(await controller.CreateClass(new CreateCourseClassDto { ClassCode = "NEW.03", ClassName = "Invalid", SubjectName = "Other", Semester = "Học kỳ 4" }) is BadRequestObjectResult,
        "class creation rejects invalid semester");
    Check(await controller.CreateClass(new CreateCourseClassDto { ClassCode = "NEW.04", ClassName = "Unauthorized", SubjectId = 2 }) is ForbidResult,
        "existing subject ID cannot bypass lecturer scope");

    db.CourseClasses.RemoveRange(await db.CourseClasses.Where(c => c.ClassCode.StartsWith("NEW.")).ToListAsync());
    db.Subjects.Remove(namedClass.Subject!);
    await db.SaveChangesAsync();

    var matrixAi = new ExamTestAiClient
    {
        GenerateResult = new AiGenerateResult
        {
            Success = true,
            Questions =
            [
                new AiGeneratedQuestion { Type = "mcq", Question = "Valid AI question", Option_A = "A1", Option_B = "B1", Option_C = "C1", Option_D = "D1", Correct_Option = "C" },
                new AiGeneratedQuestion { Type = "mcq", Question = "Missing options" },
                new AiGeneratedQuestion { Type = "essay", Question = "Missing grading rubric" }
            ]
        }
    };
    var matrixController = new LecturerController(db, matrixAi, null!) { ControllerContext = controller.ControllerContext };
    using var matrixJson = JsonDocument.Parse(SerializeOk(await matrixController.GenerateQuestions(new GenerateMatrixDto
    {
        SubjectId = 1, NumMcq = 2, NumEssay = 1, NumCode = 0
    })));
    var matrixQuestions = matrixJson.RootElement.GetProperty("Questions").EnumerateArray().ToArray();
    var matrixMcq = matrixQuestions.Where(q => q.GetProperty("Type").GetString() == "mcq").ToArray();
    var matrixEssay = matrixQuestions.Where(q => q.GetProperty("Type").GetString() == "essay").ToArray();
    Check(matrixQuestions.Length == 3 && matrixMcq.Length == 2 && matrixEssay.Length == 1,
        "CLO matrix preserves requested question type counts when AI returns incomplete data");
    Check(matrixMcq.All(q => new[] { "Option_A", "Option_B", "Option_C", "Option_D" }
        .All(option => !string.IsNullOrWhiteSpace(q.GetProperty(option).GetString()))
        && new[] { "A", "B", "C", "D" }.Contains(q.GetProperty("Correct_Option").GetString())),
        "CLO matrix returns four options and a valid answer key for each MCQ");
    Check(matrixMcq.Any(q => q.GetProperty("Question").GetString() == "Valid AI question")
        && !string.IsNullOrWhiteSpace(matrixEssay[0].GetProperty("Key_Points").GetString()),
        "CLO matrix preserves complete AI questions and supplies a grading rubric for essays");
    Check(matrixEssay[0].GetProperty("Source").GetString() == "lcms_template",
        "CLO matrix labels locally supplied templates");
    Check(await matrixController.GenerateQuestions(new GenerateMatrixDto
        { SubjectId = 1, AiDocId = Guid.NewGuid().ToString() }) is NotFoundObjectResult,
        "CLO matrix refuses document references outside the subject");
    Check(await matrixController.ApproveQuestions(new ApproveQuestionsDto
        { SubjectId = 1, Questions = [new AiGeneratedQuestion { Question = "Missing options" }] }) is BadRequestObjectResult,
        "AI approval refuses incomplete drafts before creating bank questions");

    var classes = SerializeOk(await controller.GetClasses(null));
    Check(classes.Contains("TEST.01") && !classes.Contains("TEST.02"), "lecturer classes are scoped, case-insensitively");

    var detail = SerializeOk(await controller.GetClassDetails(101));
    Check(detail.Contains("SV001"), "class details load enrollments with split query");
    Check(await controller.GetClassDetails(102) is NotFoundObjectResult, "class details do not expose another lecturer's class");

    var bank = SerializeOk(await controller.GetQuestionBankGrouped());
    Check(bank.Contains("CS301") && !bank.Contains("AI402"), "grouped question bank is lecturer-scoped");

    var schedule = SerializeOk(await controller.GetTeachingSchedule());
    Check(schedule.Contains("TEST.01") && !schedule.Contains("TEST.02"), "schedule loads owned classes with split query");

    // Full in-memory LCMS actions: real SQLite relations and persistence, no local production database.
    db.ClassEnrollments.Add(new ClassEnrollment { CourseClassId = 102, StudentCode = "SV002", StudentName = "Student two" });
    db.Exams.AddRange(
        new Exam { Id = 1001, SubjectId = 1, CourseClassId = 101, Title = "ACTIVE.101", IsActive = true },
        new Exam { Id = 1002, SubjectId = 2, CourseClassId = 102, Title = "ACTIVE.102", IsActive = true });
    db.HomeAssignments.Add(new HomeAssignment
    {
        Id = 1501, SubjectId = 1, CourseClassId = 101, Title = "Database homework",
        IsActive = true, DeadlineUtc = DateTime.UtcNow.AddDays(3), PassThreshold = 60, MaxRetakeCount = 1
    });
    db.InClassAssessments.Add(new InClassAssessment { Id = 1601, SubjectId = 1, Title = "Coding exercise" });
    db.ExamRoomSessions.Add(new ExamRoomSession
    {
        Id = 1701, CourseClassId = 101, InClassAssessmentId = 1601,
        SessionOtp = "123456", OtpExpiresAtUtc = DateTime.UtcNow.AddHours(1), Status = "Closed",
        GradingSnapshotJson = JsonSerializer.Serialize(new { Title = "Coding exercise", Guide = "Explain the solution.", HasGuide = true })
    });
    db.CodeSubmissions.Add(new CodeSubmission
    {
        Id = 1801, ExamRoomSessionId = 1701, StudentCode = "SV001",
        OriginalFileName = "answer.cs", StoredPath = "nonexistent-test-source.cs", Status = "PendingGrading"
    });
    db.Documents.Add(new AcademicDocument
    {
        Id = 1901, SubjectId = 1, Filename = "rubric-source.txt",
        FileType = "txt", ExtractStatus = "Extracted", ExtractedContentText = "SQL transactions"
    });
    db.SaveChanges();

    var rooms = SerializeOk(await controller.ListExamRoomSessions());
    Check(rooms.Contains("\"Id\":1701") && rooms.Contains("\"SubmissionCount\":1"),
        "lecturer room list exposes owned LCMS session with submitted code count");
    var codeList = SerializeOk(await controller.ListCodeSubmissions(1701));
    Check(codeList.Contains("\"gradingMode\":\"preliminary\""), "WEB05 frozen guide permits preliminary feedback only");
    Check(codeList.Contains("\"Id\":1801") && codeList.Contains("\"StudentCode\":\"SV001\""),
        "lecturer can list submissions in an owned LCMS room");
    var subjectDocuments = SerializeOk(await controller.GetSubjectDocuments(1));
    Check(subjectDocuments.Contains("rubric-source.txt") && subjectDocuments.Contains("Extracted"),
        "lecturer document list uses persisted extraction status");
    Check(HasStatus(await matrixController.IndexSubjectDocumentForAi(1, 99999), 404),
        "AI document indexing rejects an unknown document");
    Check(HasStatus(await matrixController.IndexSubjectDocumentForAi(2, 1901), 403),
        "AI document indexing rejects a lecturer outside the subject scope");
    Check(HasStatus(await matrixController.IndexSubjectDocumentForAi(1, 1901), 503),
        "AI indexing reports unavailable service without inventing a document ID");
    matrixAi.UploadResult = new AiUploadResult
    {
        Success = true, Document_Id = "a1b2c3d4", Chunks_Count = 2, Word_Count = 2
    };
    Check(HasStatus(await matrixController.IndexSubjectDocumentForAi(1, 1901), 200) &&
        db.Documents.Single(d => d.Id == 1901).AiDocId == "a1b2c3d4" &&
        matrixAi.UploadedText == "SQL transactions", "AI indexing persists the real extracted text and returned document ID");
    var uploadCount = matrixAi.UploadCount;
    Check(HasStatus(await matrixController.IndexSubjectDocumentForAi(1, 1901), 200) &&
        matrixAi.UploadCount == uploadCount, "AI document indexing reuses the previously saved ID");
    Check(SerializeOk(await matrixController.GetSubjectDocuments(1)).Contains("a1b2c3d4"),
        "lecturer document list exposes the saved AI document ID");

    var generatedMcq = new AiGeneratedQuestion
    {
        Type = "mcq", Source = "local_ai", Clo_Code = "CLO2", Question = "Which ACID property protects atomic changes?",
        Option_A = "Availability", Option_B = "Durability", Option_C = "Atomicity", Option_D = "Latency",
        Correct_Option = "C"
    };
    var generatedEssay = new AiGeneratedQuestion
    {
        Type = "essay", Source = "local_ai", Clo_Code = "CLO2", Question = "Explain transaction isolation.",
        Key_Points = "Definition of isolation (5 points), practical example (5 points)."
    };
    matrixAi.GenerateResult = new AiGenerateResult
    {
        Success = true, Questions = [generatedMcq, generatedEssay,
            new AiGeneratedQuestion { Type = "mcq", Source = "local_template", Clo_Code = "CLO2",
                Question = "Template should be rejected", Option_A = "A", Option_B = "B",
                Option_C = "C", Option_D = "D", Correct_Option = "A" }]
    };
    using var documentMatrix = JsonDocument.Parse(SerializeOk(await matrixController.GenerateQuestions(new GenerateMatrixDto
    {
        SubjectId = 1, AiDocId = "a1b2c3d4", NumMcq = 1, NumEssay = 1, CloDistribution = "CLO2"
    })));
    var documentQuestions = documentMatrix.RootElement.GetProperty("Questions").EnumerateArray().ToArray();
    Check(documentQuestions.Length == 2 && documentQuestions.All(q => q.GetProperty("Source").GetString() == "local_ai") &&
        documentQuestions.Any(q => q.GetProperty("Type").GetString() == "mcq" &&
            q.GetProperty("Correct_Option").GetString() == "C") &&
        documentQuestions.Any(q => q.GetProperty("Type").GetString() == "essay" &&
            !string.IsNullOrWhiteSpace(q.GetProperty("Key_Points").GetString())),
        "document CLO matrix returns AI-only MCQ with an answer and essay with a rubric");
    Check(HasStatus(await matrixController.ApproveQuestions(new ApproveQuestionsDto
    {
        SubjectId = 1, Questions = [generatedMcq, generatedEssay]
    }), 200), "lecturer approves complete AI questions into the bank");
    var approvedAiIds = db.Questions.Where(q => q.SubjectId == 1 &&
        (q.QuestionText == generatedMcq.Question || q.QuestionText == generatedEssay.Question))
        .Select(q => q.Id).ToList();
    Check(approvedAiIds.Count == 2 && db.Questions.Where(q => approvedAiIds.Contains(q.Id)).All(q => q.IsApproved),
        "AI-approved MCQ and essay persist as approved bank questions");
    Check(HasStatus(await matrixController.CreateExam(new CreateExamDto
    {
        SubjectId = 1, CourseClassId = 101, Title = "AI document CLO assessment",
        QuestionIds = approvedAiIds
    }), 200), "lecturer creates an assessment using both approved AI questions");
    using (var reopenedDb = new ApplicationDbContext(options))
        Check(reopenedDb.Exams.Any(e => e.Title == "AI document CLO assessment") &&
            reopenedDb.Documents.Any(d => d.Id == 1901 && d.AiDocId == "a1b2c3d4"),
            "AI document index and created assessment survive a fresh database context");
    var documentStub = new Module3QuestionStub();
    var indexedDocument = await db.Documents.FindAsync(1901);
    var originalDocId = indexedDocument!.AiDocId;
    var originalExtractedText = indexedDocument.ExtractedContentText;
    indexedDocument.AiDocId = Guid.NewGuid().ToString();
    indexedDocument.ExtractedContentText = string.Join(" ", Enumerable.Repeat("Trong ngôn ngữ C, vòng lặp for thực hiện các câu lệnh theo điều kiện và bước tăng của biến đếm.", 30));
    await db.SaveChangesAsync();
    var failedDocumentResult = await matrixController.GenerateQuestions(new GenerateMatrixDto
    { SubjectId = 1, DocumentIds = [1901], NumMcq = 10 }, documentStub);
    Check(HasStatus(failedDocumentResult, 503) && JsonSerializer.Serialize(((ObjectResult)failedDocumentResult).Value).Contains("RATE_LIMIT"),
        "document generation reports Module 3 failure without substituting unrelated templates");
    Check(documentStub.Requests.Count == 2 && documentStub.Requests[1]["document_ids"]!.AsArray().Count == 0 &&
        documentStub.Requests[1]["course_context"]!["chapters"]!.AsArray().Any(c => c!.ToString().StartsWith("Nội dung tài liệu:")) &&
        documentStub.Requests.All(r => r["course_context"]!["chapters"]!.AsArray().All(c => c!.ToString().Length <= 200)),
        "indexed document failure retries with actual bounded document excerpts");
    Check(HasStatus(await matrixController.GenerateQuestions(new GenerateMatrixDto
    { SubjectId = 1, DocumentIds = [1901, int.MaxValue], NumMcq = 1 }, documentStub), 404),
        "document generation rejects missing or out-of-subject document IDs");
    documentStub.Respond = _ => new Module3Result { Ok = true, StatusCode = 200,
        Body = System.Text.Json.Nodes.JsonNode.Parse("{\"questions\":[{\"type\":\"multiple_choice\",\"question\":\"Trong C, vòng lặp nào kiểm tra điều kiện trước mỗi lần chạy?\",\"options\":[\"while\",\"do while\",\"goto\",\"return\"],\"correct_answer\":\"A\",\"expected_answer\":\"while kiểm tra điều kiện trước thân vòng lặp.\"}]}") };
    using var groundedMatrix = JsonDocument.Parse(SerializeOk(await matrixController.GenerateQuestions(new GenerateMatrixDto
    { SubjectId = 1, DocumentIds = [1901], NumMcq = 1 }, documentStub)));
    Check(groundedMatrix.RootElement.GetProperty("Source").GetString() == "module3_documents" &&
        groundedMatrix.RootElement.GetProperty("Questions").GetArrayLength() == 1,
        "valid Module 3 document question is returned with document source");
    var recoveryStub = new Module3QuestionStub();
    var responseIndex = 0;
    recoveryStub.Respond = _ => ++responseIndex switch
    {
        2 => Module3Result.Fail(502, "QUESTION_GENERATION_INVALID_RESPONSE", "Invalid model output"),
        _ => new Module3Result { Ok = true, StatusCode = 200,
            Body = System.Text.Json.Nodes.JsonNode.Parse(responseIndex == 1
                ? "{\"questions\":[{\"type\":\"essay\",\"question\":\"Giải thích cơ chế cấp phát và giải phóng bộ nhớ động trong C.\",\"expected_answer\":\"Nêu malloc, free và ví dụ sử dụng.\"}]}"
                : "{\"questions\":[{\"type\":\"essay\",\"question\":\"Phân tích cách tổ chức dữ liệu sinh viên bằng cấu trúc struct.\",\"expected_answer\":\"Khai báo trường dữ liệu, truy cập và minh họa.\"}]}") }
    };
    using var recoveredMatrix = JsonDocument.Parse(SerializeOk(await matrixController.GenerateQuestions(new GenerateMatrixDto
    { SubjectId = 1, DocumentIds = [1901], NumMcq = 0, NumEssay = 2 }, recoveryStub)));
    Check(recoveredMatrix.RootElement.GetProperty("Total").GetInt32() == 2 && recoveryStub.Requests.Count == 3 &&
        recoveryStub.Requests[2]["items"]![0]!["count"]!.GetValue<int>() == 1 &&
        recoveryStub.Requests.All(r => r["document_ids"]!.AsArray().Count == 1),
        "invalid model output retries with one question, preserves document source and retains prior valid questions");
    Check(recoveredMatrix.RootElement.GetProperty("EssayRubricsCreated").GetInt32() == 2 &&
        recoveryStub.RubricRequests.Count == 2 && recoveryStub.RubricRequests.All(r => r["max_score"]!.GetValue<double>() == 10) &&
        recoveredMatrix.RootElement.GetProperty("Questions").EnumerateArray().All(q =>
            q.GetProperty("Rubric").GetString()!.Contains("Đáp án tham khảo") && q.GetProperty("Rubric").GetString()!.Contains("Ý cần đạt")),
        "CLO matrix creates a separate validated 10-point rubric and reference answer for every essay");
    var generatedEssays = JsonSerializer.Deserialize<List<AiGeneratedQuestion>>(recoveredMatrix.RootElement.GetProperty("Questions").GetRawText())!;
    var previousBankIds = await db.Questions.Select(q => q.Id).ToListAsync();
    Check(HasStatus(await matrixController.ApproveQuestions(new ApproveQuestionsDto { SubjectId = 1, Questions = generatedEssays }), 200),
        "CLO essays with analytic rubrics can be approved into the question bank");
    var savedEssays = await db.Questions.Where(q => !previousBankIds.Contains(q.Id)).ToListAsync();
    Check(savedEssays.Count == 2 && savedEssays.All(q => q.KeyPoints!.Contains("Ý cần đạt") && q.KeyPoints.Contains("Đáp án tham khảo")),
        "saving generated essays preserves full analytic rubric instead of only the reference answer");
    db.Questions.RemoveRange(savedEssays);
    await db.SaveChangesAsync();
    var failedRubricStub = new Module3QuestionStub();
    failedRubricStub.Respond = _ => new Module3Result { Ok = true, StatusCode = 200,
        Body = System.Text.Json.Nodes.JsonNode.Parse("{\"questions\":[{\"type\":\"multiple_choice\",\"question\":\"C# dùng từ khóa nào để khai báo lớp?\",\"options\":[\"class\",\"loop\",\"print\",\"repeat\"],\"correct_answer\":\"class\",\"expected_answer\":\"class khai báo lớp.\"},{\"type\":\"essay\",\"question\":\"Phân tích cơ chế thu gom rác của CLR và vai trò của GC.\",\"expected_answer\":\"Nêu đối tượng không còn tham chiếu và cơ chế giải phóng.\"}]}") };
    failedRubricStub.ValidationRespond = _ => new Module3Result { Ok = true, StatusCode = 200,
        Body = System.Text.Json.Nodes.JsonNode.Parse("{\"valid\":false}") };
    using var partialRubricMatrix = JsonDocument.Parse(SerializeOk(await matrixController.GenerateQuestions(new GenerateMatrixDto
    { SubjectId = 1, DocumentIds = [1901], NumMcq = 1, NumEssay = 1, NumCode = 0 }, failedRubricStub)));
    Check(partialRubricMatrix.RootElement.GetProperty("Total").GetInt32() == 1 &&
        partialRubricMatrix.RootElement.GetProperty("Questions")[0].GetProperty("Type").GetString() == "mcq" &&
        partialRubricMatrix.RootElement.GetProperty("EssayRubricsFailed").GetInt32() == 1 &&
        partialRubricMatrix.RootElement.GetProperty("AiWarning").GetString()!.Contains("1/2"),
        "CLO matrix retains valid MCQ and warns about missing essay when its rubric fails validation");
    Check(HasStatus(await matrixController.GenerateQuestions(new GenerateMatrixDto
    { SubjectId = 1, DocumentIds = [1901], NumMcq = 0, NumEssay = 1, NumCode = 0 }, failedRubricStub), 503),
        "CLO matrix refuses to return an essay with an invalid rubric when no complete question remains");
    var persistentStub = new Module3QuestionStub();
    persistentStub.Respond = _ => Module3Result.Fail(502, "QUESTION_GENERATION_INVALID_RESPONSE", "Invalid model output");
    Check(HasStatus(await matrixController.GenerateQuestions(new GenerateMatrixDto
    { SubjectId = 1, DocumentIds = [1901], NumMcq = 2 }, persistentStub), 503) && persistentStub.Requests.Count == 3,
        "persistent invalid output stops after bounded retries without unrelated fallback");
    var validationStub = new Module3QuestionStub();
    validationStub.Respond = _ => Module3Result.Fail(422, "VALIDATION_ERROR", "Invalid payload");
    Check(HasStatus(await matrixController.GenerateQuestions(new GenerateMatrixDto
    { SubjectId = 1, DocumentIds = [1901], NumMcq = 2 }, validationStub), 503) && validationStub.Requests.Count == 1,
        "payload validation errors are not retried or disguised as document indexing errors");
    var bankDuplicate = new Question { SubjectId = 1, CourseClassId = 101, Type = "essay", IsApproved = false,
        QuestionText = "Giải thích cơ chế cấp phát và giải phóng bộ nhớ động trong C.", KeyPoints = "malloc và free" };
    var privateBankQuestion = new Question { SubjectId = 1, CourseClassId = 102, Type = "essay",
        QuestionText = "Phân tích cách tổ chức dữ liệu sinh viên bằng cấu trúc struct.", KeyPoints = "Các trường và truy cập" };
    db.Questions.AddRange(bankDuplicate, privateBankQuestion);
    await db.SaveChangesAsync();
    var bankStub = new Module3QuestionStub();
    var bankGenerationCalls = 0;
    bankStub.Respond = _ => { var result = new Module3Result { Ok = true, StatusCode = 200,
        Body = System.Text.Json.Nodes.JsonNode.Parse("{\"questions\":[{\"type\":\"essay\",\"question\":\"Giải thích cơ chế cấp phát và giải phóng bộ nhớ động trong C.\",\"expected_answer\":\"malloc và free\"},{\"type\":\"essay\",\"question\":\"Phân tích cách tổ chức dữ liệu sinh viên bằng cấu trúc struct.\",\"expected_answer\":\"Các trường và truy cập\"}]}") };
        var choices = result.Body!["questions"]!.AsArray();
        result.Body["questions"] = new System.Text.Json.Nodes.JsonArray(choices[bankGenerationCalls++ == 0 ? 0 : 1]!.DeepClone());
        return result;
    };
    using var bankFiltered = JsonDocument.Parse(SerializeOk(await matrixController.GenerateQuestions(new GenerateMatrixDto
    { SubjectId = 1, DocumentIds = [1901], NumMcq = 0, NumEssay = 1 }, bankStub)));
    Check(bankStub.Requests.Count == 2 && bankFiltered.RootElement.GetProperty("DuplicateQuestionsSkipped").GetInt32() == 1 &&
        bankFiltered.RootElement.GetProperty("Questions")[0].GetProperty("Question").GetString() == privateBankQuestion.QuestionText,
        "AI generation excludes own pending bank questions without reading another lecturer private class bank");
    Check(bankStub.Requests[0]["course_context"]!["chapters"]!.AsArray().Any(c => c!.GetValue<string>().Contains(bankDuplicate.QuestionText)) &&
        !bankStub.Requests[0].ToJsonString().Contains("struct"),
        "AI receives bounded bank exclusion hints only from authorized questions");
    db.Questions.RemoveRange(bankDuplicate, privateBankQuestion);
    await db.SaveChangesAsync();
    indexedDocument.AiDocId = originalDocId;
    indexedDocument.ExtractedContentText = originalExtractedText;
    await db.SaveChangesAsync();
    matrixAi.GenerateResult = new AiGenerateResult { Success = true };
    Check(HasStatus(await matrixController.GenerateQuestions(new GenerateMatrixDto
    {
        SubjectId = 1, AiDocId = "a1b2c3d4", NumMcq = 1
    }), 503), "document CLO generation fails explicitly when AI returns no valid questions");

    var bankQuestion = new Question
    {
        SubjectId = 1, Type = "mcq", IsApproved = true, QuestionText = "What does ACID mean?",
        OptionA = "Atomicity, Consistency, Isolation, Durability", OptionB = "Only speed",
        OptionC = "Only storage", OptionD = "Only indexing", CorrectOption = "A"
    };
    var foreignQuestion = new Question
    {
        SubjectId = 2, CourseClassId = 102, Type = "essay", IsApproved = true,
        QuestionText = "Question in another lecturer's subject"
    };
    var incompleteBankMcq = new Question
    {
        SubjectId = 1, Type = "mcq", IsApproved = true, QuestionText = "Legacy MCQ without options",
        OptionA = "Only option A", CorrectOption = "A"
    };
    var incompleteBankEssay = new Question
    {
        SubjectId = 1, Type = "essay", IsApproved = true, QuestionText = "Legacy essay without rubric"
    };
    db.Questions.AddRange(bankQuestion, foreignQuestion, incompleteBankMcq, incompleteBankEssay);
    var detailedDocument = new AcademicDocument
    {
        SubjectId = 1, Filename = "detailed-transactions.txt", FileType = "txt",
        ExtractStatus = "Extracted",
        ExtractedContentText = "A database transaction groups several write operations into one unit of work. " +
            "Atomicity guarantees that all operations commit or none of them take effect. " +
            "Consistency requires constraints to remain valid after a transaction finishes. " +
            "Isolation controls visibility of concurrent operations to prevent conflicting updates. " +
            "Durability preserves committed data after a database restart. " +
            "For example, when transferring money between two accounts, both balance updates " +
            "must succeed together, and the total balance should remain consistent."
    };
    db.Documents.Add(detailedDocument);
    db.SaveChanges();

    Check(HasStatus(await controller.GenerateStudioDocumentQuestions(new GenerateStudioDocumentDto
    {
        SubjectId = 1, DocumentId = 1901,
        Criteria = [new RubricCriterionInputDto { Title = "Knowledge", Points = 5 }]
    }), 409), "document question generator refuses heading-only source material");
    var essayStub = new Module3QuestionStub();
    int essayCalls = 0;
    essayStub.Respond = _ => new Module3Result { Ok = true, StatusCode = 200, Body = new System.Text.Json.Nodes.JsonObject
    {
        ["questions"] = new System.Text.Json.Nodes.JsonArray(new System.Text.Json.Nodes.JsonObject {
            ["type"] = "essay", ["question"] = ++essayCalls == 1
                ? "Giải thích tính nguyên tử Atomicity của giao dịch chuyển tiền và minh họa khi xảy ra lỗi."
                : "Phân tích cơ chế ghi nhật ký phục hồi dữ liệu sau sự cố mất điện.",
            ["expected_answer"] = "Atomicity yêu cầu hai thao tác cập nhật số dư cùng thành công hoặc cùng hoàn tác; ví dụ lỗi giữa chừng phải rollback." })
    }};
    essayStub.RubricRespond = request => {
        var points = request["max_score"]!.GetValue<double>();
        return new Module3Result { Ok = true, StatusCode = 200, Body = new System.Text.Json.Nodes.JsonObject
        {
            ["rubric"] = new System.Text.Json.Nodes.JsonObject {
                ["max_score"] = points, ["criteria"] = new System.Text.Json.Nodes.JsonArray(new System.Text.Json.Nodes.JsonObject {
                    ["name"] = "Phân tích tính nguyên tử", ["max_points"] = points,
                    ["key_points"] = new System.Text.Json.Nodes.JsonArray("Hai cập nhật phải thành công cùng nhau", "Rollback khi có lỗi"),
                    ["levels"] = new System.Text.Json.Nodes.JsonArray(
                        new System.Text.Json.Nodes.JsonObject { ["label"] = "Đầy đủ", ["points"] = points, ["descriptor"] = "Giải thích đúng và minh họa rollback hai cập nhật." },
                        new System.Text.Json.Nodes.JsonObject { ["label"] = "Một phần", ["points"] = points / 2, ["descriptor"] = "Nêu đúng nguyên lý nhưng chưa có ví dụ rollback." },
                        new System.Text.Json.Nodes.JsonObject { ["label"] = "Chưa đạt", ["points"] = 0, ["descriptor"] = "Không nêu được yêu cầu cùng thành công hoặc hoàn tác." }) }) }
        }};
    };
    essayStub.ValidationRespond = _ => new Module3Result { Ok = true, StatusCode = 200,
        Body = System.Text.Json.Nodes.JsonNode.Parse("{\"valid\":true}") };
    var generated = SerializeOk(await controller.GenerateStudioDocumentQuestions(new GenerateStudioDocumentDto
    {
        SubjectId = 1, DocumentId = detailedDocument.Id,
        Criteria = [new RubricCriterionInputDto { Title = "Kiến thức", Points = 4 },
                    new RubricCriterionInputDto { Title = "Vận dụng", Points = 6 }]
    }, essayStub));
    using var generatedJson = JsonDocument.Parse(generated);
    var documentDrafts = generatedJson.RootElement.GetProperty("questions").EnumerateArray().ToArray();
    Check(generatedJson.RootElement.GetProperty("generationMethod").GetString() == "Module3DocumentRubric" &&
        documentDrafts.Length == 2 && documentDrafts.All(q =>
            !q.GetProperty("question").GetString()!.Contains("Ngữ liệu tham chiếu") &&
            q.GetProperty("rubric").GetString()!.Contains("Rollback") &&
            q.GetProperty("rubric").GetString()!.Contains("Đáp án tham khảo")),
        "document rubric generator uses specialist AI questions, reference answers and scored observable levels");
    Check(documentDrafts[0].GetProperty("points").GetDouble() == 4 && documentDrafts[1].GetProperty("points").GetDouble() == 6,
        "document rubric generator preserves requested criterion point scales");
    essayStub.ValidationRespond = _ => new Module3Result { Ok = true, StatusCode = 200,
        Body = System.Text.Json.Nodes.JsonNode.Parse("{\"valid\":false}") };
    Check(HasStatus(await controller.GenerateStudioDocumentQuestions(new GenerateStudioDocumentDto
    { SubjectId = 1, DocumentId = detailedDocument.Id, Criteria = [new RubricCriterionInputDto { Title = "Kiến thức", Points = 10 }] }, essayStub), 503),
        "document rubric generator rejects an invalid grading rubric instead of returning a generic draft");
    Check(HasStatus(await controller.GenerateStudioDocumentQuestions(new GenerateStudioDocumentDto
    { SubjectId = 1, DocumentId = detailedDocument.Id, Criteria = [new RubricCriterionInputDto { Title = "Kiến thức", Points = 10 }] }), 503),
        "document rubric generator requires AI and does not silently fall back to excerpt templates");

    var invalidBankExam = await controller.CreateExam(new CreateExamDto
    {
        SubjectId = 1, CourseClassId = 101, Title = "Foreign bank question",
        QuestionIds = [foreignQuestion.Id]
    });
    Check(HasStatus(invalidBankExam, 400), "exam creator rejects questions from another subject");
    Check(HasStatus(await controller.CreateExam(new CreateExamDto
    {
        SubjectId = 1, CourseClassId = 101, Title = "Incomplete bank MCQ exam",
        QuestionIds = [incompleteBankMcq.Id]
    }), 400), "studio exam rejects approved legacy MCQ without all choices");
    Check(HasStatus(await controller.CreateExam(new CreateExamDto
    {
        SubjectId = 1, CourseClassId = 101, Title = "Incomplete bank essay exam",
        QuestionIds = [incompleteBankEssay.Id]
    }), 400), "studio exam rejects approved legacy essay without rubric");
    Check(!db.Exams.Any(e => e.Title.StartsWith("Incomplete bank")),
        "invalid bank questions never create an exam");
    Check(HasStatus(await controller.CreateManualQuestion(new CreateManualQuestionDto
    {
        SubjectId = 1, Type = "mcq", QuestionText = "Incomplete MCQ"
    }), 400), "question bank rejects incomplete multiple-choice questions");
    Check(HasStatus(await controller.CreateManualQuestion(new CreateManualQuestionDto
    {
        SubjectId = 1, Type = "essay", QuestionText = "Incomplete essay"
    }), 400), "question bank rejects essay without grading rubric");
    Check(HasStatus(await controller.CreateExam(new CreateExamDto
    {
        SubjectId = 1, CourseClassId = 101, Title = "Incomplete draft essay",
        NewQuestions = [new CreateManualQuestionDto { Type = "essay", QuestionText = "No guidance" }]
    }), 400), "studio rejects an essay draft without scoring guidance");
    Check(HasStatus(await controller.CreateExamFromMatrix(new CreateExamFromMatrixDto
    {
        SubjectId = 1, CourseClassId = 101, Title = "Legacy malformed AI exam",
        Questions = [new AiGeneratedQuestion { Type = "mcq", Question = "No ABCD" }]
    }), 400), "legacy matrix exam endpoint also validates generated answer choices");
    Check(!db.Exams.Any(e => e.Title == "Legacy malformed AI exam" || e.Title == "Incomplete draft essay"),
        "legacy and Studio rejected drafts leave no partial exam");
    var createdExam = await controller.CreateExam(new CreateExamDto
    {
        SubjectId = 1, CourseClassId = 101, Title = "Mixed studio assessment", DurationMinutes = 45,
        ExamMode = "monitoring",
        QuestionIds = [bankQuestion.Id], NewQuestions =
        [new CreateManualQuestionDto { Type = "essay", QuestionText = "Explain transaction isolation.", KeyPoints = "Isolation definition (5 points), example (5 points)." }]
    });
    Check(HasStatus(createdExam, 200), "studio creates a class assessment with bank and new questions");
    var mixedExam = db.Exams.Single(e => e.Title == "Mixed studio assessment");
    Check(mixedExam.ExamMode == "monitoring", "studio persists lecturer-selected monitoring mode");
    Check(HasStatus(await controller.CreateExam(new CreateExamDto
    {
        SubjectId = 1, CourseClassId = 101, Title = "Invalid exam mode",
        ExamMode = "unrestricted", QuestionIds = [bankQuestion.Id]
    }), 400), "studio rejects invalid exam execution mode");
    Check(!db.Exams.Any(e => e.Title == "Invalid exam mode"), "invalid mode creates no exam");
    Check(db.ExamQuestions.Count(q => q.ExamId == mixedExam.Id) == 2 &&
        db.ExamQuestions.Any(q => q.ExamId == mixedExam.Id && q.QuestionId == bankQuestion.Id),
        "exam persists both sources of questions in one transaction");
    Check(db.ExamQuestions.Where(q => q.ExamId == mixedExam.Id)
        .All(q => !string.IsNullOrWhiteSpace(q.SnapshotJson)),
        "studio freezes both bank and drafted questions at exam creation");
    var originalBankText = bankQuestion.QuestionText;
    var originalBankAnswer = bankQuestion.CorrectOption;
    bankQuestion.QuestionText = "Edited question bank text";
    bankQuestion.CorrectOption = "B";
    await db.SaveChangesAsync();
    var frozenPreview = SerializeOk(await controller.GetExamPreview(mixedExam.Id));
    Check(frozenPreview.Contains(originalBankText) && !frozenPreview.Contains("Edited question bank text") &&
        frozenPreview.Contains("\"CorrectAnswer\":\"A\""),
        "published exam preview remains unchanged after bank question is edited");
    bankQuestion.QuestionText = originalBankText;
    bankQuestion.CorrectOption = originalBankAnswer;
    await db.SaveChangesAsync();
    Check(HasStatus(await controller.CreateExam(new CreateExamDto
    {
        SubjectId = 1, CourseClassId = 101, Title = "Bad studio ordering",
        QuestionIds = [bankQuestion.Id],
        NewQuestions = [new CreateManualQuestionDto { Type = "essay", QuestionText = "Should be rejected", KeyPoints = "Concept (10 points)" }],
        QuestionOrder = [-1, -1]
    }), 400), "exam rejects duplicate or incomplete question order before saving");
    Check(!db.Exams.Any(e => e.Title == "Bad studio ordering"),
        "invalid exam order does not create a partial exam");
    Check(HasStatus(await controller.CreateExam(new CreateExamDto
    {
        SubjectId = 1, CourseClassId = 101, Title = "Interleaved studio exam",
        QuestionIds = [bankQuestion.Id],
        NewQuestions = [new CreateManualQuestionDto { Type = "essay", QuestionText = "New question first", KeyPoints = "Reasoning (10 points)" }],
        QuestionOrder = [-1, bankQuestion.Id]
    }), 200), "studio exam accepts drafted question before bank question");
    var orderedExam = db.Exams.Single(e => e.Title == "Interleaved studio exam");
    Check(orderedExam.ExamMode == "kiosk", "existing exam creation defaults to kiosk");
    var orderedExamQuestions = db.ExamQuestions.Where(q => q.ExamId == orderedExam.Id)
        .OrderBy(q => q.Id).ToList();
    Check(orderedExamQuestions.Count == 2 && orderedExamQuestions[0].QuestionId != bankQuestion.Id &&
        orderedExamQuestions[1].QuestionId == bankQuestion.Id,
        "exam stores interleaved draft and bank questions in authored order");

    Check(HasStatus(await controller.CreateHomeAssignment(101, new CreateHomeAssignmentDto
    {
        Title = "Invalid threshold", PassThreshold = 101, QuestionIds = [bankQuestion.Id]
    }), 400), "homework API rejects invalid passing threshold");
    Check(HasStatus(await controller.CreateHomeAssignment(101, new CreateHomeAssignmentDto
    {
        Title = "Expired assignment", DeadlineUtc = DateTime.UtcNow.AddDays(-1),
        QuestionIds = [bankQuestion.Id]
    }), 400), "homework API rejects a deadline in the past");
    Check(HasStatus(await controller.CreateHomeAssignment(101, new CreateHomeAssignmentDto
    {
        Title = "Foreign bank homework", QuestionIds = [foreignQuestion.Id]
    }), 400), "homework creator enforces question bank scope");
    Check(HasStatus(await controller.CreateHomeAssignment(101, new CreateHomeAssignmentDto
    {
        Title = "Incomplete bank homework", DeadlineUtc = DateTime.UtcNow.AddDays(2),
        QuestionIds = [incompleteBankEssay.Id]
    }), 400), "homework rejects an approved bank essay missing its grading rubric");
    Check(HasStatus(await controller.CreateHomeAssignment(101, new CreateHomeAssignmentDto
    {
        Title = "Incomplete essay homework", DeadlineUtc = DateTime.UtcNow.AddDays(2),
        NewQuestions = [new CreateManualQuestionDto { Type = "essay", QuestionText = "No scoring criteria" }]
    }), 400), "homework rejects a new essay without grading rubric");
    Check(HasStatus(await controller.CreateHomeAssignment(101, new CreateHomeAssignmentDto
    {
        Title = "Homework without questions", DeadlineUtc = DateTime.UtcNow.AddDays(2)
    }), 400), "homework rejects requests that omit question lists");
    Check(HasStatus(await controller.CreateHomeAssignment(101, new CreateHomeAssignmentDto
    {
        Title = "Homework with empty lists", DeadlineUtc = DateTime.UtcNow.AddDays(2),
        QuestionIds = [], NewQuestions = []
    }), 400), "homework rejects explicitly empty question lists");
    Check(!db.HomeAssignments.Any(a => a.Title == "Homework without questions" || a.Title == "Homework with empty lists"),
        "invalid zero-question homework does not persist");
    var createdHomework = await controller.CreateHomeAssignment(101, new CreateHomeAssignmentDto
    {
        Title = "Question-based homework", DeadlineUtc = DateTime.UtcNow.AddDays(4),
        QuestionIds = [bankQuestion.Id], NewQuestions =
        [new CreateManualQuestionDto { Type = "essay", QuestionText = "Describe the ACID properties.", KeyPoints = "Describe each of the four ACID properties (2.5 points each)." }]
    });
    Check(HasStatus(createdHomework, 200), "studio creates question-based class homework");
    var mixedHomework = db.HomeAssignments.Single(a => a.Title == "Question-based homework");
    var assigned = db.HomeAssignmentQuestions.Where(q => q.HomeAssignmentId == mixedHomework.Id)
        .OrderBy(q => q.SortOrder).ToList();
    Check(assigned.Count == 2 && assigned[0].QuestionId == bankQuestion.Id,
        "homework persists bank and drafted question ordering");
    Check(assigned.All(q => !string.IsNullOrWhiteSpace(q.SnapshotJson)),
        "homework freezes bank and drafted question content on creation");
    Check(new HomeAssignmentQuestion { Question = bankQuestion }.GetContent().QuestionText == bankQuestion.QuestionText,
        "legacy homework without snapshots still reads its linked question");
    Check(HasStatus(await controller.CreateHomeAssignment(101, new CreateHomeAssignmentDto
    {
        Title = "Invalid homework ordering", DeadlineUtc = DateTime.UtcNow.AddDays(2),
        QuestionIds = [bankQuestion.Id],
        NewQuestions = [new CreateManualQuestionDto { Type = "essay", QuestionText = "Rejected draft", KeyPoints = "Reasoning (10 points)" }],
        QuestionOrder = [bankQuestion.Id, 0]
    }), 400), "homework rejects invalid question order before saving");
    Check(!db.HomeAssignments.Any(a => a.Title == "Invalid homework ordering"),
        "invalid homework order does not create a partial assignment");
    Check(HasStatus(await controller.CreateHomeAssignment(101, new CreateHomeAssignmentDto
    {
        Title = "Interleaved studio homework", DeadlineUtc = DateTime.UtcNow.AddDays(2),
        QuestionIds = [bankQuestion.Id],
        NewQuestions = [new CreateManualQuestionDto { Type = "essay", QuestionText = "Draft first in homework", KeyPoints = "Content (10 points)" }],
        QuestionOrder = [-1, bankQuestion.Id]
    }), 200), "studio homework accepts drafted question before bank question");
    var orderedHomework = db.HomeAssignments.Single(a => a.Title == "Interleaved studio homework");
    var orderedHomeworkQuestions = db.HomeAssignmentQuestions.Where(q => q.HomeAssignmentId == orderedHomework.Id)
        .OrderBy(q => q.SortOrder).ToList();
    Check(orderedHomeworkQuestions.Count == 2 && orderedHomeworkQuestions[0].QuestionId != bankQuestion.Id &&
        orderedHomeworkQuestions[1].QuestionId == bankQuestion.Id,
        "homework retains authored interleaved question order");
    controller.HttpContext.User = LoginAs("Lecturer", ClaimTypes.Email, "other@ictu.edu.vn");
    Check(!SerializeOk(await controller.ListExamRoomSessions()).Contains("\"Id\":1701") &&
        HasStatus(await controller.ListCodeSubmissions(1701), 403) &&
        HasStatus(await controller.GetSubjectDocuments(1), 403) &&
        HasStatus(await controller.GenerateStudioDocumentQuestions(new GenerateStudioDocumentDto
        {
            SubjectId = 1, DocumentId = detailedDocument.Id,
            Criteria = [new RubricCriterionInputDto { Title = "Knowledge", Points = 4 }]
        }), 403),
        "LCMS room, code and document listings enforce lecturer ownership");
    controller.HttpContext.User = LoginAs("Lecturer", ClaimTypes.Email, "lecturer@ictu.edu.vn");

    var studentContext = new DefaultHttpContext { User = LoginAs("Student", "StudentCode", "sv001") };
    var studentController = new StudentController(db, null!, null!)
    {
        ControllerContext = new ControllerContext { HttpContext = studentContext }
    };

    var homeworkBankType = bankQuestion.Type;
    bankQuestion.QuestionText = "Revised bank question after publishing homework";
    bankQuestion.Type = "essay";
    bankQuestion.OptionA = "Changed option A";
    await db.SaveChangesAsync();
    var questionHomeworkList = SerializeOk(await studentController.GetMyHomeAssignments(101));
    Check(questionHomeworkList.Contains("Question-based homework") &&
        questionHomeworkList.Contains("What does ACID mean?") &&
        questionHomeworkList.Contains("Describe the ACID properties.") &&
        !questionHomeworkList.Contains("Revised bank question after publishing homework"),
        "student sees frozen MCQ and essay prompts after bank edit");
    using (var assignedJson = JsonDocument.Parse(questionHomeworkList))
    {
        var frozenQuestions = assignedJson.RootElement.EnumerateArray()
            .Single(a => a.GetProperty("Title").GetString() == "Question-based homework")
            .GetProperty("Questions").EnumerateArray().ToArray();
        Check(frozenQuestions[0].GetProperty("Type").GetString() == "mcq" &&
            frozenQuestions[0].GetProperty("OptionA").GetString() == "Atomicity, Consistency, Isolation, Durability" &&
            !frozenQuestions[0].TryGetProperty("CorrectOption", out _),
            "student receives original homework choices without answer key leakage");
    }
    Check(HasStatus(await studentController.SubmitHomeAssignment(mixedHomework.Id,
        new SubmitHomeAssignmentDto
        {
            Answers = [new HomeQuestionAnswerDto { QuestionId = bankQuestion.Id, AnswerText = "A" }]
        }), 400), "student cannot submit incomplete question-based homework");
    Check(HasStatus(await studentController.SubmitHomeAssignment(mixedHomework.Id,
        new SubmitHomeAssignmentDto
        {
            Answers = [new HomeQuestionAnswerDto { QuestionId = bankQuestion.Id, AnswerText = "Z" },
                       new HomeQuestionAnswerDto { QuestionId = assigned[1].QuestionId, AnswerText = "Analysis" }]
        }), 400), "student MCQ answer must use a valid option");
    Check(HasStatus(await studentController.SubmitHomeAssignment(mixedHomework.Id,
        new SubmitHomeAssignmentDto
        {
            Answers = [new HomeQuestionAnswerDto { QuestionId = bankQuestion.Id, AnswerText = "A" },
                       new HomeQuestionAnswerDto { QuestionId = assigned[1].QuestionId, AnswerText = "Atomicity and isolation prevent inconsistent changes." }]
        }), 200), "student can submit one answer per homework question");
    Check(HasStatus(await studentController.SubmitHomeAssignment(mixedHomework.Id,
        new SubmitHomeAssignmentDto
        {
            Answers = [new HomeQuestionAnswerDto { QuestionId = bankQuestion.Id, AnswerText = "B" },
                       new HomeQuestionAnswerDto { QuestionId = assigned[1].QuestionId, AnswerText = "Duplicate" }]
        }), 409), "question-based homework rejects duplicate submissions");
    var lecturerReview = SerializeOk(await controller.GetHomeAssignmentSubmissions(mixedHomework.Id));
    Check(lecturerReview.Contains("What does ACID mean?") &&
        lecturerReview.Contains("Describe the ACID properties.") &&
        lecturerReview.Contains("Atomicity and isolation prevent inconsistent changes.") &&
        !lecturerReview.Contains("Revised bank question after publishing homework"),
        "lecturer reviews frozen homework prompts alongside the student answers");
    bankQuestion.QuestionText = originalBankText;
    bankQuestion.Type = homeworkBankType;
    bankQuestion.OptionA = "Atomicity, Consistency, Isolation, Durability";
    await db.SaveChangesAsync();

    var myClasses = SerializeOk(await studentController.GetMyClasses("SV001"));
    Check(myClasses.Contains("TEST.01") && !myClasses.Contains("TEST.02"), "student sees only their enrolled classes");
    Check(HasStatus(await studentController.GetMyClasses("SV002"), 403), "student cannot query another student's classes");

    var activeExams = SerializeOk(await studentController.GetActiveExams());
    Check(activeExams.Contains("ACTIVE.101") && !activeExams.Contains("ACTIVE.102"), "student active exams exclude other classes");
    Check(activeExams.Contains("ExamMode"), "student active exams include server-defined execution mode");
    Check(HasStatus(await studentController.GetActiveExams("SV002"), 403), "student cannot impersonate another exam candidate");

    Check(HasStatus(await studentController.SubmitHomeAssignment(1501,
        new SubmitHomeAssignmentDto { StudentCode = "SV002", AnswerText = "Spoof" }), 403),
        "student cannot submit for another student");
    Check(HasStatus(await studentController.SubmitHomeAssignment(1501,
        new SubmitHomeAssignmentDto { CorrectPercent = 100, AnswerText = "Claim perfect score" }), 400),
        "student cannot self-assign a score");
    Check(!db.HomeSubmissions.Any(s => s.HomeAssignmentId == 1501), "rejected homework inputs cause no DB write");

    Check(HasStatus(await studentController.SubmitHomeAssignment(1501,
        new SubmitHomeAssignmentDto { AnswerText = "  Normalized answer  " }), 200),
        "first homework submission accepted");
    var first = db.HomeSubmissions.Single(s => s.HomeAssignmentId == 1501);
    Check(first.StudentCode == "SV001" && first.Result == "Pending" && first.AttemptNumber == 1 &&
        first.AnswerText == "Normalized answer", "first submission persists only server-controlled state");
    var studentHomework = SerializeOk(await studentController.GetMyHomeAssignments(101));
    Check(studentHomework.Contains("Database homework") && studentHomework.Contains("\"AttemptNumber\":1") &&
        studentHomework.Contains("\"Result\":\"Pending\""),
        "student homework list includes own pending submission");
    Check(HasStatus(await studentController.GetMyHomeAssignments(102), 403),
        "student cannot list homework in an unenrolled class");
    Check(HasStatus(await studentController.SubmitHomeAssignment(1501,
        new SubmitHomeAssignmentDto { AnswerText = "Duplicate" }), 409), "duplicate homework submission rejected");

    studentContext.User = LoginAs("Student", "StudentCode", "SV002");
    Check(HasStatus(await studentController.GetMyHomeAssignments(101), 403),
        "student cannot list another class's homework submissions");
    Check(HasStatus(await studentController.SubmitHomeAssignment(1501,
        new SubmitHomeAssignmentDto { AnswerText = "From wrong class" }), 403),
        "unenrolled student is denied homework submission");
    studentContext.User = LoginAs("Student", "StudentCode", "SV001");

    controller.HttpContext.User = LoginAs("Lecturer", ClaimTypes.Email, "other@ictu.edu.vn");
    Check(HasStatus(await controller.GradeHomeSubmission(first.Id, new GradeHomeSubmissionDto { CorrectPercent = 45 }), 403),
        "other lecturer cannot grade the class homework");
    controller.HttpContext.User = LoginAs("Lecturer", ClaimTypes.Email, "lecturer@ictu.edu.vn");

    foreach (var badGrade in new[] { double.NaN, double.PositiveInfinity, -1, 101 })
        Check(HasStatus(await controller.GradeHomeSubmission(first.Id, new GradeHomeSubmissionDto { CorrectPercent = badGrade }), 400),
            $"homework rejects invalid score {badGrade}");
    Check(HasStatus(await controller.GradeHomeSubmission(first.Id,
        new GradeHomeSubmissionDto { CorrectPercent = 45, Note = new string('x', 2001) }), 400),
        "homework rejects oversized grading comment");
    Check(first.Result == "Pending", "invalid grades do not mutate pending homework");
    Check(HasStatus(await controller.GradeHomeSubmission(first.Id,
        new GradeHomeSubmissionDto { CorrectPercent = 45, Note = "  Review the rubric  " }), 200),
        "lecturer grades homework below pass threshold");
    Check(first.Result == "Fail" && first.FailReason == "BelowThreshold" && first.RawPercent == 45 &&
        first.LecturerNote == "Review the rubric", "failed grade and feedback persist");
    Check(HasStatus(await controller.GradeHomeSubmission(first.Id,
        new GradeHomeSubmissionDto { CorrectPercent = 100 }), 409), "already-graded homework cannot be overwritten");

    Check(HasStatus(await studentController.RequestHomeAssignmentRetake(1501), 200),
        "failed student requests a homework retake");
    Check(first.Status == "RetakeRequested", "retake request status persisted");
    Check(HasStatus(await studentController.RequestHomeAssignmentRetake(1501), 409),
        "duplicate homework retake request rejected");
    controller.HttpContext.User = LoginAs("Lecturer", ClaimTypes.Email, "other@ictu.edu.vn");
    Check(HasStatus(await controller.ApproveHomeAssignmentRetake(first.Id), 403),
        "other lecturer cannot approve homework retake");
    controller.HttpContext.User = LoginAs("Lecturer", ClaimTypes.Email, "lecturer@ictu.edu.vn");
    Check(HasStatus(await controller.ApproveHomeAssignmentRetake(first.Id), 200),
        "owning lecturer approves homework retake");
    Check(first.Status == "RetakeApproved", "retake approval status persists");
    Check(HasStatus(await studentController.SubmitHomeAssignment(1501,
        new SubmitHomeAssignmentDto { AnswerText = "Improved answer" }), 200), "student submits approved second attempt");
    var second = db.HomeSubmissions.Single(s => s.HomeAssignmentId == 1501 && s.AttemptNumber == 2);
    Check(second.Result == "Pending" && second.StudentCode == "SV001", "retake persists new pending attempt");
    Check(HasStatus(await controller.GradeHomeSubmission(second.Id,
        new GradeHomeSubmissionDto { CorrectPercent = 85 }), 200), "lecturer grades second attempt as passed");
    Check(second.Result == "Pass" && second.FailReason is null, "passed attempt persists without fail reason");
    studentHomework = SerializeOk(await studentController.GetMyHomeAssignments(101));
    Check(studentHomework.Contains("\"AttemptNumber\":2") &&
        studentHomework.Contains("\"Result\":\"Pass\"") &&
        studentHomework.Contains("\"LecturerNote\":\"Review the rubric\""),
        "student homework list shows retake history, final grade and teacher feedback");
    Check(HasStatus(await studentController.RequestHomeAssignmentRetake(1501), 409),
        "passed student cannot request further retakes");

    controller.HttpContext.User = LoginAs("Lecturer", ClaimTypes.Email, "other@ictu.edu.vn");
    Check(HasStatus(await controller.ConfirmCodeSubmissionGrade(1801, new ConfirmGradeDto { Score = 8 }), 403),
        "other lecturer cannot confirm code grade");
    controller.HttpContext.User = LoginAs("Lecturer", ClaimTypes.Email, "lecturer@ictu.edu.vn");
    var codeCandidate = db.CodeSubmissions.Single(s => s.Id == 1801);
    var originalCodePath = codeCandidate.StoredPath;
    var gradingSourcePath = Path.Combine(Path.GetTempPath(), $"ictu-grade-{Guid.NewGuid():N}.cs");
    await File.WriteAllTextAsync(gradingSourcePath, "public class Answer { }", Encoding.UTF8);
    try
    {
        codeCandidate.StoredPath = gradingSourcePath;
        await db.SaveChangesAsync();
        var gradeAi = new ExamTestAiClient();
        var gradeController = new LecturerController(db, gradeAi, null!)
        {
            ControllerContext = controller.ControllerContext
        };
        foreach (var invalidGrade in new[]
        {
            new AiGradeResult { Success = true, Score = -1 },
            new AiGradeResult { Success = true, Score = 11 },
            new AiGradeResult { Success = true, Score = double.NaN },
            new AiGradeResult { Success = false, Score = 8 },
            new AiGradeResult { Success = true, Score = 8, Source = "heuristic" },
            new AiGradeResult { Success = true, Score = 8, Source = "unavailable" }
        })
        {
            gradeAi.GradeResult = invalidGrade;
            Check(HasStatus(await gradeController.GradeCodeByAi(1801), 503),
                $"AI code grading rejects invalid or untrusted response ({invalidGrade.Score}, {invalidGrade.Source})");
            await db.Entry(codeCandidate).ReloadAsync();
            Check(codeCandidate.Status == "PendingGrading" && codeCandidate.Score is null &&
                codeCandidate.AiSuggestedScore is null,
                "failed AI code grading preserves the submission awaiting review");
        }
        gradeAi.GradeResult = new AiGradeResult { Success = true, Score = 8.5, Source = "local_ai", Ai_Feedback = "Suggested" };
        Check(HasStatus(await gradeController.GradeCodeByAi(1801), 200),
            "valid AI code grade returns a suggestion awaiting lecturer confirmation");
        await db.Entry(codeCandidate).ReloadAsync();
        Check(codeCandidate.Status == "AiSuggested" && codeCandidate.AiSuggestedScore == 8.5 && codeCandidate.Score is null,
            "AI code suggestion is persisted separately from the official score");
    }
    finally
    {
        codeCandidate.StoredPath = originalCodePath;
        await db.SaveChangesAsync();
        File.Delete(gradingSourcePath);
    }
    foreach (var badScore in new[] { double.NaN, double.NegativeInfinity, -1, 11 })
        Check(HasStatus(await controller.ConfirmCodeSubmissionGrade(1801, new ConfirmGradeDto { Score = badScore }), 400),
            $"code grading rejects invalid score {badScore}");
    Check(db.CodeSubmissions.Single(s => s.Id == 1801).Score is null, "invalid code scores do not modify stored grade");
    Check(HasStatus(await controller.ConfirmCodeSubmissionGrade(1801,
        new ConfirmGradeDto { Score = 8.76, Feedback = "  Meets the rubric  " }), 200),
        "lecturer confirms code grade");
    var codeSubmission = db.CodeSubmissions.Single(s => s.Id == 1801);
    Check(codeSubmission.Status == "LecturerConfirmed" && codeSubmission.Score == 8.8 &&
        codeSubmission.FeedbackReport == "Meets the rubric" && codeSubmission.GradedAtUtc.HasValue,
        "code final grade, normalized feedback and timestamp persist");
    Check(HasStatus(await controller.GradeCodeByAi(1801), 409), "AI cannot overwrite confirmed code grade");
    Check(HasStatus(await controller.ConfirmCodeSubmissionGrade(1801,
        new ConfirmGradeDto { Score = 1 }), 409), "confirmed code grade cannot be overwritten without reopening");

    controller.HttpContext.User = LoginAs("Lecturer", ClaimTypes.Email, "other@ictu.edu.vn");
    Check(HasStatus(await controller.ReopenCodeSubmission(1801), 403),
        "other lecturer cannot reopen confirmed code submission");
    controller.HttpContext.User = LoginAs("Lecturer", ClaimTypes.Email, "lecturer@ictu.edu.vn");
    Check(HasStatus(await controller.ReopenCodeSubmission(1801), 200),
        "owning lecturer can reopen confirmed code submission");
    Check(codeSubmission.Status == "Reopened", "reopened code submission persists its status");
    Check(HasStatus(await controller.ConfirmCodeSubmissionGrade(1801,
        new ConfirmGradeDto { Score = 6.2, Feedback = "Second review" }), 200),
        "lecturer can confirm a new grade after reopening");
    Check(codeSubmission.Status == "LecturerConfirmed" && codeSubmission.Score == 6.2,
        "reviewed code grade persists after reopening");

    controller.HttpContext.User = LoginAs("Lecturer", ClaimTypes.Email, "other@ictu.edu.vn");
    Check(HasStatus(await controller.OverrideExamEligibility(101, "SV001",
        new EligibilityOverrideDto { Decision = "Allow", Reason = "Requested exception" }), 403),
        "other lecturer cannot override exam eligibility");
    controller.HttpContext.User = LoginAs("Lecturer", ClaimTypes.Email, "lecturer@ictu.edu.vn");
    Check(HasStatus(await controller.OverrideExamEligibility(101, "SV001",
        new EligibilityOverrideDto { Decision = "Maybe", Reason = "Unknown" }), 400),
        "eligibility override rejects unknown decision");
    Check(HasStatus(await controller.OverrideExamEligibility(101, "SV002",
        new EligibilityOverrideDto { Decision = "Allow", Reason = "Exception" }), 404),
        "eligibility override rejects unenrolled student");
    Check(HasStatus(await controller.OverrideExamEligibility(101, "SV001",
        new EligibilityOverrideDto { Decision = "Deny", Reason = "  Not eligible  " }), 200),
        "owning lecturer can deny exam eligibility");
    Check(db.EligibilityOverrides.Single().Decision == "Deny" &&
        db.EligibilityOverrides.Single().Reason == "Not eligible",
        "eligibility override stores normalized audit reason");
    Check(HasStatus(await controller.OverrideExamEligibility(101, "SV001",
        new EligibilityOverrideDto { Decision = "Allow", Reason = "After review" }), 200),
        "lecturer can update exam eligibility decision");
    Check(db.EligibilityOverrides.Count() == 1 && db.EligibilityOverrides.Single().Decision == "Allow",
        "eligibility override updates existing decision without duplication");

    // OTP, enrollment and CIDR checks for opening a real exam room session.
    var config = new ConfigurationBuilder().Build();
    studentContext.Connection.RemoteIpAddress = IPAddress.Parse("192.168.10.5");
    Check(HasStatus(await studentController.JoinExamRoom(
        new JoinExamRoomDto { SessionId = 1701, Otp = "123456" }, config), 409),
        "student cannot join closed exam room");
    var room = db.ExamRoomSessions.Single(s => s.Id == 1701);
    room.Status = "Published";
    room.AllowedIpSubnet = "192.168.10.0/24";
    db.SaveChanges();
    studentContext.User = LoginAs("Student", "StudentCode", "SV002");
    Check(HasStatus(await studentController.JoinExamRoom(
        new JoinExamRoomDto { SessionId = 1701, Otp = "123456" }, config), 403),
        "unenrolled student cannot join exam room");
    studentContext.User = LoginAs("Student", "StudentCode", "SV001");
    Check(HasStatus(await studentController.JoinExamRoom(
        new JoinExamRoomDto { SessionId = 1701, Otp = "123456", StudentCode = "SV002" }, config), 403),
        "student cannot join room under another student code");
    room.OtpExpiresAtUtc = DateTime.UtcNow.AddMinutes(-1);
    db.SaveChanges();
    Check(HasStatus(await studentController.JoinExamRoom(
        new JoinExamRoomDto { SessionId = 1701, Otp = "123456" }, config), 401),
        "expired OTP is rejected");
    Check(!db.ExamRoomJoins.Any(), "expired OTP does not increment failed attempts");
    room.OtpExpiresAtUtc = DateTime.UtcNow.AddMinutes(10);
    db.SaveChanges();
    for (var attempt = 1; attempt <= 5; attempt++)
    {
        var result = await studentController.JoinExamRoom(
            new JoinExamRoomDto { SessionId = 1701, Otp = "invalid" }, config);
        Check(HasStatus(result, attempt < 5 ? 401 : 429), $"OTP failed attempt {attempt} handled");
    }
    var join = db.ExamRoomJoins.Single();
    Check(join.FailedOtpCount == 5 && join.LockedUntilUtc > DateTime.UtcNow,
        "five incorrect OTPs lock the student for ten minutes");
    Check(HasStatus(await studentController.JoinExamRoom(
        new JoinExamRoomDto { SessionId = 1701, Otp = "123456" }, config), 429),
        "correct OTP cannot bypass active lockout");
    join.LockedUntilUtc = DateTime.UtcNow.AddMinutes(-1);
    db.SaveChanges();
    studentContext.Connection.RemoteIpAddress = IPAddress.Parse("192.168.20.5");
    studentContext.Request.Headers["X-Forwarded-For"] = "192.168.10.5";
    Check(HasStatus(await studentController.JoinExamRoom(
        new JoinExamRoomDto { SessionId = 1701, Otp = "123456" }, config), 403),
        "untrusted X-Forwarded-For cannot bypass exam subnet check");
    studentContext.Connection.RemoteIpAddress = IPAddress.Parse("192.168.10.5");
    Check(HasStatus(await studentController.JoinExamRoom(
        new JoinExamRoomDto { SessionId = 1701, Otp = "123456" }, config), 200),
        "student joins room after valid OTP and network verification");
    Check(join.IsAuthorized && join.FailedOtpCount == 0 && join.LockedUntilUtc is null &&
        room.Status == "InProgress", "successful join resets OTP lock and starts room");

    // T07-T09: desktop-facing room contract and real file round-trip on isolated storage.
    var roomUploadRoot = Path.Combine(Path.GetTempPath(), $"ictu-room-upload-{Guid.NewGuid():N}");
    Directory.CreateDirectory(roomUploadRoot);
    try
    {
        var uploadEnvironment = new SmokeEnvironment("Development") { ContentRootPath = roomUploadRoot };
        var fileRoom = new ExamRoomSession
        {
            Id = 1702, CourseClassId = 101, InClassAssessmentId = 1601,
            SessionOtp = "654321", OtpExpiresAtUtc = DateTime.UtcNow.AddMinutes(10),
            SubmissionDeadlineUtc = DateTime.UtcNow.AddMinutes(30),
            AllowedIpSubnet = "192.168.10.0/24", Status = "Published", PublishedAtUtc = DateTime.UtcNow
        };
        db.ExamRoomSessions.Add(fileRoom);
        db.ClassEnrollments.Add(new ClassEnrollment
            { CourseClassId = 101, StudentCode = "SV003", StudentName = "Second enrolled student" });
        await db.SaveChangesAsync();

        Check(SerializeOk(await studentController.GetMyExamRoomSessions()).Contains("\"Id\":1702"),
            "T07: enrolled student can discover the published code room");
        var beforeJoin = SerializeOk(await studentController.GetMyExamRoomStatus(1702));
        Check(beforeJoin.Contains("\"joined\":false") && beforeJoin.Contains("\"canSubmit\":false") &&
            beforeJoin.Contains("\"serverNowUtc\"") && beforeJoin.Contains("\"submissionDeadlineUtc\""),
            "T07: room status exposes server time and deadline without premature upload permission");
        studentContext.User = LoginAs("Student", "StudentCode", "SV002");
        Check(HasStatus(await studentController.GetMyExamRoomStatus(1702), 403),
            "T07: nonmember cannot inspect another class's room status");
        studentContext.User = LoginAs("Student", "StudentCode", "SV001");
        Check(HasStatus(await studentController.JoinExamRoom(
            new JoinExamRoomDto { SessionId = 1702, Otp = "654321" }, config), 200),
            "T08: student enters the published room with current OTP");
        Check(SerializeOk(await studentController.GetMyExamRoomStatus(1702)).Contains("\"canSubmit\":true"),
            "T07: authorized room becomes uploadable without creating an Exam session");

        controller.HttpContext.User = LoginAs("Lecturer", ClaimTypes.Email, "other@ictu.edu.vn");
        Check(HasStatus(await controller.ReissueExamRoomOtp(1702), 403) &&
            HasStatus(await controller.CloseExamRoomSession(1702), 403),
            "T08: unrelated lecturer cannot rotate OTP or close another class's room");
        controller.HttpContext.User = LoginAs("Lecturer", ClaimTypes.Email, "lecturer@ictu.edu.vn");
        Check(HasStatus(await controller.ReissueExamRoomOtp(1702), 200) && fileRoom.SessionOtp != "654321",
            "T08: lecturer rotates OTP and immediately invalidates the old code");
        studentContext.User = LoginAs("Student", "StudentCode", "SV003");
        Check(HasStatus(await studentController.JoinExamRoom(
            new JoinExamRoomDto { SessionId = 1702, Otp = "654321" }, config), 401),
            "T08: new entrant cannot use the revoked OTP");
        Check(HasStatus(await studentController.JoinExamRoom(
            new JoinExamRoomDto { SessionId = 1702, Otp = fileRoom.SessionOtp }, config), 200),
            "T08: new entrant can use the replacement OTP");
        studentContext.User = LoginAs("Student", "StudentCode", "SV001");
        Check(SerializeOk(await studentController.JoinExamRoom(
            new JoinExamRoomDto { SessionId = 1702, Otp = "" }, config)).Contains("\"resumed\":true"),
            "T08: existing entrant resumes the same room without a new OTP");

        using var codeStream = new MemoryStream(Encoding.UTF8.GetBytes("public class RoomAnswer { }"));
        var codeFile = new FormFile(codeStream, 0, codeStream.Length, "file", "room-answer.cs");
        using var invalidStream = new MemoryStream(Encoding.UTF8.GetBytes("invalid"));
        var invalidFile = new FormFile(invalidStream, 0, invalidStream.Length, "file", "program.exe");
        Check(HasStatus(await studentController.SubmitCodeFile(invalidFile, 1702, null, uploadEnvironment, config), 400),
            "T09: executable attachment is rejected");
        using var oversizedStream = new MemoryStream(new byte[2097153]);
        var oversizedFile = new FormFile(oversizedStream, 0, oversizedStream.Length, "file", "too-large.cs");
        Check(HasStatus(await studentController.SubmitCodeFile(oversizedFile, 1702, null, uploadEnvironment, config), 413),
            "T09: file upload enforces the 2 MiB limit");
        using var unsafeZipStream = new MemoryStream();
        using (var archive = new ZipArchive(unsafeZipStream, ZipArchiveMode.Create, leaveOpen: true))
        {
            using var writer = new StreamWriter(archive.CreateEntry("../escape.py").Open());
            writer.Write("print('invalid path')");
        }
        unsafeZipStream.Position = 0;
        var unsafeZip = new FormFile(unsafeZipStream, 0, unsafeZipStream.Length, "file", "submission.zip");
        Check(HasStatus(await studentController.SubmitCodeFile(unsafeZip, 1702, null, uploadEnvironment, config), 400),
            "T09: ZIP traversal is rejected before storing a submission");
        studentContext.Connection.RemoteIpAddress = IPAddress.Parse("192.168.20.5");
        Check(HasStatus(await studentController.SubmitCodeFile(codeFile, 1702, null, uploadEnvironment, config), 403),
            "T09: upload rechecks the permitted network after room entry");
        studentContext.Connection.RemoteIpAddress = IPAddress.Parse("192.168.10.5");

        Check(HasStatus(await studentController.SubmitCodeFile(codeFile, 1702, null, uploadEnvironment, config), 200),
            "T09: valid enrolled student submits a source file successfully");
        var uploaded = db.CodeSubmissions.Single(s => s.ExamRoomSessionId == 1702 && s.StudentCode == "SV001");
        Check(uploaded.OriginalFileName == "room-answer.cs" && uploaded.Language == "CSharp" &&
            uploaded.FileSize == codeStream.Length && uploaded.Status == "PendingGrading" && uploaded.Score is null &&
            File.Exists(uploaded.StoredPath) && (await File.ReadAllTextAsync(uploaded.StoredPath)).Contains("RoomAnswer") &&
            Path.GetFullPath(uploaded.StoredPath).StartsWith(Path.GetFullPath(roomUploadRoot), StringComparison.OrdinalIgnoreCase),
            "T09: stored bytes, metadata, session ownership and pending grade match the upload");
        Check(HasStatus(await studentController.SubmitCodeFile(codeFile, 1702, null, uploadEnvironment, config), 409),
            "T09: repeat upload is rejected and does not create another submission");
        Check(db.CodeSubmissions.Count(s => s.ExamRoomSessionId == 1702 && s.StudentCode == "SV001") == 1 &&
            SerializeOk(await studentController.GetMyExamRoomStatus(1702)).Contains("\"canSubmit\":false"),
            "T07/T09: student status reflects one submitted file and disables subsequent uploads");

        controller.HttpContext.User = LoginAs("Lecturer", ClaimTypes.Email, "other@ictu.edu.vn");
        Check(HasStatus(await controller.DownloadCodeSubmissionFile(uploaded.Id), 403) &&
            HasStatus(await controller.ConfirmCodeSubmissionGrade(uploaded.Id, new ConfirmGradeDto { Score = 9 }), 403),
            "T09: unrelated lecturer cannot download or grade another class's submission");
        controller.HttpContext.User = LoginAs("Lecturer", ClaimTypes.Email, "lecturer@ictu.edu.vn");
        var download = await controller.DownloadCodeSubmissionFile(uploaded.Id) as PhysicalFileResult;
        Check(download?.FileDownloadName == "room-answer.cs" && download.FileName == uploaded.StoredPath,
            "T09: owning lecturer downloads the precise stored submission");
        Check(HasStatus(await controller.ConfirmCodeSubmissionGrade(uploaded.Id,
            new ConfirmGradeDto { Score = 9.2, Feedback = "Approved" }), 200) &&
            uploaded.Score == 9.2 && uploaded.Status == "LecturerConfirmed",
            "T09: owning lecturer finalizes the source submission grade");
        Check(SerializeOk(await studentController.GetMyExamRoomStatus(1702)).Contains("\"Score\":9.2"),
            "T07/T09: student's room status displays the lecturer-confirmed grade");

        fileRoom.SubmissionDeadlineUtc = DateTime.UtcNow.AddSeconds(-1);
        await db.SaveChangesAsync();
        studentContext.User = LoginAs("Student", "StudentCode", "SV003");
        Check(HasStatus(await studentController.SubmitCodeFile(codeFile, 1702, null, uploadEnvironment, config), 409),
            "T09: upload after the server deadline is rejected even for an authorized entrant");
        studentContext.User = LoginAs("Student", "StudentCode", "SV001");
        Check(HasStatus(await controller.CloseExamRoomSession(1702), 200) && fileRoom.Status == "Closed" &&
            HasStatus(await controller.ReissueExamRoomOtp(1702), 409),
            "T08: lecturer closes a room and prevents further OTP issuance");
        Check(SerializeOk(await studentController.GetMyExamRoomStatus(1702)).Contains("\"Status\":\"Closed\""),
            "T08: student status still identifies a closed room and previous submission");
    }
    finally
    {
        Directory.Delete(roomUploadRoot, recursive: true);
    }

    // End-to-end controller flow for MCQ exam start, resumption, submission and score.
    // An empty lecturer email on this isolated fixture skips SignalR delivery.
    db.CourseClasses.Add(new CourseClass
    {
        Id = 103, SubjectId = 1, ClassCode = "TEST.MCQ", ClassName = "MCQ flow class", LecturerEmail = ""
    });
    db.ClassEnrollments.Add(new ClassEnrollment
    {
        CourseClassId = 103, StudentCode = "SV001", StudentName = "Student one"
    });
    db.Questions.Add(new Question
    {
        Id = 2201, SubjectId = 1, Type = "mcq", QuestionText = "Choose the correct answer",
        OptionA = "Correct", OptionB = "Incorrect", CorrectOption = "A", IsApproved = true
    });
    db.Exams.Add(new Exam
    {
        Id = 1103, SubjectId = 1, CourseClassId = 103, Title = "MCQ flow exam",
        AccessCode = "TEST-SECRET", DurationMinutes = 30, IsActive = true
    });
    db.ExamQuestions.Add(new ExamQuestion { ExamId = 1103, QuestionId = 2201 });
    await db.SaveChangesAsync();

    Check(HasStatus(await studentController.StartExam(new StartExamDto
    {
        ExamId = 1103, StudentCode = "SV002", AccessCode = "TEST-SECRET"
    }), 403), "student cannot start exam using another identity");
    Check(HasStatus(await studentController.StartExam(new StartExamDto
    {
        ExamId = 1103, StudentCode = "SV001", AccessCode = "WRONG"
    }), 400), "exam start rejects invalid access code");
    var startResult = await studentController.StartExam(new StartExamDto
    {
        ExamId = 1103, StudentCode = "SV001", AccessCode = "TEST-SECRET"
    });
    var startJson = SerializeOk(startResult);
    Check(startJson.Contains("\"ExamMode\":\"kiosk\""), "student exam start uses default kiosk mode");
    Check(startJson.Contains("Choose the correct answer") && !startJson.Contains("CorrectOption"),
        "student starts exam without receiving correct-answer field");
    db.Exams.Add(new Exam
    {
        Id = 1104, SubjectId = 1, CourseClassId = 103, Title = "Monitoring flow exam",
        AccessCode = "MONITOR-SECRET", ExamMode = "monitoring", DurationMinutes = 30, IsActive = true
    });
    db.ExamQuestions.Add(new ExamQuestion { ExamId = 1104, QuestionId = 2201 });
    await db.SaveChangesAsync();
    var monitoringStartJson = SerializeOk(await studentController.StartExam(new StartExamDto
    {
        ExamId = 1104, StudentCode = "SV001", AccessCode = "MONITOR-SECRET"
    }));
    Check(monitoringStartJson.Contains("\"ExamMode\":\"monitoring\""),
        "student exam start uses lecturer-selected monitoring mode");
    Check(!monitoringStartJson.Contains("CorrectOption"),
        "monitoring exam also hides correct answers");
    var mcqSession = db.ExamSessions.Single(s => s.ExamId == 1103);
    Check(mcqSession.StudentCode == "SV001" && mcqSession.Status == "InExam",
        "exam start creates authenticated student session");
    Check(HasStatus(await studentController.StartExam(new StartExamDto
    {
        ExamId = 1103, StudentCode = "SV001", AccessCode = "TEST-SECRET"
    }), 200) && db.ExamSessions.Count(s => s.ExamId == 1103) == 1,
        "student resumes exam without creating duplicate session");
    studentContext.User = LoginAs("Student", "StudentCode", "SV002");
    Check(HasStatus(await studentController.SubmitExam(new SubmitExamDto
    {
        SessionId = mcqSession.Id, Answers = [new AnswerSubmissionDto { QuestionId = 2201, SelectedOption = "A" }]
    }), 403), "another student cannot submit exam session");
    studentContext.User = LoginAs("Student", "StudentCode", "SV001");
    Check(HasStatus(await studentController.SubmitExam(new SubmitExamDto
    {
        SessionId = mcqSession.Id, Force = true, Answers = []
    }), 400), "client force flag cannot submit blank exam before timeout");
    Check(HasStatus(await studentController.SubmitExam(new SubmitExamDto
    {
        SessionId = mcqSession.Id, Answers = [new AnswerSubmissionDto { QuestionId = 2202, SelectedOption = "A" }]
    }), 400), "exam submission rejects question from another exam");
    Check(HasStatus(await studentController.SubmitExam(new SubmitExamDto
    {
        SessionId = mcqSession.Id,
        Answers = [new AnswerSubmissionDto { QuestionId = 2201, SelectedOption = "A" },
                   new AnswerSubmissionDto { QuestionId = 2201, SelectedOption = "A" }]
    }), 400), "exam submission rejects duplicate question answers");
    Check(mcqSession.Status == "InExam" && !db.ExamAnswers.Any(a => a.ExamSessionId == mcqSession.Id),
        "invalid exam submissions leave active attempt unchanged");
    Check(HasStatus(await studentController.SubmitExam(new SubmitExamDto
    {
        SessionId = mcqSession.Id, Answers = [new AnswerSubmissionDto { QuestionId = 2201, SelectedOption = "A" }]
    }), 200), "student successfully submits valid MCQ exam");
    Check(mcqSession.Status == "Submitted" && mcqSession.Score == 10 &&
        db.ExamAnswers.Count(a => a.ExamSessionId == mcqSession.Id) == 1,
        "MCQ answer score and completed session are persisted");
    Check(HasStatus(await studentController.SubmitExam(new SubmitExamDto
    {
        SessionId = mcqSession.Id, Answers = [new AnswerSubmissionDto { QuestionId = 2201, SelectedOption = "B" }]
    }), 400), "already-submitted MCQ exam cannot be resubmitted");
    Check(HasStatus(await studentController.StartExam(new StartExamDto
    {
        ExamId = 1103, StudentCode = "SV001", AccessCode = "TEST-SECRET"
    }), 409), "completed exam cannot be restarted without lecturer reopening");

    var frozenBankQuestion = db.Questions.Single(q => q.Id == 2201);
    db.Exams.Add(new Exam
    {
        Id = 1105, SubjectId = 1, CourseClassId = 103, Title = "Frozen question exam",
        AccessCode = "FROZEN-SECRET", DurationMinutes = 30, IsActive = true
    });
    db.ExamQuestions.Add(new ExamQuestion
    {
        ExamId = 1105, QuestionId = frozenBankQuestion.Id,
        SnapshotJson = ExamQuestion.Capture(frozenBankQuestion)
    });
    await db.SaveChangesAsync();
    frozenBankQuestion.QuestionText = "Changed after publishing";
    frozenBankQuestion.OptionA = "Wrong now";
    frozenBankQuestion.CorrectOption = "B";
    await db.SaveChangesAsync();
    var frozenStart = SerializeOk(await studentController.StartExam(new StartExamDto
    {
        ExamId = 1105, StudentCode = "SV001", AccessCode = "FROZEN-SECRET"
    }));
    Check(frozenStart.Contains("Choose the correct answer") && frozenStart.Contains("Correct") &&
        !frozenStart.Contains("Changed after publishing") && !frozenStart.Contains("CorrectOption"),
        "student receives frozen question content without the answer key");
    var frozenSession = db.ExamSessions.Single(s => s.ExamId == 1105);
    Check(HasStatus(await studentController.SubmitExam(new SubmitExamDto
    {
        SessionId = frozenSession.Id,
        Answers = [new AnswerSubmissionDto { QuestionId = frozenBankQuestion.Id, SelectedOption = "A" }]
    }), 200) && frozenSession.Score == 10,
        "grading uses the published correct answer after question bank changes");

    // Rubric snapshot immutability checks (PI 2.1): live RubricCriterion edits/deletions must not alter frozen snapshots.
    var liveCriteria = new List<RubricCriterion>
    {
        new() { Title = "Phân tích đúng bài toán", Points = 4.0, SortOrder = 1 },
        new() { Title = "Cài đặt thuật toán tối ưu", Points = 6.0, SortOrder = 2 }
    };
    var frozenWithRubric = new ExamQuestion
    {
        QuestionId = frozenBankQuestion.Id,
        SnapshotJson = ExamQuestion.Capture(frozenBankQuestion, liveCriteria)
    };
    var frozenHomeWithRubric = new HomeAssignmentQuestion
    {
        QuestionId = frozenBankQuestion.Id,
        SnapshotJson = ExamQuestion.Capture(frozenBankQuestion, liveCriteria)
    };
    liveCriteria[0].Title = "Mutated title";
    liveCriteria[0].Points = 0.5;
    liveCriteria.Clear();
    var examFrozenCriteria = frozenWithRubric.GetRubricCriteria();
    var homeFrozenCriteria = frozenHomeWithRubric.GetRubricCriteria();
    Check(examFrozenCriteria.Count == 2 && examFrozenCriteria[0].Title == "Phân tích đúng bài toán" && examFrozenCriteria[0].Points == 4.0 &&
        examFrozenCriteria[1].Title == "Cài đặt thuật toán tối ưu" && examFrozenCriteria[1].Points == 6.0,
        "ExamQuestion snapshot preserves frozen RubricCriterion items after live changes");
    Check(homeFrozenCriteria.Count == 2 && homeFrozenCriteria[0].Title == "Phân tích đúng bài toán" &&
        homeFrozenCriteria[1].Points == 6.0,
        "HomeAssignmentQuestion snapshot preserves frozen RubricCriterion items after live changes");
    Check(new ExamQuestion { SnapshotJson = "{\"Id\":1,\"QuestionText\":\"Legacy\"}" }.GetRubricCriteria().Count == 0,
        "Legacy snapshot without RubricCriteria deserializes safely as empty list");

    // Pure policy checks protect the final-exam admission decision.
    Check(ExamEligibilityPolicy.Evaluate("SV001", [], 30, null).Status == "Eligible",
        "no expired homework does not block the final exam");
    var expired = new HomeAssignment { DeadlineUtc = DateTime.UtcNow.AddDays(-1) };
    expired.Submissions.Add(new HomeSubmission { StudentCode = "sv001", Result = "Fail" });
    Check(ExamEligibilityPolicy.Evaluate("SV001", [expired], 30, null).Status == "Banned",
        "failed expired homework above threshold blocks final exam");
    expired.Submissions.Add(new HomeSubmission { StudentCode = "SV001", Result = "Pending", AttemptNumber = 2 });
    Check(ExamEligibilityPolicy.Evaluate("SV001", [expired], 30, null).Status == "PendingReview",
        "pending newest homework attempt postpones eligibility decision");
    Check(ExamEligibilityPolicy.Evaluate("SV001", [expired], 30,
        new EligibilityOverride { Decision = "Allow", Reason = "Approved exception" }).Status == "Eligible",
        "lecturer allow override takes precedence over pending homework");
    Check(ExamEligibilityPolicy.Evaluate("SV001", [], 30,
        new EligibilityOverride { Decision = "Deny", Reason = "Disciplinary decision" }).Status == "Banned",
        "lecturer deny override blocks the final exam");
}

await ExamGroupATests.RunAsync(Check);
await LcmsGroupBTests.RunAsync(Check);
await LcmsGroupCTests.RunAsync(Check);
await LessonPublicationTests.RunAsync(Check);
await AdminWorkflowTests.RunAsync(Check);
await AiServiceClientTests.RunAsync(Check);

// File extraction tests create temporary files outside the application storage and remove them.
var extractionDir = Path.Combine(Path.GetTempPath(), "ictu-lcms-test-" + Guid.NewGuid().ToString("N"));
Directory.CreateDirectory(extractionDir);
try
{
    var sourcePath = Path.Combine(extractionDir, "source.cs");
    await File.WriteAllTextAsync(sourcePath, "public class Example { }", Encoding.UTF8);
    Check((await CodeSubmissionTextExtractor.ReadAsync(sourcePath)).Contains("class Example"),
        "C# source code is read as inert UTF-8 text");
    await CheckSourceError(Path.Combine(extractionDir, "missing.cs"), "SOURCE_NOT_FOUND",
        "missing source file rejected");
    var unsupportedPath = Path.Combine(extractionDir, "test.exe");
    await File.WriteAllTextAsync(unsupportedPath, "not executable code");
    await CheckSourceError(unsupportedPath, "UNSUPPORTED_SOURCE", "executable file extension rejected");
    var binaryPath = Path.Combine(extractionDir, "binary.py");
    await File.WriteAllBytesAsync(binaryPath, [0x61, 0x00, 0x62]);
    await CheckSourceError(binaryPath, "BINARY_SOURCE", "binary source content rejected");
    await File.WriteAllBytesAsync(binaryPath, [0xc3, 0x28]);
    await CheckSourceError(binaryPath, "INVALID_SOURCE_ENCODING", "invalid UTF-8 source rejected");
    await File.WriteAllTextAsync(binaryPath, new string('a', 60_001));
    await CheckSourceError(binaryPath, "SOURCE_TOO_LARGE_FOR_AI", "oversized AI source text rejected");
    var archivePath = Path.Combine(extractionDir, "test.zip");
    static void CreateZip(string path, params (string Name, string Text)[] entries)
    {
        using var archive = ZipFile.Open(path, ZipArchiveMode.Create);
        foreach (var (name, text) in entries)
        {
            using var writer = new StreamWriter(archive.CreateEntry(name).Open());
            writer.Write(text);
        }
    }
    CreateZip(archivePath, ("src/hello.py", "print('hello')"), ("README.md", "Readme"));
    var extracted = await CodeSubmissionTextExtractor.ReadAsync(archivePath);
    Check(extracted.Contains("src/hello.py") && extracted.Contains("print('hello')") &&
        !extracted.Contains("Readme"), "ZIP extraction reads supported source entries only");
    File.Delete(archivePath);
    CreateZip(archivePath, ("../escape.cs", "unsafe"));
    await CheckSourceError(archivePath, "INVALID_ARCHIVE_PATH", "ZIP path traversal rejected");
    File.Delete(archivePath);
    CreateZip(archivePath, ("one.cs", "first"), ("one.cs", "second"));
    await CheckSourceError(archivePath, "DUPLICATE_SOURCE_PATH", "duplicate ZIP source entries rejected");
    File.Delete(archivePath);
    CreateZip(archivePath, ("README.md", "no source"));
    await CheckSourceError(archivePath, "NO_SOURCE_FILES", "ZIP without source code rejected");
    File.Delete(archivePath);
    CreateZip(archivePath, ("main.py", new string('a', 8 * 1024 * 1024 + 1)));
    await CheckSourceError(archivePath, "ARCHIVE_TOO_LARGE", "ZIP decompression size limit enforced");
    File.Delete(archivePath);
    CreateZip(archivePath, Enumerable.Range(0, 81).Select(i => ($"f{i}.md", "text")).ToArray());
    await CheckSourceError(archivePath, "ARCHIVE_TOO_LARGE", "ZIP file count limit enforced");
}
finally
{
    Directory.Delete(extractionDir, recursive: true);
}

// Legacy databases can have only part of the current schema. The upgrade is additive.
using (var connection = new SqliteConnection("Data Source=:memory:"))
{
    connection.Open();
    using (var cmd = connection.CreateCommand())
    {
        cmd.CommandText = "CREATE TABLE CourseClasses (SubjectId INTEGER, LecturerEmail TEXT); CREATE TABLE ExamSessions (ExamId INTEGER, Status TEXT);";
        cmd.ExecuteNonQuery();
    }

    SqlitePerformanceIndexes.EnsureCreated(connection);
    SqlitePerformanceIndexes.EnsureCreated(connection);
    Check(HasIndex(connection, "IX_CourseClasses_LecturerEmail_SubjectId"), "legacy lecturer index created idempotently");
    Check(HasIndex(connection, "IX_ExamSessions_ExamId_Status"), "legacy exam status index created idempotently");
    Check(!HasIndex(connection, "IX_CodeSubmissions_ExamRoomSessionId_StudentCode_Status"), "absent legacy tables are safely skipped");

    using var plan = connection.CreateCommand();
    plan.CommandText = "EXPLAIN QUERY PLAN SELECT SubjectId FROM CourseClasses WHERE LecturerEmail COLLATE NOCASE = 'LECTURER@ICTU.EDU.VN'";
    using var reader = plan.ExecuteReader();
    var indexed = false;
    while (reader.Read()) indexed |= reader.GetString(3).Contains("IX_CourseClasses_LecturerEmail_SubjectId", StringComparison.Ordinal);
    Check(indexed, "case-insensitive lecturer lookup uses the index");
}

// Regression: upgrading an existing v4 SQLite database that lacks Module 3 AI columns on HomeSubmissions
// and the AiRubrics table must succeed so GET /home-assignments and GET /exam-eligibility return 200 OK.
using (var connection = new SqliteConnection("Data Source=:memory:"))
{
    connection.Open();
    var options = new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(connection).Options;
    using (var seedDb = new ApplicationDbContext(options))
    {
        SqliteSchemaVersioning.EnsureCurrent(connection);
        // Simulate a legacy v4 database: drop AiRubrics and recreate HomeSubmissions without the 6 AI columns.
        using var downgrade = connection.CreateCommand();
        downgrade.CommandText = """
            PRAGMA foreign_keys = OFF;
            DROP TABLE IF EXISTS "AiRubrics";
            DROP TABLE IF EXISTS "HomeSubmissions";
            CREATE TABLE "HomeSubmissions" (
                "Id" INTEGER NOT NULL CONSTRAINT "PK_HomeSubmissions" PRIMARY KEY AUTOINCREMENT,
                "HomeAssignmentId" INTEGER NOT NULL,
                "StudentCode" TEXT COLLATE NOCASE NOT NULL,
                "AttemptNumber" INTEGER NOT NULL,
                "Result" TEXT NOT NULL,
                "RawPercent" REAL NOT NULL,
                "AnswerText" TEXT NULL,
                "FailReason" TEXT NULL,
                "Status" TEXT NOT NULL,
                "SubmittedAtUtc" TEXT NOT NULL,
                "LecturerNote" TEXT NULL,
                CONSTRAINT "FK_HomeSubmissions_HomeAssignments_HomeAssignmentId" FOREIGN KEY ("HomeAssignmentId") REFERENCES "HomeAssignments" ("Id") ON DELETE CASCADE
            );
            DELETE FROM "SchemaMigrations" WHERE "Version" >= 5;
            PRAGMA foreign_keys = ON;
            """;
        downgrade.ExecuteNonQuery();
    }

    // Upgrade from v4 -> v5 must add the 6 AI columns and AiRubrics table idempotently.
    SqliteSchemaVersioning.EnsureCurrent(connection);
    SqliteSchemaVersioning.EnsureCurrent(connection);

    using var db = new ApplicationDbContext(options);
    var subj = new Subject { Code = "CS500", Name = "Migration Test", HomeFailBanThresholdPercent = 30.0 };
    db.Subjects.Add(subj);
    await db.SaveChangesAsync();
    var cls = new CourseClass { SubjectId = subj.Id, ClassCode = "CS500-K22", ClassName = "CS500 K22", LecturerEmail = "v5lec@ictu.edu.vn" };
    db.CourseClasses.Add(cls);
    await db.SaveChangesAsync();
    db.ClassEnrollments.Add(new ClassEnrollment { CourseClassId = cls.Id, StudentCode = "DTC500", StudentName = "Nguyen V5" });
    var ha = new HomeAssignment
    {
        SubjectId = subj.Id,
        CourseClassId = cls.Id,
        Title = "Week 1",
        Format = "Text",
        DeadlineUtc = DateTime.UtcNow.AddDays(-1),
        PassThreshold = 60,
        MaxRetakeCount = 2,
        IsActive = true
    };
    db.HomeAssignments.Add(ha);
    await db.SaveChangesAsync();
    db.HomeSubmissions.Add(new HomeSubmission
    {
        HomeAssignmentId = ha.Id,
        StudentCode = "DTC500",
        AttemptNumber = 1,
        Result = "Pass",
        RawPercent = 85,
        Status = "Graded",
        SubmittedAtUtc = DateTime.UtcNow.AddDays(-2)
    });
    await db.SaveChangesAsync();

    var lcms = new LecturerController(db, null!, null!)
    {
        ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext { User = LoginAs("Lecturer", ClaimTypes.Email, "v5lec@ictu.edu.vn") }
        }
    };
    var haRes = await lcms.GetClassHomeAssignments(cls.Id);
    var haJson = SerializeOk(haRes);
    using (var doc = JsonDocument.Parse(haJson))
    {
        var deadlineProp = doc.RootElement[0].GetProperty("DeadlineUtc");
        var deadlineStr = deadlineProp.GetString() ?? "";
        Check(deadlineStr.EndsWith("Z", StringComparison.Ordinal) && deadlineProp.GetDateTime().Kind == DateTimeKind.Utc,
            "BUG-01: GET /classes/{id}/home-assignments serializes DeadlineUtc as ISO-8601 UTC with trailing 'Z'");
    }
    Check(haJson.Contains("Week 1", StringComparison.Ordinal) && haJson.Contains("\"passCount\":1", StringComparison.Ordinal),
        "V5 upgraded DB: GET /classes/{id}/home-assignments returns 200 OK with submission stats");

    var eligRes = await lcms.GetClassExamEligibility(cls.Id);
    var eligJson = SerializeOk(eligRes);
    Check(eligJson.Contains("DTC500", StringComparison.Ordinal) && eligJson.Contains("\"eligibleHomeCount\":1", StringComparison.Ordinal),
        "V5 upgraded DB: GET /classes/{id}/exam-eligibility returns 200 OK with student eligibility");

    // BUG-02 regression: Rubric question generation & approval targeting an Exam (_db.Exams)
    var exam = new Exam { SubjectId = subj.Id, CourseClassId = cls.Id, Title = "Midterm C# Exam", DurationMinutes = 45, IsActive = true };
    db.Exams.Add(exam);
    var rubricDoc = new AcademicDocument
    {
        SubjectId = subj.Id,
        Filename = "lecture.txt",
        FileType = "txt",
        ExtractStatus = "Extracted",
        ExtractedContentText = "Lap trinh huong doi tuong gom bon tinh chat co ban la dong goi, ke thua, da hinh va truu tuong. " +
            "Dong goi giup che giau trang thai noi bo va kiem soat truy cap thong qua cac phuong thuc cong khai. " +
            "Ke thua cho phep lop con tai su dung thuoc tinh va phuong thuc tu lop cha mot cach co cau truc va de bao tri."
    };
    db.Documents.Add(rubricDoc);
    await db.SaveChangesAsync();

    var otherClass = new CourseClass { SubjectId = subj.Id, ClassCode = "CS500-OTHER", ClassName = "Other test class",
        LecturerEmail = "other-v5lec@ictu.edu.vn" };
    db.CourseClasses.Add(otherClass);
    await db.SaveChangesAsync();
    var otherExam = new Exam { SubjectId = subj.Id, CourseClassId = otherClass.Id, Title = "Other class exam", DurationMinutes = 45 };
    db.Exams.Add(otherExam);
    await db.SaveChangesAsync();
    Check(await lcms.ListAiRubrics(subj.Id, null, null, otherExam.Id) is ForbidResult,
        "Graphify: rubric read access follows ownership of the exam even within a shared subject");
    var targetsJson = SerializeOk(await lcms.GetInClassAssessments(subj.Id));
    Check(!targetsJson.Contains("Other class exam", StringComparison.Ordinal),
        "Graphify: rubric selection shows only exams of classes assigned to the lecturer");
    Check(targetsJson.Contains("Midterm C# Exam", StringComparison.Ordinal),
        "BUG-02: GET /subjects/{id}/in-class-assessments includes Exams for the subject");

    using var rubricCache = new Microsoft.Extensions.Caching.Memory.MemoryCache(
        new Microsoft.Extensions.Caching.Memory.MemoryCacheOptions());
    var draftRes = await lcms.GenerateRubricQuestions(new GenerateRubricDto
    {
        SubjectId = subj.Id,
        ExamId = exam.Id,
        DocumentId = rubricDoc.Id,
        Criteria =
        [
            new RubricCriterionInputDto { Title = "Dong goi", Points = 4 },
            new RubricCriterionInputDto { Title = "Ke thua", Points = 6 }
        ]
    }, rubricCache);
    var draftJson = SerializeOk(draftRes);
    using var draftDoc = JsonDocument.Parse(draftJson);
    var draftId = draftDoc.RootElement.GetProperty("draftId").GetString()!;
    Check(!string.IsNullOrWhiteSpace(draftId), "BUG-02: generate-rubric-questions accepts ExamId and returns draftId");

    // BUG-04: An omitted guide supports legacy clients; explicitly clearing a guide must fail.
    var clientEditedQuestions = new List<DraftRubricQuestion>
    {
        new() { CriterionTitle = "Dong goi", Points = 4, Type = "essay", CloCode = "CLO1", QuestionText = "Trình bày tính đóng gói kèm ví dụ C#." },
        new() { CriterionTitle = "Ke thua", Points = 6, Type = "essay", CloCode = "CLO2", QuestionText = "Trình bày tính kế thừa kèm ví dụ C#." }
    };
    Check(HasStatus(await lcms.ApproveRubricDraft(new ApproveRubricDraftDto
    {
        DraftId = draftId,
        Questions = [new DraftRubricQuestion { CriterionTitle = "No source criterion", Points = 10,
            Type = "essay", CloCode = "CLO1", QuestionText = "Question without a recoverable rubric", Rubric = "" }]
    }, rubricCache), 400) && !await db.RubricDrafts.Where(d => d.Id == draftId).Select(d => d.ConsumedAtUtc.HasValue).SingleAsync(),
        "BUG-04: rejects essay without recoverable rubric without consuming draft");
    clientEditedQuestions[0].Rubric = " ";
    Check(HasStatus(await lcms.ApproveRubricDraft(new ApproveRubricDraftDto
    {
        DraftId = draftId, Questions = clientEditedQuestions
    }, rubricCache), 400) && !await db.RubricDrafts.Where(d => d.Id == draftId).Select(d => d.ConsumedAtUtc.HasValue).SingleAsync(),
        "Graphify: explicitly cleared guide is rejected without consuming draft");
    clientEditedQuestions[0].Rubric = null;
    var approveRes = await lcms.ApproveRubricDraft(new ApproveRubricDraftDto { DraftId = draftId, Questions = clientEditedQuestions }, rubricCache);
    SerializeOk(approveRes);
    var linkedExamQuestions = await db.ExamQuestions.Include(eq => eq.Question).Where(eq => eq.ExamId == exam.Id).ToListAsync();
    Check(linkedExamQuestions.Count == 2 && linkedExamQuestions.All(eq =>
            eq.GetRubricCriteria().Select(c => c.Title).SequenceEqual([eq.Question!.CloCode == "CLO1" ? "Dong goi" : "Ke thua"])),
        "BUG-02: approve-rubric-draft links approved questions to ExamQuestions with immutable RubricCriteria snapshot");
    Check(linkedExamQuestions.All(eq => !string.IsNullOrWhiteSpace(eq.Question?.KeyPoints) && !string.IsNullOrWhiteSpace(eq.GetContent().KeyPoints)),
        "BUG-04: approve-rubric-draft preserves non-empty KeyPoints in Question and ExamQuestion.SnapshotJson even when client omits Rubric");

    // BUG-04 startup self-healing: clear KeyPoints on those 2 questions (simulating #21 and #22 on Azure) and run RecoverMissingRubricKeyPoints
    foreach (var eq in linkedExamQuestions)
    {
        eq.Question!.KeyPoints = null;
        eq.SnapshotJson = ExamQuestion.Capture(eq.Question, null);
        eq.Question.CorrectOption = "D";
    }
    await db.SaveChangesAsync();
    var legacySnapshot = System.Text.Json.Nodes.JsonNode.Parse(linkedExamQuestions[0].SnapshotJson!)!.AsObject();
    legacySnapshot.Remove("RubricCriteria");
    legacySnapshot["FutureUnknownField"] = "must survive";
    linkedExamQuestions[0].SnapshotJson = legacySnapshot.ToJsonString();
    await db.SaveChangesAsync();
    var beforeRecovery = linkedExamQuestions.ToDictionary(eq => eq.Id, eq => eq.SnapshotJson!);
    var originalBankText = linkedExamQuestions[0].Question!.QuestionText;
    linkedExamQuestions[0].Question!.QuestionText = "Unrelated prompt with the same criterion";
    await db.SaveChangesAsync();
    Check(SqliteSchemaVersioning.RecoverMissingRubricKeyPoints(db) == 1 &&
        linkedExamQuestions[0].Question!.KeyPoints == null &&
        linkedExamQuestions[0].SnapshotJson == beforeRecovery[linkedExamQuestions[0].Id],
        "Graphify: criterion title alone cannot recover KeyPoints for a changed question");
    linkedExamQuestions[0].Question!.QuestionText = originalBankText;
    await db.SaveChangesAsync();
    var repairedCount = SqliteSchemaVersioning.RecoverMissingRubricKeyPoints(db);
    var healedEqs = await db.ExamQuestions.AsNoTracking().Include(eq => eq.Question).Where(eq => eq.ExamId == exam.Id).ToListAsync();
    Check(repairedCount == 1 && healedEqs.All(eq => !string.IsNullOrWhiteSpace(eq.Question?.KeyPoints) &&
            string.IsNullOrWhiteSpace(eq.GetContent().KeyPoints) &&
            eq.GetRubricCriteria().Select(c => c.Title).SequenceEqual([eq.GetContent().CloCode == "CLO1" ? "Dong goi" : "Ke thua"]) &&
            eq.GetContent().CorrectOption != "D"),
        "BUG-04: recovery repairs bank only and preserves frozen question, answer and KeyPoints");
    Check(healedEqs.All(eq =>
    {
        using var before = JsonDocument.Parse(beforeRecovery[eq.Id]);
        using var after = JsonDocument.Parse(eq.SnapshotJson!);
        return before.RootElement.EnumerateObject().Where(p => p.Name != "RubricCriteria").All(p =>
            after.RootElement.GetProperty(p.Name).GetRawText() == p.Value.GetRawText());
    }), "BUG-04: every original frozen property survives criteria-only enrichment");
    var recoveredSnapshots = healedEqs.OrderBy(eq => eq.Id).Select(eq => eq.SnapshotJson).ToArray();
    Check(SqliteSchemaVersioning.RecoverMissingRubricKeyPoints(db) == 0 &&
        db.ExamQuestions.Where(eq => eq.ExamId == exam.Id).OrderBy(eq => eq.Id).Select(eq => eq.SnapshotJson).ToArray()
            .SequenceEqual(recoveredSnapshots), "BUG-04: recovery is idempotent and keeps existing criteria snapshots");

    var frozenExisting = linkedExamQuestions[0];
    var preservedJson = frozenExisting.SnapshotJson;
    frozenExisting.Question!.KeyPoints = null;
    await db.SaveChangesAsync();
    Check(SqliteSchemaVersioning.RecoverMissingRubricKeyPoints(db) == 1 && frozenExisting.SnapshotJson == preservedJson,
        "BUG-04: recovery never rewrites a snapshot with existing criteria, even when bank needs repair");
    var originalDraft = await db.RubricDrafts.SingleAsync(d => d.Id == draftId);
    await db.Entry(originalDraft).ReloadAsync(); // Approval claims the draft with conditional SQL.
    var consumedAt = originalDraft.ConsumedAtUtc;
    originalDraft.ConsumedAtUtc = null;
    frozenExisting.Question.KeyPoints = null;
    await db.SaveChangesAsync();
    Check(SqliteSchemaVersioning.RecoverMissingRubricKeyPoints(db) == 0 && frozenExisting.Question.KeyPoints == null,
        "BUG-04: recovery does not invent rubric from an unapproved draft");
    originalDraft.ConsumedAtUtc = consumedAt;
    await db.SaveChangesAsync();
    SqliteSchemaVersioning.RecoverMissingRubricKeyPoints(db);

    // BUG-05: AI Rubric generate -> list -> approve -> student Exam submission AI suggestion with ExamId
    var codeQuestion = new Question { SubjectId = subj.Id, Type = "code", QuestionText = "Implement a function to count the items.", IsApproved = true };
    db.Questions.Add(codeQuestion);
    await db.SaveChangesAsync();
    db.ExamQuestions.Add(new ExamQuestion { ExamId = exam.Id, QuestionId = codeQuestion.Id, SnapshotJson = ExamQuestion.Capture(codeQuestion) });
    await db.SaveChangesAsync();
    var essayQuestion = healedEqs.OrderBy(eq => eq.Id).First().GetContent();
    var gradeCalls = new List<(string Question, string Expected, string Kind)>();
    var m3Stub = new Module3QuestionStub
    {
        GradeRespond = request =>
        {
            var kind = request["submission_kind"]!.GetValue<string>();
            // Match Module 3's GradeRequest enum; an unknown kind is rejected on the wire.
            if (kind is not ("typed" or "handwritten_transcript" or "code"))
                return Module3Result.Fail(422, "VALIDATION_ERROR", "Invalid submission_kind.");
            gradeCalls.Add((request["question"]!.GetValue<string>(), request["expected_answer"]!.GetValue<string>(), kind));
            return new Module3Result
            {
                Ok = true,
                StatusCode = 200,
                Body = new System.Text.Json.Nodes.JsonObject
                {
                    ["suggested_total"] = kind == "code" ? 6.0 : 8.5,
                    ["max_score"] = 10.0,
                    ["feedback"] = "Gợi ý theo Rubric AI."
                }
            };
        }
    };
    var aiGenJson = SerializeOk(await lcms.GenerateAiRubric(new GenerateAiRubricDto
    {
        SubjectId = subj.Id,
        ExamId = exam.Id,
        Question = essayQuestion.QuestionText,
        ExpectedAnswer = "Đóng gói che giấu dữ liệu với private/public; kế thừa tái sử dụng lớp cha."
    }, m3Stub));
    using var aiGenDoc = JsonDocument.Parse(aiGenJson);
    var aiRubricId = aiGenDoc.RootElement.GetProperty("rubric").GetProperty("Id").GetInt32();
    var aiListJson = SerializeOk(await lcms.ListAiRubrics(subj.Id, null, null, exam.Id));
    Check(aiListJson.Contains($"\"ExamId\":{exam.Id}", StringComparison.Ordinal),
        "BUG-05: GET /ai-rubrics?examId=... lists AI rubrics bound to an Exam");

    var savedAiRubric = await db.AiRubrics.SingleAsync(r => r.Id == aiRubricId);
    SerializeOk(await lcms.UpdateAiRubric(aiRubricId, new UpdateAiRubricDto
    {
        Question = essayQuestion.QuestionText,
        ExpectedAnswer = "Đáp án mẫu đã chỉnh sửa về private/public và lớp cha.",
        Rubric = System.Text.Json.Nodes.JsonNode.Parse(savedAiRubric.RubricJson)!.AsObject()
    }, m3Stub));
    Check(savedAiRubric.ExamId == exam.Id && savedAiRubric.Status == "Draft" &&
        savedAiRubric.ExamQuestionSourceId == essayQuestion.Id &&
        savedAiRubric.ExpectedAnswer.Contains("chỉnh sửa"), "BUG-05: editing AI rubric retains its question binding and Draft status");
    Check(HasStatus(await lcms.GenerateAiRubric(new GenerateAiRubricDto
    {
        SubjectId = subj.Id, ExamId = exam.Id, Question = "Not a question in this exam", ExpectedAnswer = "Valid expected answer"
    }, m3Stub), 400), "Graphify: rejects an exam rubric not bound to an assigned question");
    Check(HasStatus(await lcms.GenerateAiRubric(new GenerateAiRubricDto
    {
        SubjectId = subj.Id, ExamId = int.MaxValue,
        Question = "Valid exam question", ExpectedAnswer = "Valid expected answer"
    }, m3Stub), 400), "BUG-05: rejects Exam outside authorized subject target");
    Check(HasStatus(await lcms.GenerateAiRubric(new GenerateAiRubricDto
    {
        SubjectId = subj.Id, ExamId = exam.Id, InClassAssessmentId = 1,
        Question = "Valid exam question", ExpectedAnswer = "Valid expected answer"
    }, m3Stub), 400), "BUG-05: rejects ambiguous Exam and assessment targets");
    SerializeOk(await lcms.ApproveAiRubric(aiRubricId, m3Stub));
    Check(savedAiRubric.ExamId == exam.Id && savedAiRubric.Status == "Approved",
        "BUG-05: approval retains Exam target");
    using (var generatedCode = JsonDocument.Parse(SerializeOk(await lcms.GenerateAiRubric(new GenerateAiRubricDto
    {
        SubjectId = subj.Id, ExamId = exam.Id, Question = codeQuestion.QuestionText, ExpectedAnswer = "Return the collection count."
    }, m3Stub))))
    {
        var codeRubricId = generatedCode.RootElement.GetProperty("rubric").GetProperty("Id").GetInt32();
        SerializeOk(await lcms.ApproveAiRubric(codeRubricId, m3Stub));
    }
    Check(await db.AiRubrics.CountAsync(r => r.ExamId == exam.Id && r.Status == "Approved" &&
        r.ExamQuestionSourceId.HasValue) == 2, "Graphify: approving a rubric does not unapprove a different question's rubric");
    db.Students.Add(new Student { StudentCode = "DTC500", FullName = "Nguyen V5" });
    await db.SaveChangesAsync();

    var stuCtrl = new StudentController(db, null!, null!)
    {
        ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(new ClaimsIdentity(
                    [new Claim(ClaimTypes.Role, "Student"), new Claim("StudentCode", "DTC500")], "test"))
            }
        }
    };
    var startDto = new StartExamDto { ExamId = exam.Id, StudentCode = "DTC500", AccessCode = exam.AccessCode };
    var started = SerializeOk(await stuCtrl.StartExam(startDto));
    var examSession = await db.ExamSessions.SingleAsync(s => s.ExamId == exam.Id && s.StudentCode == "DTC500");
    var pinnedJson = examSession.AiRubricSnapshotJson;
    var originalEssayKey = savedAiRubric.ExpectedAnswer;
    using (var lateDraft = JsonDocument.Parse(SerializeOk(await lcms.GenerateRubricQuestions(new GenerateRubricDto
    {
        SubjectId = subj.Id, ExamId = exam.Id, DocumentId = rubricDoc.Id,
        Criteria = [new RubricCriterionInputDto { Title = "Late criterion", Points = 10 }]
    }, rubricCache))))
    {
        var lateId = lateDraft.RootElement.GetProperty("draftId").GetString()!;
        var countBeforeApprove = await db.ExamQuestions.CountAsync(x => x.ExamId == exam.Id);
        Check(HasStatus(await lcms.ApproveRubricDraft(new ApproveRubricDraftDto { DraftId = lateId }, rubricCache), 409) &&
              await db.ExamQuestions.CountAsync(x => x.ExamId == exam.Id) == countBeforeApprove &&
              !await db.RubricDrafts.AnyAsync(x => x.Id == lateId && x.ConsumedAtUtc.HasValue),
            "H01: cannot add draft questions to an exam with an existing attempt");
    }
    Check(pinnedJson != null && JsonDocument.Parse(pinnedJson).RootElement.EnumerateArray().Any(r =>
        r.GetProperty("ExpectedAnswer").GetString() == originalEssayKey) &&
        !started.Contains("ExpectedAnswer") && !started.Contains("RubricJson"),
        "H01: exam join pins rubric without sending its payload to the student");
    var codeLiveRubric = await db.AiRubrics.SingleAsync(r => r.ExamQuestionSourceId == codeQuestion.Id && r.Status == "Approved");
    savedAiRubric.ExpectedAnswer = "NEW LIVE ANSWER MUST NOT AFFECT EXISTING SESSION";
    db.AiRubrics.Remove(codeLiveRubric);
    await db.SaveChangesAsync();
    SerializeOk(await stuCtrl.StartExam(startDto));
    Check(examSession.AiRubricSnapshotJson == pinnedJson, "H01: resume retains the original rubric after update or deletion");
    m3Stub.GradeDelay = TimeSpan.FromMilliseconds(150);
    var elapsed = System.Diagnostics.Stopwatch.StartNew();
    var slowDto = new SubmitExamDto
    {
        SessionId = examSession.Id,
        Answers = healedEqs.Select(eq => new AnswerSubmissionDto
        {
            QuestionId = eq.QuestionId,
            EssayAnswer = "Đóng gói dùng access modifier private/public; kế thừa cho phép lớp con mở rộng lớp cha."
        }).Append(new AnswerSubmissionDto { QuestionId = codeQuestion.Id, CodeAnswer = "return items.Count;" }).ToList()
    };
    using var competingDb = new ApplicationDbContext(options);
    using var disconnect = new CancellationTokenSource();
    var duplicate = new StudentController(competingDb, null!, null!)
    {
        ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext
            { User = stuCtrl.HttpContext.User, RequestAborted = disconnect.Token } }
    };
    var loser = duplicate.SubmitExam(slowDto, new Module3QuestionStub { GradeDelay = TimeSpan.FromSeconds(10) });
    Check(!loser.IsCompleted, "QA03 duplicate is waiting on fake AI");
    SerializeOk(await stuCtrl.SubmitExam(slowDto, m3Stub));
    disconnect.Cancel();
    Check(HasStatus(await loser, 409) && HasStatus(await stuCtrl.SubmitExam(slowDto, m3Stub), 400) &&
        await db.ExamSessions.AsNoTracking().AnyAsync(s => s.Id == examSession.Id && s.Status == "Submitted" &&
            s.AiRubricSnapshotJson == pinnedJson) &&
        !await db.ExamSessionAudits.AnyAsync(a => a.ExamSessionId == examSession.Id),
        "QA03 disconnected contender and replay cannot replace receipt, snapshot or duplicate grade audit");
    elapsed.Stop();
    Console.WriteLine($"METRIC exam submit questions=3 module3_calls={gradeCalls.Count} delay_ms=150 elapsed_ms={elapsed.ElapsedMilliseconds}");
    m3Stub.GradeDelay = TimeSpan.Zero;
    var gradedSessionAnswers = await db.ExamAnswers.AsNoTracking().Where(a => a.ExamSessionId == examSession.Id).ToListAsync();
    Check(gradedSessionAnswers.Count == 3 &&
        gradedSessionAnswers.All(a => a.GradingStatus == "PendingReview" && a.Score == 0) &&
        gradedSessionAnswers.Single(a => a.QuestionId == essayQuestion.Id).AiSuggestedScore == 8.5 &&
        gradedSessionAnswers.Single(a => a.QuestionId == codeQuestion.Id).AiSuggestedScore == 6 &&
        gradedSessionAnswers.Single(a => a.QuestionId != essayQuestion.Id && a.QuestionId != codeQuestion.Id).AiSuggestedScore == null &&
        gradeCalls.Count == 2 && gradeCalls.Contains((essayQuestion.QuestionText, originalEssayKey, "typed")) &&
        gradeCalls.Contains((codeQuestion.QuestionText, "Return the collection count.", "code")) && examSession.Score == 0,
        "Graphify: essay/code send their own frozen prompts and rubric, without leaking suggested points into totals");

    // GRD-03: Pending review must not reveal an unpublished comment; Final must expose it.
    examSession.LecturerFeedback = "Official lecturer feedback fixture";
    await db.SaveChangesAsync();

    using (var pending = JsonDocument.Parse(SerializeOk(await stuCtrl.GetStudentHistory("DTC500"))))
    {
        var item = pending.RootElement.EnumerateArray().Single(x => x.GetProperty("Id").GetInt32() == examSession.Id);
        Check(item.GetProperty("Score").ValueKind == JsonValueKind.Null &&
            item.GetProperty("LecturerFeedback").ValueKind == JsonValueKind.Null,
            "UAT-GRD-03: pending score and lecturer feedback remain unpublished");
    }

    SerializeOk(await lcms.OverrideScore(new DetailedOverrideScoreDto
    {
        SessionId = examSession.Id,
        NewScore = 8.5,
        LecturerFeedback = "Official lecturer feedback fixture",
        QuestionScores = gradedSessionAnswers.Select(a => new QuestionScoreItemDto
            { AnswerId = a.Id, Score = 8.5 }).ToList()
    }));
    using (var final = JsonDocument.Parse(SerializeOk(await stuCtrl.GetStudentHistory("DTC500"))))
    {
        var item = final.RootElement.EnumerateArray().Single(x => x.GetProperty("Id").GetInt32() == examSession.Id);
        Check(item.GetProperty("Score").GetDouble() == 8.5 &&
            item.GetProperty("GradingStatus").GetString() == "Final" &&
            item.GetProperty("LecturerFeedback").GetString() == "Official lecturer feedback fixture",
            "UAT-GRD-03: Student history returns the published score and official lecturer feedback");
    }
    SerializeOk(await lcms.ReopenSession(examSession.Id));
    SerializeOk(await stuCtrl.StartExam(startDto));
    Check(examSession.AiRubricSnapshotJson == pinnedJson, "H01: lecturer reopen retains the original rubric version");
    m3Stub.GradeRespond = _ => Module3Result.Fail(503, "AI_UNAVAILABLE", "Synthetic rubric service outage");
    var differentGuideClient = new StudentController(db, new ExamTestAiClient(), null!)
    {
        ControllerContext = stuCtrl.ControllerContext
    };
    SerializeOk(await differentGuideClient.SubmitExam(new SubmitExamDto
    {
        SessionId = examSession.Id,
        Answers = [new AnswerSubmissionDto { QuestionId = essayQuestion.Id, EssayAnswer = "Fixture during rubric outage" }]
    }, m3Stub));
    var outageAnswer = await db.ExamAnswers.AsNoTracking().SingleAsync(a =>
        a.ExamSessionId == examSession.Id && a.QuestionId == essayQuestion.Id);
    Check(outageAnswer.AiSuggestedScore == null && outageAnswer.GradingStatus == "PendingReview",
        "H01: rubric service outage never switches a pinned essay to a different scoring guide");

    foreach (var fault in new[] { 429, 503, 504 })
    {
        SerializeOk(await lcms.ReopenSession(examSession.Id));
        SerializeOk(await stuCtrl.StartExam(startDto));
        using var handler = new GradingFaultHandler(fault);
        using var http = new HttpClient(handler);
        var client = handler.CreateClient(http);
        SerializeOk(await differentGuideClient.SubmitExam(new SubmitExamDto
        {
            SessionId = examSession.Id,
            Answers = [new AnswerSubmissionDto { QuestionId = essayQuestion.Id, EssayAnswer = "Fault fixture" },
                new AnswerSubmissionDto { QuestionId = codeQuestion.Id, CodeAnswer = "return 1;" }]
        }, client));
        var saved = await db.ExamSessions.AsNoTracking().Include(s => s.Answers).SingleAsync(s => s.Id == examSession.Id);
        Check(handler.Kinds.Order().SequenceEqual(new[] { "code", "typed" }) &&
            (fault != 504 || handler.Cancelled == 2) &&
            saved.Status == "Submitted" && saved.GradingStatus == "PendingReview" && saved.Score == 0 &&
            saved.AiRubricSnapshotJson == pinnedJson && saved.Answers.Count == 3 &&
            saved.Answers.Any(a => a.EssayAnswer == "Fault fixture") && saved.Answers.Any(a => a.CodeAnswer == "return 1;") &&
            saved.Answers.All(a => a.AiSuggestedScore == null && a.LecturerScore == null && a.Score == 0),
            $"WEB07 {(fault == 504 ? "timeout" : fault)} preserves essay, code and snapshot with no official grade");
    }
}

// Exercise the exact v7 -> v8 upgrade on a disposable SQLite snapshot, retaining an old approved rubric.
using (var legacy = new SqliteConnection("Data Source=:memory:"))
using (var upgraded = new SqliteConnection("Data Source=:memory:"))
{
    legacy.Open();
    upgraded.Open();
    SqliteSchemaVersioning.ApplyThrough(legacy, 7);
    using (var cmd = legacy.CreateCommand())
    {
        cmd.CommandText = """
            INSERT INTO AiRubrics (SubjectId, ExamId, AssessmentContext, QuestionText, ExpectedAnswer,
                RubricJson, Status, Grounded, CreatedByEmail, CreatedAtUtc, UpdatedAtUtc)
            VALUES (1, 7, 'in_class', 'Legacy synthetic prompt', 'Legacy key',
                '{}', 'Approved', 0, 'qa@example.invalid', '2026-12-18T00:00:00Z', '2026-12-18T00:00:00Z');
            """;
        cmd.ExecuteNonQuery();
    }
    static bool AtBoundary(SqliteConnection db, int version)
    {
        using var cmd = db.CreateCommand();
        cmd.CommandText = """
            SELECT (SELECT MAX(Version) FROM SchemaMigrations),
                (SELECT COUNT(*) FROM pragma_table_info('AiRubrics') WHERE name='ExamQuestionSourceId'),
                (SELECT COUNT(*) FROM pragma_table_info('ExamSessions') WHERE name='AiRubricSnapshotJson') +
                (SELECT COUNT(*) FROM pragma_table_info('HomeSubmissions') WHERE name='AiRubricSnapshotJson') +
                (SELECT COUNT(*) FROM pragma_table_info('ExamRoomSessions') WHERE name='GradingSnapshotJson') +
                (SELECT COUNT(*) FROM pragma_table_info('CodeSubmissions') WHERE name IN ('AiCriteriaJson','AiFlags')),
                (SELECT COUNT(*) FROM AiRubrics WHERE ExamId=7 AND QuestionText='Legacy synthetic prompt'
                    AND ExpectedAnswer='Legacy key' AND Status='Approved' AND RubricJson='{}'),
                (SELECT COUNT(*) FROM pragma_foreign_key_check);
            """;
        using var row = cmd.ExecuteReader();
        return row.Read() && row.GetInt32(0) == version && row.GetInt32(1) == (version >= 8 ? 1 : 0) &&
            row.GetInt32(2) == (version >= 9 ? 5 : 0) && row.GetInt32(3) == 1 && row.GetInt32(4) == 0;
    }
    Check(AtBoundary(legacy, 7), "WEB06 v7 fixture has original rubric and no v8/v9 additions");
    legacy.BackupDatabase(upgraded);
    SqliteSchemaVersioning.ApplyThrough(upgraded, 8);
    using var read = upgraded.CreateCommand();
    read.CommandText = "SELECT COUNT(*) FROM AiRubrics WHERE ExamQuestionSourceId IS NULL";
    Check(AtBoundary(upgraded, 8) && (long)read.ExecuteScalar()! == 1,
        "WEB06 v7 to v8 preserves rubric without guessing question binding");
    SqliteSchemaVersioning.ApplyThrough(upgraded, 9);
    SqliteSchemaVersioning.ApplyThrough(upgraded, 9);
    Check(AtBoundary(upgraded, 9) && (long)read.ExecuteScalar()! == 1,
        "WEB06 v8 to v9 preserves unbound rubric across repeat migration");
}

await RubricSnapshotTests.RunAsync(Check);
Console.WriteLine("All stage 6 index checks and stage 7 LCMS flow checks passed.");

sealed class SmokeEnvironment(string name) : IWebHostEnvironment
{
    public string EnvironmentName { get; set; } = name;
    public string ApplicationName { get; set; } = "backend_api_smoke";
    public string WebRootPath { get; set; } = string.Empty;
    public IFileProvider WebRootFileProvider { get; set; } = new NullFileProvider();
    public string ContentRootPath { get; set; } = Path.GetTempPath();
    public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
}
