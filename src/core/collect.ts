import { onCLS, onFCP, onLCP, onTTFB } from 'web-vitals/attribution'
import { factsOf, filePixels, HOST, isOwnFile, ownRequests, selectorOf } from './dom.ts'
import { inpSupported, watchFrames, watchInteractions } from './interactions.ts'
import { watchErrors } from './errors.ts'
import { watchVisits } from './memory.ts'
import { redact } from './redact.ts'
import { METRICS } from './score.ts'
import type { MetricName, PageFacts, Phase, Report, Resource, Shift, Snapshot } from './types.ts'

const has = (type: string) => PerformanceObserver.supportedEntryTypes.includes(type)

export const supported = (name: MetricName) =>
  name === 'LCP' ? has('largest-contentful-paint') : name === 'CLS' ? has('layout-shift') : name === 'INP' ? inpSupported() : name === 'FCP' ? has('paint') : true

/** web-vitals reports no paint metrics for a page that was hidden before it painted. */
export function loadedHidden() {
  const paint = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? Infinity
  return performance.getEntriesByType('visibility-state').some((e) => e.name === 'hidden' && e.startTime <= paint)
}

function toResource(e: PerformanceResourceTiming): Resource {
  return {
    url: e.name,
    initiator: e.initiatorType,
    start: e.startTime,
    end: e.responseEnd,
    firstByte: e.responseStart || undefined,
    transferSize: e.transferSize,
    encodedSize: e.encodedBodySize,
    decodedSize: e.decodedBodySize,
    blocking: (e as { renderBlockingStatus?: string }).renderBlockingStatus === 'blocking',
    detailed: e.responseStart > 0,
    status: (e as { responseStatus?: number }).responseStatus || undefined,
    contentType: (e as { contentType?: string }).contentType || undefined,
  }
}

// The widget's own script tag, so it never shows up as part of the page it measures.
const self = typeof document === 'undefined' ? undefined : (document.currentScript as HTMLScriptElement | null)?.src

const navigation = () => performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined

function ttfbPhases(): Phase[] {
  const nav = navigation()
  if (!nav) return []
  return [
    { label: 'Redirect and wait', ms: nav.domainLookupStart },
    { label: 'DNS', ms: nav.domainLookupEnd - nav.domainLookupStart },
    { label: 'Connection', ms: nav.connectEnd - nav.connectStart },
    { label: 'Server response', ms: nav.responseStart - nav.requestStart },
  ].map((p) => ({ ...p, ms: Math.max(0, p.ms) }))
}

interface LayoutShiftEntry extends PerformanceEntry {
  value: number
  sources: { node: Node | null; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly }[]
}

/** Images whose space the browser could not reserve before they loaded. */
const unsizedImages = () =>
  [...document.images].filter((img) => !(img.hasAttribute('width') && img.hasAttribute('height')) && !img.style.height && !img.style.aspectRatio)

