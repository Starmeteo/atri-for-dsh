# ATRI for DSH — 插件源码

```
src/host.js     Host 半体（GPT-SoVITS TTS / 记忆 / 主动搭话 / /atri 路由 / RPC）
src/client.js   Client 半体（右侧栏面板 / 设置页 / 海天主题）
web/            面板（panel.html/css/js + emotion.js + vendor Live2D 库）
```

- `node ../tools/build_static.mjs` 生成 `package/host.mjs` + `client.mjs`（静态安装包）。
- `src/host.js` 与 `src/client.js` 同时可作动态 Cordis 插件在会话内热加载（受限环境自动降级）。
