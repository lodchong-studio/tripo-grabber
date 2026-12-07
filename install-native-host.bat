@echo off
setlocal
echo.
echo ============================================================
echo   Tripo Grabber - Setup Watcher Button for Chrome / Edge
echo ============================================================
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\install-native-host.ps1" %*
echo.
pause
