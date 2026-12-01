#requires -Version 5.1
# ============================================================
# ATRI for DSH — 在线安装引导
# 用法（PowerShell / CMD 一行）：
#   powershell -ExecutionPolicy Bypass -c "irm https://raw.githubusercontent.com/Starmeteo/atri-for-dsh/main/install-online.ps1 | iex"
# 流程：下载 GitHub Releases 发行包 → 解压 → 调用包内 install-atri.ps1 完成安装
# ============================================================
$ErrorActionPreference = 'Stop'

# 发布信息（发布时按实际仓库修改）
$GithubOwner = 'Starmeteo'
$GithubRepo = 'atri-for-dsh'
$ReleaseZipUrl = "https://github.com/$GithubOwner/$GithubRepo/releases/latest/download/ATRI-for-DSH.zip"

function Write-Info { Write-Host $args -ForegroundColor Cyan }
function Write-Ok   { Write-Host $args -ForegroundColor Green }
function Write-Fail { Write-Host $args -ForegroundColor Red }

Write-Info '== ATRI for DSH 在线安装 =='
Write-Info "下载发行包：$ReleaseZipUrl"
$stage = Join-Path $env:TEMP ('atri-online-' + [guid]::NewGuid().ToString('N'))
$zip = Join-Path $stage 'ATRI-for-DSH.zip'
New-Item -ItemType Directory -Force -Path $stage | Out-Null
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest -Uri $ReleaseZipUrl -OutFile $zip -UseBasicParsing
} catch {
  Write-Fail "下载失败：$($_.Exception.Message)"
  Write-Fail '请检查网络，或手动下载发行包解压后运行 Atri-OneClick.bat'
  exit 1
}
$extract = Join-Path $stage 'extract'
Expand-Archive -Path $zip -DestinationPath $extract -Force
$inner = Join-Path $extract 'ATRI-for-DSH'
if (-not (Test-Path -LiteralPath (Join-Path $inner 'install-atri.ps1') -PathType Leaf)) {
  $inner = $extract
}
if (-not (Test-Path -LiteralPath (Join-Path $inner 'install-atri.ps1') -PathType Leaf) -or
    -not (Test-Path -LiteralPath (Join-Path $inner 'package\host.mjs') -PathType Leaf)) {
  Write-Fail '下载的包不完整（缺少 install-atri.ps1 或 package/host.mjs）'
  exit 1
}
Write-Ok '下载完成，开始安装…'
$innerArgs = @()
foreach ($a in $args) { $innerArgs += $a }
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $inner 'install-atri.ps1') @innerArgs
$code = $LASTEXITCODE
Remove-Item -Recurse -Force $stage -ErrorAction SilentlyContinue
exit $code
