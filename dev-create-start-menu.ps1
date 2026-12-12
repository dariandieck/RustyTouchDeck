# Adds the dev variant to the Start menu as "RustyTouchDeck Dev" (findable via Windows search).
# The shortcut points to target\release\rustytouchdeck-dev.exe, so it always starts the latest local
# build. The installed release has its own "RustyTouchDeck" entry from the MSI.
# Usage: .\dev-create-start-menu.ps1            (create or update)
#        .\dev-create-start-menu.ps1 -Remove
param([switch]$Remove)

$programs = [Environment]::GetFolderPath('Programs')
$link = Join-Path $programs 'RustyTouchDeck Dev.lnk'
$exe = Join-Path $PSScriptRoot 'target\release\rustytouchdeck-dev.exe'
$shell = New-Object -ComObject WScript.Shell

# Entry of older versions of this script, which used the release name.
$legacy = Join-Path $programs 'RustyTouchDeck.lnk'
if ((Test-Path $legacy) -and $shell.CreateShortcut($legacy).TargetPath -like (Join-Path $PSScriptRoot 'target\*')) { Remove-Item $legacy }

if ($Remove) {
    Remove-Item $link -ErrorAction SilentlyContinue
    Write-Host 'Start menu entry removed.'
    return
}

$shortcut = $shell.CreateShortcut($link)
$shortcut.TargetPath = $exe
$shortcut.WorkingDirectory = $PSScriptRoot
$shortcut.Description = 'Tablet stream deck server (dev build)'
$shortcut.Save()
Write-Host "Start menu entry created: $link -> $exe"
