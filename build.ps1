# Builds UI and server. Output: target\release\rustytouchdeck.exe
# Usage: .\build.ps1            (release)
#        .\build.ps1 -Debug     (with console window and log output)
param([switch]$Debug)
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
} finally { Pop-Location }
