import { AnyMap, decodedMappings, originalPositionFor, type TraceMap } from '@jridgewell/trace-mapping'

export interface CallFrame { functionName: string; url: string; lineNumber: number; columnNumber: number }
export interface CpuProfile { nodes: { id: number; callFrame: CallFrame }[]; samples?: number[]; timeDeltas?: number[] }

/** Time spent in each function itself, in milliseconds. */
export function selfTimes(profile: CpuProfile): { frame: CallFrame; ms: number }[] {
  const frames = new Map(profile.nodes.map((n) => [n.id, n.callFrame]))
  const total = new Map<string, { frame: CallFrame; ms: number }>()
  profile.samples?.forEach((id, i) => {
    const frame = frames.get(id)
    // A delta is the time since the previous sample, so sample i lasted until delta i + 1.
    const ms = (profile.timeDeltas?.[i + 1] ?? 0) / 1000
    if (!frame?.url) return
    const key = `${frame.url}:${frame.lineNumber}:${frame.columnNumber}`
    const entry = total.get(key) ?? { frame, ms: 0 }
    entry.ms += Math.max(0, ms)
    total.set(key, entry)
  })
  return [...total.values()].sort((a, b) => b.ms - a.ms)
}

export interface CoveredFunction { ranges: { startOffset: number; endOffset: number; count: number }[] }

/** One byte per character: 1 when it ran. V8 lists outer ranges first, so inner ones overwrite them. */
export function usedCharacters(length: number, functions: CoveredFunction[]): Uint8Array {
  const used = new Uint8Array(length)
  for (const f of functions) for (const r of f.ranges) used.fill(r.count > 0 ? 1 : 0, r.startOffset, r.endOffset)
  return used
}

export interface Usage { file: string; total: number; unused: number }

const clean = (source: string) => source.replace(/^[\w-]+:\/\/\/?(\[project\]|[^/]*)\//, '').replace(/^(\.\.?\/)+/, '').replace(/\?.*$/, '')

/** Splits a bundle's characters over the original modules they came from. */
export function moduleUsage(code: string, used: Uint8Array, map: TraceMap): Usage[] {
  const out = new Map<string, Usage>()
  const lines = code.split('\n')
  let offset = 0
  decodedMappings(map).forEach((segments, i) => {
    const line = lines[i]
    if (line === undefined) return
    segments.forEach((segment, j) => {
      const source = segment.length > 1 ? map.sources[segment[1]!] : null
      if (!source) return
      const file = clean(source)
      const usage = out.get(file) ?? { file, total: 0, unused: 0 }
      const end = Math.min(segments[j + 1]?.[0] ?? line.length, line.length)
      for (let c = segment[0]; c < end; c++) {
        usage.total++
        if (!used[offset + c]) usage.unused++
      }
      out.set(file, usage)
    })
    offset += line.length + 1
  })
  return [...out.values()]
}

/** Where a function was written. Lines and columns in the frame start at 0. */
export function locate(frame: CallFrame, map?: TraceMap) {
  const original = map && originalPositionFor(map, { line: frame.lineNumber + 1, column: frame.columnNumber })
  if (original?.source) return { name: original.name || frame.functionName || 'anonymous', file: clean(original.source), line: original.line }
  const file = frame.url.split(/[?#]/)[0].split('/').pop() || frame.url
  return { name: `${frame.functionName || 'anonymous'}${frame.columnNumber ? ` (column ${frame.columnNumber + 1})` : ''}`, file, line: frame.lineNumber + 1 }
}

/** Reads the map a script points to: inline, or fetched next to the script. */
export async function readMap(url: string, code: string, get: (url: string) => Promise<string | undefined>): Promise<TraceMap | undefined> {
  const link = [...code.matchAll(/^\/\/[#@] sourceMappingURL=(\S+)\s*$/gm)].at(-1)?.[1]
  if (!link) return
  try {
    const address = new URL(link, url)
    let json: string | undefined
    if (address.protocol === 'data:') json = await (await fetch(address)).text()
    else if (/^https?:$/.test(address.protocol)) json = await get(address.href)
    return json ? new AnyMap(json) : undefined
  } catch {
    return undefined
  }
}
