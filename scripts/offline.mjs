// Bundle a file:// version with no server, extension or internet dependency.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { extname } from 'node:path'

const types = {
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.json': 'application/json',
  '.bin': 'application/octet-stream',
}
function dataUrl(path) {
  const type = types[extname(path)]
  if (!type) throw Error(`Unknown resource type: ${path}`)
  return `data:${type};base64,${readFileSync('dist' + path).toString('base64')}`
}
const files = {}
function collect(folder) {
  for (const entry of readdirSync('dist' + folder, { withFileTypes: true })) {
    const path = folder + '/' + entry.name
    if (entry.isDirectory()) collect(path)
    else files[path] = dataUrl(path)
  }
}
collect('/data')
let html = readFileSync('dist/index.html', 'utf8')
const script = html.match(/<script [^>]*src="(\/assets\/[^" ]+\.js)"[^>]*><\/script>/)
const css = html.match(/<link [^>]*href="(\/assets\/[^" ]+\.css)"[^>]*>/)
if (!script || !css) throw Error('Expected a single JS and CSS entry point')
const code = readFileSync('dist' + script[1], 'utf8').replace(/<\/script/gi, '<\\/script')
html = html
  .replaceAll('/peak.svg', dataUrl('/peak.svg'))
  .replace('/data/inset.png', files['/data/inset.png'])
delete files['/data/inset.png']
html = html.replace(css[0], () => `<style>${readFileSync('dist' + css[1], 'utf8')}</style>`)
html = html.replace(
  script[0],
  () => `<script type="module">window.atlasFiles=${JSON.stringify(files)};\n${code}</script>`,
)
writeFileSync('dist/中国三维地形图-离线版.html', html)
console.log('离线版已生成：dist/中国三维地形图-离线版.html')
