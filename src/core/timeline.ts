import { fileName, kb, scriptName } from './diagnose.ts'
import { errorId } from './errors.ts'
import type { Issue } from './issues.ts'
import { isApi } from './network.ts'
import { format, rate } from './score.ts'
import type { Rating, Report } from './types.ts'

export const KINDS = ['File', 'API', 'Long task', 'Interaction', 'Shift', 'Error'] as const
export type Kind = (typeof KINDS)[number]

export interface TimelineItem {
  kind: Kind
  name: string
  start: number
  /** the same as start for something that has no length */
  end: number
  note: string
  /** why this one deserves a look */
  problem?: string
  /** starts of the ids of issues that can explain this, best first */
  causes?: string[]
}
export interface Stage {
  title: string
  start: number
  end: number
  /** rating of the metric that ends this stage; missing for the time after loading */
  tone?: Rating
  /** issues of this stage that no single event shows */
  causes?: string[]
  items: TimelineItem[]
}

/** The issue that says how to solve this. None means that it did no measurable harm. */
export const issueFor = (causes: string[] | undefined, issues: Issue[]): Issue | undefined => {
  for (const id of causes ?? []) {
    const found = issues.find((i) => i.id.startsWith(id))
    if (found) return found
  }
}

const both = (title: string) => [`FCP:${title}`, `LCP:${title}`]
const LCP_FILE = ['The LCP', 'Image is larger', 'Heavy image', 'Slow download'].map((t) => `LCP:${t}`)
const STAGE_CAUSES = {
  TTFB: ['TTFB:', ...['Slow first byte', 'Slow connection', 'Time is lost'].flatMap(both)],
  FCP: ['FCP:Slow first paint'],
  LCP: ['LCP:Element renders late'],
}

function itemsOf(r: Report): TimelineItem[] {
  const metric = (name: string) => r.metrics.find((m) => m.name === name)
  const interactions = metric('INP')?.interactions ?? []
  const lcpFile = metric('LCP')?.resource?.url
  return [
    ...r.page.resources.map((f): TimelineItem => {
      const api = isApi(f)
      const failed = (f.status ?? 0) >= 400
      return {
        kind: api ? 'API' : 'File', name: fileName(f.url), start: f.start, end: f.end, note: f.detailed ? kb(f.encodedSize) : 'size hidden',
        problem: failed ? `Failed ${f.status}` : f.blocking ? 'Blocks rendering' : f.url === lcpFile ? 'Main content' : api && f.end - f.start > 500 ? 'Slow' : undefined,
        causes: failed ? ['network:Requests failed'] : f.blocking ? both('Render-blocking') : f.url === lcpFile ? LCP_FILE : api ? ['network:Slow API'] : [],
      }
    }),
    ...r.page.longTasks.map((t): TimelineItem => ({ kind: 'Long task', name: t.scripts[0] ? scriptName(t.scripts[0]) : 'Unknown script', start: t.start, end: t.start + t.duration, note: '', problem: t.duration > 200 ? 'Page is stuck' : undefined, causes: [...(interactions.some((i) => i.start < t.start + t.duration && i.start + i.duration > t.start) ? ['INP:'] : []), 'load:Long tasks', ...both('Main thread')] })),
    ...interactions.map((i): TimelineItem => ({ kind: 'Interaction', name: `${i.type} on ${i.selector}`, start: i.start, end: i.start + i.duration, note: '', problem: i.duration > 200 ? 'Slow' : undefined, causes: ['INP:'] })),
    ...(metric('CLS')?.shifts ?? []).map((s): TimelineItem => ({ kind: 'Shift', name: `${s.moved[0]?.selector ?? 'Something'} moved`, start: s.time, end: s.time, note: s.nearby[0] ? `after ${s.nearby[0].label} loaded` : '', problem: s.value >= 0.01 ? `CLS ${format('CLS', s.value)}` : undefined, causes: [s.nearby.some((n) => n.kind === 'image') ? 'CLS:Image' : s.nearby.length ? 'CLS:Text moves' : 'CLS:Content appears'] })),
    ...(r.errors ?? []).map((e): TimelineItem => ({ kind: 'Error', name: e.message.slice(0, 160), start: e.time, end: e.time, note: '', problem: 'Error', causes: [errorId(e), 'network:Requests failed'] })),
  ].sort((a, b) => a.start - b.start)
}

/**
 * The page load as the visitor lives it. Each stage has its own time scale, so a click a minute
 * later does not squeeze the load into one corner.
 */
export function stagesOf(r: Report): Stage[] {
  const items = itemsOf(r)
  const names = { TTFB: 'Waiting for the server', FCP: 'Blank screen', LCP: 'Waiting for the main content' }
  const stages: Stage[] = []
  let from = 0
  for (const name of ['TTFB', 'FCP', 'LCP'] as const) {
    const value = r.metrics.find((m) => m.name === name)?.value
    if (value === undefined || value <= from) continue
    stages.push({ title: names[name], start: from, end: value, tone: rate(name, value), causes: STAGE_CAUSES[name], items: [] })
    from = value
  }
  const rest: Stage = { title: from ? 'After loading' : 'Recorded', start: from, end: Infinity, items: [] }
  for (const item of items) {
    // It belongs where it spent most of its time: a file requested just before the first paint is what the next stage waited for.
    const inside = (s: Stage) => Math.min(item.end, s.end) - Math.max(item.start, s.start)
    const at = [...stages, rest].reduce((a, b) => (inside(b) > inside(a) ? b : a))
    at.items.push(item)
  }
  if (rest.items.length) stages.push({ ...rest, end: Math.max(from + 1, ...rest.items.map((i) => i.end)) })
  return stages
}

/** The items worth showing first: those with a problem, then the longest. Order of time is kept. */
export function important(items: TimelineItem[], max: number): TimelineItem[] {
  if (items.length <= max) return items
  const top = new Set([...items].sort((a, b) => Number(!!b.problem) - Number(!!a.problem) || b.end - b.start - (a.end - a.start)).slice(0, max))
  return items.filter((i) => top.has(i))
}
