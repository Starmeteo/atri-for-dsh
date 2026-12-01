import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setImmediate as nextTurn } from 'node:timers/promises'
import vm from 'node:vm'

const template = JSON.parse(readFileSync(new URL('../config/atri.json', import.meta.url), 'utf8'))
assert.equal(template.textLang, 'ja')
assert.equal(template.promptLang, 'ja')
const source = readFileSync(new URL('../plugin/src/host.js', import.meta.url), 'utf8')

async function check(textLang, promptLang, expectedText, expectedPrompt, saveAtStartup = false) {
  const existing = { textLang, promptLang, provider: 'gptsovits', refAudio: 'reference.wav',
    speedFactor: 0.85, futureOption: { enabled: true }, gptsovitsApiKey: 'test-key' }
  const handlers = new Map()
  const configWrites = []
  const files = new Map()
  let request
  const services = {
    fs: {
      resolve: async (p) => p, stat: async () => ({ isDirectory: false, size: 256 }),
      readText: async (p) => p.endsWith('/config/atri.json') ? JSON.stringify(existing) : '{}',
      writeText: async (p, json) => {
        if (p.endsWith('/config/atri.json')) configWrites.push(JSON.parse(json))
        else files.set(p, json)
      },
      readBytes: async () => new Uint8Array(256),
    },
    subprocess: {
      resolveExecutable: async (name) => name,
      spawn: ({ argv }) => {
        const body = argv[argv.indexOf('--data-binary') + 1]
        request = JSON.parse(files.get(body.slice(1)))
        return { done: Promise.resolve({ exitCode: 0 }) }
      },
    },
    webServer: { register() {} },
  }
  const harness = { handle: (name, fn) => handlers.set(name, fn) }
  vm.runInNewContext('(function(){' + source + '})()', { harness, console, TextEncoder, TextDecoder }).apply({
    get: (name) => services[name], effect: (fn) => fn(), on() {}, interval() {},
    timeout: () => new Promise(() => {}),
  })
  if (saveAtStartup) await handlers.get('setConfig')({ speedFactor: 1.3 })
  await nextTurn()
  assert.equal((await handlers.get('testTts')()).ok, true)
  assert.equal(request.text_lang, expectedText)
  assert.equal(request.prompt_lang, expectedPrompt)
  assert.equal(request.speed_factor, saveAtStartup ? 1.3 : 0.85)
  const migrated = textLang !== expectedText || promptLang !== expectedPrompt
  assert.equal(configWrites.length, Number(migrated) + Number(saveAtStartup))
  if (migrated) {
    assert.deepEqual(configWrites[0], { ...existing, textLang: expectedText, promptLang: expectedPrompt })
  }
  if (saveAtStartup) {
    assert.equal(configWrites.at(-1).speedFactor, 1.3)
    assert.equal(configWrites.at(-1).textLang, expectedText)
    assert.deepEqual(configWrites.at(-1).futureOption, existing.futureOption)
  }
}

await check('日文', '日文', 'ja', 'ja', true)
await check('auto', '日文', 'auto', 'ja')
await check('日文', 'en', 'ja', 'en')
await check('zh', 'ja', 'zh', 'ja')
console.log('GPT-SoVITS language migration passed')
