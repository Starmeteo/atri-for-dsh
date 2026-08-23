# ATRI for DSH — 生成发行 zip
# 用法: powershell -ExecutionPolicy Bypass -File tools/make_dist.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$outDir = Join-Path $root 'dist'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

# 确保静态包是最新的
if (Get-Command node -ErrorAction SilentlyContinue) {
  & node (Join-Path $root 'tools\build_static.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'build_static.mjs 失败' }
  & node (Join-Path $root 'tools\build_client.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'build_client.mjs 失败' }
}

$zip = Join-Path $outDir 'ATRI-for-DSH.zip'
if (Test-Path $zip) { Remove-Item $zip -Force }

$stage = Join-Path $env:TEMP ('atri-dist-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $stage | Out-Null
$inner = Join-Path $stage 'ATRI-for-DSH'
New-Item -ItemType Directory -Force -Path $inner | Out-Null

$items = @('package', 'plugin', 'assets', 'config', 'persona', 'tools', 'docs', 'install-atri.ps1', 'install-online.ps1', 'Atri-OneClick.bat', 'README.md', 'LICENSE')
foreach ($it in $items) {
  $src = Join-Path $root $it
  if (Test-Path $src) {
    Copy-Item $src (Join-Path $inner $it) -Recurse -Force
  }
}
# 清理打包产物中的开发文件
foreach ($f in @('plugin\web\panel.html.bak', 'plugin\web\panel.js.bak')) {
  $p = Join-Path $inner $f
  if (Test-Path $p) { Remove-Item $p -Force }
}

Compress-Archive -Path (Join-Path $inner '*') -DestinationPath $zip -Force
Remove-Item -Recurse -Force $stage -ErrorAction SilentlyContinue
Write-Host "发行包已生成：$zip" -ForegroundColor Green
