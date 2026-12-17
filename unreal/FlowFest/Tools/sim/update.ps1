# Installed Unreal games (Flowfest Sim first; any game listed in games.json): keep one current.
# Each game has its own folder, state, d2 build folder and Start menu entry; -Game picks it. One short pass; pm2 runs it every 10 minutes
# (update-watch.mjs). Each pass does at most one of these and exits:
#   - a d2 build is running: note it and wait;
#   - a d2 build finished: copy it here, prove the copy whole, keep it ready;
#   - a ready build waits and the game is closed: point the Start menu entry at it;
#   - local main's game code or the content store changed and has sat still for 10 minutes:
#     send the changes to d2 and start a build there.
# A build that fails leaves the installed copy alone and is not retried until something changes.
# Install, files and log: the game's root, e.g. E:\FlowFestSim (Current is the copy the Start
# menu opens, Player holds saves).
#
#   pwsh -NoProfile -File update.ps1            # one pass for flowfest
#   pwsh -NoProfile -File update.ps1 -Game museum
#   pwsh -NoProfile -File update.ps1 -Force     # build now, without the 10 minute wait
#   pwsh -NoProfile -File update.ps1 -Status    # say what it would do

param(
    [string]$Game = 'flowfest',
    [switch]$Force,
    [switch]$Status,
    [string]$Repo = 'E:\tka-platform',
    [int]$SettleMinutes = 10,
    # Which commit to build; only a hand-run trial build passes another branch.
    [string]$Ref = 'main'
)

$ErrorActionPreference = 'Stop'
$profiles = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'games.json') -Raw | ConvertFrom-Json -AsHashtable
if (-not $profiles.ContainsKey($Game)) { throw "no game '$Game' in games.json" }
$G = $profiles[$Game]
$Root = $G.root
$ContentStore = $G.content
$projectDir = $G.project
if (-not (Get-Command ssh -ErrorAction SilentlyContinue)) {
    $openSsh = Join-Path $env:SystemRoot 'System32\OpenSSH'
    if (Test-Path $openSsh) { $env:PATH = "$openSsh;$env:PATH" }
}
$d2 = 'austen@d2'
$d2Root = $G.d2Root
$sshOpts = @('-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10')
$statePath = Join-Path $Root 'state.json'
$logPath = Join-Path $Root 'update.log'
$builds = Join-Path $Root 'builds'
$current = Join-Path $Root 'Current'
New-Item -ItemType Directory -Force -Path $Root, $builds | Out-Null

