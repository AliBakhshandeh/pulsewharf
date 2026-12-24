import type { Report } from '../core/types.ts'
import { mount } from '../index.ts'

const id = location.hash.slice(1)
const report = (await chrome.storage.session.get<Record<string, Report>>(id))[id]
if (report) mount({}, report)
else document.body.textContent = 'This report is gone. Run the test again.'
