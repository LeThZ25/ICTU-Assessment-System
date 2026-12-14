using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace backend_api.Controllers;

public partial class StudentController
{
    [HttpGet("classes/{classId}/lessons")]
    public async Task<IActionResult> GetPublishedLessons(int classId)
    {
        if (!await CanReadClassLessons(classId)) return Forbid();
        var published = await (from lesson in _db.Lessons.AsNoTracking()
            join revision in _db.LessonRevisions.AsNoTracking()
                on lesson.PublishedRevisionId equals revision.Id
            where lesson.CourseClassId == classId && revision.LessonId == lesson.Id
            orderby lesson.Id descending
            select new { lesson.Id, revision.Version, revision.Title, revision.Content,
                revision.AcademicDocumentId }).ToListAsync();
        var docIds = published.Where(p => p.AcademicDocumentId.HasValue)
            .Select(p => p.AcademicDocumentId!.Value).Distinct().ToList();
        var documents = await _db.Documents.AsNoTracking().Where(d => docIds.Contains(d.Id))
            .ToDictionaryAsync(d => d.Id, d => d.Filename);
        return Ok(published.Select(p => new
        {
            id = p.Id, version = p.Version, title = p.Title, content = p.Content,
            filename = p.AcademicDocumentId.HasValue && documents.TryGetValue(p.AcademicDocumentId.Value, out var filename)
                ? filename : null,
            resourceUrl = p.AcademicDocumentId.HasValue
                ? $"/api/student/classes/{classId}/lessons/{p.Id}/resource" : null
        }).ToList());
    }

    [HttpGet("classes/{classId}/lessons/{lessonId}/resource")]
    public async Task<IActionResult> DownloadLessonResource(int classId, int lessonId,
        [FromServices] IWebHostEnvironment env)
    {
        if (!await CanReadClassLessons(classId)) return Forbid();
        var resource = await (from lesson in _db.Lessons.AsNoTracking()
            join revision in _db.LessonRevisions.AsNoTracking()
                on lesson.PublishedRevisionId equals revision.Id
            join doc in _db.Documents.AsNoTracking()
                on revision.AcademicDocumentId equals doc.Id
            where lesson.Id == lessonId && lesson.CourseClassId == classId &&
                revision.LessonId == lesson.Id && doc.SubjectId == lesson.SubjectId
            select new { doc.FilePath, doc.Filename, doc.SubjectId }).FirstOrDefaultAsync();
        if (resource == null || string.IsNullOrWhiteSpace(resource.FilePath)) return NotFound();

        var configuredDb = HttpContext?.RequestServices?.GetService<Microsoft.Extensions.Configuration.IConfiguration>()?["Database:Path"];
        var altRoot = (!string.IsNullOrWhiteSpace(configuredDb) && Path.IsPathRooted(configuredDb))
            ? (Path.GetDirectoryName(configuredDb) ?? env.ContentRootPath)
            : env.ContentRootPath;
        var folder1 = Path.GetFullPath(Path.Combine(env.ContentRootPath, "storage", "subjects", resource.SubjectId.ToString()));
        var folder2 = Path.GetFullPath(Path.Combine(altRoot, "storage", "subjects", resource.SubjectId.ToString()));
        var resolved = Path.GetFullPath(Path.IsPathRooted(resource.FilePath)
            ? resource.FilePath : Path.Combine(env.ContentRootPath, resource.FilePath));
        if ((!resolved.StartsWith(folder1 + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) &&
             !resolved.StartsWith(folder2 + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) ||
            !System.IO.File.Exists(resolved)) return NotFound();
        return PhysicalFile(resolved, "application/octet-stream", Path.GetFileName(resource.Filename));
    }

    private async Task<bool> CanReadClassLessons(int classId)
    {
        var code = AuthenticatedStudentCode;
        if (string.IsNullOrWhiteSpace(code)) return false;
        return await _db.ClassEnrollments.AnyAsync(e => e.CourseClassId == classId &&
            e.StudentCode.Trim().ToUpper() == code);
    }
}
