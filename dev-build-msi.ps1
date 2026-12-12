# Builds the installer locally like CI does: release variant + target\installer\RustyTouchDeck.msi.
# Installs what is missing first (after asking): .NET SDK (winget) and the WiX tool with its
# extensions, pinned to WIX_VERSION from the workflow so local and CI builds match.
# Usage: .\dev-build-msi.ps1            (build only)
#        .\dev-build-msi.ps1 -Install   (build, then run the installer with its pages; log in target\installer\install.log)
# The MSI replaces an installed release. The dev server keeps running: it is rustytouchdeck-dev.exe,
# and the MSI only closes rustytouchdeck.exe.
param([switch]$Install)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$wixVersion = (Select-String -Path .github\workflows\build.yml -Pattern '^\s*WIX_VERSION:\s*(\S+)').Matches[0].Groups[1].Value
$extensions = 'WixToolset.Firewall.wixext', 'WixToolset.Util.wixext', 'WixToolset.UI.wixext'

function Confirm-Step([string]$question) {
    (Read-Host "$question [y/N]") -match '^(y|yes|j|ja)$'
}

# .NET SDK: the WiX tool is a dotnet tool. Runtimes alone (often preinstalled) are not enough.
$sdks = if (Get-Command dotnet -ErrorAction SilentlyContinue) { dotnet --list-sdks } else { @() }
if (-not $sdks) {
    if (-not (Confirm-Step 'The .NET SDK is missing. Install it now with winget (Microsoft.DotNet.SDK.10)?')) { exit 1 }
    winget install --id Microsoft.DotNet.SDK.10 --exact --accept-source-agreements --accept-package-agreements
    if ($LASTEXITCODE -ne 0) { throw '.NET SDK installation failed' }
    $env:PATH = "$env:ProgramFiles\dotnet;$env:PATH"
}

# Global dotnet tools live here; a new install isn't in this window's PATH yet.
$tools = Join-Path $env:USERPROFILE '.dotnet\tools'
if ($env:PATH -notlike "*$tools*") { $env:PATH = "$tools;$env:PATH" }

$installed = dotnet tool list --global | Select-String -Pattern '^wix\s+(\S+)'
if (-not $installed) {
    Write-Host "Installing WiX $wixVersion ..."
    dotnet tool install --global wix --version $wixVersion
} elseif ($installed.Matches[0].Groups[1].Value -ne $wixVersion) {
    Write-Host "Switching WiX to $wixVersion (as in CI) ..."
    dotnet tool update --global wix --version $wixVersion --allow-downgrade
}
if ($LASTEXITCODE -ne 0) { throw 'WiX installation failed' }

# Adding one that is already there only prints a message; a missing one makes the build fail below.
$present = wix extension list --global | Out-String
foreach ($ext in $extensions) {
    if ($present -notmatch [regex]::Escape("$ext $wixVersion")) { wix extension add --global "$ext/$wixVersion" }
}

# build.ps1 checks exit codes itself; 'Stop' would end it on cargo's progress output on stderr.
$ErrorActionPreference = 'Continue'
& .\build.ps1 -Msi
if (-not $?) { exit 1 }
$msi = Resolve-Path target\installer\RustyTouchDeck.msi
Write-Host "`nInstaller: $msi" -ForegroundColor Green

if ($Install) {
    # Verbose log next to the MSI, to find the cause when it fails (e.g. error 1603).
    $log = Join-Path (Split-Path $msi) 'install.log'
    $process = Start-Process msiexec.exe -ArgumentList '/i', "`"$msi`"", '/l*v', "`"$log`"" -Wait -PassThru
    $color = if ($process.ExitCode -in 0, 3010) { 'Green' } else { 'Red' }
    Write-Host "msiexec exit code $($process.ExitCode), log: $log" -ForegroundColor $color
}
