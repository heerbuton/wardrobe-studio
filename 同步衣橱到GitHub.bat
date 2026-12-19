@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ==================================================
echo   私人衣橱 -^> GitHub 一键脱敏同步
echo ==================================================
echo.
node scripts\sync-github.js %*
echo.
if %ERRORLEVEL% NEQ 0 (
  echo [失败] 同步未完成，请查看上方提示。
) else (
  echo [完成] 已安全同步到 GitHub。
)
echo.
pause
