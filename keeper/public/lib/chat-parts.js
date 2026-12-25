// What the small chat at the edge and the page Talk both draw: words with their links, the commands while you type one, and
// what came of a command.
import { of } from './api.js'
import { commandsLike, draftOf, undoCommand } from './chat.js'
import { nameOf, refresh } from './house.js'
import { clock } from './time.js'
import { did, icon } from './ui.js'
import { html } from './view.js'

/** Somebody's words, with addresses that can be opened. */
const links = (text) => text.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]’”])/).map((t, i) => (i % 2 ? html`<a href=${t} target="_blank" rel="noopener noreferrer">${t}</a>` : t))
/** A whiteboard, or one thing on it, that somebody shows in a message: written as [whiteboard 12: its title] or [whiteboard 12/45: the thing]. */
const SHOWN = /\[whiteboard (\d{1,12})(?:\/(\d{1,12}))?: ([^\]\n]{1,80})\]/
export const said = (text) => text.split(new RegExp(`(${SHOWN.source})`)).flatMap((t, i, all) => {
  // each match leaves the whole of it and its three parts in the list
  if (i % 5 === 0) return links(i ? t.replace(/^\n/, '') : t)
  if (i % 5 !== 1) return []
  const [, id, thing, name] = SHOWN.exec(t)
  return [html`<a class="wbshown" href=${`#/whiteboards/${id}${thing ? `/t/${thing}` : ''}`}><span aria-hidden="true">${icon('pen', 22)}</span><span><b>${name}</b><small>${thing ? 'On a whiteboard' : 'Whiteboard'} · Open it</small></span></a>`]
})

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
/** What the house did when it was told to, `m` of the kind 'did'. */
export function didCard(m) {
  const t = m.did
  return html`<div class="tdb" role="group" aria-label=${`What came of ${m.text}`}><div class="tdh"><b class="mn">${m.text}</b><span class="sm">${clock(m.at)}</span></div>${t.say ? html`<p>${t.say}</p>` : ''}${t.results?.length ? html`<ul>${t.results.map((x) => html`<li><span><b>${x.creature.name ?? 'Someone'}</b> ${x.ok ? (x.how ? how(x.how) : x.undoneAt ? 'taken back' : DONE[t.do] ?? 'done') : x.error}</span>${x.ok && x.canUndo && !x.undoneAt ? html`<button type="button" class="tx" aria-label=${`Undo it for ${x.creature.name ?? 'this one'}`} onclick=${() => void did(() => undoCommand(m.room, x.log))}>Undo</button>` : ''}</li>`)}</ul>` : ''}</div>`
}
