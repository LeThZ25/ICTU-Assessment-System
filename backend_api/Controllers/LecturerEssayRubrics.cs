using System.Text.Json.Nodes;
using backend_api.Models;
using backend_api.Services;

namespace backend_api.Controllers;

public partial class LecturerController
{
    private sealed record EssayRubricResult(string? Text, Module3Result? Failure);

    private async Task<EssayRubricResult> BuildEssayRubricAsync(Subject subject, AiGeneratedQuestion question,
        List<AcademicDocument> documents, double maxScore, string criterionTitle, IModule3Client module3)
    {
        if (string.IsNullOrWhiteSpace(question.Key_Points))
            return new(null, Module3Result.Fail(503, "ANSWER_MISSING", "AI chưa trả đáp án tham khảo cho câu tự luận."));
        var context = Module3Payloads.CourseContext(subject);
        var chapters = BuildDirectDocumentExcerpts(documents, criterionTitle, null, null, 0, 20);
        chapters.Add(Module3Payloads.Trim($"Yêu cầu đánh giá: {criterionTitle}; CLO: {question.Clo_Code}; Bloom: {question.Bloom_Level}", 200));
        context["chapters"] = new JsonArray(chapters.Select(text => (JsonNode)JsonValue.Create(text)!).ToArray());
        var response = await module3.GenerateRubricAsync(new JsonObject
        {
            ["assessment_context"] = "in_class", ["question"] = Module3Payloads.Trim(question.Question, 2000),
            ["expected_answer"] = Module3Payloads.Trim(question.Key_Points, 10000),
            ["max_score"] = maxScore, ["course_context"] = context,
            ["document_ids"] = new JsonArray(), ["language"] = "vi"
        }, HttpContext.RequestAborted);
        if (!response.Ok) return new(null, response);
        if (response.Body?["rubric"] is not JsonObject rubric || rubric["criteria"] is not JsonArray criteria ||
            criteria.Count == 0 || criteria.Any(c => c is not JsonObject) ||
            Math.Abs((Module3Payloads.Num(rubric["max_score"]) ?? -1) - maxScore) > 0.001 ||
            criteria.OfType<JsonObject>().Any(c => c["key_points"] is not JsonArray keys ||
                !keys.Any(k => !string.IsNullOrWhiteSpace(Module3Payloads.Str(k)))))
            return new(null, Module3Result.Fail(503, "RUBRIC_INCOMPLETE", "Barem thiếu ý chấm cụ thể hoặc sai tổng điểm."));
        var validation = await module3.ValidateRubricAsync(rubric, "in_class", HttpContext.RequestAborted);
        if (!validation.Ok) return new(null, validation);
        if (validation.Body?["valid"] is not JsonValue value || !value.TryGetValue<bool>(out var valid) || !valid)
            return new(null, Module3Result.Fail(503, "RUBRIC_INVALID", "Barem chưa đạt quy tắc phân bổ điểm và mức đánh giá."));
        var lines = new List<string> { $"Tiêu chí yêu cầu: {criterionTitle} — Tổng: {maxScore:0.##} điểm",
            $"Đáp án tham khảo: {question.Key_Points}" };
        foreach (var item in criteria.OfType<JsonObject>())
        {
            lines.Add($"{Module3Payloads.Str(item["name"])} ({Module3Payloads.Num(item["max_points"]):0.##} điểm)");
            if (item["key_points"] is JsonArray keys)
                lines.AddRange(keys.Select(k => $"- Ý cần đạt: {Module3Payloads.Str(k)}"));
            if (item["levels"] is JsonArray levels)
                lines.AddRange(levels.OfType<JsonObject>().Select(level =>
                    $"  {Module3Payloads.Str(level["label"])}: {Module3Payloads.Num(level["points"]):0.##} điểm — {Module3Payloads.Str(level["descriptor"])}"));
        }
        return new(string.Join("\n", lines), null);
    }
}
