import { checkContent, readContent, toContent } from './content.ts'
import { HOST, ownRequests, selectorOf } from './dom.ts'
import { redact } from './redact.ts'
import type { PageContent, SeoCheck } from './types.ts'

export interface SeoFacts {
  url: string
  title: string
  description: string
  canonicals: string[]
  robots: string
  lang: string
  viewport: string
  h1: string[]
  images: number
  /** selectors of images with no alt attribute at all; alt="" is valid for decoration */
  noAlt: string[]
  og: Record<string, string>
  jsonLd: { count: number; broken: number }
}

/** Reads one document: the live page, or the HTML the server sent. */
export function readSeo(doc: Document, url: string): SeoFacts {
  const meta = (selector: string) => doc.querySelector(`meta[${selector}]`)?.getAttribute('content')?.trim() ?? ''
  const scripts = [...doc.querySelectorAll('script[type="application/ld+json"]')]
  const images = [...doc.querySelectorAll('img')].filter((img) => !img.closest(HOST))
  return {
    url,
    title: doc.title.trim(),
    description: meta('name="description" i'),
    canonicals: [...doc.querySelectorAll('link[rel="canonical" i]')].map((l) => l.getAttribute('href') ?? ''),
    robots: [meta('name="robots" i'), meta('name="googlebot" i')].filter(Boolean).join(', '),
    lang: doc.documentElement.lang,
    viewport: meta('name="viewport" i'),
    h1: [...doc.querySelectorAll('h1')].map((h) => h.textContent?.trim() ?? ''),
    images: images.length,
    noAlt: images.filter((img) => !img.hasAttribute('alt')).map(selectorOf),
    og: Object.fromEntries(['title', 'description', 'image'].map((k) => [k, meta(`property="og:${k}"`)])),
    jsonLd: {
      count: scripts.length,
      broken: scripts.filter((s) => {
        try {
          JSON.parse(s.textContent ?? '')
          return false
        } catch {
          return true
        }
      }).length,
    },
  }
}

const samePage = (a: string, b: string) => {
  const [x, y] = [new URL(a), new URL(b)]
  return x.origin + x.pathname.replace(/\/$/, '') === y.origin + y.pathname.replace(/\/$/, '')
}
const absolute = (href: string) => /^https?:\/\//i.test(href) && URL.canParse(href)

const WITH_VALUE = /^(max-|unavailable_after)/

/** True when these robots rules keep the page out of search. Rules for other bots do not count. */
function blocksIndexing(rules: string): boolean {
  let bot = ''
  return rules.toLowerCase().split(',').some((part) => {
    let rule = part.trim()
    const named = /^([\w-]+)\s*:\s*(.*)$/.exec(rule)
    if (named && !WITH_VALUE.test(rule)) [, bot, rule] = named
    return (!bot || bot === 'googlebot') && (rule === 'noindex' || rule === 'none')
  })
}

