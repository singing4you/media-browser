@echo off
rem MediaTube one-click launcher: backend (:3002) + frontend (Vite)
rem Double-click to start; close this window to stop.
cd /d %~dp0
title MediaTube - npm run dev (close window to stop)
npm run dev
pause
