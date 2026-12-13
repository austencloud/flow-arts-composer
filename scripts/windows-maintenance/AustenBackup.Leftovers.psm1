Set-StrictMode -Version Latest

# Leftovers: backup files whose original is gone from the live drive.
#
# The nightly copy never deletes, so a moved or deleted folder stays on F:
# forever. That is how F: filled on 2026-12-12 (286 GB of leftovers). Once a
# week this pass records when each backup file or folder was first seen with
# no original. In Remove mode it deletes the backup copy only after the
# original has been missing on every check for MinAgeDays and at least
# MinChecks checks, which gives three months to notice an accidental delete.
#
# Guards:
# - Only inside the mapped roots under the backup root (C\User\Austen, D, E).
# - A root is skipped when its live drive is unreachable or looks mostly empty.
# - After the first pass for a root, a jump in newly missing data above
#   AnomalyFraction of that root holds the whole root for a human.
# - The original is checked again at the moment of deletion.
# - Reparse points are never followed or removed.
# - Protected folders (the archived Git bundles, which have their own
#   retention rule) are never touched.
# - More than MaxRemoveBytes due in one pass holds every removal for a human.
# - One log line per removed file.

$script:Enumeration = [System.IO.EnumerationOptions]::new()
$script:Enumeration.AttributesToSkip = [System.IO.FileAttributes]0
$script:Enumeration.IgnoreInaccessible = $false
$script:Enumeration.RecurseSubdirectories = $false

function Write-LeftoverLog {
    param([string]$LogPath, [string]$Message)
    if ([string]::IsNullOrEmpty($LogPath)) { return }
    $line = '{0:o} {1}' -f (Get-Date), $Message
    [System.IO.File]::AppendAllText($LogPath, "$line`r`n", [System.Text.UTF8Encoding]::new($false))
}

