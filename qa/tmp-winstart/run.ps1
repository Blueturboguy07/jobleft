$ErrorActionPreference = 'Continue'
$out = "$env:GITHUB_WORKSPACE\out"; New-Item -ItemType Directory -Force $out | Out-Null
$results = [System.Collections.ArrayList]@()
$env:DO_NOT_TRACK = '1'; $env:PUBLIK_NO_AUTO_UPDATE = '1'
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9222'
$real = @{ A = $env:APPDATA; L = $env:LOCALAPPDATA; U = $env:USERPROFILE }
$setup = (Get-ChildItem setup -Filter '*-setup.exe').FullName
function Standin-On { $env:PUBLIK_ORIGIN = 'http://127.0.0.1:47990'; $env:JOBLEFT_PUBLIK_BASE_URL = 'http://127.0.0.1:47990/api/v1' }
$standin = Start-Process node -ArgumentList 'qa/bin/publik-standin.mjs','47990' -PassThru -WindowStyle Hidden
Start-Sleep 3
function Stop-All {
  Get-Process jobleft -ErrorAction SilentlyContinue | Stop-Process -Force
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ExecutablePath -like '*\jobleft\node.exe' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  Get-Process msedgewebview2 -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep 3
}
function Nodes { @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ExecutablePath -like '*\jobleft\node.exe' }) }
function Screen($name) {
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  [System.Drawing.Graphics]::FromImage($bmp).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
  $bmp.Save("$out\$name.png")
}
# Starts the app and measures: run file of this start, health, window.
function Start-App($name, $exe, $waitS = 90) {
  $data = "$env:APPDATA\jobleft"
  Remove-Item "$data\run\shell.json" -ErrorAction SilentlyContinue
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $p = Start-Process $exe -PassThru
  $health = $null; $window = $null
  while ($sw.Elapsed.TotalSeconds -lt $waitS -and -not $window) {
    Start-Sleep -Milliseconds 300
    $j = Get-Content "$data\run\server.json" -Raw -ErrorAction SilentlyContinue | ConvertFrom-Json
    if ($j -and -not $health) { try { if ((Invoke-RestMethod "http://127.0.0.1:$($j.port)/api/v1/health" -TimeoutSec 2).app -eq 'jobleft') { $health = [math]::Round($sw.Elapsed.TotalSeconds,1) } } catch {} }
    if (Test-Path "$data\run\shell.json") { $window = [math]::Round($sw.Elapsed.TotalSeconds,1) }
    $t = (node qa/tmp-winstart/page.mjs | ConvertFrom-Json)
    if ($t.origin -eq 'http://tauri.localhost') { break }
  }
  Start-Sleep 6
  $page = node qa/tmp-winstart/page.mjs | ConvertFrom-Json
  Screen $name
  $j = Get-Content "$data\run\server.json" -Raw -ErrorAction SilentlyContinue | ConvertFrom-Json
  return @{ p = $p; j = $j; health = $health; window = $window; page = $page }
}
function Report($case, $a, $note = '') {
  $alive = -not $a.p.HasExited
  $up = $false; $port = $a.j.port
  if ($port) { try { $up = (Invoke-RestMethod "http://127.0.0.1:$port/api/v1/health" -TimeoutSec 3).app -eq 'jobleft' } catch {} }
  $r = [ordered]@{ case = $case; appAlive = $alive; nodes = (Nodes).Count; healthS = $a.health; windowS = $a.window; port = $port; serviceUp = $up; origin = $a.page.origin; chars = $a.page.chars; banner = $a.page.banner; text = $a.page.text; note = $note }
  [void]$results.Add($r)
  "RESULT $($r | ConvertTo-Json -Compress)"
}
function Tail($name) { "--- sidecar.log ($name)"; Get-Content "$env:APPDATA\jobleft\logs\sidecar.log" -ErrorAction SilentlyContinue | Select-Object -Last 8 }

Start-Process $setup -ArgumentList '/S' -Wait
$exe = "$($real.L)\jobleft\jobleft.exe"; "installed: $(Test-Path $exe)"
Standin-On

$a = Start-App '1-first' $exe; Report '1 first start' $a
node qa/bin/publik-gate-pass.mjs --port $a.j.port --token $a.j.token --admin http://127.0.0.1:47990/__admin --action connect
Start-Sleep 8; $a.page = node qa/tmp-winstart/page.mjs | ConvertFrom-Json; Screen '1b-signed-in'; Report '1b after sign-in' $a

