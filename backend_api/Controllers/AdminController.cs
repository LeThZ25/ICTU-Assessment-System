using System.Security.Claims;
using System.Text.Json;
using backend_api.Data;
using backend_api.Models;
using backend_api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace backend_api.Controllers;

public sealed class AdminUserDto
{
    public string Email { get; set; } = string.Empty;
    public string FullName { get; set; } = string.Empty;
    public string Role { get; set; } = "Student";
    public string? StudentCode { get; set; }
    public string Department { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public bool IsActive { get; set; } = true;
    public string? Password { get; set; }
}

public sealed class AssignLecturerDto
{
    public int LecturerUserId { get; set; }
}

[ApiController]
[Route("api/admin")]
[Authorize(Roles = "Admin")]
public sealed class AdminController(ApplicationDbContext db) : ControllerBase
{
    [HttpGet("users")]
    public async Task<IActionResult> ListUsers()
    {
        var users = await db.Users.AsNoTracking().OrderBy(u => u.Role)
            .ThenBy(u => u.FullName).Select(u => new
            {
                u.Id, u.Email, u.FullName, u.Role, u.StudentCode,
                u.AuthProvider, u.Department, u.Title, u.IsActive, u.CreatedAt,
                HasPassword = u.PasswordHash != null
            }).ToListAsync();
        return Ok(users);
    }

    [HttpGet("classes")]
    public async Task<IActionResult> ListClasses()
    {
        var classes = await db.CourseClasses.AsNoTracking()
            .OrderBy(c => c.ClassCode).Select(c => new
            {
                c.Id, c.ClassCode, c.ClassName, c.SubjectId,
                SubjectCode = c.Subject == null ? "" : c.Subject.Code,
                SubjectName = c.Subject == null ? "" : c.Subject.Name,
                c.LecturerName, c.LecturerEmail, c.Semester, c.AcademicYear
            }).ToListAsync();
        return Ok(classes);
    }

    // A subject may be referenced even by tables without an EF foreign key (drafts and lessons).
    private IQueryable<Subject> UnusedSubjects() => db.Subjects.Where(s =>
        !db.CourseClasses.Any(c => c.SubjectId == s.Id) &&
        !db.Documents.Any(d => d.SubjectId == s.Id) &&
        !db.Lessons.Any(l => l.SubjectId == s.Id) &&
        !db.Questions.Any(q => q.SubjectId == s.Id) &&
        !db.Exams.Any(e => e.SubjectId == s.Id) &&
        !db.InClassAssessments.Any(a => a.SubjectId == s.Id) &&
        !db.HomeAssignments.Any(a => a.SubjectId == s.Id) &&
        !db.AiRubrics.Any(r => r.SubjectId == s.Id) &&
        !db.RubricDrafts.Any(r => r.SubjectId == s.Id));

    [HttpGet("subjects")]
    public async Task<IActionResult> ListSubjects()
    {
        var unused = UnusedSubjects();
        var subjects = await db.Subjects.AsNoTracking().OrderBy(s => s.Code).ThenBy(s => s.Id)
            .Select(s => new { s.Id, s.Code, s.Name, CanDelete = unused.Any(u => u.Id == s.Id) }).ToListAsync();
        return Ok(subjects);
    }

    [HttpDelete("subjects/{id:int}")]
    public async Task<IActionResult> DeleteSubject(int id)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        var subject = await db.Subjects.AsNoTracking().Where(s => s.Id == id)
            .Select(s => new { s.Id, s.Code, s.Name }).FirstOrDefaultAsync();
        if (subject == null)
            return NotFound(new { code = "SUBJECT_NOT_FOUND", message = "Không tìm thấy học phần." });

        // The database evaluates the dependency guard in the DELETE, not only in an earlier read.
        var affected = await UnusedSubjects().Where(s => s.Id == id).ExecuteDeleteAsync();
        if (affected != 1)
            return Conflict(new { code = "SUBJECT_IN_USE",
                message = "Không thể xóa: học phần đã có lớp, tài liệu, câu hỏi, bài đánh giá hoặc dữ liệu liên quan." });

        AddAudit("DeleteSubject", "Subject", id, JsonSerializer.Serialize(subject), "{\"deleted\":true}");
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(new { success = true, id });
    }

    [HttpGet("audit")]
    public async Task<IActionResult> ListAudit([FromQuery] int limit = 100)
    {
        var audits = await db.AdminAudits.AsNoTracking()
            .OrderByDescending(a => a.ChangedAtUtc).ThenByDescending(a => a.Id)
            .Take(Math.Clamp(limit, 1, 200)).ToListAsync();
        return Ok(audits);
    }

