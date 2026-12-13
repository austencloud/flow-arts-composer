#requires -Version 7.0
# Focused test for AustenBackup.Leftovers.psm1 on a scratch tree. Touches
# nothing outside the folder it creates. Run:
#   pwsh -NoProfile -File scripts\windows-maintenance\Test-AustenBackupLeftovers.ps1
[CmdletBinding()]
param([string]$Scratch = (Join-Path ([System.IO.Path]::GetTempPath()) "leftover-test-$PID"))

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'AustenBackup.Leftovers.psm1') -Force

$failures = [System.Collections.Generic.List[string]]::new()
function Assert-True([bool]$Condition, [string]$Message) {
    if (-not $Condition) { $failures.Add($Message); Write-Host "FAIL $Message" } else { Write-Host "ok   $Message" }
}
function New-File([string]$Path, [int]$Bytes = 10) {
    [System.IO.Directory]::CreateDirectory((Split-Path -Parent $Path)) | Out-Null
    [System.IO.File]::WriteAllBytes($Path, [byte[]]::new($Bytes))
}

if (Test-Path -LiteralPath $Scratch) { Remove-Item -LiteralPath $Scratch -Recurse -Force }
$backup = Join-Path $Scratch 'backup'
$liveD = Join-Path $Scratch 'liveD'
$state = Join-Path $Scratch 'state.tsv'
$log = Join-Path $Scratch 'pass.log'

# Live D: has a, b, keep\x. The backup also holds leftovers.
foreach ($rel in 'a.txt', 'b.txt', 'keep\x.txt', 'keep\sub\y.txt', 'Music2\s.mp3') { New-File (Join-Path $liveD $rel) }
foreach ($rel in 'a.txt', 'b.txt', 'keep\x.txt', 'keep\sub\y.txt', 'Music2\s.mp3') { New-File (Join-Path $backup "D\$rel") }
New-File (Join-Path $backup 'D\gone.txt') 100                  # file leftover
New-File (Join-Path $backup 'D\keep\gone2.txt') 100            # file leftover inside a live folder
New-File (Join-Path $backup 'D\Music\one.mp3') 1000            # whole folder leftover
New-File (Join-Path $backup 'D\Music\deep\two.mp3') 1000
New-File (Join-Path $backup 'D\Protected\Bundles\old.bundle') 5000  # protected, never removed
New-File (Join-Path $backup 'Outside\never.txt') 10            # outside any root

$roots = @([pscustomobject]@{ Name = 'D'; Backup = 'D'; Live = $liveD })
$common = @{ BackupRoot = $backup; Roots = $roots; StatePath = $state; LogPath = $log; ProtectedRelPaths = @('Protected\Bundles') }
$t0 = [datetime]::new(2026, 12, 13, 8, 0, 0, [System.DateTimeKind]::Utc)

# 1. Dry run writes no state and reports the three leftovers.
$r = Invoke-AustenLeftoverPass @common -Mode DryRun -NowUtc $t0
Assert-True (-not (Test-Path $state)) 'dry run writes no state'
Assert-True ($r.MissingFiles -eq 4 -and $r.MissingBytes -eq 2200) "dry run finds 4 leftover files, 2200 bytes (got $($r.MissingFiles), $($r.MissingBytes))"

# 2. Weekly Remove passes: nothing goes before 90 days and 12 checks.
for ($week = 0; $week -lt 12; $week++) {
    $r = Invoke-AustenLeftoverPass @common -Mode Remove -NowUtc $t0.AddDays(7 * $week)
}
Assert-True ($r.RemovedFiles -eq 0) 'nothing removed at day 77 (12 checks, under 90 days)'
Assert-True (Test-Path (Join-Path $backup 'D\Music\one.mp3')) 'folder leftover still present at day 77'

