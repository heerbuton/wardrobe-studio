@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在启动私人衣橱后台（仅本机访问 http://127.0.0.1:4180 ）...
start "" http://127.0.0.1:4180
node server.js
pause
