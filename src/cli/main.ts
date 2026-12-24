#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import type { TraceMap } from '@jridgewell/trace-mapping'
import { chromium, devices, type Browser, type Page } from 'playwright-core'
import { budgetText, checkBudget, readBudget, type Budget } from '../core/budget.ts'
import { DEVICES, isCpu, isNetwork, LAB, NETWORKS, SPEEDS, type Device, type Speed } from '../core/lab.ts'
import { auditMemory } from '../core/memory.ts'
import { isOwnFile } from '../core/dom.ts'
import { compare, spreadOf, summarize } from '../core/compare.ts'
import { format, METRICS, rate, score } from '../core/score.ts'
import { seoScore } from '../core/seo.ts'
import type { A11yCheck, CodeReport, MemoryFacts, Report, Summary } from '../core/types.ts'
import { foldersFor, pageScore, ranked, readSitemap, scanHtml, type ScannedPage } from './scan.ts'
import { createService } from './serve.ts'
import { locate, moduleUsage, readMap, selfTimes, usedCharacters, type CpuProfile, type Usage } from './code.ts'

const HELP = `Usage: pulsewharf <url> [more urls] [options]
       pulsewharf serve [--state <file>]   lets the widget test its page as mobile or desktop

  --runs <n>          page loads to take the median of (default 5)
  --desktop           desktop screen and network (default is a mid-range phone)
  --network <name>    slow-4g, fast-4g, cable or none (default slow-4g, or cable with --desktop)
  --cpu <n>           times slower than this machine, 1 to 20 (default 4, or 1 with --desktop)
  --no-throttle       use this machine's full speed: the same as --network none --cpu 1
  --click <selector>  click this after loading, to measure INP; can be repeated
  --state <file>      Playwright storage state, for pages behind a login
  --baseline <file>   report.json of an earlier run; exits with 1 when a metric got worse
  --budget <file>     JSON limits such as {"LCP": 2500, "jsKb": 300}; exits with 1 when one is broken
  --memory <selector> click this over and over and look for memory that is not freed; repeat the
                      option for a round of several clicks, such as open and close
  --sitemap <url>     test the pages in this sitemap
  --max-pages <n>     how many pages of the sitemap to test (default 20)
  --no-code           skip the code profile, which needs two more page loads
  --out <folder>      where to write report.json and report.html (default pulsewharf-report)`

interface Options extends Speed {
  url: string
  device: Device
  clicks: string[]
  state?: string
  memory: string[]
  code: boolean
  runs: number
}

const asset = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8')

const limits = (latency: number, down: number, up: number) => ({ offline: false, latency, downloadThroughput: (down * 1024) / 8, uploadThroughput: (up * 1024) / 8 })
// Latency in ms, then kbit/s. Slow 4G and cable are the values of Lighthouse, fast 4G is the one of Chrome DevTools.
const LIMITS = { 'slow-4g': limits(562.5, 1474.56, 675), 'fast-4g': limits(165, 7910, 1318), cable: limits(40, 10_240, 10_240) }

const speedNote = (o: Options) => {
  if (o.network === 'none' && o.cpu === 1) return 'No throttling: this machine is faster than most phones.'
  const network = o.network === 'none' ? 'full network speed' : NETWORKS[o.network].replace(/^S/, 's').replace(/^F/, 'f')
  return `Simulated ${o.device === 'desktop' ? 'desktop' : 'phone'}: ${network}${o.cpu > 1 ? `, CPU slowed ${o.cpu}×` : ''}.`
}

