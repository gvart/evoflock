// What the page that saves the house and the one that starts from a file both need.
import { clock, date, when } from '../lib/time.js'

export const AT = '/house-file'
/** "820 KB", "1.4 GB" */
export const large = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : `${(n / 1e9).toFixed(1)} GB`)
/** "24 Dec at 18:04" */
export const moment = (ms) => `${date(ms)} at ${clock(ms)}`
export const at = (ms) => when(ms).replace(/^(\d+:)/, 'today, $1')
/** What the server says, as a sentence. */
export const said = (s) => { const t = String(s ?? '').trim(); return t ? t[0].toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? '' : '.') : '' }