function Test-IsReparsePoint {
    param([System.IO.FileSystemInfo]$Item)
    ($Item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0
}

# Size of a backup folder, without following reparse points. Returns $null
# when the folder holds a reparse point or cannot be read, so the caller
# leaves it alone.
function Measure-BackupFolder {
    param([string]$Path)
    $files = [long]0
    $bytes = [long]0
    $stack = [System.Collections.Generic.Stack[string]]::new()
    $stack.Push($Path)
    try {
        while ($stack.Count -gt 0) {
            $dir = [System.IO.DirectoryInfo]::new($stack.Pop())
            foreach ($entry in $dir.EnumerateFileSystemInfos('*', $script:Enumeration)) {
                if (Test-IsReparsePoint $entry) { return $null }
                if ($entry -is [System.IO.DirectoryInfo]) {
                    $stack.Push($entry.FullName)
                } else {
                    $files++
                    $bytes += ([System.IO.FileInfo]$entry).Length
                }
            }
        }
    } catch {
        return $null
    }
    [pscustomobject]@{ Files = $files; Bytes = $bytes }
}

function Read-LeftoverState {
    param([string]$StatePath)
    $roots = @{}
    $entries = @{}
    if (-not (Test-Path -LiteralPath $StatePath -PathType Leaf)) {
        return [pscustomobject]@{ Roots = $roots; Entries = $entries }
    }
    foreach ($line in [System.IO.File]::ReadLines($StatePath)) {
        if ([string]::IsNullOrWhiteSpace($line)) { continue }
        $parts = $line.Split("`t")
        if ($parts[0] -eq '#root') {
            $roots[$parts[1]] = [pscustomobject]@{ Name = $parts[1]; BaselineUtc = [datetime]::Parse($parts[2], $null, 'RoundtripKind') }
            continue
        }
        if ($parts.Count -lt 7) { throw "Leftover state line is malformed: $line" }
        $entry = [pscustomobject]@{
            Root = $parts[0]
            Kind = $parts[1]
            RelPath = $parts[2]
            FirstMissingUtc = [datetime]::Parse($parts[3], $null, 'RoundtripKind')
            Checks = [int]$parts[4]
            Files = [long]$parts[5]
            Bytes = [long]$parts[6]
        }
        $entries[("$($entry.Root)|$($entry.RelPath)").ToLowerInvariant()] = $entry
    }
    [pscustomobject]@{ Roots = $roots; Entries = $entries }
}

function Write-LeftoverState {
    param([string]$StatePath, [hashtable]$Roots, [System.Collections.IEnumerable]$Entries)
    $lines = [System.Collections.Generic.List[string]]::new()
    foreach ($root in $Roots.Values | Sort-Object Name) {
        $lines.Add("#root`t$($root.Name)`t$($root.BaselineUtc.ToString('o'))")
    }
    foreach ($e in $Entries | Sort-Object Root, RelPath) {
        if ($e.RelPath.Contains("`t") -or $e.RelPath.Contains("`n")) { continue }
        $lines.Add(("{0}`t{1}`t{2}`t{3}`t{4}`t{5}`t{6}" -f $e.Root, $e.Kind, $e.RelPath, $e.FirstMissingUtc.ToString('o'), $e.Checks, $e.Files, $e.Bytes))
    }
    $temp = "$StatePath.new"
    [System.IO.File]::WriteAllLines($temp, [string[]]$lines, [System.Text.UTF8Encoding]::new($false))
    Move-Item -LiteralPath $temp -Destination $StatePath -Force
}

# Walks one backup root against its live root. Returns the missing entries
# and the root's total backup bytes, or a skip reason.
function Find-RootLeftovers {
    param(
        [string]$Name,
        [string]$BackupPath,
        [string]$LivePath,
        [string[]]$ProtectedRelPaths,
        [double]$MostlyEmptyFraction
    )

    $result = [ordered]@{
        Name = $Name; Skipped = $false; Reason = $null
        TotalBytes = [long]0; Missing = [System.Collections.Generic.List[object]]::new(); Unreadable = 0
    }

    if (-not [System.IO.Directory]::Exists($BackupPath)) {
        $result.Skipped = $true; $result.Reason = 'no backup folder'
        return [pscustomobject]$result
    }
    if (-not [System.IO.Directory]::Exists($LivePath)) {
        $result.Skipped = $true; $result.Reason = "live root unreachable: $LivePath"
        return [pscustomobject]$result
    }

    try {
        $liveTop = @([System.IO.DirectoryInfo]::new($LivePath).EnumerateFileSystemInfos('*', $script:Enumeration))
        $backupTop = @([System.IO.DirectoryInfo]::new($BackupPath).EnumerateFileSystemInfos('*', $script:Enumeration))
    } catch {
        $result.Skipped = $true; $result.Reason = "top level unreadable: $($_.Exception.Message)"
        return [pscustomobject]$result
    }
    $liveTopNames = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    foreach ($item in $liveTop) { [void]$liveTopNames.Add($item.Name) }
    $missingTop = @($backupTop | Where-Object { -not $liveTopNames.Contains($_.Name) }).Count
    if ($liveTop.Count -eq 0 -or ($backupTop.Count -ge 4 -and ($missingTop / $backupTop.Count) -gt $MostlyEmptyFraction)) {
        $result.Skipped = $true
        $result.Reason = "live root looks mostly empty: $missingTop of $($backupTop.Count) top-level backup items have no original"
        return [pscustomobject]$result
    }

    $protected = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    # Folders above a protected one: never counted as one leftover; walked
    # instead, so everything but the protected folder is still checked.
    $protectedAncestors = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    foreach ($p in $ProtectedRelPaths) {
        $trimmed = $p.Trim('\')
        [void]$protected.Add($trimmed)
        $parts = $trimmed.Split('\')
        for ($i = 1; $i -lt $parts.Count; $i++) { [void]$protectedAncestors.Add(($parts[0..($i - 1)] -join '\')) }
    }

    # Each stack item: relative path, and whether its live folder is missing.
    $stack = [System.Collections.Generic.Stack[object]]::new()
    $stack.Push(@('', $false))
    while ($stack.Count -gt 0) {
        $rel, $liveMissing = $stack.Pop()
        if ($rel -ne '' -and $protected.Contains($rel)) { continue }
        $bdir = if ($rel -eq '') { $BackupPath } else { Join-Path $BackupPath $rel }
        $ldir = if ($rel -eq '') { $LivePath } else { Join-Path $LivePath $rel }

        try {
            $liveItems = @{}
            if (-not $liveMissing) {
                foreach ($item in [System.IO.DirectoryInfo]::new($ldir).EnumerateFileSystemInfos('*', $script:Enumeration)) {
                    $liveItems[$item.Name.ToLowerInvariant()] = $item
                }
            }
            $backupItems = @([System.IO.DirectoryInfo]::new($bdir).EnumerateFileSystemInfos('*', $script:Enumeration))
        } catch {
            # Cannot compare this folder: treat everything in it as present.
            $result.Unreadable++
            continue
        }

        foreach ($b in $backupItems) {
            if (Test-IsReparsePoint $b) { continue }
            $childRel = if ($rel -eq '') { $b.Name } else { "$rel\$($b.Name)" }
            $live = $liveItems[$b.Name.ToLowerInvariant()]
            $isDir = $b -is [System.IO.DirectoryInfo]

            if ($null -ne $live) {
                if ($isDir) {
                    # A live file where the backup has a folder: leave it alone.
                    if ($live -is [System.IO.DirectoryInfo]) { $stack.Push(@($childRel, $false)) }
                } else {
                    $result.TotalBytes += ([System.IO.FileInfo]$b).Length
                }
                continue
            }

            if ($protected.Contains($childRel)) { continue }
            if ($isDir -and $protectedAncestors.Contains($childRel)) {
                $stack.Push(@($childRel, $true))
                continue
            }
            if ($isDir) {
                $size = Measure-BackupFolder -Path $b.FullName
                if ($null -eq $size) { $result.Unreadable++; continue }
                $result.TotalBytes += $size.Bytes
                $result.Missing.Add([pscustomobject]@{ Root = $Name; Kind = 'D'; RelPath = $childRel; Files = $size.Files; Bytes = $size.Bytes })
            } else {
                $len = ([System.IO.FileInfo]$b).Length
                $result.TotalBytes += $len
                $result.Missing.Add([pscustomobject]@{ Root = $Name; Kind = 'F'; RelPath = $childRel; Files = 1; Bytes = $len })
            }
        }
    }
    [pscustomobject]$result
}

function Remove-LeftoverEntry {
    param($Entry, [string]$BackupPath, [string]$LivePath, [string]$LogPath)
    $backupItem = Join-Path $BackupPath $Entry.RelPath
    $liveItem = Join-Path $LivePath $Entry.RelPath
    $since = $Entry.FirstMissingUtc.ToString('yyyy-MM-dd')
    $removed = [ordered]@{ Files = [long]0; Bytes = [long]0 }

    # The original must still be missing right now.
    if ([System.IO.File]::Exists($liveItem) -or [System.IO.Directory]::Exists($liveItem)) {
        Write-LeftoverLog $LogPath "LEFTOVER KEPT path=$backupItem reason=original is back"
        return [pscustomobject]$removed
    }

    if ($Entry.Kind -eq 'F') {
        $info = [System.IO.FileInfo]::new($backupItem)
        if (-not $info.Exists -or (Test-IsReparsePoint $info)) { return [pscustomobject]$removed }
        $len = $info.Length
        $info.Delete()
        $removed.Files++; $removed.Bytes += $len
        Write-LeftoverLog $LogPath "LEFTOVER REMOVED file=$backupItem bytes=$len missing_since=$since"
        return [pscustomobject]$removed
    }

    $root = [System.IO.DirectoryInfo]::new($backupItem)
    if (-not $root.Exists -or (Test-IsReparsePoint $root)) { return [pscustomobject]$removed }
    if ($null -eq (Measure-BackupFolder -Path $backupItem)) {
        Write-LeftoverLog $LogPath "LEFTOVER KEPT path=$backupItem reason=holds a reparse point or cannot be read"
        return [pscustomobject]$removed
    }
    $dirs = [System.Collections.Generic.List[string]]::new()
    $stack = [System.Collections.Generic.Stack[string]]::new()
    $stack.Push($backupItem)
    while ($stack.Count -gt 0) {
        $dir = $stack.Pop()
        $dirs.Add($dir)
        foreach ($entry in [System.IO.DirectoryInfo]::new($dir).EnumerateFileSystemInfos('*', $script:Enumeration)) {
            if ($entry -is [System.IO.DirectoryInfo]) { $stack.Push($entry.FullName); continue }
            $len = ([System.IO.FileInfo]$entry).Length
            $entry.Delete()
            $removed.Files++; $removed.Bytes += $len
            Write-LeftoverLog $LogPath "LEFTOVER REMOVED file=$($entry.FullName) bytes=$len missing_since=$since"
        }
    }
    # Deepest first; only folders that are now empty.
    foreach ($dir in ($dirs | Sort-Object Length -Descending)) {
        if (-not [System.IO.Directory]::EnumerateFileSystemEntries($dir).GetEnumerator().MoveNext()) {
            [System.IO.Directory]::Delete($dir, $false)
        }
    }
    [pscustomobject]$removed
}

function Invoke-AustenLeftoverPass {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$BackupRoot,
        [Parameter(Mandatory)][object[]]$Roots,
        [Parameter(Mandatory)][string]$StatePath,
        [ValidateSet('DryRun', 'Record', 'Remove')][string]$Mode = 'DryRun',
        [string]$LogPath,
        [string]$ReportPath,
        [string[]]$ProtectedRelPaths = @(),
        [datetime]$NowUtc = [datetime]::UtcNow,
        [int]$MinAgeDays = 90,
        [int]$MinChecks = 12,
        [long]$MaxRemoveBytes = 500GB,
        [double]$MostlyEmptyFraction = 0.5,
        [double]$AnomalyFraction = 0.25,
        [long]$AnomalyMinBytes = 50GB
    )

    $backupRootFull = [System.IO.Path]::GetFullPath($BackupRoot).TrimEnd('\')
    $state = Read-LeftoverState -StatePath $StatePath
    $newRoots = @{}
    foreach ($k in $state.Roots.Keys) { $newRoots[$k] = $state.Roots[$k] }
    $kept = [System.Collections.Generic.List[object]]::new()
    $summary = [ordered]@{
        Mode = $Mode; StartedAt = (Get-Date).ToString('o'); CompletedAt = $null
        Roots = [System.Collections.Generic.List[object]]::new()
        MissingFiles = [long]0; MissingBytes = [long]0
        DueFiles = [long]0; DueBytes = [long]0
        RemovedFiles = [long]0; RemovedBytes = [long]0
        RemovalHeld = $false; Passed = $false
    }
    Write-LeftoverLog $LogPath "LEFTOVER PASS START mode=$Mode"

    $live = @{}
    foreach ($root in $Roots) {
        $backupPath = [System.IO.Path]::GetFullPath((Join-Path $backupRootFull $root.Backup)).TrimEnd('\')
        if (-not $backupPath.StartsWith("$backupRootFull\", [System.StringComparison]::OrdinalIgnoreCase)) {
            throw "Leftover root is outside the backup root: $backupPath"
        }
        $live[$root.Name] = [pscustomobject]@{ BackupPath = $backupPath; LivePath = $root.Live }
        $prevForRoot = @($state.Entries.Values | Where-Object { $_.Root -eq $root.Name })
        $found = Find-RootLeftovers -Name $root.Name -BackupPath $backupPath -LivePath $root.Live `
            -ProtectedRelPaths $ProtectedRelPaths -MostlyEmptyFraction $MostlyEmptyFraction

        $rootSummary = [ordered]@{
            Name = $root.Name; Skipped = $found.Skipped; Reason = $found.Reason
            TotalBytes = $found.TotalBytes; MissingFiles = [long]0; MissingBytes = [long]0
            NewMissingBytes = [long]0; Unreadable = $found.Unreadable
        }

        if (-not $found.Skipped) {
            $prevKeys = @{}
            foreach ($p in $prevForRoot) { $prevKeys[("$($p.Root)|$($p.RelPath)").ToLowerInvariant()] = $p }
            $merged = foreach ($m in $found.Missing) {
                $key = ("$($m.Root)|$($m.RelPath)").ToLowerInvariant()
                $prev = $prevKeys[$key]
                if ($null -ne $prev -and $prev.Kind -eq $m.Kind) {
                    $first = $prev.FirstMissingUtc; $checks = $prev.Checks + 1
                } else {
                    $first = $NowUtc; $checks = 1
                    $rootSummary.NewMissingBytes += $m.Bytes
                }
                [pscustomobject]@{ Root = $m.Root; Kind = $m.Kind; RelPath = $m.RelPath; FirstMissingUtc = $first; Checks = $checks; Files = $m.Files; Bytes = $m.Bytes }
            }
            $merged = @($merged)
            $hasBaseline = $state.Roots.ContainsKey($root.Name)
            if ($hasBaseline -and $found.TotalBytes -gt 0 -and
                $rootSummary.NewMissingBytes -gt $AnomalyMinBytes -and
                ($rootSummary.NewMissingBytes / $found.TotalBytes) -gt $AnomalyFraction) {
                $rootSummary.Skipped = $true
                $rootSummary.Reason = ('anomaly: {0:N1} GB newly missing of {1:N1} GB' -f ($rootSummary.NewMissingBytes / 1GB), ($found.TotalBytes / 1GB))
            } else {
                if (-not $hasBaseline) { $newRoots[$root.Name] = [pscustomobject]@{ Name = $root.Name; BaselineUtc = $NowUtc } }
                foreach ($e in $merged) {
                    $e | Add-Member -NotePropertyName Confirmed -NotePropertyValue $true
                    $kept.Add($e)
                    $rootSummary.MissingFiles += $e.Files
                    $rootSummary.MissingBytes += $e.Bytes
                }
            }
        }

        if ($rootSummary.Skipped) {
            Write-LeftoverLog $LogPath "LEFTOVER ROOT SKIPPED root=$($root.Name) reason=$($rootSummary.Reason)"
            # Carry the old entries unchanged: a skipped check is not evidence.
            foreach ($p in $prevForRoot) {
                $p | Add-Member -NotePropertyName Confirmed -NotePropertyValue $false -Force
                $kept.Add($p)
            }
        }
        $summary.Roots.Add([pscustomobject]$rootSummary)
        $summary.MissingFiles += $rootSummary.MissingFiles
        $summary.MissingBytes += $rootSummary.MissingBytes
    }

    $due = @($kept | Where-Object {
        $_.Confirmed -and $_.Checks -ge $MinChecks -and ($NowUtc - $_.FirstMissingUtc).TotalDays -ge $MinAgeDays
    })
    foreach ($e in $due) { $summary.DueFiles += $e.Files; $summary.DueBytes += $e.Bytes }

    $removedKeys = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    if ($Mode -eq 'Remove' -and $due.Count -gt 0) {
        if ($summary.DueBytes -gt $MaxRemoveBytes) {
            $summary.RemovalHeld = $true
            Write-LeftoverLog $LogPath ('LEFTOVER REMOVAL HELD due={0:N1} GB limit={1:N1} GB' -f ($summary.DueBytes / 1GB), ($MaxRemoveBytes / 1GB))
        } else {
            foreach ($e in $due) {
                $paths = $live[$e.Root]
                $r = Remove-LeftoverEntry -Entry $e -BackupPath $paths.BackupPath -LivePath $paths.LivePath -LogPath $LogPath
                $summary.RemovedFiles += $r.Files
                $summary.RemovedBytes += $r.Bytes
                if ($r.Files -gt 0 -or $e.Files -eq 0) { [void]$removedKeys.Add("$($e.Root)|$($e.RelPath)") }
            }
        }
    } elseif ($due.Count -gt 0) {
        foreach ($e in $due) {
            Write-LeftoverLog $LogPath "LEFTOVER DUE root=$($e.Root) path=$($e.RelPath) files=$($e.Files) bytes=$($e.Bytes) missing_since=$($e.FirstMissingUtc.ToString('yyyy-MM-dd'))"
        }
    }

    $remaining = @($kept | Where-Object { -not $removedKeys.Contains("$($_.Root)|$($_.RelPath)") })
    if ($Mode -ne 'DryRun') {
        Write-LeftoverState -StatePath $StatePath -Roots $newRoots -Entries $remaining
    }
    if (-not [string]::IsNullOrEmpty($ReportPath)) {
        $remaining | Sort-Object Bytes -Descending |
            Select-Object Root, Kind, RelPath, @{ n = 'FirstMissing'; e = { $_.FirstMissingUtc.ToString('yyyy-MM-dd') } }, Checks, Files, @{ n = 'GB'; e = { [math]::Round($_.Bytes / 1GB, 3) } } |
            Export-Csv -LiteralPath $ReportPath -NoTypeInformation -Encoding utf8
    }

    $summary.CompletedAt = (Get-Date).ToString('o')
    $summary.Passed = $true
    Write-LeftoverLog $LogPath ('LEFTOVER PASS COMPLETE mode={0} missing={1:N1} GB due={2:N1} GB removed={3:N1} GB held={4}' -f $Mode, ($summary.MissingBytes / 1GB), ($summary.DueBytes / 1GB), ($summary.RemovedBytes / 1GB), $summary.RemovalHeld)
    [pscustomobject]$summary
}

Export-ModuleMember -Function 'Invoke-AustenLeftoverPass'
