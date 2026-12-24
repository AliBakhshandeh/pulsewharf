import type { LabMessage } from '../core/lab.ts'
import { MESSAGE, OPEN, READY, RUN, STOP } from './events.ts'

// Between the widget, which lives in the page, and the background script. The page can send these events
// too, so a test needs a real click or key press just before, and the background checks the rest.
const scope = globalThis as { pulsewharfBridge?: true }
if (!scope.pulsewharfBridge) {
  scope.pulsewharfBridge = true
  // An updated extension leaves its old script behind, without a connection.
  const on = (name: string, run: (detail: string) => void) => document.addEventListener(name, (e) => chrome.runtime?.id && run((e as CustomEvent<string>).detail))
  const tell = (message: LabMessage) => document.dispatchEvent(new CustomEvent(MESSAGE, { detail: JSON.stringify(message) }))
  let port: chrome.runtime.Port | undefined
  const close = () => {
    port?.disconnect()
    port = undefined
  }

  document.addEventListener(READY, (e) => chrome.runtime?.id && e.preventDefault())
  on(RUN, (detail) => {
    if (!navigator.userActivation.isActive || port) return
    port = chrome.runtime.connect({ name: 'lab' })
    port.onMessage.addListener((message: LabMessage) => {
      if (!('progress' in message)) close()
      tell(message)
    })
    port.onDisconnect.addListener(() => {
      port = undefined
      tell({ error: 'The test was stopped' })
    })
    port.postMessage(detail)
  })
  on(STOP, close)
  on(OPEN, (id) => navigator.userActivation.isActive && void chrome.runtime.sendMessage({ open: id }))
}
