@echo off
cd /d "%~dp0backend"
if not exist .venv\Scripts\python.exe py -3 -m venv .venv
if errorlevel 1 goto failed
.venv\Scripts\python.exe -m pip install -r requirements.txt
if errorlevel 1 goto failed
.venv\Scripts\python.exe profile_editor.py
if errorlevel 1 goto failed
pause
exit /b 0
:failed
echo Command failed. See error above.
pause
exit /b 1
