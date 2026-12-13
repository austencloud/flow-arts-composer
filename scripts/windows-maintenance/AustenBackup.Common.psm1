Set-StrictMode -Version Latest

function Write-AustenBackupLog {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$LogPath,

        [Parameter(Mandatory)]
        [AllowEmptyString()]
        [string]$Message
    )

    $logDirectory = Split-Path -Parent $LogPath
    [System.IO.Directory]::CreateDirectory($logDirectory) | Out-Null

    $line = '{0:o} {1}' -f (Get-Date), $Message
    [System.IO.File]::AppendAllText(
        $LogPath,
        "$line`r`n",
        [System.Text.UTF8Encoding]::new($false)
    )

    $line
}

function Get-AustenBackupFileFingerprint {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$Path
    )

    $shareMode = [System.IO.FileShare]::ReadWrite -bor [System.IO.FileShare]::Delete
    $stream = [System.IO.File]::Open(
        $Path,
        [System.IO.FileMode]::Open,
        [System.IO.FileAccess]::Read,
        $shareMode
    )
    try {
        $sha256 = [System.Security.Cryptography.SHA256]::Create()
        try {
            $hashBytes = $sha256.ComputeHash($stream)
        } finally {
            $sha256.Dispose()
        }

        [pscustomobject]@{
            Length = $stream.Length
            SHA256 = ([System.BitConverter]::ToString($hashBytes)).Replace('-', '')
        }
    } finally {
        $stream.Dispose()
    }
}

