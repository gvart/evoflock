// What the small chat at the edge and the page Talk both draw: words with their links, the commands while you type one, and
// what came of a command.
import { of } from './api.js'
import { chat, loadWords, roomOf, takeBack, undoCommand, unsent, words } from './chat.js'
import { creature } from './creature.js'
import { byId, nameOf, refresh } from './house.js'
import { media } from './media.js'
import { bare, flat, inline } from './rich.js'
import { clock, dayKey, MIN, when } from './time.js'
import { makerOf, whose } from './trainings.js'
import { did, icon } from './ui.js'
import { html } from './view.js'
import { workCard } from './work-card.js'

/** Somebody's words, in one run: with links, bold words and shown whiteboards. All of a message with its lists and code: `rich`. */
export const said = inline

/** From which message on a room was not read yet, by how many were unread when it was opened. What an agent asks counts too.
 *  Null while the newest are still on their way: the words of an earlier visit would put it over the wrong one. */
export function freshFrom(l, missed, last, orElse = null) {
  if (last && !(l.at(-1)?.id >= last.id)) return null
  const n = l.filter((m) => m.kind === 'said' && m.creature !== null).slice(-missed)
  return n.length === missed ? n[0].id : orElse ?? n[0]?.id ?? Infinity
}
/** The same, but the very first of them: older words are fetched until it is there. */
export async function firstNew(room, missed) {
  const l = () => chat.words.get(room) ?? [], some = () => l().filter((m) => m.kind === 'said' && m.creature !== null).length
  for (let n = 0; some() < missed && chat.more.get(room) && n < 60; n++) { try { await loadWords(room, { older: true }) } catch { break } }
  const id = freshFrom(l(), missed)
  return id === Infinity ? null : id
}
/** A chat opens at its end. When more is new than fits there, this leads to where it begins; `S.been` once that was seen. */
export const fromFirst = (S, room, go) => (S.missed > 1 && !S.been && S.fresh !== Infinity ? html`<p class="frf" key=${`frf${room}`} hidden><button type="button" onclick=${async () => { const id = await firstNew(room, S.missed); S.been = true; if (id !== null) go(id) }}>${icon('up', 16)}${S.missed} new, read from the first</button></p>` : '')
/** After a draw and while it is scrolled: shown only as long as the line "New" is over what can be seen. */
export function firstSeen(S, root, view, head = 0) {
  const b = root.querySelector('.frf'); if (!b || !view) return
  const line = root.querySelector('.nwl8')
  if (line && line.getBoundingClientRect().bottom > view.getBoundingClientRect().top + head) S.been = true
  b.hidden = S.been === true
}
/** The one line over the first that is new, in place of a mark on each. */
const WAVE = `M0 3${' q3 -4 6 0 t6 0'.repeat(170)}`, wave = () => html`<svg aria-hidden="true"><path d=${WAVE} fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`
export const newLine = (tag = 'li') => { const in_ = html`${wave()}<span>New</span>${wave()}`; return tag === 'li' ? html`<li class="nwl8" key="new">${in_}</li>` : html`<div class="nwl8" key="new">${in_}</div>` }

/** Whether this goes on what the same one said just before, so that it needs no head of its own. Whatever
 *  a head has to tell (whom it answers, who alone gets it, that it was changed) gives it one. */
export const goesOn = (m, was) => was?.kind === 'said' && String(m.creature) === String(was.creature) && m.at - was.at < 5 * MIN && dayKey(m.at) === dayKey(was.at) && !was.only && String(m.to ?? '') === String(was.to ?? '')
  && !(m.answers || m.only || m.aside || m.about || m.passed || m.editedAt || m.pinned || m.ask || m.asks)

