# Start-speed measurement on d2: build this commit with the chunk census,
# serve it with wrangler behind an HTTP/2 relay, and record a phone-speed first visit to each
# path. Output: .svelte-kit/chunk-census.json and startup-*.txt in the job log.
#   pwsh scripts/d2-run.ps1 -Name startup "pwsh -NoProfile -File scripts/startup-measure.ps1"
param([string[]]$Paths = @('/create'), [string]$Profile = 'android-mid', [int]$Port = 4199, [int]$Runs = 2,
  [string]$Waterfall = 'scripts/startup-waterfall.mjs', [string]$Relay = 'scripts/startup-h2-relay.mjs', [switch]$SkipBuild, [switch]$Shots, [switch]$CpuProfile)
$ErrorActionPreference = 'Stop'
$Paths = $Paths | ForEach-Object { $_ -split ',' }
if (-not $SkipBuild) {
$env:TKA_CHUNK_CENSUS = '1'
if ($CpuProfile) { $env:TKA_PROFILE_SOURCEMAP = '1' }
Remove-Item .svelte-kit/chunk-census.json -ErrorAction SilentlyContinue
node scripts/svelte-kit-sync-if-needed.mjs
node scripts/generate-svg-precache-manifest.cjs
node scripts/build-phone-sign-in-worker.mjs
$env:NODE_OPTIONS = '--max-old-space-size=8192'
npx vite build --logLevel error
if ($LASTEXITCODE -ne 0) { throw 'build failed' }
}
# The server code imports cloudflare: modules, so vite preview cannot run it;
# Cloudflare's own local server serves the built output the way production does.
$env:WRANGLER_SEND_METRICS = 'false'
# A run cut short can leave its own server or relay on these ports; clear
# only those (matched by command line), never another program.
# (PowerShell names ignore case: a loop variable called $port would overwrite $Port.)
foreach ($busyPort in $Port, ($Port + 1)) {
  $owner = (Get-NetTCPConnection -LocalPort $busyPort -State Listen -ErrorAction SilentlyContinue).OwningProcess
  if ($owner) {
    $cmd = (Get-CimInstance Win32_Process -Filter "ProcessId=$owner").CommandLine
    if ($cmd -match 'workerd|wrangler|startup-h2-relay') { taskkill /T /F /PID $owner | Out-Null } else { throw "port $busyPort is in use by another program" }
  }
}
$preview = Start-Process -PassThru -WindowStyle Hidden -RedirectStandardOutput startup-server.out -RedirectStandardError startup-server.err npx.cmd -ArgumentList 'wrangler', 'pages', 'dev', '.svelte-kit/cloudflare', '--port', $Port, '--ip', '127.0.0.1', '--local-protocol', 'https'
$relay = Start-Process -PassThru -WindowStyle Hidden -RedirectStandardOutput startup-relay.out -RedirectStandardError startup-relay.err node -ArgumentList $Relay, ($Port + 1), $Port, '.cert', '.svelte-kit/cloudflare'
$site = "https://127.0.0.1:$($Port + 1)"
try {
  for ($i = 0; $i -lt 90; $i++) { try { Invoke-WebRequest "$site/" -UseBasicParsing -TimeoutSec 10 -SkipCertificateCheck | Out-Null; break } catch { Start-Sleep 1 } }
  # A relay that failed to start would let an older one answer with another build's files.
  if ($relay.HasExited) { throw "relay did not start: $(Get-Content startup-relay.err -Raw)" }
  if ($preview.HasExited) { throw 'wrangler did not start' }
  foreach ($p in $Paths) {
    $name = ($p -replace '[^A-Za-z0-9]+', '-').Trim('-')
    # Warm-up visit: fills the relay's cache so the timed visits measure the browser.
    $env:WAIT_MS = '25000'
    node $Waterfall "$site$p" phone-fast 9431 | Out-Null
    $env:WAIT_MS = '35000'
    for ($r = 1; $r -le $Runs; $r++) {
      Write-Output "=== $p run $r"
      node $Waterfall "$site$p" $Profile 9431 | Tee-Object "startup-$name-$r.txt"
    }
    if ($Shots) {
      # Pictures come from a separate visit so they never slow the timed ones.
      $env:SHOTS_DIR = "startup-shots-$name"
      node $Waterfall "$site$p" $Profile 9431 | Out-File "startup-$name-shots.txt"
      Remove-Item Env:SHOTS_DIR
    }
    if ($CpuProfile) {
      # A separate visit too: sampling costs a little processor time of its own.
      $env:PROFILE_OUT = "startup-$name.cpuprofile"
      node $Waterfall "$site$p" $Profile 9431 | Out-File "startup-$name-profile.txt"
      Remove-Item Env:PROFILE_OUT
      node scripts/startup-profile-report.mjs "startup-$name.cpuprofile" .svelte-kit/cloudflare | Tee-Object "startup-$name-profile-report.txt"
    }
  }
} finally {
  foreach ($proc in @($relay, $preview)) { if ($proc) { taskkill /T /F /PID $proc.Id 2>&1 | Out-Null } }
}
node -e "const c=require('./.svelte-kit/chunk-census.json');let n=0,b=0;for(const k in c){n++;b+=c[k].bytes}console.log('CENSUS',n,'chunks',Math.round(b/1024),'KB')"
