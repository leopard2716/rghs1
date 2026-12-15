@echo off
cd /d "%~dp0backend"
if not exist .venv\Scripts\python.exe py -3 -m venv .venv
if errorlevel 1 goto failed
.venv\Scripts\python.exe -m pip install -r requirements.txt
if errorlevel 1 goto failed
.venv\Scripts\python.exe -m playwright install chromium
if errorlevel 1 goto failed
if not defined RGHS_REMOTE_HOST goto missing
if not defined OPENAI_API_KEY goto missing
if not defined OPENAI_MODEL goto missing
set "RGHS_AI_MODE=api"
set "RGHS_PORT=8765"
.venv\Scripts\python.exe server.py
if errorlevel 1 goto failed
exit /b 0
:missing
echo Set RGHS_REMOTE_HOST, OPENAI_API_KEY and OPENAI_MODEL first.
:failed
echo Backend startup failed. See error above.
pause
exit /b 1
