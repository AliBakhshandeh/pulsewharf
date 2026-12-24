import type { ElementFacts } from './types.ts'

/** Tag name of the widget; custom elements need a hyphen. Everything inside it is ignored by the measurements. */
export const HOST = 'pulse-wharf'

/** The widget's own file: a script tag, or a chunk that a bundler named after the package. */
export const isOwnFile = (url: string) => /[/_-]pulsewharf[\w.-]*\.m?js/.test(url)

/** Addresses the widget itself requested; they are not part of the page. */
export const ownRequests = new Set<string>()

/** A short readable path to an element: stops at an id, at most four levels. */
export function selectorOf(el: Element): string {
  const parts: string[] = []
  for (let node: Element | null = el; node && parts.length < 4; node = node.parentElement) {
    const classes = [...node.classList].slice(0, 2).map((c) => `.${c}`).join('')
    // Not node.id: in a form with a field named "id", that is the field.
    const id = node.getAttribute('id')
    parts.unshift(node.localName + (id ? `#${id}` : classes))
    if (id) break
  }
  return parts.join(' > ')
}

/** The opening tag only. Query strings can carry tokens, and reports get shared. */
export function tagOf(el: Element): string {
  return (el.cloneNode(false) as Element).outerHTML.replace(/\?[^"'\s>]*/g, '?…').slice(0, 200)
}

export function factsOf(el: Element): ElementFacts {
  const out: ElementFacts = { selector: selectorOf(el), html: tagOf(el) }
  if (el instanceof HTMLImageElement) {
    const box = el.getBoundingClientRect()
    out.loading = el.getAttribute('loading') ?? undefined
    out.fetchPriority = el.getAttribute('fetchpriority') ?? undefined
    out.objectFit = getComputedStyle(el).objectFit
    out.shown = { width: Math.round(box.width), height: Math.round(box.height) }
  }
  return out
}

// naturalWidth is corrected for srcset density; a detached image of the same URL reports the file's own pixels.
export async function filePixels(img: HTMLImageElement) {
  const probe = new Image()
  probe.crossOrigin = img.crossOrigin
  probe.src = img.currentSrc
  try {
    await probe.decode()
  } catch {
    return undefined
  }
  return { width: probe.naturalWidth, height: probe.naturalHeight }
}
