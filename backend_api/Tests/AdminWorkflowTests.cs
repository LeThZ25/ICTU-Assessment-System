using System.Security.Claims;
using backend_api.Controllers;
using backend_api.Data;
using backend_api.Models;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

internal static class AdminWorkflowTests
{
    public static async Task RunAsync(Action<bool, string> check)
    {
        using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        var options = new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(connection).Options;
        await using var db = new ApplicationDbContext(options);
        await db.Database.EnsureCreatedAsync();
        db.Users.Add(new UserAccount
        {
            Email = "admin@ictu.edu.vn", FullName = "System Admin", Role = "Admin"
        });
        db.CourseClasses.Add(new CourseClass
        {
            Id = 901, ClassCode = "ADMIN.01", ClassName = "Admin test class", SubjectId = 1
        });
        await db.SaveChangesAsync();

        var controller = new AdminController(db)
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity(
                        [new Claim(ClaimTypes.Role, "Admin"),
                         new Claim(ClaimTypes.Email, "admin@ictu.edu.vn")], "test"))
                }
            }
        };

        check(Status(await controller.CreateUser(null!)) == 400 &&
            Status(await controller.CreateUser(new AdminUserDto { FullName = null! })) == 400 &&
            Status(await controller.CreateUser(new AdminUserDto { FullName = "Invalid", Email = null! })) == 400,
            "Admin: malformed or missing user input is rejected cleanly");

        var lecturer = new AdminUserDto
        {
            Email = "lecturer.admin@ictu.edu.vn", FullName = "Assigned Lecturer", Role = "Lecturer"
        };
        check(Status(await controller.CreateUser(lecturer)) == 200 &&
            Status(await controller.CreateUser(lecturer)) == 409,
            "Admin: lecturer creation succeeds once and duplicate email is blocked");

        var student = new AdminUserDto
        {
            Email = "sv001@ms.ictu.edu.vn", FullName = "Enrolled Student", Role = "Student", StudentCode = "SV001"
        };
        check(Status(await controller.CreateUser(student)) == 200 &&
            await db.Students.AnyAsync(s => s.StudentCode == "SV001"),
            "Admin: student creation also provisions the student record");
        check(Status(await controller.CreateUser(new AdminUserDto
        {
            Email = "sv001@ictu.edu.vn", FullName = "Other Student", Role = "Student", StudentCode = "SV001"
        })) == 409, "Admin: student code cannot be assigned to two accounts");

        var studentUser = await db.Users.SingleAsync(u => u.StudentCode == "SV001");
        student.StudentCode = "SV002";
        check(Status(await controller.UpdateUser(studentUser.Id, student)) == 400,
            "Admin: identity-bound student codes cannot be modified");
        student.StudentCode = "SV001";
        check(Status(await controller.AssignLecturer(901, new AssignLecturerDto
        {
            LecturerUserId = studentUser.Id
        })) == 400 && Status(await controller.AssignLecturer(901, null!)) == 400,
            "Admin: only active lecturers can be assigned to a class");

        var lecturerUser = await db.Users.SingleAsync(u => u.Email == lecturer.Email);
        check(Status(await controller.AssignLecturer(901, new AssignLecturerDto
        {
            LecturerUserId = lecturerUser.Id
        })) == 200 &&
            (await db.CourseClasses.SingleAsync(c => c.Id == 901)).LecturerEmail == lecturer.Email,
            "Admin: assigning a lecturer updates class ownership");

        lecturer.IsActive = false;
        check(Status(await controller.UpdateUser(lecturerUser.Id, lecturer)) == 409,
            "Admin: an assigned lecturer cannot be disabled before reassignment");
        var admin = await db.Users.SingleAsync(u => u.Role == "Admin");
        check(Status(await controller.UpdateUser(admin.Id, new AdminUserDto
        {
            Email = admin.Email, FullName = admin.FullName, Role = "Admin", IsActive = false
        })) == 400, "Admin: current administrator cannot disable their own account");
        check(Status(await controller.ListUsers()) == 200 &&
            Status(await controller.ListClasses()) == 200 &&
            Status(await controller.ListAudit()) == 200 &&
            await db.AdminAudits.CountAsync() == 3 &&
            await db.AdminAudits.AllAsync(a => a.ActorEmail == "admin@ictu.edu.vn"),
            "Admin: user, class and audit views expose persisted administrator changes");

        db.Subjects.AddRange(
            new Subject { Id = 910, Code = "ADMIN-EMPTY", Name = "Empty test subject" },
            new Subject { Id = 911, Code = "ADMIN-DRAFT", Name = "Subject with a rubric draft" });
        db.RubricDrafts.Add(new RubricDraft { Id = "admin-subject-test", SubjectId = 911 });
        await db.SaveChangesAsync();

        var items = (OkObjectResult)await controller.ListSubjects();
        using var listed = System.Text.Json.JsonDocument.Parse(System.Text.Json.JsonSerializer.Serialize(items.Value));
        bool CanDelete(int id) => listed.RootElement.EnumerateArray()
            .Single(item => item.GetProperty("Id").GetInt32() == id).GetProperty("CanDelete").GetBoolean();
        check(CanDelete(910) && !CanDelete(1) && !CanDelete(911),
            "Admin subject list includes empty subjects and blocks classes and rubric drafts");
        check(Status(await controller.DeleteSubject(1)) == 409 &&
            Status(await controller.DeleteSubject(911)) == 409 &&
            await db.CourseClasses.AnyAsync(c => c.Id == 901) &&
            await db.RubricDrafts.AnyAsync(r => r.Id == "admin-subject-test"),
            "Admin subject deletion refuses linked records without cascading");
        check(Status(await controller.DeleteSubject(910)) == 200 &&
            Status(await controller.DeleteSubject(910)) == 404 &&
            !await db.Subjects.AnyAsync(s => s.Id == 910) &&
            await db.AdminAudits.CountAsync(a => a.Action == "DeleteSubject" &&
                a.TargetType == "Subject" && a.TargetId == 910 && a.ActorEmail == admin.Email) == 1,
            "Admin empty subject is deleted once and audited");
    }

    private static int Status(IActionResult result) => result switch
    {
        ObjectResult obj => obj.StatusCode ?? 200,
        ForbidResult => 403,
        _ => 0
    };
}
