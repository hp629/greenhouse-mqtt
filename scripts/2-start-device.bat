@echo off
chcp 65001 >nul
cd /d "%~dp0..\device"
python simulator.py
pause
