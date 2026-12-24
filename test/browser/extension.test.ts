// The built extension in the installed Chrome. Run `npm run build` first.
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright'

test('extension: tests the page as mobile and desktop on its own, and opens the report', async () => {
  // A test cannot press the toolbar button, which is what gives access to a page.
  const folder = mkdtempSync(join(tmpdir(), 'pulsewharf-extension-'))
  cpSync(resolve(import.meta.dirname, '../../dist-extension'), folder, { recursive: true })
  const manifest = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8'))
  writeFileSync(join(folder, 'manifest.json'), JSON.stringify({ ...manifest, host_permissions: ['<all_urls>'] }))

  const agents = new Set<string>()
  const elsewhere: string[] = []
  const server = createServer((req, res) => {
    if (req.url === '/app.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(`/*${'a'.repeat(200_000)}*/document.querySelector('button').onclick = () => { const end = performance.now() + 30; while (performance.now() < end); document.title = 'clicked' }`)
    if (req.headers.host?.startsWith('other.test')) {
      elsewhere.push(req.url!)
      return res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>Other</title><h1>Other site</h1><button onclick="fetch(\'/bought\')">Buy</button>')
    }
    if (req.url === '/leave') return res.writeHead(302, { location: `http://other.test:${(server.address() as AddressInfo).port}/` }).end()
    if (req.url === '/') agents.add(`${req.headers['user-agent']?.includes('Mobile')}`)
    res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "default-src 'self'" }).end('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Shop</title><script src="/app.js" defer></script><h1>Hello</h1><button>Buy</button>')
  })
  // Not a name the local service accepts, so only the extension can test it.
  await new Promise<void>((done) => server.listen(0, done))
  const url = `http://shop.test:${(server.address() as AddressInfo).port}/`
  const context = await chromium.launchPersistentContext('', { channel: 'chrome', args: ['--enable-unsafe-extension-debugging', '--host-resolver-rules=MAP *.test 127.0.0.1'], ignoreDefaultArgs: ['--disable-extensions'] })
  try {
    const cdp = await context.browser()!.newBrowserCDPSession()
    const started = context.waitForEvent('serviceworker')
    await cdp.send('Extensions.loadUnpacked' as never, { path: folder } as never)
    const worker = await started
    const page = await context.newPage()
    await page.goto(url)
    await worker.evaluate(async (url) => {
      const [tab] = await chrome.tabs.query({ url: `${url}*` })
      ;(chrome.action.onClicked as unknown as { dispatch(tab: chrome.tabs.Tab): void }).dispatch(tab)
    }, url.replace(/:\d+/, ''))
    const key = (name: string) => page.locator(`pulse-wharf [data-key="${name}"]`)
    const lab = page.locator('pulse-wharf .lab')

    // A page's own script must not be able to start a test.
    await page.evaluate(() => document.dispatchEvent(new CustomEvent('pulsewharf:run', { detail: '{}' })))
    await key('tab-Vitals').click()
    await page.evaluate(() => Object.assign(document.querySelector('pulse-wharf')!, { runs: 1 }))
    await key('lab-click').fill('button')
    for (const device of ['mobile', 'desktop']) {
      await page.locator(`pulse-wharf [data-key="device-${device}"]`).check({ force: true })
      await key('lab-run').click()
      await key(`lab-report-${device}`).waitFor({ timeout: 40_000 })
    }
    const cells = async (name: string) => (await lab.locator('tr').filter({ hasText: name }).locator('td').allInnerTexts()).slice(2).map((c) => Number.parseFloat(c) * (c.endsWith(' ms') ? 1 : 1000))
    const [mobile, desktop] = await cells('LCP')
    assert.ok(mobile > desktop, `slow 4G must be slower: ${mobile} against ${desktop}`)
    assert.ok((await cells('INP')).every((n) => n >= 24), 'the click gives an INP')
    assert.deepEqual([...agents].sort(), ['false', 'true'])
    assert.equal(context.pages().filter((p) => p.url().startsWith(url)).length, 1, 'the test windows are closed')

    await key('lab-click').fill('#nothing')
    await key('lab-run').click()
    await key('lab-run').getByText('Stop').click()
    await key('lab-run').getByText('Run test').waitFor()

    // A page may ask for a test of itself, but not have another site clicked through a redirect.
    await page.evaluate(() => {
      const w = window as unknown as { answers: string[] }
      w.answers = []
      document.addEventListener('pulsewharf:message', (e) => w.answers.push((e as CustomEvent<string>).detail))
      document.addEventListener('click', () => document.dispatchEvent(new CustomEvent('pulsewharf:run', { detail: JSON.stringify({ url: `${location.origin}/leave`, device: 'desktop', network: 'none', cpu: 1, runs: 1, click: 'button' }) })), { once: true })
    })
    await page.locator('h1').click()
    const answer = await page.waitForFunction(() => (window as unknown as { answers: string[] }).answers.find((a) => !a.includes('progress')), null, { timeout: 30_000 })
    assert.match(String(await answer.jsonValue()), /went to another site/)
    assert.deepEqual(elsewhere, [], 'the other site gets no request')

    const [report] = await Promise.all([context.waitForEvent('page', (p) => p.url().includes('report.html') || p.url() === 'about:blank' || p.url() === ''), key('lab-report-mobile').click()])
    await report.locator('pulse-wharf .panel').waitFor()
    assert.match(await report.locator('pulse-wharf .panel').innerText(), /slow 4G/)
  } finally {
    await context.close()
    server.close()
  }
})
