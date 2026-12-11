@echo off
setlocal
cd /d "%~dp0"

REM Advanced Rag - start every service on Windows in separate windows.
REM See the Windows quick start in README.md for first-time setup.

if not exist ".venv\Scripts\python.exe" (
  echo Project Python environment not found. Follow the Windows quick start in README.md.
  pause
  exit /b 1
)

set "OLLAMA_EXE=ollama.exe"
where ollama.exe >nul 2>nul
if errorlevel 1 (
  if exist "%LOCALAPPDATA%\Programs\Ollama\ollama.exe" (
    set "OLLAMA_EXE=%LOCALAPPDATA%\Programs\Ollama\ollama.exe"
  ) else (
    echo Ollama was not found. Install it with: winget install --exact --id Ollama.Ollama
    pause
    exit /b 1
  )
)

REM Make standard OCR installations available to the API and its worker.
where tesseract.exe >nul 2>nul
if errorlevel 1 (
  if exist "%ProgramFiles%\Tesseract-OCR\tesseract.exe" (
    set "PATH=%PATH%;%ProgramFiles%\Tesseract-OCR"
  ) else if exist "%LOCALAPPDATA%\Programs\Tesseract-OCR\tesseract.exe" (
    set "PATH=%PATH%;%LOCALAPPDATA%\Programs\Tesseract-OCR"
  )
)

REM Reuse the model server if it is already listening. Model tags come from .env.
"%OLLAMA_EXE%" list >nul 2>nul
if errorlevel 1 start "Ollama" /min "%OLLAMA_EXE%" serve

start "Advanced Rag API" cmd /k ".venv\Scripts\python.exe -m uvicorn omnirag.main:app --host 127.0.0.1 --port 8000"
start "Advanced Rag worker" cmd /k ".venv\Scripts\python.exe -m omnirag.worker"
start "Advanced Rag frontend" cmd /k "npm.cmd --prefix frontend run dev"

echo.
echo Advanced Rag is starting:
echo   UI        http://127.0.0.1:5173
echo   API       http://127.0.0.1:8000  (docs at /docs)
echo   Ollama    http://127.0.0.1:11434  (model settings in .env)
echo.
echo Close the service windows to stop the app.
pause
