import { collect, loadedHidden, supported, type Collector } from '../core/collect.ts'
import { kb } from '../core/diagnose.ts'
import { compare, summarize } from '../core/compare.ts'
import { runA11y, type A11yResult } from '../core/a11y.ts'
import { HOST } from '../core/dom.ts'
import { checkFix, pageOf, savedFixes, storeFixes, toFix, type Fix } from '../core/fixes.ts'
import { isApi } from '../core/network.ts'
import { savedRuns, saveRun } from '../core/history.ts'
import { issuesOf, type Issue } from '../core/issues.ts'
import { promptFor } from '../core/prompt.ts'
import { format, MEANING, METRICS, rate, score } from '../core/score.ts'
import { runSeo, seoScore, type SeoResult } from '../core/seo.ts'
import { toText } from '../core/text.ts'
import type { MetricName, ReactReport, Report } from '../core/types.ts'
import { button, donut, h, muted, type Child } from './dom.ts'
import { icon, type IconName } from './icons.ts'
import { Overlay } from './overlay.ts'
import { DEFAULTS, loadSettings, saveSettings, type Settings } from './settings.ts'
import { isLocal, type Lab, NoService, RUNS, runLab } from '../core/lab.ts'
import { labStart, labView, type LabState } from './lab-view.ts'
import { contentView, type SeoState } from './content-view.ts'
import { css } from './styles.ts'
import { a11yView, budgetView, chip, codeView, deltaView, errorsView, fixesView, homeView, memoryView, networkView, timelineView, issueRow, issuesView, issueView, metricView, performanceView, reactView, seoView, settingsView, vitalsView, type MetricState, type Section, type TimelineState } from './views.ts'

type Page = 'Home' | 'Issues' | 'Issue' | 'Fixes' | 'Vitals' | 'Metric' | 'Timeline' | 'Performance' | 'Network' | 'Errors' | 'Accessibility' | 'SEO' | 'Memory' | 'Budget' | 'React' | 'Code' | 'Compare' | 'Settings'
const ICONS: Partial<Record<Page, IconName>> = { Issues: 'issues', Fixes: 'fixes', Vitals: 'gauge', Timeline: 'timeline', Performance: 'clock', Network: 'network', Errors: 'errors', Accessibility: 'accessibility', Memory: 'memory', Budget: 'budget', SEO: 'search', React: 'react', Code: 'code', Compare: 'compare' }

declare global {
  /** Set by the React hook, when the app uses it. */
  var __PULSEWHARF_REACT__: { read(): ReactReport } | undefined
}

// Importing this file on a server must not crash, and there HTMLElement does not exist.
const Base = (globalThis.HTMLElement ?? class {}) as typeof HTMLElement

export class Pulsewharf extends Base {
  /** Set before adding the element to show a finished report instead of measuring this page. */
  saved?: Report

  #collector?: Collector
  #settings = DEFAULTS
  /** where the reader is; the last one is on screen and Back removes it */
  #pages: Page[] = ['Home']
  #issue?: string
  /** the tour's full view, opened from its card */
  #details = false
  /** the frame on the page, in the list layouts */
  #shown?: { element: Element; tone: string; title: string; text: string }
  #overlay?: Overlay
  #metric: MetricName = 'LCP'
  #open = false
  #painted = false
  #filter = ''
  #message = ''
  #seo?: SeoResult
  #seoState: SeoState = { part: 'Checks', links: 'All', media: 'All' }
  #seoPath = ''
  #a11y?: A11yResult
  #a11yPath = ''
  #fixes: Fix[] = []
  #timeline: TimelineState = { full: [] }
  #baseline = 0
  #lab = labStart()
  #runs = RUNS
  #labPath = ''
  #labStop?: AbortController
  #pending = false
  #later?: ReturnType<typeof setTimeout>
  #root = this.attachShadow({ mode: 'open' })
  #view = h('div')

  /** set by the browser extension, which can run the tests itself */
  lab?: Lab

  /** page loads of one mobile or desktop test */
  set runs(count: number) {
    this.#runs = count
    this.#render()
  }

