using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Nodes;
using backend_api.Controllers;
using backend_api.Data;
using backend_api.Models;
using backend_api.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.DependencyInjection;

internal static class RubricSnapshotTests
{
    public static async Task RunAsync(Action<bool, string> check)
    {
        var saturated = new HomeworkAiGradingQueue();
        var accepted = Enumerable.Range(1, 1001).Count(saturated.Enqueue);
        Console.WriteLine($"METRIC queue capacity=1000 attempts=1001 accepted={accepted}");
        check(accepted == 1000, "WEB07 saturated queue reports rejected writes to the caller");
        await using var sqlite = new SqliteConnection("Data Source=:memory:");
        await sqlite.OpenAsync();
        SqliteSchemaVersioning.EnsureCurrent(sqlite);
        var options = new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(sqlite).Options;
        await using var db = new ApplicationDbContext(options);
        var subject = new Subject { Code = "H01-SNAPSHOT", Name = "Synthetic snapshot fixture", TotalCredits = 1 };
        db.Subjects.Add(subject);
        await db.SaveChangesAsync();
        const string teacher = "snapshot-teacher@example.invalid";
        var course = new CourseClass { SubjectId = subject.Id, ClassCode = "H01-1", ClassName = "H01 synthetic class", LecturerEmail = teacher };
        var assessment = new InClassAssessment { SubjectId = subject.Id, Title = "Original code exercise", WeightPercentage = 100 };
        db.AddRange(course, assessment);
        await db.SaveChangesAsync();
        foreach (var student in new[] { "H01A", "H01B", "H01C" })
            db.ClassEnrollments.Add(new ClassEnrollment { CourseClassId = course.Id, StudentCode = student, StudentName = student });
        var home = new HomeAssignment
        {
            SubjectId = subject.Id, CourseClassId = course.Id, Title = "Synthetic homework",
            DeadlineUtc = DateTime.UtcNow.AddHours(3), IsActive = true, PassThreshold = 60
        };
        db.Add(home);
        await db.SaveChangesAsync();
        var queue = new HomeworkAiGradingQueue();
        StudentController Student(string code) => new(db, null!, null!) { ControllerContext = Context("Student", "StudentCode", code) };
        var lecturer = new LecturerController(db, null!, null!) { ControllerContext = Context("Lecturer", ClaimTypes.Email, teacher) };
        AiRubric Rubric(string mark, int? homeId = null, int? assessmentId = null) => new()
        {
            SubjectId = subject.Id, HomeAssignmentId = homeId, InClassAssessmentId = assessmentId,
            AssessmentContext = homeId.HasValue ? "homework" : "in_class",
            Status = "Approved", ApprovedAtUtc = DateTime.UtcNow, CreatedByEmail = teacher,
            QuestionText = $"Synthetic prompt {mark}", ExpectedAnswer = $"Reference {mark}",
            RubricJson = new JsonObject
            {
                ["fixture"] = mark,
                ["criteria"] = new JsonArray(new JsonObject { ["criterion_id"] = "c1", ["max_points"] = 10 })
            }.ToJsonString()
        };
        var unpinned = Ok(await Student("H01C").SubmitHomeAssignment(home.Id,
            new SubmitHomeAssignmentDto { AnswerText = "Answer submitted before any rubric" }, queue));
        check(!unpinned.GetProperty("aiGrading").GetBoolean(), "H01 homework: no approved rubric leaves the attempt for manual grading");

        var rubricA = Rubric("Home-A", homeId: home.Id);
        var roomA = Rubric("Room-A", assessmentId: assessment.Id);
        db.AddRange(rubricA, roomA);
        await db.SaveChangesAsync();
        var assignmentState = Ok(await lecturer.GetHomeAssignmentSubmissions(home.Id));
        check(assignmentState.GetProperty("hasApprovedRubric").GetBoolean() &&
            !assignmentState.GetProperty("hasFrozenSubmissionRubric").GetBoolean() &&
            !assignmentState.GetProperty("submissions")[0].GetProperty("hasFrozenRubric").GetBoolean(),
            "Graphify homework: current approval is separate from an older attempt's missing snapshot");

        var validation = new Module3QuestionStub();
        foreach (var field in new[] { "question", "expectedAnswer" })
        {
            var update = await lecturer.UpdateAiRubric(rubricA.Id, new UpdateAiRubricDto
            {
                Question = field == "question" ? new string('Q', 2001) : "Replacement prompt",
                ExpectedAnswer = field == "expectedAnswer" ? new string('A', 10001) : "Replacement reference",
                Rubric = JsonNode.Parse(rubricA.RubricJson)!.AsObject()
            }, validation);
            var current = await db.AiRubrics.AsNoTracking().SingleAsync(r => r.Id == rubricA.Id);
            check(update is BadRequestObjectResult bad &&
                JsonSerializer.SerializeToElement(bad.Value).GetProperty("field").GetString() == field &&
                current.QuestionText == "Synthetic prompt Home-A" && current.ExpectedAnswer == "Reference Home-A" &&
                current.Status == "Approved" && current.RubricJson == rubricA.RubricJson,
                $"Graphify rubric: {field} over the limit returns 400 without a partial save or unapproval");
        }
        var oldResult = Ok(await Student("H01A").SubmitHomeAssignment(home.Id,
            new SubmitHomeAssignmentDto { AnswerText = "Answer bound to A" }, queue));
        var oldId = oldResult.GetProperty("submission").GetProperty("Id").GetInt32();
        check(oldResult.GetProperty("aiGrading").GetBoolean() &&
            !oldResult.GetRawText().Contains("rubric", StringComparison.OrdinalIgnoreCase),
            "H01 homework: the student receives no private rubric payload");
        var published = Ok(await lecturer.PublishExamRoomSession(assessment.Id,
            new PublishSessionDto { CourseClassId = course.Id, IpPolicy = "any" }, new ConfigurationBuilder().Build()));
        var oldRoomId = published.GetProperty("session").GetProperty("Id").GetInt32();
        var oldRoom = await db.ExamRoomSessions.SingleAsync(x => x.Id == oldRoomId);
        check(oldRoom.GradingSnapshotJson?.Contains("Room-A", StringComparison.Ordinal) == true &&
            !published.GetRawText().Contains("Room-A", StringComparison.Ordinal) &&
            !JsonSerializer.Serialize(oldRoom, new JsonSerializerOptions
            {
                ReferenceHandler = System.Text.Json.Serialization.ReferenceHandler.IgnoreCycles
            }).Contains("Room-A", StringComparison.Ordinal),
            "H01 code room: publishing freezes rubric and hides it from JSON responses");

        var rubricB = Rubric("Home-B", homeId: home.Id);
        rubricB.Status = "Draft";
        var roomB = Rubric("Room-B", assessmentId: assessment.Id);
        db.RemoveRange(rubricA, roomA);
        db.AddRange(rubricB, roomB);
        assessment.Title = "Changed live code exercise";
        oldRoom.Status = "Closed";
        await db.SaveChangesAsync();
        var stub = new Module3QuestionStub();
        var legacyQueue = new HomeworkAiGradingQueue();
        var approved = Ok(await lecturer.ApproveAiRubric(rubricB.Id, stub, queue: legacyQueue));
        check(approved.GetProperty("queuedSubmissions").GetInt32() == 0 &&
            Enumerable.Range(1, 1000).Count(legacyQueue.Enqueue) == 1000,
            "Graphify C# compatibility: legacy rubric approval signature does not enqueue older work");
        check((int)HomeworkAiOutcome.Graded == 0 && (int)HomeworkAiOutcome.NeedsReview == 1 &&
            (int)HomeworkAiOutcome.NoApprovedRubric == 2 && (int)HomeworkAiOutcome.NotPending == 3 &&
            (int)HomeworkAiOutcome.NotFound == 4 && (int)HomeworkAiOutcome.AiFailed == 5,
            "Graphify C# compatibility: original HomeworkAiOutcome names and ordinals remain available");
        check(typeof(LecturerController).GetMethod(nameof(LecturerController.ApproveAiRubric),
                [typeof(int), typeof(IModule3Client), typeof(HomeworkAiGradingQueue)])!
                .IsDefined(typeof(NonActionAttribute), inherit: true) &&
            typeof(LecturerController).GetMethod(nameof(LecturerController.ConfirmFlaggedHomeworkAi))!
                .IsDefined(typeof(NonActionAttribute), inherit: true),
            "Graphify C# compatibility: legacy controller entry points are not HTTP routes");
        var newResult = Ok(await Student("H01B").SubmitHomeAssignment(home.Id,
            new SubmitHomeAssignmentDto { AnswerText = "Answer bound to B" }, queue));
        var newId = newResult.GetProperty("submission").GetProperty("Id").GetInt32();
        var newRoomResult = Ok(await lecturer.PublishExamRoomSession(assessment.Id,
            new PublishSessionDto { CourseClassId = course.Id, IpPolicy = "any" }, new ConfigurationBuilder().Build()));
        var newRoomId = newRoomResult.GetProperty("session").GetProperty("Id").GetInt32();
        var withoutRubricId = unpinned.GetProperty("submission").GetProperty("Id").GetInt32();

        home.DeadlineUtc = DateTime.UtcNow.AddMinutes(-1);
        await db.SaveChangesAsync();
        async Task<string> Eligibility(string code)
        {
            var expired = await db.HomeAssignments.AsNoTracking().Include(a => a.Submissions)
                .Where(a => a.DeadlineUtc < DateTime.UtcNow).ToListAsync();
            return ExamEligibilityPolicy.Evaluate(code, expired, 50, null).Status;
        }
        var originalSnapshot = await db.HomeSubmissions.AsNoTracking().Where(s => s.Id == oldId)
            .Select(s => s.AiRubricSnapshotJson).SingleAsync();
        foreach (var fault in new[] { 429, 503, 504 })
        {
            using var handler = new GradingFaultHandler(fault);
            using var http = new HttpClient(handler);
            var client = handler.CreateClient(http);
            var grader = new HomeworkAiGrader(db, client, NullLogger<HomeworkAiGrader>.Instance);
            var result = await grader.GradeAsync(oldId);
            var stored = await db.HomeSubmissions.AsNoTracking().SingleAsync(s => s.Id == oldId);
            check(result.Outcome == HomeworkAiOutcome.AiFailed && handler.Kinds.SequenceEqual(new[] { "typed" }) &&
                  (fault != 504 || handler.Cancelled == 1) && stored.Result == "Pending" && stored.AiSuggestedResult == null &&
                  stored.AiRubricSnapshotJson == originalSnapshot && stored.AnswerText == "Answer bound to A" &&
                  await Eligibility("H01A") == "PendingReview", $"WEB07 homework fault {fault} preserves pending review");
        }
        var seen = new List<(string Mark, string Prompt, string Ref)>();
        var failOnce = true;
        stub.GradeRespond = json =>
        {
            var marker = json["rubric"]!["fixture"]!.GetValue<string>();
            seen.Add((marker, json["question"]!.GetValue<string>(), json["expected_answer"]!.GetValue<string>()));
            if (marker == "Home-A" && failOnce)
            {
                failOnce = false;
                return Module3Result.Fail(503, "TEST_UNAVAILABLE", "Synthetic outage");
            }
            return new Module3Result { Ok = true, StatusCode = 200, Body = new JsonObject
            {
                ["result"] = marker == "Home-B" ? "FAIL" : "PASS", ["status"] = "final", ["suggested_total"] = 8.0, ["max_score"] = 10.0
            }};
        };
        await using (var afterRestart = new ApplicationDbContext(options))
        {
            var grader = new HomeworkAiGrader(afterRestart, stub, NullLogger<HomeworkAiGrader>.Instance);
            check((await grader.GradeAsync(oldId)).Outcome == HomeworkAiOutcome.AiFailed &&
                await Eligibility("H01A") == "PendingReview",
                "H01 homework: outage keeps the original pending attempt");
        }
        await using (var anotherWorkerScope = new ApplicationDbContext(options))
        {
            var grader = new HomeworkAiGrader(anotherWorkerScope, stub, NullLogger<HomeworkAiGrader>.Instance);
            var pass = await grader.GradeAsync(oldId);
            var fail = await grader.GradeAsync(newId);
            var before = await Eligibility("H01B");
            check(pass.Outcome == HomeworkAiOutcome.NeedsReview && fail.Outcome == HomeworkAiOutcome.NeedsReview &&
                before == "PendingReview" && await Eligibility("H01A") == "PendingReview",
                $"N01 expired homework: AI PASS/FAIL require review (FAIL decision={before})");
            check((await grader.GradeAsync(withoutRubricId)).Outcome == HomeworkAiOutcome.NoApprovedRubric &&
                seen.SequenceEqual(new[] { ("Home-A", "Synthetic prompt Home-A", "Reference Home-A"),
                    ("Home-A", "Synthetic prompt Home-A", "Reference Home-A"), ("Home-B", "Synthetic prompt Home-B", "Reference Home-B") }),
                "H01 homework: retry reads original JSON after source deletion, new work uses B and legacy work is not backfilled");
        }

        var pending = await db.HomeSubmissions.AsNoTracking().Where(s => s.Id == oldId || s.Id == newId).ToListAsync();
        check(pending.Count == 2 && pending.All(s => s.GradedBy == null && s.Result == "Pending" &&
              s.AiFlags == null && s.AiSuggestedResult == (s.Id == oldId ? "Pass" : "Fail")),
              "N01 final AI suggestions leave official results unchanged");
        var studentView = Ok(await Student("H01B").GetMyHomeAssignments(course.Id))[0].GetProperty("Submissions")[0];
        check(studentView.GetProperty("RawPercent").ValueKind == JsonValueKind.Null &&
              !studentView.TryGetProperty("AiSuggestedResult", out _), "N01 pending suggestion is private");
        var reviewer = new HomeworkAiGrader(db, stub, NullLogger<HomeworkAiGrader>.Instance);
        stub.GradeRespond = _ => new Module3Result { Ok = true, StatusCode = 200, Body = new JsonObject
        {
            ["result"] = "FAIL", ["status"] = "needs_review", ["flags"] = new JsonArray("unreadable")
        }};
        var flagged = Ok(await lecturer.GradeHomeSubmissionByAi(newId, reviewer));
        check(flagged.GetProperty("result").GetString() == "Pending" && flagged.GetProperty("flags").GetString() == "unreadable" &&
              await Eligibility("H01B") == "PendingReview", "N01 flagged FAIL stays pending after deadline");
        // Flip the AI verdict before confirmation to exercise a lecturer override.
        Ok(await lecturer.GradeHomeSubmissionByAi(oldId, reviewer));
        var unrelatedLecturer = new LecturerController(db, null!, null!)
            { ControllerContext = Context("Lecturer", ClaimTypes.Email, "another-fixture@example.invalid") };
        check(await unrelatedLecturer.ConfirmFlaggedHomeworkAi(oldId, new ConfirmHomeworkAiDto { Result = "Pass" })
            is ForbidResult, "Graphify C# compatibility: the legacy confirmation method preserves class authorization");
        Ok(await lecturer.ConfirmFlaggedHomeworkAi(oldId, new ConfirmHomeworkAiDto { Result = "Pass" }));
        Ok(await lecturer.ConfirmHomeworkAi(newId, null));
        check(await Eligibility("H01A") == "Eligible" && await Eligibility("H01B") == "Banned" &&
              (await reviewer.GradeAsync(oldId)).Outcome == HomeworkAiOutcome.NotPending &&
              await db.HomeSubmissions.AsNoTracking().CountAsync(s => s.GradedBy == "Lecturer") == 2,
              "N01 lecturer confirmation alone applies Pass/Fail and protects reviewed work");
        var reviewed = Ok(await Student("H01A").GetMyHomeAssignments(course.Id))[0].GetProperty("Submissions")[0];
        check(reviewed.GetProperty("Result").GetString() == "Pass" &&
              reviewed.GetProperty("RawPercent").ValueKind == JsonValueKind.Null &&
              await db.AdminAudits.CountAsync(a => a.TargetType == "HomeSubmission" &&
                  a.ActorEmail.ToUpper() == teacher.ToUpper() && a.Action == "ConfirmHomeworkAi") == 2,
              "N01 lecturer verdict recorded without publishing AI percent");
        var homeList = Ok(await lecturer.GetHomeAssignmentSubmissions(home.Id)).GetProperty("submissions").EnumerateArray().ToList();
        check(homeList.Count(s => s.GetProperty("hasFrozenRubric").GetBoolean()) == 2 &&
              !homeList.Single(s => s.GetProperty("Id").GetInt32() == withoutRubricId).GetProperty("hasFrozenRubric").GetBoolean(),
              "WEB05 live rubric does not enable AI on a legacy attempt");
        stub.GradeRespond = json =>
        {
            seen.Add((json["rubric"]!["fixture"]!.GetValue<string>(), json["question"]!.GetValue<string>(), json["expected_answer"]!.GetValue<string>()));
            return new Module3Result { Ok = true, StatusCode = 200, Body = new JsonObject
                { ["suggested_total"] = 8.0, ["max_score"] = 10.0, ["status"] = "final" } };
        };
        var invalid = await db.HomeSubmissions.SingleAsync(s => s.Id == withoutRubricId);
        invalid.AiRubricSnapshotJson = "{}";
        await db.SaveChangesAsync();
        check(await lecturer.QueuePendingHomeworkForAi(home.Id, queue) is ObjectResult { StatusCode: 409 },
              "WEB05 batch grading rejects invalid snapshot even with live rubric");
        invalid.AiSuggestedResult = "Pass";
        await db.SaveChangesAsync();
        check(await lecturer.ConfirmHomeworkAi(invalid.Id, null) is ObjectResult { StatusCode: 409 } &&
              await lecturer.ConfirmFlaggedHomeworkAi(invalid.Id, null) is ObjectResult { StatusCode: 409 } &&
              (await reviewer.GradeAsync(invalid.Id)).Outcome == HomeworkAiOutcome.NoApprovedRubric,
              "WEB05 invalid snapshot cannot be confirmed through the AI endpoint");
        check(CodeRoomGradingSnapshot.ReadValid("""{"Title":"Room","Guide":"No criteria","HasGuide":false}""") == null &&
              !AiRubricSnapshot.CanGrade(JsonSerializer.Serialize(new AiRubricSnapshot(1, DateTime.UtcNow, null, "Question",
                  "Expected", """{"criteria":[{"name":"missing points"}]}"""))),
              "WEB05 no guide or malformed rubric means manual grading");
        var sourceFile = Path.Combine(Path.GetTempPath(), $"ictu-h01-code-{Guid.NewGuid():N}.sql");
        await File.WriteAllTextAsync(sourceFile, "-- synthetic fixture\nSELECT 1;");
        try
        {
            var oldCode = new CodeSubmission { ExamRoomSessionId = oldRoomId, StudentCode = "H01A", StoredPath = sourceFile, OriginalFileName = "sample.sql" };
            var newCode = new CodeSubmission { ExamRoomSessionId = newRoomId, StudentCode = "H01B", StoredPath = sourceFile, OriginalFileName = "sample.sql" };
            db.AddRange(oldCode, newCode);
            await db.SaveChangesAsync();
            var listed = Ok(await lecturer.ListCodeSubmissions(oldRoomId)).GetProperty("submissions")[0];
            check(listed.TryGetProperty("gradingMode", out var mode) && mode.GetString() == "rubric",
                "WEB05 lecturer list identifies a frozen code rubric");
            Ok(await lecturer.GradeCodeByAi(oldCode.Id, stub));
            Ok(await lecturer.GradeCodeByAi(newCode.Id, stub));
            check(seen.TakeLast(2).SequenceEqual(new[] { ("Room-A", "Synthetic prompt Room-A", "Reference Room-A"),
                ("Room-B", "Synthetic prompt Room-B", "Reference Room-B") }) &&
                await db.CodeSubmissions.AsNoTracking().Where(s => s.Id == oldCode.Id || s.Id == newCode.Id)
                    .AllAsync(s => s.Score == null && s.AiSuggestedScore == 8),
                "H01 code room: old and new rooms use different frozen rubrics, both pending lecturer confirmation");
        }
        finally { File.Delete(sourceFile); }

        await using var oldSchema = new SqliteConnection("Data Source=:memory:");
        await oldSchema.OpenAsync();
        sqlite.BackupDatabase(oldSchema);
        using (var downgrade = oldSchema.CreateCommand())
        {
            downgrade.CommandText = """
                ALTER TABLE ExamSessions DROP COLUMN AiRubricSnapshotJson;
                ALTER TABLE HomeSubmissions DROP COLUMN AiRubricSnapshotJson;
                ALTER TABLE ExamRoomSessions DROP COLUMN GradingSnapshotJson;
                ALTER TABLE CodeSubmissions DROP COLUMN AiCriteriaJson;
                ALTER TABLE CodeSubmissions DROP COLUMN AiFlags;
                ALTER TABLE Exams DROP COLUMN MonitoringPolicyJson;
                DELETE FROM SchemaMigrations WHERE Version >= 9;
                """;
            downgrade.ExecuteNonQuery();
        }
        await using var upgraded = new SqliteConnection("Data Source=:memory:");
        await upgraded.OpenAsync();
        oldSchema.BackupDatabase(upgraded);
        SqliteSchemaVersioning.EnsureCurrent(upgraded);
        SqliteSchemaVersioning.EnsureCurrent(upgraded);
        using (var checkPolicyMigration = upgraded.CreateCommand())
        {
            checkPolicyMigration.CommandText = "SELECT COUNT(*) FROM SchemaMigrations WHERE Version=10";
            check(Convert.ToInt32(checkPolicyMigration.ExecuteScalar()) == 1, "MON-01 v10 migration is idempotent");
            checkPolicyMigration.CommandText = "SELECT COUNT(*) FROM Exams WHERE MonitoringPolicyJson IS NOT NULL";
            check(Convert.ToInt32(checkPolicyMigration.ExecuteScalar()) == 0, "MON-01 existing exams stay unconfigured after upgrade");
        }
        check(MonitoringAppPolicy.Normalize("CalculatorApp.exe") == "calculator" &&
            MonitoringAppPolicy.Normalize("Visual Studio") == "devenv" &&
            MonitoringAppPolicy.Normalize("vscode") == "code" &&
            MonitoringAppPolicy.Normalize("code-helper") == "code-helper" &&
            !MonitoringAppPolicy.TryCreate(["calc"], ["calculator"], out _), "Exact app aliases and canonical collisions");
        var apps = MonitoringAppPolicy.FromJson("""{"allowedApps":["code","devenv"],"blockedApps":["calculator"],"remindUnknownApps":true}""");
        check(apps?.RemindUnknownApps == true && apps.Classify("code") == null && apps.Classify("searchhost") == null &&
            apps.Classify("calculator") == "MonitoringBlockedApp" &&
            new[] { "chrome", "dotnet", "windowsterminal", "code-helper" }.All(a => apps.Classify(a) == "MonitoringUnknownApp") &&
            MonitoringAppPolicy.FromJson(apps.ToJson())?.RemindUnknownApps == true &&
            MonitoringAppPolicy.FromJson("{}") == null, "Desktop policy round-trip and unknown defaults");
        check(MonitoringAppPolicy.TryCreate(["NOTEPAD.EXE", "notepad"], ["mspaint"], out var normalized) &&
            normalized?.AllowedApps.SequenceEqual(new[] { "notepad" }) == true &&
            MonitoringAppPolicy.FromJson(normalized.ToJson())?.BlockedApps.SequenceEqual(new[] { "mspaint" }) == true,
            "MON-01 app policy normalizes and round-trips");
        check(!MonitoringAppPolicy.TryCreate(["Notepad.exe"], ["NOTEPAD"], out _) &&
            !MonitoringAppPolicy.TryCreate([], ["C:\\Apps\\notepad.exe"], out _),
            "MON-01 rejects overlap and paths");
        await using var restored = new ApplicationDbContext(new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(upgraded).Options);
        var legacyLecturer = new LecturerController(restored, null!, null!) { ControllerContext = lecturer.ControllerContext };
        var legacyCode = Ok(await legacyLecturer.ListCodeSubmissions(oldRoomId)).GetProperty("submissions")[0];
        check(legacyCode.GetProperty("gradingMode").GetString() == "manual" &&
              await legacyLecturer.GradeCodeByAi(legacyCode.GetProperty("Id").GetInt32(), stub) is ObjectResult { StatusCode: 409 },
              "WEB05 legacy room without snapshot requires manual grading");
        var restoredOld = await restored.HomeSubmissions.SingleAsync(s => s.Id == oldId);
        check(restoredOld.AiRubricSnapshotJson == null && restoredOld.Result == "Pass" &&
              (await restored.ExamRoomSessions.SingleAsync(s => s.Id == oldRoomId)).GradingSnapshotJson == null &&
              await restored.CodeSubmissions.CountAsync() == 2,
            "H01 migration: SQLite v8 backup keeps existing verdicts and leaves historical rubric snapshots unknown");

        // Simulate a process restart after durable acceptance but before the queued id was consumed.
        var retry = new HomeSubmission
        {
            HomeAssignmentId = home.Id, StudentCode = "RESTART", AnswerText = "Restart fixture",
            AiRubricSnapshotJson = pending.Single(s => s.Id == oldId).AiRubricSnapshotJson
        };
        db.Add(retry);
        for (int i = 0; i < 501; i++)
            db.Add(new HomeSubmission { HomeAssignmentId = home.Id, StudentCode = $"BACKLOG{i}",
                AnswerText = "Queue fixture", AiRubricSnapshotJson = retry.AiRubricSnapshotJson });
        var drained = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var requests = new HashSet<string>();
        await db.SaveChangesAsync();
        var requestLastId = await db.HomeSubmissions.MaxAsync(s => s.Id);
        var recovered = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
        var restartedStub = new Module3QuestionStub
        {
            GradeRespond = req =>
            {
                requests.Add(req["submission_ref"]!.ToString());
                if (requests.Count == 502) drained.TrySetResult();
                recovered.TrySetResult(req["rubric"]!["fixture"]!.GetValue<string>());
                return new Module3Result { Ok = true, StatusCode = 200,
                    Body = new JsonObject { ["result"] = "PASS", ["status"] = "final" } };
            }
        };
        await using var provider = new ServiceCollection().AddLogging()
            .AddScoped(_ => new ApplicationDbContext(options))
            .AddSingleton<IModule3Client>(restartedStub).AddScoped<HomeworkAiGrader>().BuildServiceProvider();
        var restartQueue = new HomeworkAiGradingQueue();
        // Stale notifications occupy all slots. No notification survives for the durable backlog.
        check(Enumerable.Range(1, 1000).All(i => restartQueue.Enqueue(-i)) &&
            !restartQueue.Enqueue(retry.Id), "QA04 durable job rejected at saturation");
        using var worker = new HomeworkAiGradingWorker(restartQueue,
            provider.GetRequiredService<IServiceScopeFactory>(), NullLogger<HomeworkAiGradingWorker>.Instance);
        await worker.StartAsync(CancellationToken.None);
        try
        {
            check(await recovered.Task.WaitAsync(TimeSpan.FromSeconds(10)) == "Home-A",
                "WEB07 restart without original notification recovers the pending attempt using A");
            await drained.Task.WaitAsync(TimeSpan.FromSeconds(20));
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            while (restartQueue.IsClaimed(retry.Id) || restartQueue.IsClaimed(requestLastId))
                await Task.Delay(10, timeout.Token);
        }
        finally { await worker.StopAsync(CancellationToken.None); }
        check(requests.Count == 502, "QA04 restart drains more than 500 pending jobs");
        check(restartQueue.Enqueue(retry.Id) && !restartQueue.Enqueue(retry.Id), "QA04 duplicate queue claim rejected");
        using (var fresh = new ApplicationDbContext(options))
        {
            var guard = new HomeworkAiGrader(fresh, restartedStub, NullLogger<HomeworkAiGrader>.Instance);
            check((await guard.GradeAsync(retry.Id, queued: true)).Outcome == HomeworkAiOutcome.NotPending &&
                await fresh.HomeSubmissions.CountAsync(s => s.StudentCode.StartsWith("BACKLOG") && s.Result == "Pending" &&
                    s.GradedBy == null && s.AiSuggestedResult != null && s.AiRubricSnapshotJson == retry.AiRubricSnapshotJson) == 501,
                "QA04 replay preserves frozen rubric and unofficial result");
        }
        // Use an independent manual grade to check the numeric path even when a suggestion exists.
        var manual = new HomeSubmission
        {
            HomeAssignmentId = home.Id, StudentCode = "MANUAL", AiSuggestedResult = "Fail",
            AiRubricSnapshotJson = retry.AiRubricSnapshotJson
        };
        db.ClassEnrollments.Add(new ClassEnrollment { CourseClassId = course.Id, StudentCode = "MANUAL", StudentName = "Test" });
        db.Add(manual);
        await db.SaveChangesAsync();
        Ok(await lecturer.GradeHomeSubmission(manual.Id, new GradeHomeSubmissionDto { CorrectPercent = 85 }));
        var official = Ok(await Student("MANUAL").GetMyHomeAssignments(course.Id))[0].GetProperty("Submissions")[0];
        check(official.GetProperty("RawPercent").GetDouble() == 85 &&
              await db.AdminAudits.AnyAsync(a => a.TargetId == manual.Id && a.Action == "GradeHomework" &&
                  a.BeforeJson.Contains("Fail")), "N01 manual percent replaces the suggestion with audit history");

        var listAfterManual = Ok(await lecturer.GetHomeAssignmentSubmissions(home.Id));
        var officialListRow = listAfterManual.GetProperty("submissions").EnumerateArray()
            .Single(s => s.GetProperty("Id").GetInt32() == manual.Id);
        check(listAfterManual.GetProperty("previousAiSuggestions").GetProperty(manual.Id.ToString()).GetString() == "Fail" &&
            officialListRow.GetProperty("AiSuggestedResult").ValueKind == JsonValueKind.Null &&
            officialListRow.GetProperty("RawPercent").GetDouble() == 85 &&
            !official.TryGetProperty("AiSuggestedResult", out _) && !official.TryGetProperty("previousAiSuggestions", out _),
            "Graphify homework: lecturer sees prior AI verdict separately; student sees only the official grade");
        check(Ok(await lecturer.ListCodeSubmissions(newRoomId)).GetProperty("gradingMode").GetString() == "rubric",
            "Graphify code room: grading mode is present independently of submission rows");
    }

    private static ControllerContext Context(string role, string key, string value) => new()
    {
        HttpContext = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Role, role), new Claim(key, value)], "test"))
        }
    };

    private static JsonElement Ok(IActionResult result) => result is OkObjectResult ok
        ? JsonSerializer.SerializeToElement(ok.Value)
        : throw new InvalidOperationException($"Expected success in rubric snapshot regression: {result}");
}
