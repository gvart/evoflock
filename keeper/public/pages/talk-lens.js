// Beside what is in front: the places to stand, who has heard it, what was said aside.
// Or, when you were away, what you missed.
import { del, get, post } from '../lib/api.js'
import { send, words } from '../lib/chat.js'
import { lastOfYours, waitsFor } from '../lib/chat-state.js'
import { canWake, wakeNow } from '../lib/chat-parts.js'
import { colourOf } from '../lib/creature.js'
import { byId, hearsAt, nameOf } from '../lib/house.js'
import { askable, spend, tooLittle } from '../lib/jar.js'
import { media } from '../lib/media.js'
import { rich } from '../lib/rich.js'
import { clock, when } from '../lib/time.js'
import { did, icon, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { all, who } from './talk-parts.js'

export const SPARK = 'M10 2.500l1.700 5.300 5.300 1.700-5.300 1.700L10 16.500l-1.700-5.300L3 9.500l5.300-1.700z'
/** What a message has besides its words and what came with it: "a question for all, 2 aside" */
export const holds = (m, asides = 0) => [m.ask && !m.asks ? 'a question for all' : '', asides ? `${asides} aside` : ''].filter(Boolean).join(', ')
function places(S, m) {
  return html`<div key="ask"><h2 class="lab">Stand where you agree</h2>${m.ask.map((o, i) => {
    const me = o.who.includes(0), n = o.who.length
    return html`<button type="button" class="pnd" key=${i} aria-pressed=${String(me)} onclick=${() => did(() => words.answer(m.room, m.id, me ? null : i))}><span><b>${o.text}</b><span class="sm">${n === 0 ? 'Nobody yet' : n > 3 ? `${n} are here` : n === 1 && me ? 'You are here' : `${all(o.who.map((w) => (w === 0 ? 'you' : nameOf(byId(w)) || 'someone')))} ${n > 1 ? 'are' : 'is'} here`}</span></span><span class="fcs">${o.who.slice(0, 4).map((w) => html`<span class="fal" key=${w}>${who(w, 36)}</span>`)}</span></button>`
  })}</div>`
}
/** Who has heard it, and when the others will. */
function heard(m, room) {
  // how it is with your last words stands above the place where you write
  if (room.kind === 'one' && lastOfYours(room)?.id === m.id) return ''
  const l = room.kind === 'one' ? (m.creature === null ? [{ creature: room.creature }] : []) : m.only ? room.members.filter((x) => m.creature === null && String(x.creature) === String(m.only.creature)) : room.members.filter((x) => x.creature !== m.creature)
  const deaf = l.filter((x) => x.hears === false && !m.readBy.some((r) => String(r) === String(x.creature))).map((x) => x.name ?? 'It')
  const lines = l.flatMap((x) => {
    const c = byId(x.creature), n = c?.name ?? x.name ?? 'It', mine = m.creature === null
    if (m.readBy.some((r) => String(r) === String(x.creature))) return [{ c, t: `${n} has heard it` }]
    if (x.hears === false) return x.name === deaf[0] ? [{ c, t: `${deaf.length > 4 ? `${deaf.length} of them` : all(deaf)} can’t hear rooms until ${deaf.length > 1 ? 'they are' : 'it is'} updated` }] : []
    if (!c?.alive) return []
    return [{ c, t: `${n} ${mine ? waitsFor(c, m) : c.awake ? 'is awake and hears it soon' : `hears it ${hearsAt(c) || 'when it wakes'}`}`, wake: mine && canWake(c) }]
  })
  if (room.kind === 'room' && lines.length > 3 && m.readBy.length >= lines.length) return html`<ul class="lhd" key="hd"><li><i style="background:var(--acc)"></i>Everyone has heard it</li></ul>`
  return lines.length ? html`<ul class="lhd" key="hd">${lines.map((x) => html`<li><i style=${`background:${colourOf(x.c)}`}></i><span>${x.t}${x.wake ? html` <button type="button" class="tx" onclick=${() => wakeNow(x.c)}>Wake it now</button>` : ''}</span></li>`)}</ul>` : ''
}
function aside(S, m, l) {
  const send_ = async (e) => { e.preventDefault(); const text = S.side.trim(); if (!text || S.sideBusy) return; S.sideBusy = true; S.draw(); const ok = await send(m.room, { text, answers: m.id, aside: true }); S.sideBusy = false; if (ok) S.side = ''; S.draw() }
  return html`<section class="lth" key="th"><h2 class="lab">Said aside</h2>${l.map((x) => html`<div key=${x.id}>${who(x.creature, 30)}<div><b>${x.creature === null ? 'You' : x.name}</b> <span class="sm">${when(x.at)}</span>${x.gone ? html`<p>taken back</p>` : html`${rich(x.text)}${media(x.files)}`}</div></div>`)}<form onsubmit=${send_}><label class="vh" for="tas">Say something aside</label><input id="tas" class="fd" autocomplete="off" maxlength="4000" placeholder="Say something aside" value=${S.side} oninput=${(e, i) => { S.side = i.value; S.draw() }}><button type="submit" class="btn" ?disabled=${!S.side.trim() || S.sideBusy}>Say</button></form></section>`
}

/** What is beside a message; '' when there is nothing. `asides`: what was said aside about it. */
export function lens(S, m, room, asides) {
  if (!m || m.gone) return ''
  return html`${m.ask && !m.asks ? places(S, m) : ''}${room.closed ? '' : heard(m, room)}${asides.length || S.asideOf === m.id ? aside(S, m, asides) : ''}`
}

// ---- what you missed
/** Asks for up to four lines; free of cost, they are words that were said. */
export async function catchUp(S, room, after) {
  const c = S.cat = { room, lines: null, wrong: '', after, upTo: null, busy: false, model: null, summed: false, leftOut: 0 }
  S.draw()
  try { const a = await get(`/chat/rooms/${room}/catch-up?after=${after}`); Object.assign(c, { lines: a.lines, after: a.after, upTo: a.upTo, missed: a.missed }) } catch (err) { c.wrong = err.message; c.lines = [] }
  const m = await get('/models').catch(() => null)
  c.models = askable(m?.models ?? []).filter((x) => x.test?.answered !== false); c.model = c.models[0]?.id ?? null
  S.draw()
}
async function sum(S, b) {
  const c = S.cat, path = `/chat/rooms/${c.room}/catch-up`, ask = { model: c.model, after: c.after, upTo: c.upTo }
  c.busy = true; c.wrong = ''; S.draw()
  const stop = (words = '') => { c.busy = false; c.wrong = words; S.draw() }
  try {
    const { estimate: e } = await post(path, ask)
    if (!e.fits) return stop(e.short === 'plan' ? tooLittle(e) : e.short === 'lab' ? 'There is too little left for today to sum this up.' : 'This model has too little left to sum this up.')
    if (!e.free && !(await spend(b, { about: e.about, go: 'Sum it up' }))) return stop()
    let s = (await post(path, { ...ask, start: true })).summary
    for (let n = 0; s.state === 'running' && n < 150; n++) {
      if (S.cat !== c) { void del(`/chat/catch-up/${s.id}`).catch(() => {}); return }
      await new Promise((r) => { setTimeout(r, 2000) }); s = (await get(`/chat/catch-up/${s.id}`)).summary
    }
    if (s.state !== 'done') return stop(s.error ?? 'It took too long.')
    c.lines = s.lines ?? []; c.summed = true; c.leftOut = s.leftOut
    stop()
  } catch (err) { stop(err.message) }
}
export function missed(S, jump) {
  const c = S.cat, many = c.models?.length > 1
  return html`<section class="lca" key="cat"><h2 class="h2">${icon(SPARK, 21)}<span>While you were away</span></h2>${!c.lines ? html`<div class="sk" style="height:140px"></div>` : c.lines.map((l) => html`<button type="button" class="cab" onclick=${() => jump(l.message)}><span class="sf">${l.text}</span>${icon('next', 18)}</button>`)}
${c.lines && !c.lines.length && !c.wrong ? html`<p class="sm">Nothing was said that you haven’t read.</p>` : ''}${c.wrong ? html`<p class="twr" role="alert">${c.wrong}</p>` : ''}${c.summed && c.leftOut ? html`<p class="sm">${c.leftOut} older messages were too many to sum up.</p>` : ''}
${c.lines?.length && c.model && !c.summed ? html`<p class="sm">These are their own words. ${c.models.find((m) => m.id === c.model)?.name} can read all of it and say it in a few lines.</p>` : ''}<div class="tg lcb">${c.lines?.length && c.model && !c.summed ? html`${many ? pick({ label: 'Which model sums it up', value: c.model, options: c.models.map((m) => ({ value: m.id, label: m.name })), onchange: (v) => { c.model = v; S.draw() } }) : ''}<button type="button" class="btn" ?disabled=${c.busy} onclick=${(e, b) => void sum(S, b)}>${c.busy ? 'Reading it …' : 'Sum it up'}</button>` : ''}<button type="button" class="tx" onclick=${() => { S.cat = null; S.draw() }}>Close</button></div></section>`
}
