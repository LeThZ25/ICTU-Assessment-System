using System.Text.Json.Nodes;
using Microsoft.Extensions.Configuration;
using backend_api.Services;

sealed class Module3QuestionStub : IModule3Client
{
    public List<JsonObject> Requests { get; } = [];
    public Func<JsonObject, Module3Result> Respond { get; set; } = _ => Module3Result.Fail(429, "RATE_LIMIT", "Provider quota exceeded");
    public Func<JsonObject, Module3Result>? RubricRespond { get; set; }
    public Func<JsonNode, Module3Result>? ValidationRespond { get; set; }
    public Func<JsonObject, Module3Result>? GradeRespond { get; set; }
    public Task<Module3Result> GenerateQuestionMatrixAsync(JsonObject request, CancellationToken ct = default)
    {
        Requests.Add((JsonObject)request.DeepClone());
        return Task.FromResult(Respond(request));
    }
    private static Task<Module3Result> Unavailable() => Task.FromResult(Module3Result.Fail(503, "UNAVAILABLE", "Test upload unavailable"));
    public Task<Module3Result> UploadDocumentAsync(string filename, byte[] content, CancellationToken ct = default) => Unavailable();
    public List<JsonObject> RubricRequests { get; } = [];
    public Task<Module3Result> GenerateRubricAsync(JsonObject request, CancellationToken ct = default)
    {
        RubricRequests.Add((JsonObject)request.DeepClone());
        if (RubricRespond != null) return Task.FromResult(RubricRespond(request));
        var points = request["max_score"]!.GetValue<double>();
        return Task.FromResult(new Module3Result { Ok = true, StatusCode = 200, Body = new JsonObject {
            ["rubric"] = new JsonObject { ["max_score"] = points, ["criteria"] = new JsonArray(new JsonObject {
                ["name"] = "Nội dung chuyên môn", ["max_points"] = points,
                ["key_points"] = new JsonArray(request["expected_answer"]!.GetValue<string>()),
                ["levels"] = new JsonArray(
                    new JsonObject { ["label"] = "Đạt", ["points"] = points, ["descriptor"] = "Nêu đủ ý chính và ví dụ đúng." },
                    new JsonObject { ["label"] = "Một phần", ["points"] = points / 2, ["descriptor"] = "Nêu đúng nguyên lý nhưng thiếu ví dụ." },
                    new JsonObject { ["label"] = "Chưa đạt", ["points"] = 0, ["descriptor"] = "Không nêu được ý chính." }) }) } } });
    }
    public Task<Module3Result> ValidateRubricAsync(JsonNode rubric, string assessmentContext, CancellationToken ct = default) =>
        Task.FromResult(ValidationRespond?.Invoke(rubric) ?? new Module3Result { Ok = true, StatusCode = 200, Body = new JsonObject { ["valid"] = true } });
    public TimeSpan GradeDelay { get; set; }
    public async Task<Module3Result> GradeAsync(JsonObject request, CancellationToken ct = default)
    {
        if (GradeDelay > TimeSpan.Zero) await Task.Delay(GradeDelay, ct);
        return GradeRespond != null ? GradeRespond(request) : await Unavailable();
    }
    public Task<Module3Result> RagRetrieveAsync(string documentId, string question, int topK = 5, CancellationToken ct = default) => Unavailable();
    public Task<Module3Result> RagAnswerAsync(string documentId, string question, int topK = 5, CancellationToken ct = default) => Unavailable();
}

internal sealed class GradingFaultHandler(int fault) : HttpMessageHandler
{
    public Module3Client CreateClient(HttpClient http)
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["AiService:PrimaryUrl"] = "http://127.0.0.1",
            ["AiService:GradeTimeoutSeconds"] = "1"
        }).Build();
        return new Module3Client(http, config, Microsoft.Extensions.Logging.Abstractions.NullLogger<Module3Client>.Instance);
    }

    public List<string> Kinds { get; } = [];
    public int Cancelled { get; private set; }

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        var body = JsonNode.Parse(await request.Content!.ReadAsStringAsync(ct))!;
        Kinds.Add(body["submission_kind"]!.GetValue<string>());
        if (fault == 504)
        {
            try { await Task.Delay(TimeSpan.FromSeconds(5), ct); }
            catch (OperationCanceledException) { Cancelled++; throw; }
        }
        return new HttpResponseMessage((System.Net.HttpStatusCode)fault) { Content = new StringContent("{}") };
    }
}
