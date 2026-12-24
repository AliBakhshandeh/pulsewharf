import { rate, THRESHOLDS } from './score.ts'
import type { Finding, Interaction, PageFacts, Resource, ScriptRun, Snapshot } from './types.ts'

/** A phase shorter than this is not worth reporting. */
const MIN_MS = 200

export const kb = (bytes: number) => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.round(bytes / 1e3)} kB`)
export const fileName = (url: string) => url.split(/[?#]/)[0].split('/').filter(Boolean).pop() ?? url
const ms = (n: number) => `${Math.round(n)} ms`
const phase = (s: Snapshot, label: string) => s.phases.find((p) => p.label === label)?.ms ?? 0

/** Timer noise allowed when asking whether something ended inside a window. */
const SLACK_MS = 10

// Only files still loading inside [from, to] can have delayed a paint that happened at `to`.
function blockingFinding(page: PageFacts, from: number, to: number): Finding | undefined {
  const blocking = page.resources.filter((r) => r.blocking && r.end > from + SLACK_MS && r.end <= to + SLACK_MS).sort((a, b) => b.end - a.end)
  if (!blocking.length) return
  return {
    title: 'Render-blocking files delay the paint',
    cost: Math.min(blocking[0].end, to) - from,
    certainty: 'fact',
    evidence: blocking.slice(0, 4).map((r) => `${fileName(r.url)} finished at ${ms(r.end)}`).join(', '),
    fix: 'Add defer or async to scripts, inline critical CSS, and load the rest later.',
  }
}

function longTaskFinding(page: PageFacts, from: number, to: number): Finding | undefined {
  const overlaps = page.longTasks.map((t) => Math.min(t.start + t.duration, to) - Math.max(t.start, from)).filter((n) => n > 0)
  const busy = overlaps.reduce((a, b) => a + b, 0)
  if (busy < MIN_MS) return
  return { title: 'Main thread is busy before the paint', cost: busy, certainty: 'fact', evidence: `${overlaps.length} long task(s) took ${ms(busy)} of the wait for the paint.`, fix: 'Split or defer the JavaScript that runs during load.' }
}

function firstByteFinding(page: PageFacts, spent: number): Finding {
  const worst = [...page.ttfbPhases].sort((a, b) => b.ms - a.ms)[0]
  const [title, fix] =
    worst?.label === 'Redirect and wait' ? ['Time is lost before the request is sent', 'Remove redirects, and check service worker startup.']
    : worst?.label === 'DNS' || worst?.label === 'Connection' ? ['Slow connection to the server', 'Use a CDN or a closer server, and check DNS and TLS setup.']
    : ['Slow first byte from the server', 'Cache the HTML (CDN or server cache) or speed up the work done before the response starts.']
  const parts = page.ttfbPhases.filter((p) => p.ms >= 1).map((p) => `${p.label} ${ms(p.ms)}`).join(', ')
  const timing = page.serverTiming.map((t) => `${t.label} ${ms(t.ms)}`).join(', ')
  return {
    title,
    cost: spent,
    certainty: 'fact',
    evidence: `First byte arrived after ${ms(spent)}.${parts ? ` ${parts}.` : ''}${timing ? ` Server-Timing: ${timing}.` : ''}`,
    fix,
  }
}

function sizeFindings(s: Snapshot, page: PageFacts, r: Resource, spent: number): Finding[] {
  if (!r.detailed) {
    return [{ title: 'Slow download, size hidden', cost: spent, certainty: 'guess', evidence: `${fileName(r.url)} is cross-origin without Timing-Allow-Origin.`, fix: 'Send Timing-Allow-Origin on that server to measure it.' }]
  }
  const out: Finding[] = []
  const size = r.encodedSize || r.decodedSize
  const { natural, shown, objectFit } = s.element ?? {}
  // How many file pixels there are per screen pixel. cover crops, so the tighter side counts; contain fits, so the other one does.
  let excess = 0
  // A vector image has no pixels to waste.
  const vector = r.contentType?.includes('svg') ?? /\.svg$/i.test(r.url.split(/[?#]/)[0])
  if (!vector && natural && shown && shown.width > 0 && shown.height > 0) {
    const x = natural.width / (shown.width * page.dpr)
    const y = natural.height / (shown.height * page.dpr)
    excess = objectFit === 'cover' ? Math.min(x, y) : objectFit === 'contain' ? Math.max(x, y) : x
  }
  if (natural && shown && excess > 1.5) {
    out.push({
      title: 'Image is larger than the space it fills',
      cost: spent,
      certainty: 'fact',
      evidence: `${natural.width}×${natural.height} file, shown at ${shown.width}×${shown.height} (screen density ${page.dpr}). ${kb(size)}.`,
      fix: 'Serve a smaller file with srcset and sizes.',
    })
  }
  if (size > 200_000 && /\.(png|jpe?g|gif)$/i.test(r.url.split(/[?#]/)[0])) {
    out.push({ title: 'Heavy image format', cost: spent, certainty: 'guess', evidence: `${fileName(r.url)} is ${kb(size)}.`, fix: 'Try AVIF or WebP.' })
  }
  if (!out.length) {
    out.push({ title: 'Slow download', cost: spent, certainty: 'guess', evidence: `${fileName(r.url)}, ${kb(size)}, took ${ms(spent)}.`, fix: 'Make the file smaller or serve it from a closer cache.' })
  }
  return out
}

function lcpFindings(s: Snapshot, page: PageFacts): Finding[] {
  const out: Finding[] = []
  const delay = phase(s, 'Load delay')
  const load = phase(s, 'Load time')
  const render = phase(s, 'Render delay')
  const { element, resource } = s

  if (element?.loading === 'lazy') {
    out.push({ title: 'The LCP image is lazy-loaded', cost: delay, certainty: 'fact', evidence: 'The element has loading="lazy", so the browser waits for layout before requesting it.', fix: 'Remove loading="lazy" and add fetchpriority="high".', change: { before: '<img loading="lazy">', after: '<img fetchpriority="high">' } })
  } else if (resource && delay > MIN_MS) {
    const how = resource.initiator === 'css' ? 'It is referenced from CSS.' : resource.initiator === 'script' ? 'It was requested by a script.' : ''
    out.push({ title: 'The LCP file is requested late', cost: delay, certainty: 'fact', evidence: `Request started at ${ms(resource.start)}. ${how}`.trim(), fix: 'Put it in the initial HTML or preload it, with fetchpriority="high".' })
  }
  if (resource && load > MIN_MS) out.push(...sizeFindings(s, page, resource, load))
  if (render > MIN_MS) {
    const measured = [blockingFinding(page, s.value - render, s.value), longTaskFinding(page, s.value - render, s.value)].filter((f) => f !== undefined)
    out.push(...measured)
    if (!measured.length) {
      out.push({ title: 'Element renders late', cost: render, certainty: 'guess', evidence: `${ms(render)} passed between the data being ready and the paint.`, fix: 'Check for client-side rendering, hidden-until-ready styles or web font loading.' })
    }
  }
  return out
}

/** An interaction has a much smaller budget than a page load. */
const MIN_INTERACTION_MS = 50

export const scriptName = (r: ScriptRun) =>
  `${r.fn || r.invoker || 'anonymous'}${r.file ? ` in ${fileName(r.file)}${r.char >= 0 ? ` (character ${r.char})` : ''}` : ''}`

function inpFindings(i: Interaction): Finding[] {
  const out: Finding[] = []
  let from = i.start
  const windows = i.phases.map((p) => {
    const start = from
    from += p.ms
    return { ...p, from: start, to: from }
  })
  for (const w of windows) {
    if (w.ms < MIN_INTERACTION_MS) continue
    const scripts = i.scripts
      .map((r) => ({ r, ms: Math.min(r.start + r.ms, w.to) - Math.max(r.start, w.from) }))
      .filter((x) => x.ms >= 5)
      .sort((a, b) => b.ms - a.ms)
    const who = scripts.slice(0, 3).map((x) => `${scriptName(x.r)} ${ms(x.ms)}`).join(', ')
    const drawing = w.label === 'Presentation' ? i.layoutMs : 0
    const known = Math.min(w.ms, scripts.reduce((sum, x) => sum + x.ms, 0) + drawing)
    // Naming a script is only a measured cause when it explains most of the wait.
    const certainty = known >= w.ms / 2 ? 'fact' : 'guess'
    const rest = w.ms - known >= MIN_INTERACTION_MS ? ` The browser did not say what took the other ${ms(w.ms - known)}.` : ''
    if (w.label === 'Input delay') {
      out.push({ title: 'The page was busy when the user acted', cost: w.ms, certainty, evidence: `Waited ${ms(w.ms)}.${who ? ` ${who}.` : ''}${rest}`, fix: 'Split long tasks, or run that work after the page is idle.' })
    } else if (w.label === 'Processing') {
      out.push({ title: 'The event handler is slow', cost: w.ms, certainty, evidence: `Handlers took ${ms(w.ms)}.${who ? ` ${who}.` : ''}${rest}`, fix: 'Update the screen first and move the rest to a later task or a worker.' })
    } else {
      out.push({ title: 'Drawing the result is slow', cost: w.ms, certainty, evidence: `${ms(w.ms)} after the handler, of which style and layout ${ms(i.layoutMs)}.${who ? ` ${who}.` : ''}${rest}`, fix: 'Change fewer elements at once, or use content-visibility on long lists.' })
    }
  }
  const forced = i.scripts.reduce((sum, r) => sum + r.forcedLayoutMs, 0)
  if (forced >= 30) {
    const worst = i.scripts.reduce((a, b) => (b.forcedLayoutMs > a.forcedLayoutMs ? b : a))
    out.push({ title: 'Code forces layout while it runs', cost: forced, certainty: 'fact', evidence: `${ms(forced)} of forced style and layout, mostly in ${scriptName(worst)}.`, fix: 'Read sizes first, then write styles. Do not alternate the two in a loop.' })
  }
  return out
}

function clsFindings(s: Snapshot): Finding[] {
  const groups = new Map<string, { cost: number; evidence: string[]; change?: Finding['change'] }>()
  for (const shift of s.shifts ?? []) {
    const image = shift.nearby.find((n) => n.kind === 'image')
    const font = shift.nearby.find((n) => n.kind === 'font')
    const key = image ? 'image' : font ? 'font' : 'insert'
    const group: { cost: number; evidence: string[]; change?: Finding['change'] } = groups.get(key) ?? { cost: 0, evidence: [] }
    if (image?.size?.width) group.change ??= { before: '<img>', after: `<img width="${image.size.width}" height="${image.size.height}">` }
    group.cost += shift.value
    const moved = shift.moved[0]
    const where = moved ? `${moved.selector} moved ${Math.round(Math.hypot(moved.toX - moved.fromX, moved.toY - moved.fromY))} px` : 'an element that is gone moved'
    group.evidence.push(`${where} at ${ms(shift.time)} (${shift.value.toFixed(3)})${image || font ? ` after ${(image ?? font)!.label} loaded` : ''}`)
    groups.set(key, group)
  }
  const text: Record<string, [string, string]> = {
    image: ['Image without a reserved size', 'Set width and height attributes, or aspect-ratio in CSS.'],
    font: ['Text moves when a web font loads', 'Preload the font and match the fallback with size-adjust.'],
    insert: ['Content appears or grows above other content', 'Reserve the space with min-height or a placeholder.'],
  }
  // The shift is measured; what caused it is inferred from timing.
  return [...groups].map(([key, g]) => ({ title: text[key][0], cost: g.cost, certainty: 'guess', evidence: `${g.evidence.slice(0, 3).join('; ')}.`, fix: text[key][1], change: g.change }))
}

/** Causes for a metric that is not "good", largest cost first. */
export function diagnose(s: Snapshot, page: PageFacts): Finding[] {
  if (rate(s.name, s.value) === 'good') return []
  const out: Finding[] = []
  if (s.name === 'INP') out.push(...(s.interactions?.[0] ? inpFindings(s.interactions[0]) : []))
  else if (s.name === 'CLS') out.push(...clsFindings(s))
  else {
    const ttfb = s.name === 'TTFB' ? s.value : phase(s, 'TTFB')
    // For LCP and FCP the server only matters once it uses a real share of the budget.
    if (s.name === 'TTFB' || ttfb > THRESHOLDS.TTFB[0]) out.push(firstByteFinding(page, ttfb))
    if (s.name === 'LCP') out.push(...lcpFindings(s, page))
    if (s.name === 'FCP') {
      const rest = phase(s, 'First byte to paint')
      if (rest > MIN_MS) {
        const measured = [blockingFinding(page, ttfb, s.value), longTaskFinding(page, ttfb, s.value)].filter((f) => f !== undefined)
        out.push(...measured)
        if (!measured.length) out.push({ title: 'Slow first paint after the HTML arrived', cost: rest, certainty: 'guess', evidence: `${ms(rest)} from first byte to first paint.`, fix: 'Check for heavy HTML, client-side rendering or hidden content.' })
      }
    }
  }
  return out.sort((a, b) => b.cost - a.cost)
}
