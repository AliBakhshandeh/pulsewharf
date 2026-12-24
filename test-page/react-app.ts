import { createElement as h, memo, useState } from 'react'

const wait = (ms: number) => {
  const end = performance.now() + ms
  while (performance.now() < end);
}

// memo does not help here: the parent passes a new style object every time.
const UnstableRow = memo(function UnstableRow({ style }: { style: { color: string } }) {
  wait(5)
  return h('li', { style }, 'row')
})
const StableRow = memo(function StableRow({ label }: { label: string }) {
  return h('li', null, label)
})
function StaticFooter() {
  return h('footer', null, 'never changes')
}

export function App() {
  const [count, setCount] = useState(0)
  return h('main', null,
    h('h1', null, 'React page'),
    h('button', { type: 'button', id: 'count', onClick: () => setCount(count + 1) }, `Count ${count}`),
    h('ul', null, h(UnstableRow, { style: { color: 'teal' } }), h(StableRow, { label: 'stable' })),
    h(StaticFooter),
  )
}
