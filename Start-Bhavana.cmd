@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
    py -3.11 -m venv .venv || py -3.12 -m venv .venv || python -m venv .venv
    if errorlevel 1 goto fail
)
if not exist ".env" (
    copy /-Y .env.example .env
    echo For GPT and voice enter your server API key. Public mode needs no access code. Save and close Notepad.
    echo Leave them blank for free MiniLM only.
    start /wait notepad.exe .env
)
if not exist ".venv\bhavana2.ready" (
    ".venv\Scripts\python.exe" -m pip install -r requirements.txt
    if errorlevel 1 goto fail
    echo installed > ".venv\bhavana2.ready"
)
echo Open http://127.0.0.1:8000 in your browser when the server starts.
".venv\Scripts\python.exe" -m uvicorn main:app --host 127.0.0.1 --port 8000
if errorlevel 1 goto fail
exit /b 0
:fail
echo Check Python 3.11 or 3.12 and the error above. Close any previous server on port 8000.
pause
exit /b 1
