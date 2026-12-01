import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setImmediate as nextTurn } from 'node:timers/promises'
import vm from 'node:vm'

// Run the shipped panel with a simulated host and a Japanese browser voice.
let poll
let queue = []
const requested = []
const spoken = []
const bootElement = { classList: { remove() {} } }
const window = {
  addEventListener() {}, setTimeout() {}, clearInterval() {},
  setInterval(fn) { if (fn.name === 'pollQueue') poll = fn },
  speechSynthesis: {
    getVoices: () => [{ lang: 'ja-JP' }],
    speak(u) { spoken.push(u.text); u.onend() },
  },
}
const panel = readFileSync(new URL('../plugin/web/panel.js', import.meta.url), 'utf8')
vm.runInNewContext(panel, {
  window, Image: class {}, SpeechSynthesisUtterance: class { constructor(text) { this.text = text } },
  document: { getElementById: (id) => id.startsWith('boot') ? bootElement : null },
  fetch: async (url) => {
    if (!url.startsWith('/atri/poll?')) return { json: async () => ({}) }
    const after = Number(new URL(url, 'http://test.local').searchParams.get('after'))
    requested.push(after)
    return { json: async () => ({
      cursor: queue.length,
      config: { provider: 'browser' },
      utterances: after < 0 ? [] : queue.filter((u) => u.id > after),
    }) }
  },
})
await nextTurn()
queue.push({ id: 1, kind: 'say', text: '最初の声です。' })
poll()
await nextTurn()
assert.deepEqual(requested, [-1, 0])
assert.deepEqual(spoken, ['最初の声です。'])

queue = [] // Host restarted while the panel stayed open.
poll()
await nextTurn()
queue.push({ id: 1, kind: 'say', text: '再起動しました。' })
poll()
await nextTurn()
assert.deepEqual(requested, [-1, 0, 1, 0])
assert.deepEqual(spoken, ['最初の声です。', '再起動しました。'])
console.log('panel cursor passed')
