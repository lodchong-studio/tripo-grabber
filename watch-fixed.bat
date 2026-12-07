@echo off
title Tripo Grabber - auto GLB fixer
cd /d "%~dp0"
node "%~dp0tools\watch-glb.mjs" "%~dp0downloads" --replace
echo.
echo Watcher stopped.
pause
