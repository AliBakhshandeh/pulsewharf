// Fails when the widget grows past the budget: what a page loads with the script tag.
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const BUDGET_KB = 48 // gzip; 44.5 KB at 1.0.0, 46.0 KB with the mobile and desktop tests of 1.1.0

const kb = gzipSync(readFileSync(new URL('../dist/pulsewharf.min.js', import.meta.url))).byteLength / 1024
console.log(`widget: ${kb.toFixed(1)} KB gzip, budget ${BUDGET_KB} KB`)
if (kb > BUDGET_KB) {
  console.error('Over the budget: make it smaller, or raise BUDGET_KB in scripts/bundle-size.ts and say why in the pull request.')
  process.exit(1)
}
