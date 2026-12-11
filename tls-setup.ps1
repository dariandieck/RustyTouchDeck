# Creates the HTTPS certificate with mkcert and puts it into the data folder.
# Prerequisite (once): winget install FiloSottile.mkcert
# Usage: .\tls-setup.ps1              (certificate for this PC's LAN addresses and name)
#        .\tls-setup.ps1 -TrustOnThisPC  (also trust the CA in Windows, for browsers on this PC)
#        .\tls-setup.ps1 -Dev            (for the local dev build: folder RustyTouchDeck-dev, port 8421)
# Run again when the PC's IP address changes. Then restart the server.
param([switch]$TrustOnThisPC, [switch]$Dev)
$ErrorActionPreference = 'Stop'

if (-not (Get-Command mkcert -ErrorAction SilentlyContinue)) {
    Write-Host 'mkcert not found. Install it first:  winget install FiloSottile.mkcert' -ForegroundColor Red
    Write-Host 'Then open a new PowerShell window and run this script again.'
    exit 1
}

$dataDir = if ($env:RTD_DATA_DIR) { $env:RTD_DATA_DIR } else { Join-Path $env:APPDATA $(if ($Dev) { 'RustyTouchDeck-dev' } else { 'RustyTouchDeck' }) }
$port = if ($Dev) { 8421 } else { 8420 }
New-Item -ItemType Directory -Force $dataDir | Out-Null

# All IPv4 addresses of connected adapters (no loopback, no link-local), plus the PC name.
$ips = Get-NetIPAddress -AddressFamily IPv4 |
    Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
    Select-Object -ExpandProperty IPAddress
$name = $env:COMPUTERNAME.ToLower()
$names = @($ips) + @($name, "$name.local", 'localhost', '127.0.0.1')

if ($TrustOnThisPC) { mkcert -install }

# mkcert creates its local CA on first use; the CA key never leaves its folder.
mkcert -cert-file (Join-Path $dataDir 'cert.pem') -key-file (Join-Path $dataDir 'key.pem') @names
if ($LASTEXITCODE -ne 0) { throw 'mkcert failed' }

# Only the public root certificate goes to the data folder; the server offers it at /rootCA.crt.
Copy-Item (Join-Path (mkcert -CAROOT) 'rootCA.pem') (Join-Path $dataDir 'rootCA.pem') -Force

$ip = $ips | Select-Object -First 1
Write-Host "`nCertificate created for: $($names -join ', ')" -ForegroundColor Green
Write-Host @"

Next steps:
 1. Restart the server (.\rebuild_restart.ps1, or tray icon -> Quit and start it again).
 2. On the iPhone/iPad, open in Safari:  https://${ip}:${port}/rootCA.crt
    (Safari warns about the connection: Show Details -> visit this website.)
    Allow the download of the configuration profile.
 3. Settings -> General -> VPN & Device Management -> install the profile.
 4. Settings -> General -> About -> Certificate Trust Settings -> enable RustyTouchDeck / mkcert.
 5. Open https://${ip}:${port} and add it to the home screen again (the old http:// one no longer works).
"@
