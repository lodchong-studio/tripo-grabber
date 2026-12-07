@echo off
setlocal
cd /d "%~dp0"

if not exist "%~dp0fetchr\target\release\fetchr.exe" (
  echo.
  echo ERROR: fetchr.exe not found at:
  echo   %~dp0fetchr\target\release\fetchr.exe
  echo Build it with: cd fetchr  then  cargo build --release
  echo.
  pause
  exit /b 1
)

start "" "%~dp0fetchr\target\release\fetchr.exe"
