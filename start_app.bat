@echo off
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"

rem ==============================================================
rem  MediaTube / image library quick launcher
rem    start_app.bat            foreground (logs visible; close window = stop)
rem    start_app.bat /hidden    background (no window; log: logs\dev-autostart.log)
rem    start_app.bat /nobrowser do not open the browser (combine with /hidden)
rem  Opens http://localhost:5173 once the frontend port is ready.
rem  NOTE: keep this file ASCII-only. Chinese text in a .bat is parsed by
rem  cmd with the OEM codepage and can break lines (known cmd parsing bug),
rem  so all messages here are English on purpose.
rem ==============================================================

set "APP_URL=http://localhost:5173"
set "API_URL=http://localhost:3002"
set "HIDDEN=0"
set "OPEN_BROWSER=1"
for %%A in (%*) do (
  if /I "%%~A"=="/hidden" set "HIDDEN=1"
  if /I "%%~A"=="/nobrowser" set "OPEN_BROWSER=0"
)

title MediaTube - image library
echo ============================================================
echo   MediaTube / image library  -  quick launcher
echo ============================================================

rem ---------- make ffmpeg/ffprobe reachable (thumbnails / transcode) ----------
where ffmpeg >nul 2>&1
if errorlevel 1 if exist "C:\Program Files (x86)\ffmpeg\bin\ffmpeg.exe" set "PATH=C:\Program Files (x86)\ffmpeg\bin;%PATH%"

rem ---------- already running? just open the browser ----------
netstat -ano | findstr "LISTENING" | findstr /C:":5173 " >nul 2>&1
if not errorlevel 1 (
  echo [i] MediaTube is already running: %APP_URL%
  if "%OPEN_BROWSER%"=="1" start "" "%APP_URL%"
  ping -n 3 127.0.0.1 >nul 2>&1
  exit /b 0
)

rem ---------- Node.js ----------
where node >nul 2>&1
if errorlevel 1 (
  echo [x] Node.js not found. Please install Node.js 20+ and add it to PATH.
  pause
  exit /b 1
)

rem ---------- dependencies (install only once) ----------
if not exist "node_modules\vite\bin\vite.js" (
  echo [*] First run: installing dependencies once, this may take a while...
  call npm install
  if errorlevel 1 (
    echo [x] npm install failed. Check your network and try again.
    pause
    exit /b 1
  )
)

if "%HIDDEN%"=="1" goto hidden

echo [i] Starting backend %API_URL% + frontend %APP_URL%
echo     Close this window to stop. First start scans the media folders, please wait.
echo.
if "%OPEN_BROWSER%"=="1" start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 120;$i++){try{$c=New-Object Net.Sockets.TcpClient;$c.Connect('localhost',5173);$c.Close();Start-Process '%APP_URL%';break}catch{Start-Sleep -Milliseconds 500}}"
call npm run dev
echo.
echo [i] MediaTube stopped.
pause
exit /b 0

:hidden
echo [i] Starting in background (no window), log: logs\dev-autostart.log
start "" wscript.exe "%~dp0start-hidden.vbs"
if not "%OPEN_BROWSER%"=="1" (
  echo [i] Background start submitted: %APP_URL%
  ping -n 4 127.0.0.1 >nul 2>&1
  exit /b 0
)
echo [i] Waiting for the frontend, then opening the browser...
powershell -NoProfile -Command "for($i=0;$i -lt 120;$i++){try{$c=New-Object Net.Sockets.TcpClient;$c.Connect('localhost',5173);$c.Close();Start-Process '%APP_URL%';exit 0}catch{Start-Sleep -Milliseconds 500}}; exit 1"
if errorlevel 1 (
  echo [!] Timeout waiting for the frontend. See logs\dev-autostart.log
  pause
  exit /b 1
)
echo [i] MediaTube is running: %APP_URL%
ping -n 3 127.0.0.1 >nul 2>&1
exit /b 0
