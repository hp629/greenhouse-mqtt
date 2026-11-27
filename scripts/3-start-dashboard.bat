@echo off
chcp 65001 >nul
cd /d "%~dp0..\dashboard"
start "dashboard-server" cmd /k python -m http.server 8000
timeout /t 2 >nul
start "" http://localhost:8000
