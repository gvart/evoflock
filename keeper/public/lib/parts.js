// Pieces that more than one page is made of. Look here before you draw something yourself.
import { html, raw } from './view.js'
import { creature } from './creature.js'
import { house } from './house.js'
import { clock, DAY, MIN, midnight, minuteOf } from './time.js'
import { icon, isPhone } from './ui.js'

const STARS = Array.from({ length: 34 }, (_, i) => `<circle cx="${(i * 197) % 1440}" cy="${((i * 83) % 104) + 12}" r="${1 + (i % 3) * 0.5}" opacity="${(0.25 + (i % 4) * 0.14).toFixed(2)}"></circle>`).join('')
const NIGHT = raw(`<svg aria-hidden="true" class="skyp" width="100%" height="100%" viewBox="0 0 1440 430" preserveAspectRatio="none"><g class="st">${STARS}</g><path class="h1" d="M0 300Q240 236 520 288T1010 270T1440 286V430H0z"></path><path class="h2" d="M0 342Q360 316 720 340T1440 330V430H0z"></path></svg>`)
const LOW = raw(`<svg aria-hidden="true" class="skyp low" width="100%" height="100%" viewBox="0 0 1440 118" preserveAspectRatio="xMinYMax slice"><g class="st" opacity=".7">${Array.from({ length: 24 }, (_, i) => `<circle cx="${(i * 197) % 1440}" cy="${((i * 31) % 50) + 4}" r="${1 + (i % 3) * 0.4}" opacity=".55"></circle>`).join('')}</g><path class="h1" d="M0 92Q240 60 520 86T1010 78T1440 88V118H0z"></path></svg>`)
/** The night over the hills, `height` in px, with whatever stands in it. */
export const sky = (height, inside, label) => html`<section class="sky" aria-label=${label} style=${`height:${height}px`}>${NIGHT}${inside}</section>`

/** The band at the top of a page: who it is about, its title and one line. who: a creature, or null for a page of the house. `right`: buttons. */
export const band = ({ title, line, who = null, right = '' }) => html`<header class="bd">${LOW}<div>${who ? creature(who, isPhone() ? 48 : 56) : isPhone() || !house.creatures.length ? '' : html`<span class="bdc">${house.creatures.filter((c) => c.alive).slice(0, 3).map((c, i) => creature(c, [30, 44, 28][i]))}</span>`}<div class="bdt"><h1>${title}</h1>${line ? html`<p>${line}</p>` : ''}</div>${isPhone() ? '' : right}</div></header>${isPhone() && right ? html`<div class="bdr">${right}</div>` : ''}`

/** The sign of an agent that Evoflock itself made and trained. `quiet`: the words beside it say so already. */
export const mark = (size = 18, quiet = false) => html`<svg class="omk" width=${size} height=${size} viewBox="0 0 24 24" role=${quiet ? null : 'img'} aria-label=${quiet ? null : 'Official'} aria-hidden=${quiet ? 'true' : null}><path d="M12 1.200c6.300 0 10.900 4.500 10.900 10.800 0 6.600-4.100 9.900-10.900 9.900S1.100 18.600 1.100 12C1.100 5.700 5.700 1.200 12 1.200z"></path><path d="M7.200 12.200l3.400 3.400 6.300-6.800"></path></svg>`

