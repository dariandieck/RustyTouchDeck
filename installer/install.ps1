& {
    $ErrorActionPreference = 'Stop'

    $url = 'https://github.com/dariandieck/RustyTouchDeck/releases/latest/download/RustyTouchDeck.msi'
    $msi = Join-Path $env:TEMP 'RustyTouchDeck.msi'

    # curl.exe (part of Windows since 10 1803) instead of Invoke-WebRequest: Windows PowerShell 5.1
    # reports GitHub's 404 as "connection closed unexpectedly" and downloads slowly.
    Write-Host 'Downloading RustyTouchDeck ...'
    $curlError = & "$env:SystemRoot\System32\curl.exe" --fail --location --silent --show-error --output $msi $url 2>&1
    if ($LASTEXITCODE -ne 0) { throw "Download failed: $curlError`n$url" }

    # Releases are not signed yet; once they are, this becomes a hard check.
    $signature = Get-AuthenticodeSignature $msi
    if ($signature.Status -ne 'Valid') { Write-Warning "Installer is not signed ($($signature.Status))." }

    Write-Host 'Installing (Windows asks for administrator rights) ...'
    $process = Start-Process msiexec.exe -ArgumentList '/i', "`"$msi`"", '/passive' -Wait -PassThru
    Remove-Item $msi -ErrorAction SilentlyContinue

    switch ($process.ExitCode) {
        { $_ -in 0, 3010 } {
            Write-Host 'RustyTouchDeck is installed and running (tray icon).' -ForegroundColor Green
            # /passive skips the finish page with its "open" boxes.
            Write-Host "Set up phones and tablets: $env:ProgramFiles\RustyTouchDeck\GUIDE.md"
        }
        1602 { Write-Warning 'Installation cancelled.' }
        default { throw "Installation failed (msiexec exit code $_)." }
    }
}
