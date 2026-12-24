import { summarize } from './compare.ts'
import type { Report, Summary } from './types.ts'

export interface SavedRun {
  time: string
  url: string
  values: Summary
}

const KEY = 'pulsewharf:runs'

export function savedRuns(): SavedRun[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(list) ? list.filter((r) => r && typeof r.time === 'string' && typeof r.url === 'string' && r.values && typeof r.values === 'object') : []
  } catch {
    return []
  }
}

/** Keeps the newest 20 runs, values only: the storage belongs to the app being measured. False when it is full or blocked. */
export function saveRun(report: Report): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify([{ time: report.time, url: report.url, values: summarize(report) }, ...savedRuns()].slice(0, 20)))
    return true
  } catch {
    return false
  }
}
