// "Needs you", at the top of Talk: the cards of all agents, the most urgent first, and those that belong to none, such as a
// training or a whiteboard. Each stands in its own conversation too (talk.js); an answer takes it away from both.
// #/needs/yes begins with the first of one kind (KINDS below). It was the page Inbox, whose addresses lead here.
import { get, patch } from '../lib/api.js'
import { loadChat, onChat } from '../lib/chat.js'
import { has } from '../lib/features.js'
import { house } from '../lib/house.js'
import { bringBack, needCard, wordOf } from '../lib/need-card.js'
import { empty } from '../lib/parts.js'
import { did, icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { needsHead, rowsOf, unseenLine } from './home-needs.js'
import { night, pills, which } from './talk-parts.js'

const KINDS = { questions: 'question', yes: 'yes', look: 'look', wrong: 'wrong' }
// the kinds of the page that was here before
const BEFORE = { failed: 'wrong', odd: 'wrong', spends: 'wrong', wrote: 'questions' }
const things = () => rowsOf(house.needs).flatMap((r) => r.items.map((i) => ({ ...i, seenAt: r.seenAt })))
/** All of them; those of the kind that the address names go first. */
function inOrder(cx) {
  const l = things(), kind = KINDS[BEFORE[cx.sub[0]] ?? cx.sub[0]]
  return kind ? [...l.filter((i) => wordOf(i).part === kind), ...l.filter((i) => wordOf(i).part !== kind)] : l
}

// ---- when the phone tells of it
const HOURS = ['08:00', '18:00']
function tellMe(cx) {
  const t = cx.data?.phone
  if (!t) return ''
  if (!t.person) return html`<a class="btn ndw" href=${cx.href('phone')}>${icon('bell', 18)}On your phone</a>`
  const on = !!t.at
  return html`<button type="button" class="btn ndw" aria-pressed=${String(on)} ?disabled=${!!cx.state.telling} onclick=${async () => {
    cx.set({ telling: true })
    const r = await did(() => patch('/telegram', { at: on ? null : { times: HOURS, zone: Intl.DateTimeFormat().resolvedOptions().timeZone } }), on ? 'Your phone tells you of each thing at once.' : 'Your phone tells you only at 8:00 and 18:00, of all that is new.')
    if (r) cx.data.phone = r
    cx.set({ telling: false })
  }}>${icon(on ? 'check' : 'bell', 18)}${on ? `Your phone tells you at ${t.at.times.map((x) => x.replace(/^0/, '')).join(' and ')}` : 'Tell me at 8:00 and 18:00'}</button>`
}

export default {
  css: 'talk', every: 15_000,
  async load(cx) {
    // the rooms above, and to answer what one wrote
    void loadChat()
    return { phone: await get('/telegram', cx.signal).catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null }) }
  },
  enter(cx) { cx.state.off = onChat(() => cx.draw()) },
  leave(cx) { cx.state.off?.() },
  view(cx) {
    const needs = house.needs, phone = isPhone(), top = has('talk') ? html`${which('needs')}${pills(cx, 'needs')}` : ''
    const page = (inside) => html`<div class=${`${phone ? 'tkph' : 'tk8'} nd`}>${night()}${top ? html`<div class="ttp">${top}</div>` : ''}<div class="ndl">${inside}</div></div>`
    if (!needs) return page(html`<h1>Needs you</h1>${empty('The list isn’t here yet', 'It comes as soon as Evoflock answers.', html`<button type="button" class="btn" onclick=${() => cx.reload()}>Try again</button>`)}`)
    const all = inOrder(cx), dark = unseenLine(needs)
    // about the recording, not about one of them: only what is dangerous goes before what waits
    const notes = (first) => needs.machine.filter((m) => (m.level === 'danger') === first).map((m) => html`<p class=${`ntc ${first ? 'danger' : 'warn'}`}>${icon('warn', 18)}<span>${m.text}</span></p>`)
    const later = needs.later?.length ? html`<p class="ndr">${needs.later.length === 1 ? 'One thing waits' : `${needs.later.length} things wait`} for later. <button type="button" class="tx" onclick=${() => void bringBack(needs.later)}>Bring ${needs.later.length === 1 ? 'it' : 'them'} back</button></p>` : ''
    return page(html`${notes(true)}<header class="ndh"><div><h1>Needs you</h1><p>${all.length ? (all.length === 1 ? 'One thing needs you' : `${all.length} things need you`) : needsHead(needs)}</p></div>${tellMe(cx)}</header>
${all.length ? html`<ul class="ndc" aria-label="What waits">${all.map((it) => html`<li key=${it.key}>${needCard(cx, it, { link: has('talk') })}</li>`)}</ul>` : empty(dark ? 'Nobody asked for you' : 'Nothing needs you', dark || 'Questions, plans to look at, a yes or no, and whatever goes wrong come up here and in the conversation of whoever asks.', html`<a class="btn" href=${cx.href('agents')}>See the agents</a>`)}
${dark && all.length ? html`<p class="sm">${dark}</p>` : ''}${later}${notes(false)}`)
  },
}
