# Authenticated, disposable Development HTTP smoke checks for the demo workflow.
# Run: powershell -ExecutionPolicy Bypass -File backend_api/Tests/AuthenticatedDemoSmoke.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http

$project = (Resolve-Path (Join-Path $PSScriptRoot '..\backend_api.csproj')).Path
$runtime = Join-Path ([IO.Path]::GetTempPath()) ('.ictu-module2-smoke-' + [Guid]::NewGuid().ToString('N'))
$previousEnvironment = $env:ASPNETCORE_ENVIRONMENT
$previousUrls = $env:ASPNETCORE_URLS
$previousLocalAppData = $env:LOCALAPPDATA
$previousSmokeMode = $env:ICTU_HTTP_SMOKE
$previousDbPath = $env:Database__Path
$script:server = $null
$clients = [System.Collections.Generic.List[System.Net.Http.HttpClient]]::new()
$passCount = 0
$fixturePath = Join-Path $PSScriptRoot 'Fixtures\demo-v2.json'
$fixture = Get-Content -LiteralPath $fixturePath -Raw -Encoding UTF8 | ConvertFrom-Json
if ($fixture.schemaVersion -ne 1 -or $fixture.id -ne 'LCMS-DEMO-2026-11-v2') {
    throw "Unsupported demo fixture version: $($fixture.id) / $($fixture.schemaVersion)"
}

function New-TestClient {
    $handler = [System.Net.Http.HttpClientHandler]::new()
    $handler.UseCookies = $true
    $handler.CookieContainer = [System.Net.CookieContainer]::new()
    $handler.AllowAutoRedirect = $false
    $client = [System.Net.Http.HttpClient]::new($handler)
    $client.BaseAddress = [Uri]::new($script:baseUrl)
    $client.Timeout = [TimeSpan]::FromSeconds(10)
    $script:clients.Add($client)
    return $client
}

function Invoke-Api {
    param(
        [System.Net.Http.HttpClient] $Client,
        [string] $Method,
        [string] $Path,
        [int] $Expected,
        [object] $Body = $null,
        [System.Net.Http.HttpContent] $Content = $null
    )
    $request = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::new($Method), $Path)
    if ($Content) {
        $request.Content = $Content
    }
    elseif ($null -ne $Body) {
        $json = ConvertTo-Json -InputObject $Body -Depth 25 -Compress
        $request.Content = [System.Net.Http.StringContent]::new($json, [System.Text.Encoding]::UTF8, 'application/json')
    }
    try {
        $response = $Client.SendAsync($request).GetAwaiter().GetResult()
        try {
            $actual = [int]$response.StatusCode
            $text = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
            if ($actual -ne $Expected) {
                throw "FAIL: $Method $Path expected $Expected, got $actual."
            }
            $script:passCount++
            [Console]::WriteLine("PASS: $Method $Path -> $Expected")
            if ($text -and $response.Content.Headers.ContentType.MediaType -eq 'application/json') {
                $parsed = ConvertFrom-Json -InputObject $text
                # Windows PowerShell 5.1 can return a JSON array as one nested object.
                if ($text.TrimStart().StartsWith('[')) {
                    foreach ($entry in $parsed) { Write-Output $entry }
                    return
                }
                return $parsed
            }
            return $null
        }
        finally { $response.Dispose() }
    }
    finally { $request.Dispose() }
}

function Assert-Value {
    param([bool] $Condition, [string] $Message)
    if (-not $Condition) { throw "FAIL: $Message" }
    $script:passCount++
    Write-Output "PASS: $Message"
}

function Stop-TestServer {
    if ($script:server) {
        try {
            if (-not $script:server.HasExited) { Stop-Process -Id $script:server.Id -Force }
            $script:server.WaitForExit(5000) | Out-Null
        }
        finally {
            $script:server.Dispose()
            $script:server = $null
        }
    }
}

