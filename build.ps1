# Builds UI and server. Local builds are the dev variant (own data folder, port 8421).
# Usage: .\build.ps1            (release build of the dev variant: target\release\rustytouchdeck-dev.exe)
#        .\build.ps1 -Debug     (with console window and log output)
#        .\build.ps1 -Msi       (release variant like CI: target\msi\release\rustytouchdeck.exe
#                                and target\installer\RustyTouchDeck.msi)
# -Msi needs the WiX tool once:
#   dotnet tool install --global wix --version 6.0.2
#   wix extension add -g WixToolset.Firewall.wixext/6.0.2 WixToolset.Util.wixext/6.0.2 WixToolset.UI.wixext/6.0.2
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
    if ($Msi) {
        if (-not (Get-Command wix -ErrorAction SilentlyContinue)) { throw 'WiX not found, see the top of build.ps1' }
        # Own target folder, so the release variant never replaces the dev .exe.
        $previous = $env:RTD_RELEASE
        $env:RTD_RELEASE = '1'
        try {
            cargo build --release --target-dir target\msi
            if ($LASTEXITCODE -ne 0) { throw 'Rust build failed' }
        } finally { $env:RTD_RELEASE = $previous }

        $version = (Select-String -Path Cargo.toml -Pattern '^version = "(.+)"' | Select-Object -First 1).Matches[0].Groups[1].Value
        $out = 'target\installer\RustyTouchDeck.msi'
        wix build installer\RustyTouchDeck.wxs -arch x64 -d "Version=$version" -d 'Exe=target\msi\release\rustytouchdeck.exe' `
            -ext WixToolset.Firewall.wixext -ext WixToolset.Util.wixext -ext WixToolset.UI.wixext -o $out
        if ($LASTEXITCODE -ne 0) { throw 'MSI build failed' }
        Write-Host "Installer: $out ($version)"
    } else {
        if ($Debug) { cargo build } else { cargo build --release }
        if ($LASTEXITCODE -ne 0) { throw 'Rust build failed' }
        # Own file name: the MSI closes every running rustytouchdeck.exe (it matches the name only),
        # and cargo can replace its output while the dev server runs.
        if (-not $Debug) { Copy-Item target\release\rustytouchdeck.exe target\release\rustytouchdeck-dev.exe -Force }
    }
} finally { Pop-Location }
