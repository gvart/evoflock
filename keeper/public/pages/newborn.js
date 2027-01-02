// Someone new, before and after its first wake: #/newborn/mix/<mix id> from a mix, #/newborn/trial/<id>/<n> from breeding
// towards a goal, and #/newborn/born/<creature> once it is made.
import { get, of, post } from '../lib/api.js'
import { chat, loadChat, roomWith, send } from '../lib/chat.js'
import { coloursOf, creature, GONE, patternOf } from '../lib/creature.js'
import { byId, house, refresh } from '../lib/house.js'
import { empty, sky } from '../lib/parts.js'
import { DAY, when } from '../lib/time.js'
import { icon, isPhone, pick, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { noteLater, noteWaiting } from './family-parts.js'
import { childColours, childPattern, count, LAST, list, longDate } from './mix-parts.js'

const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
/** What it thinks with must be known: an answer that got lost is not the answer that there is none, or Claude would be taken without a word. */
const surely = (p) => p.catch((err) => { if (!err.status || err.status === 401 || err.status >= 500) throw err; return null })
const LONGEST = 36_500, LENGTH = 2300, NO_END = 2430 // px on the tape
const START = 90 // days
const placeOf = (days) => (days === null ? NO_END : (Math.log(days) / Math.log(LONGEST)) * LENGTH)
const daysAt = (px) => (px > (LENGTH + NO_END) / 2 ? null : Math.max(1, Math.min(LONGEST, Math.round(Math.exp((Math.max(0, px) / LENGTH) * Math.log(LONGEST))))))
const MARKS = { 1: 'a day', 7: 'a week', 30: 'a month', 90: 'a season', 365: 'a year', 3650: '10 years', 36500: '100 years' }
const TICKS = [1, 2, 3, 4, 5, 6, 7, 10, 14, 21, 30, 45, 60, 75, 90, 120, 180, 240, 300, 365, 500, 730, 1095, 1460, 1825, 2555, 3650, 5000, 7300, 10950, 14600, 18250, 25000, 36500]

/** Who it comes from, as the page needs it: {parents: [{id, life, name, gone}], look, takes: which of them gave the look, from} */
async function origin(cx, [kind, id, n]) {
  if (kind === 'mix') {
    const { mix } = await get(`/mix/${id}`, cx.signal)
    const parents = [mix.a, mix.b].filter(Boolean).map((p) => ({ id: p.parent.creature, life: p.parent.lifeId, name: p.name, gone: byId(p.parent.creature)?.alive === false }))
    const look = mix.questions.find((q) => q.gene === 'look').answer, takes = typeof look === 'object' ? [0, 1].filter((i) => look['ab'[i]].length) : { a: [0], b: [1], both: [0, 1] }[look] ?? []
    return { parents, look: mix.child.look, takes, from: { mix: id }, back: cx.href('mix', { sub: id }), word: 'Change the mix' }
  }
  if (kind === 'trial') {
    const { run } = await get(`/trials/${id}`, cx.signal), kid = run.kids?.find((k) => String(k.n) === n)
    if (!kid) return null
    const parents = (kid.from ?? [0, 1]).map((i) => run.who[i]).filter(Boolean).map((w) => ({ id: w.parents?.[0]?.creature ?? null, life: w.parents?.[0]?.lifeId, name: w.name ?? 'Unnamed', gone: false }))
    return { parents, look: null, takes: [0, 1], name: kid.name, from: { trial: id, child: kid.n }, back: cx.href('breed', { sub: id }), word: 'Back to its brothers and sisters' }
  }
  return null
}
const tellIt = (d) => (d.parents.length > 1 ? `You come from two others, ${d.parents[0].name} and ${d.parents[1].name}. Each of them gave you something of what they are. The rest is yours to find out.` : `You come from ${d.parents[0].name}${d.parents[0].gone ? ', whose life is over' : ''}. You begin with something of what they are. The rest is yours to find out.`)

// ---- how long it lives
function setLife(cx, days) { cx.set({ life: days === null ? null : Math.max(1, Math.min(LONGEST, days)), typed: null }) }
function keys(cx, e) {
  const now = cx.state.life ?? LONGEST + 1, big = Math.max(7, Math.round(now * 0.1)), d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: big, PageDown: -big }[e.key]
  if (e.key === 'Home') setLife(cx, 1); else if (e.key === 'End') setLife(cx, null); else if (d) setLife(cx, now + d > LONGEST ? null : now + d); else return
  e.preventDefault()
}
function lifeTape(cx) {
  const s = cx.state, days = s.life, at = placeOf(days), until = days === null ? 'It lives as long as this house does.' : `until ${longDate(Date.now() + days * DAY)}`, shown = s.typed ?? String(days ?? '')
  const slide = (px) => cx.set({ life: daysAt(px), typed: null })
  return html`<div><h2 class="lab" id="ltl">How long it lives</h2><div class="nb-num">${days === null ? html`<b class="nb-big">No end</b>` : html`<label class="vh" for="ln">Days it lives</label><input id="ln" class="nb-big" inputmode="numeric" autocomplete="off" maxlength="5" style=${`width:${Math.max(1.4, shown.length * 0.66)}em`} value=${shown} oninput=${(e, el) => { const v = el.value.replace(/\D/g, ''), n = Number(v); cx.set({ typed: v, ...(n >= 1 && n <= LONGEST ? { life: n } : {}) }) }} onblur=${() => cx.set({ typed: null })}><b class="nb-day">${days === 1 ? 'day' : 'days'}</b>`}<span>${until}</span>${days === null ? html`<button type="button" class="tx" onclick=${() => setLife(cx, START)}>Give it an end</button>` : ''}</div>
<div class="nb-tape" role="slider" tabindex="0" aria-labelledby="ltl" aria-valuemin="1" aria-valuemax=${LONGEST + 1} aria-valuenow=${days ?? LONGEST + 1} aria-valuetext=${days === null ? 'No end' : `${count(days, 'day')}, ${until}`} onkeydown=${(e) => keys(cx, e)}
onpointerdown=${(e, el) => { s.drag = { x: e.clientX, at }; el.setPointerCapture?.(e.pointerId) }} onpointermove=${(e) => { if (s.drag) slide(s.drag.at - (e.clientX - s.drag.x)) }} onpointerup=${() => { s.drag = null }} onpointercancel=${() => { s.drag = null }} onwheel=${(e) => { if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { e.preventDefault(); slide(at + e.deltaX * 0.4) } }}><div class="nb-in" style=${`transform:translateX(${-at}px)`}>${TICKS.map((d) => html`<span style=${`left:${placeOf(d)}px`} class=${`${MARKS[d] ? 'big' : ''}${days === null || d <= days ? ' on' : ''}`}><i></i>${MARKS[d] ? html`<b>${MARKS[d]}</b>` : ''}</span>`)}<span class="big" style=${`left:${NO_END}px`}><i></i><b>no end</b></span></div><span class="nb-now" aria-hidden="true"></span></div></div>`
}

