#requires -Version 7.0
# Focused test for the worktree staging in Invoke-AustenBackupPrep.ps1 and the
# worktree discovery in AustenBackup.Common.psm1, on a scratch git repository.
# Loads the prep script's functions without running the prep. Run:
#   pwsh -NoProfile -File scripts\windows-maintenance\Test-AustenBackupWorktreeStage.ps1
[CmdletBinding()]
param([string]$Scratch = (Join-Path ([System.IO.Path]::GetTempPath()) "worktree-stage-test-$PID"))

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'AustenBackup.Common.psm1') -Force
$gitPath = 'C:\Program Files\Git\cmd\git.exe'

# Define the prep script's staging functions here.
$ast = [System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot 'Invoke-AustenBackupPrep.ps1'), [ref]$null, [ref]$null)
foreach ($name in 'Invoke-WorktreeGit', 'Set-StagedText', 'Update-WorktreeStage') {
    $fn = $ast.Find({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $name }, $true)
    . ([scriptblock]::Create($fn.Extent.Text))
}

$failures = [System.Collections.Generic.List[string]]::new()
function Assert-True([bool]$Condition, [string]$Message) {
    if (-not $Condition) { $failures.Add($Message); Write-Host "FAIL $Message" } else { Write-Host "ok   $Message" }
}
function Git([string]$Path) { & $gitPath -C $Path @args 2>&1 | Out-Null; if ($LASTEXITCODE -ne 0) { throw "git $args failed" } }

if (Test-Path -LiteralPath $Scratch) { Remove-Item -LiteralPath $Scratch -Recurse -Force }
$drive = Join-Path $Scratch 'drive'
$repo = Join-Path $drive 'myrepo'
New-Item -ItemType Directory -Force $repo | Out-Null
Git $repo init -q -b main
Git $repo config user.email t@example.invalid
Git $repo config user.name test
Set-Content (Join-Path $repo 'tracked.txt') 'one'
Set-Content (Join-Path $repo '.gitignore') 'ignored/'
Set-Content (Join-Path $repo 'doomed.txt') 'old content'
Git $repo add .
Git $repo commit -q -m init
$wt = Join-Path $drive 'worktrees\myrepo\feature'
Git $repo worktree add -q -b feature $wt
$linked = Join-Path $drive 'myrepo-linked'
Git $repo worktree add -q -b linked $linked
$nested = Join-Path $repo '.claude\worktrees\agent-1'
Git $repo worktree add -q -b agent $nested
New-Item -ItemType Directory -Force (Join-Path $drive 'worktrees\myrepo\plain-folder') | Out-Null

# Discovery.
$found = @(Get-AustenGitWorktreePaths -DriveRoot $drive)
Assert-True ($found -contains $wt) 'finds a worktree under worktrees\<group>'
Assert-True ($found -contains $linked) 'finds a top-level linked worktree'
Assert-True ($found -contains $nested) 'finds a worktree under .claude\worktrees'
Assert-True (-not ($found -contains $repo)) 'the main repository is not a worktree'
Assert-True (-not ($found | Where-Object { $_ -like '*plain-folder' })) 'a plain folder is not a worktree'

# Staging.
Set-Content (Join-Path $wt 'tracked.txt') 'changed'
Remove-Item (Join-Path $wt 'doomed.txt')
New-Item -ItemType Directory -Force (Join-Path $wt 'notes') | Out-Null
Set-Content (Join-Path $wt 'notes\idea.md') 'untracked idea'
New-Item -ItemType Directory -Force (Join-Path $wt 'ignored') | Out-Null
Set-Content (Join-Path $wt 'ignored\cache.bin') 'cache'
$stage = Join-Path $Scratch 'stage\feature'
$stats = Update-WorktreeStage -Worktree $wt -Destination $stage
Assert-True ((Get-Content (Join-Path $stage 'branch.txt')) -eq 'feature') 'records the branch'
Assert-True ((Get-Content (Join-Path $stage 'working-tree.patch') -Raw) -match '\+changed') 'patch holds the uncommitted change'
Assert-True ((Get-Content (Join-Path $stage 'deleted.txt')) -contains 'doomed.txt') 'lists a deleted file'
Assert-True (-not ((Get-Content (Join-Path $stage 'working-tree.patch') -Raw) -match 'old content')) 'patch leaves out the deleted file content'
Assert-True (Test-Path (Join-Path $stage 'untracked\notes\idea.md')) 'copies an untracked file'
Assert-True (-not (Test-Path (Join-Path $stage 'untracked\ignored'))) 'skips ignored files'
Assert-True ($stats.UntrackedFiles -eq 1) "counts 1 untracked file (got $($stats.UntrackedFiles))"

# The patch is rewritten only when it changes, so the nightly copy stays quiet.
$before = (Get-Item (Join-Path $stage 'working-tree.patch')).LastWriteTimeUtc
Start-Sleep -Milliseconds 1100
$null = Update-WorktreeStage -Worktree $wt -Destination $stage
Assert-True ((Get-Item (Join-Path $stage 'working-tree.patch')).LastWriteTimeUtc -eq $before) 'unchanged patch is not rewritten'

# A file that gets committed leaves the untracked copy.
Git $wt add notes/idea.md
Git $wt commit -q -m idea
$null = Update-WorktreeStage -Worktree $wt -Destination $stage
Assert-True (-not (Test-Path (Join-Path $stage 'untracked\notes\idea.md'))) 'a committed file leaves the untracked copy'

# The patch applies to a fresh checkout of the recorded HEAD.
$restore = Join-Path $Scratch 'restore'
Git $repo worktree add -q --detach $restore (Get-Content (Join-Path $stage 'head.txt'))
Git $restore apply (Join-Path $stage 'working-tree.patch')
foreach ($gone in Get-Content (Join-Path $stage 'deleted.txt')) { Remove-Item (Join-Path $restore $gone) }
Assert-True ((Get-Content (Join-Path $restore 'tracked.txt')) -eq 'changed') 'the patch restores the uncommitted change'
Assert-True (-not (Test-Path (Join-Path $restore 'doomed.txt'))) 'deleted.txt restores the deletion'

Remove-Item -LiteralPath $Scratch -Recurse -Force
if ($failures.Count -gt 0) { Write-Host "$($failures.Count) failed"; exit 1 }
Write-Host 'all passed'
