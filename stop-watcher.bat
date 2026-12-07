@echo off
setlocal
set "PIDFILE=%~dp0tools\watch.pid"
if not exist "%PIDFILE%" (
  echo No watcher PID file found - watcher is probably not running.
  echo.
  pause
  exit /b 0
)
set /p WPID=<"%PIDFILE%"
echo Stopping watcher PID %WPID% ...
taskkill /F /PID %WPID% >nul 2>&1
del /q "%PIDFILE%" >nul 2>&1
echo Done.
echo.
pause
