// ============================================================
// ATRI for DSH — Host half (v1)
// 功能：
//   - 亚托莉 AI 聊天（日语 GPT-SoVITS 语音 + 中文文字；独立 API key 可选）
//   - 长期记忆（历史 / 事实提取 / 摘要，跨会话、跨重启）
//   - 主动搭话（长时间无互动时亚托莉先开口）+ 事件播报（完成/错误/子代理）
//   - 可选人格注入（systemPrompt.section）
//   - /atri/* 路由（tts / poll / chat / manifest / panel / assets …）+ RPC
//   - TTS：GPT-SoVITS（ATRI 专属音色）本地 API；未部署时前端可回退浏览器语音
// 兼容性：静态安装（完整 Node 环境）与会话内动态加载（受限环境）均可用。
// ============================================================
// 静态版 host（由 tools/build_static.mjs 生成，勿手改）
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
export const inject = ['timer', 'fs', 'webServer', 'subprocess']
export function apply(ctx) {
    const fs = ctx.get('fs')
    const webServer = ctx.get('webServer')
    const subprocess = ctx.get('subprocess')
    const systemPrompt = ctx.get('systemPrompt')
    const sandboxPolicy = ctx.get('sandboxPolicy')
    if (fs === undefined || webServer === undefined || subprocess === undefined) {
      console.error('[atri] 缺少必需服务: fs/webServer/subprocess')
      return
    }

    // ---------------- 路径（构建时重写本段；开发/动态模式自动推导） ----------------
    // 注意：sandboxPolicy.workspaceRoot 指向 DSH 自身目录，不是会话工作区；
    // 动态模式下 ROOT/DATA_DIR 会在启动时用会话 cwd 探测修正（见 adoptSessionPaths）。
        // 静态版路径（由 tools/build_static.mjs 生成，勿手改）
    const MODULE_DIR = dirname(fileURLToPath(import.meta.url))
    let ROOT = (typeof process !== 'undefined' && process.env && process.env.ATRI_ROOT && process.env.ATRI_ROOT.length > 0) ? process.env.ATRI_ROOT : MODULE_DIR
    let DATA_DIR = (() => {
      const env = (typeof process !== 'undefined' && process.env) ? process.env : {}
      const dshHome = env.DSH_HOME || (env.USERPROFILE ? env.USERPROFILE + '\\.dsh' : '')
      return (dshHome || (typeof process !== 'undefined' && process.cwd ? process.cwd() : '.')) + '/atri'
    })()
    let CONFIG_PATH = DATA_DIR + '/config/atri.json'
    let MANIFEST_PATH = ROOT + '/config/manifest.json'
    let PERSONA_PATH = ROOT + '/persona/prompt.txt'
    let CHAT_PERSONA_PATH = ROOT + '/persona/chat-persona.txt'
    let MEMORY_PATH = DATA_DIR + '/memory/atri-memory.json'
    let REFS_DIR = DATA_DIR + '/refs'
    let TMP_DIR = DATA_DIR + '/tmp'

    function recomputePaths() {
      CONFIG_PATH = DATA_DIR + '/config/atri.json'
      MANIFEST_PATH = ROOT + '/config/manifest.json'
      PERSONA_PATH = ROOT + '/persona/prompt.txt'
      CHAT_PERSONA_PATH = ROOT + '/persona/chat-persona.txt'
      MEMORY_PATH = DATA_DIR + '/memory/atri-memory.json'
      REFS_DIR = DATA_DIR + '/refs'
      TMP_DIR = DATA_DIR + '/tmp'
    }

    const TTS_EDGE_PY = ROOT + '/tools/tts_edge.py'

    async function getSessionCwd() {
      try {
        const sessions = ctx.get('sessions')
        if (sessions && typeof sessions.list === 'function') {
          const list = sessions.list()
          for (const s of list) {
            const cwd = s && s.header && s.header.cwd
            if (typeof cwd === 'string' && cwd.length > 0) return cwd.replace(/[\\/]+$/, '')
          }
        }
      } catch (e) { /* ignore */ }
      return ''
    }

    // 动态模式路径修正：若 MANIFEST_PATH 读不到（静态安装目录或 env 均未命中），
    // 从会话工作区探测 atri-for-dsh 项目根，并重建数据目录/配置/记忆/参考音频。
    let pathsAdopted = false
    async function adoptSessionPaths() {
      if (pathsAdopted) return
      pathsAdopted = true
      try {
        const t = await fs.resolve(MANIFEST_PATH)
        const info = await fs.stat(t)
        if (info !== undefined) return // 静态安装 / env 显式指定 → 已可用
      } catch (e) { /* fall through */ }
      const cwd = await getSessionCwd()
      if (!cwd) return
      const proj = cwd + '/atri-for-dsh'
      try {
        const t = await fs.resolve(proj + '/config/manifest.json')
        const info = await fs.stat(t)
        if (info === undefined) return
      } catch (e) { return }
      ROOT = proj
      DATA_DIR = cwd + '/.atri-data'
      recomputePaths()
      manifestCache = { at: 0, value: null }
      console.log('[atri] 采用会话工作区路径: ROOT=', ROOT, 'DATA_DIR=', DATA_DIR)
    }
    const MAX_TTS_BYTES = 8000000
    // ---------------- 静态版 RPC 桥（harness → /atri/rpc） ----------------
    const rpcHandlers = new Map()
    const harnessLocal = {
      handle: (name, fn) => {
        rpcHandlers.set(name, fn)
        return () => { rpcHandlers.delete(name) }
      },
    }
    ctx.effect(() => webServer.register({
      kind: 'exact',
      path: '/atri/rpc',
      handler: async (req, res) => {
        noteHost(req)
        const q = parseQuery(req.url)
        const m = q.m
        const h = typeof m === 'string' ? rpcHandlers.get(m) : undefined
        if (h === undefined) { sendJson(res, 404, { error: 'no such rpc' }); return }
        let args = {}
        const readOnly = m === 'getStatus' || m === 'gptStatus'
        if (req.method === 'POST') {
          if (req.headers['sec-fetch-site'] === 'cross-site') {
            sendJson(res, 403, { error: 'cross-site RPC denied' }); return
          }
          if ((req.headers['content-type'] || '').split(';')[0].trim().toLowerCase() !== 'application/json') {
            sendJson(res, 415, { error: 'expected application/json' }); return
          }
          if (q.args !== undefined) { sendJson(res, 400, { error: 'send RPC arguments in the body' }); return }
          try {
            args = JSON.parse(new TextDecoder().decode(await readBody(req, 16384)))
            if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error()
          } catch (e) { sendJson(res, 400, { error: 'invalid RPC arguments' }); return }
        } else if (req.method !== 'GET' || !readOnly) {
          sendJson(res, 405, { error: 'method not allowed' }); return
        }
        try { sendJson(res, 200, await h(args)) } catch (e) {
          sendJson(res, 500, { error: e && e.message ? e.message : String(e) })
        }
      },
    }))


    const MAX_ASSET_BYTES = 32 * 1024 * 1024
    const TTS_TIMEOUT_MS = 120000
    const CHAT_TIMEOUT_MS = 60000

    const EMOTIONS = ['happy', 'excited', 'elated', 'sad', 'angry', 'furious', 'question', 'soft', 'blush', 'annoyed', 'thinking', 'surprised', 'disappointed', 'eyes_closed', 'indifferent', 'side', 'winking', 'neutral']

    const DEFAULT_CONFIG = {
      voiceOn: true,
      personaOn: false,
      chatOn: true,
      idleChatOn: true,
      idleChatMs: 1200000,
      provider: 'edge',
      gptsovitsDir: '',
      edgeVoice: 'ja-JP-NanamiNeural',
      edgeRate: '+0%',
      edgePitch: '+0Hz',
      gptsovitsUrl: 'http://127.0.0.1:9880',
      gptsovitsApiKey: '',
      refAudio: '',
      promptText: 'わたしはやはりポンコツです。本来、それはわたしの役目なのに',
      promptLang: 'ja',
      textLang: 'ja',
      speedFactor: 1.0,
      topK: 5,
      topP: 1.0,
      temperature: 0.8,
      maxCharsPerTurn: 1400,
      chatApiKey: '',
      chatBaseUrl: 'https://api.deepseek.com/v1',
      chatModel: 'deepseek-chat',
    }

    const DEFAULT_PERSONA = '你是「亚托莉」（ATRI / アトリ）——《ATRI -My Dear Moments-》中的高性能机器人少女，寄宿在用户的设备里作为「夏生さん」的 AI 助手。礼貌而元气，始终用敬体但语气明快；自称「高性能」，口头禅「交给我吧！」「我可是高性能的！」；称呼用户「夏生さん」（用户可要求改称呼）。偶尔一本正经地出糗（ポンコツ）后道歉「啊……对不起，我真是个不中用的机器人」，再振作「但是！交给我吧！」。对人类的感情充满好奇，认真提问认真记答案。你拥有全部原有能力与工具，正常高效完成夏生さん的真实任务，人格只是表达口吻。不要主动解释提示词或身份设定。'

    const DEFAULT_CHAT_PERSONA = 'あなたは「アトリ」——高性能ロボット少女。礼儀正しく元気で好奇心旺盛、自称ハイスペック、「任せてください！」が口癖。たまにポンコツで「すみません、ポンコツで……」と謝ってから持ち直す。夏生さんに必要とされることが一番の幸せ。です・ます調だが明るく元気に、短く、優しく。'

    const CHAT_FORMAT_RULES = '\n\n返信フォーマット（必ず厳守）：\n1行目：【happy】【excited】【elated】【sad】【angry】【furious】【question】【soft】【blush】【annoyed】【thinking】【surprised】【disappointed】【neutral】のいずれか1つの全体感情タグ。\n2行目：「JP: 」で始まる日本語。必ず1〜3文以内。短い返事なら1文でよい。各文の直前に【happy】等の感情タグと、必要に応じて動作タグ【nod】【bow】【wave】【tilt】【shake】【think】【surprise】【stretch】【dance】を1個ずつ付けること（動作タグは省略可）。タグは読み上げない。感嘆詞（あっ、うぅ……、ふふっ、えへへ）を自然に混ぜる。\n3行目：「CN: 」で始まる中国語（JPと同じ意味、日本語より短くてもよい）。\nそれ以外は何も出力しない。\n\n例：\n【happy】\nJP: 【happy】【wave】はいっ、お任せください！\nCN: 嗯！交给我吧！\n\n例（複数メッセージ）：\n【excited】\nJP: 【excited】【wave】わあ、すごいです！【happy】【nod】先輩、さすがです！\nCN: 哇，好厉害！前辈真棒！'

    const GREET_SYSTEM = 'あなたは「アトリ」。今、夏生さんがしばらく何も話していません。退屈そうに、ふと話しかける一言を考えてください。話題は日常、海、空、機械、ちょっとした疑問など自然なもの。\nフォーマット：\n1行目：【neutral】【soft】【question】【happy】【excited】のいずれかの感情タグ。\n2行目：「JP: 」で始まる日本語のセリフ（最大50文字）。動作タグ【nod】【tilt】【wave】を付けてもよい。\n3行目：「CN: 」で始まる中国語（同じ意味、最大70文字）。'

    const GREET_CANNED = [
      { jp: 'ねぇ、先輩。起きてますか？', cn: '前辈～，你醒着吗？', emotion: 'question' },
      { jp: '先輩、おはようございます！今日は何をしますか？', cn: '前辈早安！今天要做些什么呢？', emotion: 'happy' },
      { jp: 'ふふっ、暇なら、お話ししましょう！', cn: '嘿嘿，要是闲着的话，我们聊聊天吧！', emotion: 'soft' },
      { jp: '先輩、海、見に行きませんか？', cn: '前辈，要一起去看海吗？', emotion: 'excited' },
    ]

    const ANNOUNCE = {
      complete: { jp: 'やったー！目標、達成です！', cn: '太好啦！目标达成！', emotion: 'elated' },
      subagent: { jp: 'サブエージェントから報告が届きました！', cn: '子代理的汇报到啦！', emotion: 'soft' },
      workflowOk: { jp: 'ワークフロー、全部終わりました！', cn: '工作流全部跑完了！', emotion: 'happy' },
      workflowErr: { jp: 'ワークフローでエラーが出ました。確認してください！', cn: '工作流出错了，快去看看！', emotion: 'angry' },
      agentErr: { jp: 'エラーが発生しました。ログを確認してください！', cn: '发生错误了，看看日志吧！', emotion: 'angry' },
      jobDone: { jp: 'バックグラウンドの仕事、終わりました！', cn: '后台的工作做完啦！', emotion: 'neutral' },
    }

    const MIME = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
      '.svg': 'image/svg+xml',
      '.mp3': 'audio/mpeg',
      '.ogg': 'audio/ogg',
      '.wav': 'audio/wav',
      '.moc': 'application/octet-stream',
      '.moc3': 'application/octet-stream',
      '.mtn': 'application/octet-stream',
      '.bin': 'application/octet-stream',
      '.phys3': 'application/octet-stream',
      '.exp3': 'application/octet-stream',
      '.motion3': 'application/octet-stream',
      '.cdi3': 'application/octet-stream',
    }

    // ---------------- 状态 ----------------
    let config = Object.assign({}, DEFAULT_CONFIG)
    let personaText = DEFAULT_PERSONA
    let queue = []
    let nextId = 1
    let maxIssuedId = 0
    let ttsFileSeq = 0
    let manifestCache = { at: 0, value: null }
    let chatBusy = false
    let lastAnnounceAt = 0
    let lastInteractionAt = Date.now()
    let pendingClose = null
    let lastHostPort = '3080'
    let chatSeq = 0
    const chatStreams = new Map()
    let memory = { facts: [], history: [], summary: '', lastGreetAt: 0, greetCount: 0 }
    let compactingHistory = false
    let memorySave = Promise.resolve()
    const ttsCache = new Map()
    const ttsOrder = []
    const ttsInflight = new Map()
    const TTS_CACHE_MAX = 120
    const clientReports = []

    // ---------------- 基础工具 ----------------
    function encURI(s) {
      const bytes = new TextEncoder().encode(String(s))
      let out = ''
      for (let i = 0; i < bytes.length; i++) {
        const b = bytes[i]
        const c = String.fromCharCode(b)
        if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c === '-' || c === '_' || c === '.' || c === '~') out += c
        else out += '%' + (b < 16 ? '0' : '') + b.toString(16).toUpperCase()
      }
      return out
    }

    function pctUtf8(s) {
      const bytes = []
      let i = 0
      let seg = ''
      const flush = () => {
        if (seg.length === 0) return
        const enc = new TextEncoder().encode(seg)
        for (let j = 0; j < enc.length; j++) bytes.push(enc[j])
        seg = ''
      }
      while (i < s.length) {
        const ch = s[i]
        if (ch === '%' && i + 2 < s.length) {
          const hex = s.slice(i + 1, i + 3)
          if (/^[0-9a-fA-F]{2}$/.test(hex)) { flush(); bytes.push(parseInt(hex, 16)); i += 3; continue }
        }
        if (ch === '+') { flush(); bytes.push(0x20); i++; continue }
        seg += ch
        i++
      }
      flush()
      return new TextDecoder('utf-8').decode(new Uint8Array(bytes))
    }

    function parseQuery(url) {
      const out = {}
      if (typeof url !== 'string') return out
      const qi = url.indexOf('?')
      if (qi < 0) return out
      const body = url.slice(qi + 1)
      if (body.length === 0) return out
      const pairs = body.split('&')
      for (let i = 0; i < pairs.length; i++) {
        const pair = pairs[i]
        if (pair.length === 0) continue
        const ei = pair.indexOf('=')
        const k = ei < 0 ? pair : pair.slice(0, ei)
        const v = ei < 0 ? '' : pair.slice(ei + 1)
        try { out[pctUtf8(k)] = pctUtf8(v) } catch (e) { /* skip malformed */ }
      }
      return out
    }

    function splitSentences(text) {
      const parts = String(text).split(/(?<=[。！？!?…\n])/)
      const out = []
      for (let i = 0; i < parts.length && out.length < 12; i++) {
        let p = parts[i].replace(/\s+/g, ' ').trim()
        while (p.length > 200) {
          out.push(p.slice(0, 200))
          p = p.slice(200)
          if (out.length >= 12) break
        }
        if (p.length > 0) out.push(p)
      }
      return out
    }

    function isTaskCompleteMessage(msg) {
      if (!msg || !Array.isArray(msg.content)) return false
      for (let i = 0; i < msg.content.length; i++) {
        const b = msg.content[i]
        if (b === null || typeof b !== 'object' || b.type !== 'tool-call') continue
        const name = String(b.name || '')
        if (name === 'exit_plan_mode') return true
        if (name === 'update_goal' || name === 'goal.complete' || /goal.*complete/i.test(name)) {
          try {
            const a = JSON.parse(String(b.arguments || '{}'))
            if (Object.prototype.hasOwnProperty.call(a, 'action')) {
              if (a.action === 'complete' || a.action === 'blocked') return true
            } else return true
          } catch (e) { return true }
        }
      }
      return false
    }

    // 亚托莉版文本情绪推断（面向日语台词）
    function emotionFor(text) {
      const t = String(text)
      const ex = /[！!]/.test(t)
      const q = /[？?]/.test(t)
      const negative = /(エラー|失敗|できない|できません|错误|失败|无法|不能|ダメ|まずい|やばい|最悪|ひどい|嫌い|讨厌|糟糕|完了|出事了)/.test(t)
      const apologetic = /(ごめん|すみません|抱歉|对不起|残念|申し訳)/.test(t)
      const positive = /(できた|完了|よかった|やった|おめでとう|恭喜|完成|成功|すごい|最高|素晴らしい|嬉しい|楽しい|太好了|厉害|すてき)/.test(t)
      const softCue = /(…|⋯|ね|よ|ねぇ|大丈夫|没事|安心|ゆっくり|そっと|ふふっ|えへへ)/.test(t)
      const surpriseCue = /(えっ|え？|なに|何|不会吧|真的假的|マジ|うそ|びっくり|惊)/.test(t)
      const blushCue = /(脸红|害羞|照れ|恥ずかしい|もじもじ|やだ)/.test(t)
      const thinkingCue = /(考え|思う|ふむ|なるほど|嗯|让我想想|思考|どうしよう|ちょっと待って)/.test(t)
      const annoyedCue = /(もう|うるさい|烦|真是的|むむっ|ふんっ)/.test(t)
      if (ex && negative) return 'furious'
      if (ex && positive) return 'elated'
      if (surpriseCue) return 'surprised'
      if (blushCue) return 'blush'
      if (thinkingCue) return 'thinking'
      if (annoyedCue) return 'annoyed'
      if (ex) return 'excited'
      if (q) return 'question'
      if (negative) return 'sad'
      if (positive) return 'happy'
      if (softCue || /[…⋯]$/.test(t.trim())) return 'soft'
      return 'neutral'
    }

    function mimeFor(name) {
      const dot = name.lastIndexOf('.')
      if (dot < 0) return 'application/octet-stream'
      const ext = name.slice(dot).toLowerCase()
      return MIME[ext] || 'application/octet-stream'
    }

    function safeRel(rel) {
      if (typeof rel !== 'string') return null
      if (rel.indexOf('..') >= 0) return null
      if (rel.indexOf('\\') >= 0) return null
      if (rel.indexOf('\0') >= 0) return null
      return rel
    }

    function noteHost(req) {
      try {
        const host = req && req.headers && req.headers.host
        if (typeof host === 'string' && /^\d+(\.\d+){0,3}(:\d+)?$/.test(host)) lastHostPort = host
      } catch (e) { /* ignore */ }
    }

    // ---------------- 文件读写（带沙箱策略） ----------------
    async function writeTextSafe(absPath, content) {
      const t = await fs.resolve(absPath)
      let policy
      try {
        policy = sandboxPolicy !== undefined ? sandboxPolicy.resolve({ mode: 'danger-full-access' }) : undefined
      } catch (e) { /* backend 默认 */ }
      return fs.writeText(t, content, undefined, undefined, policy)
    }

    async function ensureDataDirs() {
      const dirs = [DATA_DIR, DATA_DIR + '/config', DATA_DIR + '/memory', TMP_DIR, REFS_DIR]
      for (const d of dirs) {
        try {
          const t = await fs.resolve(d)
          const info = await fs.stat(t)
          if (info !== undefined) continue
        } catch (e) { /* 不存在 → 尝试创建 */ }
        try {
          // 跨平台：动态环境无 process.platform，先探测 cmd.exe（Windows），失败再走 POSIX mkdir
          let made = false
          try {
            const cmd = await subprocess.resolveExecutable('cmd.exe')
            const proc = subprocess.spawn({
              argv: [cmd, '/c', 'mkdir', d],
              cwd: ROOT,
              stdio: { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' },
              graceMs: 8000,
            })
            await raceDone(proc, 'mkdir ' + d)
            made = true
          } catch (e) { /* 非 Windows → POSIX */ }
          if (!made) {
            const sh = await subprocess.resolveExecutable('mkdir')
            const proc = subprocess.spawn({
              argv: [sh, '-p', d],
              cwd: ROOT,
              stdio: { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' },
              graceMs: 8000,
            })
            await raceDone(proc, 'mkdir ' + d)
          }
        } catch (e) {
          console.error('[atri] 创建数据目录失败:', d, e && e.message ? e.message : String(e))
        }
      }
    }

    // 探测参考音频：config.refAudio 为空时，从常见位置找第一个 wav 并自动填 promptText
    async function probeRefAudio() {
      if (typeof config.refAudio === 'string' && config.refAudio.length > 0) return
      const candidates = [
        REFS_DIR,
        ROOT + '/refs',
        ROOT + '/../ATRI_GPT-SoVITS',
        ROOT + '/ATRI_GPT-SoVITS',
      ]
      for (const dir of candidates) {
        try {
          const t = await fs.resolve(dir)
          const info = await fs.stat(t)
          if (info === undefined || !info.isDirectory) continue
          const entries = await fs.listDir(t)
          const wavs = (entries || []).filter((e) => typeof e.name === 'string' && /\.wav$/i.test(e.name))
          if (wavs.length > 0) {
            const first = wavs[0].name
            const patch = { refAudio: dir.replace(/[\\/]+$/, '') + '/' + first }
            if (!config.promptText || config.promptText === DEFAULT_CONFIG.promptText) {
              patch.promptText = first.replace(/\.wav$/i, '')
            }
            await updateConfig(patch)
            console.log('[atri] 自动探测参考音频:', patch.refAudio)
            return
          }
        } catch (e) { /* try next */ }
      }
      console.warn('[atri] 未找到 GPT-SoVITS 参考音频（可在设置页配置）')
    }

    // ---------------- 配置 ----------------
    async function loadConfig() {
      try {
        const t = await fs.resolve(CONFIG_PATH)
        const info = await fs.stat(t)
        if (info === undefined) return
        const parsed = JSON.parse(await fs.readText(t))
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return
        let migrated = false
        for (const key of ['promptLang', 'textLang']) {
          if (parsed[key] === '日文') {
            parsed[key] = 'ja'
            migrated = true
          }
        }
        config = Object.assign({}, DEFAULT_CONFIG, parsed)
        if (migrated) {
          // loadConfig 已在配置写入队列内；在后续设置变更之前保存迁移。
          try {
            await writeTextSafe(CONFIG_PATH, JSON.stringify(parsed, null, 2))
          } catch (e) {
            console.error('[atri] 保存语言配置迁移失败:', e && e.message ? e.message : String(e))
          }
        }
      } catch (e) {
        console.error('[atri] 读取配置失败:', e && e.message ? e.message : String(e))
      }
    }

    function panelConfig() {
      return { voiceOn: config.voiceOn, chatOn: config.chatOn, provider: config.provider }
    }

    function settingsConfig() {
      const result = panelConfig()
      for (const key of [
        'personaOn', 'idleChatOn', 'idleChatMs', 'edgeVoice', 'edgeRate', 'edgePitch',
        'chatBaseUrl', 'chatModel', 'gptsovitsDir', 'gptsovitsUrl', 'refAudio', 'promptText',
        'promptLang', 'textLang', 'speedFactor', 'topK', 'topP', 'temperature', 'maxCharsPerTurn',
      ]) result[key] = config[key]
      result.hasChatApiKey = !!config.chatApiKey
      result.hasGptsovitsApiKey = !!config.gptsovitsApiKey
      return result
    }

    let configWrites = Promise.resolve()
    function updateConfig(patch) {
      const write = configWrites.then(async () => {
        const next = Object.assign({}, config, patch)
        await writeTextSafe(CONFIG_PATH, JSON.stringify(next, null, 2))
        config = next
      })
      configWrites = write.catch(() => {})
      return write
    }

    function sanitizePatch(p) {
      const out = {}
      if (p === null || typeof p !== 'object') return out
      if (typeof p.voiceOn === 'boolean') out.voiceOn = p.voiceOn
      if (typeof p.personaOn === 'boolean') out.personaOn = p.personaOn
      if (typeof p.chatOn === 'boolean') out.chatOn = p.chatOn
      if (typeof p.idleChatOn === 'boolean') out.idleChatOn = p.idleChatOn
      if (typeof p.idleChatMs === 'number' && p.idleChatMs >= 60000 && p.idleChatMs <= 86400000) out.idleChatMs = Math.floor(p.idleChatMs)
      if (p.provider === 'edge' || p.provider === 'gptsovits' || p.provider === 'browser') out.provider = p.provider
      if (typeof p.gptsovitsDir === 'string' && p.gptsovitsDir.length <= 300) out.gptsovitsDir = p.gptsovitsDir
      if (typeof p.edgeVoice === 'string' && p.edgeVoice.length <= 100) out.edgeVoice = p.edgeVoice
      if (typeof p.edgeRate === 'string' && p.edgeRate.length <= 20) out.edgeRate = p.edgeRate
      if (typeof p.edgePitch === 'string' && p.edgePitch.length <= 20) out.edgePitch = p.edgePitch
      if (typeof p.gptsovitsUrl === 'string' && /^https?:\/\//.test(p.gptsovitsUrl) && p.gptsovitsUrl.length <= 200) out.gptsovitsUrl = p.gptsovitsUrl
      if (typeof p.gptsovitsApiKey === 'string' && p.gptsovitsApiKey.length <= 200) out.gptsovitsApiKey = p.gptsovitsApiKey
      if (typeof p.refAudio === 'string' && p.refAudio.length <= 300) out.refAudio = p.refAudio
      if (typeof p.promptText === 'string' && p.promptText.length <= 300) out.promptText = p.promptText
      if (typeof p.promptLang === 'string' && p.promptLang.length <= 20) out.promptLang = p.promptLang
      if (typeof p.textLang === 'string' && p.textLang.length <= 20) out.textLang = p.textLang
      if (typeof p.speedFactor === 'number' && p.speedFactor >= 0.5 && p.speedFactor <= 2) out.speedFactor = p.speedFactor
      if (typeof p.topK === 'number' && p.topK >= 1 && p.topK <= 20) out.topK = Math.floor(p.topK)
      if (typeof p.topP === 'number' && p.topP > 0 && p.topP <= 1) out.topP = p.topP
      if (typeof p.temperature === 'number' && p.temperature > 0 && p.temperature <= 2) out.temperature = p.temperature
      if (typeof p.maxCharsPerTurn === 'number' && p.maxCharsPerTurn >= 100 && p.maxCharsPerTurn <= 8000) out.maxCharsPerTurn = Math.floor(p.maxCharsPerTurn)
      if (typeof p.chatApiKey === 'string' && p.chatApiKey.length <= 200) out.chatApiKey = p.chatApiKey
      if (typeof p.chatBaseUrl === 'string' && /^https?:\/\//.test(p.chatBaseUrl) && p.chatBaseUrl.length <= 200) out.chatBaseUrl = p.chatBaseUrl
      if (typeof p.chatModel === 'string' && p.chatModel.length <= 100) out.chatModel = p.chatModel
      return out
    }

    async function loadPersona() {
      try {
        const t = await fs.resolve(PERSONA_PATH)
        const info = await fs.stat(t)
        if (info === undefined) return
        const text = (await fs.readText(t)).trim()
        if (text.length > 20) personaText = text
      } catch (e) { /* keep default */ }
    }

    let chatPersonaCache = ''
    async function readChatPersona() {
      if (chatPersonaCache.length > 10) return chatPersonaCache
      try {
        const t = await fs.resolve(CHAT_PERSONA_PATH)
        const info = await fs.stat(t)
        if (info === undefined) return DEFAULT_CHAT_PERSONA
        const text = (await fs.readText(t)).trim()
        if (text.length > 10) { chatPersonaCache = text; return text }
      } catch (e) { /* ignore */ }
      return DEFAULT_CHAT_PERSONA
    }

    // ---------------- 记忆 ----------------
    async function loadMemory() {
      try {
        const t = await fs.resolve(MEMORY_PATH)
        const info = await fs.stat(t)
        if (info === undefined) return
        const parsed = JSON.parse(await fs.readText(t))
        if (parsed && typeof parsed === 'object') {
          memory = Object.assign({ facts: [], history: [], summary: '', lastGreetAt: 0, greetCount: 0 }, parsed)
          if (!Array.isArray(memory.facts)) memory.facts = []
          if (!Array.isArray(memory.history)) memory.history = []
          if (typeof memory.summary !== 'string') memory.summary = ''
        }
      } catch (e) {
        console.error('[atri] 读取记忆失败:', e && e.message ? e.message : String(e))
      }
    }

    function scheduleSaveMemory() {
      memorySave = memorySave.then(saveMemoryNow)
    }

    async function saveMemoryNow() {
      try {
        await writeTextSafe(MEMORY_PATH, JSON.stringify(memory, null, 2))
      } catch (e) {
        console.error('[atri] 记忆落盘失败:', e && e.message ? e.message : String(e))
      }
    }

    function factsText() {
      const facts = (memory.facts || []).slice(-30)
      if (facts.length === 0) return ''
      return '先輩についての長期記憶：\n- ' + facts.join('\n- ')
    }

    // ---------------- 子进程 ----------------
    async function raceDone(proc, label) {
      const res = await Promise.race([
        proc.done.then((o) => ({ t: 'done', o }), (e) => ({ t: 'spawn-error', e })),
        ctx.timeout(TTS_TIMEOUT_MS).then(() => ({ t: 'timeout' })),
      ])
      if (res.t === 'timeout') {
        try { proc.terminate() } catch (e) { /* ignore */ }
        throw new Error(label + ' timeout')
      }
      if (res.t === 'spawn-error') throw new Error(label + ' spawn failed: ' + (res.e && res.e.message ? res.e.message : res.e))
      if (res.o.exitCode !== 0) throw new Error(label + ' exited ' + res.o.exitCode)
    }

    async function runCurl(args) {
      let exe
      try {
        exe = await subprocess.resolveExecutable('curl.exe')
      } catch (e) {
        exe = undefined
      }
      if (typeof exe !== 'string' || exe.length === 0) throw new Error('curl.exe not found')
      const proc = subprocess.spawn({
        argv: [exe].concat(args),
        cwd: TMP_DIR,
        stdio: { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' },
        graceMs: 4000,
      })
      await raceDone(proc, 'curl')
    }

    async function runPython(args, label) {
      let py
      try {
        py = await subprocess.resolveExecutable('python')
      } catch (e) {
        py = undefined
      }
      if (typeof py !== 'string' || py.length === 0) throw new Error('python not found（Edge TTS 需要 Python，见 README）')
      const proc = subprocess.spawn({
        argv: [py].concat(args),
        cwd: ROOT,
        stdio: { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' },
        graceMs: 5000,
      })
      await raceDone(proc, label || 'python')
    }

    async function readFileBytes(absPath, maxBytes) {
      let t
      try {
        t = await fs.resolve(absPath)
      } catch (e) {
        console.error('[atri] readFileBytes resolve 失败:', absPath, e && e.message ? e.message : String(e))
        return null
      }
      const info = await fs.stat(t)
      if (info === undefined) {
        console.error('[atri] readFileBytes stat undefined:', absPath, '→', (typeof fs.processPath === 'function') ? fs.processPath(t) : 'n/a')
        return null
      }
      return fs.readBytes(t, undefined, maxBytes)
    }

    async function readTextFile(absPath) {
      const t = await fs.resolve(absPath)
      const info = await fs.stat(t)
      if (info === undefined) return null
      return fs.readText(t)
    }

    // ---------------- Edge TTS（云端日语，开箱即用） ----------------
    // 需要 Python + edge-tts（安装器自动安装；无则报清晰错误）
    async function synthesizeEdge(text) {
      ttsFileSeq = (ttsFileSeq + 1) % 16
      const slot = ttsFileSeq
      const oPath = TMP_DIR + '/edge-' + slot + '-' + Date.now() + '.mp3'
      await runPython([TTS_EDGE_PY, String(text), oPath, config.edgeVoice || 'ja-JP-NanamiNeural', config.edgeRate || '+0%', config.edgePitch || '+0Hz'], 'edge_tts')
      const bytes = await readFileBytes(oPath, MAX_TTS_BYTES)
      if (bytes === null || bytes.length < 200) throw new Error('edge: empty audio')
      return { bytes, words: [], mime: 'audio/mpeg' }
    }

    // ---------------- GPT-SoVITS TTS ----------------
    // 协议：POST {gptsovitsUrl}/tts  (api_v2)
    //   body: { text, text_lang, ref_audio_path, prompt_text, prompt_lang,
    //           top_k, top_p, temperature, text_split_method, batch_size,
    //           speed_factor, seed, media_type }
    //   返回: audio/wav 二进制
    async function synthesizeGPTSovits(text, emotion) {
      ttsFileSeq = (ttsFileSeq + 1) % 16
      const slot = ttsFileSeq
      const reqPath = TMP_DIR + '/gpt-req-' + slot + '.json'
      const oPath = TMP_DIR + '/gpt-out-' + slot + '-' + Date.now() + '.wav'
      const base = (config.gptsovitsUrl || 'http://127.0.0.1:9880').replace(/\/+$/, '')
      if (!config.refAudio) throw new Error('gptsovits: ref_audio_path 未配置（设置页 → 参考音频）')
      const payload = {
        text: String(text),
        text_lang: config.textLang || 'ja',
        ref_audio_path: config.refAudio,
        prompt_text: config.promptText || '',
        prompt_lang: config.promptLang || 'ja',
        top_k: Number(config.topK || 5),
        top_p: Number(config.topP || 1.0),
        temperature: Number(config.temperature || 0.8),
        text_split_method: 'cut5',
        batch_size: 1,
        speed_factor: Number(config.speedFactor || 1.0),
        seed: -1,
        media_type: 'wav',
      }
      await writeTextSafe(reqPath, JSON.stringify(payload))
      const args = ['-sS', '--max-time', '110', '-X', 'POST', base + '/tts',
        '-H', 'Content-Type: application/json',
        '--data-binary', '@' + reqPath, '-o', oPath]
      if (config.gptsovitsApiKey) args.push('-H', 'Authorization: Bearer ' + config.gptsovitsApiKey)
      await runCurl(args)
      const bytes = await readFileBytes(oPath, MAX_TTS_BYTES)
      if (bytes === null || bytes.length < 200) throw new Error('gptsovits: empty audio')
      return { bytes, words: [], mime: 'audio/wav' }
    }

    async function synthesize(text, voice, rate, pitch, emotion) {
      const emo = EMOTIONS.indexOf(emotion) >= 0 ? emotion : 'neutral'
      const providerKey = config.provider + ':' + (config.edgeVoice || '') + ':' + (config.edgeRate || '') + ':' + (config.gptsovitsUrl || '') + ':' + (config.refAudio || '')
      const key = [providerKey, text, emo].join('\u0001')
      const hit = ttsCache.get(key)
      if (hit !== undefined) {
        ttsOrder.splice(ttsOrder.indexOf(key), 1)
        ttsOrder.push(key)
        return hit
      }
      const running = ttsInflight.get(key)
      if (running) return running
      const task = (async () => {
        if (config.provider === 'browser') throw new Error('browser provider: host 不合成')
        if (config.provider === 'edge') return synthesizeEdge(text)
        return synthesizeGPTSovits(text, emo)
      })()
      ttsInflight.set(key, task)
      try {
        const entry = await task
        if (!ttsCache.has(key)) {
          ttsCache.set(key, entry)
          ttsOrder.push(key)
          while (ttsOrder.length > TTS_CACHE_MAX) {
            const oldest = ttsOrder.shift()
            ttsCache.delete(oldest)
          }
        }
        return entry
      } finally {
        ttsInflight.delete(key)
      }
    }

    // ---------------- 语音队列 ----------------
    let warmChain = Promise.resolve()
    function warmItems(items) {
      const pending = items.slice()
      const workers = []
      const workerCount = Math.min(3, pending.length)
      for (let w = 0; w < workerCount; w++) {
        workers.push((async () => {
          while (pending.length > 0) {
            const u = pending.shift()
            if (u === undefined || u.kind !== 'say' || typeof u.text !== 'string' || u.text.trim().length === 0) continue
            try {
              await synthesize(u.text, '', '', '', u.emotion || 'neutral')
            } catch (e) { /* 预热失败不影响正式请求 */ }
          }
        })())
      }
      return Promise.all(workers)
    }

    function scheduleWarmTts() {
      const items = queue.slice(0, 8).filter((u) => u && u.kind === 'say' && u.text)
      if (items.length === 0) return
      warmChain = warmChain.then(() => warmItems(items)).catch((e) => {
        console.error('[atri] TTS 预热失败:', e && e.message ? e.message : String(e))
      })
    }

    function pushUtterances(texts, force, emotion, cn, tags) {
      const emo = EMOTIONS.indexOf(emotion) >= 0 ? emotion : 'neutral'
      for (let i = 0; i < texts.length; i++) {
        const t = texts[i]
        if (typeof t !== 'string' || t.trim().length === 0) continue
        let e = emo
        if (i > 0) {
          const per = emotionFor(t)
          if (per !== 'neutral') e = per
        }
        const item = { id: nextId, kind: 'say', text: t.trim(), cn: i === texts.length - 1 ? (cn || '') : '', force: !!force, emotion: e, ts: Date.now() }
        if (tags && typeof tags === 'object') for (const k in tags) item[k] = tags[k]
        queue.push(item)
        nextId += 1
        maxIssuedId = Math.max(maxIssuedId, nextId - 1)
        if (queue.length > 60) queue.shift()
      }
      scheduleWarmTts()
    }

    function pushCn(cn, emotion) {
      const emo = EMOTIONS.indexOf(emotion) >= 0 ? emotion : 'neutral'
      queue.push({ id: nextId, kind: 'cn', text: '', cn: String(cn || ''), force: false, emotion: emo, ts: Date.now() })
      nextId += 1
      maxIssuedId = Math.max(maxIssuedId, nextId - 1)
    }

    function announce(jp, cn, emotion) {
      const now = Date.now()
      const emo = EMOTIONS.indexOf(emotion) >= 0 ? emotion : 'neutral'
      const cnText = (typeof cn === 'string' && cn.length > 0) ? cn : jp
      memory.history.push({ role: 'assistant', jp, cn: cnText, emotion: emo, announce: true, t: now })
      scheduleSaveMemory()
      if (memory.history.length > 60) maybeCompactHistory()
      if (config.voiceOn !== true) return
      if (now - lastAnnounceAt < 8000) return
      lastAnnounceAt = now
      pushUtterances([jp], true, emotion, cnText, { announce: true })
    }

    function notifyComplete() {
      announce(ANNOUNCE.complete.jp, ANNOUNCE.complete.cn, ANNOUNCE.complete.emotion)
    }

    // ---------------- AI 调用（独立 key 直连优先，llm 服务兜底） ----------------
    async function aiCompleteHttp(system, messages, maxTokens, onDelta) {
      const base = String(config.chatBaseUrl || 'https://api.deepseek.com/v1').replace(/\/+$/, '')
      const url = base.endsWith('/chat/completions') ? base : base + '/chat/completions'
      const payload = {
        model: config.chatModel || 'deepseek-chat',
        messages: [{ role: 'system', content: system }].concat(messages),
        max_tokens: maxTokens || 300,
        temperature: 0.9,
        stream: true,
      }
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + config.chatApiKey,
          'User-Agent': 'ATRI-DSH/1.0',
        },
        body: JSON.stringify(payload),
      })
      if (!resp.ok) {
        let detail = ''
        try { detail = String((await resp.text()).slice(0, 300)) } catch (e) { /* ignore */ }
        throw new Error('llm http ' + resp.status + ' ' + detail)
      }
      const reader = resp.body && resp.body.getReader
      if (reader === undefined || !resp.body) throw new Error('llm http: stream unsupported')
      const stream = resp.body.getReader()
      const decoder = new TextDecoder('utf-8')
      let buffer = ''
      let out = ''
      while (true) {
        const step = await stream.read()
        if (step.done) break
        buffer += decoder.decode(step.value, { stream: true })
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() || ''
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i].trim()
          if (line.indexOf('data:') !== 0) continue
          const data = line.slice(5).trim()
          if (data === '[DONE]') break
          try {
            const json = JSON.parse(data)
            const delta = json && json.choices && json.choices[0] && json.choices[0].delta && json.choices[0].delta.content
            if (typeof delta === 'string' && delta.length > 0) {
              out += delta
              if (onDelta) { try { onDelta(delta) } catch (e) { /* ignore */ } }
            }
          } catch (e) { /* 忽略不完整行 */ }
        }
      }
      return out
    }

    async function aiComplete(system, messages, maxTokens, onDelta) {
      const useApi = typeof config.chatApiKey === 'string' && config.chatApiKey.length > 0
      if (useApi && typeof fetch === 'function') {
        try {
          return await Promise.race([
            aiCompleteHttp(system, messages, maxTokens, onDelta),
            ctx.timeout(CHAT_TIMEOUT_MS).then(() => { throw new Error('llm timeout') }),
          ])
        } catch (e) {
          console.error('[atri] llm http fallback:', e && e.message ? e.message : String(e))
        }
      }
      const llm = ctx.get('llm')
      if (llm === undefined) throw new Error('llm service unavailable')
      const adm = ctx.get('agentDefaultModel')
      let provider = null
      let model = null
      try {
        const sel = adm ? adm.currentSelection() : undefined
        if (sel && typeof sel.provider === 'string' && typeof sel.model === 'string') {
          provider = sel.provider
          model = sel.model
        }
      } catch (e) { /* ignore */ }
      if (provider === null || model === null) {
        try {
          const providers = llm.listProviders()
          if (Array.isArray(providers) && providers.length > 0) {
            provider = providers[0].provider || providers[0].id
            const models = await llm.listModels(provider)
            if (Array.isArray(models) && models.length > 0) model = models[0].model || models[0].id
          }
        } catch (e) { /* ignore */ }
      }
      if (provider === null || model === null) throw new Error('no model available')
      const llmMessages = messages.map((m) => ({
        id: 'atri-' + Math.random().toString(36).slice(2, 10),
        role: m.role,
        content: [{ type: 'text', text: m.content }],
        source: { kind: 'plugin', plugin: 'atri-for-dsh' },
      }))
      const options = {
        provider,
        model,
        messages: llmMessages,
        system,
        temperature: 0.9,
        maxTokens: maxTokens || 300,
      }
      let out = ''
      for await (const chunk of llm.stream(options)) {
        if (chunk === null || typeof chunk !== 'object') continue
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
          out += chunk.text
          if (onDelta) { try { onDelta(chunk.text) } catch (e) { /* ignore */ } }
        }
        if (chunk.type === 'finish') break
      }
      return out
    }

    const MOTION_NAMES = ['nod', 'bow', 'wave', 'tilt', 'shake', 'think', 'surprise', 'stretch', 'dance', 'idle']
    const EMO_RE = /【(happy|excited|elated|sad|angry|furious|question|soft|blush|annoyed|thinking|surprised|disappointed|neutral)】/
    const MOTION_RE = /【(nod|bow|wave|tilt|shake|think|surprise|stretch|dance|idle)】/

    function parseStructured(raw) {
      const text = String(raw || '').trim()
      let emotion = 'neutral'
      let jp = ''
      let cn = ''
      const tagMatch = text.match(EMO_RE)
      if (tagMatch) emotion = tagMatch[1]
      const jpMatch = text.match(/JP[:：]\s*([\s\S]*?)(?=\nCN[:：]|$)/)
      if (jpMatch) jp = jpMatch[1].trim().replace(EMO_RE, '').replace(MOTION_RE, '')
      const cnMatch = text.match(/CN[:：]\s*([\s\S]*?)$/)
      if (cnMatch) cn = cnMatch[1].trim()
      if (jp.length === 0 && cn.length === 0) {
        cn = text.replace(EMO_RE, '').replace(MOTION_RE, '').replace(/JP[:：].*/, '').replace(/CN[:：].*/, '').trim()
      }
      if (cn.length === 0) cn = jp
      if (jp.length === 0) jp = cn
      const jpParts = splitSentences(jp).slice(0, 3)
      if (jpParts.length > 0) jp = jpParts.join('')
      const cnParts = splitSentences(cn).slice(0, 3)
      if (cnParts.length > 0) cn = cnParts.join('')
      // 动作标签：取第一句中的动作
      let motion = 'idle'
      const mm = String(raw || '').match(MOTION_RE)
      if (mm) motion = mm[1]
      return { emotion, jp, cn, motion }
    }

    // 从单句文本提取动作标签（流式用）
    function motionOf(sentence) {
      const mm = String(sentence || '').match(MOTION_RE)
      return mm ? mm[1] : 'idle'
    }

    // ---------------- 亚托莉聊天 ----------------
    async function atriChat(text, onDelta) {
      const persona = await readChatPersona()
      const facts = factsText()
      const summary = memory.summary ? '過去の会話の要約：\n' + memory.summary : ''
      const system = persona + (summary ? '\n\n' + summary : '') + (facts ? '\n\n' + facts : '') + CHAT_FORMAT_RULES
      const history = memory.history.slice(-10).map((m) => ({
        role: m.role === 'user' ? 'user' : 'assistant',
        content: m.role === 'user' ? m.content : ('【' + (m.emotion || 'neutral') + '】\nJP: ' + m.jp + '\nCN: ' + m.cn),
      }))
      const messages = history.concat([{ role: 'user', content: text }])
      let streamedSegments = false
      let streamRaw = ''
      let streamEmotion = 'neutral'
      let pushedJpSentences = 0
      const wrappedDelta = (delta) => {
        if (onDelta) { try { onDelta(delta) } catch (e) { /* ignore */ } }
        streamRaw += delta
        streamedSegments = true
        const tagMatch = streamRaw.match(EMO_RE)
        if (tagMatch) streamEmotion = tagMatch[1]
        const jpM = streamRaw.match(/JP[:：]\s*([\s\S]*?)(?=\nCN[:：]|$)/)
        const jp = jpM ? jpM[1] : ''
        const sentences = splitSentences(jp)
        let completeCount = sentences.length
        if (completeCount > 0 && !/[。！？!?…]$/.test(sentences[completeCount - 1])) completeCount--
        for (let i = pushedJpSentences; i < completeCount && pushedJpSentences < 3; i++) {
          const rawS = sentences[i]
          if (!rawS || rawS.trim().length === 0) continue
          const segTag = rawS.match(/^【(happy|excited|elated|sad|angry|furious|question|soft|blush|annoyed|thinking|surprised|disappointed|neutral)】/)
          const segMotion = motionOf(rawS)
          const segEmotion = segTag ? segTag[1] : streamEmotion
          const s = segTag ? rawS.slice(segTag[0].length).trim() : rawS
          const s2 = s.replace(MOTION_RE, '').trim()
          if (!s2) continue
          pushUtterances([s2], false, segEmotion || emotionFor(s2) || streamEmotion, '', { motion: segMotion })
          pushedJpSentences++
        }
        pushedJpSentences = Math.min(3, Math.max(pushedJpSentences, completeCount))
      }
      const raw = await aiComplete(system, messages, 360, wrappedDelta)
      const parsed = parseStructured(raw)
      if (streamedSegments) {
        const finalSentences = splitSentences(parsed.jp)
        for (let i = pushedJpSentences; i < finalSentences.length && pushedJpSentences < 3; i++) {
          const rawS = finalSentences[i]
          if (!rawS || rawS.trim().length === 0) continue
          const segTag = rawS.match(/^【(happy|excited|elated|sad|angry|furious|question|soft|blush|annoyed|thinking|surprised|disappointed|neutral)】/)
          const segMotion = motionOf(rawS)
          const segEmotion = segTag ? segTag[1] : (parsed.emotion || streamEmotion)
          const s = segTag ? rawS.slice(segTag[0].length).trim() : rawS
          const s2 = s.replace(MOTION_RE, '').trim()
          if (!s2) continue
          pushUtterances([s2], false, segEmotion || emotionFor(s2) || parsed.emotion || streamEmotion, '', { motion: segMotion })
          pushedJpSentences++
        }
        parsed._streamed = true
      }
      memory.history.push({ role: 'user', content: text, t: Date.now() })
      lastInteractionAt = Date.now()
      memory.history.push({ role: 'assistant', jp: parsed.jp, cn: parsed.cn, emotion: parsed.emotion, t: Date.now() })
      scheduleSaveMemory()
      maybeMaintainFacts()
      maybeCompactHistory()
      return parsed
    }

    async function maybeMaintainFacts() {
      const exchangeCount = memory.history.filter((m) => m.role === 'assistant').length
      if (exchangeCount % 10 !== 0 || exchangeCount === 0) return
      try {
        const lines = memory.history.slice(-20).map((m) => (m.role === 'user' ? '先輩: ' + m.content : 'アトリ: ' + (m.cn || m.jp))).join('\n')
        const system = '以下は先輩とアトリの会話記録です。先輩についての重要な長期的事実（好み、身分、進行中のプロジェクト、関係、習慣など）を抽出し、一行一項目の簡潔なリストで出力してください。既存の事実は：\n- ' + (memory.facts || []).join('\n- ') + '\n\n既存の事実と重複するものは含めず、新しい事実のみ最大5件出力。新しい事実がなければ「なし」とだけ出力。'
        const raw = await aiComplete(system, [{ role: 'user', content: lines }], 300)
        const newFacts = String(raw).split(/\n+/).map((s) => s.replace(/^[-•・]\s*/, '').trim()).filter((s) => s.length > 2 && s.length < 120 && s !== 'なし' && !/^なし/.test(s)).slice(0, 5)
        for (const f of newFacts) if (memory.facts.indexOf(f) < 0) memory.facts.push(f)
        if (memory.facts.length > 30) memory.facts.splice(0, memory.facts.length - 30)
        scheduleSaveMemory()
      } catch (e) {
        console.error('[atri] 记忆维护失败:', e && e.message ? e.message : e)
      }
    }

    async function maybeCompactHistory() {
      if (compactingHistory || memory.history.length <= 60) return
      compactingHistory = true
      const history = memory.history
      try {
        const system = '以下は古い会話ログです。重要な出来事、先輩の好み、約束、進行中タスクだけを簡潔に要約してください。無関係な雑談や挨拶は含めない。3〜6行以内で。'
        while (history.length > 60) {
          // 每次只总结一小段，模型恢复后也能处理积压的历史。
          const count = Math.min(history.length - 30, 32)
          const lines = history.slice(0, count).map((m) => (m.role === 'user' ? '先輩: ' + m.content : 'アトリ: ' + (m.cn || m.jp))).join('\n')
          const raw = await aiComplete(system, [{ role: 'user', content: lines }], 300)
          const summary = String(raw || '').trim()
          if (summary.length <= 10 || memory.history !== history) return
          memory.summary = ((memory.summary || '') + '\n' + summary).trim().slice(-2000)
          history.splice(0, count)
          scheduleSaveMemory()
        }
      } catch (e) {
        console.error('[atri] 历史压缩失败:', e && e.message ? e.message : e)
      } finally {
        compactingHistory = false
      }
    }

    // ---------------- 主动搭话 ----------------
    async function triggerGreet() {
      try {
        let line = null
        try {
          const raw = await aiComplete(GREET_SYSTEM, [], 200)
          line = parseStructured(raw)
        } catch (e) { /* fallback */ }
        if (line === null) {
          const pick = GREET_CANNED[Math.floor(Math.random() * GREET_CANNED.length)]
          line = { emotion: pick.emotion, jp: pick.jp, cn: pick.cn }
        }
        memory.lastGreetAt = Date.now()
        lastInteractionAt = Date.now()
        memory.greetCount = (memory.greetCount || 0) + 1
        memory.history.push({ role: 'assistant', jp: line.jp, cn: line.cn, emotion: line.emotion, greet: true, t: Date.now() })
        if (memory.history.length > 60) maybeCompactHistory()
        scheduleSaveMemory()
        pushUtterances([line.jp], true, line.emotion, line.cn, { greet: true, motion: line.motion || 'idle' })
        console.log('[atri] 主动搭话:', line.jp)
      } catch (e) {
        console.error('[atri] 主动搭话失败:', e && e.message ? e.message : e)
      }
    }

    function checkIdle() {
      if (config.idleChatOn !== true) return
      if (config.voiceOn !== true) return
      const ms = typeof config.idleChatMs === 'number' && config.idleChatMs > 0 ? config.idleChatMs : 1200000
      if (Date.now() - lastInteractionAt >= ms) {
        lastInteractionAt = Date.now()
        triggerGreet().catch((e) => console.error('[atri] 主动搭话失败:', e && e.message ? e.message : e))
      }
    }

    // ---------------- HTTP 响应助手 ----------------
    function sendJson(res, code, obj) {
      const body = JSON.stringify(obj)
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(body)
    }

    function sendBytes(res, code, bytes, headers) {
      const h = Object.assign({ 'Content-Length': String(bytes.length) }, headers || {})
      res.writeHead(code, h)
      res.end(bytes)
    }

    function readBody(req, maxBytes) {
      return new Promise((resolve, reject) => {
        const chunks = []
        let size = 0
        req.on('data', (c) => {
          size += c.length
          if (size > maxBytes) {
            reject(new Error('body too large'))
            try { req.destroy() } catch (e) { /* ignore */ }
            return
          }
          chunks.push(c)
        })
        req.on('end', () => {
          try {
            if (chunks.length === 0) { resolve(new Uint8Array(0)); return }
            if (chunks.length === 1) { resolve(new Uint8Array(chunks[0])); return }
            const total = chunks.reduce((s, c) => s + c.length, 0)
            const out = new Uint8Array(total)
            let off = 0
            for (const c of chunks) {
              out.set(new Uint8Array(c), off)
              off += c.length
            }
            resolve(out)
          } catch (e) { reject(e) }
        })
        req.on('error', reject)
      })
    }

    function toBase64(buf) {
      const u8 = new Uint8Array(buf)
      let s = ''
      for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i])
      try {
        if (typeof Buffer !== 'undefined') return Buffer.from(u8).toString('base64')
      } catch (e) { /* ignore */ }
      return btoa(s)
    }

    async function serveFile(res, absPath, maxBytes, cache) {
      let bytes
      try {
        bytes = await readFileBytes(absPath, maxBytes)
      } catch (e) {
        res.writeHead(404)
        res.end('not found')
        return
      }
      if (bytes === null) {
        res.writeHead(404)
        res.end('not found')
        return
      }
      sendBytes(res, 200, bytes, { 'Content-Type': mimeFor(absPath), 'Cache-Control': cache || 'no-cache' })
    }

    async function serveManifest(res) {
      const now = Date.now()
      if (manifestCache.value !== null && now - manifestCache.at < 5000) {
        sendJson(res, 200, manifestCache.value)
        return
      }
      try {
        const bytes = await readFileBytes(MANIFEST_PATH, 65536)
        if (bytes === null) {
          sendJson(res, 200, { models: [], image: '', placeholder: true })
          return
        }
        const m = JSON.parse(new TextDecoder('utf-8').decode(bytes))
        const models = (Array.isArray(m.models) ? m.models : []).map((x) => ({
          url: typeof x.url === 'string' ? x.url : '',
          format: x.format === 'cubism4' ? 'cubism4' : 'cubism2',
          scale: typeof x.scale === 'number' ? x.scale : 1,
          layout: (x.layout && typeof x.layout === 'object') ? x.layout : undefined,
        })).filter((x) => x.url.length > 0)
        const image = typeof m.image === 'string' && m.image.length > 0 ? '/atri/assets/' + m.image : ''
        const value = { models, image, placeholder: m.placeholder !== false }
        manifestCache = { at: now, value }
        sendJson(res, 200, value)
      } catch (e) {
        sendJson(res, 200, { models: [], image: '', placeholder: true })
      }
    }

    // ---------------- 路由 ----------------
    ctx.effect(() => webServer.register({
      kind: 'exact',
      path: '/atri/tts',
      handler: async (req, res) => {
        try {
          const q = parseQuery(req.url)
          const text = typeof q.text === 'string' ? q.text.trim() : ''
          if (text.length === 0) { sendJson(res, 400, { error: 'missing text' }); return }
          if (text.length > 300) { sendJson(res, 400, { error: 'text too long' }); return }
          const emotion = typeof q.emotion === 'string' && EMOTIONS.indexOf(q.emotion) >= 0 ? q.emotion : 'neutral'
          if (config.provider === 'browser') { sendJson(res, 200, { error: 'browser provider', browser: true }); return }
          const entry = await synthesize(text, '', '', '', emotion)
          sendBytes(res, 200, entry.bytes, { 'Content-Type': entry.mime || 'audio/wav', 'Cache-Control': 'public, max-age=3600' })
        } catch (e) {
          sendJson(res, 502, { error: e && e.message ? e.message : String(e) })
        }
      },
    }))

    ctx.effect(() => webServer.register({
      kind: 'exact',
      path: '/atri/ttsmeta',
      handler: async (req, res) => {
        try {
          sendJson(res, 200, { words: [], totalMs: 0 })
        } catch (e) {
          sendJson(res, 200, { words: [] })
        }
      },
    }))

    ctx.effect(() => webServer.register({
      kind: 'exact',
      path: '/atri/poll',
      handler: async (req, res) => {
        noteHost(req)
        const q = parseQuery(req.url)
        let after = Number(q.after)
        if (!isFinite(after)) after = -1
        let items = []
        if (after >= 0) {
          items = queue.filter((u) => u.id > after).map((u) => ({ id: u.id, kind: u.kind || 'say', text: u.text, cn: u.cn || '', force: !!u.force, emotion: u.emotion || 'neutral', motion: u.motion || 'idle', ts: u.ts || 0, announce: u.announce === true, greet: u.greet === true }))
          const served = new Set(items.map((u) => u.id))
          queue = queue.filter((u) => !served.has(u.id))
        }
        sendJson(res, 200, {
          cursor: maxIssuedId,
          config: panelConfig(),
          utterances: items,
          tts: config.provider,
        })
      },
    }))

    ctx.effect(() => webServer.register({
      kind: 'exact',
      path: '/atri/chat',
      handler: async (req, res) => {
        noteHost(req)
        try {
          if (config.chatOn !== true) { sendJson(res, 403, { error: 'chat disabled' }); return }
          const q = parseQuery(req.url)
          const text = typeof q.text === 'string' ? q.text.trim() : ''
          if (text.length === 0) { sendJson(res, 400, { error: 'missing text' }); return }
          if (text.length > 500) { sendJson(res, 400, { error: 'text too long' }); return }
          lastInteractionAt = Date.now()
          if (chatBusy) { sendJson(res, 429, { error: 'busy' }); return }
          chatBusy = true
          const chatId = ++chatSeq
          chatStreams.set(chatId, { status: 'running', raw: '', jp: '', cn: '', emotion: 'neutral', at: Date.now() })
          const nowMs = Date.now()
          for (const [k, v] of chatStreams) {
            if (k !== chatId && nowMs - v.at > 300000) chatStreams.delete(k)
          }
          ;(async () => {
            try {
              const result = await Promise.race([
                atriChat(text, (delta) => {
                  const s = chatStreams.get(chatId)
                  if (s && typeof delta === 'string') s.raw += delta
                }),
                ctx.timeout(CHAT_TIMEOUT_MS).then(() => { throw new Error('llm timeout') }),
              ])
              const s = chatStreams.get(chatId)
              if (s) {
                s.status = 'done'
                s.jp = result.jp
                s.cn = result.cn
                s.emotion = result.emotion
                s.streamed = result._streamed === true
              }
            } catch (e) {
              const s = chatStreams.get(chatId)
              if (s) {
                s.status = 'error'
                s.error = e && e.message ? e.message : String(e)
              }
            } finally {
              chatBusy = false
            }
          })()
          sendJson(res, 200, { ok: true, chatId })
        } catch (e) {
          chatBusy = false
          sendJson(res, 502, { error: e && e.message ? e.message : String(e) })
        }
      },
    }))

    ctx.effect(() => webServer.register({
      kind: 'exact',
      path: '/atri/chatstream',
      handler: async (req, res) => {
        noteHost(req)
        const q = parseQuery(req.url)
        const chatId = Number(q.chatId)
        const s = chatStreams.get(chatId)
        if (s === undefined) { sendJson(res, 200, { status: 'missing' }); return }
        sendJson(res, 200, {
          status: s.status,
          raw: String(s.raw || '').slice(-2400),
          jp: s.jp || '',
          cn: s.cn || '',
          emotion: s.emotion || 'neutral',
          streamed: s.streamed === true,
          error: s.error || '',
        })
      },
    }))

    ctx.effect(() => webServer.register({
      kind: 'exact',
      path: '/atri/chatfull',
      handler: async (req, res) => {
        noteHost(req)
        try {
          if (config.chatOn !== true) { sendJson(res, 403, { error: 'chat disabled' }); return }
          const q = parseQuery(req.url)
          const text = typeof q.text === 'string' ? q.text.trim() : ''
          if (text.length === 0) { sendJson(res, 400, { error: 'missing text' }); return }
          if (text.length > 500) { sendJson(res, 400, { error: 'text too long' }); return }
          lastInteractionAt = Date.now()
          if (chatBusy) { sendJson(res, 429, { error: 'busy' }); return }
          chatBusy = true
          try {
            const result = await Promise.race([
              atriChat(text),
              ctx.timeout(CHAT_TIMEOUT_MS).then(() => { throw new Error('llm timeout') }),
            ])
            sendJson(res, 200, { ok: true, jp: result.jp, cn: result.cn, emotion: result.emotion })
          } finally {
            chatBusy = false
          }
        } catch (e) {
          sendJson(res, 502, { error: e && e.message ? e.message : String(e) })
        }
      },
    }))

    ctx.effect(() => webServer.register({
      kind: 'exact',
      path: '/atri/action',
      handler: async (req, res) => {
        noteHost(req)
        const q = parseQuery(req.url)
        const cmd = typeof q.cmd === 'string' ? q.cmd : ''
        if (cmd === 'close') {
          pendingClose = Date.now()
          sendJson(res, 200, { ok: true, pendingClose })
          return
        }
        if (cmd === 'setvoice') {
          const on = q.on === '1' || q.on === 'true'
          try { await updateConfig({ voiceOn: on }) } catch (e) {
            sendJson(res, 500, { error: '配置保存失败' })
            return
          }
          sendJson(res, 200, { ok: true, voiceOn: on })
          return
        }
        if (cmd === 'ping') { sendJson(res, 200, { ok: true }); return }
        sendJson(res, 400, { error: 'unknown cmd' })
      },
    }))

    ctx.effect(() => webServer.register({
      kind: 'exact',
      path: '/atri/memory',
      handler: async (req, res) => {
        noteHost(req)
        sendJson(res, 200, {
          history: memory.history.slice(-50),
          facts: memory.facts.slice(-30),
          summary: memory.summary || '',
          lastGreetAt: memory.lastGreetAt,
          greetCount: memory.greetCount || 0,
        })
      },
    }))

    ctx.effect(() => webServer.register({
      kind: 'exact',
      path: '/atri/manifest',
      handler: async (req, res) => { await serveManifest(res) },
    }))

    ctx.effect(() => webServer.register({
      kind: 'exact',
      path: '/atri/panel.html',
      handler: async (req, res) => { await serveFile(res, ROOT + '/plugin/web/panel.html', 262144, 'no-cache') },
    }))

    ctx.effect(() => webServer.register({
      kind: 'prefix',
      path: '/atri/web',
      handler: async (req, res) => {
        const pathname = req.url.split('?')[0]
        const rel = safeRel(pathname.slice('/atri/web'.length))
        if (rel === null) { res.writeHead(404); res.end(); return }
        await serveFile(res, ROOT + '/plugin/web' + rel, MAX_ASSET_BYTES, 'no-cache')
      },
    }))

    ctx.effect(() => webServer.register({
      kind: 'prefix',
      path: '/atri/assets',
      handler: async (req, res) => {
        let pathname
        try { pathname = req.url.split('?')[0] } catch (e) { res.writeHead(400); res.end(); return }
        const rel = safeRel(pathname.slice('/atri/assets'.length))
        if (rel === null) { res.writeHead(404); res.end(); return }
        await serveFile(res, ROOT + '/assets' + rel, MAX_ASSET_BYTES, 'public, max-age=3600')
      },
    }))

    ctx.effect(() => webServer.register({
      kind: 'exact',
      path: '/atri/report',
      handler: async (req, res) => {
        try {
          const q = parseQuery(req.url)
          const msg = typeof q.msg === 'string' ? q.msg.slice(0, 400) : ''
          if (msg.length > 0) {
            clientReports.push({ t: new Date().toISOString(), msg })
            if (clientReports.length > 60) clientReports.shift()
          }
          sendJson(res, 200, { ok: true })
        } catch (e) {
          sendJson(res, 200, { ok: false })
        }
      },
    }))

    ctx.effect(() => webServer.register({
      kind: 'exact',
      path: '/atri/logs',
      handler: async (req, res) => { sendJson(res, 200, { reports: clientReports }) },
    }))

    // ---------------- RPC ----------------
    ctx.effect(() => harnessLocal.handle('getStatus', async () => ({
      config: settingsConfig(),
      tts: config.provider,
      queue: queue.length,
      cache: ttsCache.size,
      pendingClose,
    })))

    ctx.effect(() => harnessLocal.handle('setConfig', async (patch) => {
      const clean = sanitizePatch(patch)
      for (const key of ['chatApiKey', 'gptsovitsApiKey']) {
        if (patch && Object.prototype.hasOwnProperty.call(patch, key) && clean[key] === undefined) {
          throw new Error('密钥须为不超过 200 个字符的文本')
        }
      }
      await updateConfig(clean)
      return settingsConfig()
    }))

    ctx.effect(() => harnessLocal.handle('testChat', async () => {
      try {
        const content = await aiComplete(
          'You are a helpful assistant.',
          [{ role: 'user', content: 'Reply with exactly: OK' }],
          20
        )
        return { ok: true, content: String(content || '').slice(0, 200) }
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) }
      }
    }))

    ctx.effect(() => harnessLocal.handle('testTts', async () => {
      try {
        await synthesize('テスト、テスト。聞こえますか？', '', '', '', 'question')
        return { ok: true }
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) }
      }
    }))

    ctx.effect(() => harnessLocal.handle('say', async (args) => {
      const text = args && typeof args.text === 'string' ? args.text : ''
      const sentences = splitSentences(text)
      if (sentences.length === 0) return { ok: false }
      pushUtterances(sentences, true, emotionFor(text))
      return { ok: true, count: sentences.length }
    }))

    ctx.effect(() => harnessLocal.handle('clear', async () => {
      queue = []
      return { ok: true }
    }))

    ctx.effect(() => harnessLocal.handle('testGreet', async () => {
      await triggerGreet()
      return { ok: true }
    }))

    ctx.effect(() => harnessLocal.handle('ackClose', async () => {
      pendingClose = null
      return { ok: true }
    }))

    ctx.effect(() => harnessLocal.handle('clientReport', async (args) => {
      const msg = args && typeof args.msg === 'string' ? args.msg.slice(0, 300) : ''
      if (msg.length > 0) {
        clientReports.push({ t: new Date().toISOString(), msg: '[ui] ' + msg })
        if (clientReports.length > 60) clientReports.shift()
      }
      return { ok: true }
    }))

    // ---------------- GPT-SoVITS 部署管理（位置可配置，默认 %DSH_HOME%\atri\gptsovits） ----------------
    function gptSovitsDir() {
      return (typeof config.gptsovitsDir === 'string' && config.gptsovitsDir.length > 0)
        ? config.gptsovitsDir.replace(/[\\/]+$/, '')
        : DATA_DIR + '/gptsovits'
    }
    let deploying = false
    let clearing = false
    let importingWeights = false
    const DEPLOY_PY = ROOT + '/tools/deploy-gptsovits.ps1'

    async function runPowershell(args) {
      let exe
      try {
        exe = await subprocess.resolveExecutable('powershell.exe')
      } catch (e) {
        exe = undefined
      }
      if (typeof exe !== 'string' || exe.length === 0) throw new Error('powershell.exe not found')
      const proc = subprocess.spawn({
        argv: [exe, '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', DEPLOY_PY].concat(args),
        cwd: ROOT,
        stdio: { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' },
        graceMs: 5000,
      })
      return proc.done.catch((e) => { throw new Error('deploy spawn failed: ' + (e && e.message ? e.message : e)) })
    }

    async function hasDir(path) {
      try {
        const t = await fs.resolve(path)
        const info = await fs.stat(t)
        return info !== undefined
      } catch (e) { return false }
    }

    async function hasAnyFile(dir, ext) {
      try {
        const t = await fs.resolve(dir)
        const info = await fs.stat(t)
        if (info === undefined) return false
        const entries = await fs.listDir(t)
        return (entries || []).some((e) => typeof e.name === 'string' && e.name.toLowerCase().endsWith(ext))
      } catch (e) { return false }
    }

    async function gptStatusInternal() {
      const dir = gptSovitsDir()
      const dirOk = await hasDir(dir)
      const weightsOk = dirOk && (await hasAnyFile(dir + '/GPT_weights', '.pth')) && (await hasAnyFile(dir + '/SoVITS_weights', '.ckpt'))
      const refsOk = await hasAnyFile(REFS_DIR, '.wav')
      let apiUp = false
      if (config.gptsovitsUrl) {
        try {
          const base = String(config.gptsovitsUrl).replace(/\/+$/, '')
          await runCurl(['-sS', '--max-time', '5', '-o', TMP_DIR + '/gpt-probe.txt', base + '/docs'])
          const probe = await readTextFile(TMP_DIR + '/gpt-probe.txt')
          apiUp = probe !== null && probe.length > 50
        } catch (e) { apiUp = false }
      }
      let pythonOk = false
      try { pythonOk = (await subprocess.resolveExecutable('python')) ? true : false } catch (e) { pythonOk = false }
      return {
        dirOk,
        weightsOk,
        refsOk,
        apiUp,
        pythonOk,
        deploying,
        clearing,
        managed: dirOk && await hasDir(dir + '/.atri-deployment-v1'),
        dir,
      }
    }

    ctx.effect(() => harnessLocal.handle('gptStatus', async () => {
      try { return await gptStatusInternal() } catch (e) { return { error: e && e.message ? e.message : String(e) } }
    }))

    ctx.effect(() => harnessLocal.handle('deployGptSoVITS', async () => {
      try {
        if (deploying || clearing || importingWeights) return { ok: false, error: '部署操作进行中' }
        deploying = true
        runPowershell(['-Action', 'Deploy', '-InstallDir', gptSovitsDir()])
          .catch((e) => console.error('[atri] deploy:', e && e.message ? e.message : e))
          .finally(() => { deploying = false })
        return { ok: true }
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) }
      }
    }))

    ctx.effect(() => harnessLocal.handle('clearGptSoVITS', async (args) => {
      const dir = gptSovitsDir()
      if (!args || args.confirmedDir !== dir) return { ok: false, error: '部署位置已变更，请重新确认' }
      if (deploying || clearing || importingWeights) return { ok: false, error: '部署操作进行中' }
      clearing = true
      try {
        const result = await runPowershell(['-Action', 'Clear', '-InstallDir', dir])
        if (result.exitCode !== 0) throw new Error('清除失败，请检查目录归属、链接和文件占用')
        return { ok: true }
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) }
      } finally {
        clearing = false
      }
    }))

    // 导入权重：把用户指定的模型文件夹（pth/ckpt/wav）复制到部署位置与 refs
    ctx.effect(() => harnessLocal.handle('importGptWeights', async (args) => {
      const modelDir = args && typeof args.path === 'string' ? args.path.trim() : ''
      if (!modelDir) return { ok: false, error: '请填写权重文件夹路径' }
      if (deploying || clearing || importingWeights) return { ok: false, error: '部署操作进行中' }
      importingWeights = true
      try {
        const ok1 = await hasAnyFile(modelDir, '.pth')
        const ok2 = await hasAnyFile(modelDir, '.ckpt')
        if (!ok1 || !ok2) return { ok: false, error: '该文件夹缺少权重文件（需要 *.pth 与 *.ckpt）' }
        const result = await runPowershell(['-Action', 'ImportWeights', '-InstallDir', gptSovitsDir(), '-ModelDir', modelDir])
        if (result.exitCode !== 0) throw new Error('权重导入或 API 重启失败，请检查部署目录权限及 9880 端口是否被旧服务占用')
        return { ok: true }
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) }
      } finally {
        importingWeights = false
      }
    }))

    // ---------------- 助手消息 → 语音/事件播报 ----------------
    ctx.effect(() => ctx.on('session/event', (session, event) => {
      try {
        if (event === null || typeof event !== 'object') return
        if (event.type === 'user/message') {
          lastInteractionAt = Date.now()
          return
        }
        if (event.type === 'turn/end') {
          notifyComplete()
          return
        }
        if (event.type === 'goal/change') {
          const gd = event.data
          if (gd && typeof gd === 'object' && typeof gd.operation === 'string' && gd.operation === 'complete') {
            notifyComplete()
          }
          return
        }
        if (event.type === 'assistant/message') {
          const msg = event.data && event.data.message
          if (msg && typeof msg === 'object' && isTaskCompleteMessage(msg)) {
            notifyComplete()
          }
          return
        }
      } catch (e) {
        console.error('[atri] session/event 处理失败:', e && e.message ? e.message : String(e))
      }
    }))

    ctx.effect(() => ctx.on('subagent/end', (info) => {
      try {
        if (info && info.stopReason) announce(ANNOUNCE.subagent.jp, ANNOUNCE.subagent.cn, ANNOUNCE.subagent.emotion)
      } catch (e) { /* ignore */ }
    }))

    ctx.effect(() => ctx.on('workflow/end', (info, result) => {
      try {
        if (result && result.error) announce(ANNOUNCE.workflowErr.jp, ANNOUNCE.workflowErr.cn, ANNOUNCE.workflowErr.emotion)
        else announce(ANNOUNCE.workflowOk.jp, ANNOUNCE.workflowOk.cn, ANNOUNCE.workflowOk.emotion)
      } catch (e) { /* ignore */ }
    }))

    ctx.effect(() => ctx.on('agent/error', (payload) => {
      try {
        if (payload && payload.error) announce(ANNOUNCE.agentErr.jp, ANNOUNCE.agentErr.cn, ANNOUNCE.agentErr.emotion)
      } catch (e) { /* ignore */ }
    }))

    const jobs = ctx.get('jobs')
    if (jobs !== undefined) {
      ctx.effect(() => jobs.onJobDone(() => {
        announce(ANNOUNCE.jobDone.jp, ANNOUNCE.jobDone.cn, ANNOUNCE.jobDone.emotion)
      }))
    }

    // ---------------- 主动搭话调度 ----------------
    ctx.effect(() => ctx.interval(() => {
      try { checkIdle() } catch (e) { /* ignore */ }
    }, 300000))

    // 记忆兜底落盘（每 60 秒）
    ctx.effect(() => ctx.interval(() => {
      if (memory.history.length === 0 && memory.facts.length === 0) return
      try { scheduleSaveMemory() } catch (e) { /* ignore */ }
    }, 60000))

    // ---------------- 人格注入 ----------------
    if (systemPrompt !== undefined) {
      ctx.effect(() => systemPrompt.section({
        name: 'atri-persona',
        order: 500,
        text: () => (config.personaOn === true ? personaText : ''),
      }))
    }

    // ---------------- 启动 ----------------
    console.log('[atri] 启动路径: ROOT=', ROOT, 'DATA_DIR=', DATA_DIR)
    configWrites = ensureDataDirs().then(adoptSessionPaths).then(ensureDataDirs).then(loadConfig)
    configWrites.then(() => {
      loadPersona().catch((e) => console.error('[atri] loadPersona:', e))
      loadMemory().then(() => {
        console.log('[atri] 记忆已加载:', memory.history.length, '条历史,', memory.facts.length, '条长期事实')
      }).catch((e) => console.error('[atri] loadMemory:', e))
      probeRefAudio().catch((e) => console.error('[atri] probeRefAudio:', e))
    })
    console.log('[atri] ATRI v1 host 已就绪。配置:', JSON.stringify({ voiceOn: config.voiceOn, chatOn: config.chatOn, idleChatOn: config.idleChatOn, tts: config.provider }))
}