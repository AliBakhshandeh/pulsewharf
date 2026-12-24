import { fileName, kb } from './diagnose.ts'
import type { Finding, Resource } from './types.ts'

const list = (items: string[]) => items.slice(0, 4).join(', ') + (items.length > 4 ? `, and ${items.length - 4} more` : '')
const time = (r: Resource) => r.end - r.start

/** Requests made by code. */
export const isApi = (r: Resource) => r.initiator === 'fetch' || r.initiator === 'xmlhttprequest' || r.initiator === 'beacon'
const fromCache = (r: Resource) => r.detailed && r.transferSize === 0

/** The longest run of requests where each one starts just after another ends. */
export function chainOf(requests: Resource[]): Resource[] {
  const sorted = [...requests].sort((a, b) => a.start - b.start)
  // Only lengths and links: this runs at every redraw, and copying the chains is slow after a long session.
  const lengths: number[] = []
  const before: number[] = []
  let last = -1
  sorted.forEach((r, i) => {
    lengths[i] = 1
    before[i] = -1
    for (let p = 0; p < i; p++) {
      const gap = r.start - sorted[p].end
      if (gap >= -1 && gap < 50 && lengths[p] >= lengths[i]) {
        lengths[i] = lengths[p] + 1
        before[i] = p
      }
    }
    if (last < 0 || lengths[i] > lengths[last]) last = i
  })
  const longest: Resource[] = []
  for (let i = last; i >= 0; i = before[i]) longest.unshift(sorted[i])
  return longest
}

export function auditNetwork(resources: Resource[]): Finding[] {
  const out: Finding[] = []
  const api = resources.filter((r) => isApi(r) && r.initiator !== 'beacon')

  const failed = resources.filter((r) => (r.status ?? 0) >= 400)
  if (failed.length) out.push({ title: 'Requests failed', cost: 0, certainty: 'fact', evidence: list(failed.map((r) => `${fileName(r.url)} (${r.status})`)), fix: 'Fix the address or remove the request.' })

  const slow = api.filter((r) => time(r) > 500).sort((a, b) => time(b) - time(a))
  if (slow.length) out.push({ title: 'Slow API calls', cost: time(slow[0]), certainty: 'fact', evidence: list(slow.map((r) => `${fileName(r.url)} ${Math.round(time(r))} ms`)), fix: 'Speed up the endpoint, cache it, or start the request earlier.' })

  const chain = chainOf(api)
  const total = chain.length ? chain.at(-1)!.end - chain[0].start : 0
  if (chain.length >= 3 && total > 300) out.push({ title: 'API requests wait for each other', cost: total - Math.max(...chain.map(time)), certainty: 'guess', evidence: `${chain.length} requests ran one after another in ${Math.round(total)} ms: ${chain.slice(0, 6).map((r) => fileName(r.url)).join(' → ')}`, fix: 'If they do not need each other\'s results, start them together with Promise.all, or load them on the server.' })

  // The method is not visible here, and every GraphQL query uses the same address.
  const twice = [...Map.groupBy(api.filter((r) => !fromCache(r) && !/graphql/i.test(r.url)), (r) => r.url)].flatMap(([url, all]) => {
    const close = all.sort((a, b) => a.start - b.start).filter((r, i) => (i > 0 && r.start - all[i - 1].start < 1000) || (i < all.length - 1 && all[i + 1].start - r.start < 1000))
    return close.length > 1 ? [{ url, n: close.length }] : []
  })
  if (twice.length) out.push({ title: 'The same API request is sent more than once', cost: 0, certainty: 'guess', evidence: list(twice.map((x) => `${fileName(x.url)} ×${x.n} within a second`)), fix: 'Share one request between components, with a query cache or a common parent. React Strict Mode also doubles requests, but only in development.' })

  // Same address, really downloaded more than once. This stays a guess: it may be intended.
  const files = [...Map.groupBy(resources.filter((r) => !isApi(r) && r.transferSize > r.encodedSize && r.encodedSize > 0), (r) => r.url)].filter(([, all]) => all.length > 1)
  if (files.length) out.push({ title: 'The same file is downloaded more than once', cost: 0, certainty: 'guess', evidence: list(files.map(([url, all]) => `${fileName(url)} ×${all.length}`)), fix: 'Let the browser cache it.' })

  const large = api.filter((r) => r.encodedSize > 300_000).sort((a, b) => b.encodedSize - a.encodedSize)
  if (large.length) out.push({ title: 'Large API responses', cost: 0, certainty: 'fact', evidence: list(large.map((r) => `${fileName(r.url)} ${kb(r.encodedSize)}`)), fix: 'Return only the fields and rows this page shows, or split the response into pages.' })
  return out
}
