using System.Globalization;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using Microsoft.VisualBasic.FileIO;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using backend_api.Controllers;
using backend_api.Data;
using backend_api.Models;

internal static class ReportRegressionTests
{
    private static List<string[]> Rows(IActionResult action)
    {
        using var csv = new TextFieldParser(new MemoryStream(((FileContentResult)action).FileContents), Encoding.UTF8);
        csv.SetDelimiters(",");
        csv.TrimWhiteSpace = false;
        var rows = new List<string[]>();
        while (!csv.EndOfData) rows.Add(csv.ReadFields()!);
        return rows;
    }

    public static async Task RunAsync(Action<bool, string> check)
    {
        await using var sql = new SqliteConnection("Data Source=:memory:");
        await sql.OpenAsync();
        SqliteSchemaVersioning.EnsureCurrent(sql);
        await using var db = new ApplicationDbContext(new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(sql).Options);
        const string teacher = "test@example.invalid";
        const string note = "Nhận xét, \"tốt\"\r\nĐủ ý";
        var controller = new LecturerController(db, null!, null!)
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Email, teacher),
                    new Claim(ClaimTypes.Role, "Lecturer")], "fixture"))
            }}
        };
        db.Add(new Subject { Id = 1, Code = "QA", Name = "Môn thử" });
        db.Add(new CourseClass { Id = 1, SubjectId = 1, ClassCode = "QA", LecturerEmail = teacher });
        db.Add(new Exam { Id = 1, SubjectId = 1, CourseClassId = 1, Title = "Bài kiểm tra" });
        for (var i = 1; i <= 4; i++)
        {
            db.Add(new Question { Id = i, SubjectId = 1, CloCode = i == 4 ? "CLO5" : i == 3 ? "CLO2" : "CLO1", QuestionText = $"Q{i}" });
            db.Add(new ExamQuestion { ExamId = 1, QuestionId = i });
        }
        ExamSession Attempt(string code, string status, params double[] scores) => new()
        {
            ExamId = 1, StudentCode = code, StudentName = "Tên, \"thử\"", Status = "Submitted",
            GradingStatus = status, Score = 8.5, LecturerFeedback = note,
            Answers = scores.Select((v, i) => new ExamAnswer { QuestionId = i + 1, Score = 0, LecturerScore = v }).ToList()
        };
        db.AddRange(Attempt("A", "Final", 10, 0), Attempt("Z", "PendingReview", 0, 0, 10));
        await db.SaveChangesAsync();
        async Task<JsonElement> Report() => JsonSerializer.SerializeToElement(
            ((OkObjectResult)await controller.GetExamReport(1)).Value).GetProperty("CloAchievement");
        var first = (await Report()).GetProperty("CLO1").GetProperty("PassRate").GetDouble();
        var firstCsv = Rows(await controller.ExportCloReport(1)).Single(r => r[0] == "CLO1")[4];
        var failures = new List<string>();
        if (!Rows(await controller.ExportCloReport(1)).Any(r => r[0] == "CLO5" && r[2] == "1" && r[4] == ""))
            failures.Add("N02 custom CLO missing from CSV");
        void Expect(bool pass, string name)
        {
            if (!pass) failures.Add(name);
            else check(true, name);
        }
        Expect(first == 100 && firstCsv == "100%", $"N02 single student web={first} CSV={firstCsv}");
        (await db.Subjects.SingleAsync()).Name = "Môn, \"thử\"";
        db.AddRange(Attempt("B", "Final", 1), Attempt("C", "AutoGraded", 9));
        await db.SaveChangesAsync();
        var stats = await Report();
        Expect(stats.GetProperty("CLO1").GetProperty("PassRate").GetDouble() == 66.7 &&
            stats.GetProperty("CLO2").GetProperty("PassRate").ValueKind == JsonValueKind.Null,
            "N02 unequal answer counts, pending excluded, no data is null");
        var original = CultureInfo.CurrentCulture;
        try
        {
            foreach (var locale in new[] { "vi-VN", "en-US" })
            {
                CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo(locale);
                try
                {
                    var scores = Rows(await controller.ExportScores(1));
                    var row = scores.Single(r => r.Length > 1 && r[1] == "A");
                    Expect(scores.Take(4).All(r => r.Length == 1) && scores.Skip(4).All(r => r.Length == 12) &&
                        row[2] == "Tên, \"thử\"" && row[3] == "" && row[7] == "8.5" && row[11] == note,
                        $"N03 {locale} grade round trip");
                }
                catch (MalformedLineException) { failures.Add($"N03 {locale} malformed grade CSV"); }
                List<string[]> clo;
                try { clo = Rows(await controller.ExportCloReport(1)); }
                catch (MalformedLineException) { failures.Add($"N03 {locale} malformed CLO CSV"); continue; }
                Expect(clo.Take(4).All(r => r.Length == 1) && clo.Skip(4).All(r => r.Length == 6) &&
                    clo.Single(r => r[0] == "CLO1")[4] == "66.7%" && clo.Single(r => r[0] == "CLO2")[4] == "" &&
                    clo.Single(r => r[0] == "CLO4")[4] == "", $"N03 {locale} CLO round trip");
            }
        }
        finally { CultureInfo.CurrentCulture = original; }
        var textFields = Attempt("SAFE-TEXT", "Final", 7);
        textFields.StudentName = "+ ghi chu";
        textFields.LecturerFeedback = "  - y kien, \"A\"\r\nDong 2";
        db.Add(textFields);
        await db.SaveChangesAsync();
        var textRow = Rows(await controller.ExportScores(1)).Single(r => r.Length == 12 && r[1] == "SAFE-TEXT");
        Expect(textRow[2] == "'" + textFields.StudentName && textRow[11] == "'" + textFields.LecturerFeedback &&
            textRow[7] == "8.5", "Graphify export: text is neutralized without changing numeric cells or CSV quoting");
        var below = (await Report()).GetProperty("CLO1");
        Expect(below.GetProperty("PassRate").GetDouble() == 75 && !below.GetProperty("MeetsStandard").GetBoolean()
            && Rows(await controller.ExportCloReport(1)).Single(r => r[0] == "CLO1")[5] == "CẦN CỦNG CỐ",
            "V56 CLO 3/4 below standard, pending excluded");
        // The older attempt would pull the canonical 6 below the CLO threshold if averaged in.
        var replacement = Attempt(" b ", "Final", 6);
        replacement.EndTime = DateTime.UtcNow.AddDays(-1);
        db.Add(replacement);
        await db.SaveChangesAsync();
        var replaced = (await Report()).GetProperty("CLO1");
        var replacedCsv = Rows(await controller.ExportCloReport(1)).Single(r => r[0] == "CLO1");
        Expect(replaced.GetProperty("PassRate").GetDouble() == 100 && replaced.GetProperty("PassCount").GetInt32() == 4 &&
            replaced.GetProperty("AverageScore").GetDouble() == 6.75 && replacedCsv[3] == "4" && replacedCsv[4] == "100%",
            "Graphify CLO: only the highest session ID counts, even with whitespace/case differences and an older timestamp");

        var reopened = Attempt(" safe-text ", "Final", 9);
        reopened.Status = "Reopened";
        db.AddRange(Attempt("c", "PendingReview", 10), reopened);
        await db.SaveChangesAsync();
        var pending = (await Report()).GetProperty("CLO1");
        var pendingCsv = Rows(await controller.ExportCloReport(1)).Single(r => r[0] == "CLO1");
        Expect(pending.GetProperty("PassCount").GetInt32() == 2 && pending.GetProperty("PassRate").GetDouble() == 100 &&
            pending.GetProperty("AverageScore").GetDouble() == 5.5 && pendingCsv[3] == "2" && pendingCsv[4] == "100%",
            "Graphify CLO: pending or reopened latest session does not resurrect a superseded official score");
        db.AddRange(Attempt("D", "Final", 5, 5, 0), Attempt("E", "Final", 8), Attempt("F", "Final", 4));
        await db.SaveChangesAsync();
        var boundary = await Report();
        var csvBoundary = Rows(await controller.ExportCloReport(1));
        Expect(boundary.GetProperty("CLO1").GetProperty("PassRate").GetDouble() == 80 &&
            boundary.GetProperty("CLO1").GetProperty("MeetsStandard").GetBoolean() &&
            csvBoundary.Single(r => r[0] == "CLO1")[5] == "ĐẠT CHUẨN", "V56 CLO 4/5 meets standard at 80 and score 5 passes");
        Expect(boundary.GetProperty("CLO2").GetProperty("PassCount").GetInt32() == 0 &&
            csvBoundary.Single(r => r[0] == "CLO2")[5] == "CHƯA CÓ BÀI ĐẠT" &&
            csvBoundary.Single(r => r[0] == "CLO5")[5] == "CHỜ CHẤM", "V56 zero passes distinct from pending");
        if (failures.Count > 0) throw new InvalidOperationException(string.Join(", ", failures));
    }
}