/** Loads the page in a clean profile, so nothing is cached between runs. */
async function visit<T>(browser: Browser, o: Options, work: (page: Page, load: () => Promise<void>) => Promise<T>): Promise<T> {
  const device = o.device === 'desktop' ? { viewport: { width: 1350, height: 940 } } : devices['Pixel 7']
  const { defaultBrowserType: _, ...settings } = device as typeof device & { defaultBrowserType?: string }
  const context = await browser.newContext({ ...settings, storageState: o.state })
  try {
    const page = await context.newPage()
    if (o.network !== 'none' || o.cpu > 1) {
      const cdp = await context.newCDPSession(page)
      await cdp.send('Network.enable')
      if (o.network !== 'none') await cdp.send('Network.emulateNetworkConditions', LIMITS[o.network])
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: o.cpu })
    }
    return await work(page, async () => {
      const response = await page.goto(o.url, { waitUntil: 'load', timeout: 90_000 })
      if (response && response.status() >= 400) throw new Error(`${o.url} answered ${response.status()}`)
      // Pages that poll never go idle; ten seconds is enough for late content.
      await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {})
      // Client-rendered pages can be idle and still blank.
      await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0, null, { timeout: 15_000 }).catch(() => {
        throw new Error('The page showed nothing within 15 seconds after loading')
      })
      await page.waitForTimeout(2000)
      for (const selector of o.clicks) {
        await page.click(selector, { timeout: 10_000 })
        await page.waitForTimeout(1500)
      }
    })
  } finally {
    await context.close()
  }
}

type Injected = { __pulsewharf: { report(): Report; seo(): Promise<Pick<Report, 'seo' | 'content'>>; a11y(): Promise<A11yCheck[]> } }

const measure = (browser: Browser, o: Options, first: boolean) =>
  visit(browser, o, async (page, load) => {
    await page.addInitScript(asset('./inject.js'))
    await load()
    const report = await page.evaluate(() => (window as unknown as Injected).__pulsewharf.report())
    if (first) {
      Object.assign(report, await page.evaluate(() => (window as unknown as Injected).__pulsewharf.seo()))
      report.a11y = await page.evaluate(() => (window as unknown as Injected).__pulsewharf.a11y())
    }
    return report
  })

