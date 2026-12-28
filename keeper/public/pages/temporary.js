// What happens to an agent that was here only for some work: when it leaves, how long it can be brought back, what is erased.
import { get, put } from '../lib/api.js'
import { fading } from '../lib/strands.js'
import { did, icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'

const DAYS = [[7, '7 days'], [30, '30 days'], [90, '90 days'], [null, 'Never']]
const LISTS = [
  ['Is erased', 'close', 'var(--danger)', ['What it remembered', 'Its versions and its look', 'Files it never handed in']],
  ['Stays', 'check', 'var(--ok)', ['Every result and file it handed in', 'Your talk with it', 'What it cost, that it was here, and the log of what it did']],
  ['Is never erased by itself', 'lock', 'var(--t2)', ['An agent that lives here or comes for a task', 'One you kept, or that others were born from', 'One whose work is still open']],
]
const line = (days) => fading({ colour: '#B7D36A', from: 0.3, to: days === null ? 2 : 0.86, marks: [
  { at: 0.03, colour: 'var(--ok)', name: 'Work is done', line: 'You took the result, or 14 quiet days passed' },
  { at: 0.3, colour: '#B7D36A', name: '1 day later', line: 'Moves to Past agents, costs nothing' },
  ...(days === null ? [] : [{ at: 0.62, colour: 'var(--warn)', name: 'A week before', line: 'It says so on Past agents' }, { at: 0.86, colour: 'var(--danger)', name: `${days} days later`, line: 'Erased for good' }]),
] })

export default {
  css: true,
  load: (cx) => get('/temporary', cx.signal),
  view(cx) {
    const { days } = cx.data
    const set = async (v) => { if (cx.state.busy || v === days) return; cx.set({ busy: true }); if (await did(() => put('/temporary', { days: v }), 'Saved.')) await cx.reload(); cx.set({ busy: false }) }
    return frame(cx, { title: 'Temporary agents', line: 'What happens to one when its work is done.', body: html`<section class="tfc">${line(days)}
<div class="tmr"><span id="tmd">Erase it from Past agents after</span><div class="sg" role="group" aria-labelledby="tmd">${DAYS.map(([v, name]) => html`<button type="button" class="ch" aria-pressed=${String(v === days)} ?disabled=${!!cx.state.busy} onclick=${() => set(v)}>${name}</button>`)}</div></div>
<p class="sm">${days === null ? 'It stays under Past agents. Bring back returns it with all it knew.' : 'Up to that day, Bring back returns it with all it knew.'}</p></section>
<div class="tml">${LISTS.map(([name, pic, colour, l]) => html`<section class="tfc"><h2 class="h2">${name}</h2><ul>${l.map((x) => html`<li><i style=${`color:${colour}`}>${icon(pic, 18)}</i><span>${x}</span></li>`)}</ul></section>`)}</div>` })
  },
}
