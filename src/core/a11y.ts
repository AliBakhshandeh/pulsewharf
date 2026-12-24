import { HOST, selectorOf } from './dom.ts'
import { redact } from './redact.ts'
import type { A11yCheck, Change } from './types.ts'

type Rgba = [r: number, g: number, b: number, a: number]

const linear = (byte: number) => {
  const v = byte / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
const luminance = ([r, g, b]: Rgba) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
export function contrast(a: Rgba, b: Rgba): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}
/** `top` drawn over an opaque `base`. */
export const over = (top: Rgba, base: Rgba): Rgba => [0, 1, 2].map((i) => top[i] * top[3] + base[i] * (1 - top[3])).concat(1) as Rgba
const hex = (c: Rgba) => `#${c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`

/** The nearest darker or lighter version of the text colour that is readable. */
export function readable(text: Rgba, back: Rgba, needed: number): Rgba | undefined {
  const options = ([[0, 0, 0], [255, 255, 255]] as const).flatMap((end) => {
    for (let i = 1; i <= 50; i++) {
      const mixed = [...[0, 1, 2].map((k) => Math.round(text[k] + ((end[k] - text[k]) * i) / 50)), 1] as Rgba
      if (contrast(mixed, back) >= needed) return [{ i, mixed }]
    }
    return []
  })
  return options.sort((a, b) => a.i - b.i)[0]?.mixed
}

/** Reads any CSS colour, including oklch and color-mix, by drawing it. */
function colorReader() {
  const ctx = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!
  const known = new Map<string, Rgba>()
  return (css: string): Rgba => {
    let c = known.get(css)
    if (!c) {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = css
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
      c = [r, g, b, a / 255]
      known.set(css, c)
    }
    return c
  }
}

/** What is behind the text; undefined when a picture, transparency or positioning makes it uncertain. */
function backgroundOf(el: Element, read: (css: string) => Rgba): Rgba | undefined {
  const layers: Rgba[] = []
  for (let node: Element | null = el; node; node = node.parentElement) {
    const s = getComputedStyle(node)
    if (s.backgroundImage !== 'none' || Number(s.opacity) < 1 || s.mixBlendMode !== 'normal' || s.filter !== 'none') return undefined
    const c = read(s.backgroundColor)
    if (c[3] > 0) layers.push(c)
    if (c[3] === 1) return layers.reduceRight((base, top) => over(top, base))
    // It may lie on top of something that is not one of its parents.
    if (s.position === 'absolute' || s.position === 'fixed' || s.position === 'sticky') return undefined
  }
  if (getComputedStyle(document.documentElement).colorScheme.includes('dark')) return undefined
  return layers.reduceRight((base, top) => over(top, base), [255, 255, 255, 1] as Rgba)
}

export const visible = (el: Element) => {
  const box = el.getBoundingClientRect()
  // One or two pixels wide is the usual way to write text for screen readers only.
  return box.width > 2 && box.height > 2 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true })
}

export function textOf(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
  if (!(node instanceof Element) || node.getAttribute('aria-hidden') === 'true') return ''
  return node.getAttribute('aria-label') || (node.localName === 'img' && node.getAttribute('alt')) || node.getAttribute('title') || [...(node.shadowRoot ?? node).childNodes].map(textOf).join('')
}
export function hasName(el: Element): boolean {
  const ids = el.getAttribute('aria-labelledby')?.split(/\s+/) ?? []
  if (ids.some((id) => (el.getRootNode() as Document).getElementById(id)?.textContent?.trim())) return true
  if (el instanceof HTMLInputElement && (['submit', 'reset'].includes(el.type) || (el.type === 'button' && el.value.trim()) || (el.type === 'image' && el.alt.trim()))) return true
  return !!textOf(el).trim()
}

/** Frames that are hidden, such as those of analytics scripts, need no title. */
export const isNamelessFrame = (el: Element) => visible(el) && !el.closest('[aria-hidden="true"], [tabindex="-1"]') && !hasName(el)

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex^="-"])'
const MAX_TEXTS = 4000

/** Gives the page time between small pieces of work, so this check never becomes a long task itself. */
export function pacer() {
  let since = performance.now()
  return async () => {
    if (performance.now() - since < 8) return
    await new Promise((done) => setTimeout(done))
    since = performance.now()
  }
}

export interface A11yResult {
  checks: A11yCheck[]
  /** the elements behind each failed check, by its title */
  elements: Map<string, Element[]>
}

