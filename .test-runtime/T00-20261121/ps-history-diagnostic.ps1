$items = @(ConvertFrom-Json -InputObject '[{"id":1,"submissions":[{"attemptNumber":2},{"attemptNumber":1}]}]')
$history = @($items | Where-Object { $_.id -eq 1 })[0].submissions
Write-Host "HISTORY_TYPE=$($history.GetType().FullName) COUNT=$($history.Count) WRAPPED=$(@($history).Count) JSON=$(ConvertTo-Json -InputObject $history -Compress -Depth 5)"
