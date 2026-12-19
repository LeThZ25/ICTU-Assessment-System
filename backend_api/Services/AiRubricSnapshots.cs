using System.Text.Json;
using System.Text.Json.Nodes;
using backend_api.Data;
using backend_api.Models;
using Microsoft.EntityFrameworkCore;

namespace backend_api.Services;

/// <summary>Server-owned, by-value copy. Source IDs are provenance, not mutable grading references.</summary>
internal sealed record AiRubricSnapshot(
    int SourceId, DateTime? ApprovedAtUtc, int? QuestionId, string QuestionText, string ExpectedAnswer, string RubricJson)
{
    public static AiRubricSnapshot Copy(AiRubric rubric) => new(
        rubric.Id, rubric.ApprovedAtUtc, rubric.ExamQuestionSourceId, rubric.QuestionText, rubric.ExpectedAnswer, rubric.RubricJson);

    public static T? Read<T>(string? json) where T : class
    {
        if (string.IsNullOrWhiteSpace(json)) return null;
        try { return JsonSerializer.Deserialize<T>(json); }
        catch (JsonException) { return null; }
    }

    public static bool CanGrade(string? json) => Read<AiRubricSnapshot>(json)?.GradingRubric() != null;

    public JsonObject? GradingRubric()
    {
        if (SourceId <= 0 || string.IsNullOrWhiteSpace(QuestionText)) return null;
        var rubric = GetRubric();
        if (rubric?["criteria"] is not JsonArray { Count: > 0 } criteria) return null;
        var ids = new HashSet<string>(StringComparer.Ordinal);
        foreach (var item in criteria)
        {
            if (item is not JsonObject criterion || Module3Payloads.Num(criterion["max_points"]) is not > 0)
                return null;
            var id = Module3Payloads.Str(criterion["criterion_id"])?.Trim();
            if (string.IsNullOrEmpty(id) || !ids.Add(id)) return null;
        }
        return rubric;
    }

    public JsonObject? GetRubric()
    {
        try
        {
            if (string.IsNullOrWhiteSpace(RubricJson) || JsonNode.Parse(RubricJson) is not JsonObject rubric) return null;
            rubric["status"] = "approved";
            return rubric;
        }
        catch (JsonException) { return null; }
    }
}

internal sealed record CodeRoomGradingSnapshot(
    AiRubricSnapshot? AiRubric, string Title, string Guide, bool HasGuide)
{
    public static CodeRoomGradingSnapshot? ReadValid(string? json)
    {
        var snapshot = AiRubricSnapshot.Read<CodeRoomGradingSnapshot>(json);
        if (snapshot == null) return null;
        if (snapshot.AiRubric != null) return snapshot.AiRubric.GradingRubric() != null ? snapshot : null;
        return !snapshot.HasGuide || string.IsNullOrWhiteSpace(snapshot.Title) || string.IsNullOrWhiteSpace(snapshot.Guide)
            ? null : snapshot;
    }
}

internal static class AiRubricSnapshots
{
    public static async Task<string?> CaptureHomeworkAsync(ApplicationDbContext db, int assignmentId)
    {
        var rubric = await db.AiRubrics.AsNoTracking()
            .Where(r => r.HomeAssignmentId == assignmentId && r.Status == "Approved")
            .OrderByDescending(r => r.ApprovedAtUtc).ThenByDescending(r => r.Id).FirstOrDefaultAsync();
        return rubric == null ? null : JsonSerializer.Serialize(AiRubricSnapshot.Copy(rubric));
    }

    public static async Task<string> CaptureExamAsync(ApplicationDbContext db, Exam exam,
        IReadOnlyCollection<ExamQuestion> membership)
    {
        var assigned = membership.ToDictionary(x => x.QuestionId, x => x.GetContent());
        var ids = assigned.Keys.ToList();
        var parentId = exam.ParentExamId ?? exam.Id;
        var candidates = await db.AiRubrics.AsNoTracking().Where(r =>
            (r.ExamId == exam.Id || r.ExamId == parentId) &&
            r.ExamQuestionSourceId.HasValue && ids.Contains(r.ExamQuestionSourceId.Value) && r.Status == "Approved")
            .OrderByDescending(r => r.ExamId == exam.Id).ThenByDescending(r => r.ApprovedAtUtc)
            .ThenByDescending(r => r.Id).ToListAsync();
        var chosen = candidates.Where(r => Normalize(r.QuestionText) == Normalize(assigned[r.ExamQuestionSourceId!.Value].QuestionText))
            .DistinctBy(r => r.ExamQuestionSourceId).Select(AiRubricSnapshot.Copy);
        return JsonSerializer.Serialize(chosen);
    }

    public static async Task<string> CaptureCodeRoomAsync(ApplicationDbContext db, InClassAssessment assessment)
    {
        var rubric = await db.AiRubrics.AsNoTracking()
            .Where(r => r.InClassAssessmentId == assessment.Id && r.Status == "Approved")
            .OrderByDescending(r => r.ApprovedAtUtc).ThenByDescending(r => r.Id).FirstOrDefaultAsync();
        var criteria = await db.RubricCriteria.AsNoTracking().Where(r => r.InClassAssessmentId == assessment.Id)
            .OrderBy(r => r.SortOrder).ThenBy(r => r.Id).ToListAsync();
        var codingQuestions = await db.Questions.AsNoTracking()
            .Where(q => q.InClassAssessmentId == assessment.Id && q.Type == "code" && q.IsApproved)
            .OrderBy(q => q.Id).ToListAsync();
        var guide = criteria.Count == 0
            ? "Chưa có rubric chi tiết; chỉ nhận xét sơ bộ dựa trên yêu cầu bài kiểm tra."
            : string.Join("\n", criteria.Select(c => $"- {c.Title}: {c.Points} điểm"));
        if (codingQuestions.Count > 0)
            guide += "\nCác câu hỏi lập trình được duyệt trong bài kiểm tra:\n" +
                string.Join("\n", codingQuestions.Select(q =>
                    $"Câu {q.Id}: {q.QuestionText}\nYêu cầu/đáp án gợi ý: {q.KeyPoints}\nBộ dữ liệu kiểm thử tham chiếu (chưa thực thi): {q.TestCasesJson}"));
        return JsonSerializer.Serialize(new CodeRoomGradingSnapshot(
            rubric == null ? null : AiRubricSnapshot.Copy(rubric), assessment.Title, guide,
            criteria.Count > 0 || codingQuestions.Count > 0));
    }

    private static string Normalize(string? text) => text?.ReplaceLineEndings("\n").Trim() ?? string.Empty;
}
