// The Inbox: one agent at a time stands in front of you and asks, and you press an answer. The others wait in a row below.
// #/inbox/yes begins with the first of one kind (KINDS below).
import { get, patch } from '../lib/api.js'
import { loadChat } from '../lib/chat.js'
import { creature } from '../lib/creature.js'
import { byId, house } from '../lib/house.js'
import { empty, sky } from '../lib/parts.js'
import { did, icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { needsHead, rowsOf, unseenLine } from './home-needs.js'
import { bringBack, fetchWhole, one, wordOf } from './inbox-one.js'

const KINDS = { questions: 'question', yes: 'yes', look: 'look', wrong: 'wrong' }
// the kinds of the page that was here before
const BEFORE = { failed: 'wrong', odd: 'wrong', spends: 'wrong', wrote: 'questions' }
const things = () => rowsOf(house.needs).flatMap((r) => r.items.map((i) => ({ ...i, seenAt: r.seenAt })))
const kindOf = (cx) => KINDS[BEFORE[cx.sub[0]] ?? cx.sub[0]] ?? null
const faceOf = (it, w) => creature(byId(it.id) ?? { id: it.id ?? 0, alive: false }, w, it.kind === 'failed' ? { face: 'asleep' } : { awake: true })

/** Opens one. `far`: it was chosen here, so what is shown of it comes into sight on a phone. */
function choose(cx, key, far) {
  cx.set({ at: key, bare: false, own: null })
  if (!far) return
  const h = cx.el.querySelector('.ibd h2')
  if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }) }
  cx.el.querySelector('.ibs')?.scrollIntoView({ block: 'nearest' })
}
/** What comes after one that is answered: the next of `order`, the list as it was with it, or the first that is left. */
function after(order, key) {
  const l = things(), next = order.slice(order.indexOf(key) + 1).find((k) => l.some((i) => i.key === k))
  return next ?? l.find((i) => i.key !== key)?.key ?? null
}

/** It was refused after the next one had opened: this one is in front again, unless you are busy with the next. */
function goBack(cx, key) {
  const s = cx.state
  if (!cx.signal.aborted && (s.at === null || (s.at === s.next && !s.words?.[s.at])) && things().some((i) => i.key === key)) choose(cx, key, true)
}

const row = (cx, it) => {
  const w = wordOf(it), on = cx.state.at === it.key
  return html`<li key=${it.key}><button type="button" class="ibi" aria-pressed=${String(on)} title=${it.text} onclick=${() => choose(cx, it.key, true)}>${faceOf(it, 54)}<b class="el">${it.name}</b><span class=${`el ${w.tone}`}>${w.says}</span><span class="vh">: ${it.text}</span></button></li>`
}

// ---- when the phone tells of it
const HOURS = ['08:00', '18:00']
function tellMe(cx) {
  const t = cx.data?.phone
  if (!t) return ''
  if (!t.person) return html`<a class="btn ibw" href=${cx.href('phone')}>${icon('bell', 18)}On your phone</a>`
  const on = !!t.at
  return html`<button type="button" class="btn ibw" aria-pressed=${String(on)} ?disabled=${!!cx.state.telling} onclick=${async () => {
    cx.set({ telling: true })
    const r = await did(() => patch('/telegram', { at: on ? null : { times: HOURS, zone: Intl.DateTimeFormat().resolvedOptions().timeZone } }), on ? 'Your phone tells you of each thing at once.' : 'Your phone tells you only at 8:00 and 18:00, of all that is new.')
    if (r) cx.data.phone = r
    cx.set({ telling: false })
  }}>${icon(on ? 'check' : 'bell', 18)}${on ? `Your phone tells you at ${t.at.times.map((x) => x.replace(/^0/, '')).join(' and ')}` : 'Tell me at 8:00 and 18:00'}</button>`
}

