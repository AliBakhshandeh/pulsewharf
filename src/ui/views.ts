import { audit } from '../core/audit.ts'
import { isApi } from '../core/network.ts'
import { important, issueFor, KINDS, stagesOf, type Kind, type Stage } from '../core/timeline.ts'
import { growth } from '../core/memory.ts'
import type { Fix, FixResult } from '../core/fixes.ts'
import { fileName, kb, scriptName } from '../core/diagnose.ts'
import type { Issue } from '../core/issues.ts'
import { format, MEANING, rate, score, THRESHOLDS } from '../core/score.ts'
import { seoScore } from '../core/seo.ts'
import type { A11yCheck, BudgetResult, CodeReport, MemoryFacts, PageError, Delta, Finding, MetricName, PageFacts, ReactReport, Report, SeoCheck, Snapshot } from '../core/types.ts'
import { icon, type IconName } from './icons.ts'
import { DEFAULTS, isDefault, LAYOUTS, NAVS, THEMES, type Settings } from './settings.ts'
import { bar, button, donut, h, muted, table, type Child } from './dom.ts'

const ms = (n: number) => `${Math.round(n)} ms`

/** `tone` is a rating (good, needs-improvement, poor, none) or a kind (info, seo). */
export const chip = (tone: string, text: string) => h('span', { class: `chip ${tone}` }, text)

const certaintyChip = (certainty: Finding['certainty']) => (certainty === 'fact' ? chip('info', 'Measured') : chip('none', 'Likely'))
const issueChip = (i: Issue) => chip(i.metric ? i.tone : i.label === 'Error' ? 'poor' : i.label === 'SEO' || i.label === 'Accessibility' ? 'seo' : 'info', i.label)

const findings = (list: Finding[], none: string) =>
  list.length
    ? list.map((f) => h('article', {},
        h('strong', {}, f.title),
        certaintyChip(f.certainty),
        muted(f.evidence),
        h('p', {}, `Fix: ${f.fix}`),
      ))
    : [muted(none)]

export function metricView(s: Snapshot, r: Report, causes: Child[], highlight?: Child): HTMLElement {
  const max = Math.max(1, ...s.phases.map((p) => p.ms))
  const spread = r.spread?.[s.name]
  const file = s.resource
  const page = s.page ?? r.page
  return h('div', {},
    muted(MEANING[s.name][1]),
    hero(s.name, spread?.median ?? s.value),
    spread && muted(`Median of ${r.runs} runs, from ${format(s.name, spread.min)} to ${format(s.name, spread.max)}. The details below are from one run that measured ${format(s.name, s.value)}.`),
    s.element && h('pre', {}, `${s.element.selector}\n${s.element.html}`),
    file && muted([
      fileName(file.url),
      file.detailed ? `${kb(file.encodedSize || file.decodedSize)}${file.transferSize < file.encodedSize ? ', from cache' : ''}` : 'size hidden (cross-origin)',
      s.element?.natural && `${s.element.natural.width}×${s.element.natural.height} shown at ${s.element.shown?.width}×${s.element.shown?.height}`,
    ].filter(Boolean).join(' · ')),
    highlight,
    !!s.phases.length && h('h3', {}, 'Where the time went'),
    ...s.phases.map((p) => bar(p.label, 0, p.ms, max, p.ms === max, ms(p.ms))),
    h('h3', {}, 'Causes'),
    ...(causes.length ? causes : [muted('Within the good range.')]),
    ...(s.interactions ? interactions(s) : s.shifts ? shifts(s) : waterfall(s, page)),
  )
}

const interactions = (s: Snapshot) => [
  h('h3', {}, 'Slowest interactions'),
  table(['Event', 'Element', '#Time'], s.interactions!.map((i) => [i.type, i.selector, ms(i.duration)])),
]

const shifts = (s: Snapshot) => [
  h('h3', {}, 'Shifts'),
  s.shifts!.length
    ? table(['Moved', '#From', '#To', '#At', '#Score'], s.shifts!.slice(0, 10).map((x) => {
        const m = x.moved[0]
        return [m?.selector ?? 'element is gone', m ? `${Math.round(m.fromX)},${Math.round(m.fromY)}` : '–', m ? `${Math.round(m.toX)},${Math.round(m.toY)}` : '–', ms(x.time), x.value.toFixed(3)]
      }))
    : muted('Nothing moved.'),
]

