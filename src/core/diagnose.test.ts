import assert from 'node:assert/strict'
import { test } from 'node:test'
import { diagnose } from './diagnose.ts'
import { rate, score } from './score.ts'
import type { PageFacts, Resource, Snapshot } from './types.ts'

const file = (over: Partial<Resource>): Resource => ({ url: 'http://x.test/a', initiator: 'img', start: 0, end: 0, transferSize: 0, encodedSize: 0, decodedSize: 0, blocking: false, detailed: true, ...over })
// Takes metric and page facts in one object to keep the cases short.
const run = ({ resources = [], longTasks = [], ttfbPhases = [], ...metric }: Partial<Snapshot> & Partial<Omit<PageFacts, 'longTasks'>> & { longTasks?: { start: number; duration: number }[] }) =>
  diagnose(
    { name: 'LCP', value: 4600, phases: [], ...metric },
    { dpr: 2, truncated: false, serverTiming: [], resources, ttfbPhases, longTasks: longTasks.map((t) => ({ ...t, scripts: [] })) },
  )
const lcp = (ttfb: number, delay: number, load: number, render: number) => [
  { label: 'TTFB', ms: ttfb }, { label: 'Load delay', ms: delay }, { label: 'Load time', ms: load }, { label: 'Render delay', ms: render },
]

test('score stays inside the rating colour band', () => {
  assert.equal(score('LCP', 2500), 90)
  assert.equal(score('LCP', 2501), 89)
  assert.equal(score('LCP', 4000), 50)
  assert.equal(score('LCP', 4001), 49)
  assert.equal(score('TTFB', 0), 100)
  assert.equal(rate('FCP', 3001), 'poor')
})

test('a good metric has no findings', () => {
  assert.deepEqual(run({ value: 2000, phases: lcp(900, 500, 300, 300) }), [])
})

test('slow LCP names every cause, largest first', () => {
  const hero = file({ url: 'http://x.test/hero.png', start: 3000, end: 3800, encodedSize: 1_400_000 })
  const found = run({
    phases: lcp(900, 2100, 800, 800),
    element: { selector: 'img', html: '<img>', loading: 'lazy', natural: { width: 2400, height: 1350 }, shown: { width: 390, height: 219 } },
    resource: hero,
    resources: [hero, file({ url: 'http://x.test/app.css', end: 4400, blocking: true })],
  })
  assert.deepEqual(found.map((f) => f.title), [
    'The LCP image is lazy-loaded',
    'Slow first byte from the server',
    'Image is larger than the space it fills',
    'Heavy image format',
    'Render-blocking files delay the paint',
  ])
})

test('a hidden cross-origin file is not reported as measured', () => {
  const [only] = run({ phases: lcp(100, 0, 3000, 0), resource: file({ detailed: false }) })
  assert.equal(only.certainty, 'guess')
})

test('work that ended before the paint window is not blamed', () => {
  const [only, ...rest] = run({
    value: 4500,
    phases: lcp(100, 0, 0, 1500),
    resources: [file({ end: 1200, blocking: true })],
    longTasks: [{ start: 100, duration: 55 }, { start: 2950, duration: 100 }],
  })
  assert.equal(only.title, 'Element renders late')
  assert.equal(rest.length, 0)
})

test('only the part of a long task inside the window counts', () => {
  const [only] = run({ value: 4500, phases: lcp(100, 0, 0, 1500), longTasks: [{ start: 2700, duration: 700 }] })
  assert.equal(only.cost, 400)
})

test('a slow redirect is not blamed on the server', () => {
  const [only] = run({ name: 'TTFB', value: 1900, ttfbPhases: [{ label: 'Redirect and wait', ms: 1500 }, { label: 'Server response', ms: 50 }] })
  assert.equal(only.title, 'Time is lost before the request is sent')
})

test('a revalidated image keeps its real size', () => {
  const found = run({ phases: lcp(100, 0, 900, 0), resource: file({ url: 'http://x.test/hero.png', transferSize: 300, encodedSize: 1_400_000 }) })
  assert.match(found[0].evidence, /1\.4 MB/)
})

test('INP names the function and the forced layout inside it', () => {
  const found = run({
    name: 'INP', value: 400,
    interactions: [{
      type: 'click', selector: 'button', start: 1000, duration: 400, layoutMs: 5,
      phases: [{ label: 'Input delay', ms: 10 }, { label: 'Processing', ms: 350 }, { label: 'Presentation', ms: 40 }],
      scripts: [{ file: 'http://x.test/app.js', fn: 'onSave', char: 42, invoker: 'BUTTON.onclick', start: 1010, ms: 350, forcedLayoutMs: 120 }],
    }],
  })
  assert.deepEqual(found.map((f) => f.title), ['The event handler is slow', 'Code forces layout while it runs'])
  assert.match(found[0].evidence, /onSave in app\.js \(character 42\) 350 ms/)
})

test('CLS groups shifts by likely cause and never calls them measured', () => {
  const moved = [{ selector: 'p', fromX: 0, toX: 0, fromY: 0, toY: 200 }]
  const found = run({ name: 'CLS', value: 0.3, shifts: [
    { time: 900, value: 0.2, moved, nearby: [{ kind: 'image', label: 'a.png' }] },
    { time: 2000, value: 0.1, moved: [], nearby: [] },
  ] })
  assert.deepEqual(found.map((f) => [f.title, f.certainty]), [['Image without a reserved size', 'guess'], ['Content appears or grows above other content', 'guess']])
})

test('a script that explains little of the wait is not a measured cause', () => {
  const [only] = run({ name: 'INP', value: 400, interactions: [{
    type: 'click', selector: 'button', start: 0, duration: 400, layoutMs: 0,
    phases: [{ label: 'Input delay', ms: 390 }, { label: 'Processing', ms: 5 }, { label: 'Presentation', ms: 5 }],
    scripts: [{ file: 'http://x.test/a.js', fn: 'tiny', char: 1, invoker: '', start: 100, ms: 6, forcedLayoutMs: 0 }],
  }] })
  assert.equal(only.certainty, 'guess')
  assert.match(only.evidence, /other 384 ms/)
})

test('an SVG is never too large for its space', () => {
  const found = run({ phases: lcp(100, 0, 2700, 0), element: { selector: 'img', html: '', natural: { width: 2000, height: 1500 }, shown: { width: 400, height: 300 } }, resource: file({ url: 'http://x.test/a.svg', encodedSize: 60_000 }) })
  assert.deepEqual(found.map((f) => f.title), ['Slow download'])
})
