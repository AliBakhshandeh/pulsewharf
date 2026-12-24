import { type LabMessage, readLab, resultOf } from '../core/lab.ts'
import { testPage } from './test-page.ts'

const MAX_REPORTS = 20
let busy = false

chrome.action.onClicked.addListener(async ({ id: tabId }) => {
  if (tabId === undefined) return
  try {
    // Firefox has no debugger for extensions; there the widget asks `pulsewharf serve`.
    if (chrome.debugger) await chrome.scripting.executeScript({ target: { tabId }, files: ['bridge.js'] })
    // The page's own world: only there do custom elements exist and are the page's errors visible.
    await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', files: ['page.js'] })
  } catch {
    // Browser pages and the extension stores do not allow extensions.
    await chrome.action.setBadgeText({ tabId, text: '!' })
    await chrome.action.setTitle({ tabId, title: 'pulsewharf cannot run on this page' })
  }
})

chrome.runtime.onConnect.addListener((port) => {
  const stop = new AbortController()
  port.onDisconnect.addListener(() => stop.abort())
  const send = (message: LabMessage) => {
    if (!stop.signal.aborted) port.postMessage(message)
  }
  port.onMessage.addListener(async (detail: string) => {
    const request = readLab(JSON.parse(detail))
    if (typeof request === 'string') return send({ error: request })
    if (new URL(request.url).origin !== port.sender?.origin) return send({ error: 'A page can only test its own site' })
    // Two tests at once would slow each other down.
    if (busy) return send({ error: 'Another test is running. Try again when it is done.' })
    busy = true
    try {
      const report = await testPage(request, (progress) => send({ progress }), stop.signal)
      const id = `${Date.now()}`
      const old = Object.keys(await chrome.storage.session.get()).sort().slice(0, 1 - MAX_REPORTS)
      await chrome.storage.session.remove(old)
      await chrome.storage.session.set({ [id]: report })
      send({ result: resultOf(request, report, id) })
    } catch (e) {
      send({ error: (e as Error).message.split('\n')[0] })
    } finally {
      busy = false
    }
  })
})

chrome.runtime.onMessage.addListener((message: { open?: unknown }) => {
  if (typeof message.open === 'string' && /^\d+$/.test(message.open)) void chrome.tabs.create({ url: chrome.runtime.getURL(`report.html#${message.open}`) })
})
