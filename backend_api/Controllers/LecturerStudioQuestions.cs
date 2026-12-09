using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using backend_api.Models;
using Microsoft.EntityFrameworkCore;

namespace backend_api.Controllers
{
    public partial class LecturerController
    {
        // Positive values refer to bank question IDs; -1, -2, ... refer to new draft indexes.
        private static List<int>? GetStudioQuestionOrder(List<int> bankIds, int newQuestionCount, List<int>? requestedOrder)
        {
            var order = requestedOrder ?? bankIds.Concat(Enumerable.Range(1, newQuestionCount).Select(index => -index)).ToList();
            if (order.Count != bankIds.Count + newQuestionCount || order.Distinct().Count() != order.Count ||
                order.Any(id => id == 0 || id > 0 && !bankIds.Contains(id) || id < -newQuestionCount))
                return null;
            return order;
        }

        private async Task<List<int>?> GetStudioBankQuestionIds(int subjectId, int classId, List<int>? ids)
        {
            var requested = ids ?? new List<int>();
            if (requested.Count != requested.Distinct().Count() || requested.Count > 100)
                return null;

            var validQuestions = await _db.Questions
                .Where(q => q.SubjectId == subjectId && q.IsApproved &&
                    (q.CourseClassId == null || q.CourseClassId == classId) && requested.Contains(q.Id))
                .ToListAsync();
            return validQuestions.Count == requested.Count && validQuestions.All(IsStudioPublishableQuestion)
                ? requested : null;
        }

        private static bool IsStudioPublishableQuestion(Question question)
        {
            if (string.IsNullOrWhiteSpace(question.QuestionText) || question.QuestionText.Length > 10000)
                return false;

            return question.Type?.Trim().ToLowerInvariant() switch
            {
                "mcq" => new[] { question.OptionA, question.OptionB, question.OptionC, question.OptionD }
                    .All(value => !string.IsNullOrWhiteSpace(value) && value.Length <= 2000) &&
                    new[] { "A", "B", "C", "D" }.Contains(question.CorrectOption?.Trim().ToUpperInvariant()),
                "essay" => !string.IsNullOrWhiteSpace(question.KeyPoints),
                "code" => true,
                _ => false
            };
        }

        private static List<Question> BuildStudioDraftQuestions(
            List<CreateManualQuestionDto>? drafts, int subjectId, int? classId)
        {
            if (drafts == null) return new List<Question>();
            if (drafts.Count > 100) throw new ArgumentException("Tối đa 100 câu hỏi mới trong một bài đánh giá.");

            var result = new List<Question>();
            foreach (var draft in drafts)
            {
                if (draft == null || string.IsNullOrWhiteSpace(draft.QuestionText) || draft.QuestionText.Length > 10000)
                    throw new ArgumentException("Nội dung câu hỏi không được trống hoặc vượt quá 10.000 ký tự.");

                var type = draft.Type?.Trim().ToLowerInvariant();
                if (type != "mcq" && type != "essay" && type != "code")
                    throw new ArgumentException("Chỉ hỗ trợ câu hỏi trắc nghiệm một đáp án, tự luận hoặc lập trình.");
                if (type == "mcq" &&
                    (new[] { draft.OptionA, draft.OptionB, draft.OptionC, draft.OptionD }
                        .Any(s => string.IsNullOrWhiteSpace(s) || s.Length > 2000) ||
                     !new[] { "A", "B", "C", "D" }.Contains(draft.CorrectOption?.Trim().ToUpperInvariant())))
                    throw new ArgumentException("Câu trắc nghiệm phải có đủ bốn phương án và đúng một đáp án A–D.");
                if (type == "essay" && string.IsNullOrWhiteSpace(draft.KeyPoints))
                    throw new ArgumentException("Câu tự luận cần có barem chấm điểm và hướng dẫn đánh giá.");

                result.Add(new Question
                {
                    SubjectId = subjectId,
                    CourseClassId = classId,
                    Type = type,
                    QuestionText = draft.QuestionText.Trim(),
                    OptionA = type == "mcq" ? draft.OptionA?.Trim() : null,
                    OptionB = type == "mcq" ? draft.OptionB?.Trim() : null,
                    OptionC = type == "mcq" ? draft.OptionC?.Trim() : null,
                    OptionD = type == "mcq" ? draft.OptionD?.Trim() : null,
                    CorrectOption = type == "mcq" ? draft.CorrectOption?.Trim().ToUpperInvariant() : null,
                    Explanation = draft.Explanation?.Trim(),
                    KeyPoints = draft.KeyPoints?.Trim(),
                    ProgrammingLanguage = draft.ProgrammingLanguage ?? "sql",
                    StarterCode = draft.StarterCode,
                    TestCasesJson = draft.TestCasesJson,
                    Difficulty = draft.Difficulty ?? "Medium",
                    CloCode = draft.CloCode ?? "CLO1",
                    BloomLevel = draft.BloomLevel ?? "Vận dụng",
                    IsApproved = true,
                    CreatedAt = DateTime.UtcNow
                });
            }
            return result;
        }
    }
}
