# ATRI for DSH — 架构设计

## 总体架构

```
Browser (client half, plugin/src/client.js)
├─ 右侧栏 iframe /atri/panel.html（Live2D 渲染 + 语音队列轮询 + TTS 播放 + 聊天）
└─ 设置页 + 状态轮询（host.call RPC）
        │  同源 HTTP（/atri/*）+ RPC
Host (plugin/src/host.js)
├─ session/event 监听 → 回复按句切分 → 语音队列
├─ webServer 路由：/atri/tts|poll|chat|chatstream|manifest|panel|assets|rpc|action|memory|report
├─ TTS：GPT-SoVITS api_v2（curl POST /tts → wav），句级预热 + LRU 缓存
├─ 长期记忆 + 主动搭话/事件播报 + 人格注入（systemPrompt.section）
```

## 与 amadeus-for-dsh 的差异

| 维度 | Amadeus | ATRI（本项目） |
| --- | --- | --- |
| 角色 | 牧濑红莉栖（毒舌傲娇科学家） | 亚托莉（元气高性能机器人少女） |
| UI | 红色翻盖手机 | CRT 海天终端（扫描线 + 海天背景 + 机械外壳） |
| TTS | Edge-TTS / VOICEVOX / Aqua / OpenAI 兼容 | GPT-SoVITS（专属音色）优先，浏览器日语兜底 |
| Live2D | Cubism 2 kurisu | Cubism 3 atri_8（4096 纹理，16 表情 + 腮红参数） |
| 主动互动 | 来电（铃声 + 震屏） | 主动搭话（提示条 + 开机就绪语） |
| 情绪 | 12+ 情绪映射 f01-f04 | 参数驱动（ParamCheek 腮红 / 眉毛 / 嘴 / 眼球） |

## 语音链路

1. 回复 → 按句切分（≤200 字/句、≤12 句/条）→ 入队；iframe 每 ~180ms 轮询取句。
2. Host 在句子入队后**并行预热合成**（最多 3 路），前端拉取时大概率命中缓存。
3. TTS 合成：curl POST `{gptsovitsUrl}/tts`（api_v2 协议），参数含 `text/text_lang/ref_audio_path/prompt_text/prompt_lang/top_k/top_p/temperature/speed_factor/media_type`，返回 wav 落盘后经 `fs.readBytes` 读回同源返回。
4. 口型：GPT-SoVITS 无词级时间戳，用 **AudioContext AnalyserNode 音频能量**实时驱动 `ParamMouthOpenY`；浏览器语音通道用定时嘴型兜底。
5. 失败策略：host 合成失败 → 面板自动尝试浏览器 `speechSynthesis` 日语；均不可用时静默跳过并上报。

## Live2D

- 模型资产：`assets/live2d/atri/`（从 `atri.exe` 自解压 zip 中提取的 `atri_8.model3.json/.moc3/physics3.json/cdi3.json` + 4096 纹理 + 16 个 exp3）。
- 渲染：pixi.js v7 + pixi-live2d-display cubism4 + live2dcubismcore（本地 vendor，CDN 兜底）。
- 动画：常驻循环（眨眼 2.5~6s、呼吸正弦、视线扫视、头部/身体慢摆）；说话时按情绪切换动作模式（5 种说话动作池）；情绪表情 260ms 缓动过渡。
- 布局：`config/manifest.json` 描述模型 URL/format/scale/layout；面板支持本地校准记忆（localStorage）。

## 人格注入

`systemPrompt.section({name:'atri-persona', text:() => config.personaOn ? personaText : ''})`，默认关闭；文本来自 `persona/prompt.txt`。

## 配置（%DSH_HOME%\atri\config\atri.json）

键：`voiceOn personaOn themeOn chatOn idleChatOn idleChatMs provider(gptsovits|browser) gptsovitsUrl gptsovitsApiKey refAudio promptText promptLang textLang speedFactor topK topP temperature maxCharsPerTurn chatApiKey chatBaseUrl chatModel sttProvider sttApiUrl sttApiKey sttModel`。`setConfig` 白名单校验后写回。

## 兼容性

- **静态安装**：`package/host.mjs` + `client.mjs`（由 `tools/build_static.mjs` 生成），完整 Node 环境（fetch/Buffer/process），ROOT 由 `import.meta.url` 推导（安装目录）。
- **会话内动态加载**：同一份 `plugin/src/host.js` 源码以动态 Cordis 插件运行（受限环境无 fetch/Buffer/process）：LLM 走 `llm` 服务流式；TTS 走 curl 子进程；**ROOT 需要动态探测**（注意：`sandboxPolicy.workspaceRoot` 指向 DSH 自身目录（如 `D:\DSH Desktop`），并非会话工作区；项目根通过会话 cwd / workspaceRegistry / 候选探测确定；开发时也可用 `ATRI_ROOT` 环境变量显式指定）。
- 冒烟测试：`node tools/smoke-test.mjs`（VM 模拟受限环境，验证启动/路由/RPC/配置/参考音频探测）。

## 合规

角色形象/声音/台词归 Frontwing / ANIPLEX.EXE；Live2D 模型与 GPT-SoVITS 音色为粉丝制作，仅供个人学习，禁止商用。
