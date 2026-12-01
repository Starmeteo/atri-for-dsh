// node tools/test-secrets.mjs (after rebuilding the static package)
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import vm from 'node:vm'
import { apply as applyStatic } from '../package/host.mjs'

const dynamicSource = readFileSync(new URL('../plugin/src/host.js', import.meta.url), 'utf8')
const existing = {
  chatApiKey: 'test-chat-key', gptsovitsApiKey: 'test-voice-key',
  sttApiKey: 'test-legacy-key', futureCredential: 'test-unknown-key',
  refAudio: 'test.wav',
}

for (const mode of ['static', 'dynamic']) {
  const routes = new Map()
  const handlers = new Map()
  let persisted = { ...existing }
  let rejectWrite = false
  const services = {
    fs: {
      resolve: async (path) => path,
      stat: async () => ({ isDirectory: false }),
      readText: async (file) => file.endsWith('/config/atri.json') ? JSON.stringify(persisted) : '{}',
      writeText: async (_file, json) => {
        if (rejectWrite) throw new Error('disk unavailable')
        persisted = JSON.parse(json)
      },
    },
    subprocess: {},
    webServer: { register: (route) => routes.set(route.path, route.handler) },
  }
  const ctx = {
    get: (name) => services[name],
    effect: (fn) => fn(),
    on: () => {}, interval: () => {},
  }
  if (mode === 'static') applyStatic(ctx)
  else {
    const harness = { handle: (name, fn) => handlers.set(name, fn) }
    vm.runInNewContext('(function(){' + dynamicSource + '})()', { harness, console, TextDecoder, TextEncoder }).apply(ctx)
  }
  async function request(method, url, args = {}, type = 'application/json') {
    const req = Readable.from([Buffer.from(JSON.stringify(args))])
    Object.assign(req, { method, url, headers: { 'content-type': type } })
    const result = {}
    await routes.get(url.split('?')[0])(req, {
      writeHead: (code) => { result.code = code },
      end: (body) => { result.body = JSON.parse(body) },
    })
    return result
  }
  async function rpc(method, args) {
    if (mode === 'dynamic') return handlers.get(method)(args)
    const result = await request(method === 'getStatus' ? 'GET' : 'POST', '/atri/rpc?m=' + method, args)
    if (result.code !== 200) throw new Error(result.body.error)
    return result.body
  }
  function assertWriteOnly(data) {
    for (const field of ['chatApiKey', 'gptsovitsApiKey', 'sttApiKey', 'futureCredential']) {
      assert.equal(Object.hasOwn(data, field), false, field)
      assert.ok(!JSON.stringify(data).includes(existing[field]))
    }
    assert.ok(!JSON.stringify(data).includes('replacement-key'))
  }
  // A save received during startup must retain previously installed credentials.
  const first = await rpc('setConfig', { chatModel: 'changed-model' })
  assertWriteOnly(first)
  assert.equal(first.hasChatApiKey, true)
  assert.equal(first.hasGptsovitsApiKey, true)
  assert.equal(persisted.chatApiKey, existing.chatApiKey)
  const status = await rpc('getStatus', {})
  assertWriteOnly(status.config)
  assert.equal(status.config.chatModel, 'changed-model')
  const poll = await request('GET', '/atri/poll?after=-1')
  assert.deepEqual(Object.keys(poll.body.config).sort(), ['chatOn', 'provider', 'voiceOn'])
  assertWriteOnly(poll.body.config)

  if (mode === 'static') {
    assert.equal((await request('GET', '/atri/rpc?m=setConfig&args=%7B%7D')).code, 405)
    assert.equal((await request('POST', '/atri/rpc?m=setConfig', {}, 'text/plain')).code, 415)
    assert.equal((await request('POST', '/atri/rpc?m=setConfig&args=%7B%7D')).code, 400)
  }
  const [replaced, cleared] = await Promise.all([
    rpc('setConfig', { chatApiKey: 'replacement-key' }),
    rpc('setConfig', { gptsovitsApiKey: '' }),
  ])
  assertWriteOnly(replaced)
  assertWriteOnly(cleared)
  assert.equal(persisted.chatApiKey, 'replacement-key')
  assert.equal(persisted.gptsovitsApiKey, '')
  assert.equal(persisted.sttApiKey, existing.sttApiKey)
  assert.equal(persisted.futureCredential, existing.futureCredential)
  rejectWrite = true
  await assert.rejects(rpc('setConfig', { chatApiKey: '' }))
  assert.equal((await rpc('getStatus', {})).config.hasChatApiKey, true)
  rejectWrite = false
  const clearedChat = await rpc('setConfig', { chatApiKey: '' })
  assert.equal(clearedChat.hasChatApiKey, false)
  assert.equal(clearedChat.hasGptsovitsApiKey, false)
  assert.equal(persisted.chatApiKey, '')
  console.log('✓ write-only credentials (' + mode + ')')
}
