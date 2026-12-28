using backend_api.Data;
using backend_api.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Data.Sqlite;
using System.Security.Cryptography;

// Run only in a new temporary directory. Refuse any existing file.
using (File.Open("fixture.db", FileMode.CreateNew)) {}
using var db = new ApplicationDbContext(new DbContextOptionsBuilder<ApplicationDbContext>()
    .UseSqlite("Data Source=fixture.db;Pooling=False").Options);
SqliteSchemaVersioning.Migrate(db, true);

var exam = db.Exams.First();
var link = db.ExamQuestions.First(x => x.ExamId == exam.Id);
link.SnapshotJson = ExamQuestion.Capture(db.Questions.Single(x => x.Id == link.QuestionId));
var now = new DateTime(2026,12,28,7,0,0,DateTimeKind.Utc).AddTicks(1234567);
exam.RequiresOtp = true;
exam.IsActive = true;
exam.AccessCode = RandomNumberGenerator.GetInt32(100000).ToString("D6");
exam.OtpIssuedAtUtc = now;
exam.OtpExpiresAtUtc = now.AddMinutes(10);
const string rubric = """{"criteria":[{"criterion_id":"A","max_points":10}],"note":"Giữ nguyên"}""";
var session = new ExamSession { ExamId=exam.Id, StudentCode="QA-PG", StartTime=now, EndTime=now.AddMinutes(1),
    Score=8.5, Status="Submitted", GradingStatus="Final", AiRubricSnapshotJson="["+rubric+"]" };
session.Answers.Add(new ExamAnswer { QuestionId=link.QuestionId, Score=8.5, LecturerScore=8.5,
    AiSuggestedScore=6.25, EssayAnswer="Dòng 1, 'UTC'\r\nDòng 2", GradingStatus="Final" });
db.Add(session);
db.Add(new ExamOtpAudit { ExamId=exam.Id, Action="Opened", Actor="QA", OtpExpiresAtUtc=exam.OtpExpiresAtUtc });
db.Add(new AdminAudit { Action="Test", TargetId=exam.Id, ActorEmail="qa@example.invalid", BeforeJson="{}", AfterJson=rubric });
var home = new HomeAssignment { CourseClassId=exam.CourseClassId!.Value, SubjectId=exam.SubjectId, Title="QA", DeadlineUtc=now };
db.Add(home);
db.SaveChanges();
db.Add(new HomeSubmission { HomeAssignmentId=home.Id, StudentCode="QA-PG", Result="Pending",
    AiRubricSnapshotJson=rubric, AiSuggestedResult="Fail", RawPercent=12.5 });
db.Add(new ExamSessionAudit { ExamSessionId=session.Id, Action="Review", ActorEmail="qa@example.invalid", BeforeJson="{}", AfterJson=rubric });
db.SaveChanges();
var room = new ExamRoomSession {
    InClassAssessment = new InClassAssessment { SubjectId=exam.SubjectId, Title="QA code" },
    CourseClassId=home.CourseClassId, SessionOtp=RandomNumberGenerator.GetInt32(1000000).ToString("D6"),
    OtpExpiresAtUtc=now.AddMinutes(5), GradingSnapshotJson=rubric };
db.Add(room);
db.Add(new AiRubric { SubjectId=exam.SubjectId, ExamId=exam.Id, ExamQuestionSourceId=link.QuestionId,
    RubricJson=rubric, Status="Approved", ApprovedAtUtc=now });
db.Add(new HomeAssignmentQuestion { HomeAssignmentId=home.Id, QuestionId=link.QuestionId, SnapshotJson=link.SnapshotJson });
db.SaveChanges();
db.Add(new CodeSubmission { ExamRoomSessionId=room.Id, StudentCode="QA-PG", FileSize=3000000000L, OriginalFileName="qa.cs" });
db.SaveChanges();