/** Said aloud: the sound comes first, and under it the words that were written down. */
export const aloud = (m) => m.files.some((f) => /^voice-[\d-]+\.(weba|m4a|ogg)$/.test(f.name))
/** How a message begins, or what came with it: enough to know it again. */
export const gist = (m) => (typeof m.text === 'string' && bare(m.text).replace(/\s+/g, ' ').trim()) || (m.files ?? []).map((f) => f.name ?? f).join(', ') || 'something without words'
/** What it answers, with a way there. */
export const quote = (m, go) => (m.answers && !m.gone ? html`<button type="button" class="tqt" onclick=${() => go(m.answers.id)}><b>${m.answers.name ?? 'You'}</b> <span>${gist(m.answers)}</span></button>` : '')
/** Over the box while you answer one: which, and how it begins. `re` is null for one that isn't loaded here. */
export const answering = (re, go, drop) => html`<div class="tgq" key="answering"><button type="button" class="tqt" onclick=${() => re && go(re.id)}><b>Your answer to ${re ? `${re.creature === null ? 'yourself' : re.name}, ${clock(re.at)}` : 'an earlier message'}</b>${re ? html` <span>${gist(re)}</span>` : ''}</button><button type="button" class="rnd" aria-label="Don’t answer this one" data-tip="Don’t answer this one" onclick=${drop}>${icon('close', 16, 2.2)}</button></div>`
/** What an agent gave to choose from, in its message, and what you chose. The files belong to the answers. */
export function choices(m) {
  if (!m.asks || !m.ask.length) return ''
  const fileOf = (o) => o.file && m.files.find((x) => x.id === o.file), won = (o) => m.asks.chose === o.text, tick = html`${icon('check', 16)}`
  // two works of a draft in training: side by side, as they were chosen from, and whose is whose
  if (m.asks.which) return html`<div class="ab2 abd">${m.ask.slice(0, 2).map((o) => { const f = fileOf(o); return html`<div key=${o.text} class=${won(o) ? 'on' : ''}>${f ? media([f]) : ''}<b>${won(o) ? tick : ''}${o.text.slice(0, 1)}${makerOf(m.asks.which, o.text.slice(0, 1)) ? html`<span class="by">by ${makerOf(m.asks.which, o.text.slice(0, 1))}</span>` : ''}</b></div>` })}</div>${whose(m.asks.which) ? html`<p class="chw">${tick}<span>${whose(m.asks.which)}</span></p>` : ''}`
  return html`<ul class="chs">${m.ask.map((o) => { const f = fileOf(o); return html`<li key=${o.text} class=${won(o) ? 'on' : ''}>${won(o) ? tick : ''}<span>${o.text}${won(o) ? html`<span class="vh">, your answer</span>` : ''}</span>${f ? media([f]) : ''}</li>` })}</ul>`
}
/** A question to everyone in a room: each answer with who picked it, under the question itself. Pressing one picks it, or takes that back. */
export function votes(m) {
  if (!m.ask || m.asks || m.gone) return ''
  const r = roomOf(m.room), of = (r?.members?.length ?? 0) + 1, said = new Set(m.ask.flatMap((o) => o.who)).size
  return html`<div class="vot" role="group" aria-label="The answers">${m.ask.map((o, i) => {
    const me = o.who.includes(0), n = o.who.length, whose = o.who.map((w) => (w === 0 ? 'You' : nameOf(byId(w)) || 'Someone')).join(', ')
    return html`<button type="button" key=${i} aria-pressed=${String(me)} ?disabled=${!!r?.closed} onclick=${() => did(() => words.answer(m.room, m.id, me ? null : i))}><i aria-hidden="true" style=${`width:${said ? Math.round((n / said) * 100) : 0}%`}></i>${me ? icon('check', 16) : ''}<b>${o.text}</b><span class="vow">${whose}</span>${n ? html`<span class="vof" aria-hidden="true">${o.who.filter((w) => w !== 0).slice(0, 4).map((w) => creature(byId(w) ?? { id: w }, 22))}</span>` : ''}<span class="von">${n}<span class="vh"> ${n === 1 ? 'answer' : 'answers'}</span></span></button>`
  })}<p class="sm">${said ? `${said} of ${of} answered` : 'Nobody has answered yet'}</p></div>`
}
/** The files of a message that belong to no answer. */
export const others = (m) => (m.asks ? m.files.filter((f) => !m.ask.some((o) => o.file === f.id)) : m.files)

/** One that sleeps can be woken from where it is written to. */
export const canWake = (c) => !!c?.alive && !c.awake && !c.paused && !c.onCall && !c.birth
export const wakeNow = (c) => did(() => of(c.id).post('/command', { do: 'wake-now' }), `${nameOf(c)} wakes up in a moment.`).then((ok) => ok && refresh())