/** CPU profile and coverage, each in its own load: both slow the page, so they stay out of the metrics. */
async function inspectCode(browser: Browser, o: Options): Promise<CodeReport> {
  const maps = new Map<string, TraceMap | undefined>()
  const { files, modules } = await visit(browser, o, async (page, load) => {
    await page.coverage.startJSCoverage({ resetOnNavigation: false })
    await page.coverage.startCSSCoverage({ resetOnNavigation: false })
    await load()
    const js = await page.coverage.stopJSCoverage()
    const styles = await page.coverage.stopCSSCoverage()
    const files: Usage[] = []
    const modules = new Map<string, Usage>()
    const get = async (url: string) => {
      const res = await page.context().request.get(url, { timeout: 30_000 })
      return res.ok() ? res.text() : undefined
    }
    for (const entry of js) {
      if (!entry.source || isOwnFile(entry.url)) continue
      const used = usedCharacters(entry.source.length, entry.functions)
      files.push({ file: entry.url.split(/[?#]/)[0], total: used.length, unused: used.reduce((n, u) => n + (u ? 0 : 1), 0) })
      const map = await readMap(entry.url, entry.source, get)
      maps.set(entry.url, map)
      if (!map) continue
      for (const m of moduleUsage(entry.source, used, map)) {
        const sum = modules.get(m.file) ?? { file: m.file, total: 0, unused: 0 }
        sum.total += m.total
        sum.unused += m.unused
        modules.set(m.file, sum)
      }
    }
    for (const entry of styles) {
      const total = entry.text?.length ?? 0
      files.push({ file: entry.url.split(/[?#]/)[0], total, unused: total - entry.ranges.reduce((n, r) => n + r.end - r.start, 0) })
    }
    return { files, modules: [...modules.values()] }
  })

  const profile = await visit(browser, o, async (page, load) => {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.start')
    await load()
    return (await cdp.send('Profiler.stop')).profile as CpuProfile
  })

  // Under 1 kB is not worth anyone's time.
  const worst = (list: Usage[]) => list.filter((f) => f.unused > 1000).sort((a, b) => b.unused - a.unused).slice(0, 20)
  return {
    cpuSlowdown: o.cpu,
    functions: selfTimes(profile).filter((f) => f.ms >= 1 && !isOwnFile(f.frame.url)).slice(0, 20).map((f) => ({ ...locate(f.frame, maps.get(f.frame.url)), ms: f.ms })),
    files: worst(files),
    modules: worst(modules),
    unmapped: [...maps].filter(([url, map]) => !map && url !== o.url).map(([url]) => url.split(/[?#]/)[0].split('/').pop() || url),
  }
}

/** Repeats the clicks and counts what is left after each garbage collection. */
async function inspectMemory(browser: Browser, o: Options): Promise<MemoryFacts> {
  return visit(browser, { ...o, network: 'none', cpu: 1, clicks: [] }, async (page, load) => {
    const cdp = await page.context().newCDPSession(page)
    // The widget keeps elements for its report, which would look like a leak of the page.
    await cdp.send('Network.enable')
    await cdp.send('Network.setBlockedURLs', { urls: ['*/pulsewharf*.js*'] })
    await load()
    await cdp.send('Performance.enable')
    await page.evaluate(() => Object.assign(window, { __pulsewharfSame: true }))
    const round = async () => {
      for (const selector of o.memory) {
        await page.click(selector, { timeout: 10_000 })
        await page.waitForTimeout(300)
      }
    }
    // The first rounds fill caches that are meant to stay.
    for (let i = 0; i < 3; i++) await round()
    const cycles = []
    for (let i = 0; i < 9; i++) {
      if (i) await round()
      await cdp.send('HeapProfiler.collectGarbage')
      await cdp.send('HeapProfiler.collectGarbage')
      const { metrics } = await cdp.send('Performance.getMetrics')
      const get = (name: string) => metrics.find((m) => m.name === name)?.value ?? 0
      cycles.push({ heap: get('JSHeapUsedSize'), nodes: get('Nodes'), listeners: get('JSEventListeners') })
    }
    if (!(await page.evaluate(() => '__pulsewharfSame' in window))) throw new Error('The --memory clicks loaded a new document, which frees everything. Use clicks that stay in the page')
    return { steps: o.memory, cycles }
  })
}

function html(report: Report) {
  // "<" could end the script element early, whatever the page put in its markup.
  const data = JSON.stringify(report).replace(/</g, '\\u003c')
  const code = asset('./pulsewharf.min.js').replace(/<\/script/gi, '<\\/script')
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>pulsewharf report</title><style>:root{color-scheme:light dark}body{margin:0;padding:0 12px}</style><body><script type="application/json" id="pulsewharf-report">${data}</script><script data-auto>${code}</script></body></html>`
}

/** Everything about one page: the median of several loads, then the slower inspections. */
async function testPage(browser: Browser, o: Options, budget?: Budget, say: (progress: string) => void = console.error): Promise<Report> {
  const all: Report[] = []
  for (let i = 0; i < o.runs; i++) {
    say(`Run ${i + 1} of ${o.runs}`)
    all.push(await measure(browser, o, i === 0))
  }
  const spread: Summary = {}
  for (const name of METRICS) {
    const found = all.flatMap((r) => r.metrics.find((m) => m.name === name)?.value ?? [])
    if (found.length) spread[name] = spreadOf(found)
  }
  // A metric's details come from the run that measured its median, together with that run's files and tasks.
  const main = spread.LCP ? 'LCP' : 'FCP'
  const typical = all.find((r) => r.metrics.find((m) => m.name === main)?.value === spread[main]?.median) ?? all[0]
  const metrics = METRICS.flatMap((name) => {
    for (const r of all) {
      const found = r.metrics.find((m) => m.name === name && m.value === spread[name]?.median)
      if (found) return [r === typical ? found : { ...found, page: r.page }]
    }
    return []
  })
  // An error in any run counts, not only in the typical one.
  const errors = [...Map.groupBy(all.flatMap((r) => r.errors ?? []), (e) => `${e.kind} ${e.message} ${e.file} ${e.line} ${e.url}`).values()].map(([e]) => e)
  const report: Report = { ...typical, metrics, errors, seo: all[0].seo, content: all[0].content, a11y: all[0].a11y, spread, runs: o.runs }
  if (o.code) {
    say('Profiling code')
    report.code = await inspectCode(browser, o)
  }
  if (o.memory.length) {
    say('Looking for memory leaks')
    report.memory = await inspectMemory(browser, o)
  }
  report.env.notes.push(speedNote(o))
  const asked = new URL(o.url)
  if (report.url !== asked.origin + asked.pathname) report.env.notes.push(`Asked for ${asked.pathname} but was redirected to ${report.url}.`)
  if (budget) report.budget = checkBudget(budget, report)
  return report
}

function write(folder: string, report: Report) {
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'report.json'), JSON.stringify(report, null, 2))
  writeFileSync(join(folder, 'report.html'), html(report))
}

const overBudget = (r: Report) => r.budget?.some((b) => !b.ok) ?? false

async function single(browser: Browser, o: Options, out: string, budget?: Budget, baseline?: Report) {
  const report = await testPage(browser, o, budget)
  if (baseline) {
    report.comparison = compare(summarize(baseline), summarize(report))
    if (baseline.url !== report.url) report.env.notes.push(`The baseline is of another page: ${baseline.url}.`)
    if (baseline.env.notes.find((n) => /^(Simulated|No throttling)/.test(n)) !== report.env.notes.find((n) => /^(Simulated|No throttling)/.test(n))) report.env.notes.push('The baseline used other speed settings, so the comparison is not valid.')
  }
  write(out, report)

  for (const note of report.env.notes) console.log(note)
  for (const name of METRICS) {
    const s = report.spread?.[name]
    if (s) console.log(`${name.padEnd(5)} ${format(name, s.median).padStart(8)}  score ${String(score(name, s.median)).padStart(3)}  ${rate(name, s.median)}  (${format(name, s.min)} to ${format(name, s.max)})`)
  }
  if (report.seo) console.log(`SEO   score ${seoScore(report.seo)}`)
  if (report.a11y) console.log(`Accessibility: ${report.a11y.filter((c) => c.status !== 'pass').length} of ${report.a11y.length} checks found a problem`)
  if (report.errors?.length) console.log(`Errors: ${report.errors.length}`)
  if (report.memory?.cycles) console.log(auditMemory(report.memory).map((f) => `Memory: ${f.evidence}`).join('\n') || 'Memory: no growth')
  for (const d of report.comparison ?? []) console.log(`${d.name}: ${format(d.name, d.before)} to ${format(d.name, d.after)}, ${d.verdict}`)
  for (const b of report.budget ?? []) console.log(`Budget ${b.ok ? 'ok  ' : 'OVER'} ${budgetText(b)}`)
  console.log(`Report: ${join(out, 'report.html')}`)
  if (report.comparison?.some((d) => d.verdict === 'worse') || overBudget(report)) process.exitCode = 1
}

async function scan(browser: Browser, urls: string[], o: Options, out: string, budget?: Budget) {
  const folders = foldersFor(urls)
  const pages: ScannedPage[] = []
  for (const [i, url] of urls.entries()) {
    console.error(`Page ${i + 1} of ${urls.length}: ${url}`)
    const page: ScannedPage = { url, folder: folders[i] }
    pages.push(page)
    try {
      page.report = await testPage(browser, { ...o, url }, budget)
      write(join(out, page.folder), page.report)
    } catch (e) {
      // One broken page must not cost the results of the others.
      page.error = (e as Error).message.split('\n')[0]
    }
  }
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, 'index.html'), scanHtml(pages))
  writeFileSync(join(out, 'summary.json'), JSON.stringify(ranked(pages).map(({ url, folder, report: r, error }) => ({ url: url.split(/[?#]/)[0], folder, error, score: r && pageScore(r), values: r && summarize(r), budget: r?.budget })), null, 2))
  for (const p of ranked(pages)) console.log(p.report ? `${String(pageScore(p.report)).padStart(3)}  ${p.url}${overBudget(p.report) ? '  OVER BUDGET' : ''}` : `  –  ${p.url}  ${p.error}`)
  console.log(`Report: ${join(out, 'index.html')}`)
  if (pages.some((p) => p.error || overBudget(p.report!))) process.exitCode = 1
}

const whole = (name: string, text: string) => {
  const n = Number(text)
  if (!Number.isInteger(n) || n < 1) throw new Error(`--${name} must be a whole number from 1 up`)
  return n
}

function serve(state?: string) {
  const server = createService({
    html,
    async test(request, say, signal) {
      const browser = await launch()
      const close = () => void browser.close()
      signal.addEventListener('abort', close)
      try {
        console.error(`${DEVICES[request.device]}, ${NETWORKS[request.network]}, CPU ${request.cpu}×, ${request.runs} runs: ${request.url.split(/[?#]/)[0]}`)
        return await testPage(browser, { ...request, clicks: request.click ? [request.click] : [], state, memory: [], code: false }, undefined, say)
      } finally {
        signal.removeEventListener('abort', close)
        await browser.close()
      }
    },
  })
  const port = new URL(LAB).port
  return new Promise<void>((done, fail) => {
    server.on('error', (e: NodeJS.ErrnoException) => fail(e.code === 'EADDRINUSE' ? new Error(`Port ${port} is in use. Is "pulsewharf serve" already running?`) : e))
    server.listen(Number(port), '127.0.0.1', () => {
      console.log('Ready. Open Vitals in the widget of a page on localhost, and choose Mobile or Desktop. Stop with Ctrl+C.')
      done()
    })
  })
}

const launch = () => chromium.launch({ channel: 'chrome' })

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    allowNegative: true,
    options: {
      runs: { type: 'string', default: '5' },
      desktop: { type: 'boolean', default: false },
      throttle: { type: 'boolean', default: true },
      network: { type: 'string' },
      cpu: { type: 'string' },
      code: { type: 'boolean', default: true },
      click: { type: 'string', multiple: true, default: [] },
      memory: { type: 'string', multiple: true, default: [] },
      state: { type: 'string' },
      baseline: { type: 'string' },
      budget: { type: 'string' },
      sitemap: { type: 'string' },
      'max-pages': { type: 'string', default: '20' },
      out: { type: 'string', default: 'pulsewharf-report' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  })
  if (values.help || (!positionals.length && !values.sitemap)) {
    console.log(HELP)
    process.exitCode = values.help ? 0 : 2
    return
  }
  if (positionals[0] === 'serve') {
    // A wrong path must fail now, not at the first test.
    if (values.state) readFileSync(values.state)
    return serve(values.state)
  }
  const maxPages = whole('max-pages', values['max-pages'])
  const wrong = [...positionals, ...(values.sitemap ? [values.sitemap] : [])].find((u) => !URL.canParse(u))
  if (wrong) throw new Error(`Not a full address: ${wrong}`)
  // Read the files first, so a wrong path fails before minutes of measuring.
  const baseline = values.baseline ? (JSON.parse(readFileSync(values.baseline, 'utf8')) as Report) : undefined
  if (baseline && baseline.version !== 1) throw new Error(`${values.baseline} is not a pulsewharf report`)
  const budget = values.budget ? readBudget(readFileSync(values.budget, 'utf8')) : undefined
  const device = values.desktop ? 'desktop' : 'mobile'
  const usual: Speed = values.throttle ? SPEEDS[device] : { network: 'none', cpu: 1 }
  const network = values.network ?? usual.network
  const cpu = values.cpu === undefined ? usual.cpu : Number(values.cpu)
  if (!isNetwork(network)) throw new Error(`--network must be one of ${Object.keys(NETWORKS).join(', ')}`)
  if (!isCpu(cpu)) throw new Error('--cpu must be a number from 1 to 20')
  const o: Options = { url: positionals[0], device, network, cpu, clicks: values.click, state: values.state, memory: values.memory, code: values.code, runs: whole('runs', values.runs) }

  const urls = [...positionals]
  if (values.sitemap) {
    const { pages, left } = await readSitemap(values.sitemap, maxPages, async (u) => {
      const res = await fetch(u, { signal: AbortSignal.timeout(30_000) })
      if (!res.ok) throw new Error(`${u} answered ${res.status}`)
      return res.text()
    })
    if (!pages.length) throw new Error(`No pages found in ${values.sitemap}`)
    if (left) console.log(`${left} pages of the sitemap are not tested. Raise --max-pages to include them.`)
    urls.push(...pages)
  }
  const many = urls.length > 1 || !!values.sitemap
  if (many && baseline) throw new Error('--baseline works with one address only')

  const browser = await launch()
  try {
    if (many) await scan(browser, [...new Set(urls)], o, values.out, budget)
    else await single(browser, o, values.out, budget, baseline)
  } finally {
    await browser.close()
  }
}

main().catch((e: Error) => {
  console.error(`pulsewharf: ${e.message.split('\n')[0]}`)
  process.exitCode = 2
})
