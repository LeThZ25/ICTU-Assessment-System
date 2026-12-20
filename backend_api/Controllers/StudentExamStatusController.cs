using System;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace backend_api.Controllers;

public partial class StudentController
{
    [HttpGet("exam-sessions/{sessionId:int}/submission-status")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> GetOwnExamSubmissionStatus(int sessionId)
    {
        var studentCode = AuthenticatedStudentCode;
        if (string.IsNullOrWhiteSpace(studentCode))
            return Forbid();

        var attempt = await _db.ExamSessions.AsNoTracking()
            .Where(s => s.Id == sessionId && s.StudentCode.Trim().ToUpper() == studentCode)
            .Select(s => new { s.Id, s.ExamId, s.Status, s.EndTime, s.GradingStatus, s.Score })
            .SingleOrDefaultAsync(HttpContext.RequestAborted);

        if (attempt == null)
            return NotFound(new { success = false, code = "NOT_FOUND" });

        var submitted = attempt.Status == "Submitted" && attempt.EndTime.HasValue;
        var submittedAtUtc = submitted
            ? DateTime.SpecifyKind(attempt.EndTime!.Value, DateTimeKind.Utc)
            : (DateTime?)null;

        return Ok(new
        {
            success = true,
            sessionId = attempt.Id,
            examId = attempt.ExamId,
            submitted,
            submittedAtUtc,
            receiptId = submittedAtUtc.HasValue ? $"IAS-{attempt.Id}-{submittedAtUtc.Value.Ticks}" : null,
            gradingStatus = submitted ? attempt.GradingStatus : null,
            score = submitted && (attempt.GradingStatus is "Final" or "AutoGraded")
                ? attempt.Score : (double?)null
        });
    }
}