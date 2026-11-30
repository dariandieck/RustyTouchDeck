# Rebuilds UI + server and restarts the running instance, so changes show up on the tablet.
# Usage: .\restart.ps1   (or in VS Code: Ctrl+Shift+B)
# Afterwards reload the page on the tablet.
# -FromTray: started by the tray menu in its own window; keeps it open long enough to read.
param([switch]$FromTray)

$exe = Join-Path $PSScriptRoot 'target\release\rustytouchdeck.exe'

# The running server locks the .exe, so cargo can't replace it.
$running = Get-Process rustytouchdeck -ErrorAction SilentlyContinue
if ($running) {
    Write-Host 'Stopping running server ...'
    $running | Stop-Process -Force
    $running | Wait-Process -Timeout 10 -ErrorAction SilentlyContinue
}

$ok = $true
try {
    & (Join-Path $PSScriptRoot 'build.ps1')
} catch {
    $ok = $false
    Write-Host "`nBUILD FAILED: $_" -ForegroundColor Red
}

# On a compile error cargo leaves the old .exe untouched, so the tablet keeps working with it.
if (Test-Path $exe) {
    # Started through explorer.exe, so a packaged parent app (e.g. an AI desktop app) can't
    # redirect the server's %APPDATA% writes into its own package folder.
    Start-Process -FilePath explorer.exe -ArgumentList "`"$exe`""
    if ($ok) {
        Write-Host "`nServer restarted with the new build. Reload the page on the tablet." -ForegroundColor Green
    } else {
        Write-Host 'Old server started again.' -ForegroundColor Yellow
    }
} else {
    Write-Host 'No .exe found, server not started.' -ForegroundColor Red
}

if ($FromTray) {
    if ($ok) { Start-Sleep -Seconds 3 } else { Read-Host 'Press Enter to close' | Out-Null }
}
if (-not $ok) { exit 1 }
