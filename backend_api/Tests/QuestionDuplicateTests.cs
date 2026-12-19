using System.Diagnostics;
using backend_api.Services;

static class QuestionDuplicateTests
{
    public static void Run(Action<bool, string> check)
    {
        const string stem = "Giải thích nguyên lý quản lý bộ nhớ động bằng malloc và free trong ngôn ngữ C";
        var index = new QuestionDuplicateIndex([stem]);
        check(index.Contains("  " + stem.ToUpperInvariant() + "  "), "bank duplicate index normalizes case and whitespace");
        check(index.Contains("Trong ngôn ngữ C giải thích nguyên lý quản lý bộ nhớ động bằng malloc và free"),
            "bank duplicate index detects reordered near duplicate stems");
        check(!index.Contains("Phân tích cách tổ chức dữ liệu sinh viên bằng cấu trúc struct"), "bank duplicate index preserves distinct topics");
        var numbers = new QuestionDuplicateIndex(["Tính kết quả vòng lặp của đoạn chương trình khi biến đếm chạy từ 1 đến 10"]);
        check(!numbers.Contains("Tính kết quả vòng lặp của đoạn chương trình khi biến đếm chạy từ 1 đến 20"), "bank near duplicate filter preserves changed numeric conditions");
        var timer = Stopwatch.StartNew();
        var large = new QuestionDuplicateIndex(Enumerable.Range(0, 10000).Select(i => $"Câu hỏi kiểm tra kiến thức mã học phần topic{i} bài tập số {i}"));
        var buildMs = timer.Elapsed.TotalMilliseconds;
        timer.Restart();
        for (var i = 0; i < 100; i++) large.Contains($"Câu hỏi kiểm tra kiến thức mã học phần topic{i} bài tập số {i}");
        var exactMs = timer.Elapsed.TotalMilliseconds;
        timer.Restart();
        for (var i = 0; i < 100; i++) large.Contains($"Câu hỏi kiểm tra kiến thức mã học phần topic{i} bài tập số {i} bổ sung");
        Console.WriteLine($"BENCHMARK: 10000 bank stems indexed in {buildMs:F1} ms; 100 exact lookups in {exactMs:F1} ms; 100 near lookups in {timer.Elapsed.TotalMilliseconds:F1} ms");
        check(large.Count == 10000, "bank index handles 10000 distinct stems without truncation");
    }
}
