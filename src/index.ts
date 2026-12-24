import { HOST } from './core/dom.ts'
import { watchErrors } from './core/errors.ts'
import type { Report } from './core/types.ts'
import { Pulsewharf } from './ui/widget.ts'

/** Adds the widget to the page once, or shows a finished report. Does nothing on a server. */
export function mount(report?: Report) {
  if (typeof window === 'undefined') return
  // Called from a script in <head>: there is no body to add the widget to yet.
  if (!document.body) {
    watchErrors()
    return document.addEventListener('DOMContentLoaded', () => mount(report), { once: true })
  }
  if (document.querySelector(HOST)) return
  if (!customElements.get(HOST)) customElements.define(HOST, Pulsewharf)
  const el = document.createElement(HOST) as Pulsewharf
  el.saved = report
  document.body.append(el)
}

// A plain <script data-auto> tag needs no code at all.
if (typeof document !== 'undefined' && document.currentScript?.hasAttribute('data-auto')) {
  const embedded = document.getElementById('pulsewharf-report')?.textContent
  if (!embedded) watchErrors()
  const start = () => mount(embedded ? (JSON.parse(embedded) as Report) : undefined)
  if (document.readyState === 'complete') start()
  else addEventListener('load', start)
}
