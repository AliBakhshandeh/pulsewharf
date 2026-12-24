import { kb } from './diagnose.ts'
import type { Finding, MemoryFacts } from './types.ts'

/** Chrome keeps compiled code and timings of its own, so a healthy page also grows by some tens of kB. */
const HEAP_NOISE = 100_000

/** Average growth per step, or 0 when it does not grow in at least three of four steps. */
export function growth(values: number[]): number {
  if (values.length < 4) return 0
  const steps = values.slice(1).map((v, i) => v - values[i])
  return steps.filter((s) => s > 0).length >= steps.length * 0.75 ? Math.max(0, (values.at(-1)! - values[0]) / steps.length) : 0
}

export function auditMemory(m: MemoryFacts | undefined): Finding[] {
  if (!m) return []
  const out: Finding[] = []
  if (m.cycles) {
    const nodes = growth(m.cycles.map((c) => c.nodes))
    const listeners = growth(m.cycles.map((c) => c.listeners))
    const heap = growth(m.cycles.map((c) => c.heap))
    const parts = [nodes >= 1 && `${Math.round(nodes)} DOM nodes`, listeners >= 0.9 && `${Math.round(listeners)} event listeners`, heap > HEAP_NOISE && `${kb(heap)} of memory`].filter(Boolean)
    if (parts.length) out.push({ title: 'Memory is not freed', cost: heap, certainty: nodes >= 1 || listeners >= 0.9 ? 'fact' : 'guess', evidence: `Each round of ${m.steps!.join(', ')} left behind ${parts.join(', ')}, after garbage collection.`, fix: 'Remove listeners, timers, observers and subscriptions in the cleanup of the component that adds them, and do not keep removed elements in variables.' })
  }
  for (const [path, visits] of Map.groupBy(m.visits ?? [], (v) => v.path)) {
    const nodes = growth(visits.map((v) => v.nodes))
    if (nodes >= 1) out.push({ title: 'The page gets larger on every visit', cost: nodes, certainty: 'guess', evidence: `${path} had ${visits[0].nodes} elements on the first visit and ${visits.at(-1)!.nodes} on visit ${visits.length}.`, fix: 'Check that menus, dialogs and tooltips are removed when their page is left.' })
  }
  return out
}

/** Counts elements after each client-side page change. */
export function watchVisits(onChange: () => void) {
  const visits: NonNullable<MemoryFacts['visits']> = []
  const heap = () => (performance as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize
  const add = () => {
    visits.push({ path: location.pathname, nodes: document.querySelectorAll('*').length, heap: heap() })
    if (visits.length > 200) visits.shift()
    onChange()
  }
  let path = location.pathname
  let timer: ReturnType<typeof setTimeout> | undefined
  const later = () => {
    clearTimeout(timer)
    // The new page needs a moment to finish drawing.
    timer = setTimeout(add, 1500)
  }
  later()
  const navigation = (globalThis as { navigation?: EventTarget }).navigation
  navigation?.addEventListener('currententrychange', () => {
    if (location.pathname === path) return
    path = location.pathname
    later()
  })
  return visits
}
