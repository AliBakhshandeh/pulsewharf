// Runs inside the tested page before any of its own code.
import { runA11y } from '../core/a11y.ts'
import { collect } from '../core/collect.ts'
import { runSeo } from '../core/seo.ts'

if (window === window.top) {
  const collector = collect(() => {})
  Object.assign(window, { __pulsewharf: { report: () => collector.report('cli'), seo: async () => { const { checks, content } = await runSeo(); return { seo: checks, content } }, a11y: async () => (await runA11y()).checks } })
}
