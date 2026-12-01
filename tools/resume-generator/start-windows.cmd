@echo off
cd /d "%~dp0backend"
if not exist .venv\Scripts\python.exe py -3 -m venv .venv
if errorlevel 1 goto failed
.venv\Scripts\python.exe -m pip install -r requirements.txt
if errorlevel 1 goto failed
.venv\Scripts\python.exe -m playwright install chromium
if errorlevel 1 goto failed
set "RGHS_AI_MODE=chatgpt"
if not defined OPENAI_MODEL set "OPENAI_MODEL=gpt-6.2-sol"
set "RGHS_MONITOR=1"
.venv\Scripts\python.exe server.py
if errorlevel 1 goto failed
exit /b 0
:failed
echo Backend startup failed. See error above.
pause
exit /b 1
