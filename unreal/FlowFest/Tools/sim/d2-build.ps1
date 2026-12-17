# Installed Unreal games: build one installable copy of a game on d2 (the office desktop).
# The game's settings come from games.json (sent beside this script); Flowfest Sim is the first.
#
# update.ps1 on d1 sends the source and the content changes, then starts this detached:
#   powershell -NoProfile -File d2-build.ps1 -Game flowfest -Stamp 20261215-1540 -Commit abc1234567
# It writes <d2Root>\jobs\<stamp>\status.txt, whose last line is DONE <code>.
# Exit 0 means a packaged copy that passed the off-screen smoke test sits in
# <d2Root>\out\<stamp>\Windows with files.tsv (size and hash of every file) beside it.
#
# Rules it keeps (E:/tka-flowfest/CLAUDE.md): one Unreal job at a time on d2 through the
# lock folder E:\Unreal59Test\gpu.lock; start only with 12.5 GB free on C: and 8 GB of
# memory; never stop a process it did not start; everything on E:.

param(
    [Parameter(Mandatory)][string]$Stamp,
    [Parameter(Mandatory)][string]$Commit,
    [string]$Game = 'flowfest',
    [string]$EngineRoot = 'E:\FlowFest59Work\UE_5.8'
)

$ErrorActionPreference = 'Stop'
$G = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'games.json') -Raw | ConvertFrom-Json).$Game
if (-not $G) { throw "no game '$Game' in games.json" }
$Root = $G.d2Root -replace '/', '\'
$projectDir = $G.project
$job = Join-Path $Root "jobs\$Stamp"
$status = Join-Path $job 'status.txt'
$inbox = Join-Path $Root 'inbox'
$work = Join-Path $Root 'work'
$project = Join-Path $work $projectDir
$content = Join-Path $project 'Content'
$out = Join-Path $Root "out\$Stamp"
$lock = 'E:\Unreal59Test\gpu.lock'
New-Item -ItemType Directory -Force -Path $job | Out-Null
function Say([string]$text) { "$(Get-Date -Format 'HH:mm:ss') $text" | Add-Content -LiteralPath $status -Encoding utf8 }
function Finish([int]$code, [string]$why) { Say $why; Say "DONE $code"; exit $code }

