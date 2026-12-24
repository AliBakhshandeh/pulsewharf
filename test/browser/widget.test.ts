// The built widget and command line against the pages in test-page/. Run `npm run build` first.
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'
import { type Browser, chromium, firefox, type Page, webkit } from 'playwright'

const root = resolve(import.meta.dirname, '../..')
const engines = { chromium, firefox, webkit }
const names = (process.env.BROWSERS?.split(',') ?? Object.keys(engines)) as (keyof typeof engines)[]

let base = ''
let server: ReturnType<typeof spawn>
before(async () => {
  const port = await new Promise<number>((done) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const address = probe.address() as { port: number }
      probe.close(() => done(address.port))
    })
  })
  base = `http://localhost:${port}`
  server = spawn(process.execPath, ['test-page/server.ts'], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] })
  await new Promise((ready) => server.stdout?.once('data', ready))
})
after(() => server.kill())

const key = (page: Page, name: string) => page.locator(`pulse-wharf [data-key="${name}"]`)
const body = (page: Page) => page.locator('pulse-wharf .body').innerText()

async function open(browser: Browser, path: string, settle: number) {
  const page = await (await browser.newContext({ viewport: { width: 1000, height: 900 } })).newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(base + path)
  await page.waitForTimeout(settle)
  await key(page, 'launcher').click()
  return { page, errors }
}

for (const name of names) {
  test(`${name}: a good page has nothing to fix, and settings are kept`, async () => {
    const browser = await engines[name].launch()
    try {
      const { page, errors } = await open(browser, '/fast', 2500)
      await key(page, 'tab-Issues').click()
      assert.match(await body(page), /Nothing to fix here/)
      await key(page, 'back').click()
      for (const tab of ['Vitals', 'Timeline', 'Performance', 'Network', 'Errors', 'Accessibility', 'SEO', 'Memory']) {
        await key(page, `tab-${tab}`).click()
        assert.ok((await body(page)).trim(), `${tab} is empty`)
        await key(page, 'back').click()
      }
      await key(page, 'settings').click()
      await page.locator('pulse-wharf').getByText('Dark', { exact: true }).click()
      await page.reload()
      await page.locator('pulse-wharf[theme="dark"]').waitFor({ state: 'attached' })
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  })

  test(`${name}: the closed button counts accessibility and SEO problems, also after a client-side page change`, async () => {
    const browser = await engines[name].launch()
    try {
      const page = await browser.newPage()
      await page.goto(`${base}/fast`)
      const launcher = key(page, 'launcher')
      await launcher.getByText('all good').waitFor()
      await page.evaluate(() => {
        history.pushState(null, '', '/fast/2')
        document.body.insertAdjacentHTML('beforeend', '<p style="color:#aaa;background:#fff">Pale text</p>')
      })
      await launcher.getByText(/issue/).waitFor()
      await launcher.click()
      await key(page, 'tab-Issues').click()
      assert.match(await body(page), /contrast/i)
    } finally {
      await browser.close()
    }
  })

  test(`${name}: problems are found`, async () => {
    const browser = await engines[name].launch()
    try {
      const { page } = await open(browser, '/problems', 3000)
      await key(page, 'tab-Issues').click()
      const text = await body(page)
      for (const title of ['JavaScript error', 'A promise failed and nothing handled it']) assert.ok(text.includes(title), title)
      await key(page, 'back').click()
      await key(page, 'tab-Network').click()
      assert.match(await body(page), /orders/)
      assert.ok(!(await page.locator('pulse-wharf').innerHTML()).includes('secret'))
    } finally {
      await browser.close()
    }
  })
}

test('chromium: the slow page names its causes, and Timeline leads to the fix', async () => {
  const browser = await chromium.launch()
  try {
    const { page } = await open(browser, '/', 4600)
    await key(page, 'tab-Timeline').click()
    const fixes = await page.locator('pulse-wharf .solve').allInnerTexts()
    for (const title of ['Slow first byte from the server', 'Render-blocking files delay the paint', 'The LCP image is lazy-loaded']) assert.ok(fixes.some((f) => f.includes(title)), title)
    await page.locator('pulse-wharf .solve').first().click()
    await key(page, 'copy-issue').waitFor()
  } finally {
    await browser.close()
  }
})

test('chromium: Vitals tests the page as mobile and desktop through the local service', async () => {
  const browser = await chromium.launch()
  let service: ReturnType<typeof spawn> | undefined
  try {
    const { page, errors } = await open(browser, '/fast', 1500)
    await page.route('**/package.js', (r) => r.fulfill({ contentType: 'text/javascript', body: readFileSync(join(root, 'dist/pulsewharf.js'), 'utf8') }))
    await key(page, 'tab-Vitals').click()
    assert.match(await page.locator('pulse-wharf .lab').innerText(), /Loads this page 3 times/)
    await key(page, 'lab-run').click()
    await page.locator('pulse-wharf .lab').getByText('npx pulsewharf serve').waitFor()

    service = spawn(process.execPath, [join(root, 'dist/cli.js'), 'serve'], { stdio: ['ignore', 'pipe', 'inherit'] })
    await new Promise((ready) => service!.stdout?.once('data', ready))
    await page.evaluate(async () => {
      const { mount } = await import(`${location.origin}/package.js`)
      mount({ runs: 2 })
    })
    for (const device of ['mobile', 'desktop']) {
      await page.locator(`pulse-wharf [data-key="device-${device}"]`).check({ force: true })
      await key(page, 'lab-run').click()
      await page.locator('pulse-wharf .lab th').getByText(device, { exact: false }).waitFor({ timeout: 90_000 })
    }
    const text = await page.locator('pulse-wharf .lab').innerText()
    assert.match(text, /Mobile: Slow 4G, CPU 4×, median of 2/)
    assert.match(text, /Desktop: 10 Mbit\/s, CPU 1×, median of 2/)
    const [mobile, desktop] = await page.locator('pulse-wharf .lab tr').filter({ hasText: 'TTFB' }).locator('td').allInnerTexts().then((cells) => cells.slice(2).map((c) => Number.parseFloat(c) * (c.endsWith(' ms') ? 1 : 1000)))
    assert.ok(mobile > desktop, `slow 4G must be slower: ${mobile} against ${desktop}`)

    const [report] = await Promise.all([page.waitForEvent('popup'), page.locator('pulse-wharf .lab a').first().click()])
    await report.locator('pulse-wharf .panel').waitFor()
    assert.deepEqual(errors, [])
  } finally {
    service?.kill()
    await browser.close()
  }
})

for (const name of names) {
  test(`${name}: the extension opens and closes a styled widget under a strict policy`, async () => {
    const browser = await engines[name].launch()
    try {
      const page = await browser.newPage()
      await page.route('**/strict', (r) => r.fulfill({ contentType: 'text/html', headers: { 'content-security-policy': "default-src 'self'" }, body: '<!doctype html><title>Strict</title><h1>Hello</h1>' }))
      await page.goto(`${base}/strict`)
      const press = () => page.evaluate(readFileSync(join(root, 'dist-extension/page.js'), 'utf8'))
      await press()
      const panel = page.locator('pulse-wharf .panel')
      await panel.waitFor()
      // Found and read in one step: the widget replaces its panel at every redraw, and a removed one has no style.
      assert.equal(await page.locator('pulse-wharf').evaluate((e) => getComputedStyle(e.shadowRoot!.querySelector('.panel')!).position), 'fixed')
      await press()
      await panel.waitFor({ state: 'detached' })
    } finally {
      await browser.close()
    }
  })
}

test('mount before there is a body waits for it, and adds one widget only', async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.route('**/package.js', (r) => r.fulfill({ contentType: 'text/javascript', body: readFileSync(join(root, 'dist/pulsewharf.js'), 'utf8') }))
    await page.route('**/early', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>x</title><body><h1>Hi</h1>' }))
    await page.goto(`${base}/early`)
    const count = await page.evaluate(async () => {
      const { mount } = await import(`${location.origin}/package.js`)
      const { body } = document
      body.remove()
      mount()
      document.documentElement.append(body)
      document.dispatchEvent(new Event('DOMContentLoaded'))
      mount()
      return document.querySelectorAll('pulse-wharf').length
    })
    assert.equal(count, 1)
  } finally {
    await browser.close()
  }
})

