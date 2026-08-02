cm@echo off
cd /d "%~dp0"
echo ========================================
echo  Media Browser - Starting Application
echo ========================================

:: ---------- Kill existing process on port 3002 ----------
echo.
echo [*] Checking port 3002...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3002 "') do (
  if not "%%a"=="" (
    echo [+] Killing process %%a on port 3002...
    taskkill /f /pid %%a >nul 2>&1
  )
)
timeout /t 1 /nobreak >nul

:: ---------- Node.js Backend ----------
echo.
echo [1/2] Starting Node.js backend server...
cd /d "%~dp0"

:: Install dependencies if needed
call npm install --silent 2>nul

:: Start backend server in a new window (port 3001)
start cmd /k "title Backend Server && node server/index.js"

timeout /t 4 /nobreak >nul

:: ---------- Vue Frontend ----------
echo.
echo [2/2] Starting Vue frontend...
cd /d "%~dp0vue-vite-app"

:: Install dependencies if needed
call npm install --silent 2>nul

:: Start frontend dev server in a new window (port 5173)
start cmd /k "title Frontend && npm run dev"

echo.
echo ========================================
echo  Application started successfully!
echo  Backend:  http://localhost:3002
echo  Frontend: http://localhost:5173
echo ========================================
echo.
pause
