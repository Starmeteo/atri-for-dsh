#requires -Version 5.1
# ============================================================
# ATRI for DSH — GPT-SoVITS 自动部署管理（best-effort）
# 统一安装位置：%DSH_HOME%\atri\gptsovits（与插件运行数据同目录，升级不丢）
# 用法：
#   -Action Deploy  自动：clone 官方仓库 → 装依赖 → 放入 ATRI 权重 → 启动 api_v2
#   -Action Clear   清除部署（删除安装目录）
#   -Action ImportWeights  从指定文件夹导入权重（pth/ckpt/wav）到部署目录与 refs，并重启 API
#   -Action RestartApi    重启 api_v2（导入权重后生效）
#   -Action Status  输出部署状态（目录/权重/依赖标记）
# 失败不致命：可手动按 docs/gptsovits-setup.md 部署，或改用 Edge TTS。
# ============================================================
param(
  [string]$Action = 'Deploy',   # Deploy | Clear | Status | ImportWeights | RestartApi
  [string]$InstallDir = '',
  [string]$ModelDir = ''
)
$ErrorActionPreference = 'Continue'

function Write-Info { Write-Host $args -ForegroundColor Cyan }
function Write-Ok   { Write-Host $args -ForegroundColor Green }
function Write-Warn { Write-Host $args -ForegroundColor Yellow }

$dshHome = $env:DSH_HOME
if (-not $dshHome) { $dshHome = Join-Path $env:USERPROFILE '.dsh' }
if (-not $InstallDir) { $InstallDir = Join-Path $dshHome 'atri\gptsovits' }

# 只有本安装器新克隆的目录才写入归属标记。旧版和手动部署仍可复用。
function Get-DeploymentPath([string]$Path) {
  if ($Path -notmatch '^(?:[A-Za-z]:[\\/]|\\\\[^?.\\][^\\]*\\[^\\]+)') {
    throw '部署位置必须是本地盘或网络共享上的绝对路径。'
  }
  $full = [IO.Path]::GetFullPath($Path).TrimEnd('\')
  if ($full -eq [IO.Path]::GetPathRoot($full + '\').TrimEnd('\')) {
    throw '不能使用磁盘或共享根目录作为部署目录。'
  }
  return $full
}

function Assert-NoLinkedAncestor([string]$Directory) {
  $item = [IO.DirectoryInfo]::new($Directory)
  while ($null -ne $item) {
    if ($item.Exists -and ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
      throw "部署目录路径中包含链接，已停止：$($item.FullName)"
    }
    $item = $item.Parent
  }
}

function Assert-NoLinkedContents([IO.DirectoryInfo]$Directory) {
  foreach ($entry in $Directory.EnumerateFileSystemInfos()) {
    if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) {
      throw "部署目录中包含链接，请手动检查：$($entry.FullName)"
    }
    if ($entry -is [IO.DirectoryInfo]) { Assert-NoLinkedContents $entry }
  }
}

$InstallDir = Get-DeploymentPath $InstallDir
$ownershipFile = [IO.Path]::Combine($InstallDir, '.atri-deployment-v1')
$ownershipText = "atri-for-dsh`n$InstallDir"

# 保存由插件启动的 API 实例。验证创建时间、解释器和完整脚本参数后才允许结束进程。
$apiStateFile = [IO.Path]::Combine($InstallDir, '.atri-api-process.json')
function Get-RecordedApiProcess([string]$ApiPath) {
  if (-not [IO.File]::Exists($apiStateFile)) { return }
  $record = [IO.File]::ReadAllText($apiStateFile) | ConvertFrom-Json -ErrorAction Stop
  if ($record.api -ne $ApiPath -or [int]$record.id -le 0) { return }
  $proc = Get-Process -Id ([int]$record.id) -ErrorAction SilentlyContinue
  if (-not $proc) { return }
  # 保留同一进程的句柄；后续 Kill 即使遇到进程自然退出也不会命中复用的 PID。
  [void]$proc.Handle
  if ($proc.StartTime.ToUniversalTime().Ticks.ToString() -ne $record.started -or $proc.Path -ne $record.exe) { return }
  $instance = Get-CimInstance Win32_Process -Filter ("ProcessId = " + $proc.Id) -ErrorAction Stop
  $pattern = '^\s*(?:"[^"]+"|\S+)\s+"' + [regex]::Escape($ApiPath) + '"\s+-a\s+127\.0\.0\.1\s+-p\s+9880\s*$'
  if ($instance.CommandLine -match $pattern) { return $proc }
}

function Assert-ApiPortAvailable {
  $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 9880)
  try {
    $listener.ExclusiveAddressUse = $true
    $listener.Start()
  } catch [Net.Sockets.SocketException] {
    throw '无法监听 127.0.0.1:9880。请先检查端口权限，并手动停止占用它的旧版或外部 API。'
  } finally {
    $listener.Stop()
  }
}

