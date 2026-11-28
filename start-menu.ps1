# Adds RustyTouchDeck to the Start menu (findable via Windows search). The shortcut points
# to target\release\rustytouchdeck.exe, so it always starts the latest release build.
# Usage: .\start-menu.ps1            (create or update)
#        .\start-menu.ps1 -Remove
param([switch]$Remove)

$link = Join-Path ([Environment]::GetFolderPath('Programs')) 'RustyTouchDeck.lnk'
if ($Remove) {
    Remove-Item $link -ErrorAction SilentlyContinue
    Write-Host 'Start menu entry removed.'
    return
}

$exe = Join-Path $PSScriptRoot 'target\release\rustytouchdeck.exe'
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
$shortcut.TargetPath = $exe
$shortcut.WorkingDirectory = $PSScriptRoot
$shortcut.Description = 'Tablet stream deck server'
$shortcut.Save()
Write-Host "Start menu entry created: $link -> $exe"
