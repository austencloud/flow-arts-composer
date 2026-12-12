# Before-and-after start timing on d2: this commit against an already built
# base (another d2 scratch worktree, served from its own folder), side by
# side and visited in turn, base first, so both see the same machine load.
# Each visit logs d2's processor load. With -Tap, a second set of visits taps
# that Create card 300 ms after the boot screen starts to leave (TAP lines).
#   pwsh scripts/d2-run.ps1 -Name ab "pwsh -NoProfile -File scripts/startup-ab.ps1 -BaseDir E:\worktrees\tka-platform\run-<base> -Tap assemble"
# -WaitForJob <d2 job id>: the base's own d2 job; the visits start only once it has ended.
param([Parameter(Mandatory)][string]$BaseDir, [string]$Path = '/create', [string]$Profile = 'android-mid',
  [int]$Runs = 3, [string]$Tap = '', [switch]$SkipBuild, [string]$WaitForJob = '')
$ErrorActionPreference = 'Stop'
if (-not $SkipBuild) {
  node scripts/svelte-kit-sync-if-needed.mjs
  node scripts/generate-svg-precache-manifest.cjs
  node scripts/build-phone-sign-in-worker.mjs
  $env:NODE_OPTIONS = '--max-old-space-size=8192'
  npx vite build --logLevel error
  if ($LASTEXITCODE -ne 0) { throw 'build failed' }
}
if ($WaitForJob) {
  for ($i = 0; $i -lt 360 -and -not (Test-Path "C:/Users/Austen/d2-jobs/$WaitForJob/exit.txt"); $i++) { Start-Sleep 10 }
}
# The worker build resolves files beside its folder, so the base is served
# from its own worktree (a process running in it keeps d2's prune away).
if (-not (Test-Path (Join-Path $BaseDir '.svelte-kit/cloudflare/_worker.js'))) { throw "no built base in $BaseDir" }
$env:WRANGLER_SEND_METRICS = 'false'
$sites = [ordered]@{ base = @{ Root = $BaseDir; Port = 4199 }; head = @{ Root = (Get-Location).Path; Port = 4209 } }
foreach ($site in $sites.Values) {
  foreach ($busyPort in $site.Port, ($site.Port + 1)) {
    $owner = (Get-NetTCPConnection -LocalPort $busyPort -State Listen -ErrorAction SilentlyContinue).OwningProcess
    if ($owner) {
      $cmd = (Get-CimInstance Win32_Process -Filter "ProcessId=$owner").CommandLine
      if ($cmd -match 'workerd|wrangler|startup-h2-relay') { taskkill /T /F /PID $owner | Out-Null } else { throw "port $busyPort is in use by another program" }
    }
  }
}
$procs = @()
function Get-Load {
  # Mean and peak processor load over the visit, and the busiest other programs at its start.
  param([scriptblock]$Visit)
  $sampler = Start-ThreadJob { Get-Counter '\Processor(_Total)\% Processor Time' -SampleInterval 2 -MaxSamples 40 -ErrorAction SilentlyContinue }
  $out = & $Visit
  Stop-Job $sampler -ErrorAction SilentlyContinue
  $samples = @(Receive-Job $sampler -ErrorAction SilentlyContinue | ForEach-Object { $_.CounterSamples.CookedValue })
  Remove-Job $sampler -Force -ErrorAction SilentlyContinue
  $mean = if ($samples.Count) { [math]::Round(($samples | Measure-Object -Average).Average) } else { -1 }
  $peak = if ($samples.Count) { [math]::Round(($samples | Measure-Object -Maximum).Maximum) } else { -1 }
  return @{ Out = $out; Load = "mean $mean% peak $peak% ($($samples.Count) samples)" }
}
try {
  foreach ($name in $sites.Keys) {
    $s = $sites[$name]
    $here = (Get-Location).Path
    $procs += Start-Process -PassThru -WindowStyle Hidden -WorkingDirectory $s.Root -RedirectStandardOutput "$here/ab-$name-server.out" -RedirectStandardError "$here/ab-$name-server.err" npx.cmd -ArgumentList 'wrangler', 'pages', 'dev', '.svelte-kit/cloudflare', '--port', $s.Port, '--inspector-port', ($s.Port + 5000), '--ip', '127.0.0.1', '--local-protocol', 'https'
    $procs += Start-Process -PassThru -WindowStyle Hidden -WorkingDirectory $s.Root -RedirectStandardOutput "$here/ab-$name-relay.out" -RedirectStandardError "$here/ab-$name-relay.err" node -ArgumentList "$here/scripts/startup-h2-relay.mjs", ($s.Port + 1), $s.Port, '.cert', '.svelte-kit/cloudflare'

    $s.Url = "https://127.0.0.1:$($s.Port + 1)"
  }
  foreach ($name in $sites.Keys) {
    $site = $sites[$name].Url
    for ($i = 0; $i -lt 90; $i++) { try { Invoke-WebRequest "$site/" -UseBasicParsing -TimeoutSec 10 -SkipCertificateCheck | Out-Null; break } catch { Start-Sleep 1 } }
    $env:WAIT_MS = '25000'
    node scripts/startup-waterfall.mjs "$site$Path" phone-fast 9431 | Out-Null
  }
  foreach ($procItem in $procs) { if ($procItem.HasExited) { throw "a server or relay exited early: $($procItem.Id)" } }
  $sets = @('')
  if ($Tap) { $sets += $Tap }
  foreach ($tapMethod in $sets) {
    if ($tapMethod) { $env:TAP = $tapMethod } else { Remove-Item Env:TAP -ErrorAction SilentlyContinue }
    $env:WAIT_MS = '35000'
    for ($r = 1; $r -le $Runs; $r++) {
      foreach ($name in $sites.Keys) {
        $label = if ($tapMethod) { "tap-$tapMethod" } else { 'load' }
        $before = (Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average
        $top = (Get-Process | Where-Object { $_.Id -ne $PID } | Sort-Object CPU -Descending | Select-Object -First 3 | ForEach-Object { $_.ProcessName }) -join ','
        $res = Get-Load { node scripts/startup-waterfall.mjs "$($sites[$name].Url)$Path" $Profile 9431 }
        Write-Output "=== $name $label run $r"
        $res.Out | Where-Object { $_ -match '^(MARKS|TAP|BAR|WATCHDOG)' } | Write-Output
        Write-Output "LOAD $name $label run $r : before $before% ; during $($res.Load) ; top cpu-time programs $top"
      }
    }
  }
} finally {
  foreach ($procItem in $procs) { if ($procItem) { taskkill /T /F /PID $procItem.Id 2>&1 | Out-Null } }
}
