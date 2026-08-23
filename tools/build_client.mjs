// 打包静态客户端 bundle：CJS + react 外部化 + __ModuleLoader__.load 注册包装
// 用法: node tools/build_client.mjs（需先跑 build_static.mjs 生成 package/client.mjs）
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const ID = 'atri-for-dsh'

const req = createRequire(join(ROOT, 'package.json'))
let esbuild
try {
  esbuild = req('esbuild')
} catch (e) {
  console.error('未找到 esbuild：请在项目根运行 `npm install --no-save esbuild` 后重试')
  process.exit(1)
}

await esbuild.build({
  entryPoints: [join(ROOT, 'package/client.mjs')],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  external: ['react'],
  outfile: join(ROOT, 'package/client.js'),
  banner: {
    js: `window.__ModuleLoader__.load({ id: ${JSON.stringify(ID)}, factory: (require) => { var module = { exports: {} }; var exports = module.exports;`,
  },
  footer: { js: 'return module.exports; } });' },
  logLevel: 'warning',
})
console.log('build_client ok -> package/client.js')
