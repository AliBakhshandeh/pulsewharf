import type { LabRequest } from '../core/lab.ts'
import { combine, DOCUMENTS, leavesSite, LIMITS, speedNote } from '../core/runs.ts'
import type { Report } from '../core/types.ts'

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
const major = /Chrome\/(\d+)/.exec(navigator.userAgent)?.[1] ?? '120'
const DEVICE = {
  mobile: { width: 412, height: 839, deviceScaleFactor: 2.625, mobile: true },
  desktop: { width: 1350, height: 940, deviceScaleFactor: 1, mobile: false },
}

/** Loads the page in a window of its own, with the device, network and CPU that were asked for. */
export async function testPage(request: LabRequest, say: (progress: string) => void, signal: AbortSignal): Promise<Report> {
  const device = DEVICE[request.device]
  // A page in a hidden tab never paints, so it needs a window that is on the screen.
  const opened = await chrome.windows.create({ url: 'about:blank', type: 'popup', focused: true, width: Math.max(500, device.width), height: device.height })
  const tabId = opened?.tabs?.[0].id
  if (!opened?.id || tabId === undefined) throw new Error('Could not open a window for the test')
  const target = { tabId }

  let stop = (_: Error) => {}
  const stopped = new Promise<never>((_, reject) => { stop = reject })
  stopped.catch(() => {})
  const onAbort = () => stop(new Error('The test was stopped'))
  signal.addEventListener('abort', onAbort)
  const onDetach = (source: chrome.debugger.Debuggee) => source.tabId === tabId && onAbort()
  let loaded = () => {}
  const pending = new Set<string>()
  let quietSince = Date.now()
  let mainFrame = ''
  const onEvent = (source: chrome.debugger.Debuggee, method: string, params?: object) => {
    if (source.tabId !== tabId) return
    const { requestId } = (params ?? {}) as { requestId: string }
    if (method === 'Page.loadEventFired') loaded()
    else if (method === 'Fetch.requestPaused') {
      const left = leavesSite(request.url, mainFrame, params as Parameters<typeof leavesSite>[2])
      if (left) stop(new Error(left))
      // Not through send(): that gives up as soon as the test is stopped, and this request must still be refused.
      chrome.debugger.sendCommand(target, left ? 'Fetch.failRequest' : 'Fetch.continueRequest', left ? { requestId, errorReason: 'Aborted' } : { requestId }).catch(() => {})
    }
    else if (method === 'Network.requestWillBeSent') pending.add(requestId)
    else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
      pending.delete(requestId)
      quietSince = Date.now()
    }
  }
  chrome.debugger.onDetach.addListener(onDetach)
  chrome.debugger.onEvent.addListener(onEvent)

  const or = <T>(work: Promise<T>) => Promise.race([work, stopped])
  const send = <T = object>(method: string, params?: object) => or(chrome.debugger.sendCommand(target, method, params as Record<string, unknown>) as Promise<T>)
  const evaluate = async <T>(expression: string): Promise<T> => {
    const { result, exceptionDetails } = await send<{ result: { value: T }; exceptionDetails?: { exception?: { description?: string }; text: string } }>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (exceptionDetails) throw new Error((exceptionDetails.exception?.description ?? exceptionDetails.text).split('\n')[0])
    return result.value
  }
  const until = async (ms: number, ready: () => boolean | Promise<boolean>) => {
    for (const end = Date.now() + ms; Date.now() < end; await or(sleep(100))) if (await ready()) return true
    return false
  }

  const click = async (selector: string) => {
    const find = `(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; e.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`
    let at: { x: number; y: number } | null = null
    if (!(await until(10_000, async () => {
      at = await evaluate(find)
      return !!at
    }))) throw new Error(`Nothing on the page matches ${selector}`)
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...at!, button: 'left', clickCount: 1 })
    await or(sleep(1500))
  }

  const load = async (first: boolean) => {
    // Leaves the last run, so nothing of it is still loading.
    await send('Page.navigate', { url: 'about:blank' })
    await or(sleep(300))
    pending.clear()
    const load = new Promise<void>((done) => { loaded = done })
    const { errorText } = await send<{ errorText?: string }>('Page.navigate', { url: request.url })
    if (errorText) throw new Error(`The page did not load: ${errorText}`)
    if (!(await or(Promise.race([load.then(() => true), sleep(90_000)])))) throw new Error('The page did not finish loading within 90 seconds')
    const status = await evaluate<number>(`performance.getEntriesByType('navigation')[0]?.responseStatus ?? 0`)
    if (status >= 400) throw new Error(`The page answered ${status}`)
    // Pages that poll never go idle; ten seconds is enough for late content.
    quietSince = Date.now()
    await until(10_000, () => !pending.size && Date.now() - quietSince > 500)
    if (!(await until(15_000, () => evaluate<boolean>(`performance.getEntriesByName('first-contentful-paint').length > 0`)))) throw new Error('The page showed nothing within 15 seconds after loading')
    await or(sleep(2000))
    if (request.click) await click(request.click)
    const report = await evaluate<Report>('__pulsewharf.report()')
    if (first) {
      Object.assign(report, await evaluate<object>('__pulsewharf.seo()'))
      report.a11y = await evaluate<Report['a11y']>('__pulsewharf.a11y()')
    }
    return report
  }

  try {
    signal.throwIfAborted()
    await chrome.debugger.attach(target, '1.3')
    await send('Page.enable')
    await send('Network.enable')
    mainFrame = (await send<{ frameTree: { frame: { id: string } } }>('Page.getFrameTree')).frameTree.frame.id
    await send('Fetch.enable', DOCUMENTS)
    await send('Network.setCacheDisabled', { cacheDisabled: true })
    await send('Network.setBypassServiceWorker', { bypass: true })
    if (request.network !== 'none') await send('Network.emulateNetworkConditions', LIMITS[request.network])
    await send('Emulation.setCPUThrottlingRate', { rate: request.cpu })
    await send('Emulation.setDeviceMetricsOverride', device)
    if (device.mobile) {
      await send('Emulation.setTouchEmulationEnabled', { enabled: true })
      await send('Emulation.setUserAgentOverride', {
        userAgent: `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Mobile Safari/537.36`,
        userAgentMetadata: { platform: 'Android', platformVersion: '14.0.0', architecture: '', model: 'Pixel 7', mobile: true },
      })
    }
    await send('Page.addScriptToEvaluateOnNewDocument', { source: await (await fetch(chrome.runtime.getURL('inject.js'))).text() })
    const all: Report[] = []
    for (let i = 0; i < request.runs; i++) {
      say(`Run ${i + 1} of ${request.runs}`)
      all.push(await load(i === 0))
    }
    const report = combine(all)
    report.env.notes.push(speedNote(request), 'Tested in your own browser: with your logins and other extensions, and with connections that may already be open.')
    return report
  } finally {
    signal.removeEventListener('abort', onAbort)
    chrome.debugger.onDetach.removeListener(onDetach)
    chrome.debugger.onEvent.removeListener(onEvent)
    // Closing the window also ends the debugging. The user may have closed it already.
    await chrome.windows.remove(opened.id).catch(() => {})
  }
}
