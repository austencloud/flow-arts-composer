#requires -Version 7.0
# Focused test for Invoke-AustenRobocopy's job-file exclusions and its
# allowance for locked files, on a scratch tree. Run:
#   pwsh -NoProfile -File scripts\windows-maintenance\Test-AustenBackupRobocopy.ps1
[CmdletBinding()]
param([string]$Scratch = (Join-Path ([System.IO.Path]::GetTempPath()) "robocopy-test-$PID"))

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'AustenBackup.Common.psm1') -Force

$failures = [System.Collections.Generic.List[string]]::new()
function Assert-True([bool]$Condition, [string]$Message) {
    if (-not $Condition) { $failures.Add($Message); Write-Host "FAIL $Message" } else { Write-Host "ok   $Message" }
}
function New-File([string]$Path) {
    [System.IO.Directory]::CreateDirectory((Split-Path -Parent $Path)) | Out-Null
    [System.IO.File]::WriteAllText($Path, 'x')
}

if (Test-Path -LiteralPath $Scratch) { Remove-Item -LiteralPath $Scratch -Recurse -Force }
$src = Join-Path $Scratch 'src'
$log = Join-Path $Scratch 'logs\copy.log'
New-File (Join-Path $src 'keep\a.txt')
New-File (Join-Path $src 'app\node_modules\pkg\index.js')
New-File (Join-Path $src 'skip me\b.txt')
New-File (Join-Path $src "$([char]0x3A9)mega\c.txt")
New-File (Join-Path $src 'locked.db')

# Job-file exclusions: a name, a path with a space, and a non-ASCII path.
$exclusions = @('node_modules', (Join-Path $src 'skip me'), (Join-Path $src "$([char]0x3A9)mega"))
$dst1 = Join-Path $Scratch 'dst1'
$estimate = Measure-AustenRobocopyBytes -Source $src -Destination $dst1 -LogPath $log -ExcludeDirectories $exclusions
Assert-True ($estimate -eq 2) "estimate counts only the two kept files (got $estimate bytes)"
$r = Invoke-AustenRobocopy -Source $src -Destination $dst1 -LogPath $log -ExcludeDirectories $exclusions -ExcludeViaJobFile -SkipVerification
Assert-True (Test-Path (Join-Path $dst1 'keep\a.txt')) 'kept file copied'
Assert-True (-not (Test-Path (Join-Path $dst1 'app\node_modules'))) 'excluded name skipped'
Assert-True (-not (Test-Path (Join-Path $dst1 'skip me'))) 'excluded path with a space skipped'
Assert-True (-not (Test-Path (Join-Path $dst1 "$([char]0x3A9)mega"))) 'excluded non-ASCII path skipped'

# A locked file: strict copies fail, an allowance logs it and passes.
$lock = [System.IO.File]::Open((Join-Path $src 'locked.db'), 'Open', 'ReadWrite', 'None')
try {
    $strictFailed = $false
    try {
        Invoke-AustenRobocopy -Source $src -Destination (Join-Path $Scratch 'dst2') -LogPath $log -SkipVerification | Out-Null
    } catch { $strictFailed = $true }
    Assert-True $strictFailed 'a locked file fails a strict copy'

    $r = Invoke-AustenRobocopy -Source $src -Destination (Join-Path $Scratch 'dst3') -LogPath $log -SkipVerification -AllowSourceDrift -MaxFailedFiles 5
    Assert-True (@($r.FailedFiles).Count -eq 1 -and $r.FailedFiles[0] -like '*locked.db') "allowance returns the locked file by name (got $(@($r.FailedFiles) -join ', '))"
    Assert-True (Test-Path (Join-Path $Scratch 'dst3\keep\a.txt')) 'the rest is copied'
    Assert-True ([bool](Select-String -LiteralPath $log -Pattern 'COPY FILE FAILED .*locked\.db')) 'locked file logged by name'

    $overFailed = $false
    New-File (Join-Path $src 'locked2.db')
    $lock2 = [System.IO.File]::Open((Join-Path $src 'locked2.db'), 'Open', 'ReadWrite', 'None')
    try {
        Invoke-AustenRobocopy -Source $src -Destination (Join-Path $Scratch 'dst4') -LogPath $log -SkipVerification -AllowSourceDrift -MaxFailedFiles 1 | Out-Null
    } catch { $overFailed = $true } finally { $lock2.Dispose() }
    Assert-True $overFailed 'more locked files than the allowance fails the copy'
} finally {
    $lock.Dispose()
}

# Build output counts only beside its project file.
$tree = Join-Path $Scratch 'tree'
New-File (Join-Path $tree 'rusty\Cargo.toml')
New-File (Join-Path $tree 'rusty\target\debug\app.exe')
New-File (Join-Path $tree 'Game\Game.uproject')
New-File (Join-Path $tree 'Game\Binaries\Win64\Game.dll')
New-File (Join-Path $tree 'Game\Intermediate\x.obj')
New-File (Join-Path $tree 'Game\Plugins\Wob\Wob.uplugin')
New-File (Join-Path $tree 'Game\Plugins\Wob\Binaries\w.dll')
New-File (Join-Path $tree 'Game\Content\Interactable\Target\BP_WobbleTarget.uasset')
New-File (Join-Path $tree 'Builds\Windows\Game\Binaries\Win64\Game.exe')
New-File (Join-Path $tree 'notes\target\plan.md')
New-File (Join-Path $tree 'skipped\Cargo.toml')
New-File (Join-Path $tree 'skipped\target\x')
New-File (Join-Path $tree 'web\node_modules\pkg\Cargo.toml')
New-File (Join-Path $tree 'web\node_modules\pkg\target\y')
$build = @(Get-AustenBuildOutputPaths -Root $tree -SkipPaths @((Join-Path $tree 'skipped')) -SkipNames @('node_modules'))
$want = @('rusty\target', 'Game\Binaries', 'Game\Intermediate', 'Game\Plugins\Wob\Binaries') | ForEach-Object { Join-Path $tree $_ }
Assert-True ((@($build | Sort-Object) -join '|') -eq (@($want | Sort-Object) -join '|')) "finds only build output beside a project file (got $($build -join ', '))"
Invoke-AustenRobocopy -Source $tree -Destination (Join-Path $Scratch 'treecopy') -LogPath $log -SkipVerification -ExcludeViaJobFile -ExcludeDirectories (@('node_modules') + $build) | Out-Null
Assert-True (Test-Path (Join-Path $Scratch 'treecopy\Game\Content\Interactable\Target\BP_WobbleTarget.uasset')) 'copies an Unreal content folder named Target'
Assert-True (Test-Path (Join-Path $Scratch 'treecopy\Builds\Windows\Game\Binaries\Win64\Game.exe')) 'copies a packaged game''s Binaries'
Assert-True (Test-Path (Join-Path $Scratch 'treecopy\notes\target\plan.md')) 'copies a plain folder named target'
Assert-True (-not (Test-Path (Join-Path $Scratch 'treecopy\rusty\target'))) 'skips Rust target'
Assert-True (-not (Test-Path (Join-Path $Scratch 'treecopy\Game\Binaries'))) 'skips Unreal project Binaries'

Remove-Item -LiteralPath $Scratch -Recurse -Force
if ($failures.Count -gt 0) { Write-Host "$($failures.Count) failed"; exit 1 }
Write-Host 'all passed'
