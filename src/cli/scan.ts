import { format, METRICS, rate, score } from '../core/score.ts'
import { issuesOf } from '../core/issues.ts'
import type { Report } from '../core/types.ts'

export interface ScannedPage {
  url: string
  /** folder of its own report, inside the scan's folder */
  folder: string
  report?: Report
  error?: string
}

const entities: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" }
const locations = (xml: string) => [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/g)].map((m) => m[1].replace(/&(amp|lt|gt|quot|apos);/g, (e) => entities[e]))

export const MAX_SITEMAPS = 20

export interface Sitemap {
  pages: string[]
  /** pages over the limit */
  left: number
  /** sitemaps of an index that were not read, and those that could not be read */
  skipped: number
  failed: number
}

/** The pages in a sitemap, following a sitemap index one level down. */
export async function readSitemap(url: string, max: number, get: (url: string) => Promise<string>): Promise<Sitemap> {
  const xml = await get(url)
  let all = locations(xml)
  let [skipped, failed] = [0, 0]
  if (/<sitemapindex[\s>]/.test(xml)) {
    const read = await Promise.allSettled(all.slice(0, MAX_SITEMAPS).map(get))
    skipped = Math.max(0, all.length - MAX_SITEMAPS)
    const broken = read.filter((r) => r.status === 'rejected')
    // One broken sitemap must not cost the others, but when none works the reason is what helps.
    if (broken.length && broken.length === read.length) throw broken[0].reason
    failed = broken.length
    all = read.flatMap((r) => (r.status === 'fulfilled' ? locations(r.value) : []))
  }
  const pages = [...new Set(all)].filter((u) => URL.canParse(u) && /^https?:/.test(u))
  return { pages: pages.slice(0, max), left: Math.max(0, pages.length - max), skipped, failed }
}

/** A folder name for each address, never the same one twice. Without the query: it can hold a token. */
export function foldersFor(urls: string[]): string[] {
  const used = new Set<string>()
  return urls.map((url) => {
    const { pathname } = new URL(url)
    const base = pathname.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60).toLowerCase() || 'home'
    let name = base
    for (let i = 2; used.has(name); i++) name = `${base}-${i}`
    used.add(name)
    return name
  })
}

/** Average of the metric scores that were measured. */
export function pageScore(r: Report): number {
  const all = METRICS.flatMap((name) => {
    const value = r.spread?.[name]?.median
    return value === undefined ? [] : [score(name, value)]
  })
  return all.length ? Math.round(all.reduce((a, b) => a + b, 0) / all.length) : 0
}

/** Failed pages first, then the lowest score. */
export const ranked = (pages: ScannedPage[]) =>
  [...pages].sort((a, b) => Number(!!b.error) - Number(!!a.error) || (a.report ? pageScore(a.report) : 0) - (b.report ? pageScore(b.report) : 0))

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export function scanHtml(pages: ScannedPage[]): string {
  const rows = ranked(pages).map(({ url, folder, report: r, error }) => {
    const path = esc(new URL(url).pathname + new URL(url).search.replace(/.+/, '?…'))
    if (!r) return `<tr><td>${path}</td><td colspan="${METRICS.length + 3}" class="poor">${esc(error ?? 'failed')}</td></tr>`
    const cells = METRICS.map((name) => {
      const value = r.spread?.[name]?.median
      return value === undefined ? '<td>–</td>' : `<td class="${rate(name, value)}">${format(name, value)}</td>`
    }).join('')
    const over = r.budget?.filter((b) => !b.ok).length
    return `<tr><td><a href="${folder}/report.html">${path}</a></td><td><b>${pageScore(r)}</b></td>${cells}<td>${issuesOf(r).length}</td><td>${over === undefined ? '–' : over ? `${over} over` : 'ok'}</td></tr>`
  }).join('')
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>pulsewharf scan</title><style>:root{color-scheme:light dark}body{font:14px/1.5 system-ui;margin:24px auto;max-width:1000px;padding:0 16px}main{overflow-x:auto}table{border-collapse:collapse;width:100%}td,th{text-align:left;padding:8px;border-bottom:1px solid #8884}.good{color:light-dark(#2f7016,#7ccb5a)}.needs-improvement{color:light-dark(#8f5000,#f2a23a)}.poor{color:light-dark(#b32424,#ff7b7b)}</style><body><main><h1>${pages.length} pages, worst first</h1><table><tr><th>Page</th><th>Speed score</th>${METRICS.map((m) => `<th>${m}</th>`).join('')}<th>Issues</th><th>Budget</th></tr>${rows}</table></main></body></html>`
}