// ---- waking it
function limitFor(cx, model) {
  const m = cx.data.models.find((x) => x.id === model), was = cx.data.mind
  if (model === 'claude') return { kind: 'usage' }
  if (was?.model?.id === model && was.limit) return was.limit
  return m?.money ? { kind: 'money', day: null, week: null } : { kind: 'time', minutesPerDay: 240 }
}
async function wake(cx) {
  const s = cx.state, d = cx.data, name = (s.name ?? d.name ?? '').trim(), words = s.tell ? tellIt(d) : ''
  if (s.busy) return
  cx.set({ busy: true })
  const before = s.maybe?.before ?? new Set(house.creatures.map((c) => String(c.id)))
  try {
    // the last press got no answer: whoever was made by it is looked for first, or another name here would make a second one
    const was = s.maybe && (await get('/creatures')).creatures.find((c) => !s.maybe.before.has(String(c.id)) && (!s.maybe.name || c.name === s.maybe.name))
    if (was) say(`It was made already, when you pressed the first time.${s.maybe.name && s.maybe.name !== name ? ` It is called ${s.maybe.name}.` : ''}`)
    s.maybe = { before, name }
    const { creatureId } = was ? { creatureId: was.id } : await post('/creatures', { runtime: 'container', mode: 'with', lifespanDays: s.life, from: d.from, ...(name ? { name } : {}), ...(words ? { firstMessage: words } : {}), ...(s.model === 'claude' ? {} : { model: s.model, limit: limitFor(cx, s.model) }) })
    s.maybe = null
    if (words) noteLater(creatureId)
    await refresh()
    Object.assign(s, { born: creatureId, busy: false, made: true })
    // the address is that of the one who was made: loading it again wakes nobody twice
    if (!cx.signal.aborted) history.replaceState(null, '', cx.href('newborn', { sub: ['born', creatureId] }))
    await cx.reload()
    cx.el.querySelector('h1')?.focus({ preventScroll: true })
  } catch (err) { if (err.status) s.maybe = null; if (err.status !== 401) say(err.message, { bad: true }); cx.set({ busy: false })
    // the home may have forgotten the mix since: then the page says so, with the way back to the answers
    if (err.status && d.from.mix && (await get(`/mix/${d.from.mix}`).catch((e) => e)).status === 404) { cx.data = null; await cx.reload() } }
}
async function reply(cx, form) {
  const id = cx.state.born, field = form.querySelector('input'), text = field.value.trim()
  if (!text || cx.state.sending) return
  cx.set({ sending: true })
  if (!chat.loaded || !roomWith(id)) await loadChat()
  const room = roomWith(id), ok = room ? await send(room.id, { text }) : await of(id).post('/command', { do: 'message', text }).catch((err) => { if (err.status !== 401) say(err.message, { bad: true }); return null })
  if (ok) field.value = ''
  cx.set({ sending: false, ...(ok ? { sent: { text, at: Date.now() } } : {}) })
}

