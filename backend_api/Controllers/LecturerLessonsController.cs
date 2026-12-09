using backend_api.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace backend_api.Controllers;

public class SaveLessonDto
{
    public string Title { get; set; } = string.Empty;
    public string Content { get; set; } = string.Empty;
    public int? AcademicDocumentId { get; set; }
    public int BaseVersion { get; set; }
}

public class PublishLessonDto
{
    public int RevisionId { get; set; }
}

public partial class LecturerController
{
    [HttpGet("classes/{classId}/lessons")]
    public async Task<IActionResult> GetClassLessons(int classId)
    {
        if (!await CanManageClass(classId)) return Forbid();
        var lessons = await _db.Lessons.AsNoTracking().Where(l => l.CourseClassId == classId)
            .OrderByDescending(l => l.Id).ToListAsync();
        var ids = lessons.Select(l => l.Id).ToList();
        var revisions = await _db.LessonRevisions.AsNoTracking().Where(r => ids.Contains(r.LessonId))
            .OrderByDescending(r => r.Version).ToListAsync();
        return Ok(lessons.Select(l => new
        {
            id = l.Id, classId = l.CourseClassId, publishedRevisionId = l.PublishedRevisionId,
            revisions = revisions.Where(r => r.LessonId == l.Id).Select(r => new
            {
                id = r.Id, version = r.Version, title = r.Title, content = r.Content,
                academicDocumentId = r.AcademicDocumentId, createdAtUtc = r.CreatedAtUtc
            })
        }).ToList());
    }

    [HttpPost("classes/{classId}/lessons")]
    public async Task<IActionResult> CreateLesson(int classId, [FromBody] SaveLessonDto dto)
    {
        var courseClass = await _db.CourseClasses.AsNoTracking().FirstOrDefaultAsync(c => c.Id == classId);
        if (courseClass == null) return NotFound();
        if (!await CanManageClass(classId)) return Forbid();
        var invalid = await ValidateLessonInput(dto, courseClass.SubjectId);
        if (invalid != null) return invalid;

        await using var transaction = await _db.Database.BeginTransactionAsync();
        var lesson = new Lesson
        {
            CourseClassId = classId, SubjectId = courseClass.SubjectId,
            CreatedByEmail = LecturerEmailKey ?? string.Empty
        };
        _db.Lessons.Add(lesson);
        await _db.SaveChangesAsync();
        var revision = NewRevision(lesson.Id, 1, dto);
        _db.LessonRevisions.Add(revision);
        await _db.SaveChangesAsync();
        await transaction.CommitAsync();
        return Ok(new { lessonId = lesson.Id, revisionId = revision.Id, version = 1 });
    }

    [HttpPost("lessons/{lessonId}/revisions")]
    public async Task<IActionResult> ReviseLesson(int lessonId, [FromBody] SaveLessonDto dto)
    {
        var lesson = await _db.Lessons.FirstOrDefaultAsync(l => l.Id == lessonId);
        if (lesson == null) return NotFound();
        if (!await CanManageClass(lesson.CourseClassId)) return Forbid();
        var invalid = await ValidateLessonInput(dto, lesson.SubjectId);
        if (invalid != null) return invalid;

        await using var transaction = await _db.Database.BeginTransactionAsync();
        var latestVersion = await _db.LessonRevisions.Where(r => r.LessonId == lessonId)
            .MaxAsync(r => r.Version);
        if (dto.BaseVersion != latestVersion)
            return StatusCode(409, new { message = "Bài học đã có phiên bản mới. Hãy tải lại trước khi chỉnh sửa." });
        var revision = NewRevision(lessonId, latestVersion + 1, dto);
        _db.LessonRevisions.Add(revision);
        await _db.SaveChangesAsync();
        await transaction.CommitAsync();
        return Ok(new { lessonId, revisionId = revision.Id, version = revision.Version });
    }

    [HttpPost("lessons/{lessonId}/publish")]
    public async Task<IActionResult> PublishLesson(int lessonId, [FromBody] PublishLessonDto dto)
    {
        var lesson = await _db.Lessons.FirstOrDefaultAsync(l => l.Id == lessonId);
        if (lesson == null) return NotFound();
        if (!await CanManageClass(lesson.CourseClassId)) return Forbid();
        var revision = await _db.LessonRevisions.AsNoTracking()
            .FirstOrDefaultAsync(r => r.Id == dto.RevisionId && r.LessonId == lessonId);
        if (revision == null) return BadRequest(new { message = "Phiên bản không thuộc bài học này." });
        if (revision.AcademicDocumentId.HasValue && !await _db.Documents.AnyAsync(d =>
                d.Id == revision.AcademicDocumentId.Value && d.SubjectId == lesson.SubjectId &&
                d.FilePath != null && d.FilePath != ""))
            return StatusCode(409, new { message = "Tài liệu của phiên bản này chưa sẵn sàng để công bố." });
        lesson.PublishedRevisionId = revision.Id;
        await _db.SaveChangesAsync();
        return Ok(new { lessonId, publishedRevisionId = revision.Id, version = revision.Version });
    }

    private async Task<IActionResult?> ValidateLessonInput(SaveLessonDto? dto, int subjectId)
    {
        if (dto == null || string.IsNullOrWhiteSpace(dto.Title) || dto.Title.Length > 180 ||
            dto.Content == null || dto.Content.Length > 50000 ||
            (string.IsNullOrWhiteSpace(dto.Content) && !dto.AcademicDocumentId.HasValue))
            return BadRequest(new { message = "Nhập tiêu đề (tối đa 180 ký tự) và nội dung hoặc tài liệu học phần." });
        if (dto.AcademicDocumentId.HasValue && !await _db.Documents.AnyAsync(d =>
                d.Id == dto.AcademicDocumentId.Value && d.SubjectId == subjectId))
            return BadRequest(new { message = "Tài liệu không thuộc học phần của lớp." });
        return null;
    }

    private static LessonRevision NewRevision(int lessonId, int version, SaveLessonDto dto) => new()
    {
        LessonId = lessonId, Version = version, Title = dto.Title.Trim(),
        Content = dto.Content.Trim(), AcademicDocumentId = dto.AcademicDocumentId
    };
}
