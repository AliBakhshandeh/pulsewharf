import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AnyMap } from '@jridgewell/trace-mapping'
import { moduleUsage, selfTimes, usedCharacters } from './code.ts'

test('inner coverage ranges override outer ones', () => {
  const used = usedCharacters(10, [
    { ranges: [{ startOffset: 0, endOffset: 10, count: 1 }] },
    { ranges: [{ startOffset: 2, endOffset: 8, count: 0 }] },
  ])
  assert.deepEqual([...used], [1, 1, 0, 0, 0, 0, 0, 0, 1, 1])
})

test('unused characters go to the module they came from', () => {
  // Line 1: columns 0-4 from a.ts, 5-9 from b.ts. Line 2: b.ts.
  const map = new AnyMap({ version: 3, names: [], sources: ['webpack://app/./src/a.ts', '../src/b.ts'], mappings: [[[0, 0, 0, 0], [5, 1, 0, 0]], [[0, 1, 1, 0]]] } as never)
  const used = usedCharacters(14, [{ ranges: [{ startOffset: 0, endOffset: 14, count: 1 }] }, { ranges: [{ startOffset: 5, endOffset: 13, count: 0 }] }])
  assert.deepEqual(moduleUsage('aaaaabbbbb\nbbb', used, map), [
    { file: 'src/a.ts', total: 5, unused: 0 },
    { file: 'src/b.ts', total: 8, unused: 7 },
  ])
})

test('self time belongs to the sample before each delta', () => {
  const frame = { functionName: 'f', url: 'http://x.test/a.js', lineNumber: 0, columnNumber: 5 }
  const idle = { ...frame, functionName: '(idle)', url: '' }
  const [only, ...rest] = selfTimes({ nodes: [{ id: 1, callFrame: frame }, { id: 2, callFrame: idle }], samples: [1, 1, 2, 1], timeDeltas: [100, 2000, 3000, 9000] })
  assert.equal(only.ms, 5)
  assert.equal(rest.length, 0)
})
