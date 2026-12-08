// Bundles the extension into dist/ with a stable ID (manifest "key" from .local/ext-key.pem).
import { build } from 'esbuild'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const ext = JSON.parse(readFileSync('.local/ext.json', 'utf8'))
const config = { ...ext, key: undefined, pdsUrl: 'http://localhost:2583', plcUrl: 'http://localhost:2582' }
mkdirSync('dist', { recursive: true })
await build({
  entryPoints: ['extension/offscreen.js', 'extension/background.js'], bundle: true, format: 'esm',
  outdir: 'dist', target: 'chrome120', define: { __CONFIG__: JSON.stringify(config) }, metafile: true,
}).then((r) => {
  for (const [f, o] of Object.entries(r.metafile.outputs)) console.log(f, `${(o.bytes / 1024).toFixed(1)} KiB`)
})
copyFileSync('extension/offscreen.html', 'dist/offscreen.html')
writeFileSync('dist/manifest.json', JSON.stringify({
  manifest_version: 3, name: 'atproto-vault OAuth spike', version: '0.0.1', key: ext.key,
  background: { service_worker: 'background.js', type: 'module' },
  permissions: ['identity', 'offscreen'],
  host_permissions: ['http://localhost:2582/*', 'http://localhost:2583/*'],
}, null, 2))
console.log('extension id', ext.extId)
