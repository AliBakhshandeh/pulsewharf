import assert from 'node:assert/strict'
import { request } from 'node:http'
import { connect } from 'node:net'
import { after, before, test } from 'node:test'
import type { AddressInfo } from 'node:net'
import { isLocal, readLab, type LabRequest } from '../core/lab.ts'
import type { Report } from '../core/types.ts'
import { leavesSite } from '../core/runs.ts'
import { createService } from './serve.ts'

const page = 'http://localhost:3000'
const good = { url: `${page}/a?b=1`, device: 'mobile', network: 'slow-4g', cpu: 4, runs: 3 }
const report = { spread: { LCP: { median: 1200 } } } as unknown as Report
let finish: (() => void) | undefined
let stopped = false

const server = createService({
  html: () => '<h1>report</h1>',
  async test(r: LabRequest, say, signal) {
    say('Run 1 of 3')
    if (r.url.endsWith('/fail')) throw new Error('The page answered 500\nstack')
    if (r.url.endsWith('/wait')) {
      signal.addEventListener('abort', () => (stopped = true))
      await new Promise<void>((done) => (finish = done))
    }
    return report
  },
})
let base = ''
before(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
after(() => server.close())

const post = (body: unknown, headers: Record<string, string> = {}, signal?: AbortSignal) =>
  fetch(`${base}/run`, { method: 'POST', headers: { origin: page, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal })
const messages = async (res: Response) => (await res.text()).trim().split('\n').map((line) => JSON.parse(line))

test('serve: only names of this machine are local', () => {
  for (const yes of [page, 'https://127.0.0.1:1', 'http://[::1]:3000', 'http://shop.localhost']) assert.ok(isLocal(yes), yes)
  for (const no of ['', 'null', 'https://example.com', 'http://localhost.example.com', 'http://127.0.0.1.example.com', 'http://notlocalhost']) assert.ok(!isLocal(no), no)
})

test('serve: a local page gets progress, medians and a report', async () => {
  const res = await post(good)
  assert.equal(res.headers.get('access-control-allow-origin'), page)
  const [progress, { result }] = await messages(res)
  assert.deepEqual(progress, { progress: 'Run 1 of 3' })
  assert.deepEqual([result.values, result.runs, result.device], [{ LCP: 1200 }, 3, 'mobile'])
  assert.equal(await (await fetch(base + new URL(result.report).pathname)).text(), '<h1>report</h1>')
  assert.equal((await fetch(`${base}/report/unknown`)).status, 404)
})

test('serve: other websites and other addresses are refused', async () => {
  const other = await post(good, { origin: 'https://example.com' })
  assert.deepEqual([other.status, other.headers.get('access-control-allow-origin')], [403, null])
  assert.equal((await post({ ...good, url: 'https://example.com/' })).status, 403)
  assert.equal((await post({ ...good, url: 'http://localhost:9999/' })).status, 403)
  // text/plain needs no preflight, so it must not work.
  assert.equal((await post(good, { 'content-type': 'text/plain' })).status, 415)
  assert.equal((await fetch(`${base}/run`, { method: 'OPTIONS', headers: { origin: 'https://example.com' } })).status, 403)
  assert.equal((await post({ ...good, click: 'x'.repeat(5000) })).status, 400)
  // DNS rebinding: a foreign name that points to this machine.
  const status = await new Promise((done) => request(`${base}/run`, { method: 'POST', headers: { host: 'evil.example', origin: page } }, (r) => done(r.resume().statusCode)).end())
  assert.equal(status, 403)
})

test('serve: one test at a time, a failure is told, and leaving stops the test', async () => {
  const [, failed] = await messages(await post({ ...good, url: `${page}/fail` }))
  assert.deepEqual(failed, { error: 'The page answered 500' })
  const leave = new AbortController()
  await post({ ...good, url: `${page}/wait` }, {}, leave.signal)
  assert.equal((await post(good)).status, 409)
  leave.abort()
  while (!stopped) await new Promise((done) => setTimeout(done, 5))
  finish?.()
  await new Promise((done) => setTimeout(done, 20))
  assert.equal((await post(good)).status, 200)
})

test('serve: a sender that goes away halfway does not stop the service', async () => {
  const uncaught: unknown[] = []
  const note = (e: unknown) => uncaught.push(e)
  process.on('unhandledRejection', note)
  const socket = connect((server.address() as AddressInfo).port, '127.0.0.1')
  await new Promise<void>((done) => socket.once('connect', done))
  await new Promise((sent) => socket.write(`POST /run HTTP/1.1\r\nHost: localhost\r\nOrigin: ${page}\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{`, sent))
  await new Promise((done) => setTimeout(done, 50))
  socket.destroy()
  await new Promise((done) => setTimeout(done, 50))
  process.off('unhandledRejection', note)
  assert.deepEqual(uncaught, [], 'one of these ends the process')
  assert.equal((await post(good)).status, 200)
})

test('a test may not leave the site that asked for it', () => {
  const at = (url: string, frameId = 'main') => leavesSite('http://localhost:3000/a', 'main', { frameId, request: { url } })
  assert.equal(at('http://localhost:3000/b'), undefined)
  assert.equal(at('https://bank.test/', 'an iframe'), undefined)
  assert.match(at('http://localhost:3001/')!, /another site, http:\/\/localhost:3001/)
})

test('lab: a request is checked field by field', () => {
  assert.deepEqual(readLab({ ...good, click: ' #buy ' }), { ...good, click: '#buy' })
  assert.deepEqual(readLab({ ...good, click: '' }), { ...good, click: undefined })
  for (const bad of [null, {}, { ...good, url: 'file:///etc/passwd' }, { ...good, device: 'toString' }, { ...good, network: '5g' }, { ...good, cpu: 0 }, { ...good, cpu: '4' }, { ...good, runs: 0 }, { ...good, runs: 21 }, { ...good, runs: 1.5 }, { ...good, runs: null }, { ...good, click: 1 }]) assert.equal(typeof readLab(bad), 'string', JSON.stringify(bad))
})
