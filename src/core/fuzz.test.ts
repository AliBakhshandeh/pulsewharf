import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import { foldersFor, readSitemap, scanHtml } from '../cli/scan.ts'
import { readBudget } from './budget.ts'
import { readJsonLd } from './content.ts'
import { readLab } from './lab.ts'
import { redact } from './redact.ts'
import { leavesSite } from './runs.ts'

// Random input for the code that reads what a page, a server or a file says. A failure prints the smallest
// input that breaks the rule, and a seed: run it again with fc.assert(property, { seed, path }).

// `FUZZ_RUNS=100000 node --test src/core/fuzz.test.ts` looks longer than every test run does.
fc.configureGlobal({ numRuns: Number(process.env.FUZZ_RUNS ?? 1000) })

const SECRET = 'S3CRET'
/** An address as a browser writes it, with the secret somewhere in its query. */
const secretAddress = fc.tuple(fc.webUrl(), fc.string(), fc.string()).map(([url, before, after]) => {
  const address = new URL(url)
  address.search = `?${before}${SECRET}${after}`
  return address.href
})
const address = fc.webUrl({ withQueryParameters: true, withFragments: true })

test('fuzz: no query of an address survives redact(), wherever it is in a report', async () => {
  const words = fc.stringMatching(/^[a-z ]{0,12}$/)
  const place = fc.tuple(secretAddress, words, words).chain(([url, before, after]) => fc.constantFrom<unknown>(
    { url }, { file: url }, { invoker: url }, { invoker: `IMG[src=${url}].onload` }, { message: `${before} ${url} ${after}` }, { list: [{ evidence: `${before} "${url}"` }] },
    { message: `GET ${new URL(url).pathname}${new URL(url).search} ${after}` },
  ))
  await fc.assert(fc.property(place, (report) => assert.ok(!JSON.stringify(redact(report)).includes(SECRET))))
})

test('fuzz: redact() leaves everything that is not an address as it was', async () => {
  const plain = fc.jsonValue().filter((v) => !JSON.stringify(v).includes('?'))
  await fc.assert(fc.property(plain, (value) => assert.deepEqual(redact({ value }), { value })))
})

test('fuzz: a test never opens a document of another origin', async () => {
  await fc.assert(fc.property(address, address, (asked, next) => {
    const reason = leavesSite(asked, 'main', { frameId: 'main', request: { url: next } })
    assert.equal(reason === undefined, new URL(asked).origin === new URL(next).origin)
  }))
})

test('fuzz: the local service answers any request with a valid test or a reason', async () => {
  const near = fc.record({
    url: fc.oneof(address, fc.anything()), device: fc.oneof(fc.constantFrom('mobile', 'desktop', '__proto__'), fc.anything()),
    network: fc.oneof(fc.constantFrom('none', 'cable', 'constructor'), fc.anything()), cpu: fc.oneof(fc.double(), fc.integer({ min: 0, max: 21 })),
    runs: fc.oneof(fc.double(), fc.integer({ min: 0, max: 21 })), click: fc.oneof(fc.string(), fc.anything()),
  }, { requiredKeys: [] })
  await fc.assert(fc.property(fc.oneof(near, fc.anything()), (data) => {
    const request = readLab(data)
    if (typeof request === 'string') return assert.ok(request)
    assert.match(new URL(request.url).protocol, /^https?:$/)
    assert.ok(['mobile', 'desktop'].includes(request.device) && request.cpu >= 1 && request.cpu <= 20 && request.runs >= 1 && request.runs <= 20)
  }))
})

test('fuzz: a sitemap only gives web addresses, never too many, whatever is in it', async () => {
  const part = fc.oneof(fc.constantFrom('<loc>', '</loc>', '<![CDATA[', ']]>', '<urlset>', '&amp;', '&lt;', ' '), address, fc.string())
  await fc.assert(fc.property(fc.array(part, { maxLength: 30 }), fc.nat(5), async (parts, max) => {
    const { pages, left } = await readSitemap('sitemap', max, async () => parts.join(''))
    assert.ok(pages.length <= max && left >= 0)
    for (const page of pages) assert.match(new URL(page).protocol, /^https?:$/)
  }))
})

test('fuzz: report folders are unique plain names, without the query', async () => {
  await fc.assert(fc.property(fc.array(fc.oneof(address, secretAddress), { maxLength: 20 }), (urls) => {
    const folders = foldersFor(urls)
    assert.equal(new Set(folders).size, urls.length)
    for (const folder of folders) assert.match(folder, /^[a-z0-9-]+$/)
    assert.ok(!folders.some((folder) => folder.includes(SECRET.toLowerCase())))
  }))
})

test('fuzz: the summary page never turns text into HTML', async () => {
  const tags = (html: string) => html.match(/<[a-z!/]/gi)?.length
  const text = fc.oneof(fc.string(), fc.constantFrom('<img src=x onerror=alert(1)>', '"><script>', '</td>', '&lt;b&gt;'))
  await fc.assert(fc.property(address, text, (url, error) => {
    assert.equal(tags(scanHtml([{ url, folder: 'a', error }])), tags(scanHtml([{ url: 'https://x.test/', folder: 'a', error: 'failed' }])))
  }))
})

test('fuzz: a budget file is accepted only with known names and limits from 0 up', async () => {
  const near = fc.dictionary(fc.constantFrom('LCP', 'jsKb', 'seo', 'toString', 'other'), fc.oneof(fc.double(), fc.string()))
  await fc.assert(fc.property(fc.oneof(near.map((b) => JSON.stringify(b)), fc.json(), fc.string()), (text) => {
    let budget: Record<string, number>
    try {
      budget = readBudget(text)
    } catch (e) {
      return assert.ok(e instanceof Error)
    }
    for (const [name, limit] of Object.entries(budget)) assert.ok(['LCP', 'jsKb', 'seo'].includes(name) && limit >= 0)
  }))
})

test('fuzz: structured data of a page is read or called broken, and never throws', async () => {
  const near = fc.json().map((json) => `{"@type":${json},"@graph":[{"@type":${json}}]}`)
  await fc.assert(fc.property(fc.oneof(near, fc.json(), fc.string()), (text) => assert.equal(readJsonLd(text).name, 'JSON-LD')))
})
