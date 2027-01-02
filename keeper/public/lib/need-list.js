// "Needs you" as a list that stays short with many things in it: four parts, what belongs together in one entry, one entry
// open and the others one line. pages/needs.js shows it:
//
//   entriesOf(things)                      the items of home-needs.js as entries, in the order in which they stand
//   PARTS                                  the four parts, [id, name, what it means]
//   entryRow(cx, e, { onopen })            one that is closed
//   entryCard(cx, e, { link, fold, done, back })   the open one: the card of lib/need-card.js, or one for all that is in it
import { roomWith } from './chat.js'
import { creature } from './creature.js'
import { byId } from './house.js'
import { media } from './media.js'
import { askTomorrow, aboutOf, cardHead, DECIDE, forget, needCard, stateOf, stopsLine } from './need-card.js'
import { bare, question, rich } from './rich.js'
import { ago, MIN } from './time.js'
import { icon, isPhone } from './ui.js'
import { html } from './view.js'
import { answer, answering } from '../pages/home-needs.js'

export const PARTS = [['stops', 'Work waits for this', 'An agent can’t go on without you'], ['calm', 'When you have a moment', 'They go on meanwhile'], ['look', 'Finished, to look at', ''], ['know', 'Good to know', '']]
/** What happens without you decides where it stands: does work stand still, does it go on, is it done, or is there nothing to do. */
function partOf(it) {
  const w = it.wait
  if (!w) return it.kind === 'wrote' ? 'calm' : it.kind === 'failed' || it.reason.level === 'danger' ? 'stops' : 'know'
  if (w.from === 'talk') return w.stops ? 'stops' : 'calm'
  // whether to keep one that is done: nobody waits for that
  if (w.from === 'temp') return 'calm'
  if (w.from === 'files') return w.what === 'full' ? 'stops' : 'calm'
  if (w.from === 'whiteboard') return w.answer === 'yes' ? 'look' : 'calm'
  if (w.from === 'training' || (w.from === 'project' && w.what === 'result')) return 'look'
  return w.from === 'body' ? 'calm' : 'stops'
}
/** Questions without a subject that were asked in one go belong together. */
const ONE_GO = 15 * MIN
const single = (it) => it.wait?.from === 'talk' && !it.wait.all && !it.wait.which
/** One entry for each thing, for the questions of one agent about the same, and for the results of one project. Within a part
 *  what waits longest stands first, after what is dangerous. */
export function entriesOf(things) {
  const sets = new Map(), last = new Map()
  for (const it of [...things].sort((a, b) => (a.at ?? 0) - (b.at ?? 0))) {
    const w = it.wait
    let key = it.key
    if (single(it) && w.about) key = `g-${it.id}-${w.about.toLowerCase()}`
    else if (single(it)) { const l = last.get(it.id); key = l && it.at - l.at <= ONE_GO ? l.key : `g-${it.key}`; last.set(it.id, { key, at: it.at }) }
    else if (w?.from === 'project' && w.what === 'result') key = `g-p${w.project.id}`
    sets.set(key, [...(sets.get(key) ?? []), it])
  }
  const rank = (e) => PARTS.findIndex(([id]) => id === e.part), danger = (e) => (e.items.some((i) => i.reason?.level === 'danger') ? 0 : 1)
  return [...sets].map(([key, items]) => ({ key, items, at: items[0].at ?? null, part: PARTS.find(([id]) => items.some((i) => partOf(i) === id))[0] }))
    .sort((a, b) => rank(a) - rank(b) || danger(a) - danger(b) || (a.at ?? Infinity) - (b.at ?? Infinity) || 0)
}
const COUNT = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six']
const asks = (e) => e.items[0].wait?.from === 'talk'
/** What it is called: its own words, or what all of it is about. */
export const titleOf = (e) => {
  const [it] = e.items, w = it.wait, n = COUNT[e.items.length] ?? e.items.length
  if (e.items.length > 1) return asks(e) ? w.about ?? `${n} questions of ${it.name}` : `${n} results for “${w.project.name}”`
  return w?.permit ? `${it.name} wants to ${w.permit.title}` : bare(it.text)
}
/** What is asked of you, in two or three words. */
function tagOf(e) {
  const [it] = e.items, w = it.wait, n = e.items.length
  if (n > 1) return asks(e) ? `${n} questions` : `${n} to look at`
  if (!w) return it.kind === 'wrote' ? 'Wrote to you' : it.kind === 'failed' ? 'Failed' : it.reason.level === 'danger' ? 'Look at it' : 'Nothing stopped'
  if (w.all) return `${w.all.length} questions`
  if (w.from === 'files') return 'Little room'
  if (w.start) return 'Starts nothing'
  if (w.answer === 'look') return 'Stands still'
  if (w.answer === 'done') return 'Yours to do'
  if (w.answer === 'words') return w.what === 'cannot' || w.what === 'stuck' ? 'Can’t go on' : w.options.length ? 'Pick one' : 'Your answer'
  return w.from === 'training' ? 'Keep it?' : w.from === 'whiteboard' || w.what === 'result' ? 'To look at' : w.what === 'plan' ? 'Start it?' : 'Yes or no'
}
export const face = (it, w = 30) => (it.id === null ? '' : creature(byId(it.id) ?? { id: it.id, alive: false }, w, it.kind === 'failed' ? { face: 'asleep' } : { awake: true }))