function Update-ApiProcess([ValidateSet('Start', 'Restart', 'Stop')] [string]$Mode) {
  $api = [IO.Path]::Combine($InstallDir, 'api_v2.py')
  if (-not [IO.File]::Exists($api)) { $api = [IO.Path]::Combine($InstallDir, 'api.py') }
  $mutex = [Threading.Mutex]::new($false, 'Local\ATRI-for-DSH-GPT-API-9880')
  $locked = $false
  try {
    try { $locked = $mutex.WaitOne(10000) }
    catch [Threading.AbandonedMutexException] { $locked = $true }
    if (-not $locked) { throw '另一个 API 操作正在进行，请稍后重试。' }
    $existing = Get-RecordedApiProcess $api
    if ($existing) {
      if ($Mode -eq 'Start') { return }
      if (-not $existing.HasExited) {
        $existing.Kill()
        if (-not $existing.WaitForExit(5000)) { throw '插件启动的 API 未能退出。' }
      }
      [IO.File]::Delete($apiStateFile)
    }
    if ($Mode -eq 'Stop') { return }
    if (-not [IO.File]::Exists($api)) { throw "未找到 API 脚本：$InstallDir" }
    Assert-ApiPortAvailable
    $python = (Get-Command python -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
    $logFile = Join-Path $dshHome 'atri\gptsovits-api.log'
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($logFile))
    $proc = Start-Process -FilePath $python -ArgumentList ('"' + $api + '" -a 127.0.0.1 -p 9880') `
      -WorkingDirectory $InstallDir -WindowStyle Hidden -PassThru -ErrorAction Stop `
      -RedirectStandardOutput $logFile -RedirectStandardError ($logFile + '.err')
    try {
      $record = @{ id = $proc.Id; started = $proc.StartTime.ToUniversalTime().Ticks.ToString(); exe = $proc.Path; api = $api }
      $pending = $apiStateFile + '.tmp-' + [guid]::NewGuid().ToString('N')
      [IO.File]::WriteAllText($pending, ($record | ConvertTo-Json -Compress))
      if ([IO.File]::Exists($apiStateFile)) { [IO.File]::Replace($pending, $apiStateFile, [NullString]::Value) }
      else { [IO.File]::Move($pending, $apiStateFile) }
    } catch {
      if (-not $proc.HasExited) { $proc.Kill() }
      throw
    } finally {
      if ($pending -and [IO.File]::Exists($pending)) { [IO.File]::Delete($pending) }
    }
  } finally {
    if ($locked) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
  }
}

