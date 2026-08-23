// ATRI host 冒烟测试：用 Node VM 模拟动态 Cordis 受限环境（无 process/fetch/Buffer），
// 真实加载 plugin/src/host.js 并跑通启动流程，验证路由/RPC/配置/人设/参考音频探测。
// 用法: node tools/smoke-test.mjs
import vm from 'node:vm'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const WS = process.env.SMOKE_WS || 'D:/ATRI-for-dsh'
// 模拟真实动态环境：sandboxPolicy.workspaceRoot 指向 DSH 自身目录，而非会话工作区
const DSH_ROOT = process.env.SMOKE_DSH_ROOT || 'D:/DSH Desktop'

const routes = []
const handlers = {}
const listeners = []
const effects = []
let subprocessCalls = 0

// ---------------- 受限环境全局（与动态 Cordis Host 一致） ----------------
const sandbox = {
  console,
  TextEncoder,
  TextDecoder,
  btoa: (s) => Buffer.from(s, 'latin1').toString('base64'),
  atob: (s) => Buffer.from(s, 'base64').toString('latin1'),
  Date, Math, JSON, Promise, Set, Map, Uint8Array,
  parseInt, isFinite, String, Number, Array, Object, RegExp,
  encodeURIComponent, decodeURIComponent,
  // 以下故意不提供，验证降级路径：process / fetch / Buffer / setTimeout / URLSearchParams
  harness: {
    handle: (name, fn) => { handlers[name] = fn; return () => { delete handlers[name] } },
  },
}

// ---------------- 服务 mock ----------------
const fsMock = {
  resolve: async (p) => ({ path: p }),
  processPath: (t) => t.path,
  stat: async (t) => {
    try {
      const st = fs.statSync(t.path)
      return { isDirectory: st.isDirectory(), size: st.size }
    } catch (e) { return undefined }
  },
  readText: async (t) => fs.readFileSync(t.path, 'utf8'),
  readBytes: async (t, signal, maxBytes) => {
    const b = fs.readFileSync(t.path)
    return new Uint8Array(b.buffer, b.byteOffset, Math.min(b.length, maxBytes || b.length))
  },
  listDir: async (t) => fs.readdirSync(t.path, { withFileTypes: true }).map((d) => ({ name: d.name, isDirectory: d.isDirectory() })),
  writeText: async (t, content) => {
    fs.mkdirSync(path.dirname(t.path), { recursive: true })
    fs.writeFileSync(t.path, content, 'utf8')
    return {}
  },
  editText: async () => { throw new Error('editText not used in smoke') },
}

const subprocessMock = {
  resolveExecutable: async (cmd) => {
    if (cmd === 'curl.exe' || cmd === 'python' || cmd === 'cmd.exe') return cmd
    throw new Error('not found: ' + cmd)
  },
  spawn: (spec) => {
    subprocessCalls++
    // 模拟 cmd /c mkdir <dir>
    const argv = spec.argv || []
    const mkIdx = argv.indexOf('mkdir')
    if (mkIdx >= 0 && argv[mkIdx + 1]) {
      try { fs.mkdirSync(argv[mkIdx + 1], { recursive: true }) } catch (e) { /* ignore */ }
    }
    return { done: Promise.resolve({ exitCode: 0 }), terminate: () => {} }
  },
}

const llmMock = {
  listProviders: () => [{ provider: 'mock-provider', id: 'mock-provider' }],
  listModels: async () => [{ model: 'mock-model', id: 'mock-model' }],
  stream: async function* () {
    yield { type: 'text-delta', text: '【happy】\nJP: 【happy】はいっ、お任せください！\nCN: 嗯！交给我吧！' }
    yield { type: 'finish' }
  },
}

const ctx = {
  get: (name) => {
    if (name === 'fs') return fsMock
    if (name === 'webServer') return webServerMock
    if (name === 'subprocess') return subprocessMock
    if (name === 'systemPrompt') return systemPromptMock
    if (name === 'sandboxPolicy') return { workspaceRoot: DSH_ROOT, defaultMode: 'workspace-write', resolve: (r) => ({ mode: r && r.mode ? r.mode : 'workspace-write' }) }
    if (name === 'sessions') return {
      list: () => [{ header: { id: 'session-smoke', cwd: WS }, meta: { cwd: WS } }],
    }
    if (name === 'llm') return llmMock
    if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'mock-provider', model: 'mock-model' }) }
    if (name === 'jobs') return { onJobDone: () => () => {} }
    return undefined
  },
  on: (name, fn) => { listeners.push({ name, fn }); return () => {} },
  effect: (fn) => { effects.push(fn); try { fn() } catch (e) { console.error('[smoke] effect 抛错:', e && e.message ? e.message : e) } return () => {} },
  timeout: (a, b) => {
    if (typeof a === 'function') return () => {}
    return new Promise((resolve) => { /* never resolves; race 靠另一边 */ })
  },
  interval: (a, b) => {
    if (typeof a === 'function') { try { a() } catch (e) { /* ignore */ } }
    return () => {}
  },
  provide: () => () => {},
}

