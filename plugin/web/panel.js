/* ============================================================
 * ATRI iframe panel — 亚托莉终端（CRT 海天风格）
 *  - Live2D Cubism 3（atri_8）常驻动画：呼吸/眨眼/摇摆/视线
 *  - 情绪参数平滑过渡（腮红/眉毛/嘴型）+ 说话动作幅度
 *  - 口型：音频能量（AnalyserNode）驱动；browser 通道用定时嘴型
 *  - 语音队列轮询（/atri/poll）+ 聊天（/atri/chat + chatstream）
 *  - 语音输入：浏览器 SpeechRecognition 优先，/atri/stt 兜底
 * ============================================================ */
(function () {
  'use strict'

  var $ = function (id) { return document.getElementById(id) }
  var screenEl = $('screen')
  var canvas = $('atri-canvas')
  var placeholderEl = $('atri-placeholder')
  var boot = $('boot')
  var bootL1 = $('boot-line1')
  var bootL2 = $('boot-line2')
  var bootL3 = $('boot-line3')
  var unlockEl = $('unlock')
  var unlockBtn = $('unlock-btn')
  var statusChip = $('status-chip')
  var errline = $('errline')
  var chatRow = $('chat-row')
  var chatInput = $('chat-input')
  var chatSend = $('chat-send')
  var historyEl = $('history')
  var noticeEl = $('notice')
  var tClock = $('t-clock')
  var closeBtn = $('close-btn')

  function report(msg) {
    try {
      fetch('/atri/report?msg=' + encodeURIComponent(String(msg).slice(0, 380)), { cache: 'no-store' }).catch(function () { /* ignore */ })
    } catch (e) { /* ignore */ }
  }
  function showErr(text) {
    if (!errline) return
    errline.textContent = text
    errline.classList.remove('hidden')
  }
  report('panel v1 loaded')

  window.addEventListener('error', function (ev) {
    var f = (ev.filename || '').split('/').pop()
    report('window error: ' + (ev.message || '?') + ' @' + f + ':' + (ev.lineno || 0))
  })
  window.addEventListener('unhandledrejection', function (ev) {
    var r = ev && ev.reason
    report('unhandled rejection: ' + (r && r.message ? r.message : String(r)))
  })

  // ---------------- 配置 ----------------
  var cfg = {
    voiceOn: true,
    chatOn: true,
    provider: 'gptsovits',
    voiceName: '',
    sttProvider: 'auto'
  }
  try {
    var qs = new URLSearchParams(window.location.search)
    var raw = qs.get('cfg')
    if (raw) cfg = Object.assign(cfg, JSON.parse(raw))
  } catch (e) { /* keep defaults */ }

  window.addEventListener('message', function (ev) {
    var d = ev && ev.data
    if (!d || typeof d !== 'object') return
    if (d.type === 'atri/config' && d.value && typeof d.value === 'object') {
      cfg = Object.assign(cfg, d.value)
      applyChatVisibility()
    }
    if (d.type === 'atri/say' && typeof d.text === 'string') {
      enqueue(d.text, true, 'neutral', '', '')
    }
    if (d.type === 'atri/open') {
      replayBootOnOpen()
    }
  })

  function applyChatVisibility() {
    if (!chatRow) return
    if (cfg.chatOn === false) chatRow.classList.add('hidden')
    else chatRow.classList.remove('hidden')
  }
  applyChatVisibility()

  if (closeBtn) {
    closeBtn.addEventListener('click', function () {
      try { fetch('/atri/action?cmd=close', { cache: 'no-store' }).catch(function () { /* ignore */ }) } catch (e) { /* ignore */ }
    })
  }

  // ---------------- 时钟 ----------------
  function tickClock() {
    var d = new Date()
    var hh = ('0' + d.getHours()).slice(-2)
    var mm = ('0' + d.getMinutes()).slice(-2)
    if (tClock) tClock.textContent = hh + ':' + mm
  }
  tickClock()
  window.setInterval(tickClock, 15000)

  // ---------------- 开机动画 ----------------
  var bootLines = [
    'ATRI SYSTEM v1.0 ... boot',
    'memory database ... connect OK',
    'ROBOT GIRL ATRI - ready.'
  ]
  var bootAnimDone = false
  var bootTimer = null
  var modelReady = false

  function typeBootLines() {
    var li = 0
    var ci = 0
    var targets = [bootL1, bootL2, bootL3]
    for (var b = 0; b < targets.length; b++) targets[b].textContent = ''
    function step() {
      if (li >= bootLines.length) {
        hideBootWhenReady()
        return
      }
      ci++
      targets[li].textContent = bootLines[li].slice(0, ci)
      if (ci >= bootLines[li].length) {
        li++
        ci = 0
        window.setTimeout(step, 300)
      } else {
        window.setTimeout(step, 26)
      }
    }
    step()
  }

  function startBootAnimation() {
    if (bootTimer !== null) return
    boot.classList.remove('off')
    bootAnimDone = false
    bootTimer = window.setTimeout(function () {
      bootAnimDone = true
      bootTimer = null
      hideBootWhenReady()
    }, 3400)
    typeBootLines()
  }

  function replayBootOnOpen() {
    if (!boot) return
    if (!boot.classList.contains('off')) return
    startBootAnimation()
  }

  function hideBootWhenReady() {
    if (!modelReady || !bootAnimDone) {
      window.setTimeout(hideBootWhenReady, 200)
      return
    }
    boot.classList.add('off')
  }

  startBootAnimation()

  // ---------------- 提示条 ----------------
  var noticeTimer = null
  function showNotice(text) {
    if (!noticeEl) return
    noticeEl.textContent = text
    noticeEl.classList.remove('hidden')
    if (noticeTimer !== null) { clearTimeout(noticeTimer); noticeTimer = null }
    noticeTimer = setTimeout(function () {
      noticeEl.classList.add('hidden')
      noticeTimer = null
    }, 3800)
  }

  // ---------------- 语音队列 ----------------
  var FACE = (window.ATRIEmotion && window.ATRIEmotion.FACE) || {}
  var GESTURE = (window.ATRIEmotion && window.ATRIEmotion.GESTURE) || {}
  var MOTIONS = (window.ATRIEmotion && window.ATRIEmotion.MOTIONS) || {}
  var MOTION_TO_EMO = (window.ATRIEmotion && window.ATRIEmotion.MOTION_TO_EMO) || {}
  var queue = []
  var playing = false
  var lastQueued = ''
  var audioEl = null
  var actx = null
  var analyser = null
  var graphFailed = false
  var unlocked = false
  var cursor = -1
  var prefetchCache = {}
  var inflightAudio = {}

  try { unlocked = window.localStorage.getItem('atri.unlocked') === '1' } catch (e) { unlocked = false }

  function enqueue(text, force, emotion, motion, cn) {
    var t = String(text || '').replace(/\s+/g, ' ').trim()
    if (t.length === 0) return
    if (!force && cfg.voiceOn !== true) return
    if (t === lastQueued) return
    lastQueued = t
    var emo = FACE[emotion] !== undefined ? emotion : (MOTION_TO_EMO[motion] || 'neutral')
    var mov = MOTIONS[motion] ? motion : 'idle'
    if (queue.length > 30) queue.shift()
    queue.push({ text: t, cn: cn || '', emotion: emo, motion: mov })
    prefetchNext()
    pump()
  }

  function ensureAudioEl() {
    if (audioEl) return
    audioEl = document.createElement('audio')
    audioEl.preload = 'auto'
  }

  function attachAnalyser() {
    if (!audioEl || analyser !== null || graphFailed) return
    try {
      var AC = window.AudioContext || window.webkitAudioContext
      actx = new AC()
      var src = actx.createMediaElementSource(audioEl)
      analyser = actx.createAnalyser()
      analyser.fftSize = 512
      analyser.smoothingTimeConstant = 0.55
      src.connect(analyser)
      analyser.connect(actx.destination)
      if (actx.state === 'suspended') { try { actx.resume() } catch (e) { /* ignore */ } }
    } catch (e) {
      graphFailed = true
      analyser = null
    }
  }

  function unlockAudio() {
    unlocked = true
    try { window.localStorage.setItem('atri.unlocked', '1') } catch (e) { /* ignore */ }
    attachAnalyser()
    if (actx && actx.state === 'suspended') { try { actx.resume() } catch (e) { /* ignore */ } }
    if (unlockEl) unlockEl.classList.add('hidden')
    if (audioEl) {
      audioEl.play().then(function () { audioEl.pause() }).catch(function () { /* ignore */ })
    }
    sayReady()
  }

  function sayReady() {
    enqueue('アトリ、起動完了です！', true, 'happy', '', '亚托莉，启动完成！')
  }

  if (unlockBtn) {
    unlockBtn.addEventListener('click', unlockAudio)
  }
  // 页面可见时若已解锁则直接解锁
  if (unlocked) {
    if (unlockEl) unlockEl.classList.add('hidden')
  } else {
    // 未解锁：显示按钮（等待点击）；首次点击后恢复音频上下文
    if (unlockEl) unlockEl.classList.remove('hidden')
  }
  // 点击屏幕任意处也可解锁
  if (screenEl && !unlocked) {
    screenEl.addEventListener('click', function once() {
      if (!unlocked) unlockAudio()
      screenEl.removeEventListener('click', once)
    })
  }

  function ttsUrl(text, emotion) {
    return '/atri/tts?text=' + encodeURIComponent(text) + '&emotion=' + encodeURIComponent(emotion || 'neutral')
  }

  function cachePrefetch(url, obj) {
    var keys = Object.keys(prefetchCache)
    if (keys.length > 8) {
      var old = prefetchCache[keys[0]]
      try { URL.revokeObjectURL(old.url) } catch (e) { /* ignore */ }
      delete prefetchCache[keys[0]]
    }
    prefetchCache[url] = obj
  }

  function fetchAudio(text, emotion) {
    var url = ttsUrl(text, emotion)
    if (prefetchCache[url]) return Promise.resolve(prefetchCache[url])
    if (inflightAudio[url]) return inflightAudio[url]
    inflightAudio[url] = fetch(url, { cache: 'no-store' }).then(function (resp) {
      if (!resp.ok) throw new Error('tts http ' + resp.status)
      return resp.blob().then(function (blob) {
        var obj = { url: URL.createObjectURL(blob) }
        cachePrefetch(url, obj)
        return obj
      })
    }).then(function (obj) {
      delete inflightAudio[url]
      return obj
    }, function (err) {
      delete inflightAudio[url]
      throw err
    })
    return inflightAudio[url]
  }

  function prefetchNext() { prefetchAhead(5) }

  function prefetchAhead(count) {
    var n = Math.min(count || 3, queue.length)
    for (var i = 0; i < n; i++) {
      var item = queue[i]
      if (!item) continue
      var url = ttsUrl(item.text, item.emotion)
      if (prefetchCache[url] || inflightAudio[url]) continue
      fetchAudio(item.text, item.emotion).catch(function () { /* ignore */ })
    }
  }

  // 浏览器语音通道（speechSynthesis 日语）。无日语 voice 时提示安装，不硬用中文朗读。
  var jpVoiceReady = false
  function refreshVoices() {
    if (!window.speechSynthesis) return
    var voices = window.speechSynthesis.getVoices()
    jpVoiceReady = voices.some(function (v) { return /^ja/i.test(v.lang || '') })
  }
  if (window.speechSynthesis) {
    refreshVoices()
    if (window.speechSynthesis.onvoiceschanged !== undefined) {
      try { window.speechSynthesis.onvoiceschanged = refreshVoices } catch (e) { /* ignore */ }
    }
  }

  function speakBrowser(item, done) {
    if (!window.speechSynthesis) { done(); return }
    if (!jpVoiceReady) {
      report('browser tts: no ja-JP voice installed')
      showNotice('未检测到日语语音包：Windows 请到「设置 → 时间和语言 → 语言」添加「日语」后重启浏览器')
      updateChip('⚠ 无日语语音', true)
      done()
      return
    }
    var u = new SpeechSynthesisUtterance(item.text)
    u.lang = 'ja-JP'
    var voices = window.speechSynthesis.getVoices()
    var jv = voices.filter(function (v) { return /^ja/i.test(v.lang || '') })
    if (jv.length > 0) u.voice = jv[0]
    u.rate = 1.05
    u.pitch = 1.1
    var estMs = Math.max(600, item.text.length * 260)
    var mouthTimer = window.setInterval(function () {
      if (!speaking) return
      mouthValue = 0.5 + Math.random() * 0.5
    }, 90)
    u.onend = function () {
      window.clearInterval(mouthTimer)
      mouthValue = 0
      done()
    }
    u.onerror = function () {
      window.clearInterval(mouthTimer)
      mouthValue = 0
      done()
    }
    window.speechSynthesis.speak(u)
    window.setTimeout(function () {
      // 兜底：有些浏览器不触发 onend
      if (speaking) {
        window.clearInterval(mouthTimer)
        mouthValue = 0
        done()
      }
    }, estMs + 1500)
  }

  function playItem(item, done) {
    if (cfg.provider === 'browser') {
      speakBrowser(item, done)
      return
    }
    ensureAudioEl()
    attachAnalyser()
    fetchAudio(item.text, item.emotion).then(function (obj) {
      audioEl.src = obj.url
      audioEl.onended = function () { done() }
      audioEl.onerror = function () { done() }
      var p = audioEl.play()
      if (p && p.catch) p.catch(function () {
        // autoplay 被拒 → 提示解锁
        if (unlockEl && !unlocked) unlockEl.classList.remove('hidden')
        done()
      })
    }).catch(function (e) {
      // host 合成失败（GPT-SoVITS 未启动等）→ 尝试浏览器语音兜底
      report('tts fail: ' + (e && e.message ? e.message : e))
      if (window.speechSynthesis && item.text) {
        speakBrowser(item, done)
      } else {
        done()
      }
    })
  }

  function pump() {
    if (playing) return
    if (queue.length === 0) return
    if (cfg.voiceOn !== true) {
      // 语音关闭时直接清空队列（仍显示提示条）
      var q0 = queue.shift()
      if (q0 && q0.cn) showNotice(q0.cn)
      queue = []
      return
    }
    playing = true
    var item = queue.shift()
    if (item && item.cn && (item.force || item.cn)) {
      // 播报/搭话类显示中文提示条
      if (item.cn) showNotice(item.cn)
    }
    setMood(item.emotion)
    setEmotion(item.emotion, item.motion)
    speaking = true
    playItem(item, function () {
      speaking = false
      mouthValue = 0
      playing = false
      window.setTimeout(pump, 120)
    })
  }

  // ---------------- 轮询语音队列 ----------------
  function pollQueue() {
    fetch('/atri/poll?after=' + cursor, { cache: 'no-store' }).then(function (resp) {
      return resp.json()
    }).then(function (data) {
      if (data && typeof data === 'object') {
        if (Number.isSafeInteger(data.cursor) && data.cursor >= 0) cursor = data.cursor
        if (data.config && typeof data.config === 'object') {
          var prevProvider = cfg.provider
          cfg = Object.assign(cfg, data.config)
          if (prevProvider !== cfg.provider) {
            queue = []
          }
          applyChatVisibility()
          updateChip(cfg.provider + (model ? ' · l2d' : ' · no-l2d'), false)
        }
        var items = data.utterances || []
        for (var i = 0; i < items.length; i++) {
          var u = items[i]
          if (u.kind === 'cn') {
            if (u.cn) showNotice(u.cn)
            continue
          }
          if (u.kind === 'say' || u.kind === 'call') {
            enqueue(u.text, !!u.force, u.emotion || 'neutral', u.motion || 'idle', u.cn || '')
          }
        }
      }
    }).catch(function () { /* host 暂不可达 */ })
  }

  // ---------------- 静态背景图（assets/img/background.png） ----------------
  function loadCustomBg() {
    var img = new Image()
    img.onload = function () {
      var el = document.getElementById('bg-img')
      var skyEl = document.getElementById('sky')
      if (el) {
        el.style.backgroundImage = 'url(' + img.src + ')'
        el.classList.remove('hidden')
      }
      if (skyEl) skyEl.classList.add('hidden')
      report('background.png loaded')
    }
    img.onerror = function () { /* 无背景图时使用程序化场景 */ }
    img.src = '/atri/assets/img/background.png?' + Date.now()
  }

  // ---------------- 状态芯片 / 情绪 / 身体状态 ----------------
  var chipTimer = null
  function updateChip(text, keep) {
    if (!statusChip) return
    statusChip.textContent = text
    if (keep && chipTimer !== null) {
      clearTimeout(chipTimer)
      chipTimer = null
      chipTimer = setTimeout(function () { updateChip(cfg.provider + (model ? ' · l2d' : ''), false) }, 2600)
    }
  }

  var MOOD_TEXT = {
    happy: '😊 开心', excited: '🎉 兴奋', elated: '✨ 超级开心',
    sad: '😢 难过', angry: '😠 生气', furious: '💢 气鼓鼓',
    question: '🤔 疑惑', soft: '😌 温柔', blush: '😳 害羞',
    annoyed: '😤 有点不满', thinking: '💭 思考中', surprised: '😲 惊讶',
    disappointed: '😞 失落', eyes_closed: '😴 闭眼', indifferent: '😐 平静',
    side: '↪ 侧头', winking: '😉 眨眼', neutral: '😊 待机'
  }
  function setMood(emotion) {
    moodNow = MOOD_TEXT[emotion] ? emotion : 'neutral'
  }
  setMood('neutral')

  // ---------------- 聊天 ----------------
  var chatBusy = false
  var activeChatId = 0
  var chatPollTimer = null
  var currentBubble = null

  function addUserBubble(text) {
    var div = document.createElement('div')
    div.className = 'bubble user'
    div.textContent = text
    historyEl.appendChild(div)
    scrollHistory()
    return div
  }

  function addAtriBubble(jp, cn, thinking) {
    var div = document.createElement('div')
    div.className = 'bubble atri' + (thinking ? ' thinking' : '')
    // 只显示一种语言：最终回复以中文为主（流式期间暂显日文原文，完成后替换）
    div.textContent = cn || jp || '……'
    historyEl.appendChild(div)
    scrollHistory()
    return div
  }

  function scrollHistory() {
    historyEl.scrollTop = historyEl.scrollHeight
  }

  function startChat(text) {
    if (!text || chatBusy) return
    chatBusy = true
    addUserBubble(text)
    chatInput.value = ''
    currentBubble = addAtriBubble('', '', true)
    currentBubble.textContent = '…'
    fetch('/atri/chat?text=' + encodeURIComponent(text), { cache: 'no-store' }).then(function (r) {
      return r.json()
    }).then(function (data) {
      if (data && data.ok && data.chatId) {
        activeChatId = data.chatId
        if (chatPollTimer !== null) clearInterval(chatPollTimer)
        chatPollTimer = setInterval(pollChatStream, 350)
      } else {
        if (currentBubble) {
          currentBubble.className = 'bubble atri'
          currentBubble.textContent = '（亚托莉暂时无法回答：' + (data && data.error ? data.error : 'unknown') + '）'
        }
        chatBusy = false
        currentBubble = null
      }
    }).catch(function (e) {
      if (currentBubble) {
        currentBubble.className = 'bubble atri'
        currentBubble.textContent = '（连接失败：' + (e && e.message ? e.message : e) + '）'
      }
      chatBusy = false
      currentBubble = null
    })
  }

  function pollChatStream() {
    if (!activeChatId) return
    fetch('/atri/chatstream?chatId=' + activeChatId, { cache: 'no-store' }).then(function (r) {
      return r.json()
    }).then(function (s) {
      if (!s || !s.status) return
      if (s.status === 'running') {
        // 流式：从 raw 里提取 JP 文本显示
        if (currentBubble) {
          var jpM = String(s.raw || '').match(/JP[:：]\s*([\s\S]*?)(?=\nCN[:：]|$)/)
          var jp = jpM ? jpM[1].trim().replace(/【[^】]*】/g, '') : ''
          if (jp) {
            currentBubble.className = 'bubble atri'
            currentBubble.textContent = jp
          }
          scrollHistory()
        }
        return
      }
      if (chatPollTimer !== null) { clearInterval(chatPollTimer); chatPollTimer = null }
      if (s.status === 'done') {
        if (currentBubble) {
          currentBubble.className = 'bubble atri'
          // 只显示中文回复（流式期间的日文原文在此替换）
          currentBubble.textContent = s.cn || s.jp || '……'
        }
        setMood(s.emotion || 'neutral')
        setEmotion(s.emotion || 'neutral')
      } else if (s.status === 'error') {
        if (currentBubble) {
          currentBubble.className = 'bubble atri'
          currentBubble.textContent = '（亚托莉出了点状况：' + (s.error || 'unknown') + '）'
        }
      }
      currentBubble = null
      chatBusy = false
      scrollHistory()
    }).catch(function () { /* 继续轮询 */ })
  }

  if (chatSend) {
    chatSend.addEventListener('click', function () {
      startChat(chatInput.value.trim())
    })
  }
  if (chatInput) {
    chatInput.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') startChat(chatInput.value.trim())
    })
  }

  // ---------------- Live2D ----------------
  var app = null
  var model = null
  var modelFormat = null
  var manifestScale = 1
  var modelLayout = { scale: 1, x: 0, y: 0, yRatio: 0.46 }
  var speaking = false
  var mouthValue = 0
  var energySmooth = 0
  var gesture = { kind: '', amp: 1, speed: 1 }
  var gestureBounce = null // 情绪动作回应（点头/后仰）
  var gestureAt = 0
  // idle 随机小动作池：歪头 / 低头 / 视线游移 / 伸腰 / 轻摆，待机不呆板
  var idleAction = { type: '', at: 0, ms: 0, ampX: 0, ampZ: 0 }
  var IDLE_ACTIONS = [
    { type: 'tilt', ms: 1800, ampX: 0, ampZ: 14 },
    { type: 'bow', ms: 1500, ampX: 12, ampZ: 0 },
    { type: 'look', ms: 2200, ampX: 4, ampZ: 4 },
    { type: 'stretch', ms: 2000, ampX: -8, ampZ: 5 },
    { type: 'wave', ms: 1800, ampX: 6, ampZ: -10 },
  ]
  function triggerIdleAction() {
    var p = IDLE_ACTIONS[Math.floor(Math.random() * IDLE_ACTIONS.length)]
    idleAction = { type: p.type, at: natural.t, ms: p.ms, ampX: p.ampX, ampZ: p.ampZ }
  }
  function updateIdleAction() {
    if (speaking) { idleAction = { type: '', at: 0, ms: 0 }; return }
    if (idleAction.type === '' && natural.t - idleAction.at > 6000 + Math.random() * 8000) {
      triggerIdleAction()
    }
  }
  // 播放模型内置动作（Dance 组：dec-l / dec-r；失败静默，参数驱动仍保底）
  function tryPlayMotion(group, index) {
    try {
      if (model && typeof model.motion === 'function') {
        model.motion(group, index)
        report('motion play: ' + group + (index !== undefined ? '#' + index : ''))
      }
    } catch (e) { /* ignore */ }
  }
  var SPEAK_PATTERNS = [
    { name: 'wave', speed: 1.0, headX: 1.4, headZ: 0.8, bodyX: 2.2, bodyY: 1.2 },
    { name: 'sway', speed: 0.8, headX: 0.8, headZ: 1.1, bodyX: 3.0, bodyY: 1.0 },
    { name: 'bob', speed: 1.1, headX: 0.6, headZ: 0.4, bodyX: 1.4, bodyY: 2.2 },
    { name: 'lean', speed: 0.9, headX: 1.0, headZ: 1.6, bodyX: 1.8, bodyY: 0.7 },
    { name: 'calm', speed: 0.7, headX: 0.4, headZ: 0.3, bodyX: 1.0, bodyY: 0.6 }
  ]
  var natural = {
    t: 0,
    blinkAt: 0,
    blinkState: 'Open',
    blinkHold: 0,
    lookAt: 0,
    lookX: 0,
    lookY: 0
  }
  var faceBlend = { target: null, from: null, start: 0, ms: 260 }
  var lastFaceConfig = {
    cheek: 0, eyeSmile: 0, mouthForm: 0, browLY: 0, browRY: 0,
    pupilX: 0, pupilY: 0, eyeLOpen: 1, eyeROpen: 1
  }

  var LIBS = {
    pixi: '/atri/web/vendor/pixi.min.js',
    core: '/atri/web/vendor/live2dcubismcore.min.js',
    pldC4: '/atri/web/vendor/pld-cubism4.min.js'
  }
  var LIBS_FALLBACK = {
    pixi: 'https://cdn.jsdelivr.net/npm/pixi.js@7.4.2/dist/pixi.min.js',
    core: 'https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js',
    pldC4: 'https://cdn.jsdelivr.net/npm/pixi-live2d-display@0.4.0/dist/cubism4.min.js'
  }
  var scriptPromises = {}

  function loadScript(src) {
    if (scriptPromises[src]) return scriptPromises[src]
    scriptPromises[src] = new Promise(function (resolve, reject) {
      var s = document.createElement('script')
      s.src = src
      s.async = true
      s.onload = function () { resolve() }
      s.onerror = function () { reject(new Error('script load failed: ' + src)) }
      document.head.appendChild(s)
    })
    return scriptPromises[src]
  }

  function loadScriptChain(key) {
    return loadScript(LIBS[key]).catch(function (e1) {
      report('lib local fail ' + key + ': ' + (e1 && e1.message ? e1.message : e1))
      return loadScript(LIBS_FALLBACK[key]).then(function () { report('lib cdn ok ' + key) })
    }).then(function () { report('lib ok ' + key) })
  }

  function live2dReady() {
    var P = window.PIXI
    return !!(P && P.live2d && P.live2d.Live2DModel)
  }

  function initPixi() {
    if (app) return
    app = new window.PIXI.Application({
      view: canvas,
      backgroundAlpha: 0,
      antialias: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1
    })
    try {
      if (window.PIXI && window.PIXI.settings && window.PIXI.SCALE_MODES) {
        window.PIXI.settings.SCALE_MODE = window.PIXI.SCALE_MODES.LINEAR
      }
    } catch (e) { /* ignore */ }
    app.ticker.add(function (ticker) {
      onFrame(ticker.deltaMS || 16)
    })
    var resize = function () {
      var w = screenEl.clientWidth
      var h = screenEl.clientHeight
      if (w > 0 && h > 0) app.renderer.resize(w, h)
      placeModel()
    }
    if (window.ResizeObserver) {
      try {
        var ro = new ResizeObserver(resize)
        ro.observe(screenEl)
      } catch (e) { window.addEventListener('resize', resize) }
    } else {
      window.addEventListener('resize', resize)
    }
    resize()
  }

  function placeModel() {
    if (!model) return
    try {
      var w = screenEl.clientWidth || 320
      var h = screenEl.clientHeight || 480
      if (model.anchor && model.anchor.set) model.anchor.set(0.5, 0.5)
      model.scale.set(1)
      model.x = 0
      model.y = 0
      var mw = 0
      var mh = 0
      try {
        var b = model.getBounds()
        if (b && b.width > 0 && b.height > 0) {
          mw = b.width
          mh = b.height
        }
      } catch (e) { /* ignore */ }
      if (!(mw > 50 && mw < 5000)) mw = Number(model.width) || Number(model.internalModel && model.internalModel.width) || 600
      if (!(mh > 50 && mh < 5000)) mh = Number(model.height) || Number(model.internalModel && model.internalModel.height) || 900
      // 人物大小固定：不随侧边栏拉伸变化；模型高 108%（头顶略裁特写），
      // 锚点 0.46 使模型底部恰好贴屏幕区下缘——腿部完整可见，不被聊天区遮挡
      var baseW = 480
      var fit = Math.min((baseW * 1.05) / mw, (h * 1.08) / mh)
      var s = Math.max(0.05, Math.min(5.5, fit * (manifestScale || 1) * (modelLayout.scale || 1)))
      model.scale.set(s)
      model.x = w / 2 + (modelLayout.x || 0)
      model.y = h * (typeof modelLayout.yRatio === 'number' ? modelLayout.yRatio : 0.46) + (modelLayout.y || 0)
    } catch (e) { /* ignore */ }
  }

  function loadSavedLayout() {
    try {
      var raw = window.localStorage.getItem('atri.l2d.layout')
      if (!raw) return
      var saved = JSON.parse(raw)
      if (saved && typeof saved === 'object') modelLayout = Object.assign({}, modelLayout, saved)
    } catch (e) { /* ignore */ }
  }

  function setParamValue(id, v) {
    try {
      var core = model && model.internalModel && model.internalModel.coreModel
      if (!core) return
      if (typeof core.setParameterValueById === 'function') core.setParameterValueById(id, v, 1)
      else if (typeof core.setParamFloat === 'function') core.setParamFloat(id, v)
    } catch (e) { /* ignore */ }
  }

  function setFaceParam(id, v) {
    setParamValue(id, v)
  }

  // 动作执行器：播放一个 MOTIONS 时间线（含模型内置动作）
  var activeMotion = { name: 'idle', at: 0, dur: 0, cfg: null }
  function playMotion(name) {
    var cfg2 = MOTIONS[name] || MOTIONS.idle
    activeMotion = { name: name, at: natural.t, dur: cfg2.dur, cfg: cfg2 }
    report('motion: ' + name)
    if (cfg2.modelMotion) {
      tryPlayMotion(cfg2.modelMotion, Math.floor(Math.random() * 2))
    }
  }
  function updateMotion() {
    if (activeMotion.name === 'idle') return
    var m = activeMotion.cfg
    var p = (natural.t - activeMotion.at) / (m.dur || 1)
    if (p >= 1) { activeMotion = { name: 'idle', at: 0, dur: 0, cfg: null }; return }
    var ease = Math.sin(Math.min(1, p) * Math.PI) // 0→1→0
    motionOffset = {
      headX: m.headX * ease,
      headZ: m.headZ * ease,
      bodyX: m.bodyX * ease,
      bodyY: m.bodyY * ease,
    }
  }
  var motionOffset = { headX: 0, headZ: 0, bodyX: 0, bodyY: 0 }

  function setEmotion(emotion, motion) {
    var face = FACE[emotion] || FACE.neutral || {}
    report('emotion set: ' + emotion + (motion && motion !== 'idle' ? ' + ' + motion : ''))
    faceBlend = {
      target: Object.assign({}, face),
      from: Object.assign({}, lastFaceConfig),
      start: Date.now(),
      ms: 260
    }
    // 情绪动作回应：开心/兴奋类点头；惊讶后仰；困倦低头；害羞轻摆
    if (emotion === 'happy' || emotion === 'excited' || emotion === 'elated') {
      gestureBounce = { at: Date.now(), amp: 7, ms: 650 }
    } else if (emotion === 'surprised') {
      gestureBounce = { at: Date.now(), amp: -6, ms: 500 }
    } else if (emotion === 'eyes_closed' || emotion === 'sad' || emotion === 'disappointed') {
      gestureBounce = { at: Date.now(), amp: 3, ms: 800 }
    } else if (emotion === 'blush') {
      gestureBounce = { at: Date.now(), amp: 4, ms: 900 }
    }
    // LLM 动作指令优先；未指定时按情绪自动补一个自然动作
    if (motion && motion !== 'idle') {
      playMotion(motion)
    } else if (emotion === 'happy' || emotion === 'excited') {
      playMotion('nod')
    } else if (emotion === 'elated') {
      playMotion('dance')
    } else if (emotion === 'surprised') {
      playMotion('surprise')
    } else if (emotion === 'question' || emotion === 'thinking') {
      playMotion('think')
    } else if (emotion === 'soft') {
      playMotion('tilt')
    }
  }

  function updateEmotionFace() {
    var k = 1
    if (faceBlend.target) {
      var elapsed = Date.now() - faceBlend.start
      k = Math.min(1, elapsed / (faceBlend.ms || 260))
      var ease = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2
      var t = faceBlend.target
      lastFaceConfig = {
        cheek: lerp(faceBlend.from.cheek || 0, t.cheek || 0, ease),
        eyeSmile: lerp(faceBlend.from.eyeSmile || 0, t.ParamEyeRSmile || 0, ease),
        mouthForm: lerp(faceBlend.from.mouthForm || 0, t.ParamMouthForm || 0, ease),
        browLY: lerp(faceBlend.from.browLY || 0, t.ParamBrowLY || 0, ease),
        browRY: lerp(faceBlend.from.browRY || 0, t.ParamBrowRY || 0, ease),
        pupilX: lerp(faceBlend.from.pupilX || 0, t.ParamEyeBallX || 0, ease),
        pupilY: lerp(faceBlend.from.pupilY || 0, t.ParamEyeBallY || 0, ease),
        eyeLOpen: lerp(faceBlend.from.eyeLOpen === undefined ? 1 : faceBlend.from.eyeLOpen, t.ParamEyeLOpen === undefined ? 1 : t.ParamEyeLOpen, ease),
        eyeROpen: lerp(faceBlend.from.eyeROpen === undefined ? 1 : faceBlend.from.eyeROpen, t.ParamEyeROpen === undefined ? 1 : t.ParamEyeROpen, ease)
      }
      if (k >= 1) faceBlend.target = null
    }
    setFaceParam('ParamCheek', lastFaceConfig.cheek)
    setFaceParam('ParamEyeRSmile', lastFaceConfig.eyeSmile)
    setFaceParam('ParamMouthForm', lastFaceConfig.mouthForm)
    setFaceParam('ParamBrowLY', lastFaceConfig.browLY)
    setFaceParam('ParamBrowRY', lastFaceConfig.browRY)
    setFaceParam('ParamEyeBallX', lastFaceConfig.pupilX)
    setFaceParam('ParamEyeBallY', lastFaceConfig.pupilY)
  }

  function lerp(a, b, k) { return a + (b - a) * k }

  // 音频能量 → 嘴型
  function energyLevel() {
    if (!analyser) return 0
    try {
      var data = new Uint8Array(analyser.fftSize)
      analyser.getByteTimeDomainData(data)
      var sum = 0
      for (var i = 0; i < data.length; i++) {
        var v = (data[i] - 128) / 128
        sum += v * v
      }
      var rms = Math.sqrt(sum / data.length)
      return Math.min(1, rms * 6)
    } catch (e) { return 0 }
  }

  function updateNatural(dtMs) {
    natural.t += dtMs
    // 眨眼（2.5~6s 一次）
    if (natural.blinkState === 'Open' && natural.t - natural.blinkAt > 2500 + Math.random() * 3500) {
      natural.blinkState = 'Closing'
      natural.blinkHold = 0
    }
    if (natural.blinkState === 'Closing') {
      var kc = Math.min(1, natural.blinkHold / 70)
      setFaceParam('ParamEyeLOpen', 1 - kc)
      setFaceParam('ParamEyeROpen', 1 - kc)
      natural.blinkHold += dtMs
      if (natural.blinkHold > 70) { natural.blinkState = 'Closed'; natural.blinkHold = 0 }
    } else if (natural.blinkState === 'Closed') {
      setFaceParam('ParamEyeLOpen', 0)
      setFaceParam('ParamEyeROpen', 0)
      natural.blinkHold += dtMs
      if (natural.blinkHold > 130) {
        natural.blinkState = 'Opening'
        natural.blinkHold = 0
      }
    } else if (natural.blinkState === 'Opening') {
      var ko = Math.min(1, natural.blinkHold / 90)
      setFaceParam('ParamEyeLOpen', ko)
      setFaceParam('ParamEyeROpen', ko)
      natural.blinkHold += dtMs
      if (natural.blinkHold > 90) {
        natural.blinkState = 'Open'
        natural.blinkAt = natural.t
      }
    }
    // 呼吸
    var breath = 0.5 + 0.5 * Math.sin(natural.t / 1000 * (Math.PI * 2) / 4.2)
    setFaceParam('ParamBreath', breath)
    // 视线（偶尔扫视）
    if (natural.t - natural.lookAt > 5000 + Math.random() * 6000) {
      natural.lookAt = natural.t
      natural.lookX = (Math.random() - 0.5) * 0.35
      natural.lookY = (Math.random() - 0.5) * 0.25
    }
    setFaceParam('ParamEyeBallX', (lastFaceConfig.pupilX || 0) + natural.lookX * 0.4)
    setFaceParam('ParamEyeBallY', (lastFaceConfig.pupilY || 0) + natural.lookY * 0.4)
    // 发饰部件摆动（Param4/Param5：轻风 + 说话/兴奋时加大）
    var decoSpeed = speaking ? 5.2 : 2.1
    var decoAmp = speaking ? (moodNow === 'excited' || moodNow === 'elated' ? 22 : 14) : 5
    setFaceParam('Param4', Math.sin(natural.t / 1000 * decoSpeed) * decoAmp + Math.sin(natural.t / 1000 * 1.3) * 4)
    setFaceParam('Param5', Math.cos(natural.t / 1000 * decoSpeed * 0.9 + 0.6) * decoAmp * 0.8 + Math.cos(natural.t / 1000 * 1.7) * 3)
  }

  function updateGesture(dtMs) {
    // 说话时切换动作模式
    if (speaking) {
      if (natural.t - gestureAt > 2600) {
        gestureAt = natural.t
        var p = SPEAK_PATTERNS[Math.floor(Math.random() * SPEAK_PATTERNS.length)]
        var g = GESTURE[moodNow] || GESTURE.neutral || { amp: 1, speed: 1 }
        gesture = { kind: p.name, amp: g.amp, speed: g.speed }
      }
    } else {
      gesture = { kind: 'idle', amp: 0.5, speed: 0.6 }
    }
    var t = natural.t / 1000
    var sp = (gesture.speed || 1)
    var amp = (gesture.amp || 1)
    var headX = Math.sin(t * 1.7 * sp) * 4 * amp
    var headZ = Math.sin(t * 1.1 * sp + 1.3) * 3 * amp
    var bodyX = Math.sin(t * 1.35 * sp + 0.6) * 5 * amp
    var bodyY = Math.sin(t * 0.9 * sp) * 2.5 * amp
    if (speaking) {
      // 说话时活跃的头部动作（幅度随情绪）
      headX += Math.sin(t * 4.6 * sp) * 2.6 * amp
      headZ += Math.sin(t * 3.2 * sp + 0.8) * 1.6 * amp
    }
    // idle 随机小动作叠加（歪头/低头/伸腰/轻摆）
    if (idleAction.type !== '') {
      var ip = (natural.t - idleAction.at) / idleAction.ms
      if (ip >= 1) {
        idleAction = { type: '', at: 0, ms: 0, ampX: 0, ampZ: 0 }
      } else {
        var iease = Math.sin(ip * Math.PI) // 0→1→0 平滑
        headX += idleAction.ampX * iease
        headZ += idleAction.ampZ * iease
        bodyX += idleAction.ampX * 0.5 * iease
      }
    }
    setFaceParam('ParamAngleX', headX)
    setFaceParam('ParamAngleZ', headZ)
    setFaceParam('ParamBodyAngleX', bodyX)
    setFaceParam('ParamBodyAngleY', bodyY)
    // 情绪动作回应（一次性点头/后仰，叠加在自然动作上）
    if (gestureBounce) {
      var bp = (natural.t - gestureBounce.at) / gestureBounce.ms
      if (bp >= 1) {
        gestureBounce = null
      } else {
        var ease = Math.sin(bp * Math.PI)
        setFaceParam('ParamAngleX', headX + gestureBounce.amp * ease)
      }
    }
    // LLM 动作时间线叠加（motionOffset 由 updateMotion 计算）
    if (motionOffset.headX || motionOffset.headZ || motionOffset.bodyX || motionOffset.bodyY) {
      setFaceParam('ParamAngleX', headX + motionOffset.headX)
      setFaceParam('ParamAngleZ', headZ + motionOffset.headZ)
      setFaceParam('ParamBodyAngleX', bodyX + motionOffset.bodyX)
      setFaceParam('ParamBodyAngleY', bodyY + motionOffset.bodyY)
    }
  }

  function updateMouth(dtMs) {
    // 能量 → 嘴型（平滑）
    var target = 0
    if (speaking) {
      if (analyser) {
        var e = energyLevel()
        energySmooth = energySmooth * 0.72 + e * 0.28
        target = Math.min(1, energySmooth * 1.1 + 0.12)
      } else {
        target = mouthValue
      }
    }
    mouthValue = mouthValue + (target - mouthValue) * Math.min(1, dtMs / 80)
    setFaceParam('ParamMouthOpenY', mouthValue)
    setFaceParam('ParamMouthForm', (lastFaceConfig.mouthForm || 0) + mouthValue * 0.3)
  }

  var moodNow = 'neutral'
  function onFrame(dt) {
    if (!model) return
    var dtMs = Math.min(120, dt || 16)
    updateEmotionFace()
    updateNatural(dtMs)
    updateIdleAction()
    updateMotion()
    updateGesture(dtMs)
    updateMouth(dtMs)
  }

  async function loadModelFromManifest() {
    var manifest = await fetch('/atri/manifest', { cache: 'no-store' }).then(function (r) { return r.json() })
    var entry = (manifest && manifest.models && manifest.models[0]) || null
    if (!entry || !entry.url) throw new Error('manifest: no model')
    if (entry.format === 'cubism4') {
      await loadScriptChain('pixi')
      await loadScriptChain('core')
      await loadScriptChain('pldC4')
    } else {
      throw new Error('unsupported format: ' + entry.format)
    }
    var P = window.PIXI
    if (!live2dReady()) throw new Error('live2d runtime unavailable')
    initPixi()
    manifestScale = entry.scale || 1
    if (entry.layout && typeof entry.layout === 'object') {
      modelLayout = Object.assign({}, modelLayout, entry.layout)
    }
    loadSavedLayout()
    modelFormat = entry.format === 'cubism4' ? 'cubism4' : 'cubism2'
    var m = await P.live2d.Live2DModel.from(entry.url, { autoInteract: true })
    model = m
    app.stage.addChild(m)
    placeModel()
    setEmotion('neutral')
    modelReady = true
    report('l2d model loaded: ' + entry.url)
    hideBootWhenReady()
    updateChip('l2d ok', false)
  }

  loadModelFromManifest().catch(function (e) {
    modelReady = true
    hideBootWhenReady()
    updateChip('l2d fail', false)
    report('l2d load fail: ' + (e && e.message ? e.message : e))
    if (placeholderEl) placeholderEl.classList.remove('hidden')
    showErr('Live2D 加载失败：' + (e && e.message ? e.message : e))
  })

  // ---------------- 初始化 ----------------
  loadCustomBg()
  pollQueue()
  window.setInterval(pollQueue, 180)
  window.setInterval(function () {
    // 队列空且不在播放时，尝试补拉
    if (!playing && queue.length === 0) pollQueue()
  }, 1000)
})()
