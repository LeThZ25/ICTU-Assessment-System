@echo off
title [MODULE 2] ICTU Student Safe Exam Client (Desktop .EXE)
cd /d "%~dp0student_desktop_app"
echo ========================================================
echo  KHOI DONG MODULE 2: UNG DUNG THI SINH VIEN (.EXE)
echo ========================================================
if "%~1"=="--azure" (
    dotnet run
) else (
    dotnet run -- --local-qa http://127.0.0.1:5000
)
pause