function Log([string]$text) {
    $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $text"
    Add-Content -LiteralPath $logPath -Value $line -Encoding utf8
    Write-Host $line
}
function Load-State {
    if (Test-Path -LiteralPath $statePath) { return (Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json -AsHashtable) }
    return @{}
}
function Save-State($state) {
    $tmp = "$statePath.tmp"
    $state | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $tmp -Encoding utf8
    Move-Item -LiteralPath $tmp -Destination $statePath -Force
}
function D2([string]$command) {
    $out = & ssh @sshOpts $d2 $command
    if ($LASTEXITCODE -ne 0) { throw "ssh to d2 failed ($LASTEXITCODE)" }
    return $out
}
function Game-Running {
    # Any process started from this game's folder (the launcher and the game itself).
    return @(Get-Process -ErrorAction SilentlyContinue | Where-Object {
        $_.Path -and $_.Path.StartsWith($Root, [StringComparison]::OrdinalIgnoreCase)
    }).Count -gt 0
}
function Content-Manifest {
    # One line per file: path, size, last write. Hashing 4.7 GB every pass would be wasteful;
    # every tool that changes the store rewrites the file, which moves its time.
    $base = (Resolve-Path -LiteralPath $ContentStore).Path.TrimEnd('\')
    Get-ChildItem -LiteralPath $base -Recurse -File | ForEach-Object {
        "{0}`t{1}`t{2}" -f $_.FullName.Substring($base.Length + 1), $_.Length, $_.LastWriteTimeUtc.Ticks
    } | Sort-Object
}
function Hash-Text([string[]]$lines) {
    $bytes = [Text.Encoding]::UTF8.GetBytes(($lines -join "`n"))
    return ([Security.Cryptography.SHA256]::Create().ComputeHash($bytes) | ForEach-Object { $_.ToString('x2') }) -join ''
}
function Current-Stamp {
    $item = Get-Item -LiteralPath $current -ErrorAction SilentlyContinue
    if ($item -and $item.LinkType -eq 'Junction') { return Split-Path -Leaf ([string]$item.Target) }
    return $null
}

$state = Load-State

# 1. A build on d2 is under way or finished.
if ($state.job) {
    $job = $state.job
    $lines = @(D2 "`$p = '$d2Root/jobs/$($job.stamp)/status.txt'; if (Test-Path -LiteralPath `$p) { Get-Content -LiteralPath `$p }")
    $last = if ($lines.Count) { $lines[-1] } else { '' }
    if ($Status) { Log "status: building $($job.stamp) on d2 :: $last"; exit 0 }
    if ($last -notmatch '^\d\d:\d\d:\d\d DONE (\d+)$') {
        $age = ((Get-Date) - [datetime]$job.started).TotalHours
        if ($age -gt 6) { Log "build $($job.stamp) has run $([int]$age) hours; treating it as failed"; $state.failed = $job.fingerprint; $state.Remove('job'); Save-State $state }
        exit 0
    }
    $code = [int]$Matches[1]
    $why = if ($lines.Count -ge 2) { $lines[-2] } else { '' }
    if ($code -eq 3) {
        Log "d2 was busy for $($job.stamp) ($why); will try again"
        $state.Remove('job'); Save-State $state; exit 0
    }
    if ($code -ne 0) {
        Log "build $($job.stamp) FAILED: $why (logs on d2 in $d2Root/jobs/$($job.stamp)); the installed copy stays"
        $state.failed = $job.fingerprint; $state.Remove('job'); Save-State $state; exit 0
    }
    # Copy it home and prove every file arrived whole.
    $incoming = Join-Path $Root "incoming\$($job.stamp)"
    if (Test-Path -LiteralPath $incoming) { Remove-Item -LiteralPath $incoming -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $incoming | Out-Null
    Log "copying build $($job.stamp) from d2"
    & scp @sshOpts -q -r "${d2}:$d2Root/out/$($job.stamp)/Windows" "${d2}:$d2Root/out/$($job.stamp)/files.tsv" $incoming
    if ($LASTEXITCODE -ne 0) { throw "scp of build $($job.stamp) failed ($LASTEXITCODE)" }
    $package = Join-Path $incoming 'Windows'
    $bad = 0; $count = 0
    foreach ($row in Get-Content -LiteralPath (Join-Path $incoming 'files.tsv') -Encoding utf8) {
        if (-not $row) { continue }
        $rel, $size, $hash = $row -split "`t"
        $file = Join-Path $package $rel
        $count++
        if (-not (Test-Path -LiteralPath $file -PathType Leaf) -or (Get-Item -LiteralPath $file).Length -ne [long]$size -or
            (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $hash) { $bad++ }
    }
    if ($bad -gt 0 -or $count -eq 0) { throw "build $($job.stamp): $bad of $count files differ after the copy" }
    $dest = Join-Path $builds $job.stamp
    if (Test-Path -LiteralPath $dest) { Remove-Item -LiteralPath $dest -Recurse -Force }
    Move-Item -LiteralPath $package -Destination $dest
    Remove-Item -LiteralPath $incoming -Recurse -Force
    D2 "Remove-Item -LiteralPath '$d2Root/out/$($job.stamp)' -Recurse -Force -ErrorAction SilentlyContinue" | Out-Null
    Log "build $($job.stamp) copied and checked ($count files)"
    $state.ready = @{ stamp = $job.stamp; fingerprint = $job.fingerprint; commit = $job.commit }
    $state.Remove('job'); Save-State $state
}

# 2. A checked build waits: switch to it while the game is closed.
if ($state.ready) {
    if ($Status) { Log "status: build $($state.ready.stamp) is ready and waits for the game to close"; exit 0 }
    if (Game-Running) { exit 0 }
    $stamp = $state.ready.stamp
    # Never switch to a build that has no game in it.
    if (-not (Test-Path -LiteralPath (Join-Path $builds "$stamp\$projectDir.exe"))) {
        Log "build $stamp has no $projectDir.exe; it is not installed"
        $state.Remove('ready'); Save-State $state; exit 1
    }
    # The build being replaced: from the link, or from the state if a failed swap left no link
    # (without this, the cleanup below would delete the last good build).
    $was = Current-Stamp
    if (-not $was -and $state.installed) { $was = $state.installed.stamp }
    if (Test-Path -LiteralPath $current) { cmd.exe /d /c rmdir "$current" | Out-Null }
    if (Test-Path -LiteralPath $current) { throw "could not unlink $current" }
    cmd.exe /d /c mklink /J "$current" (Join-Path $builds $stamp) | Out-Null
    if ((Current-Stamp) -ne $stamp) {
        # Put the old link back so the Start menu still opens the last good build.
        if ($was -and (Test-Path -LiteralPath (Join-Path $builds $was))) {
            if (Test-Path -LiteralPath $current) { cmd.exe /d /c rmdir "$current" | Out-Null }
            cmd.exe /d /c mklink /J "$current" (Join-Path $builds $was) | Out-Null
        }
        throw "could not point $current at $stamp; it points at $(Current-Stamp) again"
    }
    $state.installed = $state.ready
    $state.previous = $was
    $state.Remove('ready'); Save-State $state
    Log "installed build $stamp (main $($state.installed.commit)); the one before stays as $was"
    # Keep the installed build and the one before it; older ones were all made by this script.
    foreach ($old in Get-ChildItem -LiteralPath $builds -Directory | Where-Object { $_.Name -ne $stamp -and $_.Name -ne $was -and $_.Name -ne $state.previous }) {
        Remove-Item -LiteralPath $old.FullName -Recurse -Force
        Log "removed old build $($old.Name)"
    }
    exit 0
}

# 3. Has anything changed since the installed build?
$trees = @(git -C $Repo rev-parse "${Ref}:unreal/$projectDir" "${Ref}:unreal/Shared")
$commit = (git -C $Repo rev-parse --short=10 $Ref).Trim()
if ($LASTEXITCODE -ne 0 -or $trees.Count -ne 2) { throw "could not read $Ref" }
$manifest = @(Content-Manifest)
# The rig list comes from the app's character files; packaging needs it beside the content.
$rigFile = Join-Path $Root 'runtime-rigs.json'
$rigLines = @()
if ($G.rigCatalog) {
    & node (Join-Path $Repo 'unreal\Shared\Tools\runtime-rig-catalog.mjs') $Repo $rigFile | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'could not list the character rigs' }
    $rigLines = @(Get-Content -LiteralPath $rigFile)
}
$fingerprint = "$($trees[0]) $($trees[1]) $(Hash-Text ($manifest + $rigLines))"
if ($state.installed -and $state.installed.fingerprint -eq $fingerprint) { if ($Status) { Log "status: up to date (build $($state.installed.stamp))" }; exit 0 }
if ($state.failed -eq $fingerprint -and -not $Force) { if ($Status) { Log 'status: the last build of this code failed; waiting for a change' }; exit 0 }
if ($state.seen -and $state.seen.fingerprint -eq $fingerprint) {
    $still = ((Get-Date) - [datetime]$state.seen.since).TotalMinutes
} else {
    $state.seen = @{ fingerprint = $fingerprint; since = (Get-Date).ToString('o') }; Save-State $state; $still = 0
}
if ($Status) { Log "status: changed; unchanged for $([int]$still) of $SettleMinutes minutes before a build"; exit 0 }
if ($still -lt $SettleMinutes -and -not $Force) { exit 0 }

# 4. Send the source and the content changes to d2 and start the build.
$stamp = Get-Date -Format 'yyyyMMdd-HHmm'
$scratch = Join-Path $Root "outbox\$stamp"
New-Item -ItemType Directory -Force -Path $scratch | Out-Null
try {
    $srcTar = Join-Path $scratch "source-$stamp.tar"
    git -C $Repo archive --format=tar --prefix= -o $srcTar "${Ref}:unreal" $projectDir Shared
    if ($LASTEXITCODE -ne 0) { throw 'git archive failed' }

    $theirs = @{}
    foreach ($row in @(D2 "`$p = '$d2Root/content-manifest.tsv'; if (Test-Path -LiteralPath `$p) { Get-Content -LiteralPath `$p -Encoding utf8 }")) {
        if (-not $row) { continue }
        $rel, $rest = $row -split "`t", 2
        $theirs[$rel] = $rest
    }
    $changed = New-Object System.Collections.Generic.List[string]
    $mine = @{}
    foreach ($row in $manifest) {
        $rel, $rest = $row -split "`t", 2
        $mine[$rel] = $true
        if ($theirs[$rel] -ne $rest) { $changed.Add($rel) }
    }
    $removed = @($theirs.Keys | Where-Object { -not $mine.ContainsKey($_) })
    $toSend = @($srcTar)
    if ($changed.Count) {
        $list = Join-Path $scratch 'changed.txt'
        [IO.File]::WriteAllLines($list, [string[]]($changed | ForEach-Object { $_ -replace '\\', '/' }))
        $contentTar = Join-Path $scratch "content-$stamp.tar"
        & (Join-Path $env:SystemRoot 'System32\tar.exe') -cf $contentTar -C $ContentStore -T $list
        if ($LASTEXITCODE -ne 0) { throw 'tar of the content changes failed' }
        $toSend += $contentTar
    }
    if ($removed.Count) {
        $gone = Join-Path $scratch "content-$stamp.removed.txt"
        [IO.File]::WriteAllLines($gone, [string[]]$removed)
        $toSend += $gone
    }
    $manifestFile = Join-Path $scratch "content-$stamp.manifest.tsv"
    [IO.File]::WriteAllLines($manifestFile, [string[]]$manifest)
    $toSend += $manifestFile
    if ($G.rigCatalog) {
        $rigCopy = Join-Path $scratch "runtime-rigs-$stamp.json"
        Copy-Item -LiteralPath $rigFile -Destination $rigCopy
        $toSend += $rigCopy
    }
    $toSend += (Join-Path $PSScriptRoot 'd2-build.ps1')
    $toSend += (Join-Path $PSScriptRoot 'games.json')
    D2 "New-Item -ItemType Directory -Force -Path '$d2Root/inbox','$d2Root/jobs/$stamp' | Out-Null" | Out-Null
    Log "sending $Ref $commit and $($changed.Count) changed, $($removed.Count) removed content files to d2"
    & scp @sshOpts -q @toSend "${d2}:$d2Root/inbox/"
    if ($LASTEXITCODE -ne 0) { throw "scp to d2 failed ($LASTEXITCODE)" }
    $start = "`$c = 'cmd.exe /d /c powershell.exe -NoProfile -ExecutionPolicy Bypass -File $d2Root/inbox/d2-build.ps1 -Game $Game -Stamp $stamp -Commit $commit > $d2Root/jobs/$stamp/run.log 2>&1';" +
        " `$r = Invoke-CimMethod Win32_Process -MethodName Create -Arguments @{ CommandLine = `$c; CurrentDirectory = '$d2Root' }; `$r.ReturnValue; `$r.ProcessId"
    $started = @(D2 $start)
    if ($started[0] -ne '0') { throw "could not start the d2 build ($($started -join ' '))" }
    $state.job = @{ stamp = $stamp; commit = $commit; fingerprint = $fingerprint; started = (Get-Date).ToString('o'); pid = $started[1] }
    $state.Remove('seen'); Save-State $state
    Log "build $stamp started on d2 (pid $($started[1]))"
} finally {
    if (Test-Path -LiteralPath $scratch) { Remove-Item -LiteralPath $scratch -Recurse -Force }
}
