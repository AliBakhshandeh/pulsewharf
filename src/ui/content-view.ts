import { TONES } from '../core/content.ts'
import { fileName, kb } from '../core/diagnose.ts'
import type { HeadTag, Inventory, MediaItem, PageContent, SeoCheck } from '../core/types.ts'
import { button, h, muted, type Child } from './dom.ts'
import { chip, seoView } from './views.ts'

const PARTS = ['Checks', 'Head & meta', 'Headings', 'Links & media'] as const
export interface SeoState {
  part: (typeof PARTS)[number]
  /** the tag that each list is filtered by */
  links: string
  media: string
}

const TONE = { pass: 'good', warn: 'needs-improvement', fail: 'poor' }
/** Tags whose value has its own check. */
const CHECKS: Record<string, string> = { title: 'Title', description: 'Description', canonical: 'Canonical', robots: 'Search indexing', viewport: 'Mobile viewport', lang: 'Page language', 'JSON-LD': 'Structured data (JSON-LD)' }
const SOCIAL = /^(og|twitter|fb|article|book|profile|product|music|video):/

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max).trimEnd()}…` : text)
const left = (total: number, shown: number) => total > shown && muted(`${total - shown} more are not listed.`)

export function contentView(checks: SeoCheck[], content: PageContent, pageUrl: string, state: SeoState, onChange: (s: SeoState) => void, showHeading?: (i: number) => void) {
  const { origin } = new URL(pageUrl)
  const parts = h('div', { class: 'segments' }, ...PARTS.map((part) => button(part, `seo-${part}`, () => onChange({ ...state, part }), { 'aria-pressed': String(state.part === part) })))

  const list = <T extends { tags: string[] }>(name: 'links' | 'media', all: Inventory<T>, none: string, row: (item: T) => Child[]) => {
    // A filter can be left over from another page.
    const filter = all.counts[state[name]] ? state[name] : 'All'
    const items = all.items.filter((i) => filter === 'All' || i.tags.includes(filter))
    if (!all.total) return [muted(none)]
    return [
      h('div', { class: 'chips' }, ...['All', ...Object.keys(all.counts)].map((tag) =>
        button(`${tag} ${all.counts[tag] ?? all.total}`, `${name}-${tag}`, () => onChange({ ...state, [name]: tag }), { class: 'filter', 'aria-pressed': String(filter === tag) }))),
      ...items.map((i) => h('div', { class: 'item' }, ...row(i))),
      left(all.counts[filter] ?? all.total, items.length),
    ]
  }
  const top = (title: string, tags: string[]) => h('div', { class: 'item-head' }, h('strong', {}, title), ...tags.map((t) => chip(TONES[t] ?? 'none', t)))
  const short = (url: string) => (url.startsWith(`${origin}/`) ? url.slice(origin.length) : url)

  const views: Record<SeoState['part'], () => Child[]> = {
    Checks: () => [seoView(checks)],
    'Head & meta': () => headView(checks, content.head, pageUrl),
    Headings: () => [
      ...content.outline.items.map((heading, i) => {
        const inside = [
          chip('info', `h${heading.level}`),
          h('span', { class: heading.text ? 'grow' : 'grow muted' }, heading.text || 'no text'),
          !!heading.after && chip('needs-improvement', `skips from h${heading.after}`),
          !heading.text && !heading.hidden && chip('needs-improvement', 'empty'),
          heading.level === 1 && content.outline.items.findIndex((x) => x.level === 1) !== i && chip('needs-improvement', 'extra h1'),
          !!heading.hidden && chip('none', 'hidden'),
        ]
        const line = showHeading ? button(inside, `heading-${i}`, () => showHeading(i), { class: 'heading', title: 'Show on page' }) : h('div', { class: 'heading' }, ...inside)
        line.style.paddingLeft = `${4 + (heading.level - 1) * 16}px`
        return line
      }),
      left(content.outline.total, content.outline.items.length),
      !content.outline.total && muted('The page has no headings.'),
    ],
    'Links & media': () => [
      h('h3', {}, `Links (${content.links.total})`),
      ...list('links', content.links, 'The page has no links.', (l) => [top(l.text || 'no text', l.tags), muted(short(l.url) || 'empty href')]),
      h('h3', {}, `Images, video and frames (${content.media.total})`),
      ...list('media', content.media, 'The page has no images, video or frames.', (m) => [top(fileName(m.url) || 'no address', m.tags), muted(mediaFacts(m))]),
    ],
  }
  return h('div', {}, parts, h('div', {}, ...views[state.part]()))
}

const mediaFacts = (m: MediaItem) => [
  m.format,
  `${m.natural ? `${m.natural.width}×${m.natural.height} file, ` : ''}${m.shown.width && m.shown.height ? `shown at ${m.shown.width}×${m.shown.height}` : 'not shown'}`,
  m.bytes !== undefined && kb(m.bytes),
  !!m.alt && `${m.tags.includes('frame') ? 'title' : 'alt'} "${m.alt}"`,
].filter(Boolean).join(' · ')

function headView(checks: SeoCheck[], head: PageContent['head'], pageUrl: string): Child[] {
  const get = (name: string) => {
    const tag = head.items.find((t) => t.name === name)
    return tag?.value || tag?.url || ''
  }
  const row = (t: HeadTag) => {
    const status = checks.find((c) => c.title === CHECKS[t.name])?.status ?? 'pass'
    const empty = !t.value && !t.url
    const repeated = t.chars !== undefined && t.name in CHECKS && head.items.find((x) => x.name === t.name) !== t
    // One broken block fails the check of all blocks.
    const tone = repeated ? 'needs-improvement' : t.name === 'JSON-LD' ? (t.broken ? 'poor' : 'good') : TONE[status]
    const note = repeated ? 'repeated' : empty ? (status === 'pass' ? 'not set' : 'missing') : t.broken ? 'broken' : t.chars !== undefined ? `${t.chars} characters` : status !== 'pass' && t.name !== 'JSON-LD' ? 'see Checks' : ''
    // Only the plain title and description have a length to keep to.
    const plain = note === 'not set' || (t.chars !== undefined && !CHECKS[t.name])
    return h('div', { class: 'item' },
      h('div', { class: 'item-head' }, h('strong', {}, t.name), !!note && chip(plain ? 'none' : tone, note)),
      !empty && h('p', {}, [t.value, t.url].filter(Boolean).join(' · ')),
    )
  }
  const group = (title: string, tags: HeadTag[], none?: string) => (tags.length || none ? [h('h3', {}, title), ...tags.map(row), !tags.length && muted(none ?? '')] : [])
  const main = head.items.filter((t) => t.name in CHECKS ? t.name !== 'JSON-LD' : /^(charset|icon|theme-color|manifest|googlebot|hreflang .*)$/.test(t.name))
  const social = head.items.filter((t) => SOCIAL.test(t.name))
  const data = head.items.filter((t) => t.name === 'JSON-LD')
  const known = new Set([...main, ...social, ...data])

  const canonical = get('canonical')
  const address = new URL(URL.canParse(canonical, pageUrl) ? canonical || pageUrl : pageUrl, pageUrl)
  const [title, description] = [get('title'), get('description')]
  const image = get('og:image') || get('twitter:image')
  return [
    h('h3', {}, 'In Google (approximate)'),
    h('div', { class: 'preview' },
      muted([address.host, ...address.pathname.split('/').filter(Boolean)].join(' › ')),
      h('strong', { class: 'link' }, cut(title || 'No title', 60)),
      muted(description ? cut(description, 160) : 'No description. Google picks text from the page.'),
    ),
    h('h3', {}, 'When shared (approximate)'),
    h('div', { class: 'preview' },
      cover(image),
      muted(address.host),
      h('strong', {}, cut(get('og:title') || get('twitter:title') || title || 'No title', 90)),
      muted(cut(get('og:description') || get('twitter:description') || description || 'No description', 120)),
    ),
    ...group('Search and browser', main),
    ...group('Social', social, 'No og: or twitter: tags.'),
    ...group('Structured data', data, 'No JSON-LD.'),
    ...group('Other tags', head.items.filter((t) => !known.has(t))),
    left(head.total, head.items.length),
  ]
}

/** The picture only when the page itself already shows it. Drawing that element never requests a file. */
function cover(image: string) {
  const raw = document.querySelector('meta[property="og:image" i], meta[name="twitter:image" i]')?.getAttribute('content')
  const own = raw && URL.canParse(raw, document.baseURI) && [...document.images].find((img) => img.naturalWidth && img.currentSrc === new URL(raw, document.baseURI).href)
  if (!own) return h('div', { class: 'cover' }, image ? `Image, not loaded here: ${image}` : 'No image')
  const canvas = h('canvas', { class: 'cover', width: '600', height: '314', role: 'img', 'aria-label': 'Shared image' }) as HTMLCanvasElement
  // Sharing apps crop to about 1.91 to 1.
  const scale = Math.max(600 / own.naturalWidth, 314 / own.naturalHeight)
  const [width, height] = [own.naturalWidth * scale, own.naturalHeight * scale]
  canvas.getContext('2d')?.drawImage(own, (600 - width) / 2, (314 - height) / 2, width, height)
  return canvas
}
