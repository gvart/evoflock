// What the page that saves the house and the one that starts from a file both need.
import { chip, live, num, segs } from '../lib/parts.js'
import { clock, date, when } from '../lib/time.js'
import { icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { nights, nightWords } from './nights.js'

export const AT = '/house-file'
/** "820 KB", "1.4 GB" */
export const large = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : `${(n / 1e9).toFixed(1)} GB`)
/** "24 Dec at 18:04" */
export const moment = (ms) => `${date(ms)} at ${clock(ms)}`
export const at = (ms) => when(ms).replace(/^(\d+:)/, 'today, $1')
/** What the server says, as a sentence. */
export const said = (s) => { const t = String(s ?? '').trim(); return t ? t[0].toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? '' : '.') : '' }

export const hour = (h) => `${String(h).padStart(2, '0')}:00`
/** How the nightly copy stands, drawn: whose it is and where it goes, how many nights, and one piece for each. The same on the
 *  page Backup and beside the environments. */
export function nightly(n, { name = 'Backup', label = `Every night at ${hour(n.hour)}` } = {}) {
  const l = nights(n), p = n.place, words = nightWords(l), last = n.last
  const right = n.running ? live('Saving') : n.failed ? chip('Not saved', 'need') : last ? chip(at(last.at).replace(/^./, (c) => c.toUpperCase()), 'ok', 'dot') : ''
  return html`<div class="k-who">${icon('up', 18)}<h2>${name}</h2><span>to ${p.kind === 'home' ? 'another home of yours' : p.bucket}</span>${right}</div>
${num(label, words, last ? `${large(last.sent)} new in the last one, ${large(n.stored)} in all` : 'After the first one only what changed is sent')}
${l.length ? segs(l, `The last ${l.length === 1 ? 'night' : `${l.length} nights`}: ${words}`) : ''}`
}
