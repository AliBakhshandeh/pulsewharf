import { HOST } from '../core/dom.ts'
import type { Lab, LabMessage, LabResult } from '../core/lab.ts'
import { mount } from '../index.ts'
import type { Pulsewharf } from '../ui/widget.ts'
import { MESSAGE, OPEN, READY, RUN, STOP } from './events.ts'

const send = (name: string, detail?: string) => document.dispatchEvent(new CustomEvent(name, { detail, cancelable: true }))

const lab: Lab = {
  run: (request, onProgress, signal) =>
    new Promise<LabResult>((resolve, reject) => {
      const done = new AbortController()
      const end = (finish: () => void) => {
        done.abort()
        finish()
      }
      document.addEventListener(MESSAGE, (e) => {
        const message = JSON.parse((e as CustomEvent<string>).detail) as LabMessage
        if ('progress' in message) onProgress(message.progress)
        else if ('result' in message) end(() => resolve(message.result))
        else end(() => reject(new Error(message.error)))
      }, { signal: done.signal })
      signal.addEventListener('abort', () => {
        send(STOP)
        end(() => reject(signal.reason))
      }, { signal: done.signal })
      if (send(READY)) end(() => reject(new Error('The extension was updated. Reload this page.')))
      else send(RUN, JSON.stringify(request))
    }),
  open: (report) => void send(OPEN, report),
}

// Runs at every click on the toolbar button: adds the widget once, then opens or closes it.
mount()
const widget = document.querySelector<Pulsewharf>(HOST)
if (widget && !send(READY)) widget.lab = lab
const press = (tries: number) => {
  const button = widget?.shadowRoot?.querySelector<HTMLElement>('[data-key="close"], [data-key="launcher"]')
  if (button) button.click()
  // The widget draws only after the page has painted.
  else if (tries) setTimeout(press, 50, tries - 1)
}
press(60)