function waterfall(s: Snapshot, page: PageFacts) {
  const hot = s.resource?.url
  const list = page.resources
    .filter((r) => r.start <= s.value)
    // The files most likely to matter: the LCP file, blocking files, then the slowest.
    .sort((a, b) => Number(b.url === hot) - Number(a.url === hot) || Number(b.blocking) - Number(a.blocking) || b.end - b.start - (a.end - a.start))
    .slice(0, 12)
    .sort((a, b) => a.start - b.start)
  const total = Math.max(s.value, ...list.map((r) => r.end))
  return [
    h('h3', {}, 'Waterfall'),
    page.truncated && muted('Some files are missing from this list: the browser stopped recording them.'),
    ...(list.length
      ? list.map((r) => bar(`${r.blocking ? '⛔ ' : ''}${fileName(r.url)}`, r.start, r.end - r.start, total, r.url === hot, `${Math.round(r.start)}–${Math.round(r.end)}`))
      : [muted('No files were requested before this point.')]),
  ]
}

export function performanceView(page: PageFacts, filter: string, onFilter: (text: string) => void) {
  const input = h('input', { type: 'search', 'aria-label': 'Filter files', placeholder: '.js', 'data-key': 'filter' }) as HTMLInputElement
  input.value = filter
  const rows = h('div')
  const draw = () => {
    const shown = page.resources.filter((r) => r.url.toLowerCase().includes(input.value.toLowerCase())).sort((a, b) => b.end - b.start - (a.end - a.start))
    rows.replaceChildren(
      table(['File', 'Type', '#Size', '#Time'], shown.slice(0, 100).map((r) => [h('span', { title: r.url }, fileName(r.url)), r.initiator, r.detailed ? kb(r.encodedSize) : 'hidden', ms(r.end - r.start)])),
      ...(shown.length > 100 ? [muted(`Showing the slowest 100 of ${shown.length}.`)] : []),
    )
  }
  input.oninput = () => {
    onFilter(input.value)
    draw()
  }
  draw()
  const tasks = [...page.longTasks].sort((a, b) => b.duration - a.duration).slice(0, 10)
  return h('div', {},
    h('h3', {}, 'Problems'),
    ...findings(audit(page), 'No problems found in the page load.'),
    h('h3', {}, 'Long tasks'),
    tasks.length ? table(['Script', '#At', '#Time'], tasks.map((t) => [t.scripts[0] ? scriptName(t.scripts[0]) : 'unknown', ms(t.start), ms(t.duration)])) : muted('None recorded.'),
    h('h3', {}, `Files (${page.resources.length})`),
    input,
    rows,
  )
}

export function seoView(checks: SeoCheck[]) {
  const value = seoScore(checks)
  const order = { fail: 0, warn: 1, pass: 2 }
  const look = { fail: ['poor', '✕ Fail'], warn: ['needs-improvement', '! Check'], pass: ['good', '✓ Pass'] }
  return h('div', {},
    h('div', { class: `big ${value >= 90 ? 'good' : value >= 50 ? 'needs-improvement' : 'poor'}` }, donut(value), h('span', {}, `${checks.filter((c) => c.status === 'pass').length} of ${checks.length} checks passed`)),
    ...[...checks].sort((a, b) => order[a.status] - order[b.status]).map((c) => h('article', { class: look[c.status][0] },
      h('strong', {}, c.title), chip(look[c.status][0], look[c.status][1]),
      muted(c.found),
      c.fix && h('p', {}, `Fix: ${c.fix}`),
    )),
  )
}

const problems = (rows: Child[], none: string) => (rows.length ? h('div', { class: 'lines' }, ...rows) : muted(none))

export function networkView(page: PageFacts, rows: Child[]) {
  const api = page.resources.filter(isApi)
  const groups = [...Map.groupBy(api, (r) => r.url)].map(([url, all]) => ({ url, all, slowest: Math.max(...all.map((r) => r.end - r.start)) })).sort((a, b) => b.slowest - a.slowest)
  return h('div', {},
    problems(rows, 'No network problems found.'),
    h('h3', {}, `API requests (${api.length})`),
    groups.length
      ? table(['Address', 'Status', '#Size', '#Slowest'], groups.slice(0, 60).map(({ url, all, slowest }) => {
          const bad = all.find((r) => (r.status ?? 0) >= 400)
          const last = all.at(-1)!
          const status = bad?.status ?? last.status
          return [h('span', { title: url }, `${fileName(url)}${all.length > 1 ? ` ×${all.length}` : ''}`), chip(bad ? 'poor' : status ? 'good' : 'none', String(status ?? 'hidden')), last.detailed ? kb(last.encodedSize) : 'hidden', chip(slowest > 500 ? 'needs-improvement' : 'good', ms(slowest))]
        }))
      : muted('The page has sent no API requests.'),
  )
}

