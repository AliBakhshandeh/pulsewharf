export type MetricName = 'LCP' | 'INP' | 'CLS' | 'FCP' | 'TTFB'
export type Rating = 'good' | 'needs-improvement' | 'poor'

export interface Phase {
  label: string
  ms: number
}

export interface Size {
  width: number
  height: number
}

export interface Resource {
  url: string
  initiator: string
  start: number
  end: number
  /** when the first byte arrived; missing when a cross-origin server hides it */
  firstByte?: number
  /** bytes over the network; 0 for cache hits and cross-origin files without Timing-Allow-Origin */
  transferSize: number
  /** size of the file body as sent (compressed), even when it came from cache */
  encodedSize: number
  decodedSize: number
  blocking: boolean
  /** false when a cross-origin server hides its timing details */
  detailed: boolean
  /** HTTP status, where the browser exposes it */
  status?: number
  contentType?: string
}

export interface ElementFacts {
  selector: string
  html: string
  loading?: string
  fetchPriority?: string
  objectFit?: string
  /** real pixels of the file, not the density-corrected naturalWidth */
  natural?: Size
  shown?: Size
}

/** One script that ran inside a slow frame. Chromium only. */
export interface ScriptRun {
  file: string
  fn: string
  /** character offset of the function in the file; -1 when unknown */
  char: number
  invoker: string
  start: number
  ms: number
  forcedLayoutMs: number
}

export interface Interaction {
  type: string
  selector: string
  start: number
  duration: number
  phases: Phase[]
  scripts: ScriptRun[]
  /** style and layout work at the end of the frame */
  layoutMs: number
}

export interface Shift {
  time: number
  value: number
  moved: { selector: string; fromY: number; toY: number; fromX: number; toX: number }[]
  /** things that finished loading just before the shift */
  nearby: { kind: 'image' | 'font'; label: string; size?: Size }[]
}

export interface LongTask {
  start: number
  duration: number
  scripts: ScriptRun[]
}

export interface Snapshot {
  name: MetricName
  /** milliseconds, except CLS which has no unit */
  value: number
  phases: Phase[]
  element?: ElementFacts
  /** the file the LCP element needed, when it needed one */
  resource?: Resource
  /** INP: the slowest interactions, the one that sets the value first */
  interactions?: Interaction[]
  /** CLS: the shifts that add up to the value, largest first */
  shifts?: Shift[]
  /** set when this metric comes from another run than the report's `page` */
  page?: PageFacts
}

/** What the whole page load looked like, shared by every metric. */
export interface PageFacts {
  dpr: number
  resources: Resource[]
  /** the browser dropped some early files before they could be read */
  truncated: boolean
  /** where the time before the first byte went */
  ttfbPhases: Phase[]
  longTasks: LongTask[]
  serverTiming: Phase[]
}

export interface Finding {
  title: string
  /** how much this cause adds: milliseconds, or layout shift score for CLS */
  cost: number
  /** 'fact' was measured on this page load; 'guess' is a likely cause to verify */
  certainty: 'fact' | 'guess'
  evidence: string
  fix: string
  /** the edit itself, when it is known exactly */
  change?: Change
}

export interface Change {
  before?: string
  after: string
}

export interface SeoCheck {
  title: string
  status: 'pass' | 'warn' | 'fail'
  weight: number
  found: string
  fix?: string
}

/** One tag of the head. No value and no url means that it is missing. */
export interface HeadTag {
  name: string
  value?: string
  url?: string
  /** full length of a title or description */
  chars?: number
  broken?: boolean
}

export interface Heading {
  level: number
  text: string
  /** set when there is no text to find it by */
  selector?: string
  /** the level before it, when it skips one */
  after?: number
  hidden?: boolean
}

export interface LinkItem {
  text: string
  url: string
  /** internal or external, and everything worth knowing or fixing */
  tags: string[]
}

export interface MediaItem {
  url: string
  /** missing when there is no alt attribute; the title for a frame */
  alt?: string
  format?: string
  natural?: Size
  shown: Size
  bytes?: number
  tags: string[]
}

/** `total` and `counts` cover the whole page, `items` only the part that is kept. */
export interface Inventory<T> {
  total: number
  counts: Record<string, number>
  items: T[]
}

export interface PageContent {
  head: { total: number; items: HeadTag[] }
  outline: { total: number; items: Heading[] }
  links: Inventory<LinkItem>
  media: Inventory<MediaItem>
}

export interface A11yCheck {
  title: string
  status: 'pass' | 'warn' | 'fail'
  count: number
  found: string
  fix?: string
  change?: Change
}

export interface PageError {
  /** 'load' is a file that did not arrive */
  kind: 'error' | 'rejection' | 'load'
  message: string
  count: number
  /** when it first happened */
  time: number
  file?: string
  line?: number
  stack?: string[]
  url?: string
}

export interface MemoryFacts {
  /** CLI: the clicks of one round, and what was still in memory after each round */
  steps?: string[]
  cycles?: { heap: number; nodes: number; listeners: number }[]
  /** widget: the page after each client-side page change; heap is rough and Chromium only */
  visits?: { path: string; nodes: number; heap?: number }[]
}

export interface BudgetResult {
  name: string
  limit: number
  /** missing when it was not measured, which counts as over budget */
  actual?: number
  ok: boolean
}

export interface CodeReport {
  /** how much slower than this machine the profiled CPU was made */
  cpuSlowdown: number
  functions: { name: string; file: string; line: number; ms: number }[]
  files: { file: string; total: number; unused: number }[]
  /** original modules inside mapped files */
  modules: { file: string; total: number; unused: number }[]
  /** scripts whose source map could not be read */
  unmapped: string[]
}

export interface ComponentStat {
  name: string
  rerenders: number
  /** re-renders where nothing the component uses looks different */
  avoidable: number
  /** time in the component itself, without children; 0 in production builds */
  ms: number
  reasons: Record<string, number>
}

export interface ReactReport {
  build: 'development' | 'production' | 'unknown'
  commits: number
  hydrationMs?: number
  components: ComponentStat[]
  /** set when React's internals were not what we expected and tracking stopped */
  error?: string
}

export interface Spread {
  median: number
  /** the middle half of the runs, so one outlier does not count */
  low: number
  high: number
  min: number
  max: number
}
export type Summary = Partial<Record<MetricName, Spread>>

export interface Delta {
  name: MetricName
  before: number
  after: number
  verdict: 'better' | 'worse' | 'same'
}

export interface Report {
  version: 1
  source: 'widget' | 'cli'
  /** address of the page load that was measured, without the query string */
  url: string
  time: string
  env: { userAgent: string; viewport: Size; navigationType: string; notes: string[] }
  page: PageFacts
  metrics: Snapshot[]
  seo?: SeoCheck[]
  /** what is on the page: tags, headings, links and media */
  content?: PageContent
  a11y?: A11yCheck[]
  errors?: PageError[]
  memory?: MemoryFacts
  budget?: BudgetResult[]
  code?: CodeReport
  react?: ReactReport
  /** CLI: median and range over all runs; each metric's details come from the run with its median */
  spread?: Summary
  runs?: number
  comparison?: Delta[]
}
