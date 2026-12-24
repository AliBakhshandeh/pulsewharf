// `pulsewharf serve` with the installed Chrome. Run `npm run build` first.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'

const listen = async (handler: RequestListener) => {
  const server = createServer(handler)
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return { server, origin: `http://localhost:${(server.address() as AddressInfo).port}` }
}
const page = (body: string) => `<!doctype html><html lang="en"><title>Shop</title><h1>Hello</h1>${body}`

test('serve: a test stays on its own site, and Stop works while Chrome starts', async () => {
  const elsewhere: string[] = []
  const other = await listen((req, res) => {
    elsewhere.push(req.url!)
    res.writeHead(200, { 'content-type': 'text/html' }).end(page('<button onclick="fetch(\'/bought\')">Buy</button>'))
  })
  let loads = 0
  const own = await listen((req, res) => {
    if (req.url === '/leave') return res.writeHead(302, { location: `${other.origin}/` }).end()
    if (req.url === '/stopped') loads++
    res.writeHead(200, { 'content-type': 'text/html' }).end(page(`<button onclick="location.href='${req.url === '/link' ? other.origin : '#done'}'">Go</button>`))
  })
  const service = spawn(process.execPath, [resolve(import.meta.dirname, '../../dist/cli.js'), 'serve'], { stdio: ['ignore', 'pipe', 'ignore'] })
  const run = (path: string, signal?: AbortSignal) =>
    fetch('http://localhost:4780/run', { method: 'POST', signal, headers: { origin: own.origin, 'content-type': 'application/json' }, body: JSON.stringify({ url: own.origin + path, device: 'desktop', network: 'none', cpu: 1, runs: 1, click: 'button' }) })
  const last = async (res: Response) => JSON.parse((await res.text()).trim().split('\n').at(-1)!)
  try {
    await new Promise((ready) => service.stdout.once('data', ready))

    const stop = new AbortController()
    setTimeout(() => stop.abort(), 50)
    await assert.rejects(run('/stopped', stop.signal))
    let res = await run('/')
    for (let i = 0; res.status === 409 && i < 30; i++) {
      await sleep(200)
      res = await run('/')
    }
    assert.ok((await last(res)).result, 'a page that stays is tested, also when it changes its own address')
    assert.equal(loads, 0, 'the stopped test never loads its page')

    for (const path of ['/leave', '/link']) assert.match((await last(await run(path))).error, /went to another site/, path)
    assert.deepEqual(elsewhere, [], 'the other site gets no request')
  } finally {
    service.kill()
    other.server.close()
    own.server.close()
  }
})
