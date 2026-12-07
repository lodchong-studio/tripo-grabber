@echo off
setlocal
set "DST=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\TripoGrabberFix.vbs"
if exist "%DST%" del /q "%DST%"
echo Autostart DISABLED.
echo.
pause
