@echo off
echo ============================================================
echo DONG GOI UNG DUNG SINH VIEN (IAS - STUDENT DESKTOP APP)
echo ============================================================
dotnet publish "%~dp0student_desktop_app\student_desktop_app.csproj" -c Release -r win-x64 --self-contained true -o "%~dp0publish_student_app"
if %ERRORLEVEL% NEQ 0 (
    echo [LOI] Dong goi that bai!
    pause
    exit /b %ERRORLEVEL%
)
echo.
echo [THANH CONG] Da dong goi xong tai thu muc: %~dp0publish_student_app
echo File chay: %~dp0publish_student_app\student_desktop_app.exe
pause
