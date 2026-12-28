using System.Security.Claims;
using System.Text;
using System.Text.Json;
using backend_api.Controllers;
using backend_api.Data;
using backend_api.Hubs;
using backend_api.Models;
using backend_api.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

internal static class ExamGroupATests
{
    public static async Task RunAsync(Action<bool, string> check)
    {
        var databasePath = Path.Combine(Path.GetTempPath(), "ictu-exam-group-a-" + Guid.NewGuid().ToString("N") + ".db");
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseSqlite($"Data Source={databasePath};Default Timeout=5").Options;
        try
        {
            await using var db = new ApplicationDbContext(options);
            await db.Database.EnsureCreatedAsync();
            db.Subjects.Add(new Subject { Id = 91, Code = "GROUPA", Name = "Group A tests" });
            db.CourseClasses.Add(new CourseClass
            {
                Id = 91, SubjectId = 91, ClassCode = "GROUPA.01", ClassName = "Group A test class",
                LecturerEmail = "lecturer@ictu.edu.vn"
            });
            db.ClassEnrollments.Add(new ClassEnrollment
            {
                CourseClassId = 91, StudentCode = "SV001", StudentName = "Student one"
            });
            db.Questions.AddRange(
                new Question { Id = 9101, SubjectId = 91, Type = "mcq", QuestionText = "Correct A", CorrectOption = "A", IsApproved = true },
                new Question { Id = 9102, SubjectId = 91, Type = "code", QuestionText = "Write code", IsApproved = true },
                new Question { Id = 9103, SubjectId = 91, Type = "essay", QuestionText = "AI failure", KeyPoints = "FAIL", IsApproved = true },
                new Question { Id = 9104, SubjectId = 91, Type = "essay", QuestionText = "AI suggestion", KeyPoints = "SUGGEST", IsApproved = true },
                new Question { Id = 9105, SubjectId = 91, Type = "mcq", QuestionText = "Unanswered B", CorrectOption = "B", IsApproved = true });
            foreach (var (examId, questionIds) in new (int Id, int[] Questions)[]
            {
                (9201, [9101, 9102, 9103, 9104, 9105]),
                (9202, [9101]), (9203, [9101]), (9204, [9101]),
                (9205, [9101]), (9206, [9103])
            })
            {
                db.Exams.Add(new Exam
                {
                    Id = examId, SubjectId = 91, CourseClassId = 91, Title = $"Test exam {examId}",
                    AccessCode = "ACCESS", DurationMinutes = 30, IsActive = true
                });
                foreach (var questionId in questionIds)
                    db.ExamQuestions.Add(new ExamQuestion
                    {
                        ExamId = examId, QuestionId = questionId,
                        SnapshotJson = ExamQuestion.Capture(db.Questions.Local.Single(q => q.Id == questionId))
                    });
            }
            await db.SaveChangesAsync();

            var hub = new SilentExamHubContext();
            var ai = new ExamTestAiClient();
            var student = CreateStudent(db, ai, hub);
            var lecturer = CreateLecturer(db, hub);

            var firstStart = await student.StartExam(Start(9201));
            var firstJson = ParseOk(firstStart);
            var mixedId = firstJson.GetProperty("SessionId").GetInt32();
            var originalStart = firstJson.GetProperty("StartTime").GetDateTime();
            db.ChangeTracker.Clear();
            var resumed = ParseOk(await student.StartExam(Start(9201)));
            check(resumed.GetProperty("SessionId").GetInt32() == mixedId &&
                  resumed.GetProperty("StartTime").GetDateTime() == originalStart &&
                  resumed.GetProperty("ExpiresAtUtc").GetDateTime() == originalStart.AddMinutes(30) &&
                  resumed.GetProperty("ExpiresAtUtc").GetDateTime().Kind == DateTimeKind.Utc,
                  "A2: resuming exam from persisted SQLite data preserves its UTC deadline");

            var mixedSubmission = await student.SubmitExam(new SubmitExamDto
            {
                SessionId = mixedId,
                Answers =
                [
                    new AnswerSubmissionDto { QuestionId = 9101, SelectedOption = "A" },
                    new AnswerSubmissionDto { QuestionId = 9102, CodeAnswer = new string('x', 1000) },
                    new AnswerSubmissionDto { QuestionId = 9103, EssayAnswer = "AI service unavailable" },
                    new AnswerSubmissionDto { QuestionId = 9104, EssayAnswer = "AI proposed grade" }
                ]
            });
            var mixedResult = ParseOk(mixedSubmission);
            check(mixedResult.GetProperty("Score").ValueKind == JsonValueKind.Null &&
                  mixedResult.GetProperty("GradingStatus").GetString() == "PendingReview",
                  "A3: submission with code and essay has no official score");
            var mixedSession = await db.ExamSessions.Include(s => s.Answers).SingleAsync(s => s.Id == mixedId);
            var answers = mixedSession.Answers.ToDictionary(a => a.QuestionId);
            check(mixedSession.GradingStatus == "PendingReview" && mixedSession.Score == 2 &&
                  answers[9101].Score == 10 && answers[9105].Score == 0 &&
                  answers[9102].Score == 0 && answers[9102].GradingStatus == "PendingReview" &&
                  answers[9103].GradingStatus == "PendingReview" &&
                  answers[9103].AiFeedback!.Contains("chờ giảng viên") &&
                  answers[9104].Score == 0 && answers[9104].AiSuggestedScore == 6,
                  "A3: exact MCQ, code pending, AI failure pending, AI suggestion, full denominator");

            var pendingReport = ParseOk(await lecturer.GetExamReport(9201));
            check(pendingReport.GetProperty("PendingReviewCount").GetInt32() == 1 &&
                  pendingReport.GetProperty("AverageScore").ValueKind == JsonValueKind.Null &&
                  pendingReport.GetProperty("Sessions")[0].GetProperty("Score").ValueKind == JsonValueKind.Null,
                  "A3: report excludes unreviewed scores");
            check(pendingReport.GetProperty("CloAchievement").GetProperty("CLO1")
                      .GetProperty("PassRate").ValueKind == JsonValueKind.Null,
                  "A3: CLO achievement is pending until grades are confirmed");
            var pendingCsv = await lecturer.ExportScores(9201) as FileContentResult;
            check(pendingCsv != null && Encoding.UTF8.GetString(pendingCsv.FileContents).Contains("Chờ chấm"),
                "A3: CSV export marks pending review");
            var pendingDetail = ParseOk(await lecturer.GetSubmissionDetail(mixedId));
            check(pendingDetail.GetProperty("Session").GetProperty("OfficialScore").ValueKind == JsonValueKind.Null,
                "A3: lecturer detail identifies an unconfirmed result");

            lecturer.ControllerContext.HttpContext.User = LecturerIdentity("other@ictu.edu.vn");
            check(await lecturer.GetSessionHistory(mixedId) is ForbidResult &&
                  await lecturer.GetSubmissionDetail(mixedId) is ForbidResult &&
                  await lecturer.OverrideScore(new DetailedOverrideScoreDto { SessionId = mixedId, NewScore = 10 }) is ForbidResult &&
                  await lecturer.ReopenSession(mixedId) is ForbidResult &&
                  await lecturer.ForceSubmitSession(mixedId) is ForbidResult &&
                  await lecturer.ExtendExamTime(9201, new ExtendTimeDto { AdditionalMinutes = 5 }) is ForbidResult,
                  "A4: unrelated lecturer cannot view, grade, reopen, force-submit, or extend exam");
            lecturer.ControllerContext.HttpContext.User = LecturerIdentity("lecturer@ictu.edu.vn");

            check(IsBadRequest(await lecturer.OverrideScore(new DetailedOverrideScoreDto
            {
                SessionId = mixedId, NewScore = 3.2
            })), "A3: pending answer requires a lecturer grade before finalization");
            var gradedQuestions = new List<QuestionScoreItemDto>
            {
                new() { QuestionId = 9102, Score = 8, Comment = "Code reviewed" },
                new() { QuestionId = 9103, Score = 9 },
                new() { QuestionId = 9104, Score = 7 }
            };
            check(IsBadRequest(await lecturer.OverrideScore(new DetailedOverrideScoreDto
            {
                SessionId = mixedId, NewScore = 9, QuestionScores = gradedQuestions
            })) && mixedSession.GradingStatus == "PendingReview",
                "A4: mismatched per-question and total scores are rejected atomically");
            ParseOk(await lecturer.OverrideScore(new DetailedOverrideScoreDto
            {
                SessionId = mixedId, NewScore = 6.8, QuestionScores = gradedQuestions,
                LecturerFeedback = "First review"
            }));
            check(mixedSession.Score == 6.8 && mixedSession.GradingStatus == "Final" &&
                  answers[9102].LecturerScore == 8 && answers[9104].Score == 0 && answers[9104].AiSuggestedScore == 6 &&
                  answers[9104].LecturerScore == 7 && mixedSession.OriginalScore == 3.2,
                  "A3/A4: proposed, lecturer, original, and official scores are preserved separately");
            ParseOk(await lecturer.OverrideScore(new DetailedOverrideScoreDto
            {
                SessionId = mixedId, NewScore = 6.6,
                QuestionScores = [new QuestionScoreItemDto { QuestionId = 9102, Score = 7 }],
                LecturerFeedback = "Second review"
            }));
            var history = ParseOk(await lecturer.GetSessionHistory(mixedId));
            check(history.GetArrayLength() == 2 && history.EnumerateArray().All(a =>
                a.GetProperty("Action").GetString() == "OverrideScore" &&
                a.GetProperty("ActorEmail").GetString() == "LECTURER@ICTU.EDU.VN" &&
                a.GetProperty("BeforeJson").GetString()!.Contains("Answers") &&
                a.GetProperty("AfterJson").GetString()!.Contains("Answers")),
                "A4: every score adjustment records actor, timestamps, and before/after answers");
            var reviewedReport = ParseOk(await lecturer.GetExamReport(9201));
            check(reviewedReport.GetProperty("GradedSubmissions").GetInt32() == 1 &&
                  reviewedReport.GetProperty("AverageScore").GetDouble() == 6.6,
                  "A3: final score is included in report only after review");

            ParseOk(await lecturer.ReopenSession(mixedId));
            var reopenedSession = await db.ExamSessions.Include(s => s.Answers).SingleAsync(s => s.Id == mixedId);
            var reopenedHistory = ParseOk(await lecturer.GetSessionHistory(mixedId));
            var reopenAudit = reopenedHistory.EnumerateArray().Single(a => a.GetProperty("Action").GetString() == "ReopenSession");
            check(reopenedSession.Status == "InExam" && reopenedSession.StartTime > originalStart &&
                  reopenedSession.Answers.Count == 0 &&
                  reopenAudit.GetProperty("BeforeJson").GetString()!.Contains("AI service unavailable") &&
                  reopenAudit.GetProperty("BeforeJson").GetString()!.Contains("Second review"),
                  "A4: reopening archives the previous attempt with all answers and grades");
            var reopenedCsv = await lecturer.ExportScores(9201) as FileContentResult;
            check(reopenedCsv != null &&
                  !Encoding.UTF8.GetString(reopenedCsv.FileContents).Contains("SV001"),
                  "A4: reopened active attempts are excluded from official CSV results");
            var reopenStart = ParseOk(await student.StartExam(Start(9201)));
            check(reopenStart.GetProperty("SessionId").GetInt32() == mixedId &&
                  reopenStart.GetProperty("StartTime").GetDateTime() == reopenedSession.StartTime,
                  "A2/A4: a reopened attempt resumes at its new server-side start time");

            var graceId = ParseOk(await student.StartExam(Start(9202))).GetProperty("SessionId").GetInt32();
            var graceSession = await db.ExamSessions.FindAsync(graceId);
            graceSession!.StartTime = DateTime.UtcNow.AddMinutes(-30).AddSeconds(-30);
            await db.SaveChangesAsync();
            check(ParseOk(await student.SubmitExam(new SubmitExamDto
            {
                SessionId = graceId, Answers = [new AnswerSubmissionDto { QuestionId = 9101, SelectedOption = "A" }]
            })).GetProperty("Score").GetDouble() == 10,
                  "A2: submission within 60-second grace is accepted");

            var expiredId = ParseOk(await student.StartExam(Start(9203))).GetProperty("SessionId").GetInt32();
            var expiredSession = await db.ExamSessions.FindAsync(expiredId);
            expiredSession!.StartTime = DateTime.UtcNow.AddMinutes(-31).AddSeconds(-2);
            await db.SaveChangesAsync();
            var expiredResult = await student.SubmitExam(new SubmitExamDto
            {
                SessionId = expiredId, Answers = [new AnswerSubmissionDto { QuestionId = 9101, SelectedOption = "A" }]
            });
            check(expiredResult is ObjectResult { StatusCode: 409 } denied &&
                  JsonSerializer.Serialize(denied.Value).Contains("SESSION_EXPIRED") &&
                  !await db.ExamAnswers.AnyAsync(a => a.ExamSessionId == expiredId),
                  "A2: after grace backend rejects with SESSION_EXPIRED and saves nothing");

            var blankId = ParseOk(await student.StartExam(Start(9204))).GetProperty("SessionId").GetInt32();
            var blankSession = await db.ExamSessions.FindAsync(blankId);
            blankSession!.StartTime = DateTime.UtcNow.AddMinutes(-30).AddSeconds(-10);
            await db.SaveChangesAsync();
            check(ParseOk(await student.SubmitExam(new SubmitExamDto { SessionId = blankId, Force = true }))
                      .GetProperty("Score").GetDouble() == 0,
                  "A2: timed-out blank submission is recorded as zero during grace");

            var forcedId = ParseOk(await student.StartExam(Start(9205))).GetProperty("SessionId").GetInt32();
            check(ParseOk(await lecturer.ExtendExamTime(9205, new ExtendTimeDto { AdditionalMinutes = 7 }))
                      .GetProperty("newDurationMinutes").GetInt32() == 37 &&
                  ParseOk(await student.StartExam(Start(9205))).GetProperty("ExpiresAtUtc").GetDateTime() ==
                      (await db.ExamSessions.FindAsync(forcedId))!.StartTime.AddMinutes(37),
                  "A2: lecturer extension updates active session expiry without resetting start time");
            check(ParseOk(await lecturer.ForceSubmitSession(forcedId))
                      .GetProperty("score").GetDouble() == 0 &&
                  await db.ExamSessions.AnyAsync(s => s.Id == forcedId && s.Status == "Submitted") &&
                  await lecturer.ForceSubmitSession(forcedId) is ObjectResult { StatusCode: 409 },
                  "A2: force-submit is persistent and idempotent");

            // Two requests use independent contexts and the same durable SQLite database.
            var concurrentId = ParseOk(await student.StartExam(Start(9206))).GetProperty("SessionId").GetInt32();
            var synchronizedAi = new ExamTestAiClient(synchronizeTwoGrades: true);
            async Task<IActionResult> SubmitConcurrently()
            {
                await using var submissionDb = new ApplicationDbContext(options);
                var submissionController = CreateStudent(submissionDb, synchronizedAi, hub);
                return await submissionController.SubmitExam(new SubmitExamDto
                {
                    SessionId = concurrentId,
                    Answers = [new AnswerSubmissionDto { QuestionId = 9103, EssayAnswer = "Concurrent answer" }]
                });
            }
            var concurrentResults = await Task.WhenAll(SubmitConcurrently(), SubmitConcurrently());
            check(concurrentResults.Count(r => r is OkObjectResult) == 1 &&
                  concurrentResults.Count(r => r is ObjectResult { StatusCode: 409 or 400 }) == 1 &&
                  await db.ExamAnswers.CountAsync(a => a.ExamSessionId == concurrentId) == 1,
                  "A2: concurrent submissions yield one success and exactly one persisted answer");
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            foreach (var suffix in new[] { "", "-shm", "-wal" })
            {
                var path = databasePath + suffix;
                if (File.Exists(path)) File.Delete(path);
            }
        }
    }

