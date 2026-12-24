// Makes pulsewharf-chrome.zip for the Chrome Web Store. Run `npm run build` first.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const folder = mkdtempSync(join(tmpdir(), 'pulsewharf-chrome-'))
cpSync(join(root, 'dist-extension'), folder, { recursive: true })
// Chrome warns about the keys that are only for Firefox.
const { browser_specific_settings: _, background, ...manifest } = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8'))
writeFileSync(join(folder, 'manifest.json'), JSON.stringify({ ...manifest, background: { service_worker: background.service_worker } }, null, 2))
const zip = join(root, 'pulsewharf-chrome.zip')
rmSync(zip, { force: true })
execFileSync('zip', ['-qrX', zip, '.', '-x', '.*'], { cwd: folder })
console.log(`${zip}, version ${manifest.version}`)