/** Checks what is on screen now. An automatic check finds only part of all accessibility problems. */
export async function runA11y(): Promise<A11yResult> {
  const rest = pacer()
  const checks: A11yCheck[] = []
  const elements = new Map<string, Element[]>()
  const add = (title: string, bad: Element[], status: 'warn' | 'fail', fix: string, detail?: string, change?: Change) => {
    if (bad.length) elements.set(title, bad)
    checks.push(bad.length ? { title, status, count: bad.length, found: `${bad.length} element${bad.length > 1 ? 's' : ''}: ${detail ?? bad.slice(0, 3).map(selectorOf).join(', ')}`, fix, change } : { title, status: 'pass', count: 0, found: 'no problem found' })
  }
  const pick = async (selector: string, bad: (el: Element) => boolean) => {
    const out: Element[] = []
    for (const el of document.querySelectorAll(selector)) {
      if (el.closest(HOST) === null && bad(el)) out.push(el)
      await rest()
    }
    return out
  }

  // Contrast
  const read = colorReader()
  const texts = new Set<Element>()
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walker.nextNode() && texts.size < MAX_TEXTS) {
    const el = walker.currentNode.parentElement
    if (el && walker.currentNode.textContent?.trim() && !/^(script|style|noscript|template|option|title)$/.test(el.localName)) texts.add(el)
  }
  const low: { el: Element; ratio: number; needed: number; text: Rgba; back: Rgba }[] = []
  let unknown = 0
  for (const el of texts) {
    await rest()
    if (!el.isConnected || !visible(el) || el.closest(':disabled, [aria-disabled="true"]')) continue
    const s = getComputedStyle(el)
    const color = read(s.webkitTextFillColor || s.color)
    if (!color[3]) continue
    const back = backgroundOf(el, read)
    if (!back) {
      unknown++
      continue
    }
    const size = parseFloat(s.fontSize)
    const needed = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5
    const text = over(color, back)
    const ratio = contrast(text, back)
    if (ratio < needed) low.push({ el, ratio, needed, text, back })
  }
  low.sort((a, b) => a.ratio / a.needed - b.ratio / b.needed)
  const better = low[0] && readable(low[0].text, low[0].back, low[0].needed)
  add('Text contrast', low.map((x) => x.el), 'fail', 'Use a darker or lighter colour for the text. Change the shared colour, not each element.',
    low.slice(0, 3).map((x) => `${selectorOf(x.el)} has ${x.ratio.toFixed(2)}, needs ${x.needed} (${hex(x.text)} on ${hex(x.back)})`).join('; '),
    better && { before: `color: ${hex(low[0].text)};`, after: `color: ${hex(better)};` })
  const contrastCheck = checks.at(-1)!
  if (unknown) contrastCheck.found += `. ${unknown} more could not be measured, because of an image, transparency or position behind the text`
  if (texts.size >= MAX_TEXTS) contrastCheck.found += `. Only the first ${MAX_TEXTS} texts were checked`

  // Names and keyboard
  add('Buttons and links have a name', await pick('button, a[href], [role="button"], [role="link"], input[type="button"], input[type="image"]', (el) => visible(el) && !el.closest('[aria-hidden="true"]') && !hasName(el)), 'fail', 'Add text, or an aria-label that says what the control does.')
  add('Form fields have a label', await pick('input:not([type="hidden"]):not([type="submit"]):not([type="reset"]):not([type="button"]):not([type="image"]), select, textarea', (el) => visible(el) && !(el as HTMLInputElement).labels?.length && !hasName(el) && !el.getAttribute('placeholder')), 'fail', 'Connect a <label> to the field, or add aria-label.')
  add('Frames have a title', await pick('iframe', isNamelessFrame), 'fail', 'Add a title attribute that says what the frame shows.')
  add('Controls work with the keyboard', await pick('[role="button"], [role="link"], [role="checkbox"], [role="switch"], [onclick]', (el) => visible(el) && !el.matches(FOCUSABLE) && !el.matches('button, input, select, textarea, label, body, [tabindex="-1"], [aria-disabled="true"]') && !el.querySelector(FOCUSABLE)), 'fail', 'Use a real <button> or <a href>. They get focus and keyboard support for free.')
  add('Hidden parts cannot get focus', await pick('[aria-hidden="true"]', (el) => (el.matches(FOCUSABLE) && visible(el)) || [...el.querySelectorAll(FOCUSABLE)].some(visible)), 'fail', 'Add inert to the hidden part, or remove aria-hidden.')
  add('Focus order follows the page', await pick('[tabindex]', (el) => Number(el.getAttribute('tabindex')) > 0), 'warn', 'Use tabindex="0" and put the elements in the right order in the HTML.')
  let level = 0
  add('Headings do not skip a level', await pick('h1, h2, h3, h4, h5, h6', (el) => {
    if (!visible(el)) return false
    const now = Number(el.localName[1])
    const skips = level > 0 && now > level + 1
    level = now
    return skips
  }), 'warn', 'Use the next heading level, and set its size with CSS.')
  const viewport = document.querySelector('meta[name="viewport" i]')
  const rules = viewport?.getAttribute('content') ?? ''
  const max = /maximum-scale\s*=\s*([\d.]+)/i.exec(rules)
  add('The page can be zoomed', viewport && (/user-scalable\s*=\s*(no|0)/i.test(rules) || (max && Number(max[1]) < 2)) ? [viewport] : [], 'fail', 'Remove user-scalable and maximum-scale from the viewport tag.', rules)
  return { checks: redact(checks), elements }
}
