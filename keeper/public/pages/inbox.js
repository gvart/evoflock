// The Inbox: all that waits for you, one thing after the other. The list on the left, and what is chosen with all of it and
// its buttons on the right; on a phone the chosen one stands on top. #/inbox/yes shows one kind (KINDS below).
import { get, patch } from '../lib/api.js'
import { loadChat } from '../lib/chat.js'
import { creature } from '../lib/creature.js'
import { byId, house } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { long } from '../lib/time.js'
import { did, icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { needsHead, rowsOf, unseenLine } from './home-needs.js'
import { aboutOf, bringBack, fetchWhole, one, wordOf } from './inbox-one.js'

const KINDS = [['', 'All', () => true], ['questions', 'Questions', (k) => k === 'question'], ['yes', 'Yes or no', (k) => k === 'yes'], ['look', 'To look at', (k) => k === 'look'], ['wrong', 'Went wrong', (k) => k === 'wrong']]
// the kinds of the page that was here before
const BEFORE = { failed: 'wrong', odd: 'wrong', spends: 'wrong', wrote: 'questions' }
const things = () => rowsOf(house.needs).flatMap((r) => r.items.map((i) => ({ ...i, seenAt: r.seenAt })))
const kindOf = (cx) => { const k = BEFORE[cx.sub[0]] ?? cx.sub[0]; return KINDS.find(([x]) => x === k) ?? KINDS[0] }
const faceOf = (it, w) => creature(byId(it.id) ?? { id: it.id ?? 0, alive: false }, w, { face: it.kind === 'failed' ? 'asleep' : undefined })

/** Opens one. `far`: it was chosen here, so what is shown of it comes into sight on a phone. */
function choose(cx, key, far) {
  cx.set({ at: key, bare: false })
  if (!far) return
  const h = cx.el.querySelector('.ibd h2')
  if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }) }
  if (isPhone()) cx.el.querySelector('.ibd')?.scrollIntoView({ block: 'nearest' })
}
/** What comes after one that is answered: the next in the list as it stands, or the one before the last. */
function after(cx, key) {
  const l = things().filter((i) => kindOf(cx)[2](wordOf(i).part)), at = cx.state.order.indexOf(key), next = cx.state.order.slice(at + 1).find((k) => l.some((i) => i.key === k))
  return next ?? l.find((i) => i.key !== key)?.key ?? null
}

const row = (cx, it) => {
  const w = wordOf(it), on = cx.state.at === it.key
  return html`<li key=${it.key}><button type="button" class="ibi" aria-pressed=${String(on)} onclick=${() => choose(cx, it.key, true)}>${faceOf(it, 40)}<span class="ibt"><b class="el">${it.text}</b><span class="ibk"><span class=${w.tone}>${w.says}</span><span class="el">${[it.name, aboutOf(it)].filter((x, i, l) => x && l.indexOf(x) === i).join(', ')}</span></span></span>${it.at ? html`<span class="sm">${long(Math.max(60_000, Date.now() - it.at))}</span>` : ''}</button></li>`
}

// ---- when the phone tells of it
const HOURS = ['08:00', '18:00']
function tellMe(cx) {
  const t = cx.data?.phone
  if (!t) return ''
  if (!t.person) return html`<a class="btn ibw" href=${cx.href('phone')}>${icon('bell', 18)}Get this on your phone</a>`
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
    const all = things(), kind = kindOf(cx), shown = all.filter((i) => kind[2](wordOf(i).part)), dark = unseenLine(needs), rest = needs.total - needs.creatures.length
    // one is chosen at first and when another kind is; when the chosen one goes by itself, nothing else takes its place under the hand
    if (s.kind !== kind[0] || s.at === undefined || s.at === null) { s.kind = kind[0]; if (!shown.some((i) => i.key === s.at)) s.at = shown[0]?.key ?? null }
    s.order = shown.map((i) => i.key)
    const it = all.find((i) => i.key === s.at), list = isPhone() ? shown.filter((i) => i !== it) : shown
    const says = !needs.count ? (dark ? '' : needs.total === 1 ? 'It gets on without you.' : 'Everyone gets on with their work.') : rest <= 0 ? '' : dark ? 'From the others nothing is known to wait.' : rest === 1 ? 'The other one gets on without you.' : `The other ${rest} get on without you.`
    const gone = !it && s.at !== null
    // about the recording, not about one of them: only what is dangerous goes before what waits
    const notes = (first) => needs.machine.filter((m) => (m.level === 'danger') === first).map((m) => html`<p class=${`ntc ${first ? 'danger' : 'warn'}`}>${icon('warn', 18)}<span>${m.text}</span></p>`)
    return html`<div class="ib"><header class="ibh"><div><h1>${all.length ? (all.length === 1 ? 'One thing needs you' : `${all.length} things need you`) : needsHead(needs)}</h1>${says ? html`<p>${says}</p>` : ''}${dark ? html`<p class="sm">${dark}</p>` : ''}${notes(true)}</div>${isPhone() ? '' : tellMe(cx)}</header>
${all.length ? html`<nav class="sg ibn" aria-label="What to show">${KINDS.map(([k, t, is]) => html`<a class="ch" href=${cx.href('inbox', k ? { sub: k } : {})} aria-current=${kind[0] === k ? 'true' : null}>${t} <span>${all.filter((i) => is(wordOf(i).part)).length}</span></a>`)}</nav>` : ''}
<div class="ibb">${it || gone ? html`<section class="ibd" aria-label="What is chosen">${it ? one(cx, it, { face: faceOf(it, isPhone() ? 52 : 60), next: () => choose(cx, after(cx, it.key), true) }) : html`<h2>This was seen to already</h2><p class="sm">It was answered somewhere else, or waits no more.</p><div class="tg"><button type="button" class="btn pri" onclick=${() => choose(cx, shown[0]?.key ?? null, true)}>${shown.length ? 'Show the next one' : 'All right'}</button></div>`}</section>` : ''}
${list.length ? html`<div class="ibl">${isPhone() && it ? html`<h2 class="lab">Next</h2>` : ''}<ul aria-label="What waits">${list.map((i) => row(cx, i))}</ul></div>` : !all.length && !gone ? html`<div class="ibz">${empty(dark ? 'Nobody asked for you' : 'Nothing needs you', dark || 'Questions, plans to look at, a yes or no, and whatever goes wrong come up here.', html`<a class="btn pri" href=${cx.href('agents')}>See the agents</a>`)}</div>` : !shown.length ? html`<p class="ibz sm">Nothing of this kind. <a href=${cx.href('inbox')}>Show all</a></p>` : ''}</div>
${needs.later?.length ? html`<p class="ibr">${needs.later.length === 1 ? 'One thing waits' : `${needs.later.length} things wait`} for later. <button type="button" class="tx" onclick=${() => bringBack(needs.later)}>Bring ${needs.later.length === 1 ? 'it' : 'them'} back</button></p>` : ''}${notes(false)}${isPhone() ? tellMe(cx) : ''}</div>`
  },
  drawn(cx) {
    const it = things().find((i) => i.key === cx.state.at), nav = cx.el.querySelector('.ibn'), at = nav?.querySelector('[aria-current]')
    if (it) void fetchWhole(cx, it)
    // on a narrow phone the kinds are wider than the window: the open one is in sight
    if (at && cx.state.saw !== at.textContent && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = at.offsetLeft - nav.offsetLeft - (nav.clientWidth - at.offsetWidth) / 2
    if (at) cx.state.saw = at.textContent
  },
}
