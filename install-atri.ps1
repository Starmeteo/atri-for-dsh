#requires -Version 5.1
# ============================================================
# ATRI for DSH — 安装 / 更新 / 卸载脚本
#
# 用法：
#   1) 直接运行本脚本（或双击 Atri-OneClick.bat）
#   2) -Uninstall 卸载插件（保留配置与记忆数据）
#
# 安装到：$env:DSH_HOME（默认 ~/.dsh）
#   插件本体 → profiles\node_modules\atri-for-dsh
#   运行数据 → ~/.dsh\atri\{config,memory,tmp,refs}（重装/升级不丢失）
# ============================================================
$ErrorActionPreference = 'Stop'

$Uninstall = $false
$script:ProfileOverride = ''
$script:Channel = ''
for ($i = 0; $i -lt $args.Count; $i++) {
  if ($args[$i] -eq '-Uninstall') { $Uninstall = $true }
  elseif ($args[$i] -eq '-Profile' -or $args[$i] -like '-Profile:*') {
    if ($args[$i] -like '-Profile:*') { $script:ProfileOverride = $args[$i].Substring($args[$i].IndexOf(':') + 1) }
    elseif ($i + 1 -lt $args.Count) { $i++; $script:ProfileOverride = [string]$args[$i] }
  }
  elseif ($args[$i] -eq '-Channel' -or $args[$i] -like '-Channel:*') {
    if ($args[$i] -like '-Channel:*') { $script:Channel = $args[$i].Substring($args[$i].IndexOf(':') + 1) }
    elseif ($i + 1 -lt $args.Count) { $i++; $script:Channel = [string]$args[$i] }
  }
}

function Write-Info { Write-Host $args -ForegroundColor Cyan }
function Write-Ok   { Write-Host $args -ForegroundColor Green }
function Write-Warn { Write-Host $args -ForegroundColor Yellow }
function Write-Fail { Write-Host $args -ForegroundColor Red }

function Get-DshHome {
  if ($env:DSH_HOME -and (Test-Path $env:DSH_HOME)) { return $env:DSH_HOME }
  $def = Join-Path $env:USERPROFILE '.dsh'
  return $def
}

# ---------- 复制目录树（优先 robocopy，缺失时退回 Copy-Item） ----------
function Copy-Tree {
  param([string]$Src, [string]$Dst, [string[]]$ExcludeDirs, [string[]]$ExcludeFiles)
  if (Get-Command robocopy -ErrorAction SilentlyContinue) {
    $roArgs = @($Src, $Dst, '/E', '/NFL', '/NDL', '/NJH', '/NJS', '/NP')
    foreach ($d in $ExcludeDirs) { $roArgs += @('/XD', $d) }
    foreach ($f in $ExcludeFiles) { $roArgs += @('/XF', $f) }
    & robocopy @roArgs | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy 失败（$LASTEXITCODE）" }
    return
  }
  New-Item -ItemType Directory -Force -Path $Dst | Out-Null
  Get-ChildItem -Path $Src -Force | ForEach-Object {
    if ($ExcludeDirs -contains $_.Name) { return }
    if ($_.PSIsContainer) {
      Copy-Tree -Src $_.FullName -Dst (Join-Path $Dst $_.Name) -ExcludeDirs $ExcludeDirs -ExcludeFiles $ExcludeFiles
    } elseif ($ExcludeFiles -notcontains $_.Name) {
      Copy-Item -Force $_.FullName (Join-Path $Dst $_.Name)
    }
  }
}

# ---------- TTS 通道选择（交互菜单 / -Channel 参数） ----------
function Select-TtsChannel {
  if ($script:Channel -ne '') { return $script:Channel }
  Write-Host ''
  Write-Host '  TTS 语音通道选择：' -ForegroundColor Cyan
  Write-Host '    [1] GPT-SoVITS（推荐：亚托莉专属音色，自动部署，需网络+时间）'
  Write-Host '    [2] Edge TTS（云端日语，快速省事，开箱即用）'
  Write-Host '    [3] 浏览器日语语音（需系统日语语音包）'
  Write-Host ''
  $ch = (Read-Host '请选择 [1/2/3]，回车默认 [1]').Trim()
  switch ($ch) {
    '' { return 'gptsovits' }
    '1' { return 'gptsovits' }
    '2' { return 'edge' }
    '3' { return 'browser' }
    default { Write-Warn '无效选择，使用默认 [1] GPT-SoVITS'; return 'gptsovits' }
  }
}

