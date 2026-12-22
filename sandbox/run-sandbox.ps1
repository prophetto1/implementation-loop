param(
  [string]$RunId = 'sandbox-demo',
  [ValidateSet('fake', 'workers')][string]$Mode = 'fake',
  [string]$Title = 'Sandbox fake run',
  [string]$Distro = $(if ($env:SANDBOX_WSL_DISTRO) { $env:SANDBOX_WSL_DISTRO } else { 'Ubuntu' })
)

# Windows entry point: runs sandbox/run-sandbox.sh inside WSL Ubuntu Docker.
$ErrorActionPreference = 'Stop'
$winScript = Join-Path $PSScriptRoot 'run-sandbox.sh'
$wslScript = '/mnt/' + $winScript.Substring(0, 1).ToLower() + ($winScript.Substring(2) -replace '\\', '/')

& wsl -d $Distro -u root -- bash $wslScript $RunId $Mode $Title
exit $LASTEXITCODE
