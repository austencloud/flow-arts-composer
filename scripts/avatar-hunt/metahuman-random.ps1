<#
Random MetaHuman batch for the Avatar Hunt (d1; same pattern as metahuman-export.ps1).

Writes the throwaway UE project (-Engine, 5.9 since 2026-11-25) in the scratch folder (never E:/mocap-metahuman/TkaMocap),
enables MetaHumanCharacter, PythonScriptPlugin, GLTFExporter and the experimental
MetaHumanGenerator (for reset_neck_to_body), then runs metahuman-random.py in editor mode
(-ExecutePythonScript; the commandlet mode crashes on export). The script quits the editor.

  pwsh scripts/avatar-hunt/metahuman-random.ps1 -Count 20 -Seed 7 [-Out <dir>] [-Cloud] [-DryRun]
       [-Scratch <dir>] [-TimeoutMinutes 180] [-Extra '--jitter-mm','2']

Without Core Data (Epic Games Launcher > that UE version > Options > MetaHuman Creator Core Data) a
real run stops before the editor starts; -DryRun works without it. -Cloud calls Epic's cloud
under a sign-in stored by the Creator; -NoMetaHumanAccountPortalLoginFallback keeps it from
opening a login page, so with no stored sign-in the cloud stage fails and is reported.
#>
param(
  [int]$Count = 1,
  [int]$Seed = 1,
  [string]$Out,
  [switch]$Cloud,
  [switch]$DryRun,
  [string]$Scratch = 'C:/Users/Austen/avatar-hunt-scratch/metahuman',
  [int]$TimeoutMinutes = 180,
  [string]$Engine = '5.9',
  [string[]]$Extra = @()
)
$ErrorActionPreference = 'Stop'
$engineDir = "C:\Program Files\Epic Games\UE_$Engine\Engine"
$ueCmd = Join-Path $engineDir 'Binaries\Win64\UnrealEditor-Cmd.exe'
$optional = Join-Path $engineDir 'Plugins\MetaHuman\MetaHumanCharacter\Content\Optional'
if (-not $Out) { $Out = Join-Path $Scratch ("random-out/seed-$Seed" + $(if ($DryRun) { '-dry' } else { '' })) }

if (-not $DryRun) {
  $tsOk = Test-Path (Join-Path $optional 'TextureSynthesis\*\*.ar')
  $btOk = Test-Path (Join-Path $optional 'BodyTextures\*.uasset')
  if (-not ((Test-Path $optional) -and $tsOk -and $btOk)) {
    Write-Host "Core Data missing: $optional is absent or incomplete. Tick 'MetaHuman Creator Core Data' in Epic Games Launcher > Library > UE $Engine > Options, then rerun (or use -DryRun)."
    exit 3
  }
}

$projDir = Join-Path $Scratch 'ue-project'
New-Item -ItemType Directory -Force $projDir, (Join-Path $projDir 'Content'), $Out | Out-Null
$uproject = Join-Path $projDir 'AvatarHuntMH.uproject'
@{
  FileVersion       = 3
  EngineAssociation = $Engine
  Description       = 'Throwaway Avatar Hunt project: MetaHuman geometry to glTF.'
  Plugins           = @(
    @{ Name = 'MetaHuman'; Enabled = $true },
    @{ Name = 'MetaHumanCharacter'; Enabled = $true },
    @{ Name = 'MetaHumanGenerator'; Enabled = $true },
    @{ Name = 'PythonScriptPlugin'; Enabled = $true },
    @{ Name = 'GLTFExporter'; Enabled = $true }
  )
} | ConvertTo-Json -Depth 4 | Set-Content -Encoding utf8 $uproject

$script = (Resolve-Path (Join-Path $PSScriptRoot 'metahuman-random.py')).Path
$log = Join-Path $Out 'ue.log'
$pyArgs = @('--count', "$Count", '--seed', "$Seed", '--out', (Resolve-Path $Out).Path)
if ($Cloud) { $pyArgs += '--cloud' }
if ($DryRun) { $pyArgs += '--dry-run' }
$pyArgs += $Extra
$env:MH_RANDOM_ARGS_JSON = ConvertTo-Json -Compress -InputObject @($pyArgs)

$ueArgs = @(
  "`"$uproject`"", "-ExecutePythonScript=`"$script`"",
  '-unattended', '-nosplash', '-NoLiveCoding', '-nop4', '-NoSound',
  '-NoMetaHumanAccountPortalLoginFallback',
  "-abslog=`"$log`""
)
$start = Get-Date
Write-Host "$(Get-Date -Format HH:mm:ss) starting UnrealEditor-Cmd (log $log, args $($env:MH_RANDOM_ARGS_JSON))"
$p = Start-Process -FilePath $ueCmd -ArgumentList $ueArgs -PassThru -WindowStyle Hidden
if (-not $p.WaitForExit($TimeoutMinutes * 60 * 1000)) {
  Write-Host "timed out after $TimeoutMinutes min; stopping our UnrealEditor-Cmd ($($p.Id))"
  Stop-Process -Id $p.Id -Force
  exit 2
}
$mins = [math]::Round(((Get-Date) - $start).TotalMinutes, 1)
Write-Host "$(Get-Date -Format HH:mm:ss) exit $($p.ExitCode) after $mins min"
$manifest = Join-Path $Out 'manifest.json'
if (-not (Test-Path $manifest)) { Write-Host 'no manifest.json'; exit 1 }
$m = Get-Content $manifest -Raw | ConvertFrom-Json
Write-Host "manifest: $manifest (ok=$($m.ok), characters=$(@($m.characters).Count))"
if (-not $m.ok) { exit 1 }
