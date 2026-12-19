$items = @(ConvertFrom-Json -InputObject '[{"id":2,"submissions":[{"id":3}]},{"id":1,"submissions":[{"id":2},{"id":1}]}]')
$targetId = 1
$matches = @($items | Where-Object { $_.id -eq $targetId })
$history = @($items | Where-Object { $_.id -eq $targetId })[0].submissions
Write-Host "IDS=$($items.id -join ',') MATCHES=$($matches.Count) FIRSTMATCH=$($matches[0].id) HISTORYCOUNT=$(@($history).Count) HISTORY_IDS=$($history.id -join ',')"
$h2=$matches[0].submissions
Write-Host "H2_COUNT=$(@($h2).Count) H2_IDS=$($h2.id -join ',')"
