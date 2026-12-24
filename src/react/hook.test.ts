import assert from 'node:assert/strict'
import { test } from 'node:test'
import { explain, type Fiber } from './hook.ts'

const fiber = (over: Partial<Fiber>): Fiber => ({ tag: 0, type: null, flags: 1, child: null, sibling: null, alternate: null, memoizedProps: {}, memoizedState: null, dependencies: null, ...over })
const hook = (memoizedState: unknown, queue: unknown = {}) => ({ memoizedState, queue, next: null })

test('new but equal props are avoidable, real changes are not', () => {
  const was = fiber({ memoizedProps: { style: { a: 1 }, n: 1 } })
  assert.deepEqual(explain(fiber({ memoizedProps: { style: { a: 1 }, n: 1 } }), was), { reasons: ['new but equal prop "style"'], avoidable: true })
  assert.equal(explain(fiber({ memoizedProps: { style: { a: 2 }, n: 1 } }), was).avoidable, false)
})

test('state counts, effects do not', () => {
  assert.deepEqual(explain(fiber({ memoizedState: hook(2) }), fiber({ memoizedState: hook(1) })).reasons, ['state changed'])
  assert.deepEqual(explain(fiber({ memoizedState: hook({}, null) }), fiber({ memoizedState: hook({}, null) })), { reasons: ['parent rendered'], avoidable: true })
})

test('a component that scheduled itself is not blamed on its parent', () => {
  const props = {}
  assert.deepEqual(explain(fiber({ memoizedProps: props }), fiber({ memoizedProps: props })), { reasons: ['own update'], avoidable: false })
})