    [HttpPost("users")]
    public async Task<IActionResult> CreateUser([FromBody] AdminUserDto dto)
    {
        var error = Validate(dto);
        if (error != null) return BadRequest(new { message = error });
        var email = dto.Email.Trim().ToLowerInvariant();
        var key = email.ToUpperInvariant();
        if (await db.Users.AnyAsync(u => u.Email.ToUpper() == key))
            return Conflict(new { message = "Email đã tồn tại trong hệ thống." });
        if (dto.Role == "Student" && await db.Users.AnyAsync(u =>
                u.Role == "Student" && u.StudentCode == dto.StudentCode!.Trim().ToUpperInvariant()))
            return Conflict(new { message = "Mã sinh viên đã thuộc về tài khoản khác." });

        await using var tx = await db.Database.BeginTransactionAsync();
        var user = new UserAccount
        {
            Email = email, FullName = dto.FullName.Trim(), Role = dto.Role,
            StudentCode = dto.Role == "Student" ? dto.StudentCode!.Trim().ToUpperInvariant() : null,
            AuthProvider = Provider(email), Department = dto.Department.Trim(),
            Title = dto.Title.Trim(), IsActive = dto.IsActive
        };
        if (!string.IsNullOrEmpty(dto.Password)) AccountPasswords.Set(user, dto.Password);
        db.Users.Add(user);
        if (user.Role == "Student" && !await db.Students.AnyAsync(s => s.StudentCode == user.StudentCode))
            db.Students.Add(new Student { StudentCode = user.StudentCode!, FullName = user.FullName });
        await db.SaveChangesAsync();
        AddAudit("CreateAccount", "UserAccount", user.Id, null, Snapshot(user));
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(new { user.Id, user.Email, user.Role });
    }

    [HttpPut("users/{id:int}")]
    public async Task<IActionResult> UpdateUser(int id, [FromBody] AdminUserDto dto)
    {
        var user = await db.Users.FirstOrDefaultAsync(u => u.Id == id);
        if (user == null) return NotFound();
        var error = Validate(dto);
        if (error != null) return BadRequest(new { message = error });
        if (!string.Equals(user.Email.Trim(), dto.Email.Trim(), StringComparison.OrdinalIgnoreCase))
            return BadRequest(new { message = "Email là định danh tài khoản và không thể thay đổi." });
        if (user.Role == "Student" && dto.Role == "Student" &&
            !string.Equals(user.StudentCode, dto.StudentCode?.Trim(), StringComparison.OrdinalIgnoreCase))
            return BadRequest(new { message = "Mã sinh viên đã gắn với lịch sử học tập và không thể thay đổi." });
        if (dto.Role == "Student" && await db.Users.AnyAsync(u =>
                u.Id != id && u.Role == "Student" && u.StudentCode == dto.StudentCode!.Trim().ToUpperInvariant()))
            return Conflict(new { message = "Mã sinh viên đã thuộc về tài khoản khác." });

        var actor = User.FindFirstValue(ClaimTypes.Email);
        if (string.Equals(user.Email, actor, StringComparison.OrdinalIgnoreCase) &&
            (dto.Role != "Admin" || !dto.IsActive))
            return BadRequest(new { message = "Không thể tự thu hồi quyền quản trị của phiên hiện tại." });
        if (user.Role == "Admin" && (dto.Role != "Admin" || !dto.IsActive) &&
            await db.Users.CountAsync(u => u.Role == "Admin" && u.IsActive) <= 1)
            return Conflict(new { message = "Phải duy trì ít nhất một quản trị viên đang hoạt động." });
        if (user.Role == "Lecturer" && (dto.Role != "Lecturer" || !dto.IsActive) &&
            await db.CourseClasses.AnyAsync(c => c.LecturerEmail == user.Email))
            return Conflict(new { message = "Hãy chuyển lớp học cho giảng viên khác trước khi thu hồi tài khoản." });

        await using var tx = await db.Database.BeginTransactionAsync();
        var before = Snapshot(user);
        user.FullName = dto.FullName.Trim();
        user.Role = dto.Role;
        user.StudentCode = dto.Role == "Student" ? dto.StudentCode!.Trim().ToUpperInvariant() : null;
        user.AuthProvider = Provider(user.Email);
        user.Department = dto.Department.Trim();
        user.Title = dto.Title.Trim();
        user.IsActive = dto.IsActive;
        if (!string.IsNullOrEmpty(dto.Password))
        {
            AccountPasswords.Set(user, dto.Password);
            AddAudit("ResetPassword", "UserAccount", user.Id, null,
                JsonSerializer.Serialize(new { passwordChanged = true }));
        }
        if (user.Role == "Student" && !await db.Students.AnyAsync(s => s.StudentCode == user.StudentCode))
            db.Students.Add(new Student { StudentCode = user.StudentCode!, FullName = user.FullName });
        AddAudit("UpdateAccount", "UserAccount", user.Id, before, Snapshot(user));
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(new { user.Id, user.Email, user.Role, user.IsActive });
    }

