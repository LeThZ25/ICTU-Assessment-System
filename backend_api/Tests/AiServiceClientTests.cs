using System.Net;
using System.Text;
using backend_api.Services;
using Microsoft.Extensions.Configuration;

internal static class AiServiceClientTests
{
    private const string DocumentId = "099142e6-8d40-4f96-8bb2-f0479fb40b98";

    public static async Task RunAsync(Action<bool, string> check)
    {
        var requests = new List<string>();

        var fallbackClient = CreateClient(request =>
        {
            requests.Add(request.RequestUri!.AbsolutePath);
            if (request.RequestUri.AbsolutePath == "/api/evaluations/evaluate")
                check(request.Content!.ReadAsStringAsync().GetAwaiter().GetResult().Contains(DocumentId),
                    "AI: evaluation forwards the configured document ID");
            return request.RequestUri.AbsolutePath == "/api/evaluations/evaluate"
                ? "{\"score\":12,\"feedback\":\"Invalid score\"}"
                : "{\"success\":true,\"score\":8,\"ai_Feedback\":\"Valid fallback\"}";
        });
        var fallbackGrade = await fallbackClient.GradeSubmissionAsync("Question", "Key", "Answer", "AI");
        check(fallbackGrade?.Score == 8 && requests.SequenceEqual([
            "/api/evaluations/evaluate", "/api/ai/grade-submission"]),
            "AI: out-of-range primary score is rejected and valid fallback is used");

        var rejectedClient = CreateClient(request =>
            request.RequestUri!.AbsolutePath == "/api/evaluations/evaluate"
                ? "{\"score\":-1}"
                : "{\"success\":true,\"score\":11}");
        check(await rejectedClient.GradeSubmissionAsync("Question", "Key", "Answer", "AI") is null,
            "AI: out-of-range scores from both engines yield pending manual review");

        foreach (var boundary in new[] { 0, 10 })
        {
            var boundaryClient = CreateClient(_ => $"{{\"score\":{boundary},\"feedback\":\"Valid\"}}");
            var result = await boundaryClient.GradeSubmissionAsync("Question", "Key", "Answer", "AI");
            check(result?.Score == boundary, $"AI: valid score boundary {boundary} is accepted");
        }

        var noDocumentClient = CreateClient(request =>
        {
            check(request.RequestUri!.AbsolutePath == "/api/ai/grade-submission",
                "AI: evaluation without a document skips the document-based primary API");
            return "{\"success\":true,\"source\":\"heuristic\",\"score\":3}";
        }, documentId: null);
        check(await noDocumentClient.GradeSubmissionAsync("Question", "Key", "Answer", "AI") is null,
            "AI: heuristic score is left to manual review");

        var invalidGradeClient = CreateClient(_ => "{\"success\":true}", documentId: null);
        check(await invalidGradeClient.GradeSubmissionAsync("Question", "Key", "Answer", "AI") is null,
            "AI: an omitted score does not become zero");

        var limitedRequests = new List<string>();
        var throttledClient = CreateClient(request =>
        {
            limitedRequests.Add(request.RequestUri!.AbsolutePath);
            return Task.FromResult(request.RequestUri.AbsolutePath == "/api/evaluations/evaluate"
                ? new HttpResponseMessage(HttpStatusCode.TooManyRequests)
                : JsonResponse("{\"success\":true,\"source\":\"local_ai\",\"score\":7.5}"));
        });
        check((await throttledClient.GradeSubmissionAsync("Question", "Key", "Answer", "AI"))?.Score == 7.5 &&
            limitedRequests.SequenceEqual(["/api/evaluations/evaluate", "/api/ai/grade-submission"]),
            "AI: primary HTTP 429 retries via the configured local fallback");

        var bothLimitedClient = CreateClient(_ => Task.FromResult(new HttpResponseMessage(HttpStatusCode.TooManyRequests)));
        check(await bothLimitedClient.GradeSubmissionAsync("Question", "Key", "Answer", "AI") is null,
            "AI: HTTP 429 from both engines leaves grading pending");

        var timedOutClient = CreateClient(request =>
            request.RequestUri!.AbsolutePath == "/api/evaluations/evaluate"
                ? Task.FromException<HttpResponseMessage>(new TaskCanceledException("Simulated primary timeout"))
                : Task.FromResult(JsonResponse("{\"success\":true,\"source\":\"local_ai\",\"score\":9}")));
        check((await timedOutClient.GradeSubmissionAsync("Question", "Key", "Answer", "AI"))?.Score == 9,
            "AI: primary timeout routes to the configured local fallback");

        var bothTimedOutClient = CreateClient(_ =>
            Task.FromException<HttpResponseMessage>(new TaskCanceledException("Simulated timeout")));
        check(await bothTimedOutClient.GradeSubmissionAsync("Question", "Key", "Answer", "AI") is null,
            "AI: timeouts from both engines leave grading pending");

        var partialClient = CreateClient(_ => """
            {"success":true,"questions":[
                {"type":"mcq","question":"Missing answer key","option_a":"One","option_b":"Two","option_c":"Three","option_d":"Four"},
                {"type":"essay","question":"Missing rubric"},
                {"type":"essay","question":"Valid essay","key_points":"Compare alternatives","source":"bank"}
            ]}
            """);
        var generated = await partialClient.GenerateQuestionsAsync("Subject", null, 1, 2, "Medium", "Topic", "CLO2");
        check(generated?.Questions is [{ Type: "essay", Source: "local_template" }],
            "AI: incomplete drafts are dropped and template provenance is retained");
    }

    private static AiServiceClient CreateClient(Func<HttpRequestMessage, string> respond, string? documentId = DocumentId) =>
        CreateClient(request => Task.FromResult(JsonResponse(respond(request))), documentId);

    private static AiServiceClient CreateClient(
        Func<HttpRequestMessage, Task<HttpResponseMessage>> respond, string? documentId = DocumentId)
    {
        var handler = new StubHttpHandler(respond);
        var http = new HttpClient(handler);
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["AiService:PrimaryUrl"] = "http://primary.test",
            ["AiService:PrimaryEvaluationDocumentId"] = documentId,
            ["AiService:LocalFallbackUrl"] = "http://fallback.test"
        }).Build();
        return new AiServiceClient(http, config);
    }

    private static HttpResponseMessage JsonResponse(string content) => new(HttpStatusCode.OK)
    {
        Content = new StringContent(content, Encoding.UTF8, "application/json")
    };

    private sealed class StubHttpHandler(Func<HttpRequestMessage, Task<HttpResponseMessage>> respond) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request, CancellationToken cancellationToken) =>
            respond(request);
    }
}