const DOWN = 'M5 7.500l5 5 5-5'
export function entryRow(cx, e, { onopen }) {
  const [it] = e.items, tag = tagOf(e), phone = isPhone(), about = e.items.length > 1 && asks(e) ? '' : aboutOf(it)
  const line = [phone ? tag : '', it.name, phone ? '' : about, e.at ? ago(e.at) : ''].filter(Boolean).join(', ')
  return html`<button type="button" class="ndo" aria-expanded="false" onclick=${onopen}>${face(it)}<span class="ndt"><b>${e.items.length > 1 && asks(e) && !it.wait.about ? bare(it.text) : titleOf(e)}</b><span>${line}</span></span>${phone ? '' : html`<span class="ndg">${tag}</span>`}${icon(DOWN, 18)}</button>`
}

export const entryCard = (cx, e, o) => (e.items.length === 1 ? needCard(cx, e.items[0], o) : asks(e) ? questions(cx, e, o) : results(cx, e, o))

/** Does something with several at once, and says it once. What was refused is there again with its message. */
async function all(cx, e, steps, told, o) {
  const ok = await Promise.all(steps.map(([it, body]) => answer(cx, it, body, '', { done: () => forget(it.key), back: o.back })))
  if (ok.every(Boolean)) o.done(told)
}
const shell = (cx, e, o, { line, body, acts, foot }) => {
  const [it] = e.items, busy = e.items.some(answering), room = o.link && it.id !== null ? roomWith(it.id) : null
  return html`<article class="nc warn" aria-label=${`${it.name}, ${tagOf(e)}`}>${cardHead({ id: it.id, name: it.name, line: [line, e.at ? ago(e.at) : ''].filter(Boolean).join(', '), fold: o.fold, steps: o.steps ?? '' })}
<h2 class="nct">${titleOf(e)}</h2>${body}<div class="tg ncb">${acts}</div>
<div class="ncm">${foot}<button key="later" type="button" class="btn qt" ?disabled=${busy} onclick=${() => void askTomorrow(cx, e.items, { back: o.back })}>Ask me tomorrow</button>${room ? html`<a key="room" class="btn qt" href=${cx.href('talk', { sub: [room.id, it.wait.id] })}>Open the conversation</a>` : ''}</div></article>`
}

