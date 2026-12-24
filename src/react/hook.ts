import type { ComponentStat, ReactReport } from '../core/types.ts'

// The parts of React's internal tree this file reads. React DevTools relies on the same ones.
interface Hook { memoizedState: unknown; queue: unknown; next: Hook | null }
interface Context { context: { displayName?: string }; memoizedValue: unknown; next: Context | null }
export interface Fiber {
  tag: number
  type: unknown
  flags: number
  child: Fiber | null
  sibling: Fiber | null
  alternate: Fiber | null
  memoizedProps: Record<string, unknown> | null
  memoizedState: unknown
  dependencies: { firstContext: Context | null } | null
  actualDuration?: number
}

const CLASS = 1
/** function, class, forwardRef and simple memo components */
const COMPONENTS = new Set([0, CLASS, 11, 15])
const PERFORMED_WORK = 1

type Named = { displayName?: string; name?: string; render?: Named }
const nameOf = (type: unknown) => {
  const t = type as Named | null
  return t?.displayName || t?.name || t?.render?.displayName || t?.render?.name || 'Anonymous'
}

/** Same content in a new object or function. Elements are never compared, so they count as changed. */
function looksSame(a: unknown, b: unknown): boolean {
  if (typeof a === 'function' && typeof b === 'function') return a.toString() === b.toString()
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || '$$typeof' in a) return false
  const proto = Object.getPrototypeOf(a)
  if (proto !== Object.getPrototypeOf(b) || (proto !== Object.prototype && proto !== Array.prototype)) return false
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>]
  const keys = Object.keys(x)
  return keys.length === Object.keys(y).length && keys.every((k) => Object.is(x[k], y[k]))
}

function stateChanged(next: Fiber, prev: Fiber): boolean {
  if (next.tag === CLASS) return next.memoizedState !== prev.memoizedState
  let a = next.memoizedState as Hook | null
  let b = prev.memoizedState as Hook | null
  while (a && b) {
    // Only state hooks have a queue; refs, memos and effects do not cause renders.
    if (a.queue && !Object.is(a.memoizedState, b.memoizedState)) return true
    a = a.next
    b = b.next
  }
  return false
}

function changedContexts(next: Fiber, prev: Fiber): string[] {
  const out: string[] = []
  let a = next.dependencies?.firstContext ?? null
  let b = prev.dependencies?.firstContext ?? null
  while (a && b && a.context === b.context) {
    if (!Object.is(a.memoizedValue, b.memoizedValue)) out.push(a.context.displayName || 'context')
    a = a.next
    b = b.next
  }
  return out
}

/** Why a component rendered again, and whether that looks avoidable. */
export function explain(next: Fiber, prev: Fiber): { reasons: string[]; avoidable: boolean } {
  const reasons: string[] = []
  let needed = false
  if (stateChanged(next, prev)) {
    reasons.push('state changed')
    needed = true
  }
  for (const name of changedContexts(next, prev)) {
    reasons.push(`${name} changed`)
    needed = true
  }
  const [a, b] = [next.memoizedProps ?? {}, prev.memoizedProps ?? {}]
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (Object.is(a[key], b[key])) continue
    const same = looksSame(a[key], b[key])
    reasons.push(same ? `new but equal prop "${key}"` : `prop "${key}" changed`)
    needed ||= !same
  }
  // React gives a component a new props object whenever its parent rendered. The same object means
  // the component asked for this itself, for example through useDeferredValue or forceUpdate.
  if (!reasons.length && next.memoizedProps === prev.memoizedProps) return { reasons: ['own update'], avoidable: false }
  if (!reasons.length) reasons.push('parent rendered')
  return { reasons, avoidable: !needed }
}

function ownTime(next: Fiber, prev: Fiber) {
  let time = next.actualDuration ?? 0
  // Children that were not visited keep the duration of an older render.
  if (next.child !== prev.child) for (let c = next.child; c; c = c.sibling) time -= c.actualDuration ?? 0
  return Math.max(0, time)
}

