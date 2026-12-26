const ADDRESS_KEYS = new Set(['url', 'file'])

/**
 * Reports get shared, and query strings can hold tokens. Each query becomes a number, so two
 * addresses that differ only in their query still count as two.
 */
export function redact<T>(value: T): T {
  const seen = new Map<string, number>()
  const hide = (query: string) => {
    if (!seen.has(query)) seen.set(query, seen.size + 1)
    return `?…${seen.get(query)}`
  }
  const walk = (v: unknown, key = ''): unknown => {
    if (typeof v === 'string') {
      // A whole address: everything after the question mark goes, also after a bracket.
      if (ADDRESS_KEYS.has(key) || (key === 'invoker' && /^[a-z][a-z\d+.-]*:\/\//i.test(v))) return v.replace(/[?].*$/s, hide).replace(/^(https?:[^#]*)#.*$/, '$1')
      // What started a script can also be an element with an address: IMG[src=/a?f[]=…].onload
      return key === 'invoker'
        ? v.replace(/[?].*?(?=\]\.\w+$|$)/s, hide)
        // A path can hold an apostrophe, a query cannot: browsers write it as %27.
        : v.replace(/(https?:\/\/[^\s?#"<>]+)([?#][^\s"'<>]*)/g, (_, base: string, query: string) => base + hide(query))
          // A path of the same site, as in "GET /api/me?token=… failed".
          .replace(/((?:^|[\s"'`(=,:])\.{0,2}\/[^\s?#"<>]*)(\?(?!…)[^\s"'<>]+)/g, (_, base: string, query: string) => base + hide(query))
    }
    if (Array.isArray(v)) return v.map((x) => walk(x, key))
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]))
    return v
  }
  return walk(value) as T
}
