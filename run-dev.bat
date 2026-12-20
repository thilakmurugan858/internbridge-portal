@echo off
title InternBridge Dev Starter
echo ========================================================
echo   Starting InternBridge (Backend + Frontend)
echo ========================================================
echo [1/2] Launching Backend API on http://localhost:5000 ...
start "InternBridge Backend (Port 5000)" cmd /k "cd /d \"%~dp0backend\" && npm run dev"

echo [2/2] Launching Frontend Web on http://localhost:3000 ...
start "InternBridge Frontend (Port 3000)" cmd /k "cd /d \"%~dp0frontend\" && npm run dev"

echo.
echo Both servers have been launched in separate terminal windows!
echo Once frontend compiles, open: http://localhost:3000
echo ========================================================
pause
