using System.Security.Claims;
using System.Text.Json;
using backend_api.Controllers;
using backend_api.Data;
using backend_api.Models;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

internal static class LessonPublicationTests
{
    public static async Task RunAsync(Action<bool, string> check)
    {
        var root = Path.Combine(Path.GetTempPath(), "ictu-lessons-" + Guid.NewGuid().ToString("N"));
        var resourceFolder = Path.Combine(root, "storage", "subjects", "1");
        Directory.CreateDirectory(resourceFolder);
        var filePath = Path.Combine(resourceFolder, "lesson.txt");
        await File.WriteAllTextAsync(filePath, "Teaching resource");

        try
        {
            using var connection = new SqliteConnection("Data Source=:memory:");
            await connection.OpenAsync();
            var options = new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(connection).Options;
            await using var db = new ApplicationDbContext(options);
            await db.Database.EnsureCreatedAsync();
            db.CourseClasses.AddRange(
                new CourseClass { Id = 501, SubjectId = 1, ClassCode = "LESSON.01", ClassName = "Lesson class", LecturerEmail = "lecturer@ictu.edu.vn" },
                new CourseClass { Id = 502, SubjectId = 1, ClassCode = "OTHER.01", ClassName = "Other class", LecturerEmail = "other@ictu.edu.vn" });
            db.ClassEnrollments.Add(new ClassEnrollment { CourseClassId = 501, StudentCode = "SV001", StudentName = "Student" });
            db.Documents.AddRange(
                new AcademicDocument { Id = 901, SubjectId = 1, Filename = "lesson.txt", FilePath = filePath },
                new AcademicDocument { Id = 902, SubjectId = 2, Filename = "other.txt", FilePath = filePath });
            await db.SaveChangesAsync();

            var lecturer = Lecturer(db, "lecturer@ictu.edu.vn");
            var outsider = Lecturer(db, "other@ictu.edu.vn");
            var student = Student(db, "sv001");
            var unenrolled = Student(db, "SV999");

            check(Status(await outsider.CreateLesson(501, new SaveLessonDto { Title = "Private", Content = "Draft" })) == 403,
                "Lessons: only the assigned lecturer can create a class lesson");
            check(Status(await lecturer.CreateLesson(501, new SaveLessonDto
            {
                Title = "Wrong subject", Content = "Draft", AcademicDocumentId = 902
            })) == 400, "Lessons: cross-subject resource references are rejected");

            var created = Value(await lecturer.CreateLesson(501, new SaveLessonDto
            {
                Title = "Original lesson", Content = "Published content v1", AcademicDocumentId = 901
            }));
            var lessonId = created.GetProperty("lessonId").GetInt32();
            var firstRevisionId = created.GetProperty("revisionId").GetInt32();
            check(created.GetProperty("version").GetInt32() == 1,
                "Lessons: lecturer can save the first immutable draft revision");
            check(Value(await student.GetPublishedLessons(501)).GetArrayLength() == 0,
                "Lessons: unpublished drafts are hidden from enrolled students");
            check(Status(await unenrolled.GetPublishedLessons(501)) == 403,
                "Lessons: unenrolled students cannot view class lessons");
            check(Status(await outsider.GetClassLessons(501)) == 403,
                "Lessons: unauthorized lecturers cannot list private revisions");
            var versions = Value(await lecturer.GetClassLessons(501));
            check(versions.GetArrayLength() == 1 &&
                versions[0].GetProperty("revisions").GetArrayLength() == 1 &&
                versions[0].GetProperty("publishedRevisionId").ValueKind == JsonValueKind.Null,
                "Lessons: lecturer lists drafts with stable IDs and publish status");
            check(Status(await lecturer.PublishLesson(lessonId, new PublishLessonDto { RevisionId = firstRevisionId + 10000 })) == 400,
                "Lessons: publication rejects a revision outside its lesson");
            check(Status(await lecturer.PublishLesson(lessonId, new PublishLessonDto { RevisionId = firstRevisionId })) == 200,
                "Lessons: lecturer can publish an approved revision");

            var publishedV1 = Value(await student.GetPublishedLessons(501));
            check(publishedV1.GetArrayLength() == 1 &&
                publishedV1[0].GetProperty("version").GetInt32() == 1 &&
                publishedV1[0].GetProperty("content").GetString() == "Published content v1" &&
                publishedV1[0].GetProperty("resourceUrl").GetString()!.Contains($"/{lessonId}/resource"),
                "Lessons: enrolled students see published text and its resource URL");
            var environment = new SmokeEnvironment("Development") { ContentRootPath = root };
            check(await student.DownloadLessonResource(501, lessonId, environment) is PhysicalFileResult &&
                Status(await unenrolled.DownloadLessonResource(501, lessonId, environment)) == 403,
                "Lessons: published resources are downloadable only by enrolled students");

            check(Status(await lecturer.ReviseLesson(lessonId, new SaveLessonDto
            {
                Title = "Stale", Content = "Stale contents", BaseVersion = 0
            })) == 409, "Lessons: stale revision saves are rejected");
            check(Status(await outsider.ReviseLesson(lessonId, new SaveLessonDto
            {
                Title = "Unauthorized", Content = "No", BaseVersion = 1
            })) == 403, "Lessons: another lecturer cannot revise a class lesson");

            var revised = Value(await lecturer.ReviseLesson(lessonId, new SaveLessonDto
            {
                Title = "Updated lesson", Content = "Draft content v2", BaseVersion = 1
            }));
            var secondRevisionId = revised.GetProperty("revisionId").GetInt32();
            check(revised.GetProperty("version").GetInt32() == 2,
                "Lessons: edits create a new version instead of overwriting published content");
            var stillPublishedV1 = Value(await student.GetPublishedLessons(501));
            check(stillPublishedV1[0].GetProperty("version").GetInt32() == 1 &&
                stillPublishedV1[0].GetProperty("title").GetString() == "Original lesson",
                "Lessons: saving a newer draft does not silently publish it");
            check(Status(await lecturer.PublishLesson(lessonId, new PublishLessonDto { RevisionId = secondRevisionId })) == 200,
                "Lessons: lecturer can publish the newer version");
            var publishedV2 = Value(await student.GetPublishedLessons(501));
            check(publishedV2[0].GetProperty("version").GetInt32() == 2 &&
                publishedV2[0].GetProperty("content").GetString() == "Draft content v2",
                "Lessons: students see the updated revision only after publication");
            var revisionHistory = Value(await lecturer.GetClassLessons(501))[0].GetProperty("revisions");
            check(revisionHistory.GetArrayLength() == 2 &&
                revisionHistory[1].GetProperty("content").GetString() == "Published content v1",
                "Lessons: revisions preserve historical lesson content");
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    private static JsonElement Value(IActionResult result) =>
        result is OkObjectResult ok
            ? JsonSerializer.SerializeToElement(ok.Value)
            : throw new InvalidOperationException($"Expected OK, got {result.GetType().Name}");

    private static int Status(IActionResult result) => result switch
    {
        ObjectResult value => value.StatusCode ?? 200,
        ForbidResult => 403,
        _ => 0
    };

    private static LecturerController Lecturer(ApplicationDbContext db, string email) => new(db, null!, null!)
    {
        ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(new ClaimsIdentity(
                    [new Claim(ClaimTypes.Role, "Lecturer"), new Claim(ClaimTypes.Email, email)], "test"))
            }
        }
    };

    private static StudentController Student(ApplicationDbContext db, string code) => new(db, null!, null!)
    {
        ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(new ClaimsIdentity(
                    [new Claim(ClaimTypes.Role, "Student"), new Claim("StudentCode", code)], "test"))
            }
        }
    };
}
