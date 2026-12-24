import type { Finding, PageError, Resource } from './types.ts'
import { fileName } from './diagnose.ts'

declare global {
  /** One list for the page, so the early script and the widget do not both count an error. */
  var __PULSEWHARF_ERRORS__: { list: PageError[]; listeners: Set<() => void> } | undefined
}

const KEEP = 50

/** Starts listening. Errors from before this call are not known, so it should run as early as possible. */
export function watchErrors() {
  if (typeof window === 'undefined') return { list: [], listeners: new Set<() => void>() }
  if (globalThis.__PULSEWHARF_ERRORS__) return globalThis.__PULSEWHARF_ERRORS__
  const store = { list: [] as PageError[], listeners: new Set<() => void>() }
  globalThis.__PULSEWHARF_ERRORS__ = store

  const add = (e: Omit<PageError, 'count' | 'time'>) => {
    // Browsers report this one for harmless timing; nothing is broken.
    if (/^ResizeObserver loop/.test(e.message)) return
    const same = store.list.find((x) => x.kind === e.kind && x.message === e.message && x.file === e.file && x.line === e.line && x.url === e.url)
    if (same) same.count++
    else if (store.list.length < KEEP) store.list.push({ ...e, count: 1, time: performance.now() })
    for (const tell of store.listeners) tell()
  }
  const text = (reason: unknown) => {
    try {
      return reason instanceof Error ? `${reason.name}: ${reason.message}` : typeof reason === 'string' ? reason : (JSON.stringify(reason) ?? String(reason))
    } catch {
      return String(reason)
    }
  }
  const stack = (reason: unknown) => (reason instanceof Error ? reason.stack?.split('\n').filter((l) => /^\s*at |@/.test(l)).slice(0, 6).map((l) => l.trim()) : undefined)

  addEventListener('error', (e: Event) => {
    if (e instanceof ErrorEvent) return add({ kind: 'error', message: (e.error ? text(e.error) : e.message).slice(0, 500), file: e.filename || undefined, line: e.lineno || undefined, stack: stack(e.error) })
    // Files that fail to load do not bubble; the capture phase still sees them.
    const el = e.target as (Element & { src?: string; href?: string; currentSrc?: string }) | null
    const url = el?.currentSrc || el?.src || el?.href
    if (url && el) add({ kind: 'load', message: `<${el.localName}> could not load`, url: url.startsWith('data:') ? url.slice(0, 80) : url })
  }, true)
  addEventListener('unhandledrejection', (e) => add({ kind: 'rejection', message: text(e.reason).slice(0, 500), stack: stack(e.reason) }))
  return store
}

// 418 to 425 are the numbers production builds print instead of the hydration messages.
const isHydration = (message: string) => /hydrat|server rendered (html|text)|Minified React error #(418|419|421|422|423|425)\b/i.test(message)

// redact() numbers the queries in the order it meets them, so the numbers differ from load to load.
const steady = (text: string) => text.replace(/\?…\d+/g, '?…')
export const errorId = (e: PageError) => `${e.kind}:${steady(e.message).slice(0, 120)}:${steady(e.url ?? '')}`

export interface ErrorFinding extends Finding {
  id: string
  tone: 'poor' | 'needs-improvement'
  error: PageError
}

export function auditErrors(errors: PageError[], resources: Resource[]): ErrorFinding[] {
  const answered = new Set(resources.filter((r) => (r.status ?? 0) >= 400).map((r) => r.url))
  const ids = new Map<string, number>()
  const idOf = (error: PageError) => {
    const id = errorId(error)
    const n = (ids.get(id) ?? 0) + 1
    ids.set(id, n)
    return n > 1 ? `${id}:${n}` : id
  }
  return errors.flatMap((error): ErrorFinding[] => {
    const where = error.file ? ` at ${fileName(error.file)}${error.line ? `:${error.line}` : ''}` : ''
    const times = error.count > 1 ? `, ${error.count} times` : ''
    const base = { cost: 0, certainty: 'fact' as const, error, id: idOf(error) }
    if (error.kind === 'load') {
      // The network check already reports files the server refused.
      if (answered.has(error.url!)) return []
      return [{ ...base, title: 'A file could not load', tone: 'needs-improvement', evidence: `${error.message}: ${error.url}${times}`, fix: 'Check the address, the network and the content security policy.' }]
    }
    if (isHydration(error.message)) return [{ ...base, title: 'Server and browser render different content', tone: 'poor', evidence: `${error.message}${times}`, fix: 'Do not read the time, random values, window or localStorage while rendering. Read them in an effect, after hydration.' }]
    if (error.message === 'Script error.') return [{ ...base, title: 'An error in a script from another site', tone: 'needs-improvement', evidence: `The browser hides the details${times}.`, fix: 'Add crossorigin="anonymous" to the script tag, and allow this site in the CORS headers of the script, to see the message.' }]
    return [{ ...base, title: error.kind === 'rejection' ? 'A promise failed and nothing handled it' : 'JavaScript error', tone: 'poor', evidence: `${error.message}${where}${times}`, fix: error.kind === 'rejection' ? 'Handle the failure where the promise is created, and show the user what happened.' : 'Fix the cause at the place in the stack that belongs to the app.' }]
  })
}