    private static StartExamDto Start(int examId) => new()
    {
        ExamId = examId, StudentCode = "SV001", AccessCode = "ACCESS"
    };

    private static StudentController CreateStudent(ApplicationDbContext db, IAiServiceClient ai, IHubContext<ExamHub> hub) =>
        new(db, ai, hub)
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(
                    [new Claim(ClaimTypes.Role, "Student"), new Claim("StudentCode", "SV001")], "test")) }
            }
        };

    private static LecturerController CreateLecturer(ApplicationDbContext db, IHubContext<ExamHub> hub) =>
        new(db, new ExamTestAiClient(), hub)
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext { User = LecturerIdentity("lecturer@ictu.edu.vn") }
            }
        };

    private static ClaimsPrincipal LecturerIdentity(string email) =>
        new(new ClaimsIdentity([new Claim(ClaimTypes.Role, "Lecturer"), new Claim(ClaimTypes.Email, email)], "test"));

    private static bool IsBadRequest(IActionResult result) => result is BadRequestObjectResult;

    private static JsonElement ParseOk(IActionResult result)
    {
        if (result is not OkObjectResult ok)
            throw new InvalidOperationException($"Expected OK but received {result.GetType().Name}");
        return JsonSerializer.SerializeToElement(ok.Value);
    }
}