/** `raw` is the same page before JavaScript ran, with the robots header of that response. */
export function checkSeo(live: SeoFacts, raw?: SeoFacts & { robotsHeader: string }): SeoCheck[] {
  const checks: SeoCheck[] = []
  const add = (title: string, weight: number, found: string, problem?: { status: 'warn' | 'fail'; fix: string }) =>
    checks.push({ title, weight, found, status: problem?.status ?? 'pass', fix: problem?.fix })
  const lengthCheck = (text: string, min: number, max: number, missing: string) =>
    !text ? { status: 'fail' as const, fix: missing }
    : text.length < min || text.length > max ? { status: 'warn' as const, fix: `Aim for ${min} to ${max} characters. This one has ${text.length}.` }
    : undefined

  const sources = [live.robots, raw?.robots, raw?.robotsHeader].filter((r) => !!r) as string[]
  const robots = [...new Set(sources)].join(', ')
  add('Search indexing', 3, robots || 'no restriction', sources.some(blocksIndexing) ? { status: 'fail', fix: 'Remove noindex if this page should appear in search.' } : undefined)
  add('Title', 3, live.title || 'missing', lengthCheck(live.title, 10, 60, '<title>What this page offers</title>'))
  add('Description', 2, live.description || 'missing', lengthCheck(live.description, 50, 160, '<meta name="description" content="…">'))

  const [canonical] = live.canonicals
  const tag = `<link rel="canonical" href="${live.url.split(/[?#]/)[0]}">`
  add('Canonical', 2, live.canonicals.join(', ') || 'missing',
    live.canonicals.length > 1 ? { status: 'fail', fix: 'Keep exactly one canonical link.' }
    : !canonical ? { status: 'warn', fix: tag }
    : !absolute(canonical) ? { status: 'warn', fix: `Use a full address: ${tag}` }
    : !samePage(canonical, live.url) ? { status: 'warn', fix: 'It points to another page, so this one will not be indexed. Check that this is intended.' }
    : undefined)

  add('Main heading (h1)', 2, live.h1.length ? `${live.h1.length}: ${live.h1.slice(0, 3).join(' | ').slice(0, 120)}` : 'missing',
    !live.h1.some(Boolean) ? { status: 'fail', fix: 'Add one h1 that says what the page is about.' } : live.h1.length > 1 ? { status: 'warn', fix: 'One h1 per page is clearer.' } : undefined)
  add('Mobile viewport', 2, live.viewport || 'missing', /width\s*=\s*device-width/i.test(live.viewport) ? undefined : { status: 'fail', fix: '<meta name="viewport" content="width=device-width, initial-scale=1">' })
  add('Image alt text', 2, live.noAlt.length ? `${live.noAlt.length} of ${live.images} without alt: ${live.noAlt.slice(0, 3).join(', ')}` : `${live.images} image(s) checked`,
    live.noAlt.length ? { status: 'fail', fix: 'Describe the image in alt, or use alt="" when it is decoration.' } : undefined)
  add('Page language', 1, live.lang || 'missing', live.lang ? undefined : { status: 'fail', fix: '<html lang="en">' })

  const missingOg = Object.entries(live.og).filter(([, v]) => !v).map(([k]) => `og:${k}`)
  add('Social preview (Open Graph)', 1, missingOg.length ? `missing ${missingOg.join(', ')}` : absolute(live.og.image) ? 'complete' : 'og:image is not a full address',
    missingOg.length ? { status: 'warn', fix: missingOg.map((k) => `<meta property="${k}" content="…">`).join(' ') }
    : !absolute(live.og.image) ? { status: 'warn', fix: 'Start og:image with https://. Many apps do not load a relative address.' }
    : undefined)
  if (live.jsonLd.count) add('Structured data (JSON-LD)', 1, `${live.jsonLd.count} block(s), ${live.jsonLd.broken} broken`, live.jsonLd.broken ? { status: 'fail', fix: 'The JSON does not parse. Fix its syntax.' } : undefined)

  if (raw) {
    const late = [
      live.title && raw.title !== live.title && 'title',
      live.description && raw.description !== live.description && 'description',
      live.canonicals.length && !raw.canonicals.length && 'canonical',
      live.h1.length && !raw.h1.length && 'h1',
    ].filter(Boolean)
    add('Present in the server HTML', 2, late.length ? `set by JavaScript: ${late.join(', ')}` : 'yes', late.length ? { status: 'warn', fix: 'Render these on the server. Many crawlers and link previews do not run JavaScript.' } : undefined)
  }
  return checks
}

export function seoScore(checks: SeoCheck[]): number {
  const points = { pass: 1, warn: 0.5, fail: 0 }
  const total = checks.reduce((sum, c) => sum + c.weight, 0)
  return total ? Math.round((100 * checks.reduce((sum, c) => sum + c.weight * points[c.status], 0)) / total) : 0
}

export interface SeoResult {
  checks: SeoCheck[]
  content: PageContent
  /** the elements of the outline, in the same order */
  headings: Element[]
}

/** Checks the current page. Requests it once more to see the HTML before JavaScript. */
export async function runSeo(): Promise<SeoResult> {
  const { found, headings } = await readContent()
  const checks = [...(await inspect()), ...checkContent(found, location.href)]
  return { ...redact({ checks, content: toContent(found) }), headings }
}

async function inspect(): Promise<SeoCheck[]> {
  const live = readSeo(document, location.href)
  ownRequests.add(location.href.split('#')[0])
  try {
    const res = await fetch(location.href, { headers: { accept: 'text/html' } })
    if (!res.ok || !res.headers.get('content-type')?.includes('html')) return checkSeo(live)
    const raw = readSeo(new DOMParser().parseFromString(await res.text(), 'text/html'), location.href)
    return checkSeo(live, { ...raw, robotsHeader: res.headers.get('x-robots-tag') ?? '' })
  } catch {
    return checkSeo(live)
  }
}
