import { spreadOf } from './compare.ts'
import { type Device, NETWORKS, type Speed } from './lab.ts'
import { METRICS } from './score.ts'
import type { Report, Summary } from './types.ts'

const limits = (latency: number, down: number, up: number) => ({ offline: false, latency, downloadThroughput: (down * 1024) / 8, uploadThroughput: (up * 1024) / 8 })
/** Latency in ms, then kbit/s. Slow 4G and cable are the values of Lighthouse, fast 4G is the one of Chrome DevTools. */
export const LIMITS = { 'slow-4g': limits(562.5, 1474.56, 675), 'fast-4g': limits(165, 7910, 1318), cable: limits(40, 10_240, 10_240) }

export const speedNote = (o: Speed & { device: Device }) => {
  if (o.network === 'none' && o.cpu === 1) return 'No throttling: this machine is faster than most phones.'
  const network = o.network === 'none' ? 'full network speed' : NETWORKS[o.network].replace(/^S/, 's').replace(/^F/, 'f')
  return `Simulated ${o.device === 'desktop' ? 'desktop' : 'phone'}: ${network}${o.cpu > 1 ? `, CPU slowed ${o.cpu}×` : ''}.`
}

/** Parameters of Fetch.enable: only documents wait for an answer, so no other request is slowed. */
export const DOCUMENTS = { patterns: [{ urlPattern: '*', resourceType: 'Document' as const }] }

/**
 * Why a paused document may not load, or undefined when it may. A page asks for a test of its own site, but it
 * can redirect to another one, where the click of the test would be made with the user's login.
 */
export function leavesSite(asked: string, mainFrame: string, paused: { frameId: string; request: { url: string } }): string | undefined {
  const { origin } = new URL(paused.request.url)
  return paused.frameId === mainFrame && origin !== new URL(asked).origin ? `The page went to another site, ${origin}. Open that page to test it.` : undefined
}

/** One report out of several loads of a page, with the medians. SEO and accessibility are in the first load. */
export function combine(all: Report[]): Report {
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
  return { ...typical, metrics, errors, seo: all[0].seo, content: all[0].content, a11y: all[0].a11y, spread, runs: all.length }
}
