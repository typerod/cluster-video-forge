@echo off
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 serve.py 8765
) else (
  python serve.py 8765
)
pause
