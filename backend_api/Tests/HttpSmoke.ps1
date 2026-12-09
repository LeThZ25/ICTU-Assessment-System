# HTTP middleware smoke checks against a disposable, isolated Production instance.
# Run from any working directory: powershell -ExecutionPolicy Bypass -File backend_api/Tests/HttpSmoke.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http

$project = (Resolve-Path (Join-Path $PSScriptRoot '..\backend_api.csproj')).Path
$runtime = Join-Path $PSScriptRoot ('.http-smoke-' + [Guid]::NewGuid().ToString('N'))
$server = $null
$client = $null
$previousEnvironment = $env:ASPNETCORE_ENVIRONMENT
$previousUrls = $env:ASPNETCORE_URLS
$previousLocalAppData = $env:LOCALAPPDATA
$previousSmokeMode = $env:ICTU_HTTP_SMOKE
$previousDbPath = $env:Database__Path
$passCount = 0

function Assert-HttpStatus {
    param(
        [string] $Method,
        [string] $Path,
        [int] $Expected,
        [string] $Json = $null,
        [string] $Origin = $null
    )
    $request = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::new($Method), $Path)
    if (-not [string]::IsNullOrEmpty($Json)) {
        $request.Content = [System.Net.Http.StringContent]::new($Json, [System.Text.Encoding]::UTF8, 'application/json')
    }
    if ($Origin) { $request.Headers.Add('Origin', $Origin) }

    try {
        $response = $client.SendAsync($request).GetAwaiter().GetResult()
        try {
            $actual = [int]$response.StatusCode
            if ($actual -ne $Expected) {
                $body = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
                throw "FAIL: $Method $Path expected $Expected, got $actual. Body: $body"
            }
            if ($Origin -and $response.Headers.Contains('Access-Control-Allow-Origin')) {
                throw "FAIL: CORS allowed untrusted origin on $Path"
            }
            $script:passCount++
            Write-Output "PASS: HTTP $Method $Path returned $Expected"
        }
        finally { $response.Dispose() }
    }
    finally { $request.Dispose() }
}

function Stop-ProductionServer {
    if (!$script:server) { return }
    try {
        if (!$script:server.HasExited) { Stop-Process -Id $script:server.Id -Force -ErrorAction Stop }
        $script:server.WaitForExit(5000) | Out-Null
    }
    finally {
        $script:server.Dispose()
        $script:server = $null
    }
}

function Start-ProductionServer {
    $stdout = Join-Path $runtime 'server.stdout.log'
    $stderr = Join-Path $runtime 'server.stderr.log'
    $script:server = Start-Process -WindowStyle Hidden -FilePath 'dotnet' -ArgumentList "`"$dll`"" -WorkingDirectory $runtime `
        -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru

    $ready = $false
    $lastStatus = 'no response'
    $lastError = ''
    for ($attempt = 0; $attempt -lt 75; $attempt++) {
        if ($server.HasExited) { break }
        try {
            $response = $client.GetAsync('/index.html').GetAwaiter().GetResult()
            try {
                if ([int]$response.StatusCode -eq 200) { $ready = $true; break }
                $lastStatus = [int]$response.StatusCode
            }
            finally { $response.Dispose() }
        }
        catch {
            $lastError = $_.Exception.Message
            if ($lastError -match 'forbidden by its access permissions') { break }
            Start-Sleep -Milliseconds 200
        }
    }
    if (-not $ready) {
        $outLogs = if (Test-Path $stdout) { Get-Content $stdout -Tail 25 | Out-String } else { '' }
        $errLogs = if (Test-Path $stderr) { Get-Content $stderr -Tail 25 | Out-String } else { '' }
        throw "Isolated server did not start. Exited=$($server.HasExited) LastStatus=$lastStatus LastError=$lastError STDOUT=$outLogs STDERR=$errLogs"
    }

}
 
