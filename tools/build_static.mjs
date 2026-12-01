// 从动态插件源生成可静态挂载的 ESM 插件包（package/host.mjs + package/client.mjs）
// 用法: node tools/build_static.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'package')

const HOST_SHIM = `    // ---------------- 静态版 RPC 桥（harness → /atri/rpc） ----------------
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

`

// 静态 host 的路径块：ROOT = host.mjs 所在目录（即安装目录），运行数据在 %DSH_HOME%/atri
const STATIC_PATHS = `    // 静态版路径（由 tools/build_static.mjs 生成，勿手改）
    const MODULE_DIR = dirname(fileURLToPath(import.meta.url))
    let ROOT = (typeof process !== 'undefined' && process.env && process.env.ATRI_ROOT && process.env.ATRI_ROOT.length > 0) ? process.env.ATRI_ROOT : MODULE_DIR
    let DATA_DIR = (() => {
      const env = (typeof process !== 'undefined' && process.env) ? process.env : {}
      const dshHome = env.DSH_HOME || (env.USERPROFILE ? env.USERPROFILE + '\\\\.dsh' : '')
      return (dshHome || (typeof process !== 'undefined' && process.cwd ? process.cwd() : '.')) + '/atri'
    })()
    let CONFIG_PATH = DATA_DIR + '/config/atri.json'
    let MANIFEST_PATH = ROOT + '/config/manifest.json'
    let PERSONA_PATH = ROOT + '/persona/prompt.txt'
    let CHAT_PERSONA_PATH = ROOT + '/persona/chat-persona.txt'
    let MEMORY_PATH = DATA_DIR + '/memory/atri-memory.json'
    let REFS_DIR = DATA_DIR + '/refs'
    let TMP_DIR = DATA_DIR + '/tmp'
`

function transformHost() {
  let s = readFileSync(join(ROOT, 'plugin/src/host.js'), 'utf8').replace(/\r\n/g, '\n')
  const marker = `return {\n  inject: ['timer'],\n  apply(ctx) {`
  if (!s.includes(marker)) throw new Error('plugin/src/host.js: 找不到注入标记')
  s = s.replace(marker, `// 静态版 host（由 tools/build_static.mjs 生成，勿手改）
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
export const inject = ['timer', 'fs', 'webServer', 'subprocess']
export function apply(ctx) {`)

  const beginTag = '// @@ATRI_PATHS_BEGIN@@'
  const endTag = '// @@ATRI_PATHS_END@@'
  const bi = s.indexOf(beginTag)
  const ei = s.indexOf(endTag)
  if (bi < 0 || ei < 0 || ei <= bi) throw new Error('plugin/src/host.js: 找不到路径块标记')
  s = s.slice(0, bi) + STATIC_PATHS + s.slice(ei + endTag.length)

  const anchor = 'const MAX_TTS_BYTES = 8000000'
  if (!s.includes(anchor)) throw new Error('plugin/src/host.js: 找不到 shim 锚点 ' + anchor)
  s = s.replace(anchor, anchor + '\n' + HOST_SHIM)

  s = s.split('harness.handle(').join('harnessLocal.handle(')

  const tail = s.lastIndexOf('  },\n}')
  if (tail < 0) throw new Error('plugin/src/host.js: 找不到结尾标记')
  s = s.slice(0, tail) + '}'
  return s
}

function transformClient() {
  let s = readFileSync(join(ROOT, 'plugin/src/client.js'), 'utf8').replace(/\r\n/g, '\n')
  const marker = `return {\n  inject: ['timer'],\n  apply(ctx) {`
  if (!s.includes(marker)) throw new Error('plugin/src/client.js: 找不到注入标记')
  s = s.replace(marker, `// 静态版 client（由 tools/build_static.mjs 生成，勿手改）
import React from 'react'

export const inject = ['timer', 'slots']
export function apply(ctx) {`)
  const anchor = `    const layout = ctx.get('layout')`
  if (!s.includes(anchor)) throw new Error('plugin/src/client.js: 找不到 shim 锚点 ' + anchor)
  s = s.replace(anchor, anchor + `    // ---------------- 静态版桥接（host → fetch；styles → DOM） ----------------
    const hostLocal = {
      call: async (m, args) => {
        const readOnly = m === 'getStatus' || m === 'gptStatus'
        const options = readOnly ? {} : {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args || {}),
        }
        const res = await fetch('/atri/rpc?m=' + encodeURIComponent(m), { ...options, cache: 'no-store' })
        const result = await res.json()
        if (!res.ok) throw new Error(result.error || 'ATRI RPC failed')
        return result
      },
    }
    function domCss(css) {
      const st = document.createElement('style')
      st.textContent = css
      document.head.appendChild(st)
      return () => { try { st.remove() } catch (e) { /* ignore */ } }
    }
`)
  s = s
    .split('host.call(').join('hostLocal.call(')
    .split('const removeCss = styles.insert(').join('const removeCss = domCss(')
    .split(`slots.register(\n      { name: 'details' },`).join(`slots.register(\n      { name: 'details', priority: -1 },`)
  const tail = s.lastIndexOf('  },\n}')
  if (tail < 0) throw new Error('plugin/src/client.js: 找不到结尾标记')
  s = s.slice(0, tail) + '}'
  return s
}

mkdirSync(OUT, { recursive: true })
writeFileSync(join(OUT, 'host.mjs'), transformHost(), 'utf8')
writeFileSync(join(OUT, 'client.mjs'), transformClient(), 'utf8')
console.log('build_static ok -> package/host.mjs, package/client.mjs')
