using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using backend_api.Models;
using backend_api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace backend_api.Controllers
{
    /// <summary>
    /// Lecturer AI features backed by Module 3: AI rubric generation/edit/validation/approval, AI grading of
    /// homework (PASS/FAIL) and in-class submissions. The lecturer confirms both.
    /// </summary>
    public partial class LecturerController
    {
        private const double RubricMaxScore = 10.0;

        // ------------------------------------------------------------------ rubrics

        [HttpGet("ai-rubrics")]
        public async Task<IActionResult> ListAiRubrics([FromQuery] int subjectId, [FromQuery] int? homeAssignmentId,
            [FromQuery] int? inClassAssessmentId, [FromQuery] int? examId)
        {
            if (!await CanManageSubject(subjectId)) return Forbid();
            if (examId.HasValue && !await CanManageExam(examId.Value)) return Forbid();
            var email = LecturerEmailKey;
            var query = _db.AiRubrics.AsNoTracking().Where(r => r.SubjectId == subjectId &&
                (!r.ExamId.HasValue || _db.Exams.Any(e => e.Id == r.ExamId && e.CourseClass != null &&
                    e.CourseClass.LecturerEmail.ToUpper() == email)));
            if (homeAssignmentId.HasValue) query = query.Where(r => r.HomeAssignmentId == homeAssignmentId);
            if (inClassAssessmentId.HasValue) query = query.Where(r => r.InClassAssessmentId == inClassAssessmentId);
            if (examId.HasValue) query = query.Where(r => r.ExamId == examId);
            var items = await query.OrderByDescending(r => r.UpdatedAtUtc).Take(100).ToListAsync();
            return Ok(new { success = true, rubrics = items.Select(RubricView) });
        }

        [HttpGet("ai-rubrics/{id}")]
        public async Task<IActionResult> GetAiRubric(int id)
        {
            var rubric = await _db.AiRubrics.AsNoTracking().FirstOrDefaultAsync(r => r.Id == id);
            if (rubric == null) return NotFound(new { success = false, code = "NOT_FOUND", message = "Không tìm thấy rubric." });
            if (!await CanManageSubject(rubric.SubjectId) ||
                (rubric.ExamId.HasValue && !await CanManageExam(rubric.ExamId.Value))) return Forbid();
            return Ok(new { success = true, rubric = RubricView(rubric) });
        }

        [HttpPost("ai-rubrics/generate")]
        public async Task<IActionResult> GenerateAiRubric([FromBody] GenerateAiRubricDto dto,
            [FromServices] IModule3Client module3)
        {
            var targetCount = dto == null ? 0 :
                (dto.InClassAssessmentId.HasValue ? 1 : 0) +
                (dto.HomeAssignmentId.HasValue ? 1 : 0) +
                (dto.ExamId.HasValue ? 1 : 0);
            if (dto == null || targetCount != 1)
                return BadRequest(new { success = false, code = "VALIDATION", message = "Chọn đúng một bài đánh giá (trên lớp hoặc về nhà)." });
            var question = dto.Question?.Trim() ?? string.Empty;
            var expected = dto.ExpectedAnswer?.Trim() ?? string.Empty;
            if (question.Length is < 5 or > 2000 || expected.Length is < 5 or > 10000)
                return BadRequest(new { success = false, code = "VALIDATION", message = "Đề bài 5–2.000 ký tự, đáp án mẫu / ý chính 5–10.000 ký tự." });

            var subject = await _db.Subjects.FindAsync(dto.SubjectId);
            if (subject == null) return NotFound(new { success = false, code = "NOT_FOUND", message = "Không tìm thấy môn học." });
            if (!await CanManageSubject(dto.SubjectId)) return Forbid();
            var scope = await CheckRubricTargetAsync(dto.SubjectId, dto.InClassAssessmentId, dto.HomeAssignmentId, dto.ExamId);
            if (scope != null) return scope;

            int? examQuestionSourceId = null;
            if (dto.ExamId is int examId)
            {
                var match = await MatchExamRubricQuestionAsync(examId, question, null);
                if (match == null) return ExamRubricQuestionError();
                examQuestionSourceId = match.Id;
                question = match.QuestionText.Trim();
            }

            var context = (dto.InClassAssessmentId.HasValue || dto.ExamId.HasValue) ? "in_class" : "homework";
            var docIds = (dto.DocumentIds ?? new List<int>()).Distinct().Take(5).ToList();
            var docs = docIds.Count == 0 ? new List<AcademicDocument>()
                : await _db.Documents.Where(d => d.SubjectId == dto.SubjectId && docIds.Contains(d.Id)).ToListAsync();
            if (docs.Count != docIds.Count)
                return BadRequest(new { success = false, code = "DOCUMENT_SCOPE", message = "Tài liệu không thuộc học phần này." });
            var aiDocIds = await EnsureDocumentsOnModule3Async(docs, module3);
            if (docs.Count > 0 && aiDocIds.Count == 0)
                return StatusCode(503, new { success = false, code = "DOCUMENT_NOT_INDEXED", message = "Không đưa được tài liệu lên dịch vụ AI. Bỏ chọn tài liệu để tạo rubric không bám tài liệu, hoặc thử lại sau." });

            var request = new JsonObject
            {
                ["assessment_context"] = context,
                ["question"] = question,
                ["expected_answer"] = expected,
                ["max_score"] = RubricMaxScore,
                ["document_ids"] = new JsonArray(aiDocIds.Select(id => (JsonNode)JsonValue.Create(id)!).ToArray()),
                ["course_context"] = Module3Payloads.CourseContext(subject),
                ["language"] = "vi"
            };
            var res = await module3.GenerateRubricAsync(request, HttpContext.RequestAborted);
            if (!res.Ok || res.Body?["rubric"] is not JsonObject rubricObj)
                return AiError(res, "Không tạo được rubric.");

            rubricObj["status"] = "draft";
            var now = DateTime.UtcNow;
            var entity = new AiRubric
            {
                SubjectId = dto.SubjectId,
                InClassAssessmentId = dto.InClassAssessmentId,
                HomeAssignmentId = dto.HomeAssignmentId,
                ExamId = dto.ExamId,
                ExamQuestionSourceId = examQuestionSourceId,
                AssessmentContext = context,
                QuestionText = question,
                ExpectedAnswer = expected,
                RubricJson = rubricObj.ToJsonString(),
                Status = "Draft",
                Grounded = rubricObj["grounded"] is JsonValue g && g.TryGetValue<bool>(out var grounded) && grounded,
                DocumentIdsJson = JsonSerializer.Serialize(docIds),
                CreatedByEmail = LecturerEmailKey ?? string.Empty,
                CreatedAtUtc = now,
                UpdatedAtUtc = now
            };
            _db.AiRubrics.Add(entity);
            await _db.SaveChangesAsync();

            return Ok(new
            {
                success = true,
                rubric = RubricView(entity),
                reviewApplied = res.Body?["review_applied"] is JsonValue ra && ra.TryGetValue<bool>(out var applied) && applied,
                reviewIssues = res.Body?["review_issues"]
            });
        }

        [HttpPut("ai-rubrics/{id}")]
        public async Task<IActionResult> UpdateAiRubric(int id, [FromBody] UpdateAiRubricDto dto,
            [FromServices] IModule3Client module3)
        {
            var entity = await _db.AiRubrics.FirstOrDefaultAsync(r => r.Id == id);
            if (entity == null) return NotFound(new { success = false, code = "NOT_FOUND", message = "Không tìm thấy rubric." });
            if (!await CanManageSubject(entity.SubjectId)) return Forbid();
            var scope = await CheckRubricTargetAsync(entity.SubjectId, entity.InClassAssessmentId, entity.HomeAssignmentId, entity.ExamId);
            if (scope != null) return scope;
            if (dto?.Rubric is not JsonObject rubricObj)
                return BadRequest(new { success = false, code = "VALIDATION", message = "Thiếu nội dung rubric." });

            var question = dto.Question?.Trim();
            var expectedAnswer = dto.ExpectedAnswer?.Trim();
            if (question is { Length: > 2000 })
                return BadRequest(new { success = false, code = "VALIDATION", field = "question", message = "Câu hỏi tối đa 2.000 ký tự." });
            if (expectedAnswer is { Length: > 10000 })
                return BadRequest(new { success = false, code = "VALIDATION", field = "expectedAnswer", message = "Đáp án mẫu tối đa 10.000 ký tự." });

            // Backend-owned fields: the client cannot approve or change grounding/score scale by editing JSON.
            rubricObj["status"] = "draft";
            rubricObj["grounded"] = entity.Grounded;
            rubricObj["max_score"] = RubricMaxScore;
            if (entity.ExamId is int examId)
            {
                var match = await MatchExamRubricQuestionAsync(examId, dto.Question ?? entity.QuestionText, entity.ExamQuestionSourceId);
                if (match == null) return ExamRubricQuestionError();
                entity.ExamQuestionSourceId = match.Id;
                entity.QuestionText = match.QuestionText.Trim();
            }
            else if (!string.IsNullOrEmpty(question))
                entity.QuestionText = question;
            if (!string.IsNullOrEmpty(expectedAnswer))
                entity.ExpectedAnswer = expectedAnswer;

            var check = await module3.ValidateRubricAsync(rubricObj, entity.AssessmentContext, HttpContext.RequestAborted);
            if (!check.Ok && check.StatusCode != 422) return AiError(check, "Không kiểm tra được rubric.");
            if (check.StatusCode == 422)
                return BadRequest(new { success = false, code = "RUBRIC_SCHEMA", message = "Rubric sai cấu trúc (thiếu trường hoặc giá trị không hợp lệ).", details = check.Body });

            entity.RubricJson = rubricObj.ToJsonString();
            entity.Status = "Draft";
            entity.ApprovedAtUtc = null;
            entity.ApprovedByEmail = null;
            entity.UpdatedAtUtc = DateTime.UtcNow;
            await _db.SaveChangesAsync();
            return Ok(new { success = true, rubric = RubricView(entity), valid = check.Body?["valid"], violations = check.Body?["violations"] });
        }

        // Source-compatible entry point only: approvals must not queue older submissions.
        [NonAction]
        public Task<IActionResult> ApproveAiRubric(int id, IModule3Client module3, HomeworkAiGradingQueue queue)
            => ApproveAiRubric(id, module3);

        [HttpPost("ai-rubrics/{id}/approve")]
        public async Task<IActionResult> ApproveAiRubric(int id, [FromServices] IModule3Client module3)
        {
            var entity = await _db.AiRubrics.FirstOrDefaultAsync(r => r.Id == id);
            if (entity == null) return NotFound(new { success = false, code = "NOT_FOUND", message = "Không tìm thấy rubric." });
            if (!await CanManageSubject(entity.SubjectId)) return Forbid();
            var scope = await CheckRubricTargetAsync(entity.SubjectId, entity.InClassAssessmentId, entity.HomeAssignmentId, entity.ExamId);
            if (scope != null) return scope;

            if (entity.ExamId is int examId)
            {
                var match = await MatchExamRubricQuestionAsync(examId, entity.QuestionText, entity.ExamQuestionSourceId);
                if (match == null) return ExamRubricQuestionError();
                entity.ExamQuestionSourceId = match.Id;
                entity.QuestionText = match.QuestionText.Trim();
            }
            if (JsonNode.Parse(entity.RubricJson) is not JsonObject rubricObj)
                return BadRequest(new { success = false, code = "RUBRIC_SCHEMA", message = "Rubric đã lưu bị hỏng." });
            var check = await module3.ValidateRubricAsync(rubricObj, entity.AssessmentContext, HttpContext.RequestAborted);
            if (!check.Ok) return AiError(check, "Không kiểm tra được rubric.");
            if (check.Body?["valid"] is not JsonValue v || !v.TryGetValue<bool>(out var valid) || !valid)
                return BadRequest(new { success = false, code = "RUBRIC_INVALID", message = "Rubric chưa đạt các quy tắc, sửa theo danh sách lỗi rồi duyệt lại.", violations = check.Body?["violations"] });

            rubricObj["status"] = "approved";
            var now = DateTime.UtcNow;
            // One approved rubric per exam question (or per non-exam assessment).
            var others = await _db.AiRubrics.Where(r => r.Id != id && r.Status == "Approved" &&
                r.HomeAssignmentId == entity.HomeAssignmentId &&
                r.InClassAssessmentId == entity.InClassAssessmentId &&
                r.ExamId == entity.ExamId &&
                r.ExamQuestionSourceId == entity.ExamQuestionSourceId).ToListAsync();
            foreach (var o in others) { o.Status = "Draft"; o.UpdatedAtUtc = now; }
            entity.RubricJson = rubricObj.ToJsonString();
            entity.Status = "Approved";
            entity.ApprovedByEmail = LecturerEmailKey;
            entity.ApprovedAtUtc = now;
            entity.UpdatedAtUtc = now;
            await _db.SaveChangesAsync();

            // New approvals only affect future attempts; never apply a new rubric to an existing submission.
            return Ok(new { success = true, message = "Đã duyệt rubric.", rubric = RubricView(entity), queuedSubmissions = 0 });
        }

        [HttpDelete("ai-rubrics/{id}")]
        public async Task<IActionResult> DeleteAiRubric(int id)
        {
            var entity = await _db.AiRubrics.FirstOrDefaultAsync(r => r.Id == id);
            if (entity == null) return NotFound(new { success = false, code = "NOT_FOUND", message = "Không tìm thấy rubric." });
            if (!await CanManageSubject(entity.SubjectId)) return Forbid();
            if (entity.ExamId.HasValue && !await CanManageExam(entity.ExamId.Value)) return Forbid();
            _db.AiRubrics.Remove(entity);
            await _db.SaveChangesAsync();
            return Ok(new { success = true });
        }

        // ------------------------------------------------------------------ homework AI grading

        [HttpPost("home-submissions/{id}/grade-by-ai")]
        public async Task<IActionResult> GradeHomeSubmissionByAi(int id, [FromServices] HomeworkAiGrader grader)
        {
            var sub = await _db.HomeSubmissions.AsNoTracking().Include(s => s.HomeAssignment)
                .FirstOrDefaultAsync(s => s.Id == id);
            if (sub?.HomeAssignment == null) return NotFound(new { success = false, code = "NOT_FOUND", message = "Không tìm thấy bài nộp." });
            if (!await CanManageClass(sub.HomeAssignment.CourseClassId)) return Forbid();

            var result = await grader.GradeAsync(id, HttpContext.RequestAborted);
            return result.Outcome switch
            {
                HomeworkAiOutcome.NeedsReview => Ok(new { success = true, result = "Pending", aiSuggestedResult = result.Result, flags = result.Message, message = "AI đã đưa ra gợi ý. Giảng viên cần duyệt kết quả." }),
                HomeworkAiOutcome.NoApprovedRubric => StatusCode(409, new { success = false, code = "NO_APPROVED_RUBRIC", message = "Lượt nộp này không có rubric AI được cố định. Vui lòng chấm thủ công." }),
                HomeworkAiOutcome.NotPending => StatusCode(409, new { success = false, code = "ALREADY_GRADED", message = "Bài này không ở trạng thái chờ chấm." }),
                HomeworkAiOutcome.NotFound => NotFound(new { success = false, code = "NOT_FOUND", message = "Không tìm thấy bài nộp." }),
                _ => StatusCode(503, new { success = false, code = "AI_FAILED", message = result.Message ?? "Dịch vụ AI không chấm được bài này." })
            };
        }

        // Keep earlier direct C# callers on the current authorized, snapshot-bound confirmation path.
        [NonAction]
        public Task<IActionResult> ConfirmFlaggedHomeworkAi(int id, ConfirmHomeworkAiDto? dto)
            => ConfirmHomeworkAi(id, dto);

        /// <summary>Lecturer reviewed an AI result and confirms the AI suggestion (or overrides it).</summary>
        [HttpPost("home-submissions/{id}/confirm-ai")]
        public async Task<IActionResult> ConfirmHomeworkAi(int id, [FromBody] ConfirmHomeworkAiDto? dto)
        {
            var sub = await _db.HomeSubmissions.AsNoTracking().Include(s => s.HomeAssignment)
                .FirstOrDefaultAsync(s => s.Id == id);
            if (sub?.HomeAssignment == null) return NotFound(new { success = false, code = "NOT_FOUND", message = "Không tìm thấy bài nộp." });
            if (!await CanManageClass(sub.HomeAssignment.CourseClassId)) return Forbid();
            if (!AiRubricSnapshot.CanGrade(sub.AiRubricSnapshotJson))
                return Conflict(new { success = false, code = "NO_APPROVED_RUBRIC", message = "Lượt nộp thiếu rubric hợp lệ. Vui lòng chấm thủ công." });
            if (sub.AiSuggestedResult is not ("Pass" or "Fail"))
                return Conflict(new { success = false, code = "NO_AI_SUGGESTION", message = "Chưa có gợi ý AI để duyệt." });
            var decision = dto?.Result ?? sub.AiSuggestedResult;
            if (decision != "Pass" && decision != "Fail")
                return BadRequest(new { success = false, code = "VALIDATION", message = "Kết quả phải là Pass hoặc Fail." });
            var note = dto?.Note?.Trim();
            if ((note?.Length ?? 0) > 2000)
                return BadRequest(new { success = false, code = "VALIDATION", message = "Ghi chú tối đa 2.000 ký tự." });

            await using var transaction = await _db.Database.BeginTransactionAsync();
            var updated = await _db.HomeSubmissions
                .Where(s => s.Id == id && s.Result == "Pending" && s.Status == "Submitted" &&
                    s.AiSuggestedResult == sub.AiSuggestedResult)
                .ExecuteUpdateAsync(set => set
                    .SetProperty(s => s.Result, decision)
                    .SetProperty(s => s.FailReason, decision == "Pass" ? null : "BelowThreshold")
                    .SetProperty(s => s.GradedBy, "Lecturer")
                    .SetProperty(s => s.LecturerNote, note));
            if (updated == 0)
                return StatusCode(409, new { success = false, code = "ALREADY_GRADED", message = "Bài này đã được chấm hoặc thay đổi trạng thái." });
            AddHomeworkAudit(sub, decision, null);
            await _db.SaveChangesAsync();
            await transaction.CommitAsync();
            return Ok(new { success = true, result = decision });
        }

        private void AddHomeworkAudit(HomeSubmission submission, string result, double? percent)
        {
            _db.AdminAudits.Add(new AdminAudit
            {
                ActorEmail = LecturerEmailKey!,
                Action = percent.HasValue ? "GradeHomework" : "ConfirmHomeworkAi",
                TargetType = nameof(HomeSubmission),
                TargetId = submission.Id,
                BeforeJson = JsonSerializer.Serialize(new { submission.Result, submission.AiSuggestedResult }),
                AfterJson = JsonSerializer.Serialize(new { Result = result, Percent = percent })
            });
        }

        [HttpPost("home-assignments/{id}/grade-pending-by-ai")]
        public async Task<IActionResult> QueuePendingHomeworkForAi(int id, [FromServices] HomeworkAiGradingQueue queue)
        {
            var assignment = await _db.HomeAssignments.FindAsync(id);
            if (assignment == null) return NotFound(new { success = false, code = "NOT_FOUND", message = "Không tìm thấy bài tập." });
            if (!await CanManageClass(assignment.CourseClassId)) return Forbid();
            var candidates = await _db.HomeSubmissions.AsNoTracking()
                .Where(s => s.HomeAssignmentId == id && s.Result == "Pending" && s.Status == "Submitted" &&
                    s.AiRubricSnapshotJson != null && s.AiSuggestedResult == null)
                .Select(s => new { s.Id, valid = AiRubricSnapshot.CanGrade(s.AiRubricSnapshotJson) }).ToListAsync();
            var ids = candidates.Where(s => s.valid).Select(s => s.Id).ToList();
            if (ids.Count == 0)
                return StatusCode(409, new { success = false, code = "NO_APPROVED_RUBRIC", message = "Không có lượt chờ chấm nào đã được cố định rubric AI." });
            // Keep prior errors visible until the worker actually succeeds.
            var queued = ids.Count(queue.Enqueue);
            return Ok(new { success = true, queued, message = queued == ids.Count
                ? $"Đã đưa {queued} bài vào hàng chờ AI chấm."
                : $"Hàng chờ đầy. Đã nhận {queued}/{ids.Count} bài. Hãy thử lại các bài chưa có gợi ý sau." });
        }

        // ------------------------------------------------------------------ in-class (code) AI grading with rubric

        /// <summary>Use the rubric version frozen at room publication, never the live assessment rubric.</summary>
        private async Task<IActionResult> GradeCodeWithAiRubricAsync(CodeSubmission sub, AiRubricSnapshot rubric,
            string studentSource, IModule3Client module3)
        {
            if (rubric.GetRubric() is not { } rubricObj)
                return StatusCode(409, new { success = false, code = "NO_FROZEN_GRADING_CONTEXT",
                    message = "Bản rubric của ca thi không hợp lệ. Vui lòng chấm thủ công." });

            var source = studentSource.Length > HomeworkAiGrader.MaxAnswerChars
                ? studentSource[..HomeworkAiGrader.MaxAnswerChars] : studentSource;
            var request = new JsonObject
            {
                ["assessment_context"] = "in_class",
                ["submission_kind"] = "code",
                ["question"] = Module3Payloads.Trim(rubric.QuestionText, 2000),
                ["rubric"] = rubricObj,
                ["answer"] = source,
                ["expected_answer"] = string.IsNullOrWhiteSpace(rubric.ExpectedAnswer) ? null : rubric.ExpectedAnswer,
                ["submission_ref"] = Module3Payloads.SubmissionRef("CS", sub.Id),
                ["language"] = "vi"
            };
            var res = await module3.GradeAsync(request, HttpContext.RequestAborted);
            if (!res.Ok || res.Body is not JsonObject body) return AiError(res, "Dịch vụ chấm bài AI hiện không khả dụng.");

            var total = Module3Payloads.Num(body["suggested_total"]);
            var max = Module3Payloads.Num(body["max_score"]) ?? RubricMaxScore;
            if (total == null || max <= 0)
                return StatusCode(503, new { success = false, code = "AI_INVALID_RESULT", message = "Dịch vụ AI trả về điểm số không hợp lệ." });
            var suggested = Math.Round(Math.Clamp(total.Value / max * 10.0, 0.0, 10.0), 1);
            var feedback = Module3Payloads.Str(body["feedback"]) ?? string.Empty;
            var criteriaJson = (body["criteria"] as JsonArray ?? new JsonArray()).ToJsonString();
            var flags = string.Join(",", (body["flags"] as JsonArray ?? new JsonArray())
                .Select(Module3Payloads.Str).Where(f => !string.IsNullOrWhiteSpace(f)));

            var affected = await _db.CodeSubmissions
                .Where(s => s.Id == sub.Id && s.Status == sub.Status && s.Status != "LecturerConfirmed")
                .ExecuteUpdateAsync(s => s
                    .SetProperty(x => x.AiSuggestedScore, (double?)suggested)
                    .SetProperty(x => x.AiFeedback, feedback)
                    .SetProperty(x => x.AiCriteriaJson, criteriaJson)
                    .SetProperty(x => x.AiFlags, flags)
                    .SetProperty(x => x.Status, "AiSuggested"));
            if (affected == 0)
                return StatusCode(409, new { success = false, code = "SCORE_LOCKED", message = "Trạng thái bài nộp đã thay đổi trong lúc AI chấm bài. Vui lòng tải lại." });

            return Ok(new
            {
                success = true,
                code = "AI_SUGGESTED",
                aiSuggestedScore = suggested,
                aiFeedback = feedback,
                criteria = body["criteria"],
                flags = body["flags"],
                status = "AiSuggested",
                rubricConfigured = true,
                gradedWithAiRubric = true,
                isFinalScore = false
            });
        }

        // ------------------------------------------------------------------ question generation (exam matrix)

        private sealed record Module3QuestionResult(List<AiGeneratedQuestion> Questions, bool Grounded, string? Error, int DuplicateCount = 0);

        /// <summary>
        /// MCQ + essay questions from Module 3's exam-matrix endpoint, grounded on the chosen subject documents or,
        /// when none is chosen, generated from the course information only (flagged ungrounded for review).
        /// Code questions are not generated here (they need verified test cases).
        /// </summary>
        private static readonly HashSet<string> ViQuestionStopWords = new(StringComparer.OrdinalIgnoreCase)
        {
            "trong", "của", "được", "nào", "sau", "đây", "khi", "với", "cho", "một", "các", "những",
            "theo", "hãy", "chọn", "phát", "biểu", "đúng", "nhất", "dùng", "làm", "thế", "như", "này"
        };

        private static readonly System.Text.RegularExpressions.Regex MetaTocQuestionRx = new(
            @"(\b(trong|theo|của|ở)\s+(nội\s+dung\s+)?tài\s+liệu\b|\btài\s+liệu\s+(giới\s+thiệu|đề\s+cập|nêu|trình\s+bày)\b|\b(mục|phần|bài|chương|trang|section|chapter|lesson)\s+\d+(\.\d+)*\b|\b\d+\.\d+\.\d+\b|\bcó\s+(tiêu\s+đề|nội\s+dung\s+chính)\s+là\s+gì\b|\bbao\s+gồm\s+những\s+nội\s+dung\s+nào\b|\bmục\s+lục\b)",
            System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.Compiled);

        private static bool IsMetaOrTocQuestion(string questionText) =>
            string.IsNullOrWhiteSpace(questionText) || MetaTocQuestionRx.IsMatch(questionText);

        private static HashSet<string> TokenizeQuestionWords(string text) =>
            System.Text.RegularExpressions.Regex.Matches(text.ToLowerInvariant(), @"[\p{L}\p{N}_#\+]{2,}")
                .Select(m => m.Value)
                .Where(w => !ViQuestionStopWords.Contains(w))
                .ToHashSet(StringComparer.OrdinalIgnoreCase);

        private static bool IsNearDuplicateQuestion(string candidateQuestion, string? candidateAnswerText, IEnumerable<AiGeneratedQuestion> existing)
        {
            var candTokens = TokenizeQuestionWords(candidateQuestion);
            var candAns = candidateAnswerText?.Trim();
            foreach (var prev in existing)
            {
                if (string.Equals(prev.Question.Trim(), candidateQuestion.Trim(), StringComparison.OrdinalIgnoreCase))
                    return true;

                var prevTokens = TokenizeQuestionWords(prev.Question);
                double jaccard = 0;
                if (candTokens.Count > 0 && prevTokens.Count > 0)
                {
                    int inter = candTokens.Count(t => prevTokens.Contains(t));
                    int union = candTokens.Count + prevTokens.Count - inter;
                    jaccard = union > 0 ? (double)inter / union : 0;
                }
                if (jaccard >= 0.50)
                    return true;

                if (!string.IsNullOrEmpty(candAns) && prev.Type == "mcq")
                {
                    var prevAns = prev.Correct_Option switch
                    {
                        "A" => prev.Option_A,
                        "B" => prev.Option_B,
                        "C" => prev.Option_C,
                        "D" => prev.Option_D,
                        _ => null
                    };
                    if (!string.IsNullOrWhiteSpace(prevAns) &&
                        string.Equals(prevAns.Trim(), candAns, StringComparison.OrdinalIgnoreCase) &&
                        jaccard >= 0.25)
                    {
                        return true;
                    }
                }
            }
            return false;
        }

        private static List<string> BuildDirectDocumentExcerpts(
            List<AcademicDocument> docs, string? topicFocus, string? title, string? description, int roundOffset, int maxItems = 22)
        {
            var focusHint = $"{topicFocus} {title} {description}".Trim();
            var combined = string.Join("\n\n", docs
                .Where(d => !string.IsNullOrWhiteSpace(d.ExtractedContentText))
                .Select(d => Module3Payloads.SelectSubstantiveBodyText(d.ExtractedContentText!, 24_000, focusHint)));
            if (string.IsNullOrWhiteSpace(combined))
                return new List<string>();

            var normalized = System.Text.RegularExpressions.Regex.Replace(combined, @"\s+", " ").Trim();
            var segments = new List<string>();
            const int segLen = 185;
            for (int pos = 0; pos < normalized.Length && segments.Count < 400; pos += segLen)
            {
                int len = Math.Min(segLen, normalized.Length - pos);
                var slice = normalized.Substring(pos, len).Trim();
                if (slice.Length >= 30)
                    segments.Add(slice);
            }
            if (segments.Count == 0)
                return new List<string>();

            var keywords = $"{topicFocus} {title} {description}"
                .Split(new[] { ' ', ',', ';', '.', ':', '-', '/', '(', ')' }, StringSplitOptions.RemoveEmptyEntries)
                .Select(w => w.Trim().ToLowerInvariant())
                .Where(w => w.Length >= 2)
                .Distinct()
                .ToArray();

            List<string> ordered;
            if (keywords.Length > 0)
            {
                ordered = segments
                    .Select((seg, idx) => (seg, idx, score: keywords.Count(k => seg.Contains(k, StringComparison.OrdinalIgnoreCase))))
                    .OrderByDescending(x => x.score)
                    .ThenBy(x => x.idx)
                    .Select(x => x.seg)
                    .ToList();
            }
            else
            {
                ordered = segments;
            }

            var result = new List<string>();
            int shift = (roundOffset * 7) % Math.Max(1, ordered.Count);
            int step = Math.Max(1, ordered.Count / Math.Max(1, maxItems));
            for (int i = 0; i < ordered.Count && result.Count < maxItems; i++)
            {
                int pick = (shift + (i * step)) % ordered.Count;
                var item = Module3Payloads.Trim($"Nội dung tài liệu: {ordered[pick]}", 198);
                if (!result.Contains(item, StringComparer.OrdinalIgnoreCase))
                    result.Add(item);
            }
            return result;
        }

        private async Task<Module3QuestionResult> TryGenerateWithModule3Async(Subject subject, GenerateMatrixDto dto,
            IModule3Client module3, QuestionDuplicateIndex bankIndex)
        {
            if (module3 == null)
                return new(new(), false, null);

            var numMcq = Math.Clamp(dto.NumMcq, 0, 30);
            var numEssay = Math.Clamp(dto.NumEssay, 0, 20);
            if (numMcq + numEssay == 0) return new(new(), false, null);
            var difficulty = (dto.Difficulty ?? "").ToLowerInvariant() switch { "easy" => "easy", "hard" => "hard", _ => "medium" };

            var docIds = (dto.DocumentIds ?? new List<int>()).Distinct().Take(5).ToList();
            var docs = docIds.Count == 0 ? new List<AcademicDocument>()
                : await _db.Documents.Where(d => d.SubjectId == subject.Id && docIds.Contains(d.Id)).ToListAsync();
            if (docs.Count == 0 && !string.IsNullOrWhiteSpace(dto.AiDocId))
                docs = await _db.Documents.Where(d => d.SubjectId == subject.Id && d.AiDocId == dto.AiDocId).ToListAsync();
            bool hasLocalExtractedText = BuildDirectDocumentExcerpts(docs, dto.TopicFocus,
                dto.AssessmentTitle, dto.AssessmentDescription, 0).Count > 0;

            var focusHint = $"{dto.TopicFocus} {dto.AssessmentTitle} {dto.AssessmentDescription}".Trim();
            string? uploadFailureDetail = null;
            var aiDocIds = docs.Count == 0 ? new List<string>() : await EnsureDocumentsOnModule3Async(docs, module3, forceReupload: false, err => uploadFailureDetail ??= err, focusHint);
            if (aiDocIds.Count == 0 && Guid.TryParse(dto.AiDocId, out _)) aiDocIds.Add(dto.AiDocId!);

            string? docFallbackWarning = null;
            if (docs.Count > 0 && aiDocIds.Count == 0 && !hasLocalExtractedText)
            {
                return new(new(), false, uploadFailureDetail ?? "Không đọc được nội dung văn bản từ tài liệu đã chọn.");
            }

            var baseChapters = new List<string>
            {
                "Quy tắc bắt buộc: Chỉ đặt câu hỏi kiểm tra kiến thức chuyên môn độc lập (khái niệm, cú pháp, cơ chế, kết quả đoạn lệnh); tuyệt đối không hỏi tiêu đề bài/chương hay số mục lục của tài liệu."
            };
            if (!string.IsNullOrWhiteSpace(dto.AssessmentTitle))
                baseChapters.Add(Module3Payloads.Trim($"Tiêu đề bài đánh giá: {dto.AssessmentTitle.Trim()}", 200));
            if (!string.IsNullOrWhiteSpace(dto.AssessmentDescription))
                baseChapters.Add(Module3Payloads.Trim($"Yêu cầu bài đánh giá: {dto.AssessmentDescription.Trim()}", 200));
            if (!string.IsNullOrWhiteSpace(dto.TopicFocus))
            {
                baseChapters.AddRange(dto.TopicFocus.Split(',', ';')
                    .Select(t => t.Trim()).Where(t => t.Length > 0)
                    .Select(t => Module3Payloads.Trim($"Chủ đề trọng tâm: {t}", 200)));
            }

            var selectedClos = (dto.CloDistribution ?? "")
                .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .Select(c => c.ToUpperInvariant())
                .Distinct()
                .Take(10)
                .ToArray();

            var label = difficulty switch { "easy" => "Easy", "hard" => "Hard", _ => "Medium" };
            var bloomLabel = difficulty switch { "easy" => "Nhận biết", "hard" => "Vận dụng", _ => "Thông hiểu" };

            var mcqList = new List<AiGeneratedQuestion>();
            var essayList = new List<AiGeneratedQuestion>();
            var seenQuestions = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var usedDocIds = new List<string>(aiDocIds);
            bool usedDirectExcerpts = false;
            string? lastError = null;
            int qIndex = 0;
            int duplicateCount = 0;
            var bankHints = bankIndex.Hints($"{subject.Name} {dto.TopicFocus} {dto.AssessmentTitle}");
            int matrixCalls = 0;
            const int maxMatrixCalls = 10;

            async Task<Module3Result> GenerateRoundAsync(JsonObject request)
            {
                Module3Result result = Module3Result.Fail(503, "AI_RETRY_LIMIT", "Đã hết số lượt thử sinh câu hỏi trong yêu cầu này.");
                // Invalid model output is not evidence that the reference document is broken.
                // Keep the same source and retry at most twice, one question at a time.
                for (int attempt = 0; attempt < 3 && matrixCalls < maxMatrixCalls; attempt++)
                {
                    HttpContext.RequestAborted.ThrowIfCancellationRequested();
                    matrixCalls++;
                    result = await module3.GenerateQuestionMatrixAsync(request, HttpContext.RequestAborted);
                    if (result.Ok || result.StatusCode != 502 ||
                        result.ErrorCode != "QUESTION_GENERATION_INVALID_RESPONSE") return result;
                    if (attempt == 2 || matrixCalls >= maxMatrixCalls) break;
                    var singleItem = (JsonObject)request["items"]![0]!.DeepClone();
                    singleItem["count"] = 1;
                    request["items"] = new JsonArray(singleItem);
                    await Task.Delay(250 * (attempt + 1), HttpContext.RequestAborted);
                }
                return result;
            }

            JsonObject BuildRoundRequest(List<string> currentDocIds, int needMcq, int needEssay, int round)
            {
                var roundItems = new JsonArray();
                if (round == 0)
                {
                    for (int rem = needMcq; rem > 0; rem -= 5)
                        roundItems.Add(new JsonObject { ["question_type"] = "multiple_choice", ["difficulty"] = difficulty, ["count"] = Math.Min(5, rem) });
                    for (int rem = needEssay; rem > 0; rem -= 5)
                        roundItems.Add(new JsonObject { ["question_type"] = "essay", ["difficulty"] = difficulty, ["count"] = Math.Min(5, rem) });
                }
                else
                {
                    // Request +2 buffer on top-up rounds so cross-call deduplication still fills the exact target count.
                    if (needMcq > 0)
                        roundItems.Add(new JsonObject { ["question_type"] = "multiple_choice", ["difficulty"] = difficulty, ["count"] = Math.Min(5, needMcq + 2) });
                    if (needEssay > 0)
                        roundItems.Add(new JsonObject { ["question_type"] = "essay", ["difficulty"] = difficulty, ["count"] = Math.Min(5, needEssay + 1) });
                }

                var ctx = Module3Payloads.CourseContext(subject);
                var roundChapters = new List<string>(baseChapters);

                if (currentDocIds.Count == 0 && hasLocalExtractedText)
                {
                    var excerpts = BuildDirectDocumentExcerpts(docs, dto.TopicFocus, dto.AssessmentTitle, dto.AssessmentDescription, round, maxItems: 20);
                    if (excerpts.Count > 0)
                    {
                        roundChapters.AddRange(excerpts);
                        usedDirectExcerpts = true;
                    }
                }

                if (round > 0 && (mcqList.Count + essayList.Count) > 0)
                {
                    var existingStems = mcqList.Concat(essayList)
                        .TakeLast(6)
                        .Select(x => Module3Payloads.Trim(x.Question, 45));
                    roundChapters.Add(Module3Payloads.Trim($"Tạo câu hỏi khía cạnh mới, không trùng các câu: {string.Join(" | ", existingStems)}", 198));
                }

                if (roundChapters.Count > 0)
                {
                    var hintSlots = Math.Min(bankHints.Count, Math.Max(0, 30 - roundChapters.Count));
                    roundChapters.AddRange(bankHints.Take(hintSlots).Select(text =>
                        Module3Payloads.Trim($"Câu đã có trong ngân hàng, không tạo lại: {text}", 200)));
                    ctx["chapters"] = new JsonArray(roundChapters.Distinct(StringComparer.OrdinalIgnoreCase)
                        .Take(30).Select(t => (JsonNode)JsonValue.Create(Module3Payloads.Trim(t, 200))!).ToArray());
                }

                if (selectedClos.Length > 0)
                {
                    var cloDescriptions = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                    {
                        ["CLO1"] = "Nền tảng kiến thức, khái niệm và cú pháp cơ bản của học phần",
                        ["CLO2"] = "Phân tích, thiết kế và giải thích cơ chế hoạt động",
                        ["CLO3"] = "Thực hành áp dụng giải quyết bài toán thực tế",
                        ["CLO4"] = "Đánh giá, kiểm thử và tối ưu hóa giải pháp"
                    };
                    ctx["clos"] = new JsonArray(selectedClos.Select(code => (JsonNode)new JsonObject
                    {
                        ["code"] = Module3Payloads.Trim(code, 32),
                        ["description"] = cloDescriptions.TryGetValue(code, out var desc) ? desc : $"Chuẩn đầu ra {code} của học phần {subject.Name}"
                    }).ToArray());
                }

                return new JsonObject
                {
                    ["document_ids"] = new JsonArray(currentDocIds.Select(id => (JsonNode)JsonValue.Create(id)!).ToArray()),
                    ["course_context"] = ctx,
                    ["subject"] = Module3Payloads.Trim(subject.Name, 200),
                    ["items"] = roundItems
                };
            }

            // Bounded top-up rounds: keep valid questions without claiming the target count is guaranteed.
            bool reindexedCleanedBody = false;
            for (int round = 0; round < 5; round++)
            {
                int needMcq = numMcq - mcqList.Count;
                int needEssay = numEssay - essayList.Count;
                if (needMcq <= 0 && needEssay <= 0)
                    break;
                if (docs.Count > 0 && usedDocIds.Count == 0 && !hasLocalExtractedText)
                {
                    lastError = "Tài liệu không có nội dung chuyên môn có thể sử dụng để sinh câu hỏi.";
                    break;
                }

                var res = await GenerateRoundAsync(BuildRoundRequest(usedDocIds, needMcq, needEssay, round));

                if (round == 0 && !res.Ok && docs.Count > 0 && (res.StatusCode == 404 || res.ErrorCode.Contains("NOT_FOUND", StringComparison.OrdinalIgnoreCase)))
                {
                    usedDocIds = await EnsureDocumentsOnModule3Async(docs, module3, forceReupload: true, null, focusHint);
                    reindexedCleanedBody = true;
                    if (usedDocIds.Count > 0)
                        res = await GenerateRoundAsync(BuildRoundRequest(usedDocIds, needMcq, needEssay, round));
                }

                if (!res.Ok && usedDocIds.Count > 0 &&
                    (res.StatusCode is 404 or 429 || res.ErrorCode.Contains("EMBED", StringComparison.OrdinalIgnoreCase)))
                {
                    if (!hasLocalExtractedText)
                    {
                        lastError = $"Không thể sinh câu hỏi từ tài liệu: HTTP {res.StatusCode}, {res.ErrorCode}. {res.Message}";
                        break;
                    }
                    usedDocIds.Clear();
                    res = await GenerateRoundAsync(BuildRoundRequest(usedDocIds, needMcq, needEssay, round));
                }

                if (!res.Ok || res.Body?["questions"] is not JsonArray arr)
                {
                    lastError = $"HTTP {res.StatusCode}, {res.ErrorCode}: {res.Message}";
                    break;
                }

                int droppedMetaInRound = 0;
                foreach (var q in arr.OfType<JsonObject>())
                {
                    var text = Module3Payloads.Str(q["question"])?.Trim();
                    if (string.IsNullOrWhiteSpace(text)) continue;
                    if (bankIndex.Contains(text))
                    {
                        duplicateCount++;
                        continue;
                    }
                    if (IsMetaOrTocQuestion(text))
                    {
                        droppedMetaInRound++;
                        continue;
                    }

                    var normKey = System.Text.RegularExpressions.Regex.Replace(text, @"\s+", " ").ToLowerInvariant();
                    if (!seenQuestions.Add(normKey)) continue;

                    var expected = Module3Payloads.Str(q["expected_answer"]) ?? string.Empty;
                    bool isDocGrounded = usedDocIds.Count > 0 || usedDirectExcerpts;
                    var cloCode = selectedClos.Length > 0 ? selectedClos[qIndex % selectedClos.Length] : "CLO1";
                    var src = isDocGrounded ? "module3_documents" : "module3_course";

                    if (Module3Payloads.Str(q["type"]) == "multiple_choice")
                    {
                        if (mcqList.Count >= numMcq) continue;
                        var options = (q["options"] as JsonArray ?? new JsonArray()).Select(Module3Payloads.Str)
                            .Where(o => !string.IsNullOrWhiteSpace(o)).Select(o => o!.Trim()).Take(4).ToList();
                        var correct = Module3Payloads.Str(q["correct_answer"])?.Trim();
                        int idx = -1;
                        if (!string.IsNullOrEmpty(correct) && options.Count == 4)
                        {
                            idx = options.FindIndex(o => string.Equals(o, correct, StringComparison.OrdinalIgnoreCase));
                            if (idx < 0 && correct.Length == 1 && "ABCDabcd".Contains(correct[0]))
                                idx = char.ToUpperInvariant(correct[0]) - 'A';
                            if (idx < 0 && correct.Length >= 2 && "ABCDabcd".Contains(correct[0]) && (correct[1] == '.' || correct[1] == ')' || correct[1] == ':'))
                                idx = char.ToUpperInvariant(correct[0]) - 'A';
                            if (idx < 0)
                                idx = options.FindIndex(o => o.Contains(correct, StringComparison.OrdinalIgnoreCase) || correct.Contains(o, StringComparison.OrdinalIgnoreCase));
                        }
                        if (options.Count != 4 || idx < 0 || idx > 3 || IsNearDuplicateQuestion(text, options[idx], mcqList))
                        {
                            seenQuestions.Remove(normKey);
                            continue;
                        }
                        mcqList.Add(new AiGeneratedQuestion
                        {
                            Type = "mcq", Question = text, Options = options,
                            Option_A = options[0], Option_B = options[1], Option_C = options[2], Option_D = options[3],
                            Correct_Option = ((char)('A' + idx)).ToString(), Explanation = expected,
                            Difficulty = label, Bloom_Level = bloomLabel, Clo_Code = cloCode,
                            Grounded = isDocGrounded, Source = src
                        });
                        qIndex++;
                    }
                    else if (Module3Payloads.Str(q["type"]) == "essay" && !string.IsNullOrWhiteSpace(expected))
                    {
                        if (essayList.Count >= numEssay) continue;
                        if (IsNearDuplicateQuestion(text, null, essayList))
                        {
                            seenQuestions.Remove(normKey);
                            continue;
                        }
                        essayList.Add(new AiGeneratedQuestion
                        {
                            Type = "essay", Question = text, Key_Points = expected, Rubric = expected,
                            Explanation = expected, Difficulty = label, Bloom_Level = bloomLabel, Clo_Code = cloCode,
                            Grounded = isDocGrounded, Source = src
                        });
                        qIndex++;
                    }
                }

                // If an older cached AiDocId on Render produced TOC/meta questions ("Mục 4.2.1...", "Bài 8..."),
                // immediately re-index with TOC-stripped body chapters (or switch to direct cleaned body excerpts if rate-limited).
                if (droppedMetaInRound > 0 && usedDocIds.Count > 0 && docs.Count > 0)
                {
                    if (!reindexedCleanedBody)
                    {
                        reindexedCleanedBody = true;
                        var refreshedIds = await EnsureDocumentsOnModule3Async(docs, module3, forceReupload: true, null, focusHint);
                        if (refreshedIds.Count > 0 && !refreshedIds.SequenceEqual(usedDocIds))
                            usedDocIds = refreshedIds;
                        else
                            usedDocIds.Clear();
                    }
                    else
                    {
                        usedDocIds.Clear();
                    }
                }
            }

            var finalQuestions = mcqList.Concat(essayList).ToList();
            bool finalGrounded = finalQuestions.Count > 0 && finalQuestions.All(q => q.Grounded == true);
            if (finalQuestions.Count > 0 && (mcqList.Count < numMcq || essayList.Count < numEssay))
                docFallbackWarning = $"AI mới tạo được {finalQuestions.Count}/{numMcq + numEssay} câu hợp lệ. {lastError}".Trim();
            if (dto.NumCode > 0 && (docs.Count > 0 || !string.IsNullOrWhiteSpace(dto.AiDocId)))
                docFallbackWarning = $"{docFallbackWarning} Module 3 chưa hỗ trợ sinh câu lập trình; hãy bổ sung thủ công hoặc từ ngân hàng.".Trim();
            return new(finalQuestions, finalGrounded, finalQuestions.Count == 0 ? (lastError ?? "Dịch vụ AI không trả về câu hỏi hợp lệ.") : docFallbackWarning, duplicateCount);
        }

        // ------------------------------------------------------------------ helpers

        private IActionResult ExamRubricQuestionError() => BadRequest(new
        {
            success = false,
            code = "EXAM_RUBRIC_QUESTION",
            message = "Dán nguyên văn nội dung của một câu tự luận hoặc lập trình trong đề đã chọn. Nội dung phải khớp duy nhất một câu."
        });

        private async Task<Question?> MatchExamRubricQuestionAsync(int examId, string questionText, int? sourceId)
        {
            var assigned = await _db.ExamQuestions.AsNoTracking().Include(eq => eq.Question)
                .Where(eq => eq.ExamId == examId && (!sourceId.HasValue || eq.QuestionId == sourceId))
                .ToListAsync();
            static string Normalize(string text) => text.ReplaceLineEndings("\n").Trim();
            var text = Normalize(questionText);
            if (text.Length is < 5 or > 2000) return null;
            var matches = assigned.Select(eq => eq.GetContent()).Where(q => q.Type is "essay" or "code" &&
                Normalize(q.QuestionText) == text).Take(2).ToList();
            return matches.Count == 1 ? matches[0] : null;
        }

        private async Task<IActionResult?> CheckRubricTargetAsync(int subjectId, int? inClassAssessmentId, int? homeAssignmentId, int? examId = null)
        {
            if (inClassAssessmentId.HasValue &&
                !await _db.InClassAssessments.AnyAsync(a => a.Id == inClassAssessmentId.Value && a.SubjectId == subjectId))
                return BadRequest(new { success = false, code = "ASSESSMENT_SCOPE", message = "Bài kiểm tra không thuộc học phần này." });
            if (examId.HasValue &&
                !await _db.Exams.AnyAsync(e => e.Id == examId.Value && e.SubjectId == subjectId))
                return BadRequest(new { success = false, code = "ASSESSMENT_SCOPE", message = "Đề kiểm tra không thuộc học phần này." });
            if (examId.HasValue && !await CanManageExam(examId.Value))
                return Forbid();
            if (homeAssignmentId.HasValue &&
                !await _db.HomeAssignments.AnyAsync(a => a.Id == homeAssignmentId.Value && a.SubjectId == subjectId &&
                    a.CourseClass != null && a.CourseClass.LecturerEmail.ToUpper() == LecturerEmailKey))
                return Forbid();
            return null;
        }

        /// <summary>Returns Module 3 document ids, uploading documents that were never indexed there (or re-uploading when forceReupload is true).</summary>
        private async Task<List<string>> EnsureDocumentsOnModule3Async(
            List<AcademicDocument> docs, IModule3Client module3, bool forceReupload = false, Action<string>? onError = null, string? focusHint = null)
        {
            var targets = forceReupload ? docs : docs.Where(d => !Guid.TryParse(d.AiDocId, out _));
            foreach (var doc in targets)
            {
                var up = await Module3Payloads.TryUploadAcademicDocumentAsync(doc, module3, forceReupload: forceReupload, HttpContext.RequestAborted, focusHint);
                if (up is { Ok: false } && !string.IsNullOrWhiteSpace(up.Message))
                    onError?.Invoke(up.Message);
            }
            await _db.SaveChangesAsync();
            return Module3Payloads.AiDocumentIds(docs);
        }

        private IActionResult AiError(Module3Result res, string fallbackMessage)
        {
            var status = res.StatusCode switch
            {
                504 => 504,
                422 or 400 => 422,
                429 => 429,
                _ => 503
            };
            return StatusCode(status, new
            {
                success = false,
                code = string.IsNullOrWhiteSpace(res.ErrorCode) ? "AI_UNAVAILABLE" : res.ErrorCode,
                message = string.IsNullOrWhiteSpace(res.Message) ? fallbackMessage : $"{fallbackMessage} {res.Message}"
            });
        }

        private static object RubricView(AiRubric r) => new
        {
            r.Id,
            r.SubjectId,
            r.InClassAssessmentId,
            r.HomeAssignmentId,
            r.ExamId,
            r.ExamQuestionSourceId,
            r.AssessmentContext,
            r.QuestionText,
            r.ExpectedAnswer,
            r.Status,
            r.Grounded,
            r.CreatedAtUtc,
            r.ApprovedAtUtc,
            r.UpdatedAtUtc,
            Rubric = JsonNode.Parse(string.IsNullOrWhiteSpace(r.RubricJson) ? "{}" : r.RubricJson)
        };
    }

    public class GenerateAiRubricDto
    {
        public int SubjectId { get; set; }
        public int? InClassAssessmentId { get; set; }
        public int? HomeAssignmentId { get; set; }
        public int? ExamId { get; set; }
        public string? Question { get; set; }
        public string? ExpectedAnswer { get; set; }
        public List<int>? DocumentIds { get; set; }
    }

    public class UpdateAiRubricDto
    {
        public JsonNode? Rubric { get; set; }
        public string? Question { get; set; }
        public string? ExpectedAnswer { get; set; }
    }

    public class ConfirmHomeworkAiDto
    {
        public string? Result { get; set; } // Pass / Fail; null = accept the AI suggestion
        public string? Note { get; set; }
    }
}
