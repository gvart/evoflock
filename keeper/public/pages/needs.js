// "Needs you", for a house where Talk is switched off: all that waits, of all agents and of none, such as a training or a
// whiteboard. With Talk each of it stands in its chat (lib/waiting.js), and an address of this page leads there (app.js).
// First what holds up work, then the rest, sorted and put together by lib/need-list.js. One is open and the others are a line
// each; after an answer the next one opens. #/needs/yes opens the first of one kind (KINDS below).
import { loadChat, onChat } from '../lib/chat.js'
import { house } from '../lib/house.js'
import { bringBack, wordOf } from '../lib/need-card.js'
import { entriesOf, entryCard, entryRow, PARTS } from '../lib/need-list.js'
import { empty } from '../lib/parts.js'
import { icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { needsHead, rowsOf, unseenLine } from './home-needs.js'
import { night } from './talk-parts.js'
import { askPhone, tellMe } from './talk-waiting.js'

const KINDS = { questions: 'question', yes: 'yes', look: 'look', wrong: 'wrong' }
// the kinds of the page that was here before
const BEFORE = { failed: 'wrong', odd: 'wrong', spends: 'wrong', wrote: 'questions' }
const things = () => rowsOf(house.needs).flatMap((r) => r.items.map((i) => ({ ...i, seenAt: r.seenAt })))
/** Which one is open: the one you opened, or else the first of all, or of the kind that the address names. Null: you closed it. */
function openOf(cx, l) {
  const S = cx.state, at = cx.sub[0] ?? ''
  if (S.at !== at) Object.assign(S, { at, open: l.find((e) => e.items.some((i) => i.wait?.id === at || wordOf(i).part === KINDS[BEFORE[at] ?? at]))?.key })
  return S.open === null || l.some((e) => e.key === S.open) ? S.open : l[0]?.key
}
const count = (n) => (n === 1 ? '1 thing' : `${n} things`)
/** How much of it is urgent, in one sentence. */
function headOf(l) {
  const n = (x) => x.reduce((a, e) => a + e.items.length, 0), stops = n(l.filter((e) => e.part === 'stops')), rest = n(l) - stops
  return stops ? `${count(stops)} ${stops === 1 ? 'holds' : 'hold'} up work.${rest ? ` The other ${rest === 1 ? 'one' : rest} can wait.` : ''}` : `No work waits for you. ${count(rest)} can wait.`
}

export default {
  css: 'talk', every: 15_000,
  async load(cx) {
    // to answer what one wrote
    void loadChat()
    return { phone: await askPhone(cx.signal) }
  },
  enter(cx) { cx.state.off = onChat(() => cx.draw()) },
  leave(cx) { cx.state.off?.() },
  view(cx) {
    const needs = house.needs, phone = isPhone()
    const page = (inside) => html`<div class=${`${phone ? 'tkph' : 'tk8'} nd`}>${night()}<div class="ndl">${inside}</div></div>`
    if (!needs) return page(html`<h1>Needs you</h1>${empty('The list isn’t here yet', 'It comes as soon as Evoflock answers.', html`<button type="button" class="btn" onclick=${() => cx.reload()}>Try again</button>`)}`)
    const all = entriesOf(things()), open = openOf(cx, all), dark = unseenLine(needs)
    // the button that was pressed is gone with it: the other one stands in its place
    const turn = (e, key) => { cx.set({ open: key }); setTimeout(() => { const at = document.querySelector('.ndc [aria-expanded=true]'), to = key === null ? document.querySelectorAll('.ndc > li')[all.indexOf(e)]?.querySelector('button') : at; to?.focus({ preventScroll: true }); to?.closest('li').scrollIntoView({ block: 'nearest' }) }, 0) }
    // about the recording, not about one of them: only what is dangerous goes before what waits
    const notes = (first) => needs.machine.filter((m) => (m.level === 'danger') === first).map((m) => html`<p class=${`ntc ${first ? 'danger' : 'warn'}`}>${icon('warn', 18)}<span>${m.text}</span></p>`)
    const later = needs.later?.length ? html`<p class="ndr">${needs.later.length === 1 ? 'One thing waits' : `${needs.later.length} things wait`} for later. <button type="button" class="tx" onclick=${() => void bringBack(needs.later)}>Bring ${needs.later.length === 1 ? 'it' : 'them'} back</button></p>` : ''
    return page(html`${notes(true)}<header class="ndh"><div><h1>Needs you</h1><p>${all.length ? headOf(all) : cx.state.told && !dark ? 'All answered' : needsHead(needs)}</p></div>${tellMe(cx.data?.phone, (t) => { cx.data.phone = t; cx.draw() })}</header>
${all.length ? html`<div class="ndp" role="group" aria-label="What waits">${PARTS.map(([id, name, says]) => { const l = all.filter((e) => e.part === id); return l.length ? html`<section key=${id} aria-label=${name}><div class="ndn"><h2>${name}</h2>${says && !phone ? html`<span>${says}</span>` : ''}</div><ul class=${`ndc${id === 'stops' ? ' warn' : ''}`}>${l.map((e) => html`<li key=${e.key}>${e.key === open ? entryCard(cx, e, { fold: () => turn(e, null), done: (told) => cx.set({ told }), back: () => { cx.state.open = e.key } }) : entryRow(cx, e, { onopen: () => turn(e, e.key) })}</li>`)}</ul></section>` : '' })}</div>` : empty(dark ? 'Nobody asked for you' : 'Nothing needs you', dark || 'Questions, plans to look at, a yes or no, and whatever goes wrong come up here and in the conversation of whoever asks.', html`<a class="btn" href=${cx.href('agents')}>See the agents</a>`)}
${cx.state.told ? html`<p class="nds" role="status">${icon('check', 18)}<span>${cx.state.told}</span></p>` : ''}
${dark && all.length ? html`<p class="sm">${dark}</p>` : ''}${later}${notes(false)}`)
  },
}
