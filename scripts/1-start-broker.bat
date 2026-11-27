@echo off
chcp 65001 >nul
set BROKER="C:\Program Files\mosquitto\mosquitto.exe"
set CONF="%~dp0..\mosquitto\mosquitto.conf"
if not exist %BROKER% (
    echo 未找到 C:\Program Files\mosquitto\mosquitto.exe
    echo 请先安装 Mosquitto，或修改本脚本中的路径。
    pause
    exit /b
)
%BROKER% -c %CONF% -v
pause
