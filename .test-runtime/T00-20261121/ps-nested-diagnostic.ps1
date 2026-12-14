$parsed = ConvertFrom-Json -InputObject '{"id":2,"submissions":[]}'
$submissions = $parsed.submissions
Write-Host "PROPERTY_TYPE=$($parsed.submissions.GetType().FullName) COUNT=$($parsed.submissions.Count) WRAPPED=$(@($parsed.submissions).Count) DIRECT=$(@($submissions).Count)"
$items = @(ConvertFrom-Json -InputObject '[{"id":2,"submissions":[]}]')
Write-Host "ITEM_TYPE=$($items[0].GetType().FullName) NESTED_COUNT=$($items[0].submissions.Count) NESTED_WRAPPED=$(@($items[0].submissions).Count)"
