# Authenticated, disposable Development HTTP smoke checks for the demo workflow.
# Run: powershell -ExecutionPolicy Bypass -File backend_api/Tests/AuthenticatedDemoSmoke.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http

$project = (Resolve-Path (Join-Path $PSScriptRoot '..\backend_api.csproj')).Path
$runtime = Join-Path $PSScriptRoot ('.authenticated-smoke-' + [Guid]::NewGuid().ToString('N'))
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
    & dotnet publish $project -c Release --no-restore --output $runtime -v:q
    if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed with exit code $LASTEXITCODE" }

    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
    $listener.Start()
    $port = $listener.LocalEndpoint.Port
    $listener.Stop()
    $script:baseUrl = "http://127.0.0.1:$port/"

    $env:ASPNETCORE_ENVIRONMENT = 'Development'
    $env:ASPNETCORE_URLS = $script:baseUrl
    $env:LOCALAPPDATA = $runtime
    $env:ICTU_HTTP_SMOKE = '1'
    $env:Database__Path = Join-Path $runtime 'ictu_exam.db'
    Start-TestServer

    $anonymous = New-TestClient
    $lecturer = New-TestClient
    $student = New-TestClient
    $admin = New-TestClient

    Invoke-Api $anonymous 'GET' '/api/Auth/session' 401 | Out-Null
    $demoLecturers = Invoke-Api $anonymous 'GET' '/api/Auth/lecturer-demo-accounts' 200
    $actualDemoEmails = @($demoLecturers.accounts.email | Sort-Object) -join ','
    $expectedDemoEmails = @(@($fixture.accounts.lecturer, $fixture.accounts.lecturerOtherOwner, $fixture.accounts.lecturerUnassigned) | Sort-Object) -join ','
    Assert-Value ($actualDemoEmails -eq $expectedDemoEmails) 'Development lists the three active lecturer demo accounts'
    Invoke-Api $anonymous 'GET' '/api/Lecturer/subjects' 401 | Out-Null
    Invoke-Api $anonymous 'POST' '/api/Auth/login' 403 @{ email = $fixture.accounts.unknown } | Out-Null

    $lecturerLogin = Invoke-Api $lecturer 'POST' '/api/Auth/login' 200 @{ email = $fixture.accounts.lecturer; requireLecturer = $true }
    Assert-Value ($lecturerLogin.user.role -eq 'Lecturer') 'Lecturer role verified'
    $studentLogin = Invoke-Api $student 'POST' '/api/Auth/login' 200 @{ email = $fixture.accounts.student }
    Assert-Value ($studentLogin.user.role -eq 'Student') 'Student role verified'
    $lecturerSession = Invoke-Api $lecturer 'GET' '/api/Auth/session' 200
    Assert-Value ($lecturerSession.user.role -eq 'Lecturer' -and $lecturerSession.user.signInMethod -eq 'demo') 'Lecturer cookie persists with the demo sign-in method'
    $studentSession = Invoke-Api $student 'GET' '/api/Auth/session' 200
    Assert-Value ($studentSession.user.studentCode -eq $fixture.accounts.studentCode) 'Student cookie binds student identity'

    # The retained C# signatures must not add or shadow MVC actions.
    $missingRubric = Invoke-Api $lecturer 'POST' '/api/Lecturer/ai-rubrics/2147483647/approve' 404 @{}
    $missingAttempt = Invoke-Api $lecturer 'POST' '/api/Lecturer/home-submissions/2147483647/confirm-ai' 404 @{ result = 'Pass' }
    Assert-Value ($missingRubric.code -eq 'NOT_FOUND' -and $missingAttempt.code -eq 'NOT_FOUND') 'Rubric and confirmation routes reach the original authorized actions'

    # T03: exercise all three roles, wrong-role login, revocation and session renewal.
    Invoke-Api $anonymous 'GET' '/api/admin/users' 401 | Out-Null
    Invoke-Api $lecturer 'GET' '/api/admin/users' 403 | Out-Null
    Invoke-Api $student 'GET' '/api/admin/users' 403 | Out-Null
    Invoke-Api $anonymous 'POST' '/api/Auth/login' 400 @{
        email = $fixture.accounts.student; requireLecturer = $true
    } | Out-Null
    $adminLogin = Invoke-Api $admin 'POST' '/api/Auth/login' 200 @{ email = $fixture.accounts.admin }
    Assert-Value ($adminLogin.user.role -eq 'Admin') 'Provisioned Admin login has Admin role'
    $adminSession = Invoke-Api $admin 'GET' '/api/Auth/session' 200
    Assert-Value ($adminSession.user.role -eq 'Admin') 'Admin session cookie persists'
    $adminUsers = @(Invoke-Api $admin 'GET' '/api/admin/users' 200)
    Assert-Value (@($adminUsers | Where-Object { $_.email -eq $fixture.accounts.admin }).Count -eq 1) 'Admin can list provisioned accounts'
    Invoke-Api $admin 'GET' '/api/Lecturer/subjects' 403 | Out-Null

    $disabledLecturer = @{
        email = 'gv_smoke_disabled@ictu.edu.vn'
        fullName = 'Synthetic disabled lecturer'
        role = 'Lecturer'
        department = 'Demo testing'
        title = 'Lecturer'
        isActive = $true
    }
    $createdUser = Invoke-Api $admin 'POST' '/api/admin/users' 200 $disabledLecturer
    Assert-Value ($createdUser.id -gt 0) 'Admin created isolated lecturer account'
    Invoke-Api $lecturer 'POST' '/api/admin/users' 403 $disabledLecturer | Out-Null
    Invoke-Api $student 'PUT' "/api/admin/users/$($createdUser.id)" 403 $disabledLecturer | Out-Null
    Invoke-Api $anonymous 'POST' '/api/admin/users' 401 $disabledLecturer | Out-Null
    Invoke-Api $admin 'POST' '/api/admin/users' 409 $disabledLecturer | Out-Null
    $invalidAdminUser = $disabledLecturer.Clone()
    $invalidAdminUser.email = 'gv_invalid@example.org'
    Invoke-Api $admin 'POST' '/api/admin/users' 400 $invalidAdminUser | Out-Null
    $invalidAdminUser.email = 'gv_invalid@ictu.edu.vn'
    $invalidAdminUser.role = 'SuperAdmin'
    Invoke-Api $admin 'POST' '/api/admin/users' 400 $invalidAdminUser | Out-Null
    $editedLecturer = $disabledLecturer.Clone()
    $editedLecturer.fullName = 'Synthetic lecturer updated for UAT'
    $editedLecturer.department = 'Updated test department'
    $updatedUser = Invoke-Api $admin 'PUT' "/api/admin/users/$($createdUser.id)" 200 $editedLecturer
    Assert-Value ($updatedUser.isActive -eq $true) 'Admin updated lecturer profile while preserving account status'
    $afterUpdate = @(Invoke-Api $admin 'GET' '/api/admin/users' 200)
    Assert-Value (@($afterUpdate | Where-Object { $_.id -eq $createdUser.id -and $_.fullName -eq $editedLecturer.fullName -and $_.department -eq $editedLecturer.department }).Count -eq 1) 'Admin user changes persist in listing'
    $renamedEmail = $editedLecturer.Clone()
    $renamedEmail.email = 'gv_changed@ictu.edu.vn'
    Invoke-Api $admin 'PUT' "/api/admin/users/$($createdUser.id)" 400 $renamedEmail | Out-Null
    $currentAdmin = @($afterUpdate | Where-Object { $_.email -eq $fixture.accounts.admin })[0]
    Invoke-Api $admin 'PUT' "/api/admin/users/$($currentAdmin.id)" 400 @{
        email = $currentAdmin.email; fullName = $currentAdmin.fullName; role = 'Admin'
        department = $currentAdmin.department; title = $currentAdmin.title; isActive = $false
    } | Out-Null
    $revokedClient = New-TestClient
    Invoke-Api $revokedClient 'POST' '/api/Auth/login' 200 @{ email = $disabledLecturer.email; requireLecturer = $true } | Out-Null
    Invoke-Api $revokedClient 'GET' '/api/Auth/session' 200 | Out-Null
    $editedLecturer.isActive = $false
    $disabledResult = Invoke-Api $admin 'PUT' "/api/admin/users/$($createdUser.id)" 200 $editedLecturer
    Assert-Value ($disabledResult.isActive -eq $false) 'Admin disabled isolated account'
    Invoke-Api $revokedClient 'GET' '/api/Auth/session' 401 | Out-Null
    $disabledLogin = Invoke-Api (New-TestClient) 'POST' '/api/Auth/login' 403 @{ email = $disabledLecturer.email }
    Assert-Value ($disabledLogin.code -eq 'ACCOUNT_DISABLED') 'Disabled account cannot sign in again'
    $adminAudits = @(Invoke-Api $admin 'GET' '/api/admin/audit' 200)
    Assert-Value (@($adminAudits | Where-Object { $_.targetId -eq $createdUser.id -and $_.action -eq 'CreateAccount' }).Count -eq 1 -and
        @($adminAudits | Where-Object { $_.targetId -eq $createdUser.id -and $_.action -eq 'UpdateAccount' }).Count -eq 2) 'Account creation, profile update and revocation are audited'
    Invoke-Api $admin 'POST' '/api/Auth/logout' 200 @{} | Out-Null
    Invoke-Api $admin 'GET' '/api/Auth/session' 401 | Out-Null
    Invoke-Api $admin 'GET' '/api/admin/users' 401 | Out-Null
    Invoke-Api $admin 'POST' '/api/Auth/login' 200 @{ email = $fixture.accounts.admin } | Out-Null
    Invoke-Api $admin 'GET' '/api/admin/users' 200 | Out-Null
    Invoke-Api $lecturer 'POST' '/api/Auth/logout' 200 @{} | Out-Null
    Invoke-Api $lecturer 'GET' '/api/Auth/session' 401 | Out-Null
    Invoke-Api $lecturer 'POST' '/api/Auth/login' 200 @{ email = $fixture.accounts.lecturer; requireLecturer = $true } | Out-Null

    Invoke-Api $student 'GET' '/api/Lecturer/subjects' 403 | Out-Null
    Invoke-Api $lecturer 'GET' "/api/Student/my-classes/$($fixture.accounts.studentCode)" 403 | Out-Null
    Invoke-Api $student 'GET' "/api/Student/my-classes/$($fixture.accounts.studentOtherCode)" 403 | Out-Null
    Invoke-Api $lecturer 'GET' "/api/Lecturer/classes/$($fixture.scopes.otherOwnerClassId)/home-assignments" 403 | Out-Null

    $subjects = @(Invoke-Api $lecturer 'GET' '/api/Lecturer/subjects' 200)
    Assert-Value (@($subjects | Where-Object { $_.id -eq $fixture.subjectId }).Count -eq 1) 'Lecturer sees owned subject'
    $classes = @(Invoke-Api $student 'GET' "/api/Student/my-classes/$($fixture.accounts.studentCode)" 200)
    Assert-Value (@($classes | Where-Object { $_.courseClassId -eq $fixture.courseClassId }).Count -eq 1) 'Student sees enrolled class'

    Invoke-Api $anonymous 'GET' '/' 200 | Out-Null
    Invoke-Api $anonymous 'GET' '/admin.html' 200 | Out-Null
    Invoke-Api $anonymous 'GET' '/student_web.html' 200 | Out-Null
    $csvExam = Invoke-Api $lecturer 'POST' '/api/Lecturer/create-exam' 200 @{
        subjectId = $fixture.subjectId
        courseClassId = $fixture.courseClassId
        title = 'H01 CSV fixture'
        examMode = 'monitoring'
        durationMinutes = 15
        newQuestions = @(@{ type = 'mcq'; cloCode = 'CLO1'; questionText = 'Which number is even?'
            optionA = '2'; optionB = '1'; optionC = '3'; optionD = '5'; correctOption = 'A' })
    }
    $toggle = "/api/Lecturer/exams/$($csvExam.examId)/toggle-status"
    $opened = Invoke-Api $lecturer 'POST' $toggle 200 @{}
    $attempt = Invoke-Api $student 'POST' '/api/Student/start-exam' 200 @{
        examId = $csvExam.examId; studentCode = $fixture.accounts.studentCode; accessCode = $opened.accessCode
    }
    $qid = $attempt.questions[0].id
    Invoke-Api $student 'POST' '/api/Student/submit-exam' 200 @{
        sessionId = $attempt.sessionId; answers = @(@{ questionId = $qid; selectedOption = 'A' })
    } | Out-Null
    Invoke-Api $lecturer 'POST' '/api/Lecturer/override-score' 200 @{
        sessionId = $attempt.sessionId; newScore = 8.5; lecturerFeedback = "Review, `"OK`"`nLine two"
        questionScores = @(@{ questionId = $qid; score = 8.5 })
    } | Out-Null
    Invoke-Api $lecturer 'POST' $toggle 200 @{} | Out-Null

    $demoExams = @($fixture.exams)
    $regularExamOtp = $null
    foreach ($demoExam in $demoExams) {
        $createdExam = Invoke-Api $lecturer 'POST' '/api/Lecturer/create-exam' 200 @{
            subjectId = $fixture.subjectId
            courseClassId = $fixture.courseClassId
            title = $demoExam.title
            durationMinutes = $demoExam.durationMinutes
            isFinalExam = $demoExam.isFinalExam
            examMode = $demoExam.examMode
            accessCode = 'DEMO-EXAM'
            newQuestions = @(@{
                type = 'mcq'
                questionText = 'Which option is correct?'
                optionA = 'Correct'
                optionB = 'Incorrect B'
                optionC = 'Incorrect C'
                optionD = 'Incorrect D'
                correctOption = 'A'
            })
        }
        Assert-Value ($createdExam.examId -gt 0) "Created $($demoExam.title) for student browser navigation"
        Assert-Value ($createdExam.isActive -eq $false -and $createdExam.requiresOtp -eq $true -and
            $null -eq $createdExam.accessCode) "New $($demoExam.title) remains closed without an exposed OTP"
        $closedExams = @(Invoke-Api $student 'GET' '/api/Student/active-exams' 200)
        Assert-Value (@($closedExams | Where-Object { $_.id -eq $createdExam.examId }).Count -eq 0) `
            "Closed $($demoExam.title) is hidden from student listings"
        $openedExam = Invoke-Api $lecturer 'POST' "/api/Lecturer/exams/$($createdExam.examId)/toggle-status?otpMinutes=15" 200 @{}
        Assert-Value ($openedExam.isActive -eq $true -and $openedExam.requiresOtp -eq $true -and
            $openedExam.accessCode -match '^\d{6}$' -and
            [DateTime]$openedExam.otpExpiresAtUtc -gt [DateTime]::UtcNow) `
            "Opening $($demoExam.title) issues a valid time-limited six-digit OTP"
        if ($demoExam.key -eq 'regular') {
            $regularExamOtp = [string]$openedExam.accessCode
        }
    }
    $availableExams = @(Invoke-Api $student 'GET' '/api/Student/active-exams' 200)
    foreach ($demoExam in $demoExams) {
        $matching = @($availableExams | Where-Object { $_.title -eq $demoExam.title })
        Assert-Value ($matching.Count -eq 1 -and
            $matching[0].isFinalExam -eq $demoExam.isFinalExam -and
            $matching[0].durationMinutes -eq $demoExam.durationMinutes -and
            $matching[0].examMode -eq $demoExam.examMode) "Student API exposes $($demoExam.title) and its assessment classification and security mode"
    }

    $emptyAssignment = Invoke-Api $lecturer 'POST' "/api/Lecturer/classes/$($fixture.courseClassId)/home-assignments" $fixture.expected.emptyAssignmentStatus @{
        title = 'Rejected description-only assignment'
        deadlineUtc = [DateTime]::UtcNow.AddDays(2).ToString('o')
    }
    Assert-Value ($emptyAssignment.code -eq $fixture.expected.emptyAssignmentCode) 'Homework API requires questions even if question fields are omitted'
    $explicitlyEmptyAssignment = Invoke-Api $lecturer 'POST' "/api/Lecturer/classes/$($fixture.courseClassId)/home-assignments" $fixture.expected.emptyAssignmentStatus @{
        title = 'Rejected empty-question assignment'
        deadlineUtc = [DateTime]::UtcNow.AddDays(2).ToString('o')
        questionIds = @()
        newQuestions = @()
    }
    Assert-Value ($explicitlyEmptyAssignment.code -eq $fixture.expected.emptyAssignmentCode) 'Homework API rejects explicitly empty question lists'
    $assignment = Invoke-Api $lecturer 'POST' "/api/Lecturer/classes/$($fixture.courseClassId)/home-assignments" 200 @{
        title = $fixture.homeAssignments.grading.title
        format = $fixture.homeAssignments.grading.format
        deadlineUtc = [DateTime]::UtcNow.AddDays(2).ToString('o')
        passThreshold = $fixture.homeAssignments.grading.passThreshold
        maxRetakeCount = $fixture.homeAssignments.grading.maxRetakeCount
        isActive = $true
        newQuestions = @($fixture.homeAssignments.grading.newQuestions)
    }
    $assignmentId = [int]$assignment.assignment.id
    Assert-Value ($assignmentId -gt 0 -and $assignment.assignment.questionCount -eq $fixture.expected.regularAssignmentQuestionCount) 'Question-based assignment created in isolated database'
    $multiQuestionAssignment = Invoke-Api $lecturer 'POST' "/api/Lecturer/classes/$($fixture.courseClassId)/home-assignments" 200 @{
        title = $fixture.homeAssignments.mixed.title
        format = $fixture.homeAssignments.mixed.format
        deadlineUtc = [DateTime]::UtcNow.AddDays(2).ToString('o')
        isActive = $true
        newQuestions = @($fixture.homeAssignments.mixed.newQuestions)
    }
    $multiQuestionAssignmentId = [int]$multiQuestionAssignment.assignment.id
    Assert-Value ($multiQuestionAssignmentId -gt 0 -and $multiQuestionAssignment.assignment.questionCount -eq $fixture.expected.mixedAssignmentQuestionCount) 'Three-question assignment created for browser submission'
    $assignments = @(Invoke-Api $student 'GET' "/api/Student/classes/$($fixture.courseClassId)/home-assignments" 200)
    $matchingAssignments = @($assignments | ForEach-Object { foreach ($item in $_) { $item } } |
        Where-Object { [int]$_.id -eq $assignmentId })
    Assert-Value ($matchingAssignments.Count -eq 1) 'Assignment visible to enrolled student'
    $targetAssignment = $matchingAssignments[0]
    Assert-Value (@($targetAssignment.questions).Count -eq $fixture.expected.regularAssignmentQuestionCount) 'Question-based assignment has exactly one question'
    $assignmentQuestionId = [int]$targetAssignment.questions[0].questionId
    Assert-Value ($assignmentQuestionId -gt 0) 'Student receives question for assignment'

    Invoke-Api $student 'POST' "/api/Student/home-assignments/$assignmentId/submit" 400 @{ answerText = 'Response'; correctPercent = 100 } | Out-Null
    $longAnswer = ('Nội dung kiểm thử dài, có dấu tiếng Việt. ' * 120).Trim()
    $first = Invoke-Api $student 'POST' "/api/Student/home-assignments/$assignmentId/submit" 200 @{
        answers = @(@{ questionId = $assignmentQuestionId; answerText = $longAnswer })
    }
    $firstId = [int]$first.submission.id
    Assert-Value ($first.submission.attemptNumber -eq 1 -and $first.submission.result -eq $fixture.expected.firstSubmissionResult) 'First submission awaits lecturer grading'
    $beforeGrade = Invoke-Api $lecturer 'GET' "/api/Lecturer/home-assignments/$assignmentId/submissions" 200
    $savedLongAnswer = @($beforeGrade.submissions | Where-Object { $_.id -eq $firstId })[0]
    Assert-Value ($longAnswer.Length -gt 4000 -and $savedLongAnswer.answerText.Contains($longAnswer) -and
        $savedLongAnswer.result -eq 'Pending') 'Long Vietnamese essay is stored intact and remains pending lecturer review'
    Invoke-Api $student 'POST' "/api/Student/home-assignments/$assignmentId/submit" 409 @{
        answers = @(@{ questionId = $assignmentQuestionId; answerText = 'Duplicate' })
    } | Out-Null
    Invoke-Api $lecturer 'POST' "/api/Lecturer/home-submissions/$firstId/grade" 400 @{ correctPercent = -1; note = 'Invalid' } | Out-Null
    Invoke-Api $lecturer 'POST' "/api/Lecturer/home-submissions/$firstId/grade" 400 @{ correctPercent = 101; note = 'Invalid' } | Out-Null
    Invoke-Api $lecturer 'POST' "/api/Lecturer/home-submissions/$firstId/grade" 400 @{ correctPercent = 50; note = ('x' * 2001) } | Out-Null
    $stillPending = Invoke-Api $lecturer 'GET' "/api/Lecturer/home-assignments/$assignmentId/submissions" 200
    Assert-Value ((@($stillPending.submissions | Where-Object { $_.id -eq $firstId })[0]).result -eq 'Pending') 'Invalid grades do not change pending submission'
    $gradeOne = Invoke-Api $lecturer 'POST' "/api/Lecturer/home-submissions/$firstId/grade" 200 @{ correctPercent = 40; note = 'Demo retake' }
    Assert-Value ($gradeOne.result -eq $fixture.expected.firstGradeResult) 'First submission correctly marked Fail'
    $duplicateGrade = Invoke-Api $lecturer 'POST' "/api/Lecturer/home-submissions/$firstId/grade" 409 @{ correctPercent = 80; note = 'Should not overwrite' }
    Assert-Value ($duplicateGrade.code -eq 'ALREADY_GRADED') 'Duplicate grading cannot overwrite lecturer decision'
    Invoke-Api $student 'POST' "/api/Student/home-assignments/$assignmentId/request-retake" 200 @{} | Out-Null
    Invoke-Api $lecturer 'POST' "/api/Lecturer/home-submissions/$firstId/approve-retake" 200 @{} | Out-Null
    $second = Invoke-Api $student 'POST' "/api/Student/home-assignments/$assignmentId/submit" 200 @{
        answers = @(@{ questionId = $assignmentQuestionId; answerText = 'Improved second answer' })
    }
    $secondId = [int]$second.submission.id
    Assert-Value ($second.submission.attemptNumber -eq 2 -and $secondId -ne $firstId) 'Retake creates second unique attempt'
    $gradeTwo = Invoke-Api $lecturer 'POST' "/api/Lecturer/home-submissions/$secondId/grade" 200 @{ correctPercent = 90; note = 'Demo passed' }
    Assert-Value ($gradeTwo.result -eq $fixture.expected.secondGradeResult) 'Second submission correctly marked Pass'
    Invoke-Api $student 'POST' "/api/Student/home-assignments/$assignmentId/request-retake" 409 @{} | Out-Null

    $multipart = [System.Net.Http.MultipartFormDataContent]::new()
    $multipart.Add([System.Net.Http.StringContent]::new([string]$fixture.subjectId), 'subjectId')
    $fileBytes = [System.Text.Encoding]::UTF8.GetBytes($fixture.document.text)
    $multipart.Add([System.Net.Http.ByteArrayContent]::new($fileBytes), 'file', $fixture.document.fileName)
    $upload = Invoke-Api $lecturer 'POST' '/api/Lecturer/upload-subject-document' 200 $null $multipart
    $documentId = [int]$upload.document.id
    Assert-Value ($upload.document.extractStatus -eq 'Extracted' -and $documentId -gt 0) 'Document was saved and its text extracted'

    $rubric = Invoke-Api $lecturer 'POST' '/api/Lecturer/generate-rubric-questions' 200 @{
        subjectId = $fixture.subjectId
        homeAssignmentId = $assignmentId
        documentId = $documentId
        criteria = @($fixture.document.rubricCriteria)
    }
    $draftId = $rubric.draftId
    Assert-Value ($rubric.questions.Count -eq $fixture.expected.rubricQuestionCount -and -not [string]::IsNullOrWhiteSpace($draftId)) 'Rubric generated with four questions'
    for ($i = 0; $i -lt 4; $i++) { $rubric.questions[$i].cloCode = "CLO$($i + 1)" }

    # A new process also uses a new in-memory cache. Approval must read the persisted draft.
    Stop-TestServer
    Start-TestServer
    $lecturer = New-TestClient
    $student = New-TestClient
    Invoke-Api $lecturer 'POST' '/api/Auth/login' 200 @{ email = $fixture.accounts.lecturer; requireLecturer = $true } | Out-Null
    Invoke-Api $student 'POST' '/api/Auth/login' 200 @{ email = $fixture.accounts.student } | Out-Null
    Invoke-Api $lecturer 'POST' '/api/Lecturer/approve-rubric-draft' 200 @{ draftId = $draftId; questions = $rubric.questions } | Out-Null
    Invoke-Api $lecturer 'POST' '/api/Lecturer/approve-rubric-draft' 404 @{ draftId = $draftId } | Out-Null
    $savedDocuments = @(Invoke-Api $lecturer 'GET' "/api/Lecturer/subjects/$($fixture.subjectId)/documents" 200)
    Assert-Value (@($savedDocuments | Where-Object { $_.id -eq $documentId }).Count -eq 1) 'Document persisted after server restart'
    $savedAssignments = @(Invoke-Api $student 'GET' "/api/Student/classes/$($fixture.courseClassId)/home-assignments" 200)
    $saved = $savedAssignments | Where-Object { $_.id -eq $assignmentId } | Select-Object -First 1
    Assert-Value ($saved -and @($saved.submissions).Count -eq 2 -and $saved.submissions[0].result -eq 'Pass') 'Submission and retake history persisted after restart'
    Invoke-Api $student 'POST' '/api/Auth/logout' 200 @{} | Out-Null
    Invoke-Api $student 'GET' '/api/Auth/session' 401 | Out-Null
    $chrome = @(
        'C:\Program Files\Google\Chrome\Application\chrome.exe',
        'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
        'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
        'C:\Program Files\Microsoft\Edge\Application\msedge.exe'
    ) | Where-Object { Test-Path $_ } | Select-Object -First 1
    if ($chrome -and (Get-Command node -ErrorAction SilentlyContinue)) {
        $regularExamOtp | & node (Join-Path $PSScriptRoot 'BrowserDemoSmoke.mjs') $script:baseUrl $chrome -
        if ($LASTEXITCODE -ne 0) { throw "Browser demo smoke failed with exit code $LASTEXITCODE" }
        $record = Invoke-Api $lecturer 'GET' "/api/Lecturer/home-assignments/$multiQuestionAssignmentId/submissions" 200
        $submittedText = [string]$record.submissions[0].answerText
        Assert-Value ($record.submissions.Count -eq 1 -and $record.submissions[0].result -eq 'Pending' -and
            $submittedText.Contains('A') -and $submittedText.Contains('Normalization reduces duplication') -and
            $submittedText.Contains('SELECT 1;')) 'Browser submission persisted all three answers for lecturer review'
    }
    else { Write-Warning 'Browser demo smoke skipped because Chrome/Edge or Node.js is unavailable.' }

    # Versioned fixture v2: exercise ownership and enrollment across two subjects,
    # three classes, three lecturers and two students without changing the browser seed.
    $otherLecturer = New-TestClient
    $unassignedLecturer = New-TestClient
    $otherStudent = New-TestClient
    $primaryStudent = New-TestClient
    $otherLecturerLogin = Invoke-Api $otherLecturer 'POST' '/api/Auth/login' 200 @{
        email = $fixture.accounts.lecturerOtherOwner; requireLecturer = $true
    }
    Assert-Value ($otherLecturerLogin.user.role -eq 'Lecturer') 'Second lecturer authenticated in separate session'
    $unassignedLecturerLogin = Invoke-Api $unassignedLecturer 'POST' '/api/Auth/login' 200 @{
        email = $fixture.accounts.lecturerUnassigned; requireLecturer = $true
    }
    Assert-Value ($unassignedLecturerLogin.user.role -eq 'Lecturer') 'Unassigned lecturer authenticated in separate session'
    $otherStudentLogin = Invoke-Api $otherStudent 'POST' '/api/Auth/login' 200 @{
        email = $fixture.accounts.studentOther
    }
    Assert-Value ($otherStudentLogin.user.studentCode -eq $fixture.accounts.studentOtherCode) 'Second student is bound to independent identity'
    Invoke-Api $primaryStudent 'POST' '/api/Auth/login' 200 @{ email = $fixture.accounts.student } | Out-Null
    $additionalClass = Invoke-Api $lecturer 'POST' '/api/Lecturer/classes' 200 @{
        classCode = $fixture.additionalClass.classCode
        className = $fixture.additionalClass.className
        subjectId = $fixture.subjectId
    }
    Assert-Value ($additionalClass.classId -eq $fixture.scopes.sameOwnerOtherClassId) 'Primary lecturer provisioned third synthetic class in the disposable database'

    $otherLecturerSubjects = @(Invoke-Api $otherLecturer 'GET' '/api/Lecturer/subjects' 200)
    Assert-Value (@($otherLecturerSubjects | Where-Object { $_.id -eq $fixture.scopes.otherSubjectId }).Count -eq 1 -and
        @($otherLecturerSubjects | Where-Object { $_.id -eq $fixture.subjectId }).Count -eq 0) 'Second lecturer sees only the assigned subject'
    $unassignedSubjects = @(Invoke-Api $unassignedLecturer 'GET' '/api/Lecturer/subjects' 200)
    Assert-Value ($unassignedSubjects.Count -eq 0) 'Unassigned lecturer has no subject access'
    Invoke-Api $otherLecturer 'GET' "/api/Lecturer/subjects/$($fixture.subjectId)/documents" 403 | Out-Null
    Invoke-Api $lecturer 'GET' "/api/Lecturer/subjects/$($fixture.scopes.otherSubjectId)/documents" 403 | Out-Null
    Invoke-Api $otherLecturer 'GET' "/api/Lecturer/classes/$($fixture.courseClassId)/home-assignments" 403 | Out-Null
    Invoke-Api $unassignedLecturer 'GET' "/api/Lecturer/classes/$($fixture.scopes.otherOwnerClassId)/home-assignments" 403 | Out-Null
    $ownedClassList = @(Invoke-Api $lecturer 'GET' '/api/Lecturer/classes' 200)
    Assert-Value (@($ownedClassList | Where-Object { $_.id -eq $fixture.scopes.sameOwnerOtherClassId }).Count -eq 1) 'Primary lecturer can list newly provisioned third class'
    Invoke-Api $lecturer 'GET' "/api/Lecturer/classes/$($fixture.scopes.sameOwnerOtherClassId)/home-assignments" 200 | Out-Null
    Invoke-Api $otherLecturer 'GET' "/api/Lecturer/classes/$($fixture.scopes.sameOwnerOtherClassId)/home-assignments" 403 | Out-Null

    $primaryClasses = @(Invoke-Api $primaryStudent 'GET' "/api/Student/my-classes/$($fixture.accounts.studentCode)" 200)
    Assert-Value (@($primaryClasses | Where-Object { $_.courseClassId -eq $fixture.courseClassId }).Count -eq 1 -and
        @($primaryClasses | Where-Object { $_.courseClassId -eq $fixture.scopes.otherOwnerClassId }).Count -eq 1 -and
        @($primaryClasses | Where-Object { $_.courseClassId -eq $fixture.scopes.sameOwnerOtherClassId }).Count -eq 0) 'Primary student enrollments span two subjects, not the third class'
    $otherStudentClasses = @(Invoke-Api $otherStudent 'GET' "/api/Student/my-classes/$($fixture.accounts.studentOtherCode)" 200)
    Assert-Value (@($otherStudentClasses | Where-Object { $_.courseClassId -eq $fixture.courseClassId }).Count -eq 1 -and
        @($otherStudentClasses | Where-Object { $_.courseClassId -eq $fixture.scopes.otherOwnerClassId }).Count -eq 0) 'Second student is enrolled in only the first class'
    Invoke-Api $primaryStudent 'GET' "/api/Student/classes/$($fixture.scopes.sameOwnerOtherClassId)/home-assignments" 403 | Out-Null
    Invoke-Api $otherStudent 'GET' "/api/Student/classes/$($fixture.scopes.otherOwnerClassId)/home-assignments" 403 | Out-Null
    Invoke-Api $otherStudent 'GET' "/api/Student/classes/$($fixture.scopes.sameOwnerOtherClassId)/home-assignments" 403 | Out-Null
    Invoke-Api $otherStudent 'GET' "/api/Student/my-classes/$($fixture.accounts.studentCode)" 403 | Out-Null

    $otherSubjectAssignmentPayload = @{
        title = $fixture.homeAssignments.otherSubject.title
        format = $fixture.homeAssignments.otherSubject.format
        deadlineUtc = [DateTime]::UtcNow.AddDays(3).ToString('o')
        isActive = $true
        newQuestions = @($fixture.homeAssignments.otherSubject.newQuestions)
    }
    Invoke-Api $lecturer 'POST' "/api/Lecturer/classes/$($fixture.scopes.otherOwnerClassId)/home-assignments" 403 $otherSubjectAssignmentPayload | Out-Null
    Invoke-Api $otherLecturer 'POST' "/api/Lecturer/classes/$($fixture.courseClassId)/home-assignments" 403 $otherSubjectAssignmentPayload | Out-Null
    $otherSubjectAssignment = Invoke-Api $otherLecturer 'POST' "/api/Lecturer/classes/$($fixture.scopes.otherOwnerClassId)/home-assignments" 200 $otherSubjectAssignmentPayload
    $otherSubjectAssignmentId = [int]$otherSubjectAssignment.assignment.id
    Assert-Value ($otherSubjectAssignmentId -gt 0 -and
        $otherSubjectAssignment.assignment.questionCount -eq $fixture.expected.otherSubjectAssignmentQuestionCount) 'Second lecturer created a one-question assignment in own subject and class'
    $otherSubjectList = @(Invoke-Api $otherLecturer 'GET' "/api/Lecturer/classes/$($fixture.scopes.otherOwnerClassId)/home-assignments" 200)
    Assert-Value (@($otherSubjectList | Where-Object { $_.id -eq $otherSubjectAssignmentId }).Count -eq 1) 'Second lecturer can review own class assignment'
    Invoke-Api $lecturer 'GET' "/api/Lecturer/classes/$($fixture.scopes.otherOwnerClassId)/home-assignments" 403 | Out-Null
    $primaryStudentOtherSubject = @(Invoke-Api $primaryStudent 'GET' "/api/Student/classes/$($fixture.scopes.otherOwnerClassId)/home-assignments" 200)
    Assert-Value (@($primaryStudentOtherSubject | Where-Object { $_.id -eq $otherSubjectAssignmentId }).Count -eq 1) 'Shared-enrollment student sees homework in second subject'

    $otherStudentAssignments = @(Invoke-Api $otherStudent 'GET' "/api/Student/classes/$($fixture.courseClassId)/home-assignments" 200)
    $otherStudentGrading = @($otherStudentAssignments | Where-Object { $_.id -eq $assignmentId })
    Assert-Value ($otherStudentGrading.Count -eq 1 -and $otherStudentGrading[0].submissions.Count -eq 0) 'Second student cannot read first student grading history'
    $otherStudentSubmission = Invoke-Api $otherStudent 'POST' "/api/Student/home-assignments/$assignmentId/submit" 200 @{
        answers = @(@{ questionId = $assignmentQuestionId; answerText = 'Independent student answer' })
    }
    Assert-Value ($otherStudentSubmission.submission.attemptNumber -eq 1 -and
        $otherStudentSubmission.submission.result -eq 'Pending') 'Second student starts independent assignment attempt sequence'
    $otherStudentAfterSubmission = @(Invoke-Api $otherStudent 'GET' "/api/Student/classes/$($fixture.courseClassId)/home-assignments" 200)
    $otherStudentOwnHistory = @($otherStudentAfterSubmission | Where-Object { $_.id -eq $assignmentId })[0].submissions
    Assert-Value (@($otherStudentOwnHistory).Count -eq 1 -and $otherStudentOwnHistory[0].attemptNumber -eq 1) 'Second student only sees own first submission'
    $primaryStudentAfterSubmission = @(Invoke-Api $primaryStudent 'GET' "/api/Student/classes/$($fixture.courseClassId)/home-assignments" 200)
    $primaryStudentOwnHistory = @($primaryStudentAfterSubmission | Where-Object { $_.id -eq $assignmentId })[0].submissions
    Assert-Value (@($primaryStudentOwnHistory).Count -eq 2) 'First student retains only own two attempts'
    $lecturerSubmissionHistory = Invoke-Api $lecturer 'GET' "/api/Lecturer/home-assignments/$assignmentId/submissions" 200
    Assert-Value ($lecturerSubmissionHistory.submissions.Count -eq 3 -and
        @($lecturerSubmissionHistory.submissions | Where-Object { $_.studentCode -eq $fixture.accounts.studentCode }).Count -eq 2 -and
        @($lecturerSubmissionHistory.submissions | Where-Object { $_.studentCode -eq $fixture.accounts.studentOtherCode }).Count -eq 1) 'Owning lecturer sees three attempts across two students'
    Invoke-Api $otherLecturer 'GET' "/api/Lecturer/home-assignments/$assignmentId/submissions" 403 | Out-Null

    $otherSubjectExam = Invoke-Api $otherLecturer 'POST' '/api/Lecturer/create-exam' 200 @{
        subjectId = $fixture.scopes.otherSubjectId
        courseClassId = $fixture.scopes.otherOwnerClassId
        title = $fixture.scopeExam.title
        durationMinutes = $fixture.scopeExam.durationMinutes
        isFinalExam = $fixture.scopeExam.isFinalExam
        examMode = $fixture.scopeExam.examMode
        newQuestions = @($fixture.homeAssignments.otherSubject.newQuestions)
    }
    $otherSubjectExamId = [int]$otherSubjectExam.examId
    Assert-Value ($otherSubjectExamId -gt 0 -and -not $otherSubjectExam.isActive) 'Cross-subject exam is closed when created'
    Invoke-Api $lecturer 'POST' "/api/Lecturer/exams/$otherSubjectExamId/toggle-status?otpMinutes=15" 403 @{} | Out-Null
    $otherSubjectExamOpened = Invoke-Api $otherLecturer 'POST' "/api/Lecturer/exams/$otherSubjectExamId/toggle-status?otpMinutes=15" 200 @{}
    Assert-Value ($otherSubjectExamOpened.accessCode -match '^\d{6}$' -and
        [DateTime]$otherSubjectExamOpened.otpExpiresAtUtc -gt [DateTime]::UtcNow) 'Only owning lecturer opens second subject exam with six-digit OTP'
    $primaryStudentExams = @(Invoke-Api $primaryStudent 'GET' '/api/Student/active-exams' 200)
    $visibleScopedExam = @($primaryStudentExams | Where-Object { $_.id -eq $otherSubjectExamId })
    Assert-Value ($visibleScopedExam.Count -eq 1 -and
        $null -eq $visibleScopedExam[0].accessCode) 'Enrolled student sees second subject exam without lecturer OTP'
    $otherStudentExams = @(Invoke-Api $otherStudent 'GET' '/api/Student/active-exams' 200)
    Assert-Value (@($otherStudentExams | Where-Object { $_.id -eq $otherSubjectExamId }).Count -eq 0) 'Unenrolled student cannot discover second subject exam'

    # T13: assign and revoke classroom ownership, including audit and role validation.
    $adminUserList = @(Invoke-Api $admin 'GET' '/api/admin/users' 200)
    $secondLecturerUser = @($adminUserList | Where-Object { $_.email -eq $fixture.accounts.lecturerOtherOwner })[0]
    $primaryLecturerUser = @($adminUserList | Where-Object { $_.email -eq $fixture.accounts.lecturer })[0]
    Invoke-Api $primaryStudent 'PUT' "/api/admin/classes/$($fixture.scopes.sameOwnerOtherClassId)/lecturer" 403 @{ lecturerUserId = $secondLecturerUser.id } | Out-Null
    Invoke-Api $admin 'PUT' "/api/admin/classes/$($fixture.scopes.sameOwnerOtherClassId)/lecturer" 400 @{ lecturerUserId = $currentAdmin.id } | Out-Null
    Invoke-Api $admin 'PUT' '/api/admin/classes/999999/lecturer' 404 @{ lecturerUserId = $secondLecturerUser.id } | Out-Null
    $reassignedClass = Invoke-Api $admin 'PUT' "/api/admin/classes/$($fixture.scopes.sameOwnerOtherClassId)/lecturer" 200 @{ lecturerUserId = $secondLecturerUser.id }
    Assert-Value ($reassignedClass.lecturerEmail -eq $fixture.accounts.lecturerOtherOwner) 'Admin assigns class to second active lecturer'
    $adminClasses = @(Invoke-Api $admin 'GET' '/api/admin/classes' 200)
    Assert-Value (@($adminClasses | Where-Object { $_.id -eq $fixture.scopes.sameOwnerOtherClassId -and $_.lecturerEmail -eq $fixture.accounts.lecturerOtherOwner }).Count -eq 1) 'Admin class list reflects reassignment'
    Invoke-Api $lecturer 'GET' "/api/Lecturer/classes/$($fixture.scopes.sameOwnerOtherClassId)/home-assignments" 403 | Out-Null
    Invoke-Api $otherLecturer 'GET' "/api/Lecturer/classes/$($fixture.scopes.sameOwnerOtherClassId)/home-assignments" 200 | Out-Null
    $restoredClass = Invoke-Api $admin 'PUT' "/api/admin/classes/$($fixture.scopes.sameOwnerOtherClassId)/lecturer" 200 @{ lecturerUserId = $primaryLecturerUser.id }
    Assert-Value ($restoredClass.lecturerEmail -eq $fixture.accounts.lecturer) 'Admin restores class to original lecturer'
    $classAudit = @(Invoke-Api $admin 'GET' '/api/admin/audit' 200)
    Assert-Value (@($classAudit | Where-Object { $_.action -eq 'AssignLecturer' -and $_.targetId -eq $fixture.scopes.sameOwnerOtherClassId }).Count -eq 2) 'Both classroom assignments are audited'

    Stop-TestServer
    Start-TestServer
    $restartedLecturer = New-TestClient
    $restartedPrimaryStudent = New-TestClient
    $restartedOtherStudent = New-TestClient
    Invoke-Api $restartedLecturer 'POST' '/api/Auth/login' 200 @{
        email = $fixture.accounts.lecturerOtherOwner; requireLecturer = $true
    } | Out-Null
    Invoke-Api $restartedPrimaryStudent 'POST' '/api/Auth/login' 200 @{ email = $fixture.accounts.student } | Out-Null
    Invoke-Api $restartedOtherStudent 'POST' '/api/Auth/login' 200 @{ email = $fixture.accounts.studentOther } | Out-Null
    $restartedAssignmentList = @(Invoke-Api $restartedLecturer 'GET' "/api/Lecturer/classes/$($fixture.scopes.otherOwnerClassId)/home-assignments" 200)
    Assert-Value (@($restartedAssignmentList | Where-Object { $_.id -eq $otherSubjectAssignmentId }).Count -eq 1) 'Second subject assignment persisted after another server restart'
    $restartedPrimaryExams = @(Invoke-Api $restartedPrimaryStudent 'GET' '/api/Student/active-exams' 200)
    Assert-Value (@($restartedPrimaryExams | Where-Object { $_.id -eq $otherSubjectExamId }).Count -eq 1) 'Second subject exam remains visible to enrolled student after restart'
    $restartedOtherExams = @(Invoke-Api $restartedOtherStudent 'GET' '/api/Student/active-exams' 200)
    Assert-Value (@($restartedOtherExams | Where-Object { $_.id -eq $otherSubjectExamId }).Count -eq 0) 'Cross-class exam isolation remains after restart'
    Invoke-Api $restartedOtherStudent 'GET' "/api/Student/classes/$($fixture.scopes.otherOwnerClassId)/home-assignments" 403 | Out-Null
    $restartedLecturerPrimary = New-TestClient
    Invoke-Api $restartedLecturerPrimary 'POST' '/api/Auth/login' 200 @{ email = $fixture.accounts.lecturer; requireLecturer = $true } | Out-Null
    $persistedGrading = Invoke-Api $restartedLecturerPrimary 'GET' "/api/Lecturer/home-assignments/$assignmentId/submissions" 200
    $firstPersisted = @($persistedGrading.submissions | Where-Object { $_.id -eq $firstId })[0]
    Assert-Value ($firstPersisted.result -eq 'Fail' -and $firstPersisted.rawPercent -eq 40 -and
        $firstPersisted.lecturerNote -eq 'Demo retake' -and $firstPersisted.answerText.Contains($longAnswer)) 'Long answer, lecturer grade and feedback persist after server restart'

    Write-Output "AUTHENTICATED_DEMO_SMOKE_PASS_COUNT=$passCount"
}
finally {
    foreach ($client in $clients) { $client.Dispose() }
    Stop-TestServer
    $env:ASPNETCORE_ENVIRONMENT = $previousEnvironment
    $env:ASPNETCORE_URLS = $previousUrls
    $env:LOCALAPPDATA = $previousLocalAppData
    $env:ICTU_HTTP_SMOKE = $previousSmokeMode
    $env:Database__Path = $previousDbPath
    if (Test-Path -LiteralPath $runtime) {
        $resolvedRuntime = (Resolve-Path -LiteralPath $runtime).Path
        $scriptRoot = (Resolve-Path -LiteralPath $PSScriptRoot).Path
        if (-not [string]::Equals((Split-Path -Parent $resolvedRuntime), $scriptRoot, [StringComparison]::OrdinalIgnoreCase) -or
            (Split-Path -Leaf $resolvedRuntime) -notmatch '^\.authenticated-smoke-[0-9a-f]{32}$') {
            throw 'Refusing to remove a directory outside the temporary smoke-test scope.'
        }
        for ($retry = 0; $retry -lt 5; $retry++) {
            try { Remove-Item -LiteralPath $resolvedRuntime -Recurse -Force -ErrorAction Stop; break }
            catch {
                if ($retry -eq 4) { Write-Warning "Temporary test directory remains at $runtime" }
                else { Start-Sleep -Milliseconds 300 }
            }
        }
    }
}