/** Several questions about one thing: each keeps its own answer, and one press sends them. */
function questions(cx, e, o) {
  const s = stateOf(e.key), { name } = e.items[0], busy = e.items.some(answering), of = (it) => stateOf(it.key), said = (it) => of(it).words.trim() || of(it).on || ''
  const send = (rest) => all(cx, e, e.items.flatMap((it) => { const text = said(it) || (rest ? DECIDE : ''); return text ? [[it, { text }]] : [] }), rest ? `${name} decides the rest, and tells you what it took.` : `${name} has your answers.`, o)
  const press = (it, x) => { const q = of(it); q.on = q.on === x ? null : x; q.words = ''; cx.draw() }
  const chip = (it, x, file) => { const on = of(it).on === x; return html`<button type="button" class="btn" key=${x} aria-pressed=${String(on)} aria-label=${file ? `Pick it: ${x}` : null} ?disabled=${busy} onclick=${() => press(it, x)}>${on ? icon('check', 14) : ''}${file ? (on ? 'Picked' : 'Pick it') : x}</button>` }
  return shell(cx, e, o, {
    line: '',
    body: html`<ol class="nca">${e.items.map((it) => { const w = it.wait, q = of(it), id = `nq-${it.key}`; return html`<li key=${it.key}><div class="ncq"><div class="nqt" id=${`${id}-q`}>${question(it.text)}</div></div>${stopsLine(w.stops)}${w.with ? media(w.with) : ''}
${w.files ? html`<ul class="chs nco">${w.options.map((x, i) => html`<li key=${x}><span>${x}</span>${w.files[i] ? media([w.files[i]]) : ''}${chip(it, x, true)}</li>`)}</ul>` : w.options.length ? html`<div class="tg nco" role="group" aria-labelledby=${`${id}-q`}>${w.options.map((x) => chip(it, x))}</div>` : ''}
${s.own || !w.options.length ? html`<input id=${id} class="fd" type="text" maxlength="1000" aria-labelledby=${`${id}-q`} placeholder=${w.options.length ? 'In my own words' : 'Your answer'} value=${q.words} ?disabled=${busy} oninput=${(_e, t) => { q.words = t.value; if (t.value.trim()) q.on = null; cx.draw() }}>` : ''}</li>` })}</ol>`,
    acts: html`<button type="button" class="btn pri" ?disabled=${busy || !e.items.some(said)} onclick=${(x) => { if (x.detail < 2) void send(false) }}>Send answers</button>`,
    foot: html`${!s.own && e.items.some((it) => it.wait.options.length) ? html`<button key="own" type="button" class="btn qt" onclick=${() => { s.own = true; cx.draw() }}>In my own words</button>` : ''}${e.items.every(said) ? '' : html`<button key="you" type="button" class="btn qt" ?disabled=${busy} onclick=${() => void send(true)}>${e.items.some(said) ? 'You decide the rest' : 'You decide'}</button>`}`,
  })
}

/** The results of one project: looked at one by one, taken together, or sent back with what should change. */
function results(cx, e, o) {
  const s = stateOf(e.key), { name, wait } = e.items[0], busy = e.items.some(answering), n = e.items.length
  const back = async (it) => {
    const why = stateOf(it.key).words.trim()
    if (!why) { s.bare = true; cx.draw(); return }
    Object.assign(s, { to: null, bare: false })
    await all(cx, e, [[it, { yes: false, why }]], `${it.name} was told what should change.`, o)
  }
  return shell(cx, e, o, {
    line: wait.project.name,
    body: html`<ul class="nca">${e.items.map((it) => { const r = it.wait.result, id = `nr-${it.key}`; return html`<li key=${it.key}><div class="ncq"><b>${it.wait.project.step?.title ?? it.text}</b>${it.name === name ? '' : html`<span class="sm">${it.name}</span>`}${s.to === it.key ? '' : html`<button type="button" class="btn" ?disabled=${busy} aria-label=${`Send it back: ${it.wait.project.step?.title ?? it.text}`} onclick=${() => { Object.assign(s, { to: it.key, bare: false }); cx.draw(); setTimeout(() => document.getElementById(id)?.focus(), 0) }}>Send it back</button>`}</div>
${r?.text || r?.files.length ? html`<div class="ncr">${r.text ? html`<div class="tbg">${rich(r.text)}</div>` : ''}${r.files.length ? media(r.files) : ''}</div>` : html`<p class="sm">It gave no words with it.</p>`}
${s.to === it.key ? html`<form onsubmit=${(x) => { x.preventDefault(); void back(it) }}><div class="ncf"><textarea id=${id} rows="1" maxlength="1000" aria-label="What should change" placeholder="What should change" aria-describedby=${`${id}-e`} value=${stateOf(it.key).words} oninput=${(_e, t) => { stateOf(it.key).words = t.value; if (s.bare && t.value.trim()) s.bare = false; cx.draw() }}></textarea><button type="submit" class="btn pri" ?disabled=${busy}>Send</button></div><p id=${`${id}-e`} class="nwe" role="alert">${s.bare ? 'Say what should change, so that it can do better.' : ''}</p></form>` : ''}</li>` })}</ul>`,
    acts: html`<button type="button" class="btn pri" ?disabled=${busy} onclick=${(x) => { if (x.detail < 2) void all(cx, e, e.items.map((it) => [it, { yes: true }]), `You took ${n === 2 ? 'both' : `all ${n}`} results for “${wait.project.name}”.`, o) }}>${n === 2 ? 'Take both' : `Take all ${n}`}</button>`,
    foot: html`<a key="place" class="btn qt" href=${cx.href('projects', { sub: wait.project.id })}>Open the project</a>`,
  })
}
