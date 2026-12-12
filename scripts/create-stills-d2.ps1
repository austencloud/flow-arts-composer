# Builds this commit on d2, serves it the way production does (wrangler
# behind the HTTP/2 relay, as startup-measure.ps1), and runs one of the
# Create stills scripts against it:
#   capture  scripts/capture-create-stills.mjs: new stills and manifest
#            (copy static/images/create-stills and the manifest back to the
#            branch from the job's scratch worktree, then commit them)
#   swap     scripts/create-stills-swap-check.mjs: each card's still beside
#            its scene's finished picture, and frames of the swap
#   pwsh scripts/d2-run.ps1 -Name stills "pwsh -NoProfile -File scripts/create-stills-d2.ps1 -Mode capture"
param([ValidateSet('capture', 'swap')][string]$Mode = 'capture', [int]$Port = 4219, [switch]$SkipBuild, [string]$Out = 'stills-out')
$ErrorActionPreference = 'Stop'
if (-not $SkipBuild) {
  # The scenes are photographed on a board without stills.
  if ($Mode -eq 'capture') {
    Set-Content src/lib/features/create/shared/components/method-previews/method-preview-stills.json '{ "sourceHash": "", "looks": [], "references": [] }'
  }
  node scripts/svelte-kit-sync-if-needed.mjs
  node scripts/generate-svg-precache-manifest.cjs
  node scripts/build-phone-sign-in-worker.mjs
  $env:NODE_OPTIONS = '--max-old-space-size=8192'
  npx vite build --logLevel error
  if ($LASTEXITCODE -ne 0) { throw 'build failed' }
}
$env:WRANGLER_SEND_METRICS = 'false'
foreach ($busyPort in $Port, ($Port + 1)) {
  $owner = (Get-NetTCPConnection -LocalPort $busyPort -State Listen -ErrorAction SilentlyContinue).OwningProcess
  if ($owner) {
    $cmd = (Get-CimInstance Win32_Process -Filter "ProcessId=$owner").CommandLine
    if ($cmd -match 'workerd|wrangler|startup-h2-relay') { taskkill /T /F /PID $owner | Out-Null } else { throw "port $busyPort is in use by another program" }
  }
}
$server = Start-Process -PassThru -WindowStyle Hidden -RedirectStandardOutput stills-server.out -RedirectStandardError stills-server.err npx.cmd -ArgumentList 'wrangler', 'pages', 'dev', '.svelte-kit/cloudflare', '--port', $Port, '--ip', '127.0.0.1', '--local-protocol', 'https'
$relay = Start-Process -PassThru -WindowStyle Hidden -RedirectStandardOutput stills-relay.out -RedirectStandardError stills-relay.err node -ArgumentList 'scripts/startup-h2-relay.mjs', ($Port + 1), $Port, '.cert', '.svelte-kit/cloudflare'
$site = "https://127.0.0.1:$($Port + 1)"
try {
  for ($i = 0; $i -lt 90; $i++) { try { Invoke-WebRequest "$site/" -UseBasicParsing -TimeoutSec 10 -SkipCertificateCheck | Out-Null; break } catch { Start-Sleep 1 } }
  if ($relay.HasExited -or $server.HasExited) { throw 'the server or relay did not start' }
  if ($Mode -eq 'capture') {
    node scripts/capture-create-stills.mjs $site
  } else {
    node scripts/create-stills-swap-check.mjs $site $Out
  }
  if ($LASTEXITCODE -ne 0) { throw "$Mode failed" }
} finally {
  foreach ($proc in @($relay, $server)) { if ($proc) { taskkill /T /F /PID $proc.Id 2>&1 | Out-Null } }
}
