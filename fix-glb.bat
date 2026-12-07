@echo off
setlocal
cd /d "%~dp0"

if "%~1"=="" (
  echo.
  echo   Drag one or more .glb files onto this file to unpack meshopt/draco.
  echo   It writes a *_fixed.glb NEXT TO each original file.
  echo.
  pause
  exit /b 1
)

echo.
node "%~dp0tools\fix-glb.mjs" %*
echo.
if errorlevel 1 (
  echo Some files failed - see the messages above.
) else (
  echo ============================================================
  echo  DONE. Open the *_fixed.glb file in Blender - NOT the original.
  echo ============================================================
)
echo.
pause