    [HttpPut("classes/{id:int}/lecturer")]
    public async Task<IActionResult> AssignLecturer(int id, [FromBody] AssignLecturerDto dto)
    {
        if (dto == null) return BadRequest(new { message = "Thiếu thông tin giảng viên." });
        var courseClass = await db.CourseClasses.FirstOrDefaultAsync(c => c.Id == id);
        if (courseClass == null) return NotFound();
        var lecturer = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == dto.LecturerUserId);
        if (lecturer == null || lecturer.Role != "Lecturer" || !lecturer.IsActive)
            return BadRequest(new { message = "Hãy chọn giảng viên đang hoạt động." });

        await using var tx = await db.Database.BeginTransactionAsync();
        var before = JsonSerializer.Serialize(new { courseClass.LecturerEmail, courseClass.LecturerName });
        courseClass.LecturerEmail = lecturer.Email;
        courseClass.LecturerName = lecturer.FullName;
        AddAudit("AssignLecturer", "CourseClass", courseClass.Id, before,
            JsonSerializer.Serialize(new { courseClass.LecturerEmail, courseClass.LecturerName }));
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(new { courseClass.Id, courseClass.LecturerEmail, courseClass.LecturerName });
    }

    private static string? Validate(AdminUserDto dto)
    {
        if (dto == null) return "Thiếu dữ liệu tài khoản.";
        if (!string.IsNullOrEmpty(dto.Password) && AccountPasswords.Validate(dto.Password) is string passwordError)
            return passwordError;
        if (string.IsNullOrWhiteSpace(dto.FullName) || dto.FullName.Trim().Length is < 2 or > 160 ||
            dto.Department == null || dto.Department.Length > 200 || dto.Title == null || dto.Title.Length > 100)
            return "Tên hoặc thông tin đơn vị không hợp lệ.";
        if (dto.Role is not ("Student" or "Lecturer" or "Admin"))
            return "Vai trò không hợp lệ.";
        if (string.IsNullOrWhiteSpace(dto.Email)) return "Email không hợp lệ.";
        var email = dto.Email.Trim().ToLowerInvariant();
        if (email.Length > 254 || email.Count(c => c == '@') != 1 ||
            (!email.EndsWith("@ictu.edu.vn") && !email.EndsWith("@ms.ictu.edu.vn")))
            return "Email phải thuộc tên miền ICTU.";
        if (dto.Role != "Student" && !email.EndsWith("@ictu.edu.vn"))
            return "Email giảng viên/quản trị phải thuộc @ictu.edu.vn.";
        if (dto.Role == "Student" &&
            (string.IsNullOrWhiteSpace(dto.StudentCode) || dto.StudentCode.Trim().Length > 40 ||
             !email.StartsWith(dto.StudentCode.Trim().ToLowerInvariant() + "@")))
            return "Email sinh viên phải tương ứng với mã sinh viên.";
        return null;
    }

    private static string Provider(string email) => email.EndsWith("@ms.ictu.edu.vn", StringComparison.OrdinalIgnoreCase)
        ? "Microsoft" : "Google";

    private static string Snapshot(UserAccount user) => JsonSerializer.Serialize(new
    {
        user.Email, user.FullName, user.Role, user.StudentCode,
        user.AuthProvider, user.Department, user.Title, user.IsActive
    });

    private void AddAudit(string action, string targetType, int targetId, string? before, string after) =>
        db.AdminAudits.Add(new AdminAudit
        {
            ActorEmail = User.FindFirstValue(ClaimTypes.Email) ?? string.Empty,
            Action = action, TargetType = targetType, TargetId = targetId,
            BeforeJson = before ?? string.Empty, AfterJson = after
        });
}