try {
    New-Item -ItemType Directory -Path $runtime -ErrorAction Stop | Out-Null
    & dotnet publish $project -c Release --no-restore --output $runtime -v:q
    if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed with exit code $LASTEXITCODE" }

    # Reserve an ephemeral localhost port while finding it; close before Kestrel binds.
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
    $listener.Start()
    $port = $listener.LocalEndpoint.Port
    $listener.Stop()

    $env:ASPNETCORE_ENVIRONMENT = 'Production'
    $env:ASPNETCORE_URLS = "http://127.0.0.1:$port"
    # Keep test-only cookie encryption keys out of the user's profile.
    $env:LOCALAPPDATA = $runtime
    $env:ICTU_HTTP_SMOKE = '1'
    $dll = Join-Path $runtime 'backend_api.dll'
    $data = Join-Path $runtime 'data'
    New-Item -ItemType Directory -Path $data | Out-Null
    $sourceDb = Join-Path $data 'initial.db'
    $backupDb = Join-Path $data 'backup.db'
    $restoredDb = Join-Path $data 'restored.db'

    $client = [System.Net.Http.HttpClient]::new()
    $client.BaseAddress = [Uri]::new("http://127.0.0.1:$port/")
    $client.Timeout = [TimeSpan]::FromSeconds(3)

    $env:Database__Path = $sourceDb
    Start-ProductionServer
    Assert-HttpStatus 'GET' '/admin.html' 200
    if (!(Test-Path -LiteralPath $sourceDb -PathType Leaf)) { throw 'Production did not create its configured SQLite database.' }
    Write-Output 'PASS: clean Production publish created SQLite at Database__Path'
    & dotnet $dll --db-backup $sourceDb $backupDb
    if ($LASTEXITCODE -ne 0) { throw 'Production SQLite online backup failed.' }
    Stop-ProductionServer

    & dotnet $dll --db-restore $backupDb $restoredDb
    if ($LASTEXITCODE -ne 0) { throw 'Production SQLite restore failed.' }
    $env:Database__Path = $restoredDb
    Start-ProductionServer
    Write-Output 'PASS: Production restart with a restored SQLite snapshot'

    Assert-HttpStatus 'GET' '/index.html' 200
    Assert-HttpStatus 'GET' '/student_web.html' 200
    Assert-HttpStatus 'GET' '/api/Auth/session' 401
    Assert-HttpStatus 'GET' '/api/Lecturer/subjects' 401
    Assert-HttpStatus 'GET' '/api/Student/active-exams' 401
    Assert-HttpStatus 'POST' '/examHub/negotiate?negotiateVersion=1' 401
    Assert-HttpStatus 'POST' '/api/Auth/login' 403 '{"email":"gv@ictu.edu.vn"}'
    Assert-HttpStatus 'GET' '/api/Auth/lecturer-demo-accounts' 404
    Assert-HttpStatus 'POST' '/api/Auth/sso-mock' 404 '{"provider":"Google"}'
    Assert-HttpStatus 'GET' '/api/Auth/sso/google' 503
    Assert-HttpStatus 'GET' '/api/Auth/sso/microsoft' 503
    Assert-HttpStatus 'GET' '/api/Auth/session' 401 $null 'https://untrusted.example'

    Write-Output "HTTP_SMOKE_PASS_COUNT=$passCount"
}
finally {
    if ($client) { $client.Dispose() }
    Stop-ProductionServer
    $env:ASPNETCORE_ENVIRONMENT = $previousEnvironment
    $env:ASPNETCORE_URLS = $previousUrls
    $env:LOCALAPPDATA = $previousLocalAppData
    $env:ICTU_HTTP_SMOKE = $previousSmokeMode
    $env:Database__Path = $previousDbPath
    if (Test-Path -LiteralPath $runtime) {
        $resolvedRuntime = (Resolve-Path -LiteralPath $runtime).Path
        if ((Split-Path -Parent $resolvedRuntime) -ne $PSScriptRoot) {
            throw "Unexpected temporary directory path: $resolvedRuntime"
        }
        for ($retry = 0; $retry -lt 5; $retry++) {
            try { Remove-Item -LiteralPath $resolvedRuntime -Recurse -Force -ErrorAction Stop; break }
            catch { if ($retry -eq 4) { Write-Warning "Temporary test directory remains at $runtime" } else { Start-Sleep -Milliseconds 300 } }
        }
    }
}
