export type Child = Node | string | false | undefined

// Text children only: addresses and markup from the page are never parsed as HTML.
export function h(tag: string, attrs: Record<string, string> = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  el.append(...children.filter((c): c is Node | string => !!c))
  return el
}

/** `key` lets the widget give focus back after it redraws. */
export function button(label: Child | Child[], key: string, onClick: () => void, attrs: Record<string, string> = {}) {
  const el = h('button', { type: 'button', 'data-key': key, ...attrs }, ...[label].flat())
  el.onclick = onClick
  return el
}

export function donut(value?: number, size = 64): SVGElement {
  const make = (tag: string, attrs: Record<string, string | number>) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v))
    return el
  }
  const svg = make('svg', { viewBox: '0 0 36 36', width: size, height: size, 'aria-hidden': 'true' })
  const ring = { cx: 18, cy: 18, r: 15.915, fill: 'none', 'stroke-width': 3 }
  svg.append(make('circle', { ...ring, class: 'track' }))
  if (value) svg.append(make('circle', { ...ring, class: 'arc', 'stroke-dasharray': `${value} 100`, transform: 'rotate(-90 18 18)' }))
  const text = make('text', { x: 18, y: 22, 'text-anchor': 'middle' })
  text.textContent = value === undefined ? '–' : String(value)
  svg.append(text)
  return svg as SVGElement
}

export function bar(label: string, start: number, length: number, total: number, hot: boolean, value: string) {
  const fill = h('i', { class: hot ? 'hot' : '' })
  fill.style.marginLeft = `${(start / total) * 100}%`
  fill.style.width = `${(length / total) * 100}%`
  return h('div', { class: 'row' }, h('span', { title: label }, label), h('span', { class: 'lane' }, fill), h('span', {}, value))
}

export const muted = (text: string) => h('p', { class: 'muted' }, text)

/** Columns whose title starts with "#" hold numbers. */
export function table(columns: string[], rows: Child[][]) {
  const cls = columns.map((c) => (c.startsWith('#') ? { class: 'num' } : {}) as Record<string, string>)
  return h('table', {},
    h('tr', {}, ...columns.map((c, i) => h('th', { scope: 'col', ...cls[i] }, c.replace('#', '')))),
    ...rows.map((cells) => h('tr', {}, ...cells.map((c, i) => h('td', cls[i], c)))),
  )
}
