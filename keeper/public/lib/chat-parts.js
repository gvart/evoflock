// What the small chat at the edge and the page Talk both draw: words with their links, the commands while you type one, and
// what came of a command.
import { of } from './api.js'
import { chat, commandsLike, draftOf, hush, undoCommand } from './chat.js'
import { nameOf, refresh } from './house.js'
import { clock } from './time.js'
import { did, icon } from './ui.js'
import { html } from './view.js'

/** Somebody's words, with addresses that can be opened. */
export const said = (text) => text.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]’”])/).map((t, i) => (i % 2 ? html`<a href=${t} target="_blank" rel="noopener noreferrer">${t}</a>` : t))

/** One that sleeps can be woken from where it is written to. */
export const canWake = (c) => !!c?.alive && !c.awake && !c.paused && !c.onCall && !c.birth
export const wakeNow = (c) => did(() => of(c.id).post('/command', { do: 'wake-now' }), `${nameOf(c)} wakes up in a moment.`).then((ok) => ok && refresh())

/** The commands that begin like what is typed, to choose from; '' when none is typed. `again`: draws and gives the focus back. */
export function commandList(room, again) {
  const d = draftOf(room), l = d.edit ? [] : commandsLike(d.text)
  if (!l.length || (l.length === 1 && `/${l[0].word}` === d.text)) return ''
  return html`<div class="lds" key="lds" role="group" aria-label="What you can ask for">${l.map((c) => html`<button type="button" onclick=${() => { d.text = `/${c.word} `; again() }}><b>/${c.word}</b><span>${c.say}</span></button>`)}</div>`
}

const DONE = { pause: 'on pause', go: 'goes on', wake: 'wakes up', rest: 'goes to rest', energy: 'has its energy', restart: 'starts again', save: 'saved' }
const HOW = { paused: 'is on pause', awake: 'is awake', asleep: 'rests', 'long sleep': 'is in its long sleep', stopped: 'doesn’t run', unknown: 'gives no answer' }
function how(h) {
  const many = h.wakesToday === 1 ? 'awake once today' : h.wakesToday ? `awake ${h.wakesToday} times today` : 'not awake yet today'
  return [`${HOW[h.state] ?? h.state}${h.wakesAt ? ` until ${clock(Date.parse(h.wakesAt))}` : ''}`, many].join(', ')
}
/** What the house did with the last command in this room, until it is put away. */
export function toldBox(room) {
  const t = chat.told
  if (!t || String(t.room) !== String(room)) return ''
  return html`<div class="tdb" key="told" role="status"><div class="tdh"><b class="mn">${t.text}</b><button type="button" aria-label="Put it away" onclick=${hush}>${icon('close', 16, 2)}</button></div>${t.say ? html`<p>${t.say}</p>` : ''}${t.results.length ? html`<ul>${t.results.map((x) => html`<li><span><b>${x.creature.name ?? 'Someone'}</b> ${x.ok ? (x.how ? how(x.how) : x.undone ? 'taken back' : DONE[t.do] ?? 'done') : x.error}</span>${x.ok && x.canUndo && !x.undone ? html`<button type="button" class="tx" onclick=${() => did(() => undoCommand(x.log)).then((ok) => { if (ok) { x.undone = true; chat.told = { ...t } } })}>Undo</button>` : ''}</li>`)}</ul>` : ''}</div>`
}