$first = $a.p.Id
$second = Start-Process $exe -PassThru; Start-Sleep 10
$a.page = node qa/tmp-winstart/page.mjs | ConvertFrom-Json
Report '2 second start' $a "second process exited=$($second.HasExited); jobleft processes=$(@(Get-Process jobleft).Count)"
Stop-All

$hold = Start-Process node -ArgumentList 'qa/tmp-winstart/hold.mjs' -PassThru -WindowStyle Hidden; Start-Sleep 2
$a = Start-App '3-ports' $exe; Report '3 ports 47821-47830 in use' $a; Tail 3
Stop-All; Stop-Process -Id $hold.Id -Force

# 6: crash of the app window process (the local service is left behind), then a start at once / later
foreach ($wait in 0, 4, 20) {
  $a = Start-App "6-before-$wait" $exe
  $old = $a.j
  Stop-Process -Id $a.p.Id -Force
  Start-Sleep $wait
  $b = Start-App "6-crash-$wait" $exe 40
  Start-Sleep 25
  $b.page = node qa/tmp-winstart/page.mjs | ConvertFrom-Json; Screen "6-crash-$wait-later"
  $b.j = Get-Content "$env:APPDATA\jobleft\run\server.json" -Raw -ErrorAction SilentlyContinue | ConvertFrom-Json
  Report "6 start $wait s after a crash" $b "old port=$($old.port) old service pid alive=$([bool](Get-Process -Id $old.pid -ErrorAction SilentlyContinue))"
  Tail "6-$wait"
  Stop-All
}
$a = Start-App '6t-before' $exe; Stop-All
$a = Start-App '6t-after' $exe; Report '6 start after all processes ended' $a; Stop-All

# 7: after a reboot the old process number can belong to another program (simulated with a sleeping process)
$other = Start-Process pwsh -ArgumentList '-NoProfile','-Command','Start-Sleep 600' -PassThru -WindowStyle Hidden
$run = "$env:APPDATA\jobleft\run"
@{ pid = $other.Id; procStart = 1000; lockedAt = '2026-01-01T00:00:00Z'; nonce = 'x' } | ConvertTo-Json | Set-Content "$run\server.lock" -Encoding ascii
@{ pid = $other.Id; port = 47821; token = 'old'; version = '0.1.14'; startedAt = '2026-01-01T00:00:00Z' } | ConvertTo-Json | Set-Content "$run\server.json" -Encoding ascii
$a = Start-App '7-pidreuse' $exe 40; Report '7 old lock, its pid now another program' $a; Tail 7
Stop-All; Stop-Process -Id $other.Id -Force
Remove-Item "$run\server.lock","$run\server.json" -ErrorAction SilentlyContinue

# 4: no internet (outbound blocked for the app and its node; the real publik address, not the stand-in)
Remove-Item Env:PUBLIK_ORIGIN, Env:JOBLEFT_PUBLIK_BASE_URL
Remove-Item "$($real.L)\publik\apps\jobleft.json" -Force -ErrorAction SilentlyContinue
New-NetFirewallRule -DisplayName jl1 -Direction Outbound -Action Block -Program "$($real.L)\jobleft\node.exe" | Out-Null
New-NetFirewallRule -DisplayName jl2 -Direction Outbound -Action Block -Program $exe | Out-Null
$a = Start-App '4-offline' $exe; Start-Sleep 20; $a.page = node qa/tmp-winstart/page.mjs | ConvertFrom-Json; Screen '4-offline-later'; Report '4 no internet' $a; Tail 4
Stop-All; Remove-NetFirewallRule -DisplayName jl1, jl2
Standin-On

# 5: a user folder with a space and an accent (install there, data there)
$u = 'C:\t\Jos' + [char]0xE9 + ' P' + [char]0xE9 + 'rez'
New-Item -ItemType Directory -Force "$u\AppData\Roaming", "$u\AppData\Local" | Out-Null
$env:USERPROFILE = $u; $env:APPDATA = "$u\AppData\Roaming"; $env:LOCALAPPDATA = "$u\AppData\Local"
Start-Process $setup -ArgumentList "/S /D=$u\AppData\Local\jobleft" -Wait
$exe2 = "$u\AppData\Local\jobleft\jobleft.exe"; "installed: $(Test-Path $exe2)"
$a = Start-App '5-accent' $exe2; Report '5 user folder with space and accent' $a; Tail 5
Stop-All

Stop-Process -Id $standin.Id -Force
$results | ConvertTo-Json | Set-Content "$out\results.json"
$results | ForEach-Object { [pscustomobject]$_ } | Format-Table case, appAlive, nodes, healthS, windowS, port, serviceUp, chars -AutoSize | Out-String -Width 200