/** How far something is, 0 to 1. */
export const bar = (part, label) => html`<span class="tr" role=${label ? 'img' : null} aria-label=${label ?? null} aria-hidden=${label ? null : 'true'}><span style=${`width:${Math.round(Math.max(0, Math.min(1, part)) * 100)}%`}></span></span>`
/** Which of a few views is open. items: [{name, to, on}]. `stays`: each is a page of its own, and the row stands still between them. */
export const views = (items, label = 'View', stays = false) => html`<nav aria-label=${label} class="sg" data-still=${stays && !isPhone() ? '' : null}>${items.map((i) => html`<a class="ch" href=${i.to} aria-current=${i.on ? 'page' : null}>${i.name}</a>`)}</nav>`
/** Nothing here yet: says why, and what to do. */
export const empty = (title, line, action = '') => html`<div class="none">${hill(title.length)}<h2>${title}</h2><p>${line}</p>${action}</div>`
const HILL = raw(`<svg aria-hidden="true" class="skyp" width="100%" height="100%" viewBox="0 0 380 150" preserveAspectRatio="xMidYMax slice"><g class="st">${Array.from({ length: 16 }, (_, i) => `<circle cx="${(i * 97) % 380}" cy="${((i * 37) % 70) + 10}" r="${1 + (i % 3) * 0.4}" opacity="${(0.3 + (i % 4) * 0.14).toFixed(2)}"></circle>`).join('')}</g><path class="h1" d="M0 104Q90 66 190 96T380 88V150H0z"></path><path class="h2" d="M0 128Q190 104 380 128V150H0z"></path></svg>`)
/** One of those who live here on a hill at night, so that an empty place is not a dead one. `n` says which; an outline while nobody is here. */
export function hill(n) {
  const l = house.creatures.filter((c) => c.alive), up = l.filter((c) => c.awake), from = up.length ? up : l
  return html`<div class="nhl" aria-hidden="true">${HILL}${from.length ? creature(from[n % from.length], 84, { awake: true }) : html`<svg class="nho" viewBox="0 0 200 180"><path d="M100 6c54 0 92 38 92 86s-34 82-92 82S8 140 8 92 46 6 100 6z"></path></svg>`}</div>`
}
/** The night over the hills, as wide and as high as what it lies in; `class="nsc"` on that gives it its colours. */
export const night = NIGHT
/** Something to look at, in the colour of its weight, never by colour alone. */
export const notice = (text, { to, level = 'warn', pic = level === 'info' ? 'talk' : 'warn', onclick } = {}) => html`<a class=${`ntc ${level}`} href=${to ?? '#'} onclick=${onclick ?? null}>${icon(pic, 18)}<span>${text}</span></a>`

export const KINDS = { sleep: { name: 'Sleep', colour: 'var(--day-sleep)' }, rest: { name: 'Rest', colour: 'var(--day-rest)' }, work: { name: 'Work', colour: 'var(--day-work)' }, anything: { name: 'Anything', colour: 'var(--day-any)' } }
const mins = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }
/** Its day as a line: when it was awake and slept, where now is, and under it what its hours are for.
 *  wakes: `day` of /now. schedule: `settings.schedule` of /settings. */
export function dayLine({ wakes = [], schedule = [], now = Date.now() }) {
  const from = midnight(now), at = (ms) => Math.max(0, Math.min(100, ((ms - from) / DAY) * 100)), pc = (v) => `${v.toFixed(2)}%`
  const shown = wakes.filter((w) => (w.endedAt ?? now) > from).map((w) => ({ l: at(w.startedAt), r: at(w.endedAt ?? now), sleep: w.kind === 'sleep' }))
  const plan = schedule.filter((p) => p.kind).flatMap((p) => { const a = mins(p.start), b = mins(p.end) || 1440; return a < b ? [{ a, b, kind: p.kind }] : [{ a, b: 1440, kind: p.kind }, { a: 0, b, kind: p.kind }] })
  const next = schedule.find((p) => { const m = minuteOf(now), a = mins(p.start), b = mins(p.end) || 1440; return a < b ? m >= a && m < b : m >= a || m < b })
  const says = `Awake ${shown.filter((w) => !w.sleep).length} times today.${next?.kind ? ` Now is time to ${next.kind === 'anything' ? 'do as it likes' : next.kind}, until ${next.end}.` : ''}`
  const hours = isPhone() ? ['00', '06', '12', '18', '24'] : ['00:00', '06:00', '12:00', '18:00', '24:00']
  return html`<div class="dln" role="img" aria-label=${says}><span class="dlr">${shown.map((w) => html`<i class=${w.sleep ? 'z' : ''} style=${`left:${pc(w.l)};width:${pc(Math.max(0.5, w.r - w.l))}`}></i>`)}<u style=${`left:${pc(at(now))}`}></u></span>${plan.length ? html`<span class="dlp">${plan.map((p) => html`<i style=${`left:calc(${pc((p.a / 1440) * 100)} + 1px);width:calc(${pc(((p.b - p.a) / 1440) * 100)} - 2px);background:${KINDS[p.kind]?.colour}`}></i>`)}</span>` : ''}<span class="dlh">${hours.map((h) => html`<span>${h}</span>`)}</span></div>`
}