// ---- drawing
function scene(cx, { title, line, body, colours, pattern, from, awake, merge }) {
  const m = isPhone()
  return sky(m ? 300 : 400, html`<div class="nb-top"><h1>${title}</h1><p class="lead">${line}</p></div>${merge ? html`<div class="nb-two" aria-hidden="true" style=${`--a:${from[0]};--b:${from[1]}`}><span class="n1"></span><span class="n2"></span></div>` : ''}<div class=${`nb-kid${merge ? ' new' : ''}`}>${creature(null, m ? 96 : 150, { colour: colours[0], mix: colours[1], pattern: pattern ?? 'plain', body, awake })}</div>`)
}
function form(cx) {
  const d = cx.data, s = cx.state, name = s.name ?? d.name ?? '', known = name.trim(), names = list(d.parents.map((p) => p.name))
  const kin = d.parents.map((p) => ({ creature: p.id, life: p.life })), c = childColours(d.takes.map((i) => kin[i]), d.people), both = kin.map((k) => childColours([k], d.people)[0] ?? GONE), options = [{ value: 'claude', label: 'Claude' }, ...d.models.filter((x) => x.id !== 'claude').map((x) => ({ value: x.id, label: x.name }))]
  const life = s.life === null ? 'Your life has no set end.' : `You will live ${count(s.life, 'day')}, until ${longDate(Date.now() + s.life * DAY)}.`
  return html`${scene(cx, { title: 'Someone new', line: `From ${names}. It opens its eyes when you say so.`, body: d.look, colours: [c[0] ?? GONE, c[1]], pattern: childPattern(d.takes.map((i) => kin[i]), d.people), from: both, merge: d.parents.length > 1 })}
<div class="mainx nb-pg"><div class="nb-cols"><section><div><label class="lab" for="kn">Its name</label><input id="kn" class="fd nb-name" maxlength="40" autocomplete="off" placeholder="It chooses its own name" value=${name} oninput=${(e, el) => cx.set({ name: el.value })}></div>${lifeTape(cx)}
<div class="nb-mod"><label for="kmo">It thinks with</label>${pick({ id: 'kmo', label: 'It thinks with', value: s.model, options, onchange: (v) => cx.set({ model: v }) })}<span class="sm">${d.mind?.model && s.model === d.mind.model.id ? `As ${d.parents[0].name} does, within the same limit` : s.model === 'claude' ? 'It shares the plan with the others' : 'You can set its limit in its settings'}</span></div></section>
<section><h2 class="lab">The first words it will read</h2><p class="sf nb-says" aria-live="polite">“You are waking for the first time. ${known ? `Your name is ${known}, and you have no job.` : 'You have no name yet, and no job.'}” <span>…</span> “${life}”</p>${s.tell ? html`<p class="sf nb-says two">And from you: “${tellIt(d)}”</p>` : ''}
<label class="nb-tell"><input type="checkbox" ?checked=${s.tell} onchange=${(e, el) => cx.set({ tell: el.checked })}>${d.parents.length > 1 ? 'Tell it that it comes from two others' : 'Tell it where it comes from'}</label>
${d.parents.some((p) => p.id === null) ? html`<p class="sm nb-file">It comes from a file that somebody made. So it starts without the internet and without programs, where this computer can hold it back. You can switch both on under Settings, Costs and safety.</p>` : ''}
<button type="button" class="btn pri nb-go" ?disabled=${s.busy} onclick=${() => void wake(cx)}>${s.busy ? 'Making it ready…' : 'Wake it'}</button><a class="tx" href=${d.back}>${d.word}</a></section></div></div>`
}
function born(cx) {
  const c = byId(cx.state.born), n = cx.data.now, s = cx.state, name = c?.name ?? 'It', parents = cx.data.parents ?? []
  if (!c) return html`<div class="mainx"><h1 class="vh">Newborn</h1>${empty('Nobody by this number lives here', 'It may have been removed.', html`<a class="btn pri" href=${cx.href('family')}>The family</a>`)}</div>`
  const making = c.birth?.state === 'preparing', failed = c.birth?.state === 'failed', out = n?.message?.direction === 'out' ? n.message : null, heard = out ?? n?.voice ?? (c.lastTitle ? { text: c.lastTitle, at: c.lastWakeAt } : null), woke = !making && !failed && (c.awake || c.lastWakeAt)
  const title = failed ? 'It could not be born' : making ? 'It is being made ready' : woke ? `${name} ${c.awake ? 'is awake' : 'has opened its eyes'}` : `${name} is about to wake`
  const line = failed ? 'Nothing lived yet, so nothing is lost.' : making ? 'Its home is built and it gets what it takes after. This takes a few minutes.' : parents.length ? `It comes from ${list(parents)}.` : 'Its life has begun.'
  return html`${scene(cx, { title, line, body: c.body, colours: failed ? [GONE] : coloursOf(c), pattern: failed ? 'plain' : patternOf(c), awake: !!woke && !failed })}
<div class="mainx nb-pg"><section class="nb-mid">${failed ? html`<p role="alert">${c.birth.error ?? 'The reason is not known.'}</p><div class="tg"><a class="btn pri" href=${cx.href('mix')}>Mix again</a><a class="btn" href=${cx.href('home', { c: c.id })}>Its page</a></div>`
    : html`${heard ? html`<p class="sf nb-hi">“${heard.text}”</p><p class="sm">${heard === out ? 'It wrote to you' : heard.kind === 'said' ? 'Its first words' : 'Its first thought'}, ${when(heard.at)}</p>` : html`<p class="nb-wait" role="status">${woke ? 'It is looking around. It has not said anything yet.' : making ? 'You can leave this page. It wakes by itself.' : 'It opens its eyes in a moment.'}</p>`}
${s.sent ? html`<p class="nb-you">You: ${s.sent.text}</p>${out && out.at > s.sent.at ? '' : html`<p class="sm" role="status">It answers when it is awake.</p>`}` : ''}
${making ? '' : html`<form onsubmit=${(e, el) => { e.preventDefault(); void reply(cx, el) }}><label class="vh" for="an1">Your words</label><input id="an1" class="fd" autocomplete="off" maxlength="4000" placeholder=${heard ? 'Answer it' : 'Say something to it'}><button type="submit" class="btn pri" ?disabled=${!!s.sending}>Say it</button></form>`}
<div class="tg"><a class="btn" href=${cx.href('family', { sub: `${c.id}-${c.lifeId ?? 1}` })}>See it in the family</a>${making ? '' : html`<a class="btn" href=${cx.href('genome', { c: c.id, sub: 'give' })}>Show it to a friend</a>`}<a class="tx" href=${cx.href('home', { c: c.id })}>${making ? 'Its page' : 'Home'}</a></div>`}</section></div>`
}

