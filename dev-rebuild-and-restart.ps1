# Rebuilds UI + server and restarts the running instance, so changes show up on the tablet.
# Usage: .\dev-rebuild-and-restart.ps1   (or in VS Code: Ctrl+Shift+B)
# Afterwards reload the page on the tablet.

$exe = Join-Path $PSScriptRoot 'target\release\rustytouchdeck-dev.exe'
# Older builds ran cargo's output directly.
$old = Join-Path $PSScriptRoot 'target\release\rustytouchdeck.exe'

# The running server locks its .exe, so build.ps1 can't replace it. Only this build, not an
# installed release.
$running = Get-Process rustytouchdeck, rustytouchdeck-dev -ErrorAction SilentlyContinue | Where-Object { $_.Path -in $exe, $old }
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

# On a compile error the old .exe stays, so the tablet keeps working with it.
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

if (-not $ok) { exit 1 }