/** What a wake of /today came to, in a few lines: [{at, kind, text}] */
export function deeds(w) {
  const out = [], at = w.endedAt ?? w.startedAt + w.lengthMs, now = !w.endedAt, file = w.files.at(-1)?.split('/').pop()
  const from = Math.max(0, w.said.length - 2)
  w.said.slice(from).forEach((s, i) => { const told = w.saidAt?.[from + i]; out.push({ at: told ?? at, kind: 'Said', text: s, ...(told ? { now: false } : {}) }) })
  if (file) out.push({ at, kind: 'Made', text: w.filesTotal > 1 ? `${file} and ${w.filesTotal - 1} more` : file })
  if (w.web) out.push({ at, kind: 'Did', text: w.web === 1 ? 'one search' : `${w.web} searches` })
  if (!out.length) out.push({ at, kind: w.endedAt ? 'Was awake' : 'Is awake', text: w.title ?? w.note ?? '' })
  // when the rest was in a wake that is not over is not known: that it is now, is
  return out.map((d) => ({ now, ...d, wake: w.id }))
}
/** Where a reason of /needs is seen to. */
export const reasonTo = (r, id, href) => ({ asks: href('needs', { sub: `c${id}` }), odd: href('said', { c: id }), wrote: null, failed: r.what === 'login' ? href('models') : href('limits', { c: id }), spends: href('limits', { c: id }) })[r.kind]
/** "rests until 18:20" */
export function hereNow(c, s) {
  if (c.onTask) return s.word
  if (s.is === 'awake') return c.lastWakeAt ? `awake since ${clock(c.lastWakeAt)}` : 'awake'
  if (s.is !== 'asleep') return s.word
  const till = c.nextWakeAt && c.nextWakeAt > Date.now() + MIN / 2 ? ` until ${clock(c.nextWakeAt)}` : ''
  return c.onCall ? 'on call' : `${c.longSleep ? 'long sleep' : 'rests'}${till}`
}

/** The head of a page in the new look: its title in the menu's own word, one line, what can be done, and its pages as tabs.
 *  tabs: [{name, to, on, mark}]. `stays`: the tabs are pages of their own and stand still between them. */
export const head = ({ title, line = '', right = '', tabs = null, label = 'Pages here', stays = true }) => html`<header class="k-hd" data-still=${stays && !isPhone() ? '' : null}><div class="k-hdr"><div class="k-hdt"><h1>${title}</h1>${line ? html`<p>${line}</p>` : ''}</div>${right ? html`<div class="k-hda">${right}</div>` : ''}</div>${tabs ? utabs(tabs, label) : ''}</header>`
/** Pages of one place, the open one underlined. items: [{name, to, on, mark}] */
export const utabs = (items, label = 'Pages here') => html`<nav class="k-tabs" aria-label=${label}>${items.map((i) => html`<a href=${i.to} aria-current=${i.on ? 'page' : null}>${i.name}${i.mark ?? ''}</a>`)}</nav>`
/** Views of one page. items: [{name, to, on}] or [{name, onclick, on}] */
export const seg = (items, label = 'Show') => html`<div class="k-seg" role="group" aria-label=${label}>${items.map((i) => (i.to ? html`<a href=${i.to} aria-current=${i.on ? 'true' : null}>${i.name}</a>` : html`<button type="button" aria-pressed=${i.on ? 'true' : 'false'} onclick=${i.onclick}>${i.name}</button>`))}</div>`
/** A state as a word with its sign. kind: ok, need, on, or none for a quiet one. pic: an icon's name, or 'dot'. */
export const chip = (word, kind = '', pic = null) => html`<span class=${`k-chip ${kind}`}>${pic === 'dot' ? html`<i aria-hidden="true"></i>` : pic ? icon(pic, 13) : ''}${word}</span>`
/** A message from the app. kind: ask (an agent needs you), setup (something to set up), failed. `more`: a second, quieter sentence. */
export const note = (kind, text, { more = '', pic = kind === 'failed' ? 'warn' : 'gear', action = '' } = {}) => html`<div class=${`k-note ${kind}`} role=${kind === 'failed' ? 'alert' : null}>${kind === 'ask' ? '' : icon(pic, 20)}<span><b>${text}</b>${more ? html` <span>${more}</span>` : ''}</span>${action}</div>`
