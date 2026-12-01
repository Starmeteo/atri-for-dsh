// 用内存服务测试真实 host 的记忆压缩与异步写入。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setImmediate as nextTurn } from 'node:timers/promises'
import vm from 'node:vm'

function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

const original = Array.from({ length: 60 }, (_, i) => ({ role: 'user', content: 'entry ' + i }))
let saved = { history: original, summary: 'prior summary' }
const pendingSummaries = []
const firstWrite = deferred()
let writesStarted = 0
const events = new Map()
const fs = {
  resolve: async (p) => p,
  stat: async () => ({ isDirectory: true }),
  listDir: async () => [],
  readText: async (p) => p.endsWith('atri-memory.json') ? JSON.stringify(saved) : '{"voiceOn":false}',
  writeText: async (p, data) => {
    assert.ok(p.endsWith('atri-memory.json'))
    if (++writesStarted === 1) await firstWrite.promise
    saved = JSON.parse(data)
  },
}
const services = {
  fs, webServer: { register() {} }, subprocess: {},
  agentDefaultModel: { currentSelection: () => ({ provider: 'test', model: 'test' }) },
  llm: {
    async *stream() {
      const job = deferred()
      pendingSummaries.push(job)
      yield { type: 'text-delta', text: await job.promise }
    },
  },
}
const source = readFileSync(new URL('../plugin/src/host.js', import.meta.url), 'utf8')
const plugin = vm.runInNewContext('(function(){' + source + '\n})()', {
  harness: { handle() {} }, console, TextEncoder, TextDecoder,
})
plugin.apply({
  get: (name) => services[name],
  effect: (fn) => fn(),
  on: (name, fn) => events.set(name, fn),
  interval() {},
})
await nextTurn()
const addAnnouncement = () => events.get('session/event')({}, { type: 'turn/end' })

addAnnouncement()
addAnnouncement()
await nextTurn()
assert.equal(pendingSummaries.length, 1, 'concurrent appends must share one compaction')
assert.equal(writesStarted, 1, 'only one disk write can be active')
pendingSummaries[0].reject(new Error('simulated offline model'))
firstWrite.resolve()
await nextTurn()
assert.equal(saved.history.length, 62)
assert.equal(saved.summary, 'prior summary')
assert.deepEqual(saved.history.slice(0, original.length), original)

addAnnouncement()
await nextTurn()
pendingSummaries[1].resolve('short')
await nextTurn()
assert.equal(saved.history.length, 63, 'a short summary must preserve the originals')
assert.equal(saved.summary, 'prior summary')

addAnnouncement()
await nextTurn()
addAnnouncement()
await nextTurn()
const beforeCommit = saved.history
pendingSummaries[2].resolve('a valid replacement summary')
await nextTurn()
assert.equal(pendingSummaries.length, 3)
assert.deepEqual(saved.history, beforeCommit.slice(32), 'retain appends made while the summary was pending')
assert.equal(saved.summary, 'prior summary\na valid replacement summary')
console.log('memory compaction and write ordering passed')
