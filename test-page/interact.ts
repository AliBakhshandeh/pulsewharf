import { formatEverything } from './unused.ts'

// Known problems: a slow handler that forces layout, an image with no size, a late banner.
function slowHandler() {
  const box = document.querySelector<HTMLElement>('#box')!
  const end = performance.now() + 300
  for (let i = 0; performance.now() < end; i++) {
    box.style.width = `${100 + (i % 50)}px`
    box.dataset.width = String(box.offsetWidth)
  }
  box.textContent = 'Done'
}
document.querySelector('#slow')!.addEventListener('click', slowHandler)
document.querySelector('#format')!.addEventListener('click', () => formatEverything())

setTimeout(() => {
  const image = new Image()
  image.src = '/hero.png?small'
  image.alt = 'late'
  image.style.width = '600px'
  document.querySelector('#top')!.append(image)
}, 300)
setTimeout(() => document.querySelector('#top')!.insertAdjacentHTML('beforebegin', '<div style="height:120px;background:#ccc">Late banner</div>'), 3000)