export const errorsView = (errors: PageError[], rows: Child[]) =>
  h('div', {},
    problems(rows, 'No errors seen.'),
    !!errors.length && h('h3', {}, 'In order'),
    !!errors.length && table(['#At', 'Message', '#Times'], errors.map((e) => [ms(e.time), e.message, String(e.count)])),
    muted('Errors from before the tool started are missing. The React hook starts it earliest.'),
  )

export const a11yView = (checks: A11yCheck[], rows: Child[]) =>
  h('div', {},
    problems(rows, 'The automatic checks found no problem.'),
    h('h3', {}, 'Checks'),
    ...checks.map((c) => h('div', { class: 'check' }, h('span', { class: 'grow' }, c.title), c.status === 'pass' ? chip('good', '✓ Pass') : chip(c.status === 'fail' ? 'poor' : 'needs-improvement', `${c.status === 'fail' ? '✕' : '!'} ${c.count}`))),
    muted('These checks look at what is on screen now. They find only part of all problems, so also try the page with a keyboard and a screen reader.'),
  )

export function memoryView(m: MemoryFacts, rows: Child[]) {
  const mb = (n?: number) => (n === undefined ? '–' : `${(n / 1e6).toFixed(1)} MB`)
  return h('div', {},
    problems(rows, 'No growth found so far.'),
    m.cycles && h('h3', {}, `After each round of ${m.steps!.join(', ')}`),
    m.cycles && table(['#Round', '#Memory', '#DOM nodes', '#Listeners'], m.cycles.map((c, i) => [String(i + 1), mb(c.heap), String(c.nodes), String(c.listeners)])),
    !!m.visits?.length && h('h3', {}, 'After each page change'),
    !!m.visits?.length && table(['Page', '#Elements', '#Memory'], m.visits.slice(-30).map((v) => [v.path, String(v.nodes), mb(v.heap)])),
    !m.cycles && muted(`Go to another page and back at least four times without reloading. ${growth(m.visits?.map((v) => v.heap ?? 0) ?? []) ? 'Memory is rising, but the browser may still free it. ' : ''}For a firm answer use the command line tool with --memory, which frees unused memory before it measures.`),
  )
}

export function budgetView(budget: BudgetResult[]) {
  const show = (n?: number) => (n === undefined ? 'not measured' : String(Math.round(n * 1000) / 1000))
  return table(['Budget', '#Limit', '#Actual', 'Result'], budget.map((b) => [b.name, show(b.limit), show(b.actual), chip(b.ok ? 'good' : 'poor', b.ok ? '✓ ok' : '✕ over')]))
}

export function fixesView(fixes: { fix: Fix; result: FixResult }[], elsewhere: number, remove: (f: Fix) => void) {
  return h('div', {},
    ...fixes.map(({ fix, result }) => h('article', { class: 'fix-row' },
      h('div', { class: 'grow' }, h('div', { class: 'chips' }, chip(result.tone, result.verdict), chip('none', fix.label)), h('strong', {}, fix.title), !!result.detail && muted(result.detail)),
      button('Remove', `remove-${fix.id}`, () => remove(fix), { 'aria-label': `Stop checking: ${fix.title}` }),
    )),
    !fixes.length && muted('Open an issue and press "Copy prompt" or "Track". After you change the code and reload, the result is shown here.'),
    elsewhere > 0 && muted(`${elsewhere} more on other pages. Open those pages to check them.`),
    !!fixes.length && muted('One load can vary. For a firm answer compare with the command line tool.'),
  )
}

