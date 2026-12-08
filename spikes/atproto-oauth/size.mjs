// Compares minified + gzipped bundle sizes of the client-side OAuth/XRPC stacks.
import { build } from 'esbuild'
import { gzipSync } from 'node:zlib'
for (const name of ['atcute', 'atcute-browser', 'atproto-browser', 'atproto-browser-lex']) {
  try {
    const r = await build({ entryPoints: [`size/${name}.js`], bundle: true, minify: true, format: 'esm', write: false, platform: 'browser', target: 'chrome120', logLevel: 'silent' })
    const b = r.outputFiles[0].contents
    console.log(name.padEnd(22), `${(b.length / 1024).toFixed(0)} KiB min`, `${(gzipSync(b).length / 1024).toFixed(0)} KiB gzip`)
  } catch (e) { console.log(name, 'FAILED', e.message.split('\n')[0]) }
}
