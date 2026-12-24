import { HOST, selectorOf } from './dom.ts'
import type { Interaction, ScriptRun } from './types.ts'

interface EventEntry extends PerformanceEventTiming {
  interactionId: number
}
interface FrameEntry extends PerformanceEntry {
  styleAndLayoutStart: number
  scripts: (PerformanceEntry & { sourceURL: string; sourceFunctionName: string; sourceCharPosition: number; invoker: string; forcedStyleAndLayoutDuration: number })[]
}

const KEEP = 20
const has = (type: string) => PerformanceObserver.supportedEntryTypes.includes(type)

export const inpSupported = () => has('event') && 'interactionId' in PerformanceEventTiming.prototype

/** Slow frames and the scripts in them. */
export function watchFrames(onFrame: () => void) {
  const frames: FrameEntry[] = []
  const add = (entries: PerformanceEntryList) => {
    frames.push(...(entries as FrameEntry[]))
    if (frames.length > 500) frames.splice(0, frames.length - 500)
  }
  let observer: PerformanceObserver | undefined
  if (has('long-animation-frame')) {
    observer = new PerformanceObserver((list) => {
      add(list.getEntries())
      onFrame()
    })
    observer.observe({ type: 'long-animation-frame', buffered: true })
  }
  const between = (from: number, to: number) => frames.filter((f) => f.startTime < to && f.startTime + f.duration > from)
  return {
    drain: () => add(observer?.takeRecords() ?? []),
    scripts: (from: number, to: number): ScriptRun[] =>
      between(from, to)
        .flatMap((f) => f.scripts)
        .filter((r) => r.startTime < to && r.startTime + r.duration > from)
        .map((r) => ({ file: r.sourceURL, fn: r.sourceFunctionName, char: r.sourceCharPosition, invoker: r.invoker, start: r.startTime, ms: r.duration, forcedLayoutMs: r.forcedStyleAndLayoutDuration }))
        .sort((a, b) => b.ms - a.ms)
        .slice(0, 10),
    layout: (from: number, to: number) =>
      between(from, to).reduce((sum, f) => sum + (f.styleAndLayoutStart ? Math.max(0, Math.min(f.startTime + f.duration, to) - Math.max(f.styleAndLayoutStart, from)) : 0), 0),
  }
}

/**
 * Interaction to Next Paint, measured here instead of by web-vitals because clicks on the widget
 * must not count, and web-vitals cannot leave them out.
 */
export function watchInteractions(frames: ReturnType<typeof watchFrames>, onEntry: () => void) {
  const groups = new Map<number, EventEntry[]>()
  const own = new Set<number>()
  // The target is read while the event runs: by the time its entry arrives the element is often gone.
  const targets = new Map<number, { own: boolean; selector: string; element: Element }>()

  const note = (e: Event) => {
    const path = e.composedPath()
    const element = path.find((n): n is Element => n instanceof Element)
    if (!element) return
    const isOwn = path.some((n) => n instanceof Element && n.localName === HOST)
    targets.set(e.timeStamp, { own: isOwn, selector: isOwn ? '' : selectorOf(element), element })
    if (targets.size > 100) targets.delete(targets.keys().next().value!)
  }
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'keydown', 'keyup']) addEventListener(type, note, { capture: true, passive: true })

  const targetOf = (e: PerformanceEventTiming) => {
    for (const [time, target] of targets) if (Math.abs(time - e.startTime) < 0.5) return target
  }
  const longest = (entries: EventEntry[]) => entries.reduce((a, b) => (b.duration > a.duration ? b : a))

  const add = (entries: PerformanceEntryList) => {
    for (const e of entries as EventEntry[]) {
      if (!e.interactionId || own.has(e.interactionId)) continue
      if (targetOf(e)?.own || (e.target instanceof Element && e.target.localName === HOST)) {
        own.add(e.interactionId)
        groups.delete(e.interactionId)
        continue
      }
      const group = groups.get(e.interactionId)
      if (group) group.push(e)
      else groups.set(e.interactionId, [e])
    }
    if (groups.size > KEEP) {
      const shortest = [...groups].sort((a, b) => longest(a[1]).duration - longest(b[1]).duration)
      for (const [id] of shortest.slice(0, groups.size - KEEP)) groups.delete(id)
    }
  }

  const observer = new PerformanceObserver((list) => {
    add(list.getEntries())
    onEntry()
  })
  if (inpSupported()) {
    observer.observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit)
    observer.observe({ type: 'first-input', buffered: true })
  }
  // A page restored from the back/forward cache starts a new visit.
  addEventListener('pageshow', (e) => e.persisted && groups.clear())

  function describe(entries: EventEntry[]): { interaction: Interaction; element?: Element } {
    const main = longest(entries)
    const end = main.startTime + main.duration
    // Event durations are rounded to 8 ms, so entries this close belong to the same paint.
    const frame = entries.filter((e) => Math.abs(e.startTime + e.duration - end) <= 8)
    const processingStart = Math.max(main.startTime, Math.min(...frame.map((e) => e.processingStart)))
    const processingEnd = Math.min(end, Math.max(processingStart, ...frame.map((e) => e.processingEnd)))
    const target = entries.map(targetOf).find(Boolean)
    const element = target?.element ?? (entries.map((e) => e.target).find((t) => t instanceof Element) as Element | undefined)
    return {
      element,
      interaction: {
        // A slow click also makes its pointer events slow; "click" is the name people know.
        type: frame.find((e) => e.name === 'click')?.name ?? main.name,
        selector: target?.selector ?? (element ? selectorOf(element) : 'an element that is gone'),
        start: main.startTime,
        duration: main.duration,
        phases: [
          { label: 'Input delay', ms: processingStart - main.startTime },
          { label: 'Processing', ms: processingEnd - processingStart },
          { label: 'Presentation', ms: end - processingEnd },
        ],
        scripts: frames.scripts(main.startTime, end),
        layoutMs: frames.layout(processingEnd, end),
      },
    }
  }

  return {
    /** Slowest first, starting with the one that sets INP. */
    read() {
      add(observer.takeRecords())
      const sorted = [...groups.values()].sort((a, b) => longest(b).duration - longest(a).duration)
      const total = Math.max(sorted.length, ((performance as { interactionCount?: number }).interactionCount ?? 0) - own.size)
      // INP ignores one outlier for every 50 interactions.
      return sorted.slice(Math.min(sorted.length - 1, Math.floor(total / 50))).slice(0, 5).map(describe)
    },
  }
}
