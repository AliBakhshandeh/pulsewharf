import type { MetricName, Rating } from './types.ts'

// Official Web Vitals thresholds: [good up to, poor above].
export const THRESHOLDS: Record<MetricName, [number, number]> = {
  LCP: [2500, 4000],
  INP: [200, 500],
  CLS: [0.1, 0.25],
  FCP: [1800, 3000],
  TTFB: [800, 1800],
}

export function rate(name: MetricName, value: number): Rating {
  const [good, poor] = THRESHOLDS[name]
  return value <= good ? 'good' : value <= poor ? 'needs-improvement' : 'poor'
}

// Standard normal CDF (Abramowitz & Stegun 26.2.17).
function cdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z))
  const poly = t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))))
  const tail = 0.3989422804 * Math.exp((-z * z) / 2) * poly
  return z >= 0 ? 1 - tail : tail
}

/** 0-100 on a log-normal curve: the "good" limit scores 90, the "poor" limit scores 50. */
export function score(name: MetricName, value: number): number {
  const [good, poor] = THRESHOLDS[name]
  const sigma = Math.log(poor / good) / 1.28155
  const raw = value <= 0 ? 100 : Math.round(100 * (1 - cdf(Math.log(value / poor) / sigma)))
  // Keep the number inside the colour band of the rating, so rounding never contradicts it.
  const [min, max] = { good: [90, 100], 'needs-improvement': [50, 89], poor: [0, 49] }[rate(name, value)]
  return Math.min(max, Math.max(min, raw))
}

export const METRICS: MetricName[] = ['LCP', 'INP', 'CLS', 'FCP', 'TTFB']

export function format(name: MetricName, value: number): string {
  if (name === 'CLS') return value.toFixed(value < 0.01 && value > 0 ? 4 : 2)
  return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`
}

export const MEANING: Record<MetricName, [name: string, text: string]> = {
  LCP: ['Main content', 'How long until the largest text or image is visible.'],
  INP: ['Response', 'How long the page takes to react to a click or key press.'],
  CLS: ['Stability', 'How much the content jumps around while it loads.'],
  FCP: ['First paint', 'How long the screen stays blank.'],
  TTFB: ['Server', 'How long until the first byte of the page arrives.'],
}