internal sealed class ExamTestAiClient(bool synchronizeTwoGrades = false) : IAiServiceClient
{
    private readonly TaskCompletionSource _bothStarted = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private int _gradeCalls;
    public AiGenerateResult? GenerateResult { get; set; }
    public AiUploadResult? UploadResult { get; set; }
    public AiGradeResult GradeResult { get; set; } = new() { Success = true, Score = 6, Ai_Feedback = "AI suggested 6" };
    public int UploadCount { get; private set; }
    public string? UploadedText { get; private set; }

    public async Task<AiUploadResult?> UploadDocumentAsync(string filename, Stream stream)
    {
        using var reader = new StreamReader(stream, leaveOpen: true);
        UploadedText = await reader.ReadToEndAsync();
        UploadCount++;
        return UploadResult;
    }
    public Task<AiGenerateResult?> GenerateQuestionsAsync(string subject, string? docId, int numMcq, int numEssay, string difficulty, string? topicFocus = null, string? cloDistribution = null) =>
        Task.FromResult(GenerateResult);
    public Task<string?> OralChatAsync(string studentId, int examId, string message, string context, string currentQuestion = "") =>
        Task.FromResult<string?>(null);

    public async Task<AiGradeResult?> GradeSubmissionAsync(string questionText, string keyPoints, string studentAnswer, string subject)
    {
        if (synchronizeTwoGrades)
        {
            if (Interlocked.Increment(ref _gradeCalls) == 2) _bothStarted.TrySetResult();
            await _bothStarted.Task.WaitAsync(TimeSpan.FromSeconds(15));
        }
        if (keyPoints == "FAIL") throw new InvalidOperationException("Simulated AI outage");
        return GradeResult;
    }
}

