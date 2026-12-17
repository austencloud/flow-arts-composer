# Installed Unreal games: put one in the Windows Start menu (-Game, default flowfest; games.json). Run once, in Austen's own terminal
# (the Claude app keeps a private copy of %APPDATA%, so a shortcut made from inside it would
# exist only for Claude). Safe to run again; it only (re)writes its own shortcut and icon.
#
#   pwsh -NoProfile -File E:\tka-platform\unreal\FlowFest\Tools\sim\install.ps1 [-Game museum]
#
# The shortcut opens E:\FlowFestSim\Current, which update.ps1 points at the newest checked
# build. Saves live in E:\FlowFestSim\Player, outside every build, so they carry over.

param([string]$Game = 'flowfest')

$ErrorActionPreference = 'Stop'
$G = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'games.json') -Raw | ConvertFrom-Json).$Game
if (-not $G) { throw "no game '$Game' in games.json" }
$Root = $G.root
New-Item -ItemType Directory -Force -Path $Root, (Join-Path $Root 'Player') | Out-Null
$icon = Join-Path $Root 'game.ico'
& python (Join-Path $PSScriptRoot $G.icon) $icon
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $icon)) { throw 'could not draw the icon' }

$programs = [Environment]::GetFolderPath('Programs')
$link = Join-Path $programs "$($G.name).lnk"
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($link)
$shortcut.TargetPath = Join-Path $Root "Current\$($G.project).exe"
$shortcut.Arguments = ("-userdir=$Root\Player\ " + $G.launchArgs).Trim()
$shortcut.WorkingDirectory = Join-Path $Root 'Current'
$shortcut.IconLocation = "$icon,0"
$shortcut.Description = $G.description
$shortcut.Save()
Write-Host "Start menu entry: $link"

$found = @(Get-StartApps | Where-Object { $_.Name -eq $G.name })
if ($found.Count -eq 0) { Write-Host 'Windows has not indexed it yet; it appears within a minute.' }
else { $found | ForEach-Object { Write-Host "Get-StartApps: $($_.Name) -> $($_.AppID)" } }
if (-not (Test-Path -LiteralPath $shortcut.TargetPath)) {
    Write-Host 'No build is installed yet; the entry works once update.ps1 has installed the first one.'
}
