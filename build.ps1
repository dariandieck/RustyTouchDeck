# Builds UI and server. Output: target\release\rustytouchdeck.exe
# Usage: .\build.ps1            (release)
#        .\build.ps1 -Debug     (with console window and log output)
#        .\build.ps1 -Msi       (release plus installer: target\installer\RustyTouchDeck.msi)
# -Msi needs the WiX tool once:
#   dotnet tool install --global wix --version 6.0.2
#   wix extension add -g WixToolset.Firewall.wixext/6.0.2 WixToolset.Util.wixext/6.0.2
param([switch]$Debug, [switch]$Msi)
# No 'Stop': cargo/npm write progress to stderr, failures are detected via $LASTEXITCODE.

Push-Location "$PSScriptRoot\ui"
try {
    if (-not (Test-Path node_modules)) { npm install }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'UI build failed' }
} finally { Pop-Location }

Push-Location $PSScriptRoot
try {
    if ($Debug) { cargo build } else { cargo build --release }
    if ($LASTEXITCODE -ne 0) { throw 'Rust build failed' }

    if ($Msi -and -not $Debug) {
        if (-not (Get-Command wix -ErrorAction SilentlyContinue)) { throw 'WiX not found, see the top of build.ps1' }
        $version = (Select-String -Path Cargo.toml -Pattern '^version = "(.+)"' | Select-Object -First 1).Matches[0].Groups[1].Value
        $out = 'target\installer\RustyTouchDeck.msi'
        wix build installer\RustyTouchDeck.wxs -arch x64 -d "Version=$version" `
            -ext WixToolset.Firewall.wixext -ext WixToolset.Util.wixext -o $out
        if ($LASTEXITCODE -ne 0) { throw 'MSI build failed' }
        Write-Host "Installer: $out ($version)"
    }
} finally { Pop-Location }