  connectedCallback() {
    if (this.#root.childNodes.length) return
    // The command line is measuring this page; our own work would end up in its numbers.
    if (!this.saved && '__pulsewharf' in window) return
    // A strict Content Security Policy blocks <style>, but not a constructed sheet.
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(css)
    this.#root.adoptedStyleSheets = [sheet]
    this.#root.append(this.#view)
    this.#apply(loadSettings())
    if (this.saved) {
      this.setAttribute('report', '')
      this.#open = this.#painted = true
      this.#pages = [this.#start()]
      return this.#render()
    }
    this.#overlay = new Overlay()
    this.#fixes = savedFixes()
    this.#root.append(this.#overlay.view)
    this.#root.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key !== 'Escape' || !this.#open) return
      if (this.#pages.length > 1 || this.#details) this.#back()
      else this.#toggle(false)
    })
    this.#collector = collect(() => this.#schedule())
    // Our own text must never be the page's first contentful paint, so draw nothing before the page has.
    new PerformanceObserver((list, observer) => {
      if (!list.getEntries().some((e) => e.name === 'first-contentful-paint')) return
      observer.disconnect()
      this.setAttribute('data-drawn', String(performance.now()))
      this.#painted = true
      this.#render()
    }).observe({ type: 'paint', buffered: true })
  }

  #report(): Report {
    if (this.saved) return this.saved
    const report = this.#collector!.report('widget')
    const react = globalThis.__PULSEWHARF_REACT__?.read()
    // The hook is also installed on pages without React.
    if (react && (react.commits || react.build !== 'unknown')) report.react = react
    if (this.#seoPath === location.pathname) Object.assign(report, { seo: this.#seo?.checks, content: this.#seo?.content })
    if (this.#a11yPath === location.pathname) report.a11y = this.#a11y?.checks
    return report
  }

  #apply(settings: Settings) {
    this.#settings = settings
    this.setAttribute('theme', settings.theme)
    // A saved report owns its whole page, so the background follows too.
    if (this.saved) document.documentElement.style.colorScheme = settings.theme === 'auto' ? '' : settings.theme
  }

  #toggle(open: boolean) {
    this.#open = open
    this.#details = false
    this.#shown = undefined
    this.#message = ''
    if (open) {
      this.#issue = undefined
      this.#pages = [this.#start()]
      void this.#checkSeo()
      // Checked again on every opening: the page may have changed since.
      this.#a11yPath = ''
      void this.#checkA11y()
    }
    this.#render()
    if (open && this.#settings.layout === 'tour') this.#reveal()
    this.#root.querySelector<HTMLElement>(open ? '.close' : '.launcher')?.focus({ preventScroll: true })
  }

  /** The page the chosen structure opens on. */
  #start = (): Page => (this.#settings.nav === 'home' ? 'Home' : this.#settings.layout === 'panel' ? 'Vitals' : 'Issues')

