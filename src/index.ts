import { HOST } from './core/dom.ts'
import { watchErrors } from './core/errors.ts'
import type { Report } from './core/types.ts'
import { Pulsewharf } from './ui/widget.ts'

export interface Options {
  /** page loads of one mobile or desktop test, 1 to 20 */
  runs?: number
}

/** Adds the widget to the page once, or shows a finished report. Called again, it only applies the options. Does nothing on a server. */
export function mount({ runs }: Options = {}, report?: Report) {
  if (typeof window === 'undefined') return
  // Called from a script in <head>: there is no body to add the widget to yet.
  if (!document.body) {
    watchErrors()
    return document.addEventListener('DOMContentLoaded', () => mount({ runs }, report), { once: true })
  }
  const existing = document.querySelector<Pulsewharf>(HOST)
  if (existing) {
    if (runs !== undefined) existing.runs = runs
    return
  }
  if (!customElements.get(HOST)) customElements.define(HOST, Pulsewharf)
  const el = document.createElement(HOST) as Pulsewharf
  el.saved = report
  if (runs !== undefined) el.runs = runs
  document.body.append(el)
}

// A plain <script data-auto> tag needs no code at all.
if (typeof document !== 'undefined' && document.currentScript?.hasAttribute('data-auto')) {
  const embedded = document.getElementById('pulsewharf-report')?.textContent
  if (!embedded) watchErrors()
  const runs = document.currentScript.getAttribute('data-runs')
  const start = () => mount({ runs: runs ? Number(runs) : undefined }, embedded ? (JSON.parse(embedded) as Report) : undefined)
  if (document.readyState === 'complete') start()
  else addEventListener('load', start)
}
