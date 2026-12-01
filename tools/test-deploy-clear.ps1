#requires -Version 5.1
# Run with Windows PowerShell: powershell -NoProfile -File tools/test-deploy-clear.ps1
$ErrorActionPreference = 'Stop'
$installer = Join-Path $PSScriptRoot 'deploy-gptsovits.ps1'
$fixture = Join-Path ([IO.Path]::GetTempPath()) ('atri-clear-' + [guid]::NewGuid().ToString('N'))
$directory = Join-Path $fixture 'deployment [one]'
$marker = Join-Path $directory '.atri-deployment-v1'
$oldDshHome = $env:DSH_HOME
$calls = [Collections.Generic.List[string]]::new()

# Record the destructive operation without deleting anything.
function Remove-Item {
  [CmdletBinding()] param([string]$LiteralPath, [switch]$Recurse, [switch]$Force)
  if (-not $LiteralPath -or -not $Recurse -or -not $Force) { throw 'Unexpected removal arguments' }
  $calls.Add($LiteralPath)
}

function Assert-ClearRejected([string]$Path) {
  try { & $installer -Action Clear -InstallDir $Path } catch { return }
  throw "Expected Clear to refuse '$Path'"
}

try {
  $env:DSH_HOME = Join-Path $fixture 'dsh'
  [void][IO.Directory]::CreateDirectory($directory)
  Assert-ClearRejected ([IO.Path]::GetPathRoot($directory))
  Assert-ClearRejected $directory
  [IO.File]::WriteAllText($marker, "atri-for-dsh`n$fixture")
  Assert-ClearRejected $directory
  if ($calls.Count -ne 0) { throw 'An unsafe target reached Remove-Item' }

  [IO.File]::WriteAllText($marker, "atri-for-dsh`n$directory")
  & $installer -Action Clear -InstallDir $directory
  if ($calls.Count -ne 1 -or $calls[0] -cne $directory) { throw 'Expected the exact approved path' }
  Write-Host 'PASS: root, unowned directory, copied marker, and owned literal path'
} finally {
  $env:DSH_HOME = $oldDshHome
  if ([IO.File]::Exists($marker)) { [IO.File]::Delete($marker) }
  foreach ($dir in @($directory, $fixture)) {
    if ([IO.Directory]::Exists($dir)) { [IO.Directory]::Delete($dir) }
  }
}
