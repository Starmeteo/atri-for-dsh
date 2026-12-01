// ============================================================
// ATRI for DSH — Client half (v1)
// 功能：海天主题；亚托莉 Live2D 常驻右侧栏（details 列，iframe 面板）；
//   设置页；侧边栏打开按钮；配置与状态轮询。
// ============================================================
// 静态版 client（由 tools/build_static.mjs 生成，勿手改）
import React from 'react'

export const inject = ['timer', 'slots']
export function apply(ctx) {
    const slots = ctx.get('slots')
    if (slots === undefined) return
    const layout = ctx.get('layout')    // ---------------- 静态版桥接（host → fetch；styles → DOM） ----------------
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


    // ---------------- 样式（全部走 DSH 主题 token，与原生设置页外观一致） ----------------
    const removeCss = domCss(
      ".atri-col{display:flex;flex-direction:column;height:100%;min-height:440px;width:100%;background:var(--dsw-alias-bg-base,transparent);border-left:1px solid var(--dsw-alias-border-l1,transparent);overflow:hidden;}" +
      ".atri-frame{flex:1;min-height:300px;width:100%;border:0;display:block;background:transparent;}" +
      ".atri-footer{padding:4px 10px;font-size:10px;color:var(--dsw-alias-label-secondary);border-top:1px solid var(--dsw-alias-border-l1);flex:none;}" +
      ".atri-settings-row{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:10px 4px;border-bottom:1px solid var(--dsw-alias-border-l1);}" +
      ".atri-settings-label{font-weight:600;color:var(--dsw-alias-label-primary);}" +
      ".atri-settings-desc{font-size:12px;color:var(--dsw-alias-label-secondary);margin-top:2px;}" +
      ".atri-settings select,.atri-settings input{border:1px solid var(--dsw-alias-border-l2);border-radius:6px;padding:4px 8px;background:var(--dsw-alias-bg-layer-2,transparent);color:var(--dsw-alias-label-primary);}" +
      ".atri-settings select:focus,.atri-settings input:focus{outline:none;border-color:var(--dsw-alias-brand-primary);}" +
      ".atri-input{flex:1;min-width:0;}" +
      ".atri-sb-btn{border:0;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font-size:12px;padding:6px 10px;border-radius:6px;display:flex;align-items:center;gap:6px;}" +
      ".atri-sb-btn:hover{background:var(--dsw-alias-bg-layer-2);}" +
      ".atri-group-title{margin-top:18px;margin-bottom:4px;font-size:12px;font-weight:700;letter-spacing:1px;color:var(--dsw-alias-brand-primary);text-transform:uppercase;}" +
      ".atri-status-text{font-size:12px;color:var(--dsw-alias-label-secondary);}" +
      ".atri-card{margin:14px 0;padding:12px 14px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);}" +
      ".atri-card-title{font-weight:700;font-size:13px;color:var(--dsw-alias-label-primary);margin-bottom:6px;}" +
      ".atri-card-desc{font-size:12px;color:var(--dsw-alias-label-secondary);line-height:1.6;margin-bottom:8px;}" +
      ".atri-card-status{font-size:12px;color:var(--dsw-alias-state-warn-primary);margin-bottom:10px;}" +
      ".atri-card-warn{color:var(--dsw-alias-state-error-primary);margin-top:-6px;}" +
      ".atri-row-label{font-size:12px;color:var(--dsw-alias-label-primary);white-space:nowrap;min-width:56px;}" +
      ".atri-card-actions{display:flex;gap:8px;}" +
      ".atri-btn-danger{border-color:var(--dsw-alias-state-error-primary)!important;color:var(--dsw-alias-state-error-primary)!important;}" +
      ".atri-settings-btn:disabled{opacity:.5;cursor:not-allowed;}" +
      ".atri-tabs{display:flex;gap:2px;border-bottom:1px solid var(--dsw-alias-border-l1);margin-bottom:14px;flex-wrap:wrap;}" +
      ".atri-tab{padding:7px 14px;border:0;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font-size:12.5px;border-bottom:2px solid transparent;border-radius:6px 6px 0 0;}" +
      ".atri-tab:hover{background:var(--dsw-alias-bg-layer-2);}" +
      ".atri-tab.active{color:var(--dsw-alias-brand-primary);border-bottom-color:var(--dsw-alias-brand-primary);font-weight:600;}"
    )
    ctx.effect(() => removeCss)

    // ---------------- 微 store ----------------
    function createStore(initial) {
      let value = initial
      const subs = []
      return {
        get: () => value,
        set: (next) => {
          if (next === value) return
          value = next
          for (let i = 0; i < subs.length; i++) subs[i]()
        },
        subscribe: (fn) => {
          subs.push(fn)
          return () => {
            const i = subs.indexOf(fn)
            if (i >= 0) subs.splice(i, 1)
          }
        },
      }
    }

    function useStore(store) {
      const [v, setV] = React.useState(store.get())
      React.useEffect(() => store.subscribe(() => setV(store.get())), [])
      return v
    }

    const configStore = createStore(null)
    const statusStore = createStore({ tts: '', queue: 0, cache: 0, error: '', pendingClose: null })
    const gptStore = createStore({ dirOk: false, weightsOk: false, refsOk: false, apiUp: false, pythonOk: false, deploying: false, clearing: false, dir: '', error: '' })

    async function refreshGptStatus() {
      try {
        const r = await hostLocal.call('gptStatus', {})
        if (r && typeof r === 'object') {
          const cur = gptStore.get()
          const next = { dirOk: !!r.dirOk, managed: !!r.managed, weightsOk: !!r.weightsOk, refsOk: !!r.refsOk, apiUp: !!r.apiUp, pythonOk: !!r.pythonOk, deploying: !!r.deploying, clearing: !!r.clearing, dir: r.dir || '', error: r.error || '' }
          const json = JSON.stringify(next)
          if (json !== JSON.stringify(cur)) gptStore.set(next)
        }
      } catch (e) { /* ignore */ }
    }

    let lastConfigJson = ''
    let lastStatusJson = ''
    let lastPendingClose = null

    async function refreshStatus() {
      try {
        const res = await hostLocal.call('getStatus', {})
        if (res && typeof res === 'object') {
          const cfg = res.config || null
          let cfgJson = ''
          try { cfgJson = cfg ? JSON.stringify(cfg) : '' } catch (e) { cfgJson = '' }
          if (cfgJson !== lastConfigJson) {
            lastConfigJson = cfgJson
            configStore.set(cfg)
          }
          const st = { tts: res.tts || '', queue: res.queue || 0, cache: res.cache || 0, error: '', pendingClose: typeof res.pendingClose === 'number' ? res.pendingClose : null }
          const stJson = JSON.stringify(st)
          if (stJson !== lastStatusJson) {
            lastStatusJson = stJson
            statusStore.set(st)
          }
          if (typeof res.pendingClose === 'number' && res.pendingClose !== lastPendingClose) {
            lastPendingClose = res.pendingClose
            try { if (layout) layout.closeDetails() } catch (e) { /* ignore */ }
            hostLocal.call('ackClose', {}).catch(() => {})
          }
          if (typeof res.pendingClose !== 'number') lastPendingClose = null
        }
      } catch (e) {
        const st = { tts: '', queue: 0, cache: 0, error: String(e && e.message ? e.message : e) }
        const stJson = JSON.stringify(st)
        if (stJson !== lastStatusJson) {
          lastStatusJson = stJson
          statusStore.set(st)
        }
      }
    }

    async function patchConfig(patch) {
      try {
        const next = await hostLocal.call('setConfig', patch)
        if (next && typeof next === 'object') configStore.set(next)
        return next
      } catch (e) {
        console.error('[atri] setConfig failed', e)
        return null
      }
    }

    async function rpcSay(text) {
      try { return await hostLocal.call('say', { text }) } catch (e) { return { ok: false } }
    }
    async function rpcClear() {
      try { return await hostLocal.call('clear', {}) } catch (e) { return { ok: false } }
    }
    async function rpcTestChat() {
      try { return await hostLocal.call('testChat', {}) } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) } }
    }
    async function rpcTestTts() {
      try { return await hostLocal.call('testTts', {}) } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) } }
    }
    async function rpcTestGreet() {
      try { return await hostLocal.call('testGreet', {}) } catch (e) { return { ok: false } }
    }
    async function rpcReport(msg) {
      try { await hostLocal.call('clientReport', { msg: String(msg).slice(0, 250) }) } catch (e) { /* ignore */ }
    }

    function openDetailsSafe() {
      if (layout === undefined) return
      try { layout.openDetails() } catch (e) { /* ignore */ }
    }

    rpcReport('client apply start')

    // 面板通过 /atri/poll 接收所需的三个公开配置字段。
    let iframeEl = null

    function notifyOpen() {
      if (!iframeEl || !iframeEl.contentWindow) return
      try { iframeEl.contentWindow.postMessage({ type: 'atri/open' }, '*') } catch (e) { /* iframe 未就绪 */ }
    }

    // ---------------- 轮询根组件（始终渲染 null） ----------------
    function RootPoller() {
      React.useEffect(() => {
        refreshStatus().then(() => rpcReport('rpc getStatus ok'))
        refreshGptStatus()
        const dispose = ctx.interval(refreshStatus, 2000)
        const disposeGpt = ctx.interval(refreshGptStatus, 5000)
        return () => { dispose(); disposeGpt() }
      }, [])
      return null
    }

    // ---------------- 右侧栏 ATRI 列 ----------------
    function AtriColumn() {
      const status = useStore(statusStore)

      React.useEffect(() => {
        rpcReport('column mounted')
        return () => rpcReport('column unmounted')
      }, [])

      return React.createElement('div', { className: 'atri-col' },
        React.createElement('iframe', {
          className: 'atri-frame',
          src: '/atri/panel.html',
          title: 'ATRI Live2D',
          allow: 'microphone; camera; autoplay',
          ref: (el) => { iframeEl = el },
        }),
        React.createElement('div', { className: 'atri-footer' },
          React.createElement('span', null, status.error ? '⚠ host 不可达' : ('● ' + (status.tts || '…') + ' · 队列 ' + status.queue)),
        ),
      )
    }

    // ---------------- 设置页 ----------------
    function Row(props) {
      return React.createElement('div', { className: 'atri-settings-row' },
        React.createElement('div', null,
          React.createElement('div', { className: 'atri-settings-label' }, props.label),
          props.desc ? React.createElement('div', { className: 'atri-settings-desc' }, props.desc) : null,
        ),
        props.control,
      )
    }

    function Check(props) {
      return React.createElement('input', {
        type: 'checkbox',
        checked: !!props.checked,
        onChange: (e) => props.onChange(!!e.target.checked),
      })
    }

    function Select(props) {
      const options = props.options.map((o) => React.createElement('option', { key: o[0], value: o[0] }, o[1]))
      return React.createElement('select', {
        value: props.value,
        onChange: (e) => props.onChange(e.target.value),
      }, options)
    }

    function TextInput(props) {
      return React.createElement('input', {
        type: props.type || 'text',
        value: props.value || '',
        placeholder: props.placeholder || '',
        onChange: (e) => props.onChange(e.target.value),
        className: 'atri-input',
      })
    }

    function SecretSetting({ field, configured, description }) {
      const [draft, setDraft] = React.useState('')
      const [saving, setSaving] = React.useState(false)
      const [notice, setNotice] = React.useState('')
      async function save(value) {
        setSaving(true)
        setNotice('')
        const result = await patchConfig({ [field]: value })
        if (result) {
          setDraft('')
          setNotice(value ? '已保存' : '已清除')
        } else {
          setNotice('保存失败，请重试')
        }
        setSaving(false)
      }
      return Row({
        label: 'API Key',
        desc: (configured ? '已配置。' : '未配置。') + description,
        control: React.createElement('div', { className: 'atri-card-actions' },
          React.createElement('input', {
            type: 'password', className: 'atri-input', value: draft, maxLength: 200,
            autoComplete: 'new-password', 'aria-label': '输入新 API Key', disabled: saving,
            placeholder: configured ? '输入新密钥以替换' : '输入密钥',
            onChange: (e) => { setDraft(e.target.value); setNotice('') },
          }),
          React.createElement('button', { disabled: saving || !draft.trim(), onClick: () => save(draft.trim()) }, '保存'),
          configured && React.createElement('button', { disabled: saving, onClick: () => save('') }, '清除'),
          React.createElement('span', { role: 'status' }, notice),
        ),
      })
    }

    // ---------------- GPT-SoVITS 部署卡片 ----------------
    function GptCard() {
      const gpt = useStore(gptStore)
      const busy = gpt.deploying || gpt.clearing
      const [dirInput, setDirInput] = React.useState('')
      const [importPath, setImportPath] = React.useState('')
      const [importMsg, setImportMsg] = React.useState('')
      const [importing, setImporting] = React.useState(false)
      const [confirmDir, setConfirmDir] = React.useState('')
      const [clearMessage, setClearMessage] = React.useState('')
      const [clearPending, setClearPending] = React.useState(false)
      const dirShown = dirInput.length > 0 ? dirInput : (gpt.dir || '%DSH_HOME%\\atri\\gptsovits')
      let statusLine = ''
      let warnLine = ''
      if (gpt.deploying) statusLine = '⏳ 正在部署（clone + 依赖 + 权重 + 启动，可能需要 20~60 分钟，可在设置页停留等待）…'
      else if (gpt.clearing) statusLine = '🧹 正在清除部署…'
      else if (gpt.apiUp) statusLine = '✅ API 运行中（' + gpt.dir + '）'
      else if (gpt.dirOk && gpt.weightsOk) statusLine = '📦 已部署但 API 未启动（依赖可能未装完，可尝试重新部署）'
      else if (gpt.dirOk) statusLine = '📦 已下载仓库，权重/依赖未就绪'
      else statusLine = '未部署（需要 git + Python + 网络，下载约 2GB）'
      if (!gpt.deploying && !gpt.clearing) {
        if (!gpt.weightsOk) warnLine = '⚠ 缺少权重（*.pth / *.ckpt）'
        if (!gpt.refsOk) warnLine += (warnLine ? '；' : '⚠ ') + '缺少参考音频（refs 无 wav，无法合成）'
      }
      const btn = (label, onClick, danger) => React.createElement('button', {
        className: 'atri-settings-btn' + (danger ? ' atri-btn-danger' : ''),
        disabled: busy,
        onClick,
      }, label)
      const clearDeployment = async () => {
        if (!confirmDir || confirmDir !== gpt.dir) return
        setClearPending(true)
        try {
          const r = await hostLocal.call('clearGptSoVITS', { confirmedDir: confirmDir })
          setClearMessage(r && r.ok ? '部署已清除' : (r && r.error || '清除失败'))
        } catch (e) {
          setClearMessage(String(e && e.message ? e.message : e))
        } finally {
          setClearPending(false)
          setConfirmDir('')
          refreshGptStatus()
        }
      }
      const saveDir = async () => {
        setConfirmDir('')
        setClearMessage('')
        await patchConfig({ gptsovitsDir: dirInput.trim() })
        setDirInput('')
        refreshGptStatus()
      }
      const doImport = async () => {
        const path = importPath.trim()
        if (!path) { setImportMsg('⚠ 请先填写权重文件夹路径'); return }
        setImporting(true)
        setImportMsg('⏳ 正在导入并重启 API…')
        try {
          const r = await hostLocal.call('importGptWeights', { path })
          if (r && r.ok) { setImportMsg('✅ 导入成功，API 重启中（首次加载模型较慢）'); setImportPath('') }
          else setImportMsg('⚠ ' + (r && r.error ? r.error : '导入失败'))
        } catch (e) {
          setImportMsg('⚠ ' + String(e && e.message ? e.message : e))
        }
        setImporting(false)
        refreshGptStatus()
      }
      return React.createElement('div', { className: 'atri-card' },
        React.createElement('div', { className: 'atri-card-title' }, '亚托莉原声（GPT-SoVITS）'),
        React.createElement('div', { className: 'atri-card-desc' }, '训练自游戏原声的专属音色。一键部署到下方设置的目录，部署完成后导入权重并切换 TTS 通道即可启用；想释放空间可随时清除。'),
        React.createElement('div', { className: 'atri-card-status' }, statusLine),
        warnLine ? React.createElement('div', { className: 'atri-card-status atri-card-warn' }, warnLine) : null,
        React.createElement('div', { className: 'atri-card-actions' },
          btn(gpt.deploying ? '部署中…' : (gpt.dirOk ? '重新部署' : '一键部署'), () => { hostLocal.call('deployGptSoVITS', {}).catch(() => {}) }),
          gpt.managed && !clearPending && btn('清除', () => { setClearMessage(''); setConfirmDir(gpt.dir) }, true),
        ),
        !gpt.managed && gpt.dirOk && React.createElement('div', { className: 'atri-card-desc' }, '此目录没有插件部署标记。旧版或手动部署请手动清理。'),
        confirmDir && confirmDir === gpt.dir && React.createElement('div', { className: 'atri-card-status' },
          React.createElement('p', null, '将永久删除此目录及其中的所有文件：' + confirmDir),
          clearPending ? '清除中…' : btn('确认删除', clearDeployment, true),
          !clearPending && btn('取消', () => setConfirmDir('')),
        ),
        clearMessage && React.createElement('div', { className: 'atri-card-status' }, clearMessage),
        React.createElement('div', { className: 'atri-settings-row', style: { marginTop: '10px' } },
          React.createElement('span', { className: 'atri-row-label' }, '部署位置'),
          React.createElement('input', {
            className: 'atri-input',
            type: 'text',
            value: dirShown,
            placeholder: '%DSH_HOME%\\atri\\gptsovits',
            onChange: (e) => setDirInput(e.target.value),
          }),
          React.createElement('button', {
            className: 'atri-settings-btn',
            onClick: saveDir,
          }, '保存位置'),
        ),
        React.createElement('div', { className: 'atri-settings-row', style: { marginTop: '10px' } },
          React.createElement('span', { className: 'atri-row-label' }, '导入权重'),
          React.createElement('input', {
            className: 'atri-input',
            type: 'text',
            value: importPath,
            placeholder: 'D:\\ATRI_GPT-SoVITS（含 *.pth、*.ckpt、参考 wav 的文件夹）',
            onChange: (e) => setImportPath(e.target.value),
          }),
          React.createElement('button', {
            className: 'atri-settings-btn',
            disabled: importing,
            onClick: doImport,
          }, importing ? '导入中…' : '导入'),
        ),
        React.createElement('div', { className: 'atri-card-desc', style: { marginTop: '6px' } },
          '权重需自行获取：' +
          (importMsg || '从 HuggingFace（2DIPW/ATRI_GPT-SoVITS）或你已有的 ATRI_GPT-SoVITS 压缩包解压出文件夹，里面应包含 atri_e25_s5250.pth、atri-e10.ckpt 与参考音频 wav；导入后会自动复制到部署目录并重启 API。'),
        ),
      )
    }

    function AtriSettings() {
      const config = useStore(configStore)
      const status = useStore(statusStore)
      const [tab, setTab] = React.useState('basic')
      if (!config) {
        return React.createElement('div', null,
          React.createElement('div', { className: 'atri-settings-row' }, React.createElement('span', null, status.error ? '⚠ 无法连接 ATRI Host：' + status.error : '正在连接 ATRI Host…')),
        )
      }
      const idleOptions = [[300000, '5 分钟'], [600000, '10 分钟'], [1200000, '20 分钟（默认）'], [1800000, '30 分钟'], [3600000, '60 分钟']]
      const pickIdle = (v) => idleOptions.find((o) => o[0] === v) ? v : 1200000
      const TABS = [
        ['basic', '基本开关'],
        ['chat', 'AI 聊天'],
        ['voice', '语音合成'],
        ['gpt', '亚托莉原声'],
        ['pace', '互动节奏'],
      ]
      const tabBar = React.createElement('div', { className: 'atri-tabs' },
        TABS.map(([id, label]) => React.createElement('button', {
          key: id,
          className: 'atri-tab' + (tab === id ? ' active' : ''),
          onClick: () => setTab(id),
        }, label)),
      )
      let content = null
      if (tab === 'basic') {
        content = React.createElement('div', null,
          Row({ label: '语音朗读', desc: '亚托莉用日语语音朗读', control: Check({ checked: config.voiceOn !== false, onChange: (v) => patchConfig({ voiceOn: v }) }) }),
          Row({ label: 'AI 聊天', desc: '面板里直接与亚托莉对话（日语语音 + 中文文字，带长期记忆）', control: Check({ checked: config.chatOn !== false, onChange: (v) => patchConfig({ chatOn: v }) }) }),
          Row({ label: '空闲搭话', desc: '长时间不互动时，亚托莉会先开口找你说话', control: Check({ checked: config.idleChatOn !== false, onChange: (v) => patchConfig({ idleChatOn: v }) }) }),
          Row({ label: '亚托莉人格注入', desc: '让 Agent 以亚托莉口吻回答，作用于所有会话', control: Check({ checked: config.personaOn === true, onChange: (v) => patchConfig({ personaOn: v }) }) }),
        )
      } else if (tab === 'chat') {
        content = React.createElement('div', null,
          Row({ label: 'API 地址', desc: '填写与密钥对应的 OpenAI 兼容服务地址', control: TextInput({ value: config.chatBaseUrl, placeholder: 'https://api.deepseek.com/v1', onChange: (v) => patchConfig({ chatBaseUrl: v }) }) }),
          Row({ label: '模型名', control: TextInput({ value: config.chatModel, placeholder: 'deepseek-chat', onChange: (v) => patchConfig({ chatModel: v }) }) }),
          React.createElement(SecretSetting, { key: 'chatApiKey', field: 'chatApiKey', configured: config.hasChatApiKey, description: '清除密钥后使用 DSH 默认模型。' }),
        )
      } else if (tab === 'voice') {
        content = React.createElement('div', null,
          Row({ label: 'TTS 通道', desc: 'Edge TTS 开箱即用；GPT-SoVITS 见「亚托莉原声」页', control: Select({ value: config.provider, options: [['edge', 'Edge TTS（默认，云端日语，开箱即用）'], ['gptsovits', 'GPT-SoVITS（亚托莉专属音色）'], ['browser', '浏览器日语语音（需系统语音包）']], onChange: (v) => patchConfig({ provider: v }) }) }),
          Row({ label: 'Edge 音色', desc: 'Edge TTS 通道的日语声线', control: Select({ value: config.edgeVoice, options: [['ja-JP-NanamiNeural', 'Nanami（女声，默认）'], ['ja-JP-AoiNeural', 'Aoi（女声）'], ['ja-JP-MayuNeural', 'Mayu（女声）'], ['ja-JP-ShioriNeural', 'Shiori（女声）'], ['ja-JP-KeitaNeural', 'Keita（男声）']], onChange: (v) => patchConfig({ edgeVoice: v }) }) }),
          Row({ label: '语速', control: Select({ value: config.edgeRate || '+0%', options: [['-20%', '-20%'], ['-10%', '-10%'], ['+0%', '+0%（默认）'], ['+10%', '+10%'], ['+20%', '+20%']], onChange: (v) => patchConfig({ edgeRate: v }) }) }),
          Row({ label: '音调', control: Select({ value: config.edgePitch || '+0Hz', options: [['-20Hz', '-20Hz'], ['-10Hz', '-10Hz'], ['+0Hz', '+0Hz（默认）'], ['+10Hz', '+10Hz'], ['+20Hz', '+20Hz']], onChange: (v) => patchConfig({ edgePitch: v }) }) }),
        )
      } else if (tab === 'gpt') {
        content = React.createElement('div', null,
          React.createElement(GptCard),
          Row({ label: 'API 地址', desc: 'GPT-SoVITS api_v2 服务地址', control: TextInput({ value: config.gptsovitsUrl, placeholder: 'http://127.0.0.1:9880', onChange: (v) => patchConfig({ gptsovitsUrl: v }) }) }),
          React.createElement(SecretSetting, { key: 'gptsovitsApiKey', field: 'gptsovitsApiKey', configured: config.hasGptsovitsApiKey, description: '服务启用鉴权时填写。' }),
          Row({ label: '参考音频路径', desc: '服务端可访问的 wav 路径（留空自动探测）', control: TextInput({ value: config.refAudio, placeholder: '…/refs/参考音频.wav', onChange: (v) => patchConfig({ refAudio: v }) }) }),
          Row({ label: '参考音频文本', desc: '该 wav 对应的日文原文', control: TextInput({ value: config.promptText, placeholder: 'わたしはやはりポンコツです。…', onChange: (v) => patchConfig({ promptText: v }) }) }),
          Row({ label: '文本语言', control: Select({ value: config.textLang, options: [['ja', '日文 (ja)'], ['zh', '中文 (zh)'], ['en', '英文 (en)'], ['auto', '自动 (auto)']], onChange: (v) => patchConfig({ textLang: v }) }) }),
          Row({ label: '参考音频语言', control: Select({ value: config.promptLang, options: [['ja', '日文 (ja)'], ['zh', '中文 (zh)'], ['en', '英文 (en)']], onChange: (v) => patchConfig({ promptLang: v }) }) }),
          Row({ label: '语速', control: Select({ value: String(config.speedFactor || 1.0), options: [['0.7', '0.7（慢）'], ['0.85', '0.85'], ['1.0', '1.0（默认）'], ['1.15', '1.15'], ['1.3', '1.3（快）']], onChange: (v) => patchConfig({ speedFactor: Number(v) }) }) }),
          Row({ label: '采样参数', control: React.createElement('span', null,
            React.createElement('span', null, 'top_k '),
            React.createElement('input', { className: 'atri-input', type: 'number', min: 1, max: 20, value: config.topK || 5, style: { width: '52px' }, onChange: (e) => patchConfig({ topK: Number(e.target.value) }) }),
            React.createElement('span', null, ' top_p '),
            React.createElement('input', { className: 'atri-input', type: 'number', min: 0, max: 1, step: 0.05, value: config.topP || 1.0, style: { width: '52px' }, onChange: (e) => patchConfig({ topP: Number(e.target.value) }) }),
            React.createElement('span', null, ' temp '),
            React.createElement('input', { className: 'atri-input', type: 'number', min: 0, max: 2, step: 0.1, value: config.temperature || 0.8, style: { width: '52px' }, onChange: (e) => patchConfig({ temperature: Number(e.target.value) }) }),
          ) }),
        )
      } else {
        content = React.createElement('div', null,
          Row({ label: '空闲多久开口', desc: '亚托莉在面板里主动搭话的间隔', control: Select({ value: pickIdle(config.idleChatMs), options: idleOptions, onChange: (v) => patchConfig({ idleChatMs: Number(v) }) }) }),
          React.createElement('div', { className: 'atri-settings-row', style: { marginTop: '10px' } },
            React.createElement('span', { className: 'atri-status-text' },
              status.error ? '⚠ host 不可达'
                : ('● ' + (status.tts || '…') + ' · 队列 ' + status.queue + ' · 缓存 ' + status.cache),
            ),
          ),
        )
      }
      return React.createElement('div', null,
        tabBar,
        content,
      )
    }

    // ---------------- 侧边栏常驻入口 ----------------
    function SidebarToggle(props) {
      const wide = !!(props && props.wide)
      return React.createElement('div', null,
        React.createElement(RootPoller),
        React.createElement('button', {
          className: 'atri-sb-btn',
          title: '打开亚托莉右侧栏',
          onClick: () => { notifyOpen(); if (layout) layout.openDetails() },
        }, wide ? 'ATRI' : 'A'),
      )
    }

    // ---------------- 槽位注册 ----------------
    slots.inject('details', () => slots.register(
      { name: 'details', priority: -1 },
      () => React.createElement(AtriColumn),
    ))

    slots.inject('sidebar.footer.action', () => slots.register(
      { name: 'sidebar.footer.action', id: 'atri', order: 50, label: 'ATRI' },
      (props) => React.createElement(SidebarToggle, props),
    ))

    slots.inject('settings.section', () => slots.register(
      { name: 'settings.section', id: 'atri', order: 90, label: 'ATRI' },
      () => React.createElement('div', null,
        React.createElement('h2', null, 'ATRI'),
        React.createElement(AtriSettings),
      ),
    ))

    // 默认打开右侧栏（多重保障：立即 + 延迟重试 + 连接重置后重试）
    openDetailsSafe()
    rpcReport('openDetails called (immediate)')
    ctx.timeout(() => {
      openDetailsSafe()
      rpcReport('openDetails retry (2s)')
    }, 2000)
    ctx.on('connection/reset', () => {
      rpcReport('connection/reset -> openDetails')
      openDetailsSafe()
    })
}