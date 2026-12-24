import { METRICS } from './score.ts'
import type { Delta, MetricName, Report, Spread, Summary } from './types.ts'

// Changes below these are noise whatever the percentage says.
const FLOOR: Record<MetricName, number> = { LCP: 50, INP: 16, CLS: 0.01, FCP: 50, TTFB: 50 }

export function spreadOf(values: number[]): Spread {
  const sorted = [...values].sort((a, b) => a - b)
  const last = sorted.length - 1
  return { median: sorted[Math.floor(last / 2)], low: sorted[Math.floor(last / 4)], high: sorted[Math.ceil((last * 3) / 4)], min: sorted[0], max: sorted[sorted.length - 1] }
}

export const summarize = (r: Report): Summary =>
  r.spread ?? Object.fromEntries(r.metrics.map((m) => [m.name, spreadOf([m.value])]))

/** "same" when the change is under 10%, or when the middle halves of the two sets of runs overlap. */
export function compare(before: Summary, after: Summary): Delta[] {
  return METRICS.flatMap((name) => {
    const [a, b] = [before[name], after[name]]
    if (!a || !b) return []
    const change = b.median - a.median
    const overlap = a.low <= b.high && b.low <= a.high
    const same = Math.abs(change) < FLOOR[name] || Math.abs(change) < a.median * 0.1 || overlap
    return [{ name, before: a.median, after: b.median, verdict: same ? 'same' : change > 0 ? 'worse' : 'better' } satisfies Delta]
  })
}