export default {
  css: true, every: 4000, fresh: true,
  async load(cx) {
    const s = cx.state, sub = cx.sub
    if (sub[0] === 'born') s.born ??= sub[1]
    if (s.born) {
      await refresh()
      void noteWaiting()
      const c = byId(s.born), [now, family] = await Promise.all([c && !c.birth ? quiet(of(c.id).get('/now', cx.signal)) : null, cx.data?.parents ? null : quiet(get('/family', cx.signal))])
      const me = family?.people.find((p) => p.id === `${s.born}-${c?.lifeId}`)
      return { born: true, now, parents: cx.data?.born && cx.data.parents ? cx.data.parents : me?.parents.map((p) => p.name ?? 'Unnamed') }
    }
    // what is being written is not disturbed
    if (cx.data) return cx.data
    let d
    try { d = await origin(cx, sub) } catch (err) { if (err.status !== 404) throw err }
    if (!d) return { none: true }
    const parent = d.parents.find((p) => p.id !== null && !p.gone)
    const [models, family, mind] = await Promise.all([surely(get('/models', cx.signal)), quiet(get('/family', cx.signal)), parent && byId(parent.id)?.runtime !== 'bare' ? surely(of(parent.id).get('/creature/model', cx.signal)) : null])
    d.models = models?.models ?? []; d.people = family?.people ?? []; d.mind = mind
    s.life ??= START; s.tell ??= true
    s.model ??= d.models.some((x) => x.id === mind?.model?.id) ? mind.model.id : 'claude'
    return d
  },
  turn(cx) { if (cx.sub[0] === 'born' && String(cx.state.born) === cx.sub[1]) return; for (const k of Object.keys(cx.state)) delete cx.state[k]; cx.data = null; void cx.reload() },
  view(cx) {
    if (cx.data?.none && cx.sub[0] === 'mix' && LAST.id === cx.sub[1]) return html`<div class="mainx"><h1 class="vh">Newborn</h1>${empty('Your home has forgotten this mix', 'It keeps one only until it restarts. What you answered is still here, so it can be made again.', html`<a class="btn pri" href=${cx.href('mix', { sub: [LAST.id, ...LAST.sides] })}>${icon('mix', 19)}Back to the mix</a>`)}</div>`
    if (cx.data?.none) return html`<div class="mainx"><h1 class="vh">Newborn</h1>${empty('There is nobody to wake here', 'A mix is kept for a day. This one is gone, or it was never made.', html`<a class="btn pri" href=${cx.href('mix')}>${icon('mix', 19)}Mix two</a>`)}</div>`
    return cx.state.born ? born(cx) : cx.data ? form(cx) : ''
  },
}
