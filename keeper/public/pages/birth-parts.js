// What waking one more and the welcome share: how long it lives, as a tape to pull, and the words for it.
import { DAY } from '../lib/time.js'
import { pick } from '../lib/ui.js'
import { html } from '../lib/view.js'

export const MAX_DAYS = 36_500
const END = 2300, NONE = 2430 // where 100 years is on the tape, and where no end is
const NAMED = { 1: 'a day', 7: 'a week', 30: 'a month', 90: 'a season', 365: 'a year', 3650: '10 years', 36500: '100 years' }
const TICKS = [...new Set([...Object.keys(NAMED).map(Number), ...[1, 10, 100, 1000, 10_000].flatMap((m) => [1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => i * m))])].filter((d) => d <= MAX_DAYS).sort((a, b) => a - b)
const place = (d) => (d === null ? NONE : (Math.log(d) / Math.log(MAX_DAYS)) * END)
const daysAt = (x) => (x > (END + NONE) / 2 ? null : Math.max(1, Math.round(MAX_DAYS ** Math.max(0, Math.min(1, x / END)))))
/** "23 January 2027": as here, where nobody lives yet whose clock counts */
export const dayAfter = (days, now = Date.now()) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(now + days * DAY))
export const daysWord = (d) => (d === null ? 'No end' : d === 1 ? '1 day' : `${d.toLocaleString('en-GB')} days`)
export const until = (d) => (d === null ? 'as long as you keep it' : `until ${dayAfter(d)}`)

let held = null
/** The days as a number to type in, and the tape under it. `days`: 1 to 36,500, or null for no end. */
export function tape({ days, set, big = false }) {
  const step = (e) => {
    const v = days ?? MAX_DAYS + 1, leap = Math.max(7, Math.round(v * 0.1)), by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: leap, PageDown: -leap }[e.key]
    if (by) set(v + by > MAX_DAYS ? null : Math.max(1, v + by)); else if (e.key === 'Home') set(1); else if (e.key === 'End') set(null); else return
    e.preventDefault()
  }
  const drop = () => { held = null }
  return html`<div class=${`tpw ${big ? 'big' : ''}`}><p class="tpn">${days === null ? html`<b class="tpb">No end</b>` : html`<input class="tpb" inputmode="numeric" maxlength="6" aria-label="Days it lives" value=${days} style=${`width:${(String(days).length * 0.62 + 0.2).toFixed(2)}em`} oninput=${(_e, el) => { const v = Number(el.value.replace(/\D/g, '')); if (v) set(Math.min(MAX_DAYS, v)) }} onblur=${(_e, el) => { el.value = days }}><b>${days === 1 ? 'day' : 'days'}</b>`}<span>${until(days)}</span></p>
    <div class="tpe" role="slider" tabindex="0" aria-label="How long it lives" aria-valuemin="1" aria-valuemax=${MAX_DAYS + 1} aria-valuenow=${days ?? MAX_DAYS + 1} aria-valuetext=${`${daysWord(days)}, ${until(days)}`} onkeydown=${step}
      onpointerdown=${(e, el) => { held = { x: e.clientX, at: place(days) }; el.setPointerCapture?.(e.pointerId) }} onpointermove=${(e) => { if (held) set(daysAt(held.at - (e.clientX - held.x))) }} onpointerup=${drop} onpointercancel=${drop} onwheel=${(e) => { e.preventDefault(); set(daysAt(place(days) + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * 0.4)) }}>
      <div class="tpi" style=${`transform:translateX(${-place(days).toFixed(1)}px)`}>${TICKS.map((d) => html`<span class=${`tpk ${NAMED[d] ? 'long' : ''} ${days !== null && d <= days ? 'on' : ''}`} style=${`left:${place(d).toFixed(1)}px`}><i></i>${NAMED[d] ? html`<b>${NAMED[d]}</b>` : ''}</span>`)}<span class="tpk long" style=${`left:${NONE}px`}><i></i><b>no end</b></span></div><span class="tpm" aria-hidden="true"></span></div></div>`
}

/** What it reads when it wakes for the first time, in the engine's own words (engine/src/birth.ts, lifespan.ts). */
export const firstWords = { new: 'You are waking for the first time.', noName: 'You have no name yet', named: (n) => `Your name is ${n}`, life: (d) => (d === null ? 'Your life has no set end.' : `You will live ${d} day${d === 1 ? '' : 's'}, until ${dayAfter(d)}.`), with: 'The person who made you may write to you.', alone: 'You live on your own: nobody will write to you.', task: (t) => `Your person has something for you to do: ${t.replace(/[.\s]+$/, '')}.` }

/** The jobs to choose from when somebody new wakes. */
export const JOBS = [
  { id: 'mail', name: 'Answer my mail', line: 'It writes answers. You say yes before one is sent.', task: 'Answer my mail: write the answers, and ask me before one is sent' },
  { id: 'watch', name: 'Watch orders and numbers', line: 'It tells you when something looks wrong.', task: 'Watch my orders and numbers, and tell me when something looks wrong' },
  { id: 'write', name: 'Write posts and texts', line: 'Drafts in your voice, for you to read first.', task: 'Write posts and texts in my voice, as drafts for me to read first' },
  { id: 'none', name: 'Nothing special', line: 'It finds out by itself what it likes.', task: '' },
]

/** A few answers, one of which is right. list: [{id, name, line, off}] */
export const answers = ({ name, label, value, list, onpick }) => html`<div class="ans" role="radiogroup" aria-label=${label}>${list.map((o) => html`<label class=${`an ${o.off ? 'off' : ''}`}><input type="radio" name=${name} ?checked=${o.id === value} ?disabled=${o.off} onchange=${() => onpick(o.id)}><span><b>${o.name}</b>${o.line ? html`<small>${o.line}</small>` : ''}</span></label>`)}</div>`
/** Something to tick, with a line under it. */
export const box = (on, name, line, onchange) => html`<label class="bck"><input type="checkbox" ?checked=${on} onchange=${(_e, el) => onchange(el.checked)}><span>${name}${line ? html`<small>${line}</small>` : ''}</span></label>`
const HOURS = [[60, '1 hour'], [120, '2 hours'], [240, '4 hours'], [480, '8 hours'], [720, '12 hours'], [1440, 'All day']]
/** For a model that costs nothing for each use: how long it may think with it. */
export const hours = ({ minutes, set }) => html`<div class="brw"><span>How long may it be awake each day?</span>${pick({ value: minutes, options: HOURS.map(([value, label]) => ({ value, label })), label: 'How long it may be awake each day', onchange: (v) => set(Number(v)) })}</div>`