# ---------- Clear ----------
if ($Action -eq 'Clear') {
  if (-not [IO.Directory]::Exists($InstallDir)) { Write-Ok '没有可清除的部署'; exit 0 }
  Assert-NoLinkedAncestor $InstallDir
  foreach ($protected in @($env:USERPROFILE, (Join-Path $dshHome 'atri'), $PSScriptRoot)) {
    if ($protected -and ([IO.Path]::GetFullPath($protected).TrimEnd('\') + '\').StartsWith(
        $InstallDir + '\', [StringComparison]::OrdinalIgnoreCase)) {
      throw "不能清除用户、插件或运行数据的上级目录：$InstallDir"
    }
  }
  if (-not [IO.File]::Exists($ownershipFile) -or
      ([IO.File]::GetAttributes($ownershipFile) -band [IO.FileAttributes]::ReparsePoint) -or
      ([IO.FileInfo]::new($ownershipFile)).Length -gt 4096 -or
      [IO.File]::ReadAllText($ownershipFile) -ne $ownershipText) {
    throw "无法验证部署归属。旧版或手动部署请手动清理：$InstallDir"
  }
  Assert-NoLinkedContents ([IO.DirectoryInfo]::new($InstallDir))
  Update-ApiProcess 'Stop'
  Remove-Item -LiteralPath $InstallDir -Recurse -Force -ErrorAction Stop
  Write-Ok "已清除 GPT-SoVITS 部署：$InstallDir"
  exit 0
}

# ---------- Status ----------
if ($Action -eq 'Status') {
  $dir = Test-Path $InstallDir
  $api = Test-Path (Join-Path $InstallDir 'api_v2.py')
  $gpt = Test-Path (Join-Path $InstallDir 'GPT_weights\atri_e25_s5250.pth')
  $sov = Test-Path (Join-Path $InstallDir 'SoVITS_weights\atri-e10.ckpt')
  Write-Host "dir=$dir api=$api gpt=$gpt sov=$sov"
  exit 0
}

# ---------- ImportWeights ----------
if ($Action -eq 'ImportWeights') {
  if (-not $ModelDir -or -not (Test-Path $ModelDir)) {
    Write-Warn "权重文件夹不存在：$ModelDir"
    exit 1
  }
  $gptDir = Join-Path $InstallDir 'GPT_weights'
  $sovitsDir = Join-Path $InstallDir 'SoVITS_weights'
  $refsDir = Join-Path $dshHome 'atri\refs'
  New-Item -ItemType Directory -Force -Path $gptDir, $sovitsDir, $refsDir | Out-Null
  $pthCount = 0; $ckptCount = 0; $wavCount = 0
  Get-ChildItem $ModelDir -Filter '*.pth' -File -ErrorAction SilentlyContinue | ForEach-Object {
    Copy-Item $_.FullName (Join-Path $gptDir $_.Name) -Force; $pthCount++
    Write-Ok "GPT 权重：$($_.Name)"
  }
  Get-ChildItem $ModelDir -Filter '*.ckpt' -File -ErrorAction SilentlyContinue | ForEach-Object {
    Copy-Item $_.FullName (Join-Path $sovitsDir $_.Name) -Force; $ckptCount++
    Write-Ok "SoVITS 权重：$($_.Name)"
  }
  Get-ChildItem $ModelDir -Filter '*.wav' -File -ErrorAction SilentlyContinue | ForEach-Object {
    Copy-Item $_.FullName (Join-Path $refsDir $_.Name) -Force; $wavCount++
  }
  if ($pthCount -eq 0 -or $ckptCount -eq 0) {
    Write-Warn "导入不完整：pth=$pthCount ckpt=$ckptCount wav=$wavCount（至少需要 1 个 pth 与 1 个 ckpt）"
    exit 1
  }
  Write-Ok "导入完成：pth=$pthCount ckpt=$ckptCount wav=$wavCount"
  # 若已部署则重启 API 让新权重生效
  $api = Join-Path $InstallDir 'api_v2.py'
  if (-not (Test-Path $api)) { $api = Join-Path $InstallDir 'api.py' }
  if (Test-Path $api) {
    Write-Info '重启 API 以加载新权重…'
    Update-ApiProcess 'Restart'
  } else {
    Write-Warn '尚未部署 GPT-SoVITS，跳过 API 重启（权重已就位，部署后即可使用）'
  }
  exit 0
}

# ---------- RestartApi ----------
if ($Action -eq 'RestartApi') {
  Update-ApiProcess 'Restart'
  Write-Ok 'API 已重启，模型重新加载中…'
  exit 0
}

# ---------- Deploy ----------
if (-not $ModelDir) {
  # 探测模型权重目录：默认的 ATRI_GPT-SoVITS 目录 / 数据目录 refs / 环境变量 ATRI_MODEL_DIR
  if ($env:ATRI_MODEL_DIR -and (Test-Path (Join-Path $env:ATRI_MODEL_DIR '*.pth'))) { $ModelDir = $env:ATRI_MODEL_DIR }
  foreach ($c in @('D:\ATRI-for-dsh\ATRI_GPT-SoVITS', (Join-Path $dshHome 'atri\refs'), (Join-Path $PSScriptRoot '..\ATRI_GPT-SoVITS'))) {
    if (-not $ModelDir -and (Test-Path (Join-Path $c '*.pth')) -and (Test-Path (Join-Path $c '*.ckpt'))) { $ModelDir = $c; break }
  }
}

Write-Host ''
Write-Info '== GPT-SoVITS 自动部署（best-effort）=='
Write-Host "安装目录：$InstallDir"
Write-Host "模型目录：$($ModelDir -or '未找到（跳过权重复制）')"

# 1) git / python 检查
$git = $null
try { $git = (Get-Command git -ErrorAction Stop).Source } catch { $git = $null }
if (-not $git) { Write-Warn '未检测到 git，无法自动部署。请手动部署（docs/gptsovits-setup.md）或改用 Edge TTS。'; exit 1 }
$python = $null
try { $python = (Get-Command python -ErrorAction Stop).Source } catch { $python = $null }
if (-not $python) { Write-Warn '未检测到 python，无法自动部署。请手动部署或改用 Edge TTS。'; exit 1 }

# 2) clone
if (-not (Test-Path (Join-Path $InstallDir 'api_v2.py'))) {
  Assert-NoLinkedAncestor $InstallDir
  [void][IO.Directory]::CreateDirectory($InstallDir)
  if ([IO.Directory]::GetFileSystemEntries($InstallDir).Length -gt 0) {
    throw "新部署需要空文件夹，请选择专用目录：$InstallDir"
  }
  Write-Info '克隆 GPT-SoVITS 仓库（约 300MB，视网络而定）…'
  git clone --depth 1 https://github.com/RVC-Boss/GPT-SoVITS.git $InstallDir 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path (Join-Path $InstallDir 'api_v2.py'))) {
    Write-Warn 'clone 失败。请手动部署（docs/gptsovits-setup.md）或改用 Edge TTS。'
    exit 1
  }
  [IO.File]::WriteAllText($ownershipFile, $ownershipText)
} else {
  Write-Ok '仓库已存在，跳过 clone'
}

# 3) 依赖（可能耗时数分钟；失败容忍）
Write-Info '安装 Python 依赖（pip install -r requirements.txt，耗时较长）…'
Push-Location $InstallDir
$prevEap = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
& $python -m pip install --quiet -r requirements.txt 2>$null
$depOk = ($LASTEXITCODE -eq 0)
$ErrorActionPreference = $prevEap
Pop-Location
if ($depOk) { Write-Ok '依赖安装完成' } else { Write-Warn '依赖安装不完整（可能缺 torch 等），继续尝试…' }

# 4) 权重复制
if ($ModelDir) {
  $gptDir = Join-Path $InstallDir 'GPT_weights'
  $sovitsDir = Join-Path $InstallDir 'SoVITS_weights'
  New-Item -ItemType Directory -Force -Path $gptDir, $sovitsDir | Out-Null
  Get-ChildItem $ModelDir -Filter '*.pth' -File -ErrorAction SilentlyContinue | ForEach-Object {
    Copy-Item $_.FullName (Join-Path $gptDir $_.Name) -Force
    Write-Ok "GPT 权重：$($_.Name)"
  }
  Get-ChildItem $ModelDir -Filter '*.ckpt' -File -ErrorAction SilentlyContinue | ForEach-Object {
    Copy-Item $_.FullName (Join-Path $sovitsDir $_.Name) -Force
    Write-Ok "SoVITS 权重：$($_.Name)"
  }
  # 参考音频 wav：一并复制到插件数据目录 refs（合成必须）
  $refsDir = Join-Path $dshHome 'atri\refs'
  New-Item -ItemType Directory -Force -Path $refsDir | Out-Null
  $wavs = Get-ChildItem $ModelDir -Filter '*.wav' -File -ErrorAction SilentlyContinue
  if ($wavs) {
    $wavs | ForEach-Object { Copy-Item $_.FullName (Join-Path $refsDir $_.Name) -Force }
    Write-Ok "参考音频已就绪：$($wavs.Count) 个 wav"
  }
} else {
  Write-Warn '未找到 ATRI 权重（*.pth / *.ckpt），请部署后手动放入 GPT_weights/ 与 SoVITS_weights/'
}

# 5) 启动 api_v2（后台，写日志）
$logFile = Join-Path $dshHome 'atri\gptsovits-api.log'
Write-Info '启动 GPT-SoVITS API（127.0.0.1:9880，首次加载模型需等待）…'
Update-ApiProcess 'Start'

# 6) 探测
$ok = $false
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 2
  try {
    $resp = Invoke-WebRequest -Uri 'http://127.0.0.1:9880/docs' -UseBasicParsing -TimeoutSec 3
    if ($resp.StatusCode -eq 200) { $ok = $true; break }
  } catch { }
}
if ($ok) {
  Write-Ok 'GPT-SoVITS API 已就绪（127.0.0.1:9880）！亚托莉专属音色可用。'
} else {
  Write-Warn 'API 尚未就绪（模型加载较慢或启动失败）。日志：' + $logFile
  Write-Warn '可稍后手动启动：python api_v2.py -a 127.0.0.1 -p 9880（在安装目录），或改用 Edge TTS。'
}
Write-Host ''
