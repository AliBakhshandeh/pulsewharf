// 24×24 line icons, drawn with the text colour.
const PATHS = {
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  gauge: 'M4 18a9 9 0 1 1 16 0M12 14l4-5',
  issues: 'M12 4l9 16H3zM12 10v4M12 17v.5',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 7v5l3 2',
  search: 'M10 4a6 6 0 1 0 0 12a6 6 0 0 0 0-12M15 15l5 5',
  compare: 'M7 4v13M4 14l3 3 3-3M17 20V7M14 10l3-3 3 3',
  react: 'M12 11v2M12 8c5 0 9 1.800 9 4s-4 4-9 4-9-1.800-9-4 4-4 9-4M8.500 10c2.500-4.300 6-6.900 7.900-5.800s1.500 5.500-1 9.800-6 6.900-7.900 5.800-1.500-5.500 1-9.800',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5',
  fixes: 'M4 12l5 5L20 6',
  timeline: 'M4 6h8M9 12h9M6 18h6M4 3v18',
  network: 'M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4',
  errors: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 8v5M12 16v.5',
  accessibility: 'M12 3.500v.5M4 8l8 1.500L20 8M12 9.500V14M12 14l-4 7M12 14l4 7',
  memory: 'M6 6h12v12H6zM9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3',
  budget: 'M4 20h16M7 20v-6M12 20V8M17 20V4',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  close: 'M6 6l12 12M18 6L6 18',
  back: 'M11 5l-7 7 7 7M4 12h16',
  next: 'M9 5l7 7-7 7',
  previous: 'M15 5l-7 7 7 7',
}
export type IconName = keyof typeof PATHS

export function icon(name: IconName): SVGElement {
  const NS = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(NS, 'svg')
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: '18', height: '18', class: 'icon', 'aria-hidden': 'true' })) svg.setAttribute(k, v)
  const path = document.createElementNS(NS, 'path')
  path.setAttribute('d', PATHS[name])
  svg.append(path)
  return svg
}
