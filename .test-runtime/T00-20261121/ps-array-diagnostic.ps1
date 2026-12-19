function ToOutput { return ConvertFrom-Json -InputObject '[]' }
function ToOutput1 { return ConvertFrom-Json -InputObject '[{"id":1}]' }
$empty = @(ToOutput)
$one = @(ToOutput1)
Write-Host "PS=$($PSVersionTable.PSVersion) EMPTY=$($empty.Count) JSON=$(ConvertTo-Json -InputObject $empty -Compress) EMPTY_TYPE=$($empty.GetType().FullName) ONE=$($one.Count)"
Write-Host "EMPTY_DIRECT_TYPE=$((ConvertFrom-Json -InputObject '[]').GetType().FullName)"
