import { h, button } from './dom.ts'

export interface Marker {
  n: number
  title: string
  tone: string
  element: Element
  onClick(): void
}
export interface Focus {
  element: Element
  tone: string
  /** shown under the frame; left out when a card next to it already explains the issue */
  note?: { title: string; text: string }
}

const GAP = 14
const EDGE = 12

/**
 * Numbers and a frame drawn over the page. Everything is moved with transform only: the browser
 * counts any other movement as layout shift, and that would change the CLS being measured.
 */
export class Overlay {
  readonly view = h('div', { class: 'overlay' })
  #frame = h('div', { class: 'frame', hidden: '' })
  #note = h('div', { class: 'note-card', hidden: '' })
  #markers: { el: HTMLElement; target: Element; offset: number }[] = []
  #focus?: Focus
  #card?: HTMLElement
  #timer?: ReturnType<typeof setInterval>
  #queued = false

  constructor() {
    this.view.append(this.#frame, this.#note)
  }

  /** `card` is placed beside the focused element, or in the middle when there is none. */
  show(markers: Marker[], focus?: Focus, card?: HTMLElement) {
    for (const m of this.#markers) m.el.remove()
    const perElement = new Map<Element, number>()
    this.#markers = markers.map((m) => {
      const offset = perElement.get(m.element) ?? 0
      perElement.set(m.element, offset + 1)
      const el = button(String(m.n), `marker-${m.n}`, m.onClick, { class: `marker ${m.tone}`, 'aria-label': `Issue ${m.n}: ${m.title}` })
      this.view.append(el)
      return { el, target: m.element, offset }
    })
    this.#focus = focus
    this.#card = card
    this.#frame.className = `frame ${focus?.tone ?? ''}`
    this.#note.replaceChildren(...(focus?.note ? [h('strong', {}, focus.note.title), h('p', {}, focus.note.text)] : []))
    this.#place()
    if (!this.#timer) {
      addEventListener('scroll', this.#queue, { capture: true, passive: true })
      addEventListener('resize', this.#queue)
      // Catches elements that move without scrolling, without work on every frame.
      this.#timer = setInterval(this.#place, 250)
    }
  }

  hide() {
    this.show([])
    clearInterval(this.#timer)
    this.#timer = undefined
    removeEventListener('scroll', this.#queue, { capture: true })
    removeEventListener('resize', this.#queue)
  }

  #queue = () => {
    if (this.#queued) return
    this.#queued = true
    requestAnimationFrame(() => {
      this.#queued = false
      this.#place()
    })
  }

  #place = () => {
    const box = (el: Element) => {
      const r = el.getBoundingClientRect()
      return el.isConnected && r.width + r.height > 0 ? r : undefined
    }
    const move = (el: HTMLElement, x: number, y: number) => (el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`)

    // Read every position before writing any, so this never forces layout twice.
    const rects = this.#markers.map((m) => box(m.target))
    const r = this.#focus && box(this.#focus.element)
    const note = r && this.#focus?.note ? this.#note : undefined
    if (note) note.hidden = false
    const noteSize = note && { w: note.offsetWidth, h: note.offsetHeight }
    const cardSize = this.#card && { w: this.#card.offsetWidth, h: this.#card.offsetHeight }

    this.#markers.forEach((m, i) => {
      const rect = rects[i]
      m.el.hidden = !rect || rect.bottom < 0 || rect.top > innerHeight
      // On a small element the number goes above it, so it does not cover the text.
      if (rect) move(m.el, Math.max(2, rect.left - 12) + m.offset * 26, Math.max(2, rect.top - (rect.height < 40 ? 30 : 12)))
    })
    this.#frame.hidden = !r
    this.#note.hidden = !note
    if (r) {
      move(this.#frame, r.left - 4, r.top - 4)
      this.#frame.style.width = `${r.width + 8}px`
      this.#frame.style.height = `${r.height + 8}px`
    }
    if (r && note && noteSize) move(note, clamp(r.left, innerWidth - noteSize.w), clamp(r.bottom + GAP, innerHeight - noteSize.h))
    if (this.#card && cardSize) move(this.#card, ...beside(r, cardSize.w, cardSize.h))
  }
}

const clamp = (value: number, max: number) => Math.max(EDGE, Math.min(value, max - EDGE))

/** The first side of the element with room for the card: right, left, below, above. */
function beside(r: DOMRect | undefined, w: number, h: number): [number, number] {
  if (innerWidth <= 520) return [0, innerHeight - h]
  if (!r) return [(innerWidth - w) / 2, (innerHeight - h) / 2]
  const x = clamp(r.left, innerWidth - w)
  const y = clamp(r.top, innerHeight - h)
  if (r.right + GAP + w + EDGE <= innerWidth) return [r.right + GAP, y]
  if (r.left - GAP - w >= EDGE) return [r.left - GAP - w, y]
  if (r.bottom + GAP + h + EDGE <= innerHeight) return [x, r.bottom + GAP]
  if (r.top - GAP - h >= EDGE) return [x, r.top - GAP - h]
  return [EDGE, innerHeight - h - EDGE]
}
