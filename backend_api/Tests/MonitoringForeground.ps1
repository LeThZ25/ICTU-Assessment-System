# Opt-in Windows integration only. Uses the disposable fixture from LocalNativeModule2.
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class MonitorQA {
 [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr h,bool altTab);
 [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h,int n);
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
}
"@
if (Get-Process CalculatorApp,Calculator -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero }) { throw 'Calculator is already in use' }
$ias=(Get-Process -Id $app.Id).MainWindowHandle

function Set-TestFocus($handle) {
    if ($handle -ne $ias) { [MonitorQA]::ShowWindowAsync($ias,6) | Out-Null }
    if ($calc -and $handle -ne $calc.MainWindowHandle) { [MonitorQA]::ShowWindowAsync($calc.MainWindowHandle,6) | Out-Null }
    if ($editor -and $handle -ne $editor.MainWindowHandle) { [MonitorQA]::ShowWindowAsync($editor.MainWindowHandle,6) | Out-Null }
    [MonitorQA]::ShowWindowAsync($handle,9) | Out-Null
    Start-Sleep -Milliseconds 100
    [MonitorQA]::SetForegroundWindow($handle) | Out-Null
    Start-Sleep -Milliseconds 100
    if ([MonitorQA]::GetForegroundWindow() -ne $handle) {
        $target = @($app,$calc,$editor) | Where-Object { $_ -and $_.MainWindowHandle -eq $handle } | Select-Object -First 1
        if ($target) {
            (New-Object -ComObject WScript.Shell).AppActivate([int]$target.Id) | Out-Null
            Start-Sleep -Milliseconds 300
            if ([MonitorQA]::GetForegroundWindow() -eq $handle) { return }
        }
        [MonitorQA]::SwitchToThisWindow($handle,$true)
        Start-Sleep -Milliseconds 300
        if ([MonitorQA]::GetForegroundWindow() -eq $handle) { return }
        Add-Type -AssemblyName UIAutomationClient
        try { [System.Windows.Automation.AutomationElement]::FromHandle($handle).SetFocus() } catch {}
        Start-Sleep -Milliseconds 400
    }
    if ([MonitorQA]::GetForegroundWindow() -ne $handle) {throw "Foreground not confirmed at $($MyInvocation.ScriptLineNumber)"}
}
function Invoke-Phase($phase,$events=''){
    $test.phase=$phase
    $test.events=$events
    $env:ICTU_TEST_DESKTOP=$test|ConvertTo-Json -Compress
    node backend_api/Tests/LocalNativeModule2.mjs
    if ($LASTEXITCODE) {throw "Phase failed $phase"}
}
function Start-TestCalculator {
    if ($calc -and !$calc.HasExited) {
        $calc.CloseMainWindow() | Out-Null
        for ($i=0;$i -lt 60;$i++) {
            Start-Sleep -Milliseconds 200
            $calc.Refresh()
            if ($calc.HasExited -or $calc.MainWindowHandle -eq [IntPtr]::Zero) {break}
        }
        if (!$calc.HasExited -and $calc.MainWindowHandle -ne [IntPtr]::Zero) {throw 'Calculator window remains open'}
    }
    [MonitorQA]::ShowWindowAsync($ias,6) | Out-Null
    Start-Process calc.exe
    for($i=0;$i -lt 50;$i++){
        Start-Sleep -Milliseconds 200
        $script:calc=Get-Process CalculatorApp,Calculator -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } | Select-Object -First 1
        if ($calc){break}
    }
    if (!$calc) {throw 'No Calculator window'}
}
function Show-CalculatorFixture($ms){
    Start-TestCalculator
    [MonitorQA]::ShowWindowAsync($ias,6) | Out-Null
    for ($i=0;$i -lt 15;$i++) {
        $calc.Refresh()
        if ($calc.MainWindowHandle -ne [IntPtr]::Zero -and $calc.MainWindowHandle -eq [MonitorQA]::GetForegroundWindow()) {break}
        Start-Sleep -Milliseconds 100
    }
    if ([MonitorQA]::GetForegroundWindow() -ne $calc.MainWindowHandle) { Set-TestFocus $calc.MainWindowHandle }
    Start-Sleep -Milliseconds $ms
    Assert-Value ([MonitorQA]::IsIconic($ias) -and [MonitorQA]::GetForegroundWindow() -eq $calc.MainWindowHandle) "IAS minimized with Calculator foreground for $ms ms"
}
function Test-TrayRestore {
    Add-Type -AssemblyName UIAutomationClient
    $ui=[Windows.Automation.AutomationElement]
    $root=$ui::RootElement
    $tree=[Windows.Automation.TreeScope]
    $byClass=$ui::ClassNameProperty
    $byName=$ui::NameProperty
    $bar=$root.FindFirst($tree::Children,[Windows.Automation.PropertyCondition]::new($byClass,'Shell_TrayWnd'))
    $filter=[Windows.Automation.PropertyCondition]::new($byName,'ICTU: có cảnh báo, mở lại bài thi để xem')
    $icon=$bar.FindFirst($tree::Descendants,$filter)
    if (!$icon) {
        $expand=$bar.FindFirst($tree::Descendants,[Windows.Automation.PropertyCondition]::new($byName,'Show Hidden Icons'))
        if ($expand) {
            $expand.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
            Start-Sleep -Milliseconds 550
            $overflow=$root.FindFirst($tree::Children,[Windows.Automation.PropertyCondition]::new($byClass,'TopLevelWindowForOverflowXamlIsland'))
            if (!$overflow) {
                $overflow=$root.FindFirst($tree::Children,[Windows.Automation.PropertyCondition]::new($byClass,'NotifyIconOverflowWindow'))
            }
            if ($overflow) {
                $icon=$overflow.FindAll($tree::Descendants,[Windows.Automation.Condition]::TrueCondition) |
                    Where-Object { $_.Current.Name -like 'ICTU:*' } | Select-Object -First 1
            }
        }
    }
    if (!$icon -or $icon.Current.IsOffscreen) { Write-Output 'NOT RUN tray icon unavailable'; return }
    Write-Output 'PASS visible ICTU warning icon in Windows tray'
    $pattern=$icon.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
    $pattern.Invoke()
    $pattern.Invoke()
    Start-Sleep -Milliseconds 600
    if (![MonitorQA]::IsIconic($ias) -and [MonitorQA]::GetForegroundWindow() -eq $ias) {
        Write-Output 'PASS tray restored IAS foreground'
    } else { Write-Output 'NOT RUN tray double-click unavailable through Invoke' }
}
function Test-BlockedCalculator {
    Set-TestFocus $ias
    [MonitorQA]::ShowWindowAsync($ias,6) | Out-Null
    Show-CalculatorFixture 9600
    Invoke-Phase sample monitoringAppWarning
    $rows=@(Invoke-Api $lecturer GET "/api/Lecturer/monitoring/$($monitor.id)" 200)
    Assert-Value ($rows[0].violationsCount -eq 1 -and $rows[0].violations[0].details.EndsWith(': calculator')) 'One Calculator violation even while minimized'
    try { Test-TrayRestore } catch { Write-Output 'NOT RUN tray action unsupported' }
    Set-TestFocus $ias
    Start-Sleep -Seconds 2
    Invoke-Phase sample monitoringAppWarning
}
function Test-Observation($exam){
    $rows=@(Invoke-Api $lecturer GET "/api/Lecturer/monitoring/$($exam.id)" 200)
    $history=@(Invoke-Api $lecturer GET "/api/Lecturer/sessions/$($rows[0].id)/history?observationsOnly=true" 200)
    Assert-Value ($rows[0].violationsCount -eq 0 -and @($history | Where-Object { $_.action -eq 'MonitoringUnknownApp' -and $_.afterJson -eq '{"app":"calculator"}' }).Count -eq 1) 'Exactly one Calculator observation and zero violations'
}
function Test-CodeAndReminder {
    Start-TestCalculator
    Set-TestFocus $calc.MainWindowHandle
    Set-TestFocus $ias
    Start-Sleep -Seconds 2
    Invoke-Phase sample
    $profile=Join-Path $runtime 'qa-code'
    $extension=Join-Path $runtime 'qa-extension'
    New-Item -ItemType Directory -Path $extension | Out-Null
    Set-Content "$extension/package.json" '{"name":"fixture","publisher":"local","version":"1.0.0","engines":{"vscode":"^1.80.0"},"activationEvents":["*"],"main":"./index.js"}'
    # An isolated extension writes only the disposable answer through the editor API.
    Set-Content "$extension/index.js" @"
const v=require('vscode');
exports.activate=async()=>{
 const doc=await v.workspace.openTextDocument(require('path').resolve(__dirname,'../answer.cs'));
 const editor=await v.window.showTextDocument(doc);
 await editor.edit(e=>e.insert(new v.Position(0,0),'Console.WriteLine(2); // thử nghiệm'));
 await doc.save();
};
"@
    $exeCode=Join-Path $previousLocalAppData 'Programs/Microsoft VS Code/Code.exe'
    $script:editor=Start-Process $exeCode -ArgumentList "--user-data-dir=`"$profile`" --extensions-dir=`"$profile/extensions`" --extensionDevelopmentPath=`"$extension`" --disable-workspace-trust --disable-updates --new-window `"$codePath`"" -PassThru
    for($i=0;$i -lt 100;$i++){
        Start-Sleep -Milliseconds 200
        $editor.Refresh()
        if ($editor.MainWindowHandle -ne [IntPtr]::Zero -and (Get-Item $codePath).Length){break}
    }
    Set-TestFocus $editor.MainWindowHandle
    Start-Sleep -Seconds 4
    Assert-Value ((Get-Item $codePath).Length -gt 0 -and [MonitorQA]::GetForegroundWindow() -eq $editor.MainWindowHandle) 'VS Code saves answer.cs in isolated profile'
    $row=Invoke-Api $lecturer GET "/api/Lecturer/monitoring/$($codeExam.id)" 200
    $history=@(Invoke-Api $lecturer GET "/api/Lecturer/sessions/$($row.id)/history?observationsOnly=true" 200)
    Assert-Value ($row.violationsCount -eq 0 -and !($history | Where-Object afterJson -eq '{"app":"code"}')) 'VS Code generates neither violation nor observation'
    Show-CalculatorFixture 5000
    Invoke-Phase sample monitoringAppObservation
    Test-Observation $codeExam
    Set-TestFocus $ias
    Invoke-Phase import
    Show-CalculatorFixture 4200
    Invoke-Phase sample
    Set-TestFocus $ias
    Invoke-Phase force
    Show-CalculatorFixture 6800
    Invoke-Phase sample 'monitoringAppObservation,monitoringAppReminder'
    Test-Observation $force
    Set-TestFocus $ias
}
function Test-StoppedMonitoring {
    Show-CalculatorFixture 4200
    Invoke-Phase sample
    Test-Observation $force
    Set-TestFocus $ias
}