test('the package can be imported on a server', async () => {
  const { mount } = await import(join(root, 'dist/pulsewharf.js'))
  mount()
  await import(join(root, 'dist/react-hook.js'))
})

test('command line: reports a page, and exits with 1 over the budget', async () => {
  const out = mkdtempSync(join(tmpdir(), 'pulsewharf-cli-'))
  const cli = (...args: string[]) =>
    promisify(execFile)(process.execPath, [join(root, 'dist/cli.js'), ...args, '--runs', '1', '--no-throttle', '--no-code'], { cwd: out }).then(
      (r) => ({ code: 0, text: r.stdout }),
      (e: { code: number; stdout: string }) => ({ code: e.code, text: e.stdout }),
    )
  writeFileSync(join(out, 'budget.json'), '{"LCP": 1}')
  const [good, over, missing] = await Promise.all([cli(`${base}/fast`, '--out', 'good'), cli(`${base}/fast`, '--budget', 'budget.json', '--out', 'over'), cli(`${base}/gone`, '--out', 'gone')])
  assert.equal(good.code, 0)
  assert.match(good.text, /LCP/)
  assert.equal(JSON.parse(readFileSync(join(out, 'good/report.json'), 'utf8')).version, 1)
  assert.equal(over.code, 1)
  assert.match(over.text, /OVER/)
  assert.equal(missing.code, 2)
})