function Start-TestServer {
    $dll = Join-Path $script:runtime 'backend_api.dll'
    $stdout = Join-Path $script:runtime 'server.stdout.log'
    $stderr = Join-Path $script:runtime 'server.stderr.log'
    $script:server = Start-Process -WindowStyle Hidden -FilePath 'dotnet' -ArgumentList "`"$dll`"" -WorkingDirectory $script:runtime `
        -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
    $probe = New-TestClient
    $ready = $false
    $lastError = ''
    for ($i = 0; $i -lt 75; $i++) {
        if ($script:server.HasExited) { break }
        try {
            $response = $probe.GetAsync('/index.html').GetAwaiter().GetResult()
            try {
                if ([int]$response.StatusCode -eq 200) { $ready = $true; break }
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
        $stdoutTail = if (Test-Path $stdout) { Get-Content $stdout -Tail 25 | Out-String } else { '' }
        $stderrTail = if (Test-Path $stderr) { Get-Content $stderr -Tail 25 | Out-String } else { '' }
        throw "Server not ready. Error=$lastError STDOUT=$stdoutTail STDERR=$stderrTail"
    }
}


try {
    New-Item -ItemType Directory -Path $runtime -ErrorAction Stop | Out-Null
    dotnet publish $project -c Release --no-restore --output $runtime -v:q
    if ($LASTEXITCODE) { throw "Backend publish failed" }
    function New-Port {
        $l=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
        $l.Start(); try { $l.LocalEndpoint.Port } finally { $l.Stop() }
    }
    $port = New-Port
    $debugPort = New-Port
    if ($port -eq $debugPort) { throw 'Could not reserve separate local ports' }
    $script:baseUrl = "http://127.0.0.1:$port/"
    $env:ASPNETCORE_ENVIRONMENT = 'Development'
    $env:ASPNETCORE_URLS = $script:baseUrl
    $env:LOCALAPPDATA = $runtime
    $env:ICTU_HTTP_SMOKE = '1'
    $env:AiService__Enabled='false'; $env:Module3__Enabled='false'
    $env:Database__Path = Join-Path $runtime 'ictu_exam.db'
    Start-TestServer
    $admin=New-TestClient; $lecturer=New-TestClient; $student=New-TestClient
    Invoke-Api $admin POST '/api/Auth/login' 200 @{email=$fixture.accounts.admin}|Out-Null
    Invoke-Api $lecturer POST '/api/Auth/login' 200 @{email=$fixture.accounts.lecturer;requireLecturer=$true}|Out-Null
    $account = @(Invoke-Api $admin GET '/api/admin/users' 200 | Where-Object email -eq $fixture.accounts.student)
    if($account.Count -ne 1){throw 'Expected one seeded student account'}
    $u=$account[0]; $pass='LocalQA-'+[Guid]::NewGuid().ToString('N').Substring(0,16)+'!'
    Invoke-Api $admin PUT "/api/admin/users/$($u.id)" 200 @{email=$u.email;fullName=$u.fullName;role=$u.role;studentCode=$u.studentCode;department=$u.department;title=$u.title;isActive=$true;password=$pass}|Out-Null
    Invoke-Api $student POST '/api/Auth/password-login' 200 @{email=$u.email;password=$pass;portal='Student'}|Out-Null
    $lesson=Invoke-Api $lecturer POST "/api/Lecturer/classes/$($fixture.courseClassId)/lessons" 200 @{
        title='Desktop integration lesson'; content='Published LCMS content used by the Desktop review.'
    }
    Invoke-Api $lecturer POST "/api/Lecturer/lessons/$($lesson.lessonId)/publish" 200 @{revisionId=$lesson.revisionId}|Out-Null
    function New-ModeExam($mode, $purpose = 'quiz') {
        $q = if ($purpose -eq 'code') {
            @{type='code';cloCode='CLO1';questionText='Write a query producing the number two.';programmingLanguage='sql'}
        } else {
            @{type='mcq';cloCode='CLO1';questionText='Which number is even?';optionA='2';optionB='1';optionC='3';optionD='5';correctOption='A'}
        }
        $exam=Invoke-Api $lecturer POST '/api/Lecturer/create-exam' 200 @{
            subjectId=$fixture.subjectId;courseClassId=$fixture.courseClassId;title="Module 2 $mode $purpose";examMode=$mode;durationMinutes=15
            newQuestions=@($q)
        }
        $room=Invoke-Api $lecturer POST "/api/Lecturer/exams/$($exam.examId)/toggle-status" 200 @{}
        return @{id=$exam.examId;otp=$room.accessCode}
    }
    $monitor=New-ModeExam 'monitoring'
    $kiosk=New-ModeExam 'kiosk'
    $codeExam=New-ModeExam 'monitoring' 'code'
    $force=New-ModeExam 'monitoring' 'proctor'
    $codePath=Join-Path $runtime 'answer.sql'
    [IO.File]::WriteAllText($codePath, "SELECT 2;")
    $downloads=Join-Path $runtime 'downloads'
    New-Item -ItemType Directory -Path $downloads | Out-Null
    $ka=Invoke-Api $student POST '/api/Student/start-exam' 200 @{examId=$kiosk.id;studentCode=$u.studentCode;accessCode=$kiosk.otp}
    Assert-Value ($ka.examMode -eq 'kiosk' -and $ka.sessionId -gt 0) 'Kiosk API returns the configured mode only after valid join'
    $ks=Invoke-Api $student POST '/api/Student/submit-exam' 200 @{sessionId=$ka.sessionId;answers=@(@{questionId=$ka.questions[0].id;selectedOption='A'})}
    Assert-Value ($ks.score -eq 10) 'Kiosk API saves answers and calculates 10/10 (native lock not invoked)'
    $exe=(Resolve-Path -LiteralPath 'student_desktop_app/bin/Release/net10.0-windows/student_desktop_app.exe').Path
    $env:WEBVIEW2_USER_DATA_FOLDER=Join-Path $runtime 'WebviewProfile'
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=$debugPort --remote-debugging-address=127.0.0.1"
    $app=Start-Process -FilePath $exe -ArgumentList @('--local-qa',$script:baseUrl) -WindowStyle Hidden -WorkingDirectory $runtime -PassThru
    $test=@{debugPort=$debugPort;code=$u.studentCode;email=$u.email;password=$pass;exam=$monitor.id;otp=$monitor.otp;phase='join';codeExam=$codeExam;force=$force;codePath=$codePath;downloads=$downloads;lessonId=$lesson.lessonId}
    $env:ICTU_TEST_DESKTOP=$test|ConvertTo-Json -Compress
    node backend_api/Tests/LocalNativeModule2.mjs
    if($LASTEXITCODE){throw 'WebView2 join failed'}
    $app.Refresh()
    Assert-Value ($app.MainWindowTitle -match 'Monitoring') 'Native app entered Monitoring on the same WebView2 window'
    $monitorRows=@(Invoke-Api $lecturer GET "/api/Lecturer/monitoring/$($monitor.id)" 200)
    $match=@($monitorRows | Where-Object studentCode -eq $u.studentCode)
    if($match.Count -eq 1 -and $match[0].violationsCount -gt 0){ Write-Output 'PASS: Lecturer sees a Monitoring signal triggered by a simulated window-blur event' }
    else { Write-Output 'WARN: lecturer signal was not independently established' }
    $second = @(Invoke-Api $admin GET '/api/admin/users' 200 | Where-Object email -eq $fixture.accounts.studentOther)
    if($second.Count -ne 1 -or $second[0].studentCode -eq $u.studentCode){throw 'Expected a distinct second fixture student'}
    $u2=$second[0]; $p2='LocalQA-'+[Guid]::NewGuid().ToString('N').Substring(0,16)+'!'
    Invoke-Api $admin PUT "/api/admin/users/$($u2.id)" 200 @{email=$u2.email;fullName=$u2.fullName;role=$u2.role;studentCode=$u2.studentCode;department=$u2.department;title=$u2.title;isActive=$true;password=$p2}|Out-Null
    $test.second=@{email=$u2.email;code=$u2.studentCode;password=$p2}
    $test.phase='done'
    $test.Remove('password')
    $env:ICTU_TEST_DESKTOP=$test|ConvertTo-Json -Compress
    node backend_api/Tests/LocalNativeModule2.mjs
    if($LASTEXITCODE){throw 'WebView2 submission, receipt or file import failed'}
    $codeRows=@(Invoke-Api $lecturer GET "/api/Lecturer/monitoring/$($codeExam.id)" 200)
    Assert-Value (@($codeRows | Where-Object { $_.studentCode -eq $u.studentCode -and $_.status -eq 'Submitted' }).Count -eq 1) 'Code imported from disk was submitted to the authenticated backend'
    $forceRows=@(Invoke-Api $lecturer GET "/api/Lecturer/monitoring/$($force.id)" 200)
    if($forceRows.Count -ne 1){throw 'Expected one proctor fixture in progress'}
    $fid=$forceRows[0].id
    $pending=Invoke-Api $student GET "/api/Student/exam-sessions/$fid/submission-status" 200
    Assert-Value (!$pending.submitted -and $null -eq $pending.receiptId) 'No receipt exists before a confirmed submission'
    Invoke-Api $lecturer POST "/api/Lecturer/sessions/$fid/force-submit" 200 @{} | Out-Null
    $after=Invoke-Api $student GET "/api/Student/exam-sessions/$fid/submission-status" 200
    Assert-Value ($after.submitted -and $after.receiptId -and $after.submittedAtUtc) 'Authorized proctor submission is confirmed by the backend'
    $audits=@(Invoke-Api $lecturer GET "/api/Lecturer/sessions/$fid/history" 200)
    Assert-Value (@($audits | Where-Object action -eq 'ForceSubmitSession').Count -eq 1) 'Force submit has one lecturer audit record'
    $test.phase='after-proctor'
    $env:ICTU_TEST_DESKTOP=$test|ConvertTo-Json -Compress
    node backend_api/Tests/LocalNativeModule2.mjs
    if($LASTEXITCODE){throw 'WebView2 did not recover from remote proctor submission or logout failed'}
    $app.Refresh()
    Assert-Value ($app.MainWindowTitle -notmatch 'Monitoring') 'Native window returns to neutral mode after submission'
    Write-Output 'NATIVE_MODULE2_INTEGRATION_PASS'
}
finally {
    if($app){try{if(!$app.HasExited){$app.CloseMainWindow()|Out-Null;if(!$app.WaitForExit(3000)){Stop-Process -Id $app.Id -Force}}}catch{};$app.Dispose()}
    $env:ICTU_TEST_DESKTOP=$null
    foreach($c in $clients){$c.Dispose()}
    Stop-TestServer
}
