<#
Headless MetaHuman export for the Avatar Hunt bake-off (d1 only).

Creates a throwaway UE project (-Engine, 5.9 since 2026-11-25) in the scratch folder (never touches
E:/mocap-metahuman/TkaMocap), enables MetaHumanCharacter, PythonScriptPlugin and
GLTFExporter, then runs metahuman-export.py in editor mode (-ExecutePythonScript). The
commandlet mode (-run=pythonscript) crashes: the geometry export syncs the Content
Browser, which needs a Slate application. The script quits the editor itself.

  pwsh scripts/avatar-hunt/metahuman-export.ps1 [-Scratch <dir>] [-Textures] [-Rig] [-TimeoutMinutes 60]

-Textures and -Rig ask Epic's cloud for texture synthesis and face auto-rigging under
the signed-in Epic account. Without them nothing leaves the machine.
#>
param(
  [string]$Scratch = 'E:/3D-Models/avatar-hunt-2026-10-23/metahuman',
  [string]$Name = 'HuntMH',
  [string]$Lods = '1,2,3,4',
  [switch]$Textures,
  [switch]$Rig,
  [switch]$NoPortal, # never open Epic's sign-in page; fail if there is no stored sign-in
  [string]$Engine = '5.9',
  [int]$TimeoutMinutes = 60
)
$ErrorActionPreference = 'Stop'
$ueCmd = "C:\Program Files\Epic Games\UE_$Engine\Engine\Binaries\Win64\UnrealEditor-Cmd.exe"
$projDir = Join-Path $Scratch 'ue-project'
$outDir = Join-Path $Scratch 'ue-out'
New-Item -ItemType Directory -Force $projDir, (Join-Path $projDir 'Content'), $outDir | Out-Null

$uproject = Join-Path $projDir 'AvatarHuntMH.uproject'
@{
  FileVersion       = 3
  EngineAssociation = $Engine
  Description       = 'Throwaway Avatar Hunt project: MetaHuman geometry to glTF.'
  Plugins           = @(
    @{ Name = 'MetaHuman'; Enabled = $true },
    @{ Name = 'MetaHumanCharacter'; Enabled = $true },
    @{ Name = 'PythonScriptPlugin'; Enabled = $true },
    @{ Name = 'GLTFExporter'; Enabled = $true }
  )
} | ConvertTo-Json -Depth 4 | Set-Content -Encoding utf8 $uproject

$script = (Resolve-Path (Join-Path $PSScriptRoot 'metahuman-export.py')).Path
$log = Join-Path $outDir 'ue.log'
$env:MH_OUT_DIR = $outDir
$env:MH_NAME = $Name
$env:MH_LODS = $Lods
$env:MH_TEXTURES = if ($Textures) { '1' } else { '0' }
$env:MH_RIG = if ($Rig) { '1' } else { '0' }

$args = @(
  "`"$uproject`"", "-ExecutePythonScript=`"$script`"",
  '-unattended', '-nosplash', '-NoLiveCoding', '-nop4', '-NoSound',
  "-abslog=`"$log`""
)
if ($NoPortal) { $args += '-NoMetaHumanAccountPortalLoginFallback' }
$start = Get-Date
Write-Host "$(Get-Date -Format HH:mm:ss) starting UnrealEditor-Cmd (log $log)"
$p = Start-Process -FilePath $ueCmd -ArgumentList $args -PassThru -WindowStyle Hidden
if (-not $p.WaitForExit($TimeoutMinutes * 60 * 1000)) {
  Write-Host "timed out after $TimeoutMinutes min; stopping our UnrealEditor-Cmd ($($p.Id))"
  Stop-Process -Id $p.Id -Force
  exit 2
}
$mins = [math]::Round(((Get-Date) - $start).TotalMinutes, 1)
Write-Host "$(Get-Date -Format HH:mm:ss) exit $($p.ExitCode) after $mins min"
$report = Join-Path $outDir 'ue-report.json'
if (Test-Path $report) { Get-Content $report } else { Write-Host 'no ue-report.json'; exit 1 }