export interface TimelineState {
  kind?: Kind
  /** stages where every row is shown */
  full: string[]
}
const kindClass = (kind: Kind) => `k-${kind.toLowerCase().replace(' ', '-')}`
const seconds = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(2)} s` : ms(n))

export function timelineView(r: Report, issues: Issue[], state: TimelineState, onChange: (s: TimelineState) => void, open: (i: Issue) => void) {
  const solve = (issue: Issue, key: string) =>
    button([h('span', { class: 'grow' }, `How to fix: ${issue.title}`), icon('next')], `solve-${key}`, () => open(issue), { class: `solve ${issue.tone}` })
  const stages = stagesOf(r)
  if (!stages.length) return muted('Nothing recorded yet.')
  const all = stages.flatMap((s) => s.items)
  const load = stages.filter((s) => s.tone)

  const filter = (kind: Kind | undefined, label: string, count: number) =>
    button([!!kind && h('i', { class: `dot-kind ${kindClass(kind)}` }), `${label} ${count}`], `kind-${label}`, () => onChange({ ...state, kind }), { class: 'filter', 'aria-pressed': String(state.kind === kind) })

  const stage = (s: Stage) => {
    const matching = s.items.filter((i) => !state.kind || i.kind === state.kind)
    if (state.kind && !matching.length) return false
    const shown = state.full.includes(s.title) ? matching : important(matching, 8)
    const length = s.end - s.start
    const own = issueFor(s.causes, issues)
    return h('section', { class: `stage ${s.tone ?? 'none'}` },
      h('div', { class: 'stage-head' }, h('strong', { class: 'grow' }, s.title), chip(s.tone ?? 'none', seconds(length)), h('span', { class: 'muted range' }, `${seconds(s.start)} – ${seconds(s.end)}`)),
      own && !state.kind && solve(own, s.title),
      ...shown.map((i, n) => {
        const issue = i.problem ? issueFor(i.causes, issues) : undefined
        const bar = h('i', { class: i.end > i.start ? '' : 'point' })
        const start = Math.max(i.start, s.start)
        bar.style.left = `${Math.min(98, (100 * (start - s.start)) / length)}%`
        bar.style.width = `${(100 * (Math.min(i.end, s.end) - start)) / length}%`
        return h('div', { class: `event ${kindClass(i.kind)}` },
          h('div', { class: 'event-text' }, h('span', { class: 'event-name', title: i.name }, i.name), !!i.problem && chip(!issue && i.problem !== 'Main content' ? 'none' : i.kind === 'Error' || i.problem.startsWith('Failed') ? 'poor' : i.problem === 'Main content' ? 'info' : 'needs-improvement', i.problem), h('span', { class: 'time' }, i.end > i.start ? seconds(i.end - i.start) : `at ${seconds(i.start)}`)),
          h('div', { class: 'lane2', 'aria-hidden': 'true' }, bar),
          h('div', { class: 'muted event-note' }, [i.kind, i.end > i.start && `${i.start < s.start ? 'started earlier, at' : 'starts at'} ${seconds(i.start)}`, i.end > s.end && 'continues after this stage', i.note, i.problem && i.problem !== 'Main content' && !issue && 'within limits, nothing to fix'].filter(Boolean).join(' · ')),
          issue && solve(issue, `${s.title}-${n}`),
        )
      }),
      !shown.length && !own && muted('Nothing else was recorded in this time.'),
      shown.length < matching.length && button(`Show ${matching.length - shown.length} more`, `more-${s.title}`, () => onChange({ ...state, full: [...state.full, s.title] })),
    )
  }
  return h('div', {},
    !!load.length && h('div', { class: 'stages', 'aria-hidden': 'true' }, ...load.map((s) => {
      const part = h('i', { class: s.tone! , title: `${s.title}: ${seconds(s.end - s.start)}` })
      part.style.flexGrow = String(s.end - s.start)
      return part
    })),
    !!load.length && h('p', { class: 'title' }, `The main content was visible after ${seconds(load.at(-1)!.end)}`),
    h('div', { class: 'chips' }, filter(undefined, 'All', all.length), ...KINDS.flatMap((kind) => {
      const count = all.filter((i) => i.kind === kind).length
      return count ? [filter(kind, kind, count)] : []
    })),
    ...stages.map(stage),
  )
}

export function reactView(r: ReactReport) {
  return h('div', {},
    r.error && h('p', { class: 'note' }, `Tracking stopped: ${r.error}`),
    r.build === 'production' && h('p', { class: 'note' }, 'Production build of React: names are minified and there are no timings. Use a development or profiling build.'),
    muted(`${r.commits} commits.${r.hydrationMs === undefined ? '' : ` Hydration took ${Math.round(r.hydrationMs)} ms.`}`),
    r.components.length
      ? table(['Component', '#Re-renders', '#Avoidable', '#Time', 'Why'], r.components.map((c) => [c.name, String(c.rerenders), chip(c.avoidable ? 'needs-improvement' : 'good', String(c.avoidable)), ms(c.ms), Object.entries(c.reasons).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([why, n]) => `${why} ×${n}`).join(', ')]))
      : muted('No component has re-rendered yet.'),
    muted('"Avoidable" is likely, not certain: the inputs look the same, but a new function may close over new values.'),
  )
}

export function codeView(c: CodeReport) {
  const share = (f: { total: number; unused: number }) => `${kb(f.unused)} (${Math.round((100 * f.unused) / f.total)}%)`
  return h('div', {},
    h('h3', {}, 'Functions using the most CPU'),
    muted(`Time in the function itself, with the CPU slowed ${c.cpuSlowdown}×.`),
    c.functions.length ? table(['Function', 'Where', '#Time'], c.functions.map((f) => [f.name, `${f.file}:${f.line}`, ms(f.ms)])) : muted('Nothing significant.'),
    !!c.modules.length && h('h3', {}, 'Source modules with unused code'),
    !!c.modules.length && table(['Module', '#Unused'], c.modules.map((f) => [f.file, share(f)])),
    h('h3', {}, 'Files with unused code'),
    c.files.length ? table(['File', '#Unused'], c.files.map((f) => [f.file, share(f)])) : muted('Nothing significant.'),
    muted('Sizes are before compression. Unused means not run in this test, not that it can be deleted.'),
    !!c.unmapped.length && muted(`No source map for: ${c.unmapped.slice(0, 5).join(', ')}${c.unmapped.length > 5 ? ` and ${c.unmapped.length - 5} more` : ''}`),
  )
}

export function deltaView(deltas: Delta[]) {
  const look = { better: ['good', '✓ better'], worse: ['poor', '✕ worse'], same: ['none', '– same'] }
  return deltas.length
    ? table(['Metric', '#Before', '#After', 'Result'], deltas.map((d) => [d.name, format(d.name, d.before), format(d.name, d.after), chip(look[d.verdict][0], look[d.verdict][1])]))
    : muted('No metric exists in both runs.')
}

/** The value in large type, with its place on the good, middling and poor ranges. */
function hero(name: MetricName, value: number) {
  const [good, poor] = THRESHOLDS[name]
  const end = poor * 1.6
  const pin = h('i', { class: 'pin' })
  pin.style.left = `${Math.min(100, (100 * value) / end)}%`
  const part = (tone: string, size: number) => {
    const el = h('i', { class: tone })
    // Percent, because flex leaves a gap when the shares add up to less than 1, as they do for CLS.
    el.style.flexGrow = String((100 * size) / end)
    return el
  }
  return h('div', { class: rate(name, value) },
    h('div', { class: 'number' }, format(name, value)),
    h('div', { class: 'gauge', 'aria-hidden': 'true' }, part('good', good), part('needs-improvement', poor - good), part('poor', end - poor), pin),
    muted(`Target ${format(name, good)} or less`),
  )
}

/** The inside of one issue, the same in the tour card and in the panel. */
export function issueView(issue: Issue, extra?: Child) {
  const { change } = issue
  return h('div', { class: `issue-view ${issue.tone}` },
    h('div', { class: 'chips' }, issue.metric ? chip(issue.tone, `${MEANING[issue.metric][0]} (${issue.metric})`) : issueChip(issue), !!issue.certainty && certaintyChip(issue.certainty)),
    issue.metric && issue.value !== undefined && hero(issue.metric, issue.value),
    h('p', { class: 'title' }, issue.title),
    h('p', { class: 'muted' }, issue.evidence),
    change
      ? h('div', { class: 'diff' }, change.before && h('div', { class: 'del' }, `- ${change.before}`), h('div', { class: 'add' }, `+ ${change.after}`))
      : h('p', { class: 'fix' }, issue.fix),
    change && change.after !== issue.fix && muted(issue.fix),
    extra,
  )
}

/** A line that leads to another page of the widget. */
export const row = (key: string, start: Child, title: string, sub: string, end: Child, onClick: () => void) =>
  button([start, h('span', { class: 'grow' }, h('strong', {}, title), !!sub && h('span', { class: 'muted hint' }, sub)), h('span', { class: 'end' }, end), icon('next')], key, onClick, { class: 'line' })

export const issueRow = (issue: Issue, n: number, onClick: () => void) =>
  row(`issue-${issue.id}`, h('span', { class: `dot ${issue.tone}` }, String(n)), issue.title, '', issueChip(issue), onClick)

export const issuesView = (issues: Issue[], open: (i: Issue) => void) =>
  issues.length ? h('div', { class: 'lines' }, ...issues.map((issue, i) => issueRow(issue, i + 1, () => open(issue)))) : muted('Nothing to fix here. Click around the page to test how it responds.')

export interface MetricState { name: MetricName; value?: number; status: string }

const ringOf = (m: MetricState, size: number) => h('span', { class: `ring ${m.value === undefined ? 'none' : rate(m.name, m.value)}` }, donut(m.value === undefined ? undefined : score(m.name, m.value), size))

export const vitalsView = (metrics: MetricState[], open: (name: MetricName) => void) =>
  h('div', { class: 'lines' }, ...metrics.map((m) => row(m.name, ringOf(m, 40), MEANING[m.name][0], m.name, chip(m.value === undefined ? 'none' : rate(m.name, m.value), m.value === undefined ? m.status : format(m.name, m.value)), () => open(m.name))))

export interface Section { name: string; icon: IconName; summary: string; tone: string }

export function homeView(metrics: MetricState[], issues: Issue[], sections: Section[], on: { metric(name: MetricName): void; issue(i: Issue): void; page(name: string): void }) {
  const [first] = issues
  return h('div', {},
    h('div', { class: 'rings' }, ...metrics.map((m) => button([ringOf(m, 50), h('span', { class: 'muted' }, m.name)], m.name, () => on.metric(m.name), { class: 'plain', 'aria-label': `${MEANING[m.name][0]}, ${m.name}: ${m.value === undefined ? m.status : format(m.name, m.value)}` }))),
    first && button([h('span', { class: 'chips' }, chip(first.tone, 'Fix this first'), issueChip(first)), h('strong', {}, first.title)], 'first', () => on.issue(first), { class: `first ${first.tone}` }),
    h('div', { class: 'lines' }, ...sections.map((s) => row(`tab-${s.name}`, icon(s.icon), s.name, '', chip(s.tone, s.summary), () => on.page(s.name)))),
  )
}

/** Small drawings of each choice, as [left, top, width, height] in percent. */
const PICTURES: Record<string, number[][]> = {
  tour: [[8, 20, 26, 30], [42, 26, 48, 48]], drawer: [[62, 0, 38, 100]], panel: [[52, 34, 42, 58]],
  home: [[8, 12, 84, 26], [8, 48, 84, 10], [8, 65, 84, 10], [8, 82, 84, 10]], rail: [[6, 10, 14, 80], [28, 10, 66, 80]], tabs: [[8, 12, 22, 9], [36, 12, 22, 9], [64, 12, 22, 9], [8, 32, 84, 58]],
}

/** One choice out of a few, as a row of segments or as pictures. */
export const choices = <T extends string | number>(name: string, title: string, options: Record<T, string>, chosen: T, onPick: (value: T) => void, disabled = false, look: 'segments' | 'pictures' = 'segments') =>
  h('fieldset', disabled ? { disabled: '' } : {}, h('legend', {}, title), h('div', { class: look }, ...(Object.entries(options) as [T, string][]).map(([value, label]) => {
    const input = h('input', { type: 'radio', name, value: String(value), 'data-key': `${name}-${value}` }) as HTMLInputElement
    input.checked = chosen === value
    input.onchange = () => onPick(value)
    const picture = h('span', { class: 'picture', 'aria-hidden': 'true' }, ...(PICTURES[value as string] ?? []).map(([left, top, width, height]) => {
      const block = h('i')
      Object.assign(block.style, { left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` })
      return block
    }))
    return h('label', {}, input, look === 'pictures' && picture, h('span', { class: 'choice' }, label))
  })))

export function settingsView(settings: Settings, withLayout: boolean, onChange: (s: Settings) => void) {
  const group = <K extends keyof Settings>(name: K, title: string, options: Record<Settings[K], string>, look: 'segments' | 'pictures') =>
    choices(name, title, options, settings[name], (value) => onChange({ ...settings, [name]: value }), false, look)
  return h('div', {},
    group('theme', 'Theme', THEMES, 'segments'),
    withLayout && group('layout', 'Place on the page', LAYOUTS, 'pictures'),
    group('nav', 'Structure', NAVS, 'pictures'),
    muted('Saved in this browser, for this site.'),
    !isDefault(settings) && button('Reset to defaults', 'reset', () => onChange(DEFAULTS)),
  )
}
