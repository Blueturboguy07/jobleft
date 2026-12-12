# Windows code signing (Authenticode) with Azure Artifact Signing, for the CI jobs that build the installer
# (.github/workflows/publik-build.yml and windows.yml). The secret names are the ones of Iris's release workflow
# (.github/workflows/iris-release.yml in Blueturboguy07/iris), and so is the tool (trusted-signing-cli):
#   AZURE_CLIENT_ID, AZURE_CLIENT_SECRET, AZURE_TENANT_ID   the Azure app registration that may sign
#   AZURE_SIGNING_ENDPOINT                                  e.g. https://wus2.codesigning.azure.net
#   AZURE_SIGNING_ACCOUNT, AZURE_SIGNING_PROFILE            the Artifact Signing account and its certificate profile
#
# Without all six in the environment: says why, writes nothing, exits 0. The build is then the same as before (not
# code-signed).
# With all six: installs trusted-signing-cli, writes a Tauri config that sets bundle.windows.signCommand, and writes its
# path as the step output "config". `tauri build --config <that file>` then signs jobleft.exe, the NSIS uninstaller
# and plugins, every bundled .exe/.dll without a signature, and last the installer. It writes the updater signature
# (<installer>.sig) only after that, so the .sig covers the signed installer.
$ErrorActionPreference = 'Stop'
$names = 'AZURE_CLIENT_ID', 'AZURE_CLIENT_SECRET', 'AZURE_TENANT_ID', 'AZURE_SIGNING_ENDPOINT', 'AZURE_SIGNING_ACCOUNT', 'AZURE_SIGNING_PROFILE'
$missing = @($names | Where-Object { -not [Environment]::GetEnvironmentVariable($_) })
if ($missing.Count -eq $names.Count) {
  'Code signing: off. There are no AZURE_* secrets, so the installer is built as before and is not code-signed.'
  exit 0
}
if ($missing.Count -gt 0) {
  "::warning::Code signing: off. Some Azure signing secrets are missing ($($missing -join ', ')), so the installer is not code-signed."
  exit 0
}
$tool = 'trusted-signing-cli'
$version = '0.11.0'
cargo install $tool --version $version --locked
if ($LASTEXITCODE -ne 0) { throw "could not install $tool $version" }
$cfg = Join-Path $env:RUNNER_TEMP 'windows-sign.conf.json'
$sign = @{ cmd = $tool; args = @('-e', $env:AZURE_SIGNING_ENDPOINT, '-a', $env:AZURE_SIGNING_ACCOUNT, '-c', $env:AZURE_SIGNING_PROFILE, '-d', 'jobleft', '%1') }
@{ bundle = @{ windows = @{ signCommand = $sign } } } | ConvertTo-Json -Depth 6 | Set-Content -Path $cfg -Encoding utf8
"config=$cfg" | Out-File -FilePath $env:GITHUB_OUTPUT -Append -Encoding utf8
"Code signing: on (Azure Artifact Signing with $tool $version). tauri build signs with the config $cfg."
