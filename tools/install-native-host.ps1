param(
    [string]$ExtensionId = ""
)

$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $scriptDir
$hostBat = Join-Path $scriptDir "native-host.bat"
$manifestPath = Join-Path $scriptDir "native-host.json"
$hostName = "com.tripo_grabber.watcher"

$ids = New-Object System.Collections.Generic.HashSet[string]
if ($ExtensionId -match '^[a-p]{32}$') {
    [void]$ids.Add($ExtensionId)
}

$browserRoots = @(
    (Join-Path $env:LOCALAPPDATA "Google\Chrome\User Data"),
    (Join-Path $env:LOCALAPPDATA "Microsoft\Edge\User Data"),
    (Join-Path $env:LOCALAPPDATA "BraveSoftware\Brave-Browser\User Data")
)

foreach ($r in $browserRoots) {
    if (-not (Test-Path $r)) { continue }
    Get-ChildItem -Path $r -Directory -ErrorAction SilentlyContinue | ForEach-Object {
        foreach ($pf in @("Preferences", "Secure Preferences")) {
            $p = Join-Path $_.FullName $pf
            if (-not (Test-Path $p)) { continue }
            try {
                $json = Get-Content -Path $p -Raw -Encoding UTF8 | ConvertFrom-Json
                $settings = $json.extensions.settings
                if ($settings) {
                    foreach ($prop in $settings.PSObject.Properties) {
                        $val = $prop.Value
                        $ep = [string]$val.path
                        $en = [string]$val.manifest.name
                        if (($ep -and $ep -match 'tripo-grabber') -or ($en -eq 'Tripo Grabber')) {
                            if ($prop.Name -match '^[a-p]{32}$') {
                                [void]$ids.Add($prop.Name)
                            }
                        }
                    }
                }
            } catch {}
        }
    }
}

if ($ids.Count -eq 0) {
    Write-Host "Auto-detect did not find Tripo Grabber in Chrome/Edge." -ForegroundColor Yellow
    Write-Host "Open chrome://extensions (or click 'คัดลอก ID' in the extension popup) and paste the ID below:"
    $manual = (Read-Host "Extension ID").Trim()
    if ($manual -notmatch '^[a-p]{32}$') {
        Write-Host "Invalid Extension ID: $manual" -ForegroundColor Red
        exit 1
    }
    [void]$ids.Add($manual)
} else {
    Write-Host ("Found Extension ID(s): " + (($ids | Sort-Object) -join ", ")) -ForegroundColor Green
}

$origins = @($ids | Sort-Object | ForEach-Object { "chrome-extension://$_/" })
$manifest = [ordered]@{
    name            = $hostName
    description     = "Tripo Grabber background GLB/texture watcher controller"
    path            = $hostBat
    type            = "stdio"
    allowed_origins = $origins
}

# Write UTF-8 without BOM (Chrome Native Messaging prefers BOM-free UTF-8 JSON)
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json -Depth 4), $utf8NoBom)

$regPaths = @(
    "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$hostName",
    "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\$hostName",
    "HKCU:\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\$hostName"
)

foreach ($reg in $regPaths) {
    New-Item -Path $reg -Force | Out-Null
    Set-ItemProperty -Path $reg -Name "(default)" -Value $manifestPath
}

Write-Host ""
Write-Host "DONE! Reload Tripo Grabber in chrome://extensions, then click 'เปิด Watcher' in the popup." -ForegroundColor Green
Write-Host "Manifest: $manifestPath"
