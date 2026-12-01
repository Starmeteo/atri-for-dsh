#requires -Version 5.1
# Exercise the real bootstrap with a local release archive and a harmless installer.
param([string]$Archive)
$ErrorActionPreference = 'Stop'
if ($Archive) {
  function Invoke-WebRequest {
    param($Uri, $OutFile, [switch]$UseBasicParsing)
    Copy-Item -LiteralPath $Archive -Destination $OutFile
  }
  & (Join-Path $PSScriptRoot '..\install-online.ps1') -Profile web
  exit $LASTEXITCODE
}

$tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$testRoot = Join-Path $tempRoot ('atri-test-online-' + [guid]::NewGuid().ToString('N'))
$previousTemp = $env:TEMP
try {
  $null = New-Item -ItemType Directory -Path $testRoot
  $env:TEMP = $testRoot
  foreach ($layout in @('flat', 'nested', 'incomplete')) {
    $dir = Join-Path $testRoot $layout
    $inner = if ($layout -eq 'nested') { Join-Path $dir 'ATRI-for-DSH' } else { $dir }
    $null = New-Item -ItemType Directory -Path (Join-Path $inner 'package') -Force
    if ($layout -ne 'incomplete') {
      [IO.File]::WriteAllText((Join-Path $inner 'package\host.mjs'), '')
    }
    # A distinctive exit code verifies execution and argument forwarding.
    [IO.File]::WriteAllText((Join-Path $inner 'install-atri.ps1'), 'param($Profile) if ($Profile -eq "web") { exit 17 }; exit 18')
    $zip = Join-Path $testRoot ($layout + '.zip')
    Compress-Archive -Path (Join-Path $dir '*') -DestinationPath $zip
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $PSCommandPath -Archive $zip
    $expected = if ($layout -eq 'incomplete') { 1 } else { 17 }
    if ($LASTEXITCODE -ne $expected) { throw "$layout returned $LASTEXITCODE, expected $expected" }
  }
  Write-Output 'Online installer archive checks passed.'
} finally {
  $env:TEMP = $previousTemp
  if ([IO.Path]::GetDirectoryName($testRoot).TrimEnd('\') -eq $tempRoot.TrimEnd('\') -and
      (Test-Path -LiteralPath $testRoot)) {
    Remove-Item -LiteralPath $testRoot -Recurse -Force
  }
}