function Assert-AustenRobocopyContentEquivalent {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$Source,

        [Parameter(Mandatory)]
        [string]$Destination,

        [Parameter(Mandatory)]
        [string]$DisplaySource,

        [Parameter(Mandatory)]
        [string]$LogPath,

        [Parameter(Mandatory)]
        [AllowEmptyCollection()]
        [AllowEmptyString()]
        [string[]]$RobocopyOutput
    )

    $sourceRoot = [System.IO.Path]::GetFullPath($Source).TrimEnd('\')
    $sourcePrefix = "$sourceRoot\"
    $differencePattern = '^\s*(?<Status>New File|New Dir|Newer|Older|Changed|Tweaked|Modified)\s+(?:\d+)\s+(?<Path>[A-Za-z]:\\.+?)\s*$'
    $differences = @(
        foreach ($line in $RobocopyOutput) {
            if ($line -match $differencePattern) {
                [pscustomobject]@{
                    Status = $Matches.Status
                    Path = $Matches.Path
                }
            }
        }
    )

    if ($differences.Count -eq 0) {
        throw "Robocopy reported source differences for $DisplaySource, but no difference records could be parsed."
    }

    $verifiedFileCount = 0
    $verifiedDirectoryCount = 0
    $verifiedBytes = [long]0
    foreach ($difference in $differences) {
        $reportedPath = [System.IO.Path]::GetFullPath($difference.Path).TrimEnd('\')
        if ($reportedPath.Equals($sourceRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
            $relativePath = ''
        } elseif ($reportedPath.StartsWith($sourcePrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
            $relativePath = $reportedPath.Substring($sourcePrefix.Length)
        } else {
            throw "Robocopy reported a path outside the expected source root: $($difference.Path)"
        }

        $destinationPath = if ([string]::IsNullOrEmpty($relativePath)) {
            $Destination
        } else {
            Join-Path $Destination $relativePath
        }

        if (Test-Path -LiteralPath $reportedPath -PathType Container) {
            if (-not (Test-Path -LiteralPath $destinationPath -PathType Container)) {
                throw "The backup is missing source directory: $relativePath"
            }
            $verifiedDirectoryCount++
            continue
        }

        if (-not (Test-Path -LiteralPath $reportedPath -PathType Leaf)) {
            throw "Robocopy reported a source item that cannot be verified: $relativePath"
        }
        if (-not (Test-Path -LiteralPath $destinationPath -PathType Leaf)) {
            throw "The backup is missing source file: $relativePath"
        }

        $sourceFingerprint = Get-AustenBackupFileFingerprint -Path $reportedPath
        $destinationFingerprint = Get-AustenBackupFileFingerprint -Path $destinationPath
        if ($sourceFingerprint.Length -ne $destinationFingerprint.Length -or
            $sourceFingerprint.SHA256 -ne $destinationFingerprint.SHA256) {
            throw "The backup content differs for source file: $relativePath"
        }

        $verifiedFileCount++
        $verifiedBytes += $sourceFingerprint.Length
    }

    Write-AustenBackupLog `
        -LogPath $LogPath `
        -Message "VERIFY CONTENT_EQUIVALENT source=$DisplaySource files=$verifiedFileCount directories=$verifiedDirectoryCount bytes=$verifiedBytes" |
        Out-Null

    [pscustomobject]@{
        FileCount = $verifiedFileCount
        DirectoryCount = $verifiedDirectoryCount
        Bytes = $verifiedBytes
    }
}

function Invoke-AustenRobocopy {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$Source,

        [Parameter(Mandatory)]
        [string]$Destination,

        [Parameter(Mandatory)]
        [string]$LogPath,

        [string]$DisplaySource = $Source,

        [string[]]$ExcludeDirectories = @(),

        [switch]$Optional,

        [switch]$AllowSourceDrift,

        [switch]$SkipVerification,

        # Pass the exclusions in a robocopy job file instead of on the command
        # line. The whole-E: copy excludes hundreds of worktree paths, more than
        # a Windows command line holds.
        [switch]$ExcludeViaJobFile,

        # A live drive without a snapshot (E:) can hold a few files another
        # program has locked. Up to this many failed files are logged by name
        # and returned instead of failing the run. 0 keeps the strict rule.
        [int]$MaxFailedFiles = 0
    )

    if (-not (Test-Path -LiteralPath $Source -PathType Container)) {
        if ($Optional) {
            Write-AustenBackupLog -LogPath $LogPath -Message "COPY SKIP missing source=$DisplaySource" | Out-Null
            return [pscustomobject]@{
                Source = $DisplaySource
                Destination = $Destination
                Skipped = $true
                CopyExitCode = $null
                VerificationExitCode = $null
                VerificationPassed = $null
                VerificationAttempts = 0
                ReconciliationExitCode = $null
                ContentEquivalentExceptions = 0
                AllowSourceDrift = [bool]$AllowSourceDrift
                FailedFiles = @()
            }
        }

        throw "Required backup source does not exist: $DisplaySource"
    }

    $sourceItem = Get-Item -LiteralPath $Source -Force -ErrorAction Stop
    if ($sourceItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
        throw "Backup source root is a reparse point: $DisplaySource"
    }

    [System.IO.Directory]::CreateDirectory($Destination) | Out-Null

    $baseArguments = @(
        $Source,
        $Destination,
        '/E',
        '/COPY:DAT',
        '/DCOPY:DAT',
        '/XJ',
        # /XJ skips junctions and symbolic links but not AF_UNIX socket files, which
        # are reparse points too (Docker's engine.sock under the Claude app). One in
        # the archive makes the next run's reparse-point guard fail. Found 2026-10-26.
        '/XF',
        '*.sock',
        '/XA:O',
        '/NP',
        '/NFL',
        '/NDL'
    )

    $jobFilePath = $null
    if ($ExcludeDirectories.Count -gt 0) {
        if ($ExcludeViaJobFile) {
            # One file per source, overwritten each run, so a failed run leaves
            # nothing to pile up.
            $sourceKey = ($DisplaySource -replace '[^A-Za-z0-9]+', '-').Trim('-')
            $jobFilePath = Join-Path (Split-Path -Parent $LogPath) "robocopy-exclusions-$sourceKey.rcj"
            $baseArguments += Get-AustenRobocopyExclusionArguments -ExcludeDirectories $ExcludeDirectories -JobFilePath $jobFilePath
        } else {
            $baseArguments += '/XD'
            $baseArguments += $ExcludeDirectories
        }
    }

    # With a failed-file allowance, the copy writes its own log so this run's
    # failures can be read back, then the log is appended to the main one.
    $copyLogPath = if ($MaxFailedFiles -gt 0) { "$LogPath.$([guid]::NewGuid().ToString('N')).part" } else { $LogPath }
    $copyArguments = @($baseArguments) + @(
        '/R:2',
        '/W:3',
        '/MT:16',
        "/LOG+:$copyLogPath"
    )

    $failedFiles = @()
    try {
        Write-AustenBackupLog -LogPath $LogPath -Message "COPY START source=$DisplaySource destination=$Destination" | Out-Null
        & "$env:SystemRoot\System32\robocopy.exe" @copyArguments | Out-Null
        $copyExitCode = $LASTEXITCODE

        if ($MaxFailedFiles -gt 0 -and (Test-Path -LiteralPath $copyLogPath -PathType Leaf)) {
            $copyLog = [System.IO.File]::ReadAllText($copyLogPath)
            [System.IO.File]::AppendAllText($LogPath, $copyLog, [System.Text.UTF8Encoding]::new($false))
            $failedFiles = @(
                [regex]::Matches($copyLog, '(?m)ERROR \d+ \(0x[0-9A-Fa-f]+\) Copying File (?<Path>.+?)\s*$') |
                    ForEach-Object { $_.Groups['Path'].Value } |
                    Sort-Object -Unique
            )
        }
    } finally {
        if ($MaxFailedFiles -gt 0 -and (Test-Path -LiteralPath $copyLogPath -PathType Leaf)) {
            Remove-Item -LiteralPath $copyLogPath -Force
        }
    }

    if ($null -eq $copyExitCode) {
        throw "Robocopy did not return an exit code for $DisplaySource"
    }
    # Bit 16 is a fatal error. Bit 8 means some files failed; that is accepted
    # only under an allowance, and only when every failure was read back.
    $tolerated = (
        $MaxFailedFiles -gt 0 -and
        ($copyExitCode -band 16) -eq 0 -and
        ($copyExitCode -band 8) -ne 0 -and
        $failedFiles.Count -gt 0 -and
        $failedFiles.Count -le $MaxFailedFiles
    )
    if ($copyExitCode -ge 8 -and -not $tolerated) {
        throw "Robocopy failed with exit code $copyExitCode for $DisplaySource (failed files: $($failedFiles.Count))"
    }

    foreach ($failedFile in $failedFiles) {
        Write-AustenBackupLog -LogPath $LogPath -Message "COPY FILE FAILED source=$DisplaySource file=$failedFile" | Out-Null
    }
    $copyStatus = if ($tolerated) { 'PARTIAL' } else { 'OK' }
    $failedSuffix = if ($MaxFailedFiles -gt 0) { " failed=$($failedFiles.Count)" } else { '' }
    Write-AustenBackupLog -LogPath $LogPath -Message "COPY $copyStatus exit=$copyExitCode source=$DisplaySource$failedSuffix" | Out-Null

    $verificationExitCode = $null
    $verificationPassed = $null
    $verificationAttempts = 0
    $reconciliationExitCode = $null
    $contentEquivalentExceptions = 0

    if (-not $SkipVerification) {
        $verificationBaseArguments = @(
            $baseArguments | Where-Object { $_ -ne '/NFL' }
        )
        $verifyArguments = @($verificationBaseArguments) + @(
            '/L',
            '/XX',
            '/BYTES',
            '/FP',
            '/NJH',
            '/NJS',
            '/TEE',
            '/R:0',
            '/W:0',
            "/LOG+:$LogPath"
        )

        Write-AustenBackupLog -LogPath $LogPath -Message "VERIFY START source=$DisplaySource destination=$Destination" | Out-Null
        $verificationOutput = @(& "$env:SystemRoot\System32\robocopy.exe" @verifyArguments)
        $verificationExitCode = $LASTEXITCODE
        $verificationAttempts++

        if ($null -eq $verificationExitCode) {
            throw "Robocopy verification did not return an exit code for $DisplaySource"
        }

        # In list-only mode, bit 1 means a source file is missing or different at
        # the destination. Bit 2 means destination-only extras, which this
        # append-only backup intentionally permits. Source drift may explain bit
        # 1 for the live repository, but it must never hide mismatch or failure
        # bits.
        $hardFailureMask = 4 -bor 8 -bor 16
        if (($verificationExitCode -band $hardFailureMask) -ne 0) {
            throw "Robocopy verification reported a mismatch or failure for $DisplaySource (exit $verificationExitCode)."
        }

        $verificationPassed = ($verificationExitCode -band 1) -eq 0
        if (-not $verificationPassed -and -not $AllowSourceDrift) {
            Write-AustenBackupLog -LogPath $LogPath -Message "RECONCILE START source=$DisplaySource" | Out-Null
            & "$env:SystemRoot\System32\robocopy.exe" @copyArguments | Out-Null
            $reconciliationExitCode = $LASTEXITCODE
            if ($null -eq $reconciliationExitCode -or $reconciliationExitCode -ge 8) {
                throw "Robocopy reconciliation failed with exit code $reconciliationExitCode for $DisplaySource"
            }

            Write-AustenBackupLog -LogPath $LogPath -Message "RECONCILE OK exit=$reconciliationExitCode source=$DisplaySource" | Out-Null
            Write-AustenBackupLog -LogPath $LogPath -Message "VERIFY RETRY source=$DisplaySource destination=$Destination" | Out-Null
            $verificationOutput = @(& "$env:SystemRoot\System32\robocopy.exe" @verifyArguments)
            $verificationExitCode = $LASTEXITCODE
            $verificationAttempts++

            if ($null -eq $verificationExitCode) {
                throw "Robocopy verification retry did not return an exit code for $DisplaySource"
            }
            if (($verificationExitCode -band $hardFailureMask) -ne 0) {
                throw "Robocopy verification retry reported a mismatch or failure for $DisplaySource (exit $verificationExitCode)."
            }
            $verificationPassed = ($verificationExitCode -band 1) -eq 0
        }

        if (-not $verificationPassed -and -not $AllowSourceDrift) {
            $contentVerification = Assert-AustenRobocopyContentEquivalent `
                -Source $Source `
                -Destination $Destination `
                -DisplaySource $DisplaySource `
                -LogPath $LogPath `
                -RobocopyOutput $verificationOutput
            $contentEquivalentExceptions = $contentVerification.FileCount + $contentVerification.DirectoryCount
            $verificationPassed = $true
        }

        $status = if ($verificationPassed) { 'OK' } else { 'SOURCE_DRIFT' }
        Write-AustenBackupLog -LogPath $LogPath -Message "VERIFY $status exit=$verificationExitCode source=$DisplaySource" | Out-Null
    }

    [pscustomobject]@{
        Source = $DisplaySource
        Destination = $Destination
        Skipped = $false
        CopyExitCode = $copyExitCode
        VerificationExitCode = $verificationExitCode
        VerificationPassed = $verificationPassed
        VerificationAttempts = $verificationAttempts
        ReconciliationExitCode = $reconciliationExitCode
        ContentEquivalentExceptions = $contentEquivalentExceptions
        AllowSourceDrift = [bool]$AllowSourceDrift
        FailedFiles = @($failedFiles)
    }
}

function ConvertTo-AustenShadowPath {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$LivePath,

        [Parameter(Mandatory)]
        [string]$ShadowRoot
    )

    $normalizedRoot = $ShadowRoot.TrimEnd('\')
    if ($LivePath.Equals('C:\', [System.StringComparison]::OrdinalIgnoreCase)) {
        return "$normalizedRoot\"
    }

    if (-not $LivePath.StartsWith('C:\', [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Only absolute C: paths can be mapped to the C: shadow copy: $LivePath"
    }

    "$normalizedRoot\$($LivePath.Substring(3))"
}

# Exclusions for a long list: a robocopy job file, because a Windows command
# line cannot hold hundreds of paths. Robocopy reads a job file only as 8-bit
# text (a UTF-16 file is rejected outright), so it carries the ASCII entries
# and any other entry goes on the command line, where robocopy merges both.
function Get-AustenRobocopyExclusionArguments {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][AllowEmptyCollection()][string[]]$ExcludeDirectories,
        [Parameter(Mandatory)][string]$JobFilePath
    )

    $ascii = @($ExcludeDirectories | Where-Object { $_ -match '^[\x20-\x7E]+$' })
    $other = @($ExcludeDirectories | Where-Object { $_ -notmatch '^[\x20-\x7E]+$' })
    $arguments = @()
    if ($other.Count -gt 0) {
        $arguments += '/XD'
        $arguments += $other
    }
    if ($ascii.Count -gt 0) {
        $jobLines = @('/XD') + @($ascii | ForEach-Object { "`t$_" })
        [System.IO.Directory]::CreateDirectory((Split-Path -Parent $JobFilePath)) | Out-Null
        [System.IO.File]::WriteAllLines($JobFilePath, [string[]]$jobLines, [System.Text.UTF8Encoding]::new($false))
        $arguments += "/JOB:$JobFilePath"
    }
    $arguments
}

# Git worktrees on a drive, the same list for the prep step (which stages
# each one's uncommitted work) and the protected copy (which leaves the
# checkouts out): E:\worktrees\<group>\<name>, <repo>\.claude\worktrees\<name>,
# and top-level folders whose .git is a file (a linked worktree).
function Get-AustenGitWorktreePaths {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$DriveRoot)

    $root = $DriveRoot.TrimEnd('\') + '\'
    $isPlainDir = {
        param($item)
        $item -is [System.IO.DirectoryInfo] -and -not ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint)
    }
    $hasGit = { param([string]$path) Test-Path -LiteralPath (Join-Path $path '.git') }

    $found = [System.Collections.Generic.List[string]]::new()
    $worktreesRoot = Join-Path $root 'worktrees'
    if (Test-Path -LiteralPath $worktreesRoot -PathType Container) {
        foreach ($group in Get-ChildItem -LiteralPath $worktreesRoot -Directory -Force -ErrorAction Stop) {
            if (-not (& $isPlainDir $group)) { continue }
            foreach ($wt in Get-ChildItem -LiteralPath $group.FullName -Directory -Force -ErrorAction Stop) {
                if ((& $isPlainDir $wt) -and (& $hasGit $wt.FullName)) { $found.Add($wt.FullName) }
            }
        }
    }
    foreach ($top in Get-ChildItem -LiteralPath $root -Directory -Force -ErrorAction Stop) {
        if (-not (& $isPlainDir $top) -or $top.FullName -eq $worktreesRoot) { continue }
        if (Test-Path -LiteralPath (Join-Path $top.FullName '.git') -PathType Leaf) {
            $found.Add($top.FullName)
            continue
        }
        $nested = Join-Path $top.FullName '.claude\worktrees'
        if (Test-Path -LiteralPath $nested -PathType Container) {
            foreach ($wt in Get-ChildItem -LiteralPath $nested -Directory -Force -ErrorAction Stop) {
                if ((& $isPlainDir $wt) -and (& $hasGit $wt.FullName)) { $found.Add($wt.FullName) }
            }
        }
    }
    $found
}

# Build output that only counts as build output beside its project file: a
# Rust `target` beside Cargo.toml, and Unreal `Binaries`, `Intermediate` and
# `DerivedDataCache` beside a .uproject or .uplugin. Elsewhere those are
# ordinary folder names (an Unreal content folder called Target, a packaged
# game's Binaries), so the copy keeps them. Returns full paths. The walk skips
# SkipPaths, folders named in SkipNames (already left out by name), junctions
# and folders it cannot read.
function Get-AustenBuildOutputPaths {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$Root,
        [string[]]$SkipPaths = @(),
        [string[]]$SkipNames = @()
    )

    $ignoreCase = [System.StringComparer]::OrdinalIgnoreCase
    $skipPathSet = [System.Collections.Generic.HashSet[string]]::new($ignoreCase)
    foreach ($path in $SkipPaths) { [void]$skipPathSet.Add($path.TrimEnd('\')) }
    $skipNameSet = [System.Collections.Generic.HashSet[string]]::new([string[]]@($SkipNames), $ignoreCase)
    $unrealNames = [System.Collections.Generic.HashSet[string]]::new([string[]]@('Binaries', 'Intermediate', 'DerivedDataCache'), $ignoreCase)
    $hasFile = {
        param([string]$dir, [string]$pattern)
        try { foreach ($f in [System.IO.Directory]::EnumerateFiles($dir, $pattern)) { return $true } } catch { }
        $false
    }

    $found = [System.Collections.Generic.List[string]]::new()
    $stack = [System.Collections.Generic.Stack[string]]::new()
    $stack.Push($Root)
    while ($stack.Count -gt 0) {
        $dir = $stack.Pop()
        try { $subdirectories = [System.IO.DirectoryInfo]::new($dir).GetDirectories() } catch { continue }
        $isUnrealProject = $null
        foreach ($sub in $subdirectories) {
            if ($sub.Attributes -band [System.IO.FileAttributes]::ReparsePoint) { continue }
            if ($skipPathSet.Contains($sub.FullName) -or $skipNameSet.Contains($sub.Name)) { continue }
            if ($sub.Name -eq 'target' -and (& $hasFile $dir 'Cargo.toml')) { $found.Add($sub.FullName); continue }
            if ($unrealNames.Contains($sub.Name)) {
                if ($null -eq $isUnrealProject) { $isUnrealProject = (& $hasFile $dir '*.uproject') -or (& $hasFile $dir '*.uplugin') }
                if ($isUnrealProject) { $found.Add($sub.FullName); continue }
            }
            $stack.Push($sub.FullName)
        }
    }
    $found
}

# Bytes a copy would write, from a list-only robocopy pass with the same
# exclusions. Reads both trees; copies nothing.
function Measure-AustenRobocopyBytes {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$Source,
        [Parameter(Mandatory)][string]$Destination,
        [Parameter(Mandatory)][string]$LogPath,
        [string[]]$ExcludeDirectories = @()
    )

    $jobFilePath = Join-Path (Split-Path -Parent $LogPath) 'robocopy-estimate.rcj'
    $arguments = @(
        $Source, $Destination, '/E', '/L', '/BYTES', '/XJ', '/XF', '*.sock', '/XA:O',
        '/NFL', '/NDL', '/NJH', '/NP', '/R:0', '/W:0', '/MT:16'
    ) + @(Get-AustenRobocopyExclusionArguments -ExcludeDirectories $ExcludeDirectories -JobFilePath $jobFilePath)
    $output = @(& "$env:SystemRoot\System32\robocopy.exe" @arguments)
    $exitCode = $LASTEXITCODE
    if ($null -eq $exitCode -or ($exitCode -band 16) -ne 0) {
        throw "Robocopy estimate failed with exit code $exitCode for $Source"
    }
    $bytesLine = $output | Where-Object { $_ -match '^\s*Bytes\s*:\s*(\d+)\s+(\d+)' } | Select-Object -Last 1
    if ($null -eq $bytesLine -or $bytesLine -notmatch '^\s*Bytes\s*:\s*(\d+)\s+(\d+)') {
        throw "Robocopy estimate summary could not be read for $Source"
    }
    [long]$Matches[2]
}

Export-ModuleMember -Function @(
    'Write-AustenBackupLog',
    'Get-AustenBackupFileFingerprint',
    'Invoke-AustenRobocopy',
    'ConvertTo-AustenShadowPath',
    'Get-AustenGitWorktreePaths',
    'Get-AustenBuildOutputPaths',
    'Measure-AustenRobocopyBytes'
)
