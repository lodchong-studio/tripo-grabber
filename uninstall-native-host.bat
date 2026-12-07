@echo off
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$hostName = 'com.tripo_grabber.watcher'; " ^
  "foreach ($reg in @(" ^
  "  'HKCU:\Software\Google\Chrome\NativeMessagingHosts\' + $hostName," ^
  "  'HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\' + $hostName," ^
  "  'HKCU:\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\' + $hostName" ^
  ")) { if (Test-Path $reg) { Remove-Item -Path $reg -Recurse -Force } } " ^
  "Write-Host 'Native host unregistered.' -ForegroundColor Green"
if exist "%~dp0tools\native-host.json" del /q "%~dp0tools\native-host.json"
echo.
pause
