import { CPUS, DEVICES, NETWORKS, SERVE, SPEEDS, type Device, type LabRequest, type LabResult, type Speed } from '../core/lab.ts'
import { format, METRICS, rate } from '../core/score.ts'
import type { MetricName } from '../core/types.ts'
import { button, h, table } from './dom.ts'
import { chip, choices } from './views.ts'

export interface LabState extends Speed {
  device: Device
  click: string
  /** what the running test is doing */
  progress?: string
  error?: string
  /** nothing answered on this machine */
  offline?: boolean
  results: Partial<Record<Device, LabResult>>
}

export const labStart = (): LabState => ({ device: 'mobile', ...SPEEDS.mobile, click: '', results: {} })

const speedText = (r: LabRequest) => `${NETWORKS[r.network]}, CPU ${r.cpu}×`

export function labView(state: LabState, runs: number, now: (name: MetricName) => number | undefined, on: { change(next: Partial<LabState>): void; run(): void; stop(): void; copy(text: string): void; open?(report: string): void }) {
  const running = state.progress !== undefined
  const results = Object.values(state.results).sort((a, b) => b.device.localeCompare(a.device))
  const cell = (name: MetricName, value?: number) => (value === undefined ? '–' : chip(rate(name, value), format(name, value)))
  const click = h('input', { type: 'search', placeholder: 'Click for INP, for example #buy', 'aria-label': 'CSS selector of an element to click, to measure INP', 'data-key': 'lab-click' }) as HTMLInputElement
  click.value = state.click
  click.disabled = running
  // No redraw: it would interrupt the typing.
  click.oninput = () => (state.click = click.value)
  return h('section', { class: 'lab' },
    h('div', { class: 'lab-head' },
      h('h3', { class: 'grow' }, 'Test as mobile or desktop'),
      running ? button('Stop', 'lab-run', on.stop) : button('Run test', 'lab-run', on.run, { class: 'primary' }),
    ),
    h('p', { class: 'muted', role: 'status' }, running ? `${state.progress}…` : `Loads this page ${runs === 1 ? 'once' : `${runs} times`} ${on.open ? 'in a new window, with your logins,' : 'in a clean Chrome'} with the device, network and CPU below.`),
    state.offline && h('div', { class: 'note' }, 'Start the test service in your project, then run again:', h('pre', {}, SERVE), button('Copy command', 'lab-copy', () => on.copy(SERVE))),
    !!state.error && h('p', { class: 'note', role: 'alert' }, state.error),
    results.length > 0 && table(['Metric', '#This load', ...results.map((r) => `#${DEVICES[r.device]}`)], METRICS.map((name) => [name, cell(name, now(name)), ...results.map((r) => cell(name, r.values[name]))])),
    ...results.map((r) => h('p', { class: 'muted' }, `${DEVICES[r.device]}: ${speedText(r)}, ${r.runs === 1 ? '1 run' : `median of ${r.runs}`}, ${new Date(r.time).toLocaleTimeString()}. `, on.open ? button('Causes and fixes', `lab-report-${r.device}`, () => on.open?.(r.report), { class: 'link' }) : h('a', { href: r.report, target: '_blank', rel: 'noopener' }, 'Causes and fixes'))),
    choices('device', 'Device', DEVICES, state.device, (device) => on.change({ device, ...SPEEDS[device] }), running),
    choices('network', 'Network', NETWORKS, state.network, (network) => on.change({ network }), running),
    choices('cpu', 'CPU slowdown', CPUS, String(state.cpu) as unknown as keyof typeof CPUS, (cpu) => on.change({ cpu: Number(cpu) }), running),
    click,
  )
}
