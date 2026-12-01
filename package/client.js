window.__ModuleLoader__.load({ id: "atri-for-dsh", factory: (require) => { var module = { exports: {} }; var exports = module.exports;
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// package/client.mjs
var client_exports = {};
__export(client_exports, {
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(client_exports);
var import_react = __toESM(require("react"), 1);
var inject = ["timer", "slots"];
function apply(ctx) {
  const slots = ctx.get("slots");
  if (slots === void 0) return;
  const layout = ctx.get("layout");
  const hostLocal = {
    call: async (m, args) => {
      const readOnly = m === "getStatus" || m === "gptStatus";
      const options = readOnly ? {} : {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(args || {})
      };
      const res = await fetch("/atri/rpc?m=" + encodeURIComponent(m), { ...options, cache: "no-store" });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "ATRI RPC failed");
      return result;
    }
  };
  function domCss(css) {
    const st = document.createElement("style");
    st.textContent = css;
    document.head.appendChild(st);
    return () => {
      try {
        st.remove();
      } catch (e) {
      }
    };
  }
  const removeCss = domCss(
    ".atri-col{display:flex;flex-direction:column;height:100%;min-height:440px;width:100%;background:var(--dsw-alias-bg-base,transparent);border-left:1px solid var(--dsw-alias-border-l1,transparent);overflow:hidden;}.atri-frame{flex:1;min-height:300px;width:100%;border:0;display:block;background:transparent;}.atri-footer{padding:4px 10px;font-size:10px;color:var(--dsw-alias-label-secondary);border-top:1px solid var(--dsw-alias-border-l1);flex:none;}.atri-settings-row{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:10px 4px;border-bottom:1px solid var(--dsw-alias-border-l1);}.atri-settings-label{font-weight:600;color:var(--dsw-alias-label-primary);}.atri-settings-desc{font-size:12px;color:var(--dsw-alias-label-secondary);margin-top:2px;}.atri-settings select,.atri-settings input{border:1px solid var(--dsw-alias-border-l2);border-radius:6px;padding:4px 8px;background:var(--dsw-alias-bg-layer-2,transparent);color:var(--dsw-alias-label-primary);}.atri-settings select:focus,.atri-settings input:focus{outline:none;border-color:var(--dsw-alias-brand-primary);}.atri-input{flex:1;min-width:0;}.atri-sb-btn{border:0;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font-size:12px;padding:6px 10px;border-radius:6px;display:flex;align-items:center;gap:6px;}.atri-sb-btn:hover{background:var(--dsw-alias-bg-layer-2);}.atri-group-title{margin-top:18px;margin-bottom:4px;font-size:12px;font-weight:700;letter-spacing:1px;color:var(--dsw-alias-brand-primary);text-transform:uppercase;}.atri-status-text{font-size:12px;color:var(--dsw-alias-label-secondary);}.atri-card{margin:14px 0;padding:12px 14px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);}.atri-card-title{font-weight:700;font-size:13px;color:var(--dsw-alias-label-primary);margin-bottom:6px;}.atri-card-desc{font-size:12px;color:var(--dsw-alias-label-secondary);line-height:1.6;margin-bottom:8px;}.atri-card-status{font-size:12px;color:var(--dsw-alias-state-warn-primary);margin-bottom:10px;}.atri-card-warn{color:var(--dsw-alias-state-error-primary);margin-top:-6px;}.atri-row-label{font-size:12px;color:var(--dsw-alias-label-primary);white-space:nowrap;min-width:56px;}.atri-card-actions{display:flex;gap:8px;}.atri-btn-danger{border-color:var(--dsw-alias-state-error-primary)!important;color:var(--dsw-alias-state-error-primary)!important;}.atri-settings-btn:disabled{opacity:.5;cursor:not-allowed;}.atri-tabs{display:flex;gap:2px;border-bottom:1px solid var(--dsw-alias-border-l1);margin-bottom:14px;flex-wrap:wrap;}.atri-tab{padding:7px 14px;border:0;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font-size:12.5px;border-bottom:2px solid transparent;border-radius:6px 6px 0 0;}.atri-tab:hover{background:var(--dsw-alias-bg-layer-2);}.atri-tab.active{color:var(--dsw-alias-brand-primary);border-bottom-color:var(--dsw-alias-brand-primary);font-weight:600;}"
  );
  ctx.effect(() => removeCss);
  function createStore(initial) {
    let value = initial;
    const subs = [];
    return {
      get: () => value,
      set: (next) => {
        if (next === value) return;
        value = next;
        for (let i = 0; i < subs.length; i++) subs[i]();
      },
      subscribe: (fn) => {
        subs.push(fn);
        return () => {
          const i = subs.indexOf(fn);
          if (i >= 0) subs.splice(i, 1);
        };
      }
    };
  }
  function useStore(store) {
    const [v, setV] = import_react.default.useState(store.get());
    import_react.default.useEffect(() => store.subscribe(() => setV(store.get())), []);
    return v;
  }
  const configStore = createStore(null);
  const statusStore = createStore({ tts: "", queue: 0, cache: 0, error: "", pendingClose: null });
  const gptStore = createStore({ dirOk: false, weightsOk: false, refsOk: false, apiUp: false, pythonOk: false, deploying: false, clearing: false, dir: "", error: "" });
  async function refreshGptStatus() {
    try {
      const r = await hostLocal.call("gptStatus", {});
      if (r && typeof r === "object") {
        const cur = gptStore.get();
        const next = { dirOk: !!r.dirOk, managed: !!r.managed, weightsOk: !!r.weightsOk, refsOk: !!r.refsOk, apiUp: !!r.apiUp, pythonOk: !!r.pythonOk, deploying: !!r.deploying, clearing: !!r.clearing, dir: r.dir || "", error: r.error || "" };
        const json = JSON.stringify(next);
        if (json !== JSON.stringify(cur)) gptStore.set(next);
      }
    } catch (e) {
    }
  }
  let lastConfigJson = "";
  let lastStatusJson = "";
  let lastPendingClose = null;
  async function refreshStatus() {
    try {
      const res = await hostLocal.call("getStatus", {});
      if (res && typeof res === "object") {
        const cfg = res.config || null;
        let cfgJson = "";
        try {
          cfgJson = cfg ? JSON.stringify(cfg) : "";
        } catch (e) {
          cfgJson = "";
        }
        if (cfgJson !== lastConfigJson) {
          lastConfigJson = cfgJson;
          configStore.set(cfg);
        }
        const st = { tts: res.tts || "", queue: res.queue || 0, cache: res.cache || 0, error: "", pendingClose: typeof res.pendingClose === "number" ? res.pendingClose : null };
        const stJson = JSON.stringify(st);
        if (stJson !== lastStatusJson) {
          lastStatusJson = stJson;
          statusStore.set(st);
        }
        if (typeof res.pendingClose === "number" && res.pendingClose !== lastPendingClose) {
          lastPendingClose = res.pendingClose;
          try {
            if (layout) layout.closeDetails();
          } catch (e) {
          }
          hostLocal.call("ackClose", {}).catch(() => {
          });
        }
        if (typeof res.pendingClose !== "number") lastPendingClose = null;
      }
    } catch (e) {
      const st = { tts: "", queue: 0, cache: 0, error: String(e && e.message ? e.message : e) };
      const stJson = JSON.stringify(st);
      if (stJson !== lastStatusJson) {
        lastStatusJson = stJson;
        statusStore.set(st);
      }
    }
  }
  async function patchConfig(patch) {
    try {
      const next = await hostLocal.call("setConfig", patch);
      if (next && typeof next === "object") configStore.set(next);
      return next;
    } catch (e) {
      console.error("[atri] setConfig failed", e);
      return null;
    }
  }
  async function rpcSay(text) {
    try {
      return await hostLocal.call("say", { text });
    } catch (e) {
      return { ok: false };
    }
  }
  async function rpcClear() {
    try {
      return await hostLocal.call("clear", {});
    } catch (e) {
      return { ok: false };
    }
  }
  async function rpcTestChat() {
    try {
      return await hostLocal.call("testChat", {});
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  }
  async function rpcTestTts() {
    try {
      return await hostLocal.call("testTts", {});
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  }
  async function rpcTestGreet() {
    try {
      return await hostLocal.call("testGreet", {});
    } catch (e) {
      return { ok: false };
    }
  }
  async function rpcReport(msg) {
    try {
      await hostLocal.call("clientReport", { msg: String(msg).slice(0, 250) });
    } catch (e) {
    }
  }
  function openDetailsSafe() {
    if (layout === void 0) return;
    try {
      layout.openDetails();
    } catch (e) {
    }
  }
  rpcReport("client apply start");
  let iframeEl = null;
  function notifyOpen() {
    if (!iframeEl || !iframeEl.contentWindow) return;
    try {
      iframeEl.contentWindow.postMessage({ type: "atri/open" }, "*");
    } catch (e) {
    }
  }
  function RootPoller() {
    import_react.default.useEffect(() => {
      refreshStatus().then(() => rpcReport("rpc getStatus ok"));
      refreshGptStatus();
      const dispose = ctx.interval(refreshStatus, 2e3);
      const disposeGpt = ctx.interval(refreshGptStatus, 5e3);
      return () => {
        dispose();
        disposeGpt();
      };
    }, []);
    return null;
  }
  function AtriColumn() {
    const status = useStore(statusStore);
    import_react.default.useEffect(() => {
      rpcReport("column mounted");
      return () => rpcReport("column unmounted");
    }, []);
    return import_react.default.createElement(
      "div",
      { className: "atri-col" },
      import_react.default.createElement("iframe", {
        className: "atri-frame",
        src: "/atri/panel.html",
        title: "ATRI Live2D",
        allow: "microphone; camera; autoplay",
        ref: (el) => {
          iframeEl = el;
        }
      }),
      import_react.default.createElement(
        "div",
        { className: "atri-footer" },
        import_react.default.createElement("span", null, status.error ? "\u26A0 host \u4E0D\u53EF\u8FBE" : "\u25CF " + (status.tts || "\u2026") + " \xB7 \u961F\u5217 " + status.queue)
      )
    );
  }
  function Row(props) {
    return import_react.default.createElement(
      "div",
      { className: "atri-settings-row" },
      import_react.default.createElement(
        "div",
        null,
        import_react.default.createElement("div", { className: "atri-settings-label" }, props.label),
        props.desc ? import_react.default.createElement("div", { className: "atri-settings-desc" }, props.desc) : null
      ),
      props.control
    );
  }
  function Check(props) {
    return import_react.default.createElement("input", {
      type: "checkbox",
      checked: !!props.checked,
      onChange: (e) => props.onChange(!!e.target.checked)
    });
  }
  function Select(props) {
    const options = props.options.map((o) => import_react.default.createElement("option", { key: o[0], value: o[0] }, o[1]));
    return import_react.default.createElement("select", {
      value: props.value,
      onChange: (e) => props.onChange(e.target.value)
    }, options);
  }
  function TextInput(props) {
    return import_react.default.createElement("input", {
      type: props.type || "text",
      value: props.value || "",
      placeholder: props.placeholder || "",
      onChange: (e) => props.onChange(e.target.value),
      className: "atri-input"
    });
  }
  function SecretSetting({ field, configured, description }) {
    const [draft, setDraft] = import_react.default.useState("");
    const [saving, setSaving] = import_react.default.useState(false);
    const [notice, setNotice] = import_react.default.useState("");
    async function save(value) {
      setSaving(true);
      setNotice("");
      const result = await patchConfig({ [field]: value });
      if (result) {
        setDraft("");
        setNotice(value ? "\u5DF2\u4FDD\u5B58" : "\u5DF2\u6E05\u9664");
      } else {
        setNotice("\u4FDD\u5B58\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5");
      }
      setSaving(false);
    }
    return Row({
      label: "API Key",
      desc: (configured ? "\u5DF2\u914D\u7F6E\u3002" : "\u672A\u914D\u7F6E\u3002") + description,
      control: import_react.default.createElement(
        "div",
        { className: "atri-card-actions" },
        import_react.default.createElement("input", {
          type: "password",
          className: "atri-input",
          value: draft,
          maxLength: 200,
          autoComplete: "new-password",
          "aria-label": "\u8F93\u5165\u65B0 API Key",
          disabled: saving,
          placeholder: configured ? "\u8F93\u5165\u65B0\u5BC6\u94A5\u4EE5\u66FF\u6362" : "\u8F93\u5165\u5BC6\u94A5",
          onChange: (e) => {
            setDraft(e.target.value);
            setNotice("");
          }
        }),
        import_react.default.createElement("button", { disabled: saving || !draft.trim(), onClick: () => save(draft.trim()) }, "\u4FDD\u5B58"),
        configured && import_react.default.createElement("button", { disabled: saving, onClick: () => save("") }, "\u6E05\u9664"),
        import_react.default.createElement("span", { role: "status" }, notice)
      )
    });
  }
  function GptCard() {
    const gpt = useStore(gptStore);
    const busy = gpt.deploying || gpt.clearing;
    const [dirInput, setDirInput] = import_react.default.useState("");
    const [importPath, setImportPath] = import_react.default.useState("");
    const [importMsg, setImportMsg] = import_react.default.useState("");
    const [importing, setImporting] = import_react.default.useState(false);
    const [confirmDir, setConfirmDir] = import_react.default.useState("");
    const [clearMessage, setClearMessage] = import_react.default.useState("");
    const [clearPending, setClearPending] = import_react.default.useState(false);
    const dirShown = dirInput.length > 0 ? dirInput : gpt.dir || "%DSH_HOME%\\atri\\gptsovits";
    let statusLine = "";
    let warnLine = "";
    if (gpt.deploying) statusLine = "\u23F3 \u6B63\u5728\u90E8\u7F72\uFF08clone + \u4F9D\u8D56 + \u6743\u91CD + \u542F\u52A8\uFF0C\u53EF\u80FD\u9700\u8981 20~60 \u5206\u949F\uFF0C\u53EF\u5728\u8BBE\u7F6E\u9875\u505C\u7559\u7B49\u5F85\uFF09\u2026";
    else if (gpt.clearing) statusLine = "\u{1F9F9} \u6B63\u5728\u6E05\u9664\u90E8\u7F72\u2026";
    else if (gpt.apiUp) statusLine = "\u2705 API \u8FD0\u884C\u4E2D\uFF08" + gpt.dir + "\uFF09";
    else if (gpt.dirOk && gpt.weightsOk) statusLine = "\u{1F4E6} \u5DF2\u90E8\u7F72\u4F46 API \u672A\u542F\u52A8\uFF08\u4F9D\u8D56\u53EF\u80FD\u672A\u88C5\u5B8C\uFF0C\u53EF\u5C1D\u8BD5\u91CD\u65B0\u90E8\u7F72\uFF09";
    else if (gpt.dirOk) statusLine = "\u{1F4E6} \u5DF2\u4E0B\u8F7D\u4ED3\u5E93\uFF0C\u6743\u91CD/\u4F9D\u8D56\u672A\u5C31\u7EEA";
    else statusLine = "\u672A\u90E8\u7F72\uFF08\u9700\u8981 git + Python + \u7F51\u7EDC\uFF0C\u4E0B\u8F7D\u7EA6 2GB\uFF09";
    if (!gpt.deploying && !gpt.clearing) {
      if (!gpt.weightsOk) warnLine = "\u26A0 \u7F3A\u5C11\u6743\u91CD\uFF08*.pth / *.ckpt\uFF09";
      if (!gpt.refsOk) warnLine += (warnLine ? "\uFF1B" : "\u26A0 ") + "\u7F3A\u5C11\u53C2\u8003\u97F3\u9891\uFF08refs \u65E0 wav\uFF0C\u65E0\u6CD5\u5408\u6210\uFF09";
    }
    const btn = (label, onClick, danger) => import_react.default.createElement("button", {
      className: "atri-settings-btn" + (danger ? " atri-btn-danger" : ""),
      disabled: busy,
      onClick
    }, label);
    const clearDeployment = async () => {
      if (!confirmDir || confirmDir !== gpt.dir) return;
      setClearPending(true);
      try {
        const r = await hostLocal.call("clearGptSoVITS", { confirmedDir: confirmDir });
        setClearMessage(r && r.ok ? "\u90E8\u7F72\u5DF2\u6E05\u9664" : r && r.error || "\u6E05\u9664\u5931\u8D25");
      } catch (e) {
        setClearMessage(String(e && e.message ? e.message : e));
      } finally {
        setClearPending(false);
        setConfirmDir("");
        refreshGptStatus();
      }
    };
    const saveDir = async () => {
      setConfirmDir("");
      setClearMessage("");
      await patchConfig({ gptsovitsDir: dirInput.trim() });
      setDirInput("");
      refreshGptStatus();
    };
    const doImport = async () => {
      const path = importPath.trim();
      if (!path) {
        setImportMsg("\u26A0 \u8BF7\u5148\u586B\u5199\u6743\u91CD\u6587\u4EF6\u5939\u8DEF\u5F84");
        return;
      }
      setImporting(true);
      setImportMsg("\u23F3 \u6B63\u5728\u5BFC\u5165\u5E76\u91CD\u542F API\u2026");
      try {
        const r = await hostLocal.call("importGptWeights", { path });
        if (r && r.ok) {
          setImportMsg("\u2705 \u5BFC\u5165\u6210\u529F\uFF0CAPI \u91CD\u542F\u4E2D\uFF08\u9996\u6B21\u52A0\u8F7D\u6A21\u578B\u8F83\u6162\uFF09");
          setImportPath("");
        } else setImportMsg("\u26A0 " + (r && r.error ? r.error : "\u5BFC\u5165\u5931\u8D25"));
      } catch (e) {
        setImportMsg("\u26A0 " + String(e && e.message ? e.message : e));
      }
      setImporting(false);
      refreshGptStatus();
    };
    return import_react.default.createElement(
      "div",
      { className: "atri-card" },
      import_react.default.createElement("div", { className: "atri-card-title" }, "\u4E9A\u6258\u8389\u539F\u58F0\uFF08GPT-SoVITS\uFF09"),
      import_react.default.createElement("div", { className: "atri-card-desc" }, "\u8BAD\u7EC3\u81EA\u6E38\u620F\u539F\u58F0\u7684\u4E13\u5C5E\u97F3\u8272\u3002\u4E00\u952E\u90E8\u7F72\u5230\u4E0B\u65B9\u8BBE\u7F6E\u7684\u76EE\u5F55\uFF0C\u90E8\u7F72\u5B8C\u6210\u540E\u5BFC\u5165\u6743\u91CD\u5E76\u5207\u6362 TTS \u901A\u9053\u5373\u53EF\u542F\u7528\uFF1B\u60F3\u91CA\u653E\u7A7A\u95F4\u53EF\u968F\u65F6\u6E05\u9664\u3002"),
      import_react.default.createElement("div", { className: "atri-card-status" }, statusLine),
      warnLine ? import_react.default.createElement("div", { className: "atri-card-status atri-card-warn" }, warnLine) : null,
      import_react.default.createElement(
        "div",
        { className: "atri-card-actions" },
        btn(gpt.deploying ? "\u90E8\u7F72\u4E2D\u2026" : gpt.dirOk ? "\u91CD\u65B0\u90E8\u7F72" : "\u4E00\u952E\u90E8\u7F72", () => {
          hostLocal.call("deployGptSoVITS", {}).catch(() => {
          });
        }),
        gpt.managed && !clearPending && btn("\u6E05\u9664", () => {
          setClearMessage("");
          setConfirmDir(gpt.dir);
        }, true)
      ),
      !gpt.managed && gpt.dirOk && import_react.default.createElement("div", { className: "atri-card-desc" }, "\u6B64\u76EE\u5F55\u6CA1\u6709\u63D2\u4EF6\u90E8\u7F72\u6807\u8BB0\u3002\u65E7\u7248\u6216\u624B\u52A8\u90E8\u7F72\u8BF7\u624B\u52A8\u6E05\u7406\u3002"),
      confirmDir && confirmDir === gpt.dir && import_react.default.createElement(
        "div",
        { className: "atri-card-status" },
        import_react.default.createElement("p", null, "\u5C06\u6C38\u4E45\u5220\u9664\u6B64\u76EE\u5F55\u53CA\u5176\u4E2D\u7684\u6240\u6709\u6587\u4EF6\uFF1A" + confirmDir),
        clearPending ? "\u6E05\u9664\u4E2D\u2026" : btn("\u786E\u8BA4\u5220\u9664", clearDeployment, true),
        !clearPending && btn("\u53D6\u6D88", () => setConfirmDir(""))
      ),
      clearMessage && import_react.default.createElement("div", { className: "atri-card-status" }, clearMessage),
      import_react.default.createElement(
        "div",
        { className: "atri-settings-row", style: { marginTop: "10px" } },
        import_react.default.createElement("span", { className: "atri-row-label" }, "\u90E8\u7F72\u4F4D\u7F6E"),
        import_react.default.createElement("input", {
          className: "atri-input",
          type: "text",
          value: dirShown,
          placeholder: "%DSH_HOME%\\atri\\gptsovits",
          onChange: (e) => setDirInput(e.target.value)
        }),
        import_react.default.createElement("button", {
          className: "atri-settings-btn",
          onClick: saveDir
        }, "\u4FDD\u5B58\u4F4D\u7F6E")
      ),
      import_react.default.createElement(
        "div",
        { className: "atri-settings-row", style: { marginTop: "10px" } },
        import_react.default.createElement("span", { className: "atri-row-label" }, "\u5BFC\u5165\u6743\u91CD"),
        import_react.default.createElement("input", {
          className: "atri-input",
          type: "text",
          value: importPath,
          placeholder: "D:\\ATRI_GPT-SoVITS\uFF08\u542B *.pth\u3001*.ckpt\u3001\u53C2\u8003 wav \u7684\u6587\u4EF6\u5939\uFF09",
          onChange: (e) => setImportPath(e.target.value)
        }),
        import_react.default.createElement("button", {
          className: "atri-settings-btn",
          disabled: importing,
          onClick: doImport
        }, importing ? "\u5BFC\u5165\u4E2D\u2026" : "\u5BFC\u5165")
      ),
      import_react.default.createElement(
        "div",
        { className: "atri-card-desc", style: { marginTop: "6px" } },
        "\u6743\u91CD\u9700\u81EA\u884C\u83B7\u53D6\uFF1A" + (importMsg || "\u4ECE HuggingFace\uFF082DIPW/ATRI_GPT-SoVITS\uFF09\u6216\u4F60\u5DF2\u6709\u7684 ATRI_GPT-SoVITS \u538B\u7F29\u5305\u89E3\u538B\u51FA\u6587\u4EF6\u5939\uFF0C\u91CC\u9762\u5E94\u5305\u542B atri_e25_s5250.pth\u3001atri-e10.ckpt \u4E0E\u53C2\u8003\u97F3\u9891 wav\uFF1B\u5BFC\u5165\u540E\u4F1A\u81EA\u52A8\u590D\u5236\u5230\u90E8\u7F72\u76EE\u5F55\u5E76\u91CD\u542F API\u3002")
      )
    );
  }
  function AtriSettings() {
    const config = useStore(configStore);
    const status = useStore(statusStore);
    const [tab, setTab] = import_react.default.useState("basic");
    if (!config) {
      return import_react.default.createElement(
        "div",
        null,
        import_react.default.createElement("div", { className: "atri-settings-row" }, import_react.default.createElement("span", null, status.error ? "\u26A0 \u65E0\u6CD5\u8FDE\u63A5 ATRI Host\uFF1A" + status.error : "\u6B63\u5728\u8FDE\u63A5 ATRI Host\u2026"))
      );
    }
    const idleOptions = [[3e5, "5 \u5206\u949F"], [6e5, "10 \u5206\u949F"], [12e5, "20 \u5206\u949F\uFF08\u9ED8\u8BA4\uFF09"], [18e5, "30 \u5206\u949F"], [36e5, "60 \u5206\u949F"]];
    const pickIdle = (v) => idleOptions.find((o) => o[0] === v) ? v : 12e5;
    const TABS = [
      ["basic", "\u57FA\u672C\u5F00\u5173"],
      ["chat", "AI \u804A\u5929"],
      ["voice", "\u8BED\u97F3\u5408\u6210"],
      ["gpt", "\u4E9A\u6258\u8389\u539F\u58F0"],
      ["pace", "\u4E92\u52A8\u8282\u594F"]
    ];
    const tabBar = import_react.default.createElement(
      "div",
      { className: "atri-tabs" },
      TABS.map(([id, label]) => import_react.default.createElement("button", {
        key: id,
        className: "atri-tab" + (tab === id ? " active" : ""),
        onClick: () => setTab(id)
      }, label))
    );
    let content = null;
    if (tab === "basic") {
      content = import_react.default.createElement(
        "div",
        null,
        Row({ label: "\u8BED\u97F3\u6717\u8BFB", desc: "\u4E9A\u6258\u8389\u7528\u65E5\u8BED\u8BED\u97F3\u6717\u8BFB", control: Check({ checked: config.voiceOn !== false, onChange: (v) => patchConfig({ voiceOn: v }) }) }),
        Row({ label: "AI \u804A\u5929", desc: "\u9762\u677F\u91CC\u76F4\u63A5\u4E0E\u4E9A\u6258\u8389\u5BF9\u8BDD\uFF08\u65E5\u8BED\u8BED\u97F3 + \u4E2D\u6587\u6587\u5B57\uFF0C\u5E26\u957F\u671F\u8BB0\u5FC6\uFF09", control: Check({ checked: config.chatOn !== false, onChange: (v) => patchConfig({ chatOn: v }) }) }),
        Row({ label: "\u7A7A\u95F2\u642D\u8BDD", desc: "\u957F\u65F6\u95F4\u4E0D\u4E92\u52A8\u65F6\uFF0C\u4E9A\u6258\u8389\u4F1A\u5148\u5F00\u53E3\u627E\u4F60\u8BF4\u8BDD", control: Check({ checked: config.idleChatOn !== false, onChange: (v) => patchConfig({ idleChatOn: v }) }) }),
        Row({ label: "\u4E9A\u6258\u8389\u4EBA\u683C\u6CE8\u5165", desc: "\u8BA9 Agent \u4EE5\u4E9A\u6258\u8389\u53E3\u543B\u56DE\u7B54\uFF0C\u4F5C\u7528\u4E8E\u6240\u6709\u4F1A\u8BDD", control: Check({ checked: config.personaOn === true, onChange: (v) => patchConfig({ personaOn: v }) }) })
      );
    } else if (tab === "chat") {
      content = import_react.default.createElement(
        "div",
        null,
        Row({ label: "API \u5730\u5740", desc: "\u586B\u5199\u4E0E\u5BC6\u94A5\u5BF9\u5E94\u7684 OpenAI \u517C\u5BB9\u670D\u52A1\u5730\u5740", control: TextInput({ value: config.chatBaseUrl, placeholder: "https://api.deepseek.com/v1", onChange: (v) => patchConfig({ chatBaseUrl: v }) }) }),
        Row({ label: "\u6A21\u578B\u540D", control: TextInput({ value: config.chatModel, placeholder: "deepseek-chat", onChange: (v) => patchConfig({ chatModel: v }) }) }),
        import_react.default.createElement(SecretSetting, { key: "chatApiKey", field: "chatApiKey", configured: config.hasChatApiKey, description: "\u6E05\u9664\u5BC6\u94A5\u540E\u4F7F\u7528 DSH \u9ED8\u8BA4\u6A21\u578B\u3002" })
      );
    } else if (tab === "voice") {
      content = import_react.default.createElement(
        "div",
        null,
        Row({ label: "TTS \u901A\u9053", desc: "Edge TTS \u5F00\u7BB1\u5373\u7528\uFF1BGPT-SoVITS \u89C1\u300C\u4E9A\u6258\u8389\u539F\u58F0\u300D\u9875", control: Select({ value: config.provider, options: [["edge", "Edge TTS\uFF08\u9ED8\u8BA4\uFF0C\u4E91\u7AEF\u65E5\u8BED\uFF0C\u5F00\u7BB1\u5373\u7528\uFF09"], ["gptsovits", "GPT-SoVITS\uFF08\u4E9A\u6258\u8389\u4E13\u5C5E\u97F3\u8272\uFF09"], ["browser", "\u6D4F\u89C8\u5668\u65E5\u8BED\u8BED\u97F3\uFF08\u9700\u7CFB\u7EDF\u8BED\u97F3\u5305\uFF09"]], onChange: (v) => patchConfig({ provider: v }) }) }),
        Row({ label: "Edge \u97F3\u8272", desc: "Edge TTS \u901A\u9053\u7684\u65E5\u8BED\u58F0\u7EBF", control: Select({ value: config.edgeVoice, options: [["ja-JP-NanamiNeural", "Nanami\uFF08\u5973\u58F0\uFF0C\u9ED8\u8BA4\uFF09"], ["ja-JP-AoiNeural", "Aoi\uFF08\u5973\u58F0\uFF09"], ["ja-JP-MayuNeural", "Mayu\uFF08\u5973\u58F0\uFF09"], ["ja-JP-ShioriNeural", "Shiori\uFF08\u5973\u58F0\uFF09"], ["ja-JP-KeitaNeural", "Keita\uFF08\u7537\u58F0\uFF09"]], onChange: (v) => patchConfig({ edgeVoice: v }) }) }),
        Row({ label: "\u8BED\u901F", control: Select({ value: config.edgeRate || "+0%", options: [["-20%", "-20%"], ["-10%", "-10%"], ["+0%", "+0%\uFF08\u9ED8\u8BA4\uFF09"], ["+10%", "+10%"], ["+20%", "+20%"]], onChange: (v) => patchConfig({ edgeRate: v }) }) }),
        Row({ label: "\u97F3\u8C03", control: Select({ value: config.edgePitch || "+0Hz", options: [["-20Hz", "-20Hz"], ["-10Hz", "-10Hz"], ["+0Hz", "+0Hz\uFF08\u9ED8\u8BA4\uFF09"], ["+10Hz", "+10Hz"], ["+20Hz", "+20Hz"]], onChange: (v) => patchConfig({ edgePitch: v }) }) })
      );
    } else if (tab === "gpt") {
      content = import_react.default.createElement(
        "div",
        null,
        import_react.default.createElement(GptCard),
        Row({ label: "API \u5730\u5740", desc: "GPT-SoVITS api_v2 \u670D\u52A1\u5730\u5740", control: TextInput({ value: config.gptsovitsUrl, placeholder: "http://127.0.0.1:9880", onChange: (v) => patchConfig({ gptsovitsUrl: v }) }) }),
        import_react.default.createElement(SecretSetting, { key: "gptsovitsApiKey", field: "gptsovitsApiKey", configured: config.hasGptsovitsApiKey, description: "\u670D\u52A1\u542F\u7528\u9274\u6743\u65F6\u586B\u5199\u3002" }),
        Row({ label: "\u53C2\u8003\u97F3\u9891\u8DEF\u5F84", desc: "\u670D\u52A1\u7AEF\u53EF\u8BBF\u95EE\u7684 wav \u8DEF\u5F84\uFF08\u7559\u7A7A\u81EA\u52A8\u63A2\u6D4B\uFF09", control: TextInput({ value: config.refAudio, placeholder: "\u2026/refs/\u53C2\u8003\u97F3\u9891.wav", onChange: (v) => patchConfig({ refAudio: v }) }) }),
        Row({ label: "\u53C2\u8003\u97F3\u9891\u6587\u672C", desc: "\u8BE5 wav \u5BF9\u5E94\u7684\u65E5\u6587\u539F\u6587", control: TextInput({ value: config.promptText, placeholder: "\u308F\u305F\u3057\u306F\u3084\u306F\u308A\u30DD\u30F3\u30B3\u30C4\u3067\u3059\u3002\u2026", onChange: (v) => patchConfig({ promptText: v }) }) }),
        Row({ label: "\u6587\u672C\u8BED\u8A00", control: Select({ value: config.textLang, options: [["ja", "\u65E5\u6587 (ja)"], ["zh", "\u4E2D\u6587 (zh)"], ["en", "\u82F1\u6587 (en)"], ["auto", "\u81EA\u52A8 (auto)"]], onChange: (v) => patchConfig({ textLang: v }) }) }),
        Row({ label: "\u53C2\u8003\u97F3\u9891\u8BED\u8A00", control: Select({ value: config.promptLang, options: [["ja", "\u65E5\u6587 (ja)"], ["zh", "\u4E2D\u6587 (zh)"], ["en", "\u82F1\u6587 (en)"]], onChange: (v) => patchConfig({ promptLang: v }) }) }),
        Row({ label: "\u8BED\u901F", control: Select({ value: String(config.speedFactor || 1), options: [["0.7", "0.7\uFF08\u6162\uFF09"], ["0.85", "0.85"], ["1.0", "1.0\uFF08\u9ED8\u8BA4\uFF09"], ["1.15", "1.15"], ["1.3", "1.3\uFF08\u5FEB\uFF09"]], onChange: (v) => patchConfig({ speedFactor: Number(v) }) }) }),
        Row({ label: "\u91C7\u6837\u53C2\u6570", control: import_react.default.createElement(
          "span",
          null,
          import_react.default.createElement("span", null, "top_k "),
          import_react.default.createElement("input", { className: "atri-input", type: "number", min: 1, max: 20, value: config.topK || 5, style: { width: "52px" }, onChange: (e) => patchConfig({ topK: Number(e.target.value) }) }),
          import_react.default.createElement("span", null, " top_p "),
          import_react.default.createElement("input", { className: "atri-input", type: "number", min: 0, max: 1, step: 0.05, value: config.topP || 1, style: { width: "52px" }, onChange: (e) => patchConfig({ topP: Number(e.target.value) }) }),
          import_react.default.createElement("span", null, " temp "),
          import_react.default.createElement("input", { className: "atri-input", type: "number", min: 0, max: 2, step: 0.1, value: config.temperature || 0.8, style: { width: "52px" }, onChange: (e) => patchConfig({ temperature: Number(e.target.value) }) })
        ) })
      );
    } else {
      content = import_react.default.createElement(
        "div",
        null,
        Row({ label: "\u7A7A\u95F2\u591A\u4E45\u5F00\u53E3", desc: "\u4E9A\u6258\u8389\u5728\u9762\u677F\u91CC\u4E3B\u52A8\u642D\u8BDD\u7684\u95F4\u9694", control: Select({ value: pickIdle(config.idleChatMs), options: idleOptions, onChange: (v) => patchConfig({ idleChatMs: Number(v) }) }) }),
        import_react.default.createElement(
          "div",
          { className: "atri-settings-row", style: { marginTop: "10px" } },
          import_react.default.createElement(
            "span",
            { className: "atri-status-text" },
            status.error ? "\u26A0 host \u4E0D\u53EF\u8FBE" : "\u25CF " + (status.tts || "\u2026") + " \xB7 \u961F\u5217 " + status.queue + " \xB7 \u7F13\u5B58 " + status.cache
          )
        )
      );
    }
    return import_react.default.createElement(
      "div",
      null,
      tabBar,
      content
    );
  }
  function SidebarToggle(props) {
    const wide = !!(props && props.wide);
    return import_react.default.createElement(
      "div",
      null,
      import_react.default.createElement(RootPoller),
      import_react.default.createElement("button", {
        className: "atri-sb-btn",
        title: "\u6253\u5F00\u4E9A\u6258\u8389\u53F3\u4FA7\u680F",
        onClick: () => {
          notifyOpen();
          if (layout) layout.openDetails();
        }
      }, wide ? "ATRI" : "A")
    );
  }
  slots.inject("details", () => slots.register(
    { name: "details", priority: -1 },
    () => import_react.default.createElement(AtriColumn)
  ));
  slots.inject("sidebar.footer.action", () => slots.register(
    { name: "sidebar.footer.action", id: "atri", order: 50, label: "ATRI" },
    (props) => import_react.default.createElement(SidebarToggle, props)
  ));
  slots.inject("settings.section", () => slots.register(
    { name: "settings.section", id: "atri", order: 90, label: "ATRI" },
    () => import_react.default.createElement(
      "div",
      null,
      import_react.default.createElement("h2", null, "ATRI"),
      import_react.default.createElement(AtriSettings)
    )
  ));
  openDetailsSafe();
  rpcReport("openDetails called (immediate)");
  ctx.timeout(() => {
    openDetailsSafe();
    rpcReport("openDetails retry (2s)");
  }, 2e3);
  ctx.on("connection/reset", () => {
    rpcReport("connection/reset -> openDetails");
    openDetailsSafe();
  });
}
return module.exports; } });
