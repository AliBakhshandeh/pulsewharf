import { ownRequests } from './dom.ts'
import type { MetricName, Report } from './types.ts'

// Tests of a page in a separate Chrome, with another device, network and CPU. A page cannot do that to
// itself, so the widget asks `pulsewharf serve` on the same machine.

export const DEVICES = { mobile: 'Mobile', desktop: 'Desktop' }
export const NETWORKS = { 'slow-4g': 'Slow 4G', 'fast-4g': 'Fast 4G', cable: '10 Mbit/s', none: 'No limit' }
export const CPUS = { 1: '1×', 4: '4×', 6: '6×' }

export type Device = keyof typeof DEVICES
export interface Speed {
  network: keyof typeof NETWORKS
  /** how many times slower than this machine */
  cpu: number
}
/** What Lighthouse uses for each device. */
export const SPEEDS: Record<Device, Speed> = { mobile: { network: 'slow-4g', cpu: 4 }, desktop: { network: 'cable', cpu: 1 } }

/** Enough for a median, short enough to wait for. */
export const RUNS = 3

export interface LabRequest extends Speed {
  url: string
  device: Device
  /** page loads to take the median of */
  runs: number
  /** clicked after loading, to measure INP */
  click?: string
}
export interface LabResult extends LabRequest {
  time: number
  /** medians */
  values: Partial<Record<MetricName, number>>
  /** address of the full report */
  report: string
}

export const LAB = 'http://localhost:4780'
export const SERVE = 'npx pulsewharf serve'

const hostOf = (address: string) => (URL.canParse(address) ? new URL(address).hostname : '')
/** Names that always mean this machine. The service tests nothing else. */
export const isLocal = (address: string) => /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/.test(hostOf(address))

export const isNetwork = (x: unknown): x is Speed['network'] => typeof x === 'string' && Object.hasOwn(NETWORKS, x)
/** Chrome accepts more, but beyond 20 a page only times out. */
export const isCpu = (x: unknown): x is number => typeof x === 'number' && x >= 1 && x <= 20

/** The request, or what is wrong with it. */
export function readLab(data: unknown): LabRequest | string {
  const { url, device, network, cpu, runs, click } = (data ?? {}) as Record<string, unknown>
  if (typeof url !== 'string' || !/^https?:/.test(url) || !URL.canParse(url)) return 'No valid page address'
  if (typeof device !== 'string' || !Object.hasOwn(DEVICES, device)) return 'Unknown device'
  if (!isNetwork(network)) return 'Unknown network'
  if (!isCpu(cpu)) return 'The CPU slowdown must be from 1 to 20'
  if (!Number.isInteger(runs) || (runs as number) < 1 || (runs as number) > 20) return 'The number of runs must be a whole number from 1 to 20'
  if (click !== undefined && typeof click !== 'string') return 'The click must be a CSS selector'
  return { url, device: device as Device, network, cpu, runs: runs as number, click: click?.trim() || undefined }
}

export type LabMessage = { progress: string } | { error: string } | { result: LabResult }

export const resultOf = (request: LabRequest, report: Report, address: string): LabResult => ({
  ...request,
  time: Date.now(),
  values: Object.fromEntries(Object.entries(report.spread ?? {}).map(([name, s]) => [name, s.median])),
  report: address,
})

/** Another way to run the tests than `pulsewharf serve`: the browser extension. */
export interface Lab {
  run: typeof runLab
  open(report: string): void
}

/** Thrown when nothing answers on this machine. */
export class NoService extends Error {}

export async function runLab(request: LabRequest, onProgress: (text: string) => void, signal: AbortSignal): Promise<LabResult> {
  const address = `${LAB}/run`
  ownRequests.add(address)
  let res: Response
  try {
    res = await fetch(address, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request), signal })
  } catch (e) {
    throw signal.aborted ? e : new NoService()
  }
  if (!res.ok || !res.body) throw new Error((await res.text()) || `The service answered ${res.status}`)
  // One JSON message per line.
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let rest = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) throw new Error('The service stopped before the test was finished')
    const lines = (rest + decoder.decode(value, { stream: true })).split('\n')
    rest = lines.pop()!
    for (const line of lines) {
      const message = JSON.parse(line) as LabMessage
      if ('error' in message) throw new Error(message.error)
      if ('result' in message) return message.result
      onProgress(message.progress)
    }
  }
}
