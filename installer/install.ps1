& {
    $ErrorActionPreference = 'Stop'
    # Windows PowerShell 5.1 downloads very slowly while drawing the progress bar.
    $ProgressPreference = 'SilentlyContinue'

    $url = 'https://github.com/dariandieck/RustyTouchDeck/releases/latest/download/RustyTouchDeck.msi'
    $msi = Join-Path $env:TEMP 'RustyTouchDeck.msi'

    Write-Host 'Downloading RustyTouchDeck ...'
    Invoke-WebRequest $url -OutFile $msi -UseBasicParsing

    # Releases are not signed yet; once they are, this becomes a hard check.
    $signature = Get-AuthenticodeSignature $msi
    if ($signature.Status -ne 'Valid') { Write-Warning "Installer is not signed ($($signature.Status))." }

    Write-Host 'Installing (Windows asks for administrator rights) ...'
    $process = Start-Process msiexec.exe -ArgumentList '/i', "`"$msi`"", '/passive' -Wait -PassThru
    Remove-Item $msi -ErrorAction SilentlyContinue

    switch ($process.ExitCode) {
        { $_ -in 0, 3010 } { Write-Host 'RustyTouchDeck is installed and running (tray icon).' -ForegroundColor Green }
        1602 { Write-Warning 'Installation cancelled.' }
        default { throw "Installation failed (msiexec exit code $_)." }
    }
}