export function createTracker() {
  const stats = new Map<unknown, ComponentStat>()
  let commits = 0
  let hydrationMs: number | undefined
  let error: string | undefined

  return {
    stop(reason: unknown) {
      error = reason instanceof Error ? reason.message : String(reason)
    },
    commit(root: { current: Fiber }) {
      if (error) return
      try {
        commits++
        const { current } = root
        const wasDehydrated = (f: Fiber | null) => (f?.memoizedState as { isDehydrated?: boolean } | null)?.isDehydrated === true
        if (wasDehydrated(current.alternate) && !wasDehydrated(current)) hydrationMs = current.actualDuration
        const stack: Fiber[] = [current]
        for (let next = stack.pop(); next; next = stack.pop()) {
          const prev = next.alternate
          if (!prev) continue
          if (COMPONENTS.has(next.tag) && next.flags & PERFORMED_WORK) {
            const { reasons, avoidable } = explain(next, prev)
            const stat = stats.get(next.type) ?? { name: nameOf(next.type), rerenders: 0, avoidable: 0, ms: 0, reasons: {} }
            stat.rerenders++
            if (avoidable) stat.avoidable++
            stat.ms += ownTime(next, prev)
            for (const r of reasons) stat.reasons[r] = (stat.reasons[r] ?? 0) + 1
            stats.set(next.type, stat)
          }
          // Same child pointer: React did not go into this subtree.
          if (next.child !== prev.child) for (let c = next.child; c; c = c.sibling) stack.push(c)
        }
      } catch (e) {
        // A React version with other internals must never break the app.
        error = String(e)
      }
    },
    read: (build: ReactReport['build']): ReactReport => ({
      build, commits, hydrationMs, error,
      components: [...stats.values()].sort((a, b) => b.ms - a.ms || b.avoidable - a.avoidable).slice(0, 50).map((s) => ({ ...s, reasons: { ...s.reasons } })),
    }),
  }
}

interface DevToolsHook {
  renderers?: Map<number, { bundleType?: number }>
  isDisabled?: boolean
  supportsFiber: boolean
  inject(renderer: { bundleType?: number }): number
  onCommitFiberRoot(id: number, root: { current: Fiber }, ...rest: unknown[]): void
  onCommitFiberUnmount(): void
  onPostCommitFiberRoot(): void
  onScheduleFiberRoot(): void
  checkDCE(): void
}

/** Starts tracking. Must run before react-dom loads, because React looks for this hook once. */
export function install() {
  const g = globalThis as { __REACT_DEVTOOLS_GLOBAL_HOOK__?: DevToolsHook } & typeof globalThis
  if (typeof window === 'undefined' || g.__PULSEWHARF_REACT__) return
  const nothing = () => {}
  // React DevTools or Fast Refresh may already own the hook. Then listen in, do not replace it.
  const renderers = new Map<number, { bundleType?: number }>()
  const existing = g.__REACT_DEVTOOLS_GLOBAL_HOOK__
  const hook: DevToolsHook = existing ?? {
    renderers,
    supportsFiber: true,
    inject(renderer) {
      const id = renderers.size + 1
      renderers.set(id, renderer)
      return id
    },
    onCommitFiberRoot: nothing, onCommitFiberUnmount: nothing, onPostCommitFiberRoot: nothing, onScheduleFiberRoot: nothing, checkDCE: nothing,
  }
  const tracker = createTracker()
  // Fast Refresh keeps no list of renderers, so their build type is noted as they register.
  const types = new Set([...(hook.renderers?.values() ?? [])].map((r) => r.bundleType))
  try {
    // The property of React DevTools has only a getter: assigning to it throws, and would stop the app.
    if (!existing) g.__REACT_DEVTOOLS_GLOBAL_HOOK__ = hook
    if (hook.isDisabled) throw new Error('This app turned React DevTools support off')
    const inject = hook.inject
    hook.inject = function (renderer) {
      types.add(renderer.bundleType)
      return inject.call(this, renderer)
    }
    const original = hook.onCommitFiberRoot
    hook.onCommitFiberRoot = function (id, root, ...rest) {
      original?.call(this, id, root, ...rest)
      tracker.commit(root)
    }
  } catch (e) {
    tracker.stop(e)
  }
  g.__PULSEWHARF_REACT__ = { read: () => tracker.read(types.has(1) ? 'development' : types.size ? 'production' : 'unknown') }
}
