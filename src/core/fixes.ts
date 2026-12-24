import { compare, spreadOf } from './compare.ts'
import type { Issue } from './issues.ts'
import { format } from './score.ts'
import type { MetricName, Report } from './types.ts'

/** An issue someone is fixing, remembered across reloads. */
export interface Fix {
  id: string
  title: string
  label: string
  url: string
  /** milliseconds since 1970 */
  time: number
  metric?: MetricName
  value?: number
  count?: number
  /** INP: the element that has to be used again */
  selector?: string
}

export interface FixResult {
  tone: 'good' | 'needs-improvement' | 'poor' | 'info' | 'none'
  verdict: string
  detail: string
}

const KEY = 'pulsewharf:fixes'

export function savedFixes(): Fix[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(list) ? list.filter((f) => f && ['id', 'title', 'label', 'url'].every((k) => typeof f[k] === 'string') && typeof f.time === 'number') : []
  } catch {
    return []
  }
}

/** False when the storage is full or blocked. */
export function storeFixes(fixes: Fix[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(fixes.slice(0, 30)))
    return true
  } catch {
    return false
  }
}

/** These describe the page on screen; everything else describes the page that was loaded. */
const isLive = (label: string) => label === 'SEO' || label === 'Accessibility'
export const pageOf = (label: string, r: Report, here: string) => (isLive(label) ? here : r.url)

export const toFix = (i: Issue, r: Report, here: string, now: number): Fix => ({
  id: i.id, title: i.title, label: i.metric ?? i.label, url: pageOf(i.label, r, here), time: now, metric: i.metric, value: i.value, count: i.count,
  selector: i.metric === 'INP' ? r.metrics.find((m) => m.name === 'INP')?.interactions?.[0]?.selector : undefined,
})

/** What became of a fix on this page load. `loaded` is when this load started. */
export function checkFix(fix: Fix, r: Report, issues: Issue[], loaded: number): FixResult {
  if (fix.time > loaded) return { tone: 'none', verdict: 'Reload to check', detail: 'Change the code, then reload this page.' }
  const now = issues.find((i) => i.id === fix.id)

  if (fix.metric) {
    const m = r.metrics.find((x) => x.name === fix.metric)
    const again = fix.selector ? `Use ${fix.selector} again.` : 'Use the page as before.'
    if (!m || (fix.selector && !m.interactions?.some((i) => i.selector === fix.selector))) return { tone: 'none', verdict: 'Not tested yet', detail: fix.metric === 'INP' ? again : `${fix.metric} has no value yet.` }
    const change = `${fix.metric} ${format(fix.metric, fix.value!)} → ${format(fix.metric, m.value)}`
    if (!now) return { tone: 'good', verdict: 'Fixed', detail: `${change}. This cause is gone.` }
    const [delta] = compare({ [fix.metric]: spreadOf([fix.value!]) }, { [fix.metric]: spreadOf([m.value]) })
    return delta.verdict === 'better' ? { tone: 'needs-improvement', verdict: 'Better, not fixed', detail: `${change}. The cause is still there.` }
      : delta.verdict === 'worse' ? { tone: 'poor', verdict: 'Worse', detail: change }
      : { tone: 'poor', verdict: 'Not fixed', detail: `${change}. No real change.` }
  }

  if (isLive(fix.label)) {
    if (fix.label === 'SEO' ? !r.seo : !r.a11y) return { tone: 'none', verdict: 'Checking', detail: '' }
    if (!now) return { tone: 'good', verdict: 'Fixed', detail: 'The check passes now.' }
    if (fix.count && now.count && now.count !== fix.count) return { tone: now.count < fix.count ? 'needs-improvement' : 'poor', verdict: now.count < fix.count ? 'Better, not fixed' : 'Worse', detail: `${fix.count} → ${now.count} elements` }
    return { tone: 'poor', verdict: 'Not fixed', detail: 'The check still fails.' }
  }

  // An error or a slow request can still come later, so its absence proves little.
  if (!now) return { tone: 'info', verdict: 'Not seen so far', detail: 'Repeat the steps that caused it to be sure.' }
  return { tone: 'poor', verdict: 'Not fixed', detail: 'It happened again on this load.' }
}