  #go(...pages: Page[]) {
    this.#pages = pages
    this.#message = ''
    this.#shown = undefined
    this.#render(true)
  }

  #back() {
    if (this.#pages.length > 1) return this.#go(...this.#pages.slice(0, -1))
    this.#details = false
    this.#render()
    this.#root.querySelector<HTMLElement>('.close')?.focus({ preventScroll: true })
  }

  // Several metrics often change together; draw them once.
  #schedule() {
    if (this.#pending) return
    this.#pending = true
    setTimeout(() => {
      this.#pending = false
      // Redrawing would interrupt someone typing.
      if (!this.#root.activeElement?.matches('input[type="search"]')) this.#render()
    }, 50)
  }

  #render(newPage = false) {
    if (!this.#painted) return
    this.#checkLater()
    // A redraw must not throw away the reader's scroll position or keyboard focus.
    const scroll = newPage ? 0 : (this.#view.querySelector('.body')?.scrollTop ?? 0)
    const focus = (this.#root.activeElement as HTMLElement | null)?.dataset.key
    const report = this.#report()
    const issues = issuesOf(report)
    const touring = this.#open && !this.saved && this.#settings.layout === 'tour' && !this.#details
    const card = touring ? this.#card(report, issues) : undefined
    this.#view.replaceChildren(...(card ? [card, this.#launcher(report, issues)] : [this.#open ? this.#panel(report, issues) : this.#launcher(report, issues)]))
    this.#draw(issues, card)
    const body = this.#view.querySelector('.body')
    if (body) body.scrollTop = scroll
    const tab = this.#view.querySelector<HTMLElement>('.tabs [aria-pressed="true"]')
    if (tab) tab.parentElement!.scrollLeft = tab.offsetLeft - 60
    // When the pressed button is not on the new page, the page title takes the focus.
    if (focus) (this.#root.querySelector<HTMLElement>(`[data-key="${CSS.escape(focus)}"]`) ?? this.#root.querySelector<HTMLElement>('.page-title'))?.focus({ preventScroll: true })
  }

  /** Numbers on the page while the widget is open, and a frame on the chosen element. */
  #draw(issues: Issue[], card?: HTMLElement) {
    if (!this.#overlay) return
    if (!this.#open) return this.#overlay.hide()
    const markers = issues.flatMap((issue, i) => {
      const all = this.#a11yElements(issue)?.slice(0, 20) ?? [this.#elementOf(issue)]
      return all.flatMap((element) => (element ? [{ n: i + 1, title: issue.title, tone: issue.tone, element, onClick: () => this.#select(issue) }] : []))
    })
    const current = card && this.#current(issues)
    const target = current && this.#elementOf(current)
    const shown = this.#shown?.element.isConnected ? this.#shown : undefined
    const focus = card ? target && { element: target, tone: current!.tone } : shown && { element: shown.element, tone: shown.tone, note: { title: shown.title, text: shown.text } }
    this.#overlay.show(markers, focus, card)
  }

  #current = (issues: Issue[]) => issues.find((i) => i.id === this.#issue) ?? issues[0]

  #a11yElements(issue: Issue): Element[] | undefined {
    return issue.label === 'Accessibility' ? this.#a11y?.elements.get(issue.id.slice('a11y:'.length))?.filter((el) => el.isConnected && el.localName !== 'meta') : undefined
  }

  /** The element to point at: the cause when it is on the page, otherwise what suffered from it. */
  #elementOf(issue: Issue): Element | undefined {
    let element: Element | undefined | null
    if (issue.id === 'CLS:Image without a reserved size') element = this.#collector?.shiftingImage()
    else if (issue.label === 'Accessibility') element = this.#a11yElements(issue)?.[0]
    else if (issue.id === 'seo:Image alt text') element = document.querySelector('img:not([alt])')
    if (!element && issue.metric && issue.metric !== 'FCP' && issue.metric !== 'TTFB') element = this.#collector?.element(issue.metric)
    return element?.isConnected ? element : undefined
  }

  /** Opens an issue: in the tour as the current card, elsewhere on its own page. */
  #select(issue: Issue) {
    this.#issue = issue.id
    this.#message = ''
    if (this.#settings.layout === 'tour' && !this.#details) {
      this.#render()
      return this.#reveal()
    }
    const from = this.#pages.filter((p) => p !== 'Issue')
    this.#go(...from, 'Issue')
  }

  #show(issue: Issue) {
    const element = this.#elementOf(issue)
    this.#shown = element && { element, tone: issue.tone, title: `${issue.title} (${issue.label})`, text: `Fix: ${issue.fix}` }
    if (element) scrollTo(element)
  }

  #showHeading(i: number) {
    const element = this.#seo?.headings[i]
    const heading = this.#seo?.content.outline.items[i]
    if (!element?.checkVisibility() || !heading) return this.#say('This heading is not visible on the page now.')
    this.#shown = { element, tone: 'info', title: `Heading h${heading.level}`, text: heading.text || 'no text' }
    scrollTo(element)
    this.#say('')
  }

  /** Brings the tour's current element into view. */
  #reveal() {
    const current = this.#current(issuesOf(this.#report()))
    const element = current && this.#elementOf(current)
    if (element) scrollTo(element)
  }

  #launcher(r: Report, issues: Issue[]) {
    const checked = r.metrics.length > 0 && !!r.a11y && !!r.seo
    const tone = issues.some((i) => i.tone === 'poor') ? 'poor' : issues.length ? 'needs-improvement' : checked ? 'good' : 'none'
    const text = !checked && !issues.length ? 'measuring' : issues.length ? `${issues.length} issue${issues.length > 1 ? 's' : ''}` : 'all good'
    const rings = this.#settings.layout === 'panel' ? [] : METRICS.map((name) => {
      const m = r.metrics.find((x) => x.name === name)
      return h('span', { class: `ring ${m ? rate(name, m.value) : 'none'}`, title: m ? `${name} ${format(name, m.value)}` : `${name}: no value yet` }, donut(m && score(name, m.value), 26))
    })
    return button([...rings, h('span', {}, text)], 'launcher', () => this.#toggle(!this.#open), { class: `launcher ${tone}`, 'aria-expanded': String(this.#open), 'aria-label': `pulsewharf: ${text}` })
  }

  #card(r: Report, issues: Issue[]) {
    const issue = this.#current(issues)
    const at = issue ? issues.indexOf(issue) : -1
    const go = (step: number) => {
      this.#issue = issues[at + step].id
      this.#message = ''
      this.#render()
      this.#reveal()
    }
    const open = (...pages: Page[]) => {
      this.#details = true
      this.#go(...pages)
    }
    return h('section', { class: `tour body ${issue?.tone ?? 'good'}`, role: 'dialog', 'aria-label': 'pulsewharf tour' },
      h('header', {},
        issue && h('span', { class: 'dot' }, String(at + 1)),
        h('span', { class: 'muted grow page-title', tabindex: '-1' }, issue ? `${at + 1} of ${issues.length}` : ''),
        iconButton('settings', 'settings', 'Settings', () => open(this.#start(), 'Settings')),
        iconButton('close', 'close', 'Close', () => this.#toggle(false)),
      ),
      issue ? issueView(issue, !this.#elementOf(issue) && muted('This one has no place on the page.')) : h('div', {}, h('p', { class: 'title' }, 'Nothing to fix here'), muted('Click around the page to test how it responds.')),
      h('div', { class: 'actions' },
        issue && button('Copy prompt', 'copy-issue', () => this.#copyPrompt(issue, r), { title: 'A complete task for an AI coding assistant' }),
        button('Details', 'details', () => open(this.#start())),
        h('span', { class: 'grow' }),
        at > 0 && iconButton('previous', 'previous', 'Previous issue', () => go(-1)),
        issue && (at < issues.length - 1 ? button('Next', 'next', () => go(1), { class: 'primary' }) : button('Done', 'next', () => this.#toggle(false), { class: 'primary' })),
      ),
      h('p', { class: 'muted status-line', role: 'status' }, this.#message),
    )
  }

  #sections(r: Report, issues: Issue[]): (Section & { name: Page })[] {
    const big = r.page.resources.reduce((sum, f) => sum + f.encodedSize, 0)
    const count = r.page.resources.length
    const rates = r.metrics.map((m) => rate(m.name, r.spread?.[m.name]?.median ?? m.value))
    const bad = rates.filter((x) => x !== 'good').length
    const worst = (tones: string[]) => ['poor', 'needs-improvement'].find((t) => tones.includes(t)) ?? 'good'
    const seo = r.seo && seoScore(r.seo)
    const of = (label: string) => issues.filter((i) => i.label === label)
    const found = (page: Page, label: string, none = 'None', plural = 'problems'): [Page, string, string] => {
      const list = of(label)
      return [page, list.length ? `${list.length} ${list.length === 1 ? plural.slice(0, -1) : plural}` : none, worst(list.map((i) => i.tone))]
    }
    const all: [Page, string, string][] = [['Issues', String(issues.length), worst(issues.map((i) => i.tone))]]
    const fixes = this.#checkedFixes(r, issues)
    if (this.#fixes.length) {
      const fixed = fixes.filter((f) => f.result.verdict === 'Fixed').length
      const open = fixes.filter((f) => f.result.tone === 'poor' || f.result.tone === 'needs-improvement').length
      all.push(['Fixes', fixes.length ? `${fixed} of ${fixes.length} fixed` : 'On other pages', open ? 'poor' : fixes.length && fixed === fixes.length ? 'good' : 'none'])
    }
    all.push(
      ['Vitals', !rates.length ? 'Waiting' : bad ? `${bad} to improve` : 'All good', rates.length ? worst(rates) : 'none'],
      ['Timeline', r.metrics.some((m) => m.name === 'LCP') ? `Main content ${format('LCP', r.spread?.LCP?.median ?? r.metrics.find((m) => m.name === 'LCP')!.value)}` : 'Waiting', 'info'],
      ['Performance', `${count} file${count === 1 ? '' : 's'}, ${kb(big)}`, worst(of('Page load').map((i) => i.tone))],
      found('Network', 'Network', `${r.page.resources.filter(isApi).length} API requests`),
    )
    if (r.errors) all.push(found('Errors', 'Error', 'None', 'errors'))
    if (r.a11y || !this.saved) all.push(r.a11y ? found('Accessibility', 'Accessibility', 'Passed') : ['Accessibility', 'Checking', 'none'])
    all.push(['SEO', seo !== undefined ? `${seo} of 100` : this.saved ? 'Not checked' : 'Checking', seo === undefined ? 'none' : seo >= 90 ? 'good' : seo >= 50 ? 'needs-improvement' : 'poor'])
    if (!this.saved || r.memory?.cycles) all.push(of('Memory').length ? found('Memory', 'Memory') : r.memory?.cycles ? ['Memory', 'No growth', 'good'] : ['Memory', r.memory?.visits?.length ? 'No growth' : 'Waiting', 'none'])
    if (r.budget) all.push(['Budget', r.budget.every((b) => b.ok) ? 'Within limits' : `${r.budget.filter((b) => !b.ok).length} over`, r.budget.every((b) => b.ok) ? 'good' : 'poor'])
    if (r.react) {
      const avoidable = r.react.components.reduce((n, c) => n + c.avoidable, 0)
      all.push(['React', `${avoidable} avoidable`, avoidable ? 'needs-improvement' : 'good'])
    }
    if (r.code) all.push(['Code', `${r.code.functions.length} slow function${r.code.functions.length === 1 ? '' : 's'}`, r.code.functions.length ? 'needs-improvement' : 'good'])
    if (!this.saved || r.comparison) {
      const runs = this.saved ? 0 : savedRuns().filter((x) => x.url === r.url).length
      all.push(['Compare', r.comparison ? 'With baseline' : runs ? `${runs} saved` : 'No saved run', r.comparison?.some((d) => d.verdict === 'worse') ? 'poor' : runs || r.comparison ? 'info' : 'none'])
    }
    return all.map(([name, summary, tone]) => ({ name, summary, tone, icon: ICONS[name]! }))
  }

  #panel(r: Report, issues: Issue[]) {
    const { nav, layout } = this.#settings
    const page = this.#pages.at(-1)!
    const sections = this.#sections(r, issues)
    const path = this.saved ? r.url : new URL(r.url).pathname
    const issueAt = issues.findIndex((i) => i.id === this.#issue)
    const title = page === 'Home' ? path : page === 'Issue' ? `Issue ${issueAt + 1} of ${issues.length}` : page === 'Metric' ? this.#metric : page
    const toTour = this.#details && layout === 'tour' && this.#pages.length === 1
    const link = (s: Section & { name: Page }, inside: Child[]) =>
      button(inside, `tab-${s.name}`, () => this.#go(s.name), { class: 'nav-item', title: s.name, 'aria-label': s.name === 'Issues' ? `Issues, ${issues.length}` : s.name, 'aria-pressed': String(this.#pages[0] === s.name) })

    const top = h('header', {},
      this.#pages.length > 1 ? iconButton('back', 'back', 'Back', () => this.#back()) : toTour && button([icon('back'), 'Tour'], 'back', () => this.#back(), { class: 'plain with-icon' }),
      h('strong', { class: 'grow page-title', tabindex: '-1', title: path }, title),
      iconButton('copy', 'copy', 'Copy the whole report', () => void this.#copy(toText(r))),
      page !== 'Settings' && iconButton('settings', 'settings', 'Settings', () => this.#go(...this.#pages, 'Settings')),
      !this.saved && iconButton('close', 'close', 'Close', () => this.#toggle(false)),
    )
    const body = h('div', { class: 'body' },
      ...r.env.notes.map((n) => h('p', { class: 'note' }, n)),
      this.#content(page, r, issues, sections),
    )
    const status = h('p', { class: 'muted status-line', role: 'status' }, this.#message)
    const shape = `panel ${!this.saved && layout !== 'panel' ? 'drawer' : ''} nav-${nav}`
    return h('section', this.saved ? { class: shape } : { class: shape, role: 'dialog', 'aria-label': HOST },
      nav === 'rail' && h('nav', { class: 'rail', 'aria-label': 'Pages' }, ...sections.map((s) => link(s, [icon(s.icon)]))),
      h('div', { class: 'main' },
        top,
        nav === 'tabs' && h('nav', { class: 'tabs', 'aria-label': 'Pages' }, ...sections.map((s) => link(s, [s.name, s.name === 'Issues' && chip(s.tone, s.summary)]))),
        body,
        status,
      ),
    )
  }

  #content(page: Page, r: Report, issues: Issue[], sections: Section[]): Node {
    const openMetric = (name: MetricName) => {
      this.#metric = name
      this.#go(...this.#pages, 'Metric')
    }
    const rowsFor = (label: string) => issues.flatMap((issue, i) => (issue.label === label ? [issueRow(issue, i + 1, () => this.#select(issue))] : []))
    switch (page) {
      case 'Home': return homeView(this.#states(r), issues, sections, { metric: openMetric, issue: (i) => this.#select(i), page: (name) => this.#go('Home', name as Page) })
      case 'Issues': return issuesView(issues, (i) => this.#select(i))
      case 'Issue': return this.#issuePage(r, issues)
      case 'Vitals': return h('div', {}, vitalsView(this.#states(r), openMetric), !this.saved && (this.lab || isLocal(location.href)) && this.#labSection(r))
      case 'Metric': return this.#metricPage(r, issues)
      case 'Performance': return performanceView(r.page, this.#filter, (text) => (this.#filter = text))
      case 'Fixes': {
        const list = this.#checkedFixes(r, issues)
        return fixesView(list, this.#fixes.length - list.length, (fix) => this.#keepFixes(this.#fixes.filter((f) => f !== fix)))
      }
      case 'Timeline': return timelineView(r, issues, this.#timeline, (state) => {
        this.#timeline = state
        this.#render()
      }, (issue) => this.#select(issue))
      case 'Network': return networkView(r.page, rowsFor('Network'))
      case 'Errors': return errorsView(r.errors ?? [], rowsFor('Error'))
      case 'Accessibility':
        if (!r.a11y && !this.saved) void this.#checkA11y()
        return r.a11y ? a11yView(r.a11y, rowsFor('Accessibility')) : muted('Checking…')
      case 'Memory': return memoryView(r.memory ?? {}, rowsFor('Memory'))
      case 'Budget': return budgetView(r.budget ?? [])
      case 'SEO':
        if (r.seo && r.content) return contentView(r.seo, r.content, r.url, this.#seoState, (state) => {
          this.#seoState = state
          this.#shown = undefined
          this.#render()
        }, this.saved ? undefined : (i) => this.#showHeading(i))
        if (r.seo) return seoView(r.seo)
        if (this.saved) return muted('This report has no SEO checks.')
        void this.#checkSeo()
        return muted('Checking…')
      case 'React': return r.react ? reactView(r.react) : muted('No React data.')
      case 'Code': return r.code ? codeView(r.code) : muted('No code data.')
      case 'Compare': return r.comparison ? deltaView(r.comparison) : this.#compare(r)
      case 'Settings': return settingsView(this.#settings, !this.saved, (next) => {
        // Stay on this page when the layout changes, so the choices can be compared.
        this.#details = next.layout === 'tour'
        this.#apply(next)
        saveSettings(next)
        this.#pages = [this.#start(), 'Settings']
        this.#render()
      })
    }
  }

  #states = (r: Report): MetricState[] =>
    METRICS.map((name) => ({
      name,
      value: r.spread?.[name]?.median ?? r.metrics.find((m) => m.name === name)?.value,
      status: this.saved ? 'No data' : supported(name) ? 'Waiting' : 'No support',
    }))

  #labSection(r: Report) {
    // Results belong to the page they were measured on.
    if (this.#labPath !== location.pathname && !this.#labStop) {
      this.#labPath = location.pathname
      this.#lab = { ...this.#lab, results: {}, error: undefined, offline: false }
    }
    return labView(this.#lab, this.#runs, (name) => r.metrics.find((m) => m.name === name)?.value, {
      change: (next) => this.#setLab(next),
      run: () => void this.#runLab(),
      stop: () => this.#labStop?.abort(),
      copy: (text) => void this.#copy(text),
      open: this.lab?.open,
    })
  }

  #setLab(next: Partial<LabState>) {
    this.#lab = { ...this.#lab, ...next }
    this.#render()
  }

  async #runLab() {
    const { device, network, cpu, click } = this.#lab
    const stop = new AbortController()
    this.#labStop = stop
    this.#setLab({ progress: 'Starting', error: undefined, offline: false })
    let end: Partial<LabState> = {}
    try {
      const result = await (this.lab?.run ?? runLab)({ url: location.href, device, network, cpu, runs: this.#runs, click }, (progress) => this.#setLab({ progress }), stop.signal)
      end = { results: { ...this.#lab.results, [device]: result } }
    } catch (e) {
      if (e instanceof NoService) end = { offline: true }
      else if (!stop.signal.aborted) end = { error: (e as Error).message }
    }
    this.#labStop = undefined
    this.#setLab({ ...end, progress: undefined })
  }

  #issuePage(r: Report, issues: Issue[]) {
    const at = issues.findIndex((i) => i.id === this.#issue)
    const issue = issues[at]
    if (!issue) return muted('This issue is gone: the value improved.')
    const step = (n: number) => {
      this.#issue = issues[at + n].id
      this.#go(...this.#pages)
    }
    return h('div', {},
      issueView(issue),
      h('div', { class: 'actions' },
        !this.saved && this.#elementOf(issue) && button('Show on page', 'show', () => {
          this.#show(issue)
          this.#render()
        }, { class: 'primary' }),
        button('Copy prompt', 'copy-issue', () => this.#copyPrompt(issue, r), { title: 'A complete task for an AI coding assistant' }),
        !this.saved && button('Track', 'track', () => {
          this.#track(issue, r)
          this.#say('Tracked. After the fix, reload: Fixes shows the result.')
        }, { title: 'Check after a reload whether this is fixed' }),
        h('span', { class: 'grow' }),
        at > 0 && iconButton('previous', 'previous', 'Previous issue', () => step(-1)),
        at < issues.length - 1 && iconButton('next', 'next', 'Next issue', () => step(1)),
      ),
    )
  }

  #metricPage(r: Report, issues: Issue[]) {
    const snapshot = r.metrics.find((m) => m.name === this.#metric)
    if (!snapshot) return h('div', {}, muted(MEANING[this.#metric][1]), muted(this.#empty()))
    const element = this.#collector?.element(this.#metric)
    const causes = issues.flatMap((issue, i) => (issue.metric === this.#metric ? [issueRow(issue, i + 1, () => this.#select(issue))] : []))
    return metricView(snapshot, r, causes, element?.isConnected && button('Show on page', 'highlight', () => {
      this.#shown = { element, tone: rate(snapshot.name, snapshot.value), title: `${snapshot.name} ${format(snapshot.name, snapshot.value)}`, text: 'This element sets the value.' }
      scrollTo(element)
      this.#render()
    }))
  }

  #empty() {
    if (this.#metric === 'INP' && (this.saved || supported('INP'))) return this.saved ? 'No interaction was tested. Pass --click to the command to measure one.' : 'Click or type something on the page to measure this.'
    if (this.saved) return 'Not measured in this run.'
    if (!supported(this.#metric)) return 'This browser does not support this metric.'
    if (loadedHidden()) return 'The page loaded while its tab was hidden, so paint times would be wrong. Reload with the tab visible.'
    return 'No value yet. Reload the page if this stays empty.'
  }

  /** Fixes for this page, with what became of them. */
  #checkedFixes(r: Report, issues: Issue[]) {
    const here = location.origin + location.pathname
    return this.#fixes.filter((f) => f.url === pageOf(f.label, r, here)).map((fix) => ({ fix, result: checkFix(fix, r, issues, performance.timeOrigin) }))
  }

  #keepFixes(fixes: Fix[]) {
    this.#fixes = fixes
    if (!storeFixes(fixes)) this.#message = 'Could not save: the browser storage is full or blocked.'
    this.#render()
  }

  #track(issue: Issue, r: Report) {
    const fix = toFix(issue, r, location.origin + location.pathname, Date.now())
    this.#keepFixes([fix, ...this.#fixes.filter((f) => f.id !== fix.id || f.url !== fix.url)])
  }

  #copyPrompt(issue: Issue, r: Report) {
    if (!this.saved) this.#track(issue, r)
    void this.#copy(promptFor(issue, r), this.saved ? 'Prompt copied. Paste it into your AI assistant.' : 'Prompt copied. After the fix, reload: Fixes shows the result.')
  }

  /** Checks each page once after it has loaded, so the closed button never says "all good" about something unchecked. */
  #checkLater() {
    const path = location.pathname
    if (this.saved || this.#later || (this.#a11yPath === path && this.#seoPath === path)) return
    this.#later = setTimeout(() => {
      this.#later = undefined
      if (document.readyState !== 'complete') return this.#checkLater()
      void this.#checkA11y()
      void this.#checkSeo()
    }, 1000)
  }

  async #checkA11y() {
    const path = location.pathname
    if (this.#a11yPath === path) return
    this.#a11yPath = path
    this.#a11y = undefined
    const result = await runA11y()
    if (this.#a11yPath !== path) return
    this.#a11y = result
    this.#render()
  }

  async #checkSeo() {
    const path = location.pathname
    if (this.#seoPath === path) return
    this.#seoPath = path
    this.#seo = undefined
    const result = await runSeo()
    if (this.#seoPath !== path) return
    this.#seo = result
    this.#render()
  }

  #compare(r: Report): Node {
    const runs = savedRuns().filter((x) => x.url === r.url)
    const save = button('Save this run', 'save', () => this.#say(saveRun(this.#report()) ? 'Saved in this browser.' : 'Could not save: the browser storage is full or blocked.'))
    if (!runs.length) return h('div', {}, muted('Save this run, change something, reload, then come back here to see the difference.'), save)
    const select = h('select', { 'aria-label': 'Baseline run', 'data-key': 'baseline' }, ...runs.map((x, i) => h('option', { value: String(i) }, new Date(x.time).toLocaleString()))) as HTMLSelectElement
    this.#baseline = Math.min(this.#baseline, runs.length - 1)
    select.value = String(this.#baseline)
    select.onchange = () => {
      this.#baseline = Number(select.value)
      this.#render()
    }
    return h('div', {}, h('h3', {}, 'This load compared with'), select, deltaView(compare(runs[this.#baseline].values, summarize(r))), muted('Single loads vary. Changes under 10% count as the same; use the command line tool for a firm answer.'), save)
  }

  async #copy(text: string, done = 'Copied.') {
    try {
      await navigator.clipboard.writeText(text)
      this.#say(done)
    } catch {
      // The clipboard API is missing on plain http, for example a phone opening a LAN address.
      const area = h('textarea', { readonly: '', 'aria-label': 'Report text' }) as HTMLTextAreaElement
      area.value = text
      this.#root.append(area)
      area.select()
      const done = document.execCommand('copy')
      area.remove()
      this.#say(done ? 'Copied.' : 'The browser blocked copying.')
    }
  }

  #say(text: string) {
    this.#message = text
    this.#render()
  }
}

const iconButton = (name: IconName, key: string, label: string, onClick: () => void) =>
  button(icon(name), key, onClick, { class: `plain icon-button ${key}`, 'aria-label': label, title: label })

function scrollTo(el: Element) {
  const r = el.getBoundingClientRect()
  if (r.top >= 0 && r.bottom <= innerHeight) return
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  // On a phone the card covers the lower half.
  el.scrollIntoView({ block: innerWidth <= 520 || r.height > innerHeight ? 'start' : 'center', behavior: calm ? 'auto' : 'smooth' })
}