const DONE = { pause: 'on pause', go: 'goes on', wake: 'wakes up', rest: 'goes to rest', energy: 'has its energy', restart: 'starts again', save: 'saved' }
const HOW = { paused: 'is on pause', awake: 'is awake', asleep: 'rests', 'long sleep': 'is in its long sleep', stopped: 'doesn’t run', unknown: 'gives no answer' }
function how(h) {
  const many = h.wakesToday === 1 ? 'awake once today' : h.wakesToday ? `awake ${h.wakesToday} times today` : 'not awake yet today'
  return [`${HOW[h.state] ?? h.state}${h.wakesAt ? ` until ${clock(Date.parse(h.wakesAt))}` : ''}`, many].join(', ')
}
/** What the house did when it was told to, `m` of the kind 'did'. */
export function didCard(m) {
  const t = m.did
  if (t.project) return workCard(t.project, m.text)
  // a question of an agent and what you answered
  if (t.answered) {
    const holds = t.grant && !t.undoneAt && (t.until === null || t.until > Date.now())
    return html`<p class="ncl">${icon('check', 16)}<span>${t.whole ? '' : `${m.text} `}<b>${t.say}</b>, ${clock(m.at)}${t.undoneAt ? `. Taken back, ${when(t.undoneAt)}` : ''}</span>${holds ? html` <button type="button" class="tx" aria-label=${`Take back: ${t.say}`} onclick=${() => void did(() => takeBack(m.room, t.grant), 'Taken back. It was told.')}>Take back</button>` : ''}</p>`
  }
  return html`<div class="tdb" role="group" aria-label=${`What came of ${m.text}`}><div class="tdh"><b class="mn">${m.text}</b><span class="sm">${clock(m.at)}</span></div>${t.say ? html`<p>${t.say}</p>` : ''}${t.results?.length ? html`<ul>${t.results.map((x) => html`<li><span><b>${x.creature.name ?? 'Someone'}</b> ${x.ok ? (x.how ? how(x.how) : x.undoneAt ? 'taken back' : DONE[t.do] ?? 'done') : x.error}</span>${x.ok && x.canUndo && !x.undoneAt ? html`<button type="button" class="tx" aria-label=${`Undo it for ${x.creature.name ?? 'this one'}`} onclick=${() => void did(() => undoCommand(m.room, x.log))}>Undo</button>` : ''}</li>`)}</ul>` : ''}</div>`
}
/** What was said, as one line: its words without their form, or the names of its files. */
export const oneLine = (m) => flat(m.text) || m.files.map((f) => f.name).join(', ')
const plain = (s) => [...s].map((c) => c.normalize('NFD')[0].toLowerCase()).join('')
/** A found message in one line: from a few words before the first that was looked for, with each of them marked. */
export function foundIn(text, q) {
  const want = (q.match(/[\p{L}\p{N}]+/gu) ?? []).map(plain), hit = (w) => want.find((x) => plain(w).startsWith(x))
  const first = want.length ? [...text.matchAll(/[\p{L}\p{N}\p{M}]+/gu)].find((m) => hit(m[0]))?.index ?? 0 : 0
  const from = first < 40 ? 0 : text.lastIndexOf(' ', first - 12) + 1 || first
  const bits = text.slice(from, from + 300).split(/([\p{L}\p{N}\p{M}]+)/u)
  return html`${from ? '… ' : ''}${bits.map((w, i) => { const n = i % 2 ? hit(w)?.length : 0; return n ? html`<mark>${[...w].slice(0, n).join('')}</mark>${[...w].slice(n).join('')}` : w })}`
}
/** What was said last in a chat, in one line and with its speaker; '' when nobody has said anything. What you wrote there and did not send comes first. */
export function lastSaid(r) {
  const own = unsent(r.id); if (own) return `Not sent yet: ${own}`
  const m = r.last
  if (!m || m.kind !== 'said') return ''
  const by = m.creature === null ? 'You' : r.kind === 'room' ? nameOf(byId(m.creature)) || m.name || 'Someone' : '', words = m.gone ? 'taken back' : oneLine(m)
  return by ? `${by}: ${words}` : words
}