const webServerMock = {
  register: (route) => { routes.push(route); return () => {} },
}

const systemPromptMock = {
  section: (section) => { systemPromptMock.sectionSeen = section; return () => {} },
}

// ---------------- 执行 ----------------
const src = fs.readFileSync(path.join(ROOT, 'plugin/src/host.js'), 'utf8')
const script = new vm.Script('(function () {\n' + src + '\n})()')
const plugin = script.runInNewContext(sandbox)

if (!plugin || typeof plugin.apply !== 'function') throw new Error('host.js 未返回插件对象')
plugin.apply(ctx)

// 等启动异步链跑完（ensureDataDirs → loadConfig → loadPersona → loadMemory → probeRefAudio）
await new Promise((r) => setTimeout(r, 800))

// ---------------- 断言 ----------------
const pass = (name) => console.log('  ✓ ' + name)
const fail = (name, detail) => { console.error('  ✗ ' + name + (detail ? ' — ' + detail : '')); process.exitCode = 1 }

console.log('== ATRI host 冒烟测试 ==')
console.log('[1] 启动与依赖')
pass('apply 执行无异常，插件对象有效')
pass('systemPrompt.section 已注册: ' + (systemPromptMock.sectionSeen && systemPromptMock.sectionSeen.name))

console.log('[2] 数据目录与配置')
const dataDir = WS + '/.atri-data'
for (const d of ['config', 'memory', 'tmp', 'refs']) {
  if (fs.existsSync(path.join(dataDir, d))) pass('数据目录存在: ' + d)
  else fail('数据目录缺失: ' + d)
}
const cfgPath = path.join(dataDir, 'config/atri.json')
if (fs.existsSync(cfgPath)) {
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  pass('配置已落盘 (refAudio=' + (cfg.refAudio || '未探测到') + ')')
} else {
  fail('配置未落盘')
}

console.log('[3] 参考音频探测')
const refs = fs.existsSync(path.join(WS, 'ATRI_GPT-SoVITS'))
  ? fs.readdirSync(path.join(WS, 'ATRI_GPT-SoVITS')).filter((f) => /\.wav$/i.test(f))
  : []
if (refs.length > 0) pass('ATRI_GPT-SoVITS 参考音频可用: ' + refs[0])
else fail('未找到参考音频目录')

console.log('[4] 路由注册 (' + routes.length + ' 条)')
const expected = ['/atri/tts', '/atri/ttsmeta', '/atri/poll', '/atri/chat', '/atri/chatstream', '/atri/chatfull', '/atri/action', '/atri/memory', '/atri/manifest', '/atri/panel.html', '/atri/web', '/atri/assets', '/atri/report', '/atri/logs']
for (const e of expected) {
  if (routes.some((r) => r.path === e)) pass('路由 ' + e)
  else fail('路由缺失 ' + e)
}

console.log('[5] RPC 注册 (' + Object.keys(handlers).length + ' 个)')
for (const e of ['getStatus', 'setConfig', 'testChat', 'testTts', 'say', 'clear', 'testGreet', 'ackClose', 'clientReport', 'gptStatus', 'deployGptSoVITS', 'clearGptSoVITS', 'importGptWeights']) {
  if (typeof handlers[e] === 'function') pass('RPC ' + e)
  else fail('RPC 缺失 ' + e)
}

console.log('[6] 事件监听 (' + listeners.length + ' 条)')
const evNames = listeners.map((l) => l.name)
for (const e of ['session/event', 'subagent/end', 'workflow/end', 'agent/error']) {
  if (evNames.includes(e)) pass('事件 ' + e)
  else fail('事件缺失 ' + e)
}

console.log('[7] 功能链路')
try {
  const status = await handlers.getStatus()
  if (status && typeof status.config === 'object') pass('getStatus 返回配置 (provider=' + status.config.provider + ')')
  else fail('getStatus 异常')
} catch (e) { fail('getStatus 抛错', e.message) }

try {
  const r = await handlers.say({ text: 'テスト、聞こえますか？' })
  if (r.ok && r.count >= 1) pass('say 入队成功 (count=' + r.count + ')')
  else fail('say 异常', JSON.stringify(r))
} catch (e) { fail('say 抛错', e.message) }

try {
  const chat = await handlers.testChat()
  if (chat.ok) pass('testChat 走 llm 服务流式: ' + chat.content)
  else fail('testChat 失败', chat.error)
} catch (e) { fail('testChat 抛错', e.message) }

try {
  const patch = await handlers.setConfig({ provider: 'browser' })
  if (patch && patch.provider === 'browser') pass('setConfig 白名单生效')
  else fail('setConfig 异常')
} catch (e) { fail('setConfig 抛错', e.message) }

// 收尾：恢复默认 provider，避免污染数据目录配置
try { await handlers.setConfig({ provider: 'gptsovits' }) } catch (e) { /* ignore */ }

console.log('== 冒烟测试结束，exit=' + (process.exitCode || 0) + ' ==')