# ---------- 探测 DSH 配置 profile（Desktop / Web 版结构不同） ----------
function Get-ProfileDir {
  param([string]$DshHome)
  if ($script:ProfileOverride -ne '') { return $script:ProfileOverride }
  foreach ($p in @('desktop', 'web')) {
    if (Test-Path (Join-Path $DshHome "profiles\$p\cordis.patch.yml")) { return $p }
  }
  return 'desktop'  # 默认 Desktop 版
}

# ---------- 安装主体 ----------
function Install-Plugins {
  param([string]$Src, [string]$DshHome)
  $profile = Get-ProfileDir -DshHome $DshHome
  $installDir = Join-Path $DshHome "profiles\$profile\node_modules\atri-for-dsh"
  $patchYml = Join-Path $DshHome "profiles\$profile\cordis.patch.yml"
  $dataDir = Join-Path $DshHome 'atri'

  if (-not (Test-Path (Join-Path $DshHome 'profiles'))) {
    Write-Fail "未找到 DSH 配置目录：$DshHome\profiles"
    Write-Fail '请先安装并启动过一次 DeepSeek Harness（或设置 DSH_HOME 环境变量指向配置目录）'
    throw 'DSH 配置目录不存在'
  }

  # 1. 静态包齐备性（源码仓库模式：缺包时尝试构建）
  if (-not (Test-Path (Join-Path $Src 'package\host.mjs'))) {
    Write-Fail '缺少 package/host.mjs（这不是完整发行包或源码未构建）'
    if (Get-Command node -ErrorAction SilentlyContinue) {
      Write-Info '检测到 node，尝试构建静态包…'
      & node (Join-Path $Src 'tools\build_static.mjs')
      if ($LASTEXITCODE -ne 0) { throw 'build_static.mjs 失败' }
    } else {
      throw '缺少 node 且发行包不完整'
    }
  }

  Write-Info "[1/4] 安装插件到 profiles\$profile\node_modules\atri-for-dsh …"
  if (Test-Path $installDir) { Remove-Item -Recurse -Force $installDir }
  New-Item -ItemType Directory -Force -Path $installDir | Out-Null
  Copy-Tree -Src (Join-Path $Src 'package') -Dst $installDir -ExcludeDirs @('node_modules') -ExcludeFiles @()
  Copy-Tree -Src (Join-Path $Src 'plugin\web') -Dst (Join-Path $installDir 'plugin\web') -ExcludeDirs @('__pycache__') -ExcludeFiles @('*.pyc')
  foreach ($r in @('assets', 'config', 'persona')) {
    $rsrc = Join-Path $Src $r
    if (Test-Path $rsrc) {
      Copy-Tree -Src $rsrc -Dst (Join-Path $installDir $r) -ExcludeDirs @('__pycache__') -ExcludeFiles @('*.pyc')
    }
  }
  Copy-Tree -Src (Join-Path $Src 'tools') -Dst (Join-Path $installDir 'tools') `
    -ExcludeDirs @('__pycache__') `
    -ExcludeFiles @('*.pyc', 'build_static.mjs', 'make_dist.ps1')

  # 2. 运行数据目录 + 配置文件
  Write-Info '[2/4] 初始化运行数据目录（配置/记忆/临时/参考音频）…'
  foreach ($d in @('config', 'memory', 'tmp', 'refs')) {
    New-Item -ItemType Directory -Force -Path (Join-Path $dataDir $d) | Out-Null
  }
  $dataConfig = Join-Path $dataDir 'config\atri.json'
  if (-not (Test-Path $dataConfig)) {
    $seed = Join-Path $Src 'config\atri.json'
    if (Test-Path $seed) { Copy-Item -Force $seed $dataConfig }
  }

  # 复制参考音频（GPT-SoVITS 音色参考）到 refs 并写入配置
  $refDirs = @(
    (Join-Path $Src 'refs'),
    (Join-Path $Src 'ATRI_GPT-SoVITS'),
    (Join-Path (Split-Path $Src) 'ATRI_GPT-SoVITS')
  )
  $foundRef = $null
  foreach ($rd in $refDirs) {
    if (Test-Path $rd) {
      $wavs = Get-ChildItem -Path $rd -Filter '*.wav' -File -ErrorAction SilentlyContinue
      if ($wavs) {
        $foundRef = $rd
        break
      }
    }
  }
  if ($foundRef) {
    $destRefs = Join-Path $dataDir 'refs'
    Copy-Item (Join-Path $foundRef '*.wav') $destRefs -Force -ErrorAction SilentlyContinue
    $firstWav = Get-ChildItem -Path $destRefs -Filter '*.wav' -File | Select-Object -First 1
    if ($firstWav) {
      try {
        $cfg = Get-Content -Raw -Encoding UTF8 $dataConfig | ConvertFrom-Json
        if (-not $cfg.refAudio) {
          $cfg.refAudio = $firstWav.FullName
          $cfg.promptText = [System.IO.Path]::GetFileNameWithoutExtension($firstWav.Name)
          [System.IO.File]::WriteAllText($dataConfig, ($cfg | ConvertTo-Json -Depth 10), (New-Object System.Text.UTF8Encoding $false))
          Write-Ok "参考音频已就绪：$($firstWav.Name)"
        }
      } catch {
        Write-Warn "写入参考音频配置失败（不影响安装）：$($_.Exception.Message)"
      }
    }
  } else {
    Write-Warn '未找到参考音频 wav（可把 ATRI_GPT-SoVITS 的 wav 放到插件数据目录 refs 下，或在设置页手动配置）'
  }

  # 3. 主机组合补丁层插入 atri 行（幂等 + 自动备份，始终保证顶层是合法 YAML 数组）
  Write-Info "[3/4] 写入主机补丁层 $profile\cordis.patch.yml …"
  $patchHeader = '# Your patch layer for this dsh profile, applied after every bundle layer:'
  $defaultPatch = $patchHeader + "`r`n[]`r`n"
  $patchDir = Split-Path $patchYml
  if (-not (Test-Path $patchDir)) { New-Item -ItemType Directory -Force -Path $patchDir | Out-Null }
  if (-not (Test-Path $patchYml)) {
    [System.IO.File]::WriteAllText($patchYml, $defaultPatch, (New-Object System.Text.UTF8Encoding $true))
    Write-Warn '补丁层文件不存在，已重建默认空文件'
  } else {
    $curText = Get-Content -Raw -Encoding UTF8 $patchYml
    $trimText = ($curText -replace '^\uFEFF', '').Trim()
    # 合法数组：包含 block 条目（- 开头）或 flow 数组（[] 行 / 整个文件是 [..]），允许注释行
    $looksArray = ($trimText -match '(?m)^\s*-\s') -or ($trimText -match '(?m)^\s*\[\s*\]') -or ($trimText -match '^\[')
    if ($trimText.Length -eq 0 -or -not $looksArray) {
      Copy-Item $patchYml ($patchYml + '.bak-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
      [System.IO.File]::WriteAllText($patchYml, $defaultPatch, (New-Object System.Text.UTF8Encoding $true))
      Write-Warn 'cordis.patch.yml 不是合法的顶层数组，已重建为默认空文件（原内容备份 .bak-*）'
    }
  }
  $yml = Get-Content -Raw -Encoding UTF8 $patchYml
  $yml = $yml -replace '^\uFEFF', ''
  $yml = [regex]::Replace($yml, '(?m)^[ \t]*\[\][ \t]*\r?\n?', '')
  $added = $false
  if ($yml -notmatch 'id: atri\b') {
    Copy-Item $patchYml ($patchYml + '.bak-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
    $row = @'

# ── ATRI（亚托莉助手；由 install-atri.ps1 管理） ──────────
- insert:
    - id: atri
      name: atri-for-dsh
'@
    $yml = $yml.TrimEnd() + $row
    $added = $true
  }
  [System.IO.File]::WriteAllText($patchYml, $yml, (New-Object System.Text.UTF8Encoding $true))
  if ($added) {
    Write-Ok '已在 cordis.patch.yml 插入 atri 行（原文件已备份为 .bak-*）'
  } else {
    Write-Ok 'atri 行已存在；已清理补丁文件（移除空数组 []）'
  }

  # 4. TTS 通道（交互选择；默认 GPT-SoVITS 自动部署）
  Write-Info '[4/4] 配置 TTS 通道…'
  $channel = Select-TtsChannel
  $dataConfig = Join-Path $dataDir 'config\atri.json'
  if (Test-Path $dataConfig) {
    try {
      $cfg = Get-Content -Raw -Encoding UTF8 $dataConfig | ConvertFrom-Json
      $cfg.provider = $channel
      [System.IO.File]::WriteAllText($dataConfig, ($cfg | ConvertTo-Json -Depth 10), (New-Object System.Text.UTF8Encoding $false))
      Write-Ok "TTS 通道已设为：$channel"
    } catch {
      Write-Warn "写入 TTS 通道配置失败（不影响安装）：$($_.Exception.Message)"
    }
  }

  if ($channel -eq 'gptsovits') {
    $running = $false
    try {
      $resp = Invoke-WebRequest -Uri 'http://127.0.0.1:9880/docs' -UseBasicParsing -TimeoutSec 3
      $running = ($resp.StatusCode -eq 200)
    } catch { $running = $false }
    if ($running) {
      Write-Ok 'GPT-SoVITS 服务已在运行（127.0.0.1:9880）'
    } else {
      Write-Info '未检测到 GPT-SoVITS 服务，尝试自动部署（clone + 依赖 + 权重 + 启动，耗时较长）…'
      $deploy = Join-Path $Src 'tools\deploy-gptsovits.ps1'
      if (Test-Path $deploy) {
        & powershell -NoProfile -ExecutionPolicy Bypass -File $deploy
      } else {
        Write-Warn '未找到部署脚本，请按 docs/gptsovits-setup.md 手动部署'
      }
    }
  } elseif ($channel -eq 'edge') {
    # 注意：PS 5.1 下 $ErrorActionPreference=Stop 会把 native stderr 视为致命错误，临时降级
    $python = $null
    try { $python = (Get-Command python -ErrorAction Stop).Source } catch { $python = $null }
    if ($python) {
      $prevEap = $ErrorActionPreference
      $ErrorActionPreference = 'Continue'
      & $python -c "import edge_tts" 2>$null
      $edgeReady = ($LASTEXITCODE -eq 0)
      if (-not $edgeReady) {
        Write-Info '未检测到 edge-tts，正在安装（需联网）…'
        & $python -m pip install --quiet edge-tts 2>$null
        if ($LASTEXITCODE -eq 0) { Write-Ok 'edge-tts 安装完成，Edge TTS 通道开箱即用' }
        else { Write-Warn 'edge-tts 安装失败：可在设置页切换 TTS 通道' }
      } else {
        Write-Ok 'edge-tts 已就绪'
      }
      $ErrorActionPreference = $prevEap
    } else {
      Write-Warn '未检测到 Python：Edge TTS 需要 Python 3.9+（pip install edge-tts）'
    }
  } else {
    Write-Warn '浏览器日语语音：请确保系统安装了日语语音包（Windows：设置 → 语言 → 日本語 → 下载语音）'
  }

  Write-Host ''
  Write-Ok '安装完成！'
  Write-Host '  · 重启 DSH（或在设置页手动重载）后，亚托莉对所有会话自动加载。'
  Write-Host "  · 插件目录：$installDir"
  Write-Host "  · 数据目录：$dataDir（配置/记忆/临时，升级不丢）"
  Write-Host '  · 卸载：本脚本加 -Uninstall 参数，或删除 cordis.patch.yml 中的 atri insert 段 + 插件目录。'
}

# ---------- 卸载 ----------
function Uninstall-Plugins {
  param([string]$DshHome)
  $profile = Get-ProfileDir -DshHome $DshHome
  $installDir = Join-Path $DshHome "profiles\$profile\node_modules\atri-for-dsh"
  $patchYml = Join-Path $DshHome "profiles\$profile\cordis.patch.yml"
  $dataDir = Join-Path $DshHome 'atri'

  if (Test-Path $patchYml) {
    $yml = Get-Content -Raw -Encoding UTF8 $patchYml
    $pattern = "(?ms)(\r?\n\s*# ── ATRI[^\r\n]*)?\r?\n- insert:\r?\n\s+- id: atri\r?\n\s+name: atri-for-dsh"
    if ($yml -match $pattern) {
      Copy-Item $patchYml ($patchYml + '.bak-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
      $yml = $yml -replace $pattern, ''
      $trim = ($yml -replace '^\uFEFF', '').Trim()
      $looksArray = ($trim -match '(?m)^\s*-\s') -or ($trim -match '(?m)^\s*\[\s*\]') -or ($trim -match '^\[')
      if ($trim.Length -eq 0 -or -not $looksArray) {
        [System.IO.File]::WriteAllText($patchYml, "# Your patch layer for this dsh profile, applied after every bundle layer:`r`n[]`r`n", (New-Object System.Text.UTF8Encoding $true))
        Write-Ok '已从 cordis.patch.yml 移除 atri 行（原内容备份 .bak-*）；文件已重置为合法空数组 []'
      } else {
        [System.IO.File]::WriteAllText($patchYml, ($trim + "`r`n"), (New-Object System.Text.UTF8Encoding $true))
        Write-Ok '已从 cordis.patch.yml 移除 atri 行（备份 .bak-*）'
      }
    }
  }
  if (Test-Path $installDir) {
    Remove-Item -Recurse -Force $installDir
    Write-Ok "已删除插件目录：$installDir"
  }
  Write-Ok "运行数据保留在：$dataDir（如需彻底清除请手动删除）"
  Write-Host '重启 DSH 后生效。'
}

# ============================================================
# 主流程
# ============================================================

# ---------- 在线自举：`irm <url> | iex` 场景（$PSScriptRoot 为空）或本地缺包时 ----------
function Invoke-OnlineBootstrap {
  $GithubOwner = 'Starmeteo'
  $GithubRepo = 'atri-for-dsh'
  $ReleaseZipUrl = "https://github.com/$GithubOwner/$GithubRepo/releases/latest/download/ATRI-for-DSH.zip"
  Write-Info '== 在线模式：下载 ATRI 发行包 …'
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
  if (-not (Test-Path (Join-Path $inner 'package\host.mjs'))) {
    if (Test-Path (Join-Path $extract 'package\host.mjs')) { $inner = $extract }
  }
  if (-not (Test-Path (Join-Path $inner 'install-atri.ps1'))) {
    Write-Fail '下载的包不完整（缺少 install-atri.ps1 / package/host.mjs）'
    exit 1
  }
  if ($Uninstall) {
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $inner 'install-atri.ps1') -Uninstall
  } else {
    $innerArgs = @()
    if ($script:ProfileOverride -ne '') { $innerArgs += @('-Profile', $script:ProfileOverride) }
    if ($script:Channel -ne '') { $innerArgs += @('-Channel', $script:Channel) }
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $inner 'install-atri.ps1') @innerArgs
  }
  $code = $LASTEXITCODE
  Remove-Item -Recurse -Force $stage -ErrorAction SilentlyContinue
  exit $code
}

$isOnline = ($null -eq $PSScriptRoot) -or -not (Test-Path (Join-Path $PSScriptRoot 'package\host.mjs'))
if ($isOnline) {
  Invoke-OnlineBootstrap
}

Write-Host ''
Write-Host '== ATRI for DSH 安装/管理 ==' -ForegroundColor Cyan
$dshHome = Get-DshHome
Write-Host "DSH 配置目录：$dshHome" -ForegroundColor Gray

if ($Uninstall) {
  Uninstall-Plugins -DshHome $dshHome
  exit 0
}

Install-Plugins -Src $PSScriptRoot -DshHome $dshHome
