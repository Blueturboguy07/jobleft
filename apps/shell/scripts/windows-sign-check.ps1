# After a code-signed build (apps/shell/scripts/windows-sign-setup.ps1) and the silent install of the smoke test:
# the installer, the installed jobleft.exe and its uninstaller must carry a valid Authenticode signature. The Node
# runtime (node.exe) keeps the Node.js signature; it is shown, and it must be valid too. Exits 1 on any failure.
# Usage: windows-sign-check.ps1 -Installer <jobleft_<version>_x64-setup.exe> [-InstallDir <folder>]
param(
  [Parameter(Mandatory = $true)][string]$Installer,
  [string]$InstallDir = (Join-Path $env:LOCALAPPDATA 'jobleft')
)
$ErrorActionPreference = 'Stop'
$files = @($Installer) + @('jobleft.exe', 'uninstall.exe', 'node.exe' | ForEach-Object { Join-Path $InstallDir $_ })
$bad = @()
foreach ($f in $files) {
  if (-not (Test-Path $f)) { $bad += "$f is missing"; continue }
  $s = Get-AuthenticodeSignature -FilePath $f
  "$($s.Status)  $(Split-Path $f -Leaf)  signer: $($s.SignerCertificate.Subject)  timestamped: $([bool]$s.TimeStamperCertificate)"
  if ($s.Status -ne 'Valid') { $bad += "$(Split-Path $f -Leaf): $($s.Status) $($s.StatusMessage)" }
}
if ($bad.Count -gt 0) { throw "code signing check failed: $($bad -join '; ')" }
'Code signing: the installer, jobleft.exe, the uninstaller and node.exe carry valid Authenticode signatures.'
