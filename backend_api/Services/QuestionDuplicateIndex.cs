using System.Text;
using System.Text.RegularExpressions;

namespace backend_api.Services;

/// <summary>Request-local index: normalize each bank stem once; compare only stems sharing tokens.</summary>
public sealed class QuestionDuplicateIndex
{
    private readonly HashSet<string> exact = new(StringComparer.Ordinal);
    private readonly List<(string Text, HashSet<string> Tokens, HashSet<string> Numbers)> entries = [];
    private readonly Dictionary<string, List<int>> postings = new(StringComparer.Ordinal);
    private static readonly Regex Words = new(@"[\p{L}\p{N}_#+]+", RegexOptions.Compiled);
    private static string Normalize(string value) => Regex.Replace(value.Normalize(NormalizationForm.FormC).Trim().ToLowerInvariant(), @"\s+", " ");
    private static HashSet<string> Tokens(string value) => Words.Matches(Normalize(value)).Select(m => m.Value).ToHashSet(StringComparer.Ordinal);
    public int Count => entries.Count;

    public QuestionDuplicateIndex(IEnumerable<string> questions)
    {
        foreach (var text in questions) Add(text);
    }

    public bool Contains(string text)
    {
        if (exact.Contains(Normalize(text))) return true;
        var tokens = Tokens(text);
        if (tokens.Count < 4) return false;
        var numbers = tokens.Where(t => t.Any(char.IsDigit)).ToHashSet();
        var overlaps = new Dictionary<int, int>();
        foreach (var word in tokens)
            if (postings.TryGetValue(word, out var ids))
                foreach (var id in ids) overlaps[id] = overlaps.GetValueOrDefault(id) + 1;
        foreach (var (id, intersection) in overlaps)
        {
            var previous = entries[id].Tokens;
            if (!numbers.SetEquals(entries[id].Numbers)) continue;
            // Preserve numbers and technical terms; do not merge questions merely sharing an answer.
            if ((double)intersection / (tokens.Count + previous.Count - intersection) >= 0.85) return true;
        }
        return false;
    }

    public void Add(string text)
    {
        if (string.IsNullOrWhiteSpace(text) || !exact.Add(Normalize(text))) return;
        var tokens = Tokens(text);
        var id = entries.Count;
        entries.Add((text, tokens, tokens.Where(t => t.Any(char.IsDigit)).ToHashSet()));
        foreach (var word in tokens)
        {
            if (!postings.TryGetValue(word, out var ids)) postings[word] = ids = [];
            ids.Add(id);
        }
    }

    public IReadOnlyList<string> Hints(string focus, int limit = 6)
    {
        var words = Tokens(focus);
        return entries.Select((entry, id) => (entry.Text, Score: entry.Tokens.Count(words.Contains), Id: id))
            .OrderByDescending(e => e.Score).ThenBy(e => e.Id).Take(limit).Select(e => e.Text).ToList();
    }
}
