// Installs the packed package in a small app per framework, starts its dev server and opens it in Chromium.
// Usage: node test/frameworks/run.ts [names]   PULSEWHARF_TGZ=<file> skips packing.
import { execFile, execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { type Browser, chromium } from 'playwright'
import { type App, apps } from './apps.ts'

const AT_ONCE = 3
const run = promisify(execFile)
let installs: Promise<unknown> = Promise.resolve()
const root = resolve(import.meta.dirname, '../..')

const freePort = () =>
  new Promise<number>((done) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number }
      server.close(() => done(port))
    })
  })

async function check(browser: Browser, name: string, app: App, tgz: string, home: string) {
  const dir = join(home, name)
  const manifest = JSON.stringify({ name: `test-${name}`, private: true, type: 'module', dependencies: { ...app.deps, pulsewharf: `file:${tgz}` } })
  for (const [file, text] of Object.entries({ ...app.files, 'package.json': manifest })) {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), text)
  }
  // One at a time: many installs at once make the registry drop connections.
  const install = installs.then(() => run('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error', '--fetch-retries=5'], { cwd: dir, maxBuffer: 1e8 }))
  installs = install.catch(() => {})
  await install

  const port = await freePort()
  let log = ''
  const [command, ...args] = app.dev.replace('$PORT', String(port)).split(' ')
  // Its own process group, so the workers of the dev server stop too.
  const server = spawn(join(dir, 'node_modules/.bin', command), args, { cwd: dir, detached: true, env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1', ASTRO_TELEMETRY_DISABLED: '1', NG_CLI_ANALYTICS: 'false', CI: '1' } })
  for (const stream of [server.stdout, server.stderr]) stream.on('data', (d) => { log += d })
  const context = await browser.newContext()
  try {
    const url = `http://127.0.0.1:${port}/`
    const deadline = Date.now() + 90_000
    while (!(await fetch(url).then((r) => r.ok, () => false))) {
      if (Date.now() > deadline || server.exitCode !== null) throw new Error('The dev server did not answer')
      await new Promise((r) => setTimeout(r, 300))
    }
    const page = await context.newPage()
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(url)
    await page.getByRole('heading', { name: 'Hello' }).waitFor()
    await page.locator('pulse-wharf').waitFor({ state: 'attached', timeout: 30_000 })
    // The first visit can make a dev server bundle the package and reload the page; the second one is stable.
    await page.waitForTimeout(1500)
    errors.length = 0
    await page.reload()
    await page.locator('pulse-wharf [data-key="launcher"]').click()
    await page.locator('pulse-wharf [data-key="tab-Vitals"]').click()
    await page.locator('pulse-wharf').getByText('LCP').first().waitFor()
    if ((await page.locator('pulse-wharf').count()) !== 1) throw new Error('The widget was added more than once')
    if (app.hook) {
      const commits = await page.evaluate(() => (globalThis as unknown as { __PULSEWHARF_REACT__?: { read(): { commits: number } } }).__PULSEWHARF_REACT__?.read().commits ?? 0)
      if (!commits) throw new Error('The React hook saw no render')
    }
    if (errors.length) throw new Error(`Page errors: ${errors.join('; ')}`)
  } catch (e) {
    throw new Error(`${(e as Error).message}\n${log.slice(-3000)}`)
  } finally {
    await context.close()
    try {
      if (server.pid) process.kill(-server.pid, 'SIGTERM')
    } catch {
      // It already stopped.
    }
  }
}

const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(apps)
const unknown = names.filter((n) => !apps[n])
if (unknown.length) throw new Error(`Unknown: ${unknown.join(', ')}. Known: ${Object.keys(apps).join(', ')}`)

// Left in the system's temporary folder, so a failed app can be opened.
const home = mkdtempSync(join(tmpdir(), 'pulsewharf-frameworks-'))
console.log(`Apps: ${home}`)
const pack = () => {
  const out = execFileSync('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', home], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  return join(home, JSON.parse(out)[0].filename)
}
const tgz = process.env.PULSEWHARF_TGZ ? resolve(process.env.PULSEWHARF_TGZ) : pack()
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL })
const queue = [...names]
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    for (let name = queue.shift(); name; name = queue.shift()) {
      const start = Date.now()
      try {
        await check(browser, name, apps[name], tgz, home)
        console.log(`ok    ${name} (${Math.round((Date.now() - start) / 1000)} s)`)
      } catch (e) {
        process.exitCode = 1
        console.log(`FAIL  ${name}: ${(e as Error).message}`)
      }
    }
  }),
)
await browser.close()
