# Flowfest Sim: clean pictures of each place from a packaged build, with each run's frame time.
# Runs on d2 under the shared Unreal lock, off screen, one place at a time.
#   powershell -NoProfile -File d2-shots.ps1 -Package E:\FlowFestSim\out\<stamp>\Windows -Out E:\FlowFestSim\shots\<name>
# Writes <place>.png, <place>.log and timing.tsv (place, hour, average frame ms, frames a second);
# status.txt ends with DONE. Frame times are the game's own (FlowFestReview frame timing, after a
# 10 s warm-up), taken at 1920x1080 off screen.

param(
    [Parameter(Mandatory)][string]$Package,
    [Parameter(Mandatory)][string]$Out,
    [string]$Places = 'gate@16,camp@17.5,camp@18,upper@17,woods@15,fire@23,overview@19,jam-entrance@20,jam-stage@21,jam-outside@20.5,jam-club@22',
    [double]$Seconds = 25
)

$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $Out | Out-Null
$status = Join-Path $Out 'status.txt'
function Say([string]$t) { "$(Get-Date -Format 'HH:mm:ss') $t" | Add-Content -LiteralPath $status -Encoding utf8 }
$lock = 'E:\Unreal59Test\gpu.lock'
$haveLock = $false
try {
    for ($w = 0; $w -lt 120; $w++) {
        try { New-Item -ItemType Directory -Path $lock -ErrorAction Stop | Out-Null; $haveLock = $true; break }
        catch { if ($w -eq 0) { Say 'waiting for the d2 Unreal lock' }; Start-Sleep -Seconds 30 }
    }
    if (-not $haveLock) { Say 'BUSY lock stayed taken'; Say 'DONE 3'; exit 3 }
    "flowfest-sim shots $(Get-Date -Format s)" | Set-Content -LiteralPath (Join-Path $lock 'owner.txt')
    $exe = @(Get-ChildItem -LiteralPath (Join-Path $Package 'FlowFest\Binaries\Win64') -Filter 'FlowFest*.exe' -File)[0].FullName
    $user = Join-Path $Out 'user'
    $rows = @("place`thour`tavg_ms`tfps")
    foreach ($spec in $Places -split ',') {
        $place, $hour = $spec -split '@'
        $tag = "$place-$($hour -replace '\.', '')"
        $png = Join-Path $Out "$tag.png"
        $log = Join-Path $Out "$tag.log"
        $args = @('-windowed', '-ResX=1920', '-ResY=1080', '-NoSplash', "-FlowFestReview=$place", "-FlowFestHour=$hour",
            "-FlowFestCapture=$png", '-FlowFestCaptureFrames=1', "-FlowFestCaptureStart=$Seconds", '-FlowFestCaptureInterval=0.1',
            '-FlowFestAutoExit', '-FlowFestCleanShot', '-RenderOffscreen', '-unattended', '-Multiprocess', "-abslog=$log", "-userdir=$user\")
        Say "shooting $tag"
        $p = Start-Process -FilePath $exe -ArgumentList $args -WorkingDirectory $Package -WindowStyle Hidden -PassThru
        if (-not $p.WaitForExit(240000)) { $p.Kill(); Say "$tag timed out" }
        $ms = $null
        if (Test-Path -LiteralPath $log) {
            $m = Select-String -LiteralPath $log -Pattern 'frame timing after 10s warmup: avg ([\d.]+) ms' | Select-Object -Last 1
            if ($m) { $ms = [double]$m.Matches[0].Groups[1].Value }
        }
        $fps = if ($ms) { [math]::Round(1000 / $ms, 1) } else { '' }
        $rows += "$place`t$hour`t$ms`t$fps"
        Say "$tag done: $(if (Test-Path -LiteralPath $png) { 'picture' } else { 'NO picture' }), $fps fps"
    }
    $rows | Set-Content -LiteralPath (Join-Path $Out 'timing.tsv') -Encoding utf8
    Say 'DONE 0'
} catch {
    Say "FAIL $($_.Exception.Message)"; Say 'DONE 1'; exit 1
} finally {
    if ($haveLock -and (Test-Path -LiteralPath $lock)) { Remove-Item -LiteralPath $lock -Recurse -Force }
}
