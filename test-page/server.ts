// Pages with known problems, to check that the widget names the right cause. "/fast" has none.
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { deflateSync, crc32 } from 'node:zlib'
import { build } from 'esbuild'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { App } from './react-app.ts'

const port = Number(process.env.PORT ?? 4173)

async function bundle(entry: string, minify: boolean) {
  const { outputFiles } = await build({ entryPoints: [new URL(entry, import.meta.url).pathname], bundle: true, minify, sourcemap: true, write: false, outdir: '/', define: { 'process.env.NODE_ENV': '"development"' } })
  return { code: outputFiles.find((f) => f.path.endsWith('.js'))!.text, map: outputFiles.find((f) => f.path.endsWith('.map'))!.text }
}
const interact = await bundle('./interact.ts', true)
const react = await bundle('./react-client.ts', false)

function png(width: number, height: number) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const head = Buffer.alloc(4)
    head.writeUInt32BE(data.length)
    const tail = Buffer.alloc(4)
    tail.writeUInt32BE(crc32(body))
    return Buffer.concat([head, body, tail])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2], 8)
  // Noise in part of each row keeps the file heavy (about 1 MB).
  const raw = Buffer.alloc(height * (1 + width * 3), 120)
  let seed = 1
  for (let y = 0; y < height; y++) {
    const row = y * (1 + width * 3)
    raw[row] = 0
    for (let x = 1; x < width; x++) {
      seed = (seed * 48271) % 2147483647
      raw[row + x] = seed & 255
    }
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

const hero = png(1600, 900)
const widget = '<script src="/pulsewharf.js" data-auto></script>'
const slow = `<!doctype html><meta charset="utf-8"><title>Slow page</title><link rel="icon" href="data:,"><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="/slow.css"><script src="/slow.js"></script>
<h1>Slow page</h1><img src="/hero.png" loading="lazy" style="width:400px;height:225px" alt="noise">${widget}`
const fast = `<!doctype html><meta charset="utf-8"><title>Fast test page</title><link rel="icon" href="data:,"><meta name="viewport" content="width=device-width">
<h1>Fast page</h1><p>Nothing here should be reported as a problem.</p>${widget}`
  .replace('<!doctype html>', '<!doctype html><html lang="en">')
  .replace('</title>', `</title><meta name="description" content="A small page with no known problems, used to catch false alarms."><link rel="canonical" href="http://localhost:${port}/fast"><meta property="og:title" content="Fast page"><meta property="og:description" content="No problems"><meta property="og:image" content="http://localhost:${port}/hero.png">`)

// SEO problems: no language, description or canonical, an image without alt, and a title set by JavaScript.
const interactPage = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="icon" href="data:,">
<div id="top"></div><h2>Interactions</h2><p>This paragraph is pushed down twice.</p><button id="slow">Slow</button><button id="format">Format</button><div id="box">Box</div><div style="height:600px;background:#eef">Tall block that moves</div><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
<script>document.title = 'Title from JavaScript'</script><script src="/interact.js"></script>${widget}`
const reactPage = () => `<!doctype html><html lang="en"><meta charset="utf-8"><title>React page</title><link rel="icon" href="data:,"><meta name="viewport" content="width=device-width">
<div id="root">${renderToString(createElement(App))}</div><script src="/react-client.js"></script>${widget}`

const late = `<!doctype html><meta charset="utf-8"><title>Late content</title><link rel="icon" href="data:,">
<script>addEventListener('load',()=>setTimeout(()=>document.body.insertAdjacentHTML('afterbegin','<p>Content that arrives late.</p>'),3000))</script><body>${widget}`
// Network, error, accessibility and memory problems, each on purpose.
const problems = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Problems page</title><link rel="icon" href="data:,"><meta name="viewport" content="width=device-width, maximum-scale=1">
<script src="/react-hook.js"></script><style>.pale{color:#aaa}.icon{width:30px;height:30px}</style>
<h1>Problems</h1><h3>Skipped level</h3><p class="pale">Pale text one</p><p class="pale">Pale text two</p><p style="color:#111;background:#fff">Readable text</p><p class="pale" style="background:linear-gradient(#fff,#000)">On a gradient</p>
<button class="icon" id="nameless"><svg width="10" height="10"></svg></button> <button aria-label="Named" class="icon"></button><input type="text"><label>Named <input type="text"></label><div role="button" id="fake">Fake button</div>
<button id="open">Open</button> <button id="close">Close</button> <button id="tidy">Tidy</button> <button id="go">Next page</button><div id="place"></div><img src="http://localhost:1/blocked.png" alt="">
<script>
const get = (path) => fetch(path).then((r) => r.text())
get('/api/user?token=secret').then(() => get('/api/account')).then(() => get('/api/orders')); get('/api/rates'); get('/api/rates'); get('/api/missing')
setTimeout(() => { throw new TypeError('price is undefined') }, 100); Promise.reject(new Error('save failed'))
const kept = [], place = document.querySelector('#place')
document.querySelector('#open').onclick = () => { place.innerHTML = '<ul>' + '<li>row</li>'.repeat(20) + '</ul>'; kept.push(place.firstChild); addEventListener('resize', () => kept.length) }
document.querySelector('#close').onclick = () => { place.innerHTML = '' }
document.querySelector('#tidy').onclick = () => { place.innerHTML = '<p>tidy</p>'; place.innerHTML = '' }
// Client-side page changes that never remove their dialog.
document.querySelector('#go').onclick = () => { history.pushState(null, '', location.pathname === '/problems' ? '/problems/2' : '/problems'); if (location.pathname === '/problems') document.body.insertAdjacentHTML('beforeend', '<div>old dialog</div>') }
</script>${widget}`
// Every tag, heading, link and media problem that the SEO page lists. SECRET must never reach a report.
const content = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Content &lt;img src=x onerror=alert(1)&gt; page</title><meta name="viewport" content="width=device-width">
<meta name="description" content="Tags, headings, links and media with known problems, to check what the SEO page lists."><meta name="description" content="A second description."><link rel="canonical" href="http://localhost:${port}/content">
<link rel="icon" href="data:image/gif;base64,R0lGODlhAQABAAAAACw=" sizes="16x16"><link rel="apple-touch-icon" href="/hero.png?token=SECRET"><meta name="theme-color" content="#0a7"><meta name="csrf-token" content="SECRET"><meta name="author" content="Test">
<link rel="alternate" hreflang="en-UK" href="/content?key=SECRET"><link rel="alternate" hreflang="fr" href="http://localhost:${port}/fr/content">
<meta property="og:title" content="Shared title"><meta property="og:description" content="Shared description"><meta property="og:image" content="/hero.png?sig[a]=SECRET"><meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Article"},{"@type":"BreadcrumbList"}]}</script><script type="application/ld+json">{broken</script></head>
<body><h1>Content</h1><h2>Section</h2><h4>Skipped level</h4><h2 class="gap"></h2><h2 style="display:none">Hidden</h2><h1>Second h1</h1>
<p><a href="/fast?token=SECRET">Fast page</a> <a href="https://example.com/a?token=SECRET" target="_blank" rel="nofollow">Other site</a> <a href="#">Top</a> <a href="#t=SECRET">Fragment</a> <a href="">Empty</a> <a href="javascript:void(0)">Menu</a> <a href="/fast">Read more</a> <a href="/fast"><svg width="20" height="20"></svg></a> <a href="mailto:a@example.com">Mail</a></p>
<img src="/hero.png?sig[a]=SECRET" style="width:200px;height:112px" alt="Noise"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="20" height="20"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="20" height="20" alt="">
<iframe src="/api/rates" width="200" height="60"></iframe><video width="200" height="60" preload="none"></video><p>${Array.from({ length: 120 }, (_, i) => `<a href="/fast#${i}">Item ${i}</a>`).join(' ')}</p>${widget}`
const json = (delay: number): [number, string, () => string] => [delay, 'application/json', () => '{"ok":true}']
const routes: Record<string, [delay: number, type: string, body: () => string | Buffer]> = {
  '/': [900, 'text/html', () => slow],
  '/fast': [0, 'text/html', () => fast],
  '/interact': [0, 'text/html', () => interactPage],
  '/interact.js': [0, 'text/javascript', () => interact.code],
  '/interact.js.map': [0, 'application/json', () => interact.map],
  '/react': [0, 'text/html', reactPage],
  '/react-client.js': [0, 'text/javascript', () => react.code],
  '/react-client.js.map': [0, 'application/json', () => react.map],
  // Nothing to paint until long after load, like a client-rendered app.
  '/late': [0, 'text/html', () => late],
  '/problems': [0, 'text/html', () => problems],
  '/content': [0, 'text/html', () => content],
  '/api/user': json(150),
  '/api/account': json(150),
  '/api/orders': json(700),
  '/api/rates': json(100),
  '/react-hook.js': [0, 'text/javascript', () => readFileSync(new URL('../dist/react-hook.min.js', import.meta.url))],
  '/sitemap.xml': [0, 'application/xml', () => `<urlset>${['fast', 'problems', 'gone'].map((p) => `<url><loc>http://localhost:${port}/${p}</loc></url>`).join('')}</urlset>`],
  '/slow.css': [1200, 'text/css', () => 'body{font-family:system-ui;margin:32px}'],
  // A blocking script that also keeps the main thread busy.
  '/slow.js': [700, 'text/javascript', () => 'const end=performance.now()+600;while(performance.now()<end){}'],
  '/hero.png': [1500, 'image/png', () => hero],
  '/pulsewharf.js': [0, 'text/javascript', () => readFileSync(new URL('../dist/pulsewharf.min.js', import.meta.url))],
}

createServer((req, res) => {
  const route = routes[new URL(req.url ?? '/', 'http://localhost').pathname]
  if (!route) return void res.writeHead(404).end()
  const [delay, type, body] = route
  setTimeout(() => res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', 'server-timing': `app;dur=${delay}` }).end(body()), delay)
}).listen(port, '127.0.0.1', () => console.log(['', 'fast', 'late', 'interact', 'react', 'problems', 'content'].map((p) => `http://localhost:${port}/${p}`).join('\n')))
