function Parse-JsonResponse([string]$text) {
    $parsed = ConvertFrom-Json -InputObject $text
    if ($text.TrimStart().StartsWith('[')) {
        foreach ($entry in $parsed) { Write-Output $entry }
        return
    }
    return $parsed
}
foreach ($json in @('[]','[{"id":1}]','[{"id":2},{"id":1}]')) {
    $parsed = @(Parse-JsonResponse $json)
    $matches = @($parsed | Where-Object { $_.id -eq 1 })
    Write-Host "JSON=$json COUNT=$($parsed.Count) MATCH_COUNT=$($matches.Count) MATCH_IDS=$($matches.id -join ',')"
}