internal sealed class SilentExamHubContext : IHubContext<ExamHub>
{
    public IHubClients Clients { get; } = new SilentHubClients();
    public IGroupManager Groups { get; } = new SilentGroupManager();

    private sealed class SilentHubClients : IHubClients
    {
        private static readonly IClientProxy Proxy = new SilentClientProxy();
        public IClientProxy All => Proxy;
        public IClientProxy AllExcept(IReadOnlyList<string> excludedConnectionIds) => Proxy;
        public IClientProxy Client(string connectionId) => Proxy;
        public IClientProxy Clients(IReadOnlyList<string> connectionIds) => Proxy;
        public IClientProxy Group(string groupName) => Proxy;
        public IClientProxy GroupExcept(string groupName, IReadOnlyList<string> excludedConnectionIds) => Proxy;
        public IClientProxy Groups(IReadOnlyList<string> groupNames) => Proxy;
        public IClientProxy User(string userId) => Proxy;
        public IClientProxy Users(IReadOnlyList<string> userIds) => Proxy;
    }

    private sealed class SilentClientProxy : IClientProxy
    {
        public Task SendCoreAsync(string method, object?[] args, CancellationToken cancellationToken = default) =>
            Task.CompletedTask;
    }

    private sealed class SilentGroupManager : IGroupManager
    {
        public Task AddToGroupAsync(string connectionId, string groupName, CancellationToken cancellationToken = default) => Task.CompletedTask;
        public Task RemoveFromGroupAsync(string connectionId, string groupName, CancellationToken cancellationToken = default) => Task.CompletedTask;
    }
}