export default {
  css: true, every: 15_000,
  async load(cx) {
    // to answer what one wrote, its room has to be known
    void loadChat()
    return { phone: await get('/telegram', cx.signal).catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null }) }
  },
  view(cx) {
    const s = cx.state, needs = house.needs
    if (!needs) return html`<div class="ib"><h1>Inbox</h1>${empty('The list isn’t here yet', 'It comes as soon as Evoflock answers.', html`<button type="button" class="btn" onclick=${() => cx.reload()}>Try again</button>`)}</div>`
    const all = things(), kind = kindOf(cx), dark = unseenLine(needs), phone = isPhone()
    // one is chosen at first and when another kind is asked for; when the chosen one goes by itself, nothing else takes its place under the hand
    if (s.kind !== kind || s.at === undefined || s.at === null) { s.kind = kind; s.at = (all.find((i) => wordOf(i).part === kind) ?? all[0])?.key ?? null }
    const order = all.map((i) => i.key)
    const it = all.find((i) => i.key === s.at), gone = !it && s.at !== null
    // about the recording, not about one of them: only what is dangerous goes before what waits
    const notes = (first) => needs.machine.filter((m) => (m.level === 'danger') === first).map((m) => html`<p class=${`ntc ${first ? 'danger' : 'warn'}`}>${icon('warn', 18)}<span>${m.text}</span></p>`)
    const head = html`<header class="ibh"><div><h1>Inbox</h1><p>${all.length ? (all.length === 1 ? 'One thing needs you' : `${all.length} things need you`) : needsHead(needs)}</p></div>${phone ? '' : tellMe(cx)}</header>`
    const later = needs.later?.length ? html`<p class="ibr">${needs.later.length === 1 ? 'One thing waits' : `${needs.later.length} things wait`} for later. <button type="button" class="tx" ?disabled=${!!s.bringing} onclick=${() => bringBack(cx, needs.later)}>Bring ${needs.later.length === 1 ? 'it' : 'them'} back</button></p>` : ''
    const under = html`${dark && all.length ? html`<p class="sm">${dark}</p>` : ''}${later}${notes(false)}${phone ? tellMe(cx) : ''}`
    if (!all.length && !gone) return html`<div class="ib">${notes(true)}<div class="ibp"><h1 class="vh">Inbox</h1>${empty(dark ? 'Nobody asked for you' : 'Nothing needs you', dark || 'Questions, plans to look at, a yes or no, and whatever goes wrong come up here.', html`<a class="btn pri" href=${cx.href('agents')}>See the agents</a>`)}</div><div class="ibu">${phone ? '' : tellMe(cx)}${under}</div></div>`
    return html`<div class="ib">${notes(true)}<section class="ibs">${sky(0, '', 'The night they live in')}${head}<div class="ibb">${it ? html`<div class="ibc" key=${`c${it.key}`}>${faceOf(it, phone ? 150 : 250)}</div>` : ''}<section class="ibd" aria-label="What is chosen">${it ? one(cx, it, { next: () => choose(cx, s.next = after(order, it.key), true), back: () => goBack(cx, it.key) }) : html`<div class="ibo" data-theme="light"><h2>This was seen to already</h2><p class="sm">It was answered somewhere else, or waits no more.</p><div class="tg"><button type="button" class="btn pri" onclick=${() => choose(cx, all[0]?.key ?? null, true)}>${all.length ? 'Show the next one' : 'All right'}</button></div></div>`}</section></div></section>
${all.length > 1 || gone ? html`<ul class="ibl" aria-label="What waits">${all.map((i) => row(cx, i))}</ul>` : ''}<div class="ibu">${under}</div></div>`
  },
  drawn(cx) {
    const it = things().find((i) => i.key === cx.state.at), strip = cx.el.querySelector('.ibl'), at = strip?.querySelector('[aria-pressed=true]')
    if (it) void fetchWhole(cx, it)
    // on a phone the row is wider than the window: the chosen one is in sight
    if (at && cx.state.saw !== cx.state.at && strip.scrollWidth > strip.clientWidth) strip.scrollLeft = at.offsetLeft - strip.offsetLeft - (strip.clientWidth - at.offsetWidth) / 2
    cx.state.saw = cx.state.at
  },
}