const nameOf = (url: string) => url.split(/[?#]/)[0].split('/').pop() || url

const toShift = (e: LayoutShiftEntry): Shift => ({
  time: e.startTime,
  value: e.value,
  moved: e.sources.flatMap((s) => {
    const el = s.node instanceof Element ? s.node : s.node?.parentElement
    return el ? [{ selector: selectorOf(el), fromX: s.previousRect.x, toX: s.currentRect.x, fromY: s.previousRect.y, toY: s.currentRect.y }] : []
  }),
  nearby: [],
})

/** The files that arrived just before a shift. An image takes its size from its first bytes, a font needs the whole file. */
function filesNear(time: number, files: Resource[]): Shift['nearby'] {
  const arrived = (at: number, end: number) => at <= time + 20 && end > time - 300
  const images = unsizedImages().filter((img) => files.some((r) => r.url === img.currentSrc && arrived(r.firstByte ?? r.end, r.end)))
  const fonts = files.filter((r) => /\.(woff2?|ttf|otf)$/i.test(r.url.split(/[?#]/)[0]) && arrived(r.end, r.end))
  return [
    ...images.map((img) => ({ kind: 'image' as const, label: nameOf(img.currentSrc), size: { width: img.naturalWidth, height: img.naturalHeight } })),
    ...fonts.map((r) => ({ kind: 'font' as const, label: nameOf(r.url) })),
  ]
}

/** Dev servers ship unminified code and compile on request, so their numbers say little about production. */
const devServer = (files: Resource[]) => files.some((r) => /@vite\/client|webpack-hmr|hmr-client|hmr-runtime|%5Bturbopack%5D|\[turbopack\]|react-refresh/i.test(r.url))

export type Collector = ReturnType<typeof collect>

/** Starts measuring. Calls back each time a metric gets a value or a new one. Browser only. */
export function collect(onChange: () => void) {
  const snapshots = new Map<MetricName, Snapshot>()
  const elements = new Map<MetricName, Element | undefined>()
  const startPath = new URL(navigation()?.name ?? location.href, location.href).pathname
  let navigationType = navigation()?.type ?? 'navigate'

  const errors = watchErrors()
  errors.listeners.add(onChange)
  const visits = watchVisits(onChange)

  const tasks: { start: number; duration: number }[] = []
  const addTasks = (entries: PerformanceEntryList) => {
    for (const e of entries) tasks.push({ start: e.startTime, duration: e.duration })
    if (tasks.length > 500) tasks.splice(0, tasks.length - 500)
  }
  let taskObserver: PerformanceObserver | undefined
  if (has('longtask')) {
    taskObserver = new PerformanceObserver((list) => addTasks(list.getEntries()))
    taskObserver.observe({ type: 'longtask', buffered: true })
  }

  // An observer keeps receiving files after the browser's own 250-entry buffer is full.
  const files: Resource[] = []
  let truncated = false
  const addFiles = (entries: PerformanceEntryList) => {
    for (const e of entries as PerformanceResourceTiming[]) if (e.name !== self && !isOwnFile(e.name) && !(e.initiatorType === 'fetch' && ownRequests.has(e.name))) files.push(toResource(e))
    if (files.length > 2000) {
      // Keep the page load, drop the middle of a long session.
      files.splice(1000, files.length - 2000)
      truncated = true
    }
  }
  const fileObserver = new PerformanceObserver((list, _, options?: { droppedEntriesCount?: number }) => {
    if (options?.droppedEntriesCount) truncated = true
    addFiles(list.getEntries())
  })
  fileObserver.observe({ type: 'resource', buffered: true })

  let timer: ReturnType<typeof setTimeout> | undefined
  const scheduleInp = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      frames.drain()
      const slowest = interactions.read()
      if (!slowest.length) return
      const [{ interaction, element }] = slowest
      set({ name: 'INP', value: interaction.duration, phases: interaction.phases, interactions: slowest.map((s) => s.interaction) }, element)
    }, 100)
  }
  const frames = watchFrames(scheduleInp)
  const interactions = watchInteractions(frames, scheduleInp)

  function drain() {
    addFiles(fileObserver.takeRecords())
    addTasks(taskObserver?.takeRecords() ?? [])
    frames.drain()
  }

  // The browser can report a file after the shift it caused, so the files are matched when someone looks.
  function matchShifts() {
    addFiles(fileObserver.takeRecords())
    for (const shift of snapshots.get('CLS')?.shifts ?? []) if (!shift.nearby.length) shift.nearby = filesNear(shift.time, files)
  }

  function set(snapshot: Snapshot, element?: Element) {
    snapshots.set(snapshot.name, snapshot)
    elements.set(snapshot.name, element)
    onChange()
  }

  const opts = { reportAllChanges: true }

  let latest = 0
  onLCP(async (m) => {
    const a = m.attribution
    const element = (a.lcpEntry as { element?: Element } | undefined)?.element ?? undefined
    // On a page with little text our own button can be the largest paint. Chrome hides elements in a
    // shadow tree, so an unknown element painted after the widget appeared is taken to be ours.
    const drawn = document.querySelector(HOST)?.getAttribute('data-drawn')
    if (!element && drawn && m.value >= Number(drawn)) return
    const turn = ++latest
    const found = element && factsOf(element)
    if (found && element instanceof HTMLImageElement) found.natural = await filePixels(element)
    // A newer LCP may have arrived while the image was decoding.
    if (turn !== latest) return
    navigationType = m.navigationType as typeof navigationType
    set({
      name: 'LCP',
      value: m.value,
      phases: [
        { label: 'TTFB', ms: a.timeToFirstByte },
        { label: 'Load delay', ms: a.resourceLoadDelay },
        { label: 'Load time', ms: a.resourceLoadDuration },
        { label: 'Render delay', ms: a.elementRenderDelay },
      ],
      element: found,
      resource: a.lcpResourceEntry && toResource(a.lcpResourceEntry),
    }, element)
  }, opts)

  onFCP((m) => set({
    name: 'FCP',
    value: m.value,
    phases: [
      { label: 'TTFB', ms: m.attribution.timeToFirstByte },
      { label: 'First byte to paint', ms: m.attribution.firstByteToFCP },
    ],
  }), opts)

  onTTFB((m) => set({ name: 'TTFB', value: m.value, phases: ttfbPhases() }), opts)

  onCLS((m) => {
    const shifts = (m.entries as unknown as LayoutShiftEntry[]).map((e) => toShift(e)).sort((a, b) => b.value - a.value)
    const node = m.attribution.largestShiftSource?.node
    set({ name: 'CLS', value: m.value, phases: [], shifts }, node instanceof Element ? node : (node?.parentElement ?? undefined))
  }, opts)

  function page(): PageFacts {
    drain()
    return {
      dpr: devicePixelRatio,
      resources: [...files],
      truncated,
      ttfbPhases: ttfbPhases(),
      longTasks: tasks.map((t) => ({ ...t, scripts: frames.scripts(t.start, t.start + t.duration) })),
      serverTiming: (navigation()?.serverTiming ?? []).map((t) => ({ label: t.name, ms: t.duration })),
    }
  }

  return {
    element: (name: MetricName) => elements.get(name),
    /** the image that most likely caused the largest shift */
    shiftingImage() {
      matchShifts()
      const label = snapshots.get('CLS')?.shifts?.flatMap((s) => s.nearby).find((n) => n.kind === 'image')?.label
      return label === undefined ? undefined : unsizedImages().find((img) => nameOf(img.currentSrc) === label)
    },
    report(source: Report['source']): Report {
      const facts = page()
      matchShifts()
      const notes: string[] = []
      if (devServer(facts.resources)) notes.push('Dev server detected: these numbers are slower than production.')
      if (location.pathname !== startPath) notes.push(`Moved to ${location.pathname} without a page load. LCP, FCP and TTFB still describe ${startPath}.`)
      return redact<Report>({
        version: 1,
        source,
        url: location.origin + startPath,
        time: new Date().toISOString(),
        env: { userAgent: navigator.userAgent, viewport: { width: innerWidth, height: innerHeight }, navigationType, notes },
        page: facts,
        metrics: METRICS.flatMap((name) => snapshots.get(name) ?? []),
        errors: errors.list,
        memory: { visits },
      })
    },
  }
}
