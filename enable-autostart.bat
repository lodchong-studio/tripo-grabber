@echo off
setlocal
set "DST=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\TripoGrabberFix.vbs"
copy /Y "%~dp0watch-fixed-hidden.vbs" "%DST%" >nul
if errorlevel 1 (
  echo Failed to install autostart.
) else (
  echo Autostart ENABLED.
  echo It will start silently at every login: %DST%
  echo To stop it now, run stop-watcher.bat
)
echo.
pause
