using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Channels;
using System.Threading.Tasks;
using backend_api.Data;
using backend_api.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace backend_api.Services
{
    public enum HomeworkAiOutcome
    {
        // Retained for callers built against the original enum; current AI grading never returns it.
        Graded = 0,
        NeedsReview = 1,
        NoApprovedRubric = 2,
        NotPending = 3,
        NotFound = 4,
        AiFailed = 5
    }

    public sealed record HomeworkAiGradeResult(HomeworkAiOutcome Outcome, string? Result = null, string? Message = null);

    /// <summary>
    /// Every Module 3 verdict is a suggestion. Only a lecturer can finalize homework.
    /// </summary>
    public class HomeworkAiGrader
    {
        public const int MaxAnswerChars = 60000;
        private readonly ApplicationDbContext _db;
        private readonly IModule3Client _ai;
        private readonly ILogger<HomeworkAiGrader> _log;

        public HomeworkAiGrader(ApplicationDbContext db, IModule3Client ai, ILogger<HomeworkAiGrader> log)
        {
            _db = db;
            _ai = ai;
            _log = log;
        }

        public async Task<HomeworkAiGradeResult> GradeAsync(int submissionId, CancellationToken ct = default, bool queued = false)
        {
            var sub = await _db.HomeSubmissions.AsNoTracking().FirstOrDefaultAsync(s => s.Id == submissionId, ct);
            if (sub == null) return new(HomeworkAiOutcome.NotFound);
            if (sub.Result != "Pending" || sub.Status != "Submitted" || sub.GradedBy != null || (queued && sub.AiSuggestedResult != null)) return new(HomeworkAiOutcome.NotPending);

            var rubric = AiRubricSnapshot.Read<AiRubricSnapshot>(sub.AiRubricSnapshotJson);
            if (rubric?.GradingRubric() is not { } rubricObj) return new(HomeworkAiOutcome.NoApprovedRubric);

            var answer = sub.AnswerText ?? string.Empty;
            if (answer.Length > MaxAnswerChars) answer = answer[..MaxAnswerChars];

            var request = new JsonObject
            {
                ["assessment_context"] = "homework",
                ["submission_kind"] = "typed",
                ["question"] = Module3Payloads.Trim(rubric.QuestionText, 2000),
                ["rubric"] = rubricObj,
                ["answer"] = answer,
                ["expected_answer"] = string.IsNullOrWhiteSpace(rubric.ExpectedAnswer) ? null : rubric.ExpectedAnswer,
                ["submission_ref"] = Module3Payloads.SubmissionRef("HS", sub.Id),
                ["language"] = "vi"
            };

            var res = await _ai.GradeAsync(request, ct);
            if (!res.Ok || res.Body is not JsonObject body)
                return await FailAsync(submissionId, $"{res.ErrorCode}: {res.Message}");

            var verdict = Module3Payloads.Str(body["result"]);
            if (verdict != "PASS" && verdict != "FAIL")
                return await FailAsync(submissionId, "Dịch vụ AI không trả về kết quả Đạt/Không đạt.");

            var passed = verdict == "PASS";
            var suggested = passed ? "Pass" : "Fail";
            var criteria = body["criteria"] as JsonArray ?? new JsonArray();
            var metPercent = MetPercent(rubricObj, criteria);
            var feedback = Module3Payloads.Str(body["feedback"]) ?? string.Empty;
            if (feedback.Length > 4000) feedback = feedback[..4000];
            var criteriaJson = criteria.ToJsonString();
            var flags = string.Join(",", (body["flags"] as JsonArray ?? new JsonArray())
                .Select(Module3Payloads.Str).Where(f => !string.IsNullOrWhiteSpace(f)));
            if (flags.Length > 500) flags = flags[..500];
            if (flags.Length == 0 && Module3Payloads.Str(body["status"]) != "final") flags = "needs_review";

            var updated = await _db.HomeSubmissions
                .Where(s => s.Id == submissionId && s.Result == "Pending" && s.Status == "Submitted" && s.GradedBy == null && (!queued || s.AiSuggestedResult == null))
                .ExecuteUpdateAsync(set => set
                    .SetProperty(s => s.RawPercent, metPercent)
                    .SetProperty(s => s.AiSuggestedResult, suggested)
                    .SetProperty(s => s.AiFlags, flags.Length == 0 ? null : flags)
                    .SetProperty(s => s.AiFeedback, feedback)
                    .SetProperty(s => s.AiCriteriaJson, criteriaJson)
                    .SetProperty(s => s.AiError, (string?)null), ct);
            if (updated == 0) return new(HomeworkAiOutcome.NotPending);

            return new(HomeworkAiOutcome.NeedsReview, suggested, flags.Length == 0 ? null : flags);
        }

        /// <summary>Share of rubric points whose criterion was met (lecturer-facing only, never shown to students).</summary>
        private static double MetPercent(JsonObject rubric, JsonArray criteria)
        {
            var maxById = (rubric["criteria"] as JsonArray ?? new JsonArray())
                .OfType<JsonObject>()
                .Select(c => (Id: Module3Payloads.Str(c["criterion_id"]), Max: Module3Payloads.Num(c["max_points"]) ?? 0))
                .Where(c => c.Id != null)
                .GroupBy(c => c.Id!)
                .ToDictionary(g => g.Key, g => g.First().Max);
            var total = maxById.Values.Sum();
            if (total <= 0) return 0;
            var met = criteria.OfType<JsonObject>()
                .Where(c => c["met"] is JsonValue v && v.TryGetValue<bool>(out var m) && m)
                .Sum(c => maxById.TryGetValue(Module3Payloads.Str(c["criterion_id"]) ?? "", out var p) ? p : 0);
            return Math.Round(met / total * 100.0, 1);
        }

        private async Task<HomeworkAiGradeResult> FailAsync(int submissionId, string error)
        {
            if (error.Length > 500) error = error[..500];
            await _db.HomeSubmissions.Where(s => s.Id == submissionId && s.Result == "Pending" && s.AiSuggestedResult == null && s.GradedBy == null)
                .ExecuteUpdateAsync(set => set.SetProperty(s => s.AiError, error));
            _log.LogWarning("Homework submission {Id} AI grading failed: {Error}", submissionId, error);
            return new(HomeworkAiOutcome.AiFailed, Message: error);
        }
    }

    /// <summary>In-memory queue of homework submission ids waiting for AI grading.</summary>
    public class HomeworkAiGradingQueue
    {
        private readonly Channel<int> _channel = Channel.CreateBounded<int>(
            // Nonblocking TryWrite must return false at capacity. DropWrite reports success even when it discards the ID.
            new BoundedChannelOptions(1000) { FullMode = BoundedChannelFullMode.Wait });

        private readonly System.Collections.Concurrent.ConcurrentDictionary<int, byte> _claimed = new();

        public bool Enqueue(int submissionId)
        {
            if (!_claimed.TryAdd(submissionId, 0)) return false;
            if (_channel.Writer.TryWrite(submissionId)) return true;
            Complete(submissionId);
            return false;
        }

        internal bool IsClaimed(int id) => _claimed.ContainsKey(id);
        internal void Complete(int id) => _claimed.TryRemove(id, out _);
        internal bool TryRead(out int id) => _channel.Reader.TryRead(out id);
        internal ValueTask<bool> WaitAsync(CancellationToken ct) => _channel.Reader.WaitToReadAsync(ct);

    }

    public class HomeworkAiGradingWorker : BackgroundService
    {
        private readonly HomeworkAiGradingQueue _queue;
        private readonly IServiceScopeFactory _scopes;
        private readonly ILogger<HomeworkAiGradingWorker> _log;

        public HomeworkAiGradingWorker(HomeworkAiGradingQueue queue, IServiceScopeFactory scopes,
            ILogger<HomeworkAiGradingWorker> log)
        {
            _queue = queue;
            _scopes = scopes;
            _log = log;
        }

        protected override async Task ExecuteAsync(CancellationToken stoppingToken)
        {
            // SQLite is the source of pending work. A full channel only delays discovery.
            while (!stoppingToken.IsCancellationRequested)
            {
                if (!_queue.TryRead(out var id))
                {
                    await RequeueLeftoversAsync(stoppingToken);
                    if (!_queue.TryRead(out id))
                    {
                        using var wake = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
                        wake.CancelAfter(TimeSpan.FromSeconds(30));
                        try { await _queue.WaitAsync(wake.Token); }
                        catch (OperationCanceledException) when (!stoppingToken.IsCancellationRequested) { }
                        continue;
                    }
                }
                try
                {
                    using var scope = _scopes.CreateScope();
                    var grader = scope.ServiceProvider.GetRequiredService<HomeworkAiGrader>();
                    await grader.GradeAsync(id, stoppingToken, queued: true);
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
                {
                    break;
                }
                catch (Exception ex)
                {
                    _log.LogError(ex, "Homework AI grading crashed for submission {Id}", id);
                    await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
                }
                finally { _queue.Complete(id); }
            }
        }

        /// <summary>Submissions queued before a restart (still Pending, never tried) are picked up again.</summary>
        private async Task RequeueLeftoversAsync(CancellationToken ct)
        {
            try
            {
                using var scope = _scopes.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
                // Skip malformed legacy snapshots before counting the batch, so they cannot block later IDs.
                var pending = db.HomeSubmissions.AsNoTracking()
                    .Where(s => s.Result == "Pending" && s.Status == "Submitted" && s.GradedBy == null &&
                                s.AiError == null && s.AiSuggestedResult == null && s.AiRubricSnapshotJson != null)
                    .OrderBy(s => s.Id).Select(s => new { s.Id, s.AiRubricSnapshotJson });
                var count = 0;
                await foreach (var row in pending.AsAsyncEnumerable().WithCancellation(ct))
                {
                    if (!AiRubricSnapshot.CanGrade(row.AiRubricSnapshotJson)) continue;
                    if (_queue.Enqueue(row.Id) && ++count == 500) break;
                }

            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _log.LogWarning(ex, "Could not re-queue pending homework submissions");
            }
        }
    }
}
