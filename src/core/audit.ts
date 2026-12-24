import { fileName, kb, scriptName } from './diagnose.ts'
import type { Finding, PageFacts } from './types.ts'

const list = (items: string[]) => items.slice(0, 4).join(', ') + (items.length > 4 ? `, and ${items.length - 4} more` : '')

/** Problems in the page load as a whole that no single metric points at. */
export function audit({ longTasks, resources }: PageFacts): Finding[] {
  const out: Finding[] = []

  // Only the part of a task beyond 50 ms can make the page feel stuck.
  const blocked = longTasks.reduce((sum, t) => sum + t.duration - 50, 0)
  if (blocked > 200) {
    const worst = longTasks.reduce((a, b) => (b.duration > a.duration ? b : a))
    const who = worst.scripts[0]
    out.push({ title: 'Long tasks block the page', cost: blocked, certainty: 'fact', evidence: `${longTasks.length} task(s) blocked input for ${Math.round(blocked)} ms. The longest took ${Math.round(worst.duration)} ms${who ? `: ${scriptName(who)}` : ''}.`, fix: 'Split the work, load it later, or move it to a worker.' })
  }

  const plain = resources.filter((r) => r.detailed && r.encodedSize > 10_000 && r.encodedSize === r.decodedSize && /\.(m?js|css|svg|json)$/i.test(r.url.split(/[?#]/)[0]))
  if (plain.length) out.push({ title: 'Text files are sent uncompressed', cost: 0, certainty: 'fact', evidence: list(plain.map((r) => `${fileName(r.url)} ${kb(r.encodedSize)}`)), fix: 'Turn on Brotli or gzip on the server.' })

  return out
}
