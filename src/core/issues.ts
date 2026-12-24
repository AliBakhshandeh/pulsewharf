import { audit } from './audit.ts'
import { auditErrors } from './errors.ts'
import { auditMemory } from './memory.ts'
import { auditNetwork } from './network.ts'
import { diagnose } from './diagnose.ts'
import { format, rate } from './score.ts'
import type { Change, Finding, MetricName, PageError, Report } from './types.ts'

export interface Issue {
  /** stays the same when the list is rebuilt */
  id: string
  title: string
  tone: 'poor' | 'needs-improvement'
  certainty?: 'fact' | 'guess'
  /** where it hurts, for example "CLS 0.34" */
  label: string
  evidence: string
  fix: string
  metric?: MetricName
  value?: number
  change?: Change
  /** how many elements have this problem */
  count?: number
  error?: PageError
}

/** A failed check, said as a problem. */
const A11Y_TITLES: Record<string, string> = {
  'Text contrast': 'Text contrast is too low',
  'Buttons and links have a name': 'Buttons or links without a name',
  'Form fields have a label': 'Form fields without a label',
  'Frames have a title': 'Embedded frames without a title',
  'Controls work with the keyboard': 'Controls that the keyboard cannot use',
  'Hidden parts cannot get focus': 'Focus can go to hidden parts',
  'Focus order follows the page': 'Focus order is changed by tabindex',
  'Headings do not skip a level': 'Headings skip a level',
  'The page can be zoomed': 'Zooming is blocked',
}

const SEO_TITLES: Record<string, string> = {
  'Title and description appear once': 'Title or description appears more than once',
  'Headings have text': 'Headings without text',
  'Links have an address': 'Links without a real address',
  'Links say where they lead': 'Link text does not say where it leads',
  'Images fit their size': 'Images are much larger than shown',
  'Language versions (hreflang)': 'Language versions (hreflang) have mistakes',
}

/** Everything worth fixing in one list, most important first: errors, poor metrics, other metrics, page load, network, memory, accessibility, SEO. */
export function issuesOf(r: Report): Issue[] {
  const metrics = r.metrics
    .flatMap((m): Issue[] => {
      const value = r.spread?.[m.name]?.median ?? m.value
      const tone = rate(m.name, value)
      if (tone === 'good') return []
      const label = `${m.name} ${format(m.name, value)}`
      const causes = diagnose(m, m.page ?? r.page)
      if (!causes.length) return [{ id: `${m.name}:unknown`, title: `${m.name} is slow, cause unknown`, tone, label, metric: m.name, value, evidence: 'The recorded data does not show why.', fix: 'Reload and try again, or run the command line tool.' }]
      return causes.map((f) => ({ id: `${m.name}:${f.title}`, title: f.title, tone, certainty: f.certainty, label, evidence: f.evidence, fix: f.fix, metric: m.name, value, change: f.change }))
    })
    .sort((a, b) => Number(b.tone === 'poor') - Number(a.tone === 'poor'))
  const plain = (kind: string, label: string, list: Finding[]) =>
    list.map((f): Issue => ({ id: `${kind}:${f.title}`, title: f.title, tone: 'needs-improvement', certainty: f.certainty, label, evidence: f.evidence, fix: f.fix }))
  const errors = auditErrors(r.errors ?? [], r.page.resources)
    .map((f): Issue => ({ id: f.id, title: f.title, tone: f.tone, certainty: f.certainty, label: 'Error', evidence: f.evidence, fix: f.fix, error: f.error }))
    .sort((a, b) => Number(b.tone === 'poor') - Number(a.tone === 'poor'))
  const a11y = (r.a11y ?? [])
    .filter((c) => c.status !== 'pass')
    .sort((a, b) => Number(b.status === 'fail') - Number(a.status === 'fail'))
    .map((c): Issue => ({ id: `a11y:${c.title}`, title: A11Y_TITLES[c.title] ?? c.title, tone: c.status === 'fail' ? 'poor' : 'needs-improvement', label: 'Accessibility', evidence: c.found, fix: c.fix ?? '', change: c.change, count: c.count }))
  const seo = (r.seo ?? [])
    // One large image that slows LCP is already in the list, with the same fix.
    .filter((c) => c.status !== 'pass' && !(c.title === 'Images fit their size' && c.found.startsWith('1 of') && metrics.some((m) => m.title === 'Image is larger than the space it fills')))
    .sort((a, b) => Number(b.status === 'fail') - Number(a.status === 'fail') || b.weight - a.weight)
    .map((c): Issue => ({ id: `seo:${c.title}`, title: SEO_TITLES[c.title] ?? (c.found === 'missing' ? `${c.title} is missing` : `${c.title} needs attention`), tone: c.status === 'fail' ? 'poor' : 'needs-improvement', label: 'SEO', evidence: c.found, fix: c.fix ?? '', change: /^<[\s\S]*>$/.test(c.fix ?? '') ? { after: c.fix! } : undefined }))
  return [...errors, ...metrics, ...plain('load', 'Page load', audit(r.page)), ...plain('network', 'Network', auditNetwork(r.page.resources)), ...plain('memory', 'Memory', auditMemory(r.memory)), ...a11y, ...seo]
}
