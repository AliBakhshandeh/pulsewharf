import { hasName, isNamelessFrame, pacer, textOf, visible } from './a11y.ts'
import { fileName, kb } from './diagnose.ts'
import { HOST, selectorOf } from './dom.ts'
import type { HeadTag, Heading, Inventory, LinkItem, MediaItem, PageContent, SeoCheck } from './types.ts'

/** Everything found on the page, before long lists are cut. */
export interface FoundContent {
  head: HeadTag[]
  outline: Heading[]
  links: LinkItem[]
  media: MediaItem[]
}

/** How each tag of a link or media item is coloured. A tag that is not here is only information. */
export const TONES: Record<string, string> = {
  'no address': 'needs-improvement', 'no text': 'poor', 'vague text': 'needs-improvement', external: 'info',
  'no alt': 'poor', 'no title': 'poor', 'much larger than shown': 'needs-improvement', 'did not load': 'poor', lazy: 'info', srcset: 'info',
}
const isProblem = (tag: string) => TONES[tag] === 'poor' || TONES[tag] === 'needs-improvement'

const CAP = 100
const clean = (text: string | null, max = 100) => (text ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
/** A data: address holds the whole file. */
const address = (raw: string) => (/^data:/i.test(raw) ? raw.split(/[,;]/)[0] : raw.slice(0, 300))
const all = <T extends Element>(selector: string) => [...document.querySelectorAll<T>(selector)].filter((el) => !el.closest(HOST))

/** Always listed, so a missing one is visible too. */
const MAIN = ['title', 'description', 'canonical', 'robots', 'viewport', 'lang', 'charset', 'icon', 'theme-color', 'manifest']
/** Reports get shared, and some frameworks put a session's token in a meta tag. */
const PRIVATE = /token|nonce|csrf|xsrf|secret|key$|session|password/i

export function toTag(name: string, content: string): HeadTag {
  if (PRIVATE.test(name)) return { name, value: 'hidden, it may be a secret' }
  if (/title|description/i.test(name)) return { name, value: content.slice(0, 500), chars: content.length }
  // redact() only hides the query of a relative address when it is under "url".
  return /\?\S/.test(content) ? { name, url: address(content) } : { name, value: content.slice(0, 300) }
}

const typesOf = (v: unknown): string[] => {
  if (Array.isArray(v)) return v.flatMap(typesOf)
  if (!v || typeof v !== 'object') return []
  const block = v as Record<string, unknown>
  return [...[block['@type'] ?? []].flat().map(String), ...typesOf(block['@graph'])]
}

export function readJsonLd(text: string): HeadTag {
  try {
    return { name: 'JSON-LD', value: clean(typesOf(JSON.parse(text)).join(', '), 300) || 'no @type' }
  } catch {
    return { name: 'JSON-LD', value: 'does not parse', broken: true }
  }
}

function readHead(): HeadTag[] {
  const found: HeadTag[] = [
    ...all('title:not(svg title)').map((el) => toTag('title', clean(el.textContent, 1000))),
    ...all<HTMLMetaElement>('meta').flatMap((el) => {
      const name = el.getAttribute('name') || el.getAttribute('property') || el.httpEquiv || el.getAttribute('itemprop')
      return name ? [toTag(name.toLowerCase(), el.content.trim())] : []
    }),
    ...all<HTMLLinkElement>('link[rel][href]').flatMap((el): HeadTag[] => {
      const rel = el.rel.toLowerCase()
      const url = address(el.getAttribute('href') ?? '')
      if (rel === 'canonical' || rel === 'manifest') return [{ name: rel, url }]
      if (rel === 'alternate' && el.hreflang) return [{ name: `hreflang ${el.hreflang}`, url }]
      return rel.includes('icon') ? [{ name: 'icon', value: [rel !== 'icon' && rel, el.getAttribute('sizes')].filter(Boolean).join(' '), url }] : []
    }),
    { name: 'lang', value: document.documentElement.lang },
    { name: 'charset', value: `${document.characterSet}${document.querySelector('meta[charset]') ? '' : ', no meta charset tag'}` },
    ...all('script[type="application/ld+json"]').map((el) => readJsonLd(el.textContent ?? '')),
  ]
  const main = MAIN.flatMap((name) => {
    const own = found.filter((t) => t.name === name)
    return own.length ? own : [{ name }]
  })
  return [...main, ...found.filter((t) => !MAIN.includes(t.name))]
}

// shortcut: English only, so vague text in other languages is not reported. Add their phrases when someone needs them.
const VAGUE = /^(click here|click this|here|right here|this|link|more|more info|more information|read more|learn more|see more)$/i
export const isVague = (text: string) => VAGUE.test(text.replace(/[^\p{L}\p{N} ]+/gu, '').trim())

function readLink(el: HTMLAnchorElement): LinkItem {
  const raw = el.getAttribute('href')?.trim() ?? ''
  const text = clean(textOf(el))
  const nowhere = !raw || /^javascript:/i.test(raw)
  const web = /^https?:/.test(el.protocol)
  const external = web && el.origin !== location.origin
  const tags = [
    nowhere ? 'no address' : raw === '#' ? '# only' : external ? 'external' : web ? 'internal' : 'mail, phone, other',
    /\b(nofollow|ugc|sponsored)\b/i.test(el.rel) && 'nofollow',
    // Modern browsers add noopener themselves, so this is only information.
    el.target === '_blank' && external && !/noopener|noreferrer/i.test(el.rel) && 'no noopener',
    visible(el) && !el.closest('[aria-hidden="true"]') && !hasName(el) && 'no text',
    !nowhere && raw !== '#' && !el.hasAttribute('aria-labelledby') && isVague(text) && 'vague text',
  ]
  // The part after = can be a token, like the query.
  return { text, url: raw.startsWith('#') ? raw.slice(0, 100).replace(/=.*/, '=…') : address(nowhere ? raw.slice(0, 40) : el.href), tags: tags.filter((t) => t !== false) }
}

/** Twice the pixels the screen can show, in a file heavy enough to matter. */
export const isOversized = (natural: { width: number; height: number }, shown: { width: number; height: number }, dpr: number, bytes = 0) =>
  bytes > 100_000 && shown.width > 0 && shown.height > 0 && Math.min(natural.width / shown.width, natural.height / shown.height) > 2 * dpr

type MediaElement = HTMLImageElement | HTMLVideoElement | HTMLIFrameElement

function readMedia(el: MediaElement, files: Map<string, PerformanceResourceTiming>): MediaItem {
  const box = el.getBoundingClientRect()
  const shown = { width: Math.round(box.width), height: Math.round(box.height) }
  const url = (!(el instanceof HTMLIFrameElement) && el.currentSrc) || el.src
  const file = files.get(url)
  const bytes = file?.transferSize || file?.encodedBodySize || undefined
  const type = (file as { contentType?: string } | undefined)?.contentType ?? ''
  const base = { url: address(url), shown, bytes }
  if (el instanceof HTMLIFrameElement) {
    const name = clean(el.title || el.getAttribute('aria-label'))
    return { ...base, url: base.url || 'srcdoc', alt: name || undefined, tags: ['frame', el.loading === 'lazy' && 'lazy', isNamelessFrame(el) && 'no title'].filter((t) => t !== false) }
  }
  const format = (/^data:image\/(\w+)/.exec(url) ?? /^(?:image|video)\/(\w+)/.exec(type) ?? /\.(\w{2,5})$/.exec(url.split(/[?#]/)[0]))?.[1].toLowerCase()
  const unsized = !(el.hasAttribute('width') && el.hasAttribute('height')) && !el.style.height && !el.style.aspectRatio && 'no width/height'
  if (el instanceof HTMLVideoElement) {
    return { ...base, format, natural: el.videoWidth ? { width: el.videoWidth, height: el.videoHeight } : undefined, tags: ['video', el.preload === 'none' && 'lazy', unsized].filter((t) => t !== false) }
  }
  const alt = el.getAttribute('alt')
  // The browser corrects naturalWidth for srcset, so there it is not the size of the file.
  const responsive = !!el.srcset || el.parentElement?.localName === 'picture'
  const natural = el.naturalWidth && !responsive ? { width: el.naturalWidth, height: el.naturalHeight } : undefined
  const tags = [
    'image',
    alt === null ? 'no alt' : !alt.trim() && 'decorative',
    el.loading === 'lazy' && 'lazy',
    responsive && 'srcset',
    unsized,
    !!url && el.complete && !el.naturalWidth && el.loading !== 'lazy' && format !== 'svg' && 'did not load',
    !!natural && format !== 'svg' && isOversized(natural, shown, devicePixelRatio, bytes) && 'much larger than shown',
  ]
  return { ...base, format, natural, alt: alt === null ? undefined : clean(alt), tags: tags.filter((t) => t !== false) }
}

/** Reads the live page. `headings` are the elements of the outline, in the same order. */
export async function readContent(): Promise<{ found: FoundContent; headings: Element[] }> {
  const rest = pacer()
  const each = async <T extends Element, R>(elements: T[], read: (el: T) => R) => {
    const out: R[] = []
    for (const el of elements) {
      out.push(read(el))
      await rest()
    }
    return out
  }
  const headings = all('h1, h2, h3, h4, h5, h6')
  let last = 0
  const outline = await each(headings, (el): Heading => {
    const level = Number(el.localName[1])
    const text = clean(el.textContent) || clean(textOf(el))
    const heading: Heading = { level, text }
    if (!text) heading.selector = selectorOf(el)
    if (!el.checkVisibility({ visibilityProperty: true }) || el.closest('[aria-hidden="true"]')) heading.hidden = true
    // The same rule as the accessibility check, so the two never disagree.
    if (visible(el)) {
      if (last && level > last + 1) heading.after = last
      last = level
    }
    return heading
  })
  const files = new Map((performance.getEntriesByType('resource') as PerformanceResourceTiming[]).map((e) => [e.name, e]))
  return {
    headings,
    found: {
      head: readHead(),
      outline,
      // A link inside an SVG has another kind of href.
      links: await each(all<HTMLAnchorElement>('a[href], area[href]').filter((el) => typeof el.href === 'string'), readLink),
      media: await each(all<MediaElement>('img, video, iframe'), (el) => readMedia(el, files)),
    },
  }
}

/** Counts everything, keeps the first items. Items with a problem are kept before others. */
export function inventory<T extends { tags: string[] }>(items: T[]): Inventory<T> {
  const counts: Record<string, number> = {}
  for (const tag of items.flatMap((i) => i.tags)) counts[tag] = (counts[tag] ?? 0) + 1
  const kept = new Set([...new Set([...items.filter((i) => i.tags.some(isProblem)), ...items])].slice(0, CAP))
  return { total: items.length, counts, items: items.filter((i) => kept.has(i)) }
}

export const toContent = (f: FoundContent): PageContent => ({
  head: { total: f.head.length, items: f.head.slice(0, 2 * CAP) },
  outline: { total: f.outline.length, items: f.outline.slice(0, 2 * CAP) },
  links: inventory(f.links),
  media: inventory(f.media),
})

const pathOf = (url: string, base: string) => (URL.canParse(url, base) ? new URL(url, base).pathname.replace(/\/$/, '') : '')

/** Language or language-region. "UK" is a common mistake for "GB". */
const LANGUAGE = /^(x-default|[a-z]{2,3}(-[a-z]{4})?(-(?!uk$)([a-z]{2}|\d{3}))?)$/i

/** Problems that no other check reports. A check is left out when the page has nothing to check. */
export function checkContent(f: FoundContent, pageUrl: string): SeoCheck[] {
  const checks: SeoCheck[] = []
  const add = (title: string, total: number, bad: string[], fix: string) => {
    if (total) checks.push({ title, weight: 1, status: bad.length ? 'warn' : 'pass', found: bad.length ? `${bad.length > total ? `${bad.length} problems` : `${bad.length} of ${total}`}: ${bad.slice(0, 3).join(', ')}` : `${total} checked`, fix: bad.length ? fix : undefined })
  }
  const links = (tag: string) => f.links.filter((l) => l.tags.includes(tag)).map((l) => `"${l.text || 'no text'}" (${l.url || 'empty href'})`)

  const once = ['title', 'description'].map((name) => ({ name, count: f.head.filter((t) => t.name === name).length }))
  add('Title and description appear once', once.length, once.filter((t) => t.count > 1).map((t) => `${t.count} ${t.name} tags`), 'Keep one of each. Search engines may pick the wrong one.')
  // A page where every h1 is empty already fails "Main heading".
  const texts = f.outline.filter((h) => !h.hidden && (h.level > 1 || f.outline.some((x) => x.level === 1 && x.text)))
  add('Headings have text', texts.length, texts.filter((h) => !h.text).map((h) => h.selector ?? `h${h.level}`), 'Add text to the heading, or remove it. Use CSS for empty space.')
  add('Links have an address', f.links.length, links('no address'), 'Put the real address in href, so search engines can follow it and it opens in a new tab. Use a <button> for an action.')
  add('Links say where they lead', f.links.length, links('vague text'), 'Name the target in the link text, for example "Read the pricing guide" and not "Read more".')
  const images = f.media.filter((m) => m.tags.includes('image'))
  add('Images fit their size', images.length, images.filter((m) => m.tags.includes('much larger than shown')).map((m) => `${fileName(m.url)} is ${m.natural?.width}×${m.natural?.height}, shown at ${m.shown.width}×${m.shown.height}, ${kb(m.bytes ?? 0)}`), 'Serve a smaller file, with srcset and sizes for different screens.')

  const languages = f.head.flatMap((t) => (t.name.startsWith('hreflang ') ? [{ code: t.name.slice(9), url: t.url ?? '' }] : []))
  add('Language versions (hreflang)', languages.length, [
    ...languages.filter((l) => !LANGUAGE.test(l.code)).map((l) => `"${l.code}" is not a valid code`),
    ...languages.filter((l) => !/^https?:\/\//i.test(l.url)).map((l) => `${l.code} has no full address`),
    // Only the path counts: a test server has another host than the addresses in the tags.
    ...(languages.some((l) => pathOf(l.url, pageUrl) === pathOf(pageUrl, pageUrl)) ? [] : ['this page is not in its own list']),
  ], 'List every version with a full address and a code such as en or en-GB, and include the page itself.')
  return checks
}
