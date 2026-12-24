import { auditErrors } from './errors.ts'
import { METRICS } from './score.ts'
import { seoScore } from './seo.ts'
import type { BudgetResult, Report, Resource } from './types.ts'

const kindOf = (r: Resource) => {
  const type = r.contentType ?? ''
  const path = r.url.split(/[?#]/)[0]
  return /javascript/.test(type) || /\.m?js$/i.test(path) ? 'js' : /css/.test(type) || /\.css$/i.test(path) ? 'css' : /^image\//.test(type) || /\.(png|jpe?g|gif|webp|avif|svg|ico)$/i.test(path) ? 'image' : 'other'
}
const size = (r: Report, kind?: string) => r.page.resources.filter((f) => !kind || kindOf(f) === kind).reduce((sum, f) => sum + f.encodedSize, 0) / 1000

/** Every limit is the highest value allowed, except seo, which is the lowest score allowed. */
const MEASURE: Record<string, (r: Report) => number | undefined> = {
  ...Object.fromEntries(METRICS.map((name) => [name, (r: Report) => r.spread?.[name]?.median ?? r.metrics.find((m) => m.name === name)?.value])),
  jsKb: (r) => size(r, 'js'),
  cssKb: (r) => size(r, 'css'),
  imageKb: (r) => size(r, 'image'),
  totalKb: (r) => size(r),
  requests: (r) => r.page.resources.length,
  errors: (r) => r.errors && auditErrors(r.errors, r.page.resources).length,
  accessibility: (r) => r.a11y?.filter((c) => c.status === 'fail').length,
  seo: (r) => r.seo && seoScore(r.seo),
}

export type Budget = Record<string, number>

export function readBudget(text: string): Budget {
  const value: unknown = JSON.parse(text)
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.keys(value).length) throw new Error('A budget is an object such as {"LCP": 2500, "jsKb": 300}')
  for (const [name, limit] of Object.entries(value)) {
    if (!Object.hasOwn(MEASURE, name)) throw new Error(`Unknown budget "${name}". Use ${Object.keys(MEASURE).join(', ')}`)
    if (typeof limit !== 'number' || !(limit >= 0)) throw new Error(`Budget "${name}" must be a number from 0 up`)
  }
  return value as Budget
}

export const checkBudget = (budget: Budget, r: Report): BudgetResult[] =>
  Object.entries(budget).map(([name, limit]) => {
    const actual = MEASURE[name](r)
    return { name, limit, actual, ok: actual !== undefined && (name === 'seo' ? actual >= limit : actual <= limit) }
  })

export const budgetText = (b: BudgetResult) => {
  const show = (n: number) => String(Math.round(n * 1000) / 1000)
  return `${b.name}: ${b.actual === undefined ? 'not measured' : show(b.actual)}, limit ${show(b.limit)}`
}