$haveLock = $false
try {
    Say "start commit $Commit"
    $freeC = (Get-PSDrive C).Free / 1GB
    $freeMem = (Get-Counter '\Memory\Available MBytes').CounterSamples[0].CookedValue / 1024
    if ($freeC -lt 12.5) { Finish 3 ("BUSY only {0:N1} GB free on C:" -f $freeC) }
    if ($freeMem -lt 8) { Finish 3 ("BUSY only {0:N1} GB of memory free" -f $freeMem) }
    for ($wait = 0; $wait -lt 120; $wait++) {
        try { New-Item -ItemType Directory -Path $lock -ErrorAction Stop | Out-Null; $haveLock = $true; break }
        catch { if ($wait -eq 0) { Say 'waiting for the d2 Unreal lock' }; Start-Sleep -Seconds 30 }
    }
    if (-not $haveLock) { Finish 3 'BUSY the d2 Unreal lock stayed taken for an hour' }
    "installed-game $Game $Stamp $(Get-Date -Format s)" | Set-Content -LiteralPath (Join-Path $lock 'owner.txt')

    # 1. Source: the exact commit, mirrored over the build folder so the compile and cook caches stay warm.
    $srcTar = Join-Path $inbox "source-$Stamp.tar"
    if (-not (Test-Path -LiteralPath $srcTar)) { Finish 2 "FAIL source archive missing: $srcTar" }
    $src = Join-Path $Root "src\$Stamp"
    if (Test-Path -LiteralPath $src) { Remove-Item -LiteralPath $src -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $src | Out-Null
    & (Join-Path $env:SystemRoot 'System32\tar.exe') -xf $srcTar -C $src
    if ($LASTEXITCODE -ne 0) { Finish 2 'FAIL could not unpack the source' }
    # Each tracked folder is mirrored on its own (/MIR drops files the commit deleted). The project
    # root itself is never mirrored, so the content folder and the caches beside it cannot be purged.
    # No tracked folder is named like a build output, so excluding those names by name is safe.
    $keep = @('Binaries', 'Intermediate', 'Saved', 'DerivedDataCache', 'Builds')
    foreach ($part in $projectDir, 'Shared') {
        $from = Join-Path $src $part
        $to = Join-Path $work $part
        New-Item -ItemType Directory -Force -Path $to | Out-Null
        & robocopy.exe $from $to /LEV:1 /NFL /NDL /NJH /NJS /NP | Out-Null
        if ($LASTEXITCODE -ge 8) { Finish 2 "FAIL robocopy of $part files ($LASTEXITCODE)" }
        foreach ($dir in Get-ChildItem -LiteralPath $from -Directory) {
            if ($dir.Name -eq 'Content' -and $part -eq $projectDir) { continue }
            & robocopy.exe $dir.FullName (Join-Path $to $dir.Name) /MIR /NFL /NDL /NJH /NJS /NP /XD @keep | Out-Null
            if ($LASTEXITCODE -ge 8) { Finish 2 "FAIL robocopy of $part\$($dir.Name) ($LASTEXITCODE)" }
        }
    }
    Remove-Item -LiteralPath $src -Recurse -Force
    Remove-Item -LiteralPath $srcTar -Force
    Say 'source in place'

    # 2. Content: d1's content store is not in git; update.ps1 sends only what changed since the last build.
    New-Item -ItemType Directory -Force -Path $content | Out-Null
    $contentTar = Join-Path $inbox "content-$Stamp.tar"
    if (Test-Path -LiteralPath $contentTar) {
        & (Join-Path $env:SystemRoot 'System32\tar.exe') -xf $contentTar -C $content
        if ($LASTEXITCODE -ne 0) { Finish 2 'FAIL could not unpack the content changes' }
        Remove-Item -LiteralPath $contentTar -Force
    }
    $gone = Join-Path $inbox "content-$Stamp.removed.txt"
    if (Test-Path -LiteralPath $gone) {
        foreach ($rel in Get-Content -LiteralPath $gone -Encoding utf8) {
            if (-not $rel -or $rel -match '\.\.') { continue }
            $path = Join-Path $content $rel
            if (Test-Path -LiteralPath $path -PathType Leaf) { Remove-Item -LiteralPath $path -Force }
        }
        Remove-Item -LiteralPath $gone -Force
    }
    # The rig list is generated on d1 from the app's character files (package.ps1 requires it).
    $rigs = Join-Path $inbox "runtime-rigs-$Stamp.json"
    if (Test-Path -LiteralPath $rigs) { Move-Item -LiteralPath $rigs -Destination (Join-Path $content 'Data\runtime-rigs.json') -Force }
    $manifest = Join-Path $inbox "content-$Stamp.manifest.tsv"
    if (Test-Path -LiteralPath $manifest) { Move-Item -LiteralPath $manifest -Destination (Join-Path $Root 'content-manifest.tsv') -Force }
    Say 'content in place'

    # 3. Package with the project's own script (it checks the data before and after the cook).
    if (Test-Path -LiteralPath $out) { Remove-Item -LiteralPath $out -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $out | Out-Null
    Say 'packaging'
    $packageArgs = @($G.packageArgs)
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $project 'Tools\package.ps1') -ArchiveDirectory $out -EngineRoot $EngineRoot @packageArgs *> (Join-Path $job 'package.log')
    if ($LASTEXITCODE -ne 0) { Finish 4 "FAIL packaging ($LASTEXITCODE); see package.log" }
    $package = Join-Path $out 'Windows'
    $when = Get-Date
    "Built $($when.ToString('MMM d, h:mm tt', [Globalization.CultureInfo]::InvariantCulture))" | Set-Content -LiteralPath (Join-Path $package "$projectDir\BuildInfo.txt") -Encoding ascii
    @"
stamp $Stamp
commit $Commit
built $($when.ToString('s'))
"@ | Set-Content -LiteralPath (Join-Path $package 'installed-build.txt') -Encoding ascii
    Say 'packaged'

    # 4. Smoke test off screen: the game boots the festival, drives in and passes its own checks.
    $smokeLog = Join-Path $job 'smoke.log'
    $smokeArgs = @($G.smokeArgs)
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $project 'Tools\launch.ps1') -PackageRoot $package @smokeArgs -LogPath $smokeLog *> (Join-Path $job 'smoke-run.log')
    if ($LASTEXITCODE -ne 0) { Finish 5 "FAIL smoke test ($LASTEXITCODE); see smoke.log" }
    # The smoke run leaves its own save and logs inside the package; the installed copy starts clean.
    foreach ($leftover in "$projectDir\Saved") {
        $path = Join-Path $package $leftover
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Recurse -Force }
    }
    Say 'smoke test passed'

    # 5. A picture of each place the opening menu's Look around offers, taken from this build.
    # The game reads <project>\MenuCards\<place>.png; timing.tsv beside them holds each frame rate.
    if ($G.menuCards) {
        $cards = Join-Path $package "$projectDir\MenuCards"
        New-Item -ItemType Directory -Force -Path $cards | Out-Null
        $exe = @(Get-ChildItem -LiteralPath (Join-Path $package "$projectDir\Binaries\Win64") -Filter "$projectDir*.exe" -File)[0].FullName
        $cardUser = Join-Path $job 'cards-user'
        $rows = @("place`thour`tavg_ms`tfps")
        foreach ($spec in ($G.menuCards -split ',')) {
            $place, $hour = $spec -split '@'
            $png = Join-Path $cards "$place.png"
            $log = Join-Path $job "card-$place.log"
            $cardArgs = @('-windowed', '-ResX=1280', '-ResY=720', '-NoSplash', "-FlowFestReview=$place", "-FlowFestHour=$hour",
                "-FlowFestCapture=$png", '-FlowFestCaptureFrames=1', '-FlowFestCaptureStart=20', '-FlowFestCaptureInterval=0.1',
                '-FlowFestAutoExit', '-FlowFestCleanShot', '-RenderOffscreen', '-unattended', '-Multiprocess', "-abslog=$log", "-userdir=$cardUser\")
            $p = Start-Process -FilePath $exe -ArgumentList $cardArgs -WorkingDirectory $package -WindowStyle Hidden -PassThru
            if (-not $p.WaitForExit(240000)) { $p.Kill() }
            $ms = $null
            if (Test-Path -LiteralPath $log) {
                $m = Select-String -LiteralPath $log -Pattern 'frame timing after 10s warmup: avg ([\d.]+) ms' | Select-Object -Last 1
                if ($m) { $ms = [double]$m.Matches[0].Groups[1].Value }
            }
            $fps = if ($ms) { [math]::Round(1000 / $ms, 1) } else { '' }
            $rows += "$place`t$hour`t$ms`t$fps"
            Say "menu picture $place at $hour`: $(if (Test-Path -LiteralPath $png) { 'taken' } else { 'MISSING' }), $fps fps"
        }
        $rows | Set-Content -LiteralPath (Join-Path $cards 'timing.tsv') -Encoding utf8
        foreach ($leftover in "$projectDir\Saved") {
            $path = Join-Path $package $leftover
            if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Recurse -Force }
        }
    }

    # 6. A list of every file with its size and hash, so d1 can prove its copy is whole.
    $rows = Get-ChildItem -LiteralPath $package -Recurse -File | Sort-Object FullName | ForEach-Object {
        $rel = $_.FullName.Substring($package.Length + 1)
        "{0}`t{1}`t{2}" -f $rel, $_.Length, (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
    }
    $rows | Set-Content -LiteralPath (Join-Path $out 'files.tsv') -Encoding utf8
    Finish 0 ("READY {0} files, {1:N2} GB" -f @($rows).Count, ((Get-ChildItem -LiteralPath $package -Recurse -File | Measure-Object Length -Sum).Sum / 1GB))
} catch {
    Finish 1 "FAIL $($_.Exception.Message)"
} finally {
    if ($haveLock -and (Test-Path -LiteralPath $lock)) { Remove-Item -LiteralPath $lock -Recurse -Force }
}
