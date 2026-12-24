import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import { LAB, readLab, type LabMessage, type LabRequest, type LabResult } from '../core/lab.ts'
import type { Report } from '../core/types.ts'

const hostOf = (address: string) => (URL.canParse(address) ? new URL(address).hostname : '')
/** Names that always mean this machine. */
export const isLocal = (address: string) => /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/.test(hostOf(address))

const MAX_BODY = 4096
const MAX_REPORTS = 20

async function bodyOf(req: IncomingMessage) {
  let text = ''
  for await (const chunk of req) {
    text += chunk
    if (text.length > MAX_BODY) return
  }
  try {
    return JSON.parse(text) as unknown
  } catch {
    return
  }
}

export interface Service {
  test(request: LabRequest, say: (progress: string) => void, signal: AbortSignal): Promise<Report>
  html(report: Report): string
}

/**
 * Lets the widget of a local page test that same page. Any website can send requests to this machine, so
 * a request counts only when it comes from a local page, and only for an address of that page's own origin.
 */
export function createService(service: Service) {
  const reports = new Map<string, string>()
  let busy = false

  return createServer(async (req, res) => {
    const refuse = (status: number, text: string) => void res.writeHead(status, { 'content-type': 'text/plain' }).end(text)
    // Another name that points to this machine is an attack (DNS rebinding).
    if (!isLocal(`http://${req.headers.host}`)) return refuse(403, 'Only for this machine')

    const id = /^\/report\/([\w-]+)$/.exec(req.url ?? '')?.[1]
    if (req.method === 'GET' && id) {
      const page = reports.get(id)
      if (!page) return refuse(404, 'This report is gone. Run the test again.')
      return void res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(page)
    }

    const origin = req.headers.origin ?? ''
    if (!isLocal(origin)) return refuse(403, 'Only pages on localhost can use this service')
    res.setHeader('access-control-allow-origin', origin)
    res.setHeader('vary', 'origin')
    if (req.method === 'OPTIONS') return void res.writeHead(204, { 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type', 'access-control-allow-private-network': 'true' }).end()
    if (req.method !== 'POST' || req.url !== '/run') return refuse(404, 'Not found')
    if (!req.headers['content-type']?.startsWith('application/json')) return refuse(415, 'Send JSON')
    const request = readLab(await bodyOf(req))
    if (typeof request === 'string') return refuse(400, request)
    if (new URL(request.url).origin !== origin) return refuse(403, 'A page can only test its own site')
    // Two tests at once would slow each other down.
    if (busy) return refuse(409, 'Another test is running. Try again when it is done.')

    busy = true
    const stop = new AbortController()
    res.on('close', () => stop.abort())
    const send = (message: LabMessage) => res.write(`${JSON.stringify(message)}\n`)
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' })
    try {
      const report = await service.test(request, (progress) => send({ progress }), stop.signal)
      const key = randomUUID()
      reports.set(key, service.html(report))
      if (reports.size > MAX_REPORTS) reports.delete(reports.keys().next().value!)
      const values = Object.fromEntries(Object.entries(report.spread ?? {}).map(([name, s]) => [name, s.median])) as LabResult['values']
      send({ result: { ...request, time: Date.now(), values, report: `${LAB}/report/${key}` } })
    } catch (e) {
      send({ error: (e as Error).message.split('\n')[0] })
    } finally {
      busy = false
      res.end()
    }
  })
}
