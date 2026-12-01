#requires -Version 5.1
# Exercise the lifecycle functions with a fake process, interpreter and port.
$ErrorActionPreference = 'Stop'
$installer = Join-Path $PSScriptRoot 'deploy-gptsovits.ps1'
$errors = $null
$ast = [Management.Automation.Language.Parser]::ParseFile($installer, [ref]$null, [ref]$errors)
if ($errors.Count) { throw $errors[0] }
foreach ($name in @('Get-RecordedApiProcess', 'Update-ApiProcess')) {
  $definition = $ast.Find({
    param($node)
    $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name
  }, $true)
  if (-not $definition) { throw "Missing function: $name" }
  . ([scriptblock]::Create($definition.Extent.Text))
}

$dshHome = Join-Path ([IO.Path]::GetTempPath()) ('atri-process-' + [guid]::NewGuid().ToString('N'))
$InstallDir = Join-Path $dshHome 'custom deployment'
$apiStateFile = Join-Path $InstallDir '.atri-api-process.json'
$api = Join-Path $InstallDir 'api_v2.py'
$fake = [pscustomobject]@{
  Id = 1234; Handle = 123; Path = 'C:\Mock\python.exe'; StartTime = [datetime]::Now
  HasExited = $false; Kills = 0
}
$fake | Add-Member ScriptMethod Kill { $this.Kills++ }
$fake | Add-Member ScriptMethod WaitForExit { param($Timeout); return $true }
$log = @{ starts = 0; commandLine = ''; portBusy = $false }

function Get-Command { param($Name, $CommandType, $ErrorAction); return @{ Source = $fake.Path } }
function Get-Process { param($Id, $ErrorAction); if ($Id -eq $fake.Id) { return $fake } }
function Get-CimInstance {
  param($ClassName, $Filter, $ErrorAction)
  if ($ClassName -ne 'Win32_Process' -or $Filter -ne 'ProcessId = 1234') { throw 'Unexpected process query' }
  return @{ CommandLine = $log.commandLine }
}
function Assert-ApiPortAvailable { if ($log.portBusy) { throw 'test port busy' } }
function Start-Process {
  param($FilePath, $ArgumentList, $WorkingDirectory, $WindowStyle, [switch]$PassThru, $ErrorAction,
        $RedirectStandardOutput, $RedirectStandardError)
  $log.starts++
  $log.commandLine = '"' + $FilePath + '" ' + $ArgumentList
  return $fake
}

try {
  [void][IO.Directory]::CreateDirectory($InstallDir)
  [IO.File]::WriteAllText($api, '# fixture')
  Update-ApiProcess Start
  Update-ApiProcess Start
  if ($log.starts -ne 1 -or -not (Get-RecordedApiProcess $api)) { throw 'Failed to track the original launch' }

  $original = $log.commandLine
  $log.commandLine = $original.Replace($api, 'C:\another project\api_v2.py')
  Update-ApiProcess Stop
  $log.commandLine = $original
  $fake.StartTime = $fake.StartTime.AddSeconds(1)
  Update-ApiProcess Stop
  if ($fake.Kills) { throw 'Stopped a different script or a reused PID' }

  $log.portBusy = $true
  try { Update-ApiProcess Restart; throw 'Expected occupied port to block restart' }
  catch { if ($_.Exception.Message -ne 'test port busy') { throw } }
  if ($log.starts -ne 1 -or $fake.Kills) { throw 'Touched an unowned listener' }

  $log.portBusy = $false
  Update-ApiProcess Start
  Update-ApiProcess Restart
  if ($log.starts -ne 3 -or $fake.Kills -ne 1) { throw 'Failed to replace stale state and restart owned API' }
  Write-Host 'PASS: launch identity, quoted paths, PID reuse, external port and restart'
} finally {
  foreach ($file in @($apiStateFile, $api)) {
    if ([IO.File]::Exists($file)) { [IO.File]::Delete($file) }
  }
  foreach ($dir in @($InstallDir, (Join-Path $dshHome 'atri'), $dshHome)) {
    if ([IO.Directory]::Exists($dir)) { [IO.Directory]::Delete($dir) }
  }
}