# 3. A file that comes back resets its clock.
New-File (Join-Path $liveD 'gone.txt')
$r = Invoke-AustenLeftoverPass @common -Mode Remove -NowUtc $t0.AddDays(84)
Remove-Item (Join-Path $liveD 'gone.txt')
$r = Invoke-AustenLeftoverPass @common -Mode Remove -NowUtc $t0.AddDays(91)
Assert-True ($r.RemovedFiles -eq 3) "day 91 removes the 3 files missing all along (got $($r.RemovedFiles))"
Assert-True (-not (Test-Path (Join-Path $backup 'D\Music'))) 'whole leftover folder and its empty subfolders are gone'
Assert-True (-not (Test-Path (Join-Path $backup 'D\keep\gone2.txt'))) 'leftover file inside a live folder is gone'
Assert-True (Test-Path (Join-Path $backup 'D\gone.txt')) 'file whose original came back keeps a fresh clock'
Assert-True (Test-Path (Join-Path $backup 'D\Protected\Bundles\old.bundle')) 'protected folder untouched'
Assert-True (Test-Path (Join-Path $backup 'Outside\never.txt')) 'files outside the roots untouched'
Assert-True (Test-Path (Join-Path $backup 'D\keep\x.txt')) 'files with an original untouched'
$removedLines = @(Select-String -LiteralPath $log -Pattern '^\S+ LEFTOVER REMOVED file=').Count
Assert-True ($removedLines -eq 3) "one log line per removed file (got $removedLines)"

# 4. An unreachable live root removes nothing and keeps the old clock.
$gone = Join-Path $Scratch 'missing-drive'
$badRoots = @([pscustomobject]@{ Name = 'D'; Backup = 'D'; Live = $gone })
$r = Invoke-AustenLeftoverPass -BackupRoot $backup -Roots $badRoots -StatePath $state -LogPath $log -Mode Remove -NowUtc $t0.AddDays(200)
Assert-True ($r.Roots[0].Skipped -and $r.RemovedFiles -eq 0) 'unreachable live root is skipped, nothing removed'
Assert-True (Test-Path (Join-Path $backup 'D\gone.txt')) 'leftover kept while the root is unreachable'

# 5. A live root that looks mostly empty is skipped.
$emptyish = Join-Path $Scratch 'emptyish'
New-File (Join-Path $emptyish 'only.txt')
$r = Invoke-AustenLeftoverPass -BackupRoot $backup -Roots @([pscustomobject]@{ Name = 'D'; Backup = 'D'; Live = $emptyish }) -StatePath $state -LogPath $log -Mode Remove -NowUtc $t0.AddDays(200)
Assert-True ($r.Roots[0].Skipped -and $r.RemovedFiles -eq 0) "mostly empty live root is skipped (reason: $($r.Roots[0].Reason))"

# 6. A sudden jump in newly missing data holds the root.
$anomaly = Invoke-AustenLeftoverPass @common -Mode Record -NowUtc $t0.AddDays(98) -AnomalyMinBytes 0 -AnomalyFraction 0.0001
Remove-Item (Join-Path $liveD 'Music2') -Recurse
$anomaly = Invoke-AustenLeftoverPass @common -Mode Record -NowUtc $t0.AddDays(105) -AnomalyMinBytes 0 -AnomalyFraction 0.0001
Assert-True ($anomaly.Roots[0].Skipped -and $anomaly.Roots[0].Reason -like 'anomaly*') 'jump in newly missing data holds the root'

# 7. Over the per-pass limit, every removal is held.
$r = Invoke-AustenLeftoverPass @common -Mode Remove -NowUtc $t0.AddDays(400) -MaxRemoveBytes 1 -MinChecks 1
Assert-True ($r.RemovalHeld -and $r.RemovedFiles -eq 0) 'over the per-pass limit, nothing is removed'

Remove-Item -LiteralPath $Scratch -Recurse -Force
if ($failures.Count -gt 0) { Write-Host "$($failures.Count) failed"; exit 1 }
Write-Host 'all passed'
