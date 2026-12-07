@echo off
cd /d "%~dp0"
node "%~dp0tools\watch-glb.mjs" "%~dp0downloads" --replace
