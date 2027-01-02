// Work in a conversation, as the thing itself with its acts (the look in CLAUDE.md): a job its person gave, what an agent sent,
// and what it asks. Only what the home knows is drawn. What is over is one line.
import { get, post } from '../lib/api.js'
import { isAgentFile } from '../lib/agent-card.js'
import { isText } from '../lib/artifact.js'
import { changed, chat, fileUrl, roomOf } from '../lib/chat.js'
import { creature } from '../lib/creature.js'
import { byId, nameOf, refresh } from '../lib/house.js'
import { factsOf, fileLink, media, openFile, sort, weight } from '../lib/media.js'
import { aboutOf, canDecide, DECIDE, wordOf } from '../lib/need-card.js'
import { chip, live, num, says, segs, whose } from '../lib/parts.js'
import { flat, question } from '../lib/rich.js'
import { isTeamFile } from '../lib/team-card.js'
import { isLookFile } from '../lib/look-card.js'
import { ago, clock, DAY, dayKey, long, when } from '../lib/time.js'
import { did, icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { asSeen } from '../lib/work-card.js'
import { href } from '../routes.js'
import { answer, answering } from './home-needs.js'

const face = (id) => creature(byId(id) ?? { id }, 22)
const named = (who) => nameOf(byId(who.id)) || who.name || 'Someone'
const short = (s, n) => { const l = flat(String(s ?? '')); return l.length > n ? `${l.slice(0, n - 1).trimEnd()}…` : l }
const at = (ms) => (dayKey(ms) === dayKey(Date.now()) ? clock(ms) : when(ms))
const need = () => chip('Needs you', 'need')

// ---- jobs
const work = { jobs: [], busy: false, /** job id -> how long the times before took, in ms */ took: new Map(), /** the job for which is written what should change */ fix: null, words: '', sending: null }
/** Asks for the jobs, and draws only when something about them is new. */
export async function loadJobs() {
  if (work.busy) return
  work.busy = true
  try { const { jobs } = await get('/jobs'); if (JSON.stringify(jobs) !== JSON.stringify(work.jobs)) { work.jobs = jobs; changed() } } catch { /* what was known stays */ }
  work.busy = false
}
const OPEN = ['given', 'working', 'asks', 'cannot', 'gone'], MOST_OVER = 2, WEEK = 7 * DAY
/** Where a job stands in the conversation: where it began, and once it is handed in, where that was. */
const placed = (j) => (OPEN.includes(j.state) ? j.run.takenAt ?? j.run.at : j.state === 'good' ? j.run.endedAt ?? j.run.since : j.run.since)
/** The jobs its person gave to the agent of this room, for the part of the talk that is loaded: open ones and what was handed
 *  in are cards. Of what is over only the newest are named, and `more` says how many others there are. */
export function jobsIn(room) {
  const r = roomOf(room), from = chat.more.get(room) ? chat.words.get(room)?.[0]?.at ?? 0 : 0
  if (r?.kind !== 'one') return []
  const l = work.jobs.filter((j) => j.run && !j.by && j.state !== 'back' && j.state !== 'later' && String(j.run.who.id) === String(r.creature)).map((job) => ({ id: `j${job.id}`, job, at: placed(job) })).filter((x) => x.at >= from || OPEN.includes(x.job.state))
  const over = l.filter((x) => x.job.state === 'good' && Date.now() - x.at < WEEK).toSorted((a, b) => b.at - a.at)
  return [...l.filter((x) => x.job.state !== 'good'), ...over.slice(0, MOST_OVER).map((x, i, a) => (i === a.length - 1 ? { ...x, more: over.length - a.length } : x))]
}
async function does(j, word, body, told, undo = false) {
  if (work.sending) return false
  work.sending = j.id; changed()
  const ok = await did(() => post(`/jobs/${j.id}/${word}${asSeen(j)}`, body), told, undo ? { undo: () => post(`/jobs/${j.id}/undo${asSeen(j)}`, {}).then(loadJobs) } : {})
  work.sending = null
  await loadJobs(); changed(); void refresh()
  return !!ok
}
/** How long the times before of a job that comes again took, from taking it to handing it in: the one in the middle. */
function before(j) {
  if (!j.repeat || j.runs < 2) return null
  const k = `${j.id}-${j.runs}`
  if (!work.took.has(k)) {
    work.took.set(k, null)
    void get(`/jobs/${j.id}`).then(({ runs }) => {
      const l = runs.filter((r) => r.id !== j.run.id && r.takenAt).map((r) => (r.turns.findLast((t) => t.kind === 'result')?.at ?? NaN) - r.takenAt).filter((ms) => ms > 0).toSorted((a, b) => a - b)
      if (l.length) { work.took.set(k, l[Math.floor(l.length / 2)]); changed() }
    }, () => {})
  }
  return work.took.get(k)
}
const MOST_PIECES = 24
function goesOn(j) {
  const r = j.run, p = r.progress, usual = before(j), since = r.takenAt ?? r.at, right = usual ? `such times took about ${long(usual)}` : `at it for ${long(Math.max(60_000, Date.now() - since))}`
  if (!p?.of) return html`<div class="k-ck"><p><span>${p ? `${p.done === null ? '' : `${p.done} `}${p.text}`.trim() : 'Works on it'}</span><span>${right}</span></p></div>`
  const label = `${p.done ?? 0} of ${p.of} done`
  return html`<div class="k-ck">${p.of <= MOST_PIECES ? segs(Array.from({ length: p.of }, (_, i) => (i < p.done ? 'ok' : i === p.done ? 'go' : '')), label) : html`<span class="tr" role="img" aria-label=${label}><span style=${`width:${Math.round(Math.min(1, p.done / p.of) * 100)}%`}></span></span>`}<p><span><b>${p.done ?? 0} of ${p.of}</b> ${p.text}</span><span>${right}</span></p></div>`
}
/** What was handed in: its list or the beginning of its words, and its files. A single film or picture fills the top. */
function outcome(o) {
  const top = topOf(o.files), rest = top ? [] : o.files, more = o.items.length - 4
  return { top, body: html`${o.items.length ? html`<ul class="twi">${o.items.slice(0, 4).map((i) => html`<li><span>${i.title}</span>${i.note ? html`<b>${i.note}</b>` : ''}</li>`)}${more > 0 ? html`<li><span>and ${more} more</span></li>` : ''}</ul>` : o.text ? html`<p class="k-tx k-vo cpy">${short(o.text, 280)}</p>` : ''}${rest.length ? html`<ul class="twf" aria-label="Files">${rest.map((f) => html`<li key=${f.id}>${row(f, rest)}</li>`)}</ul>` : ''}` }
}
/** `it`: what waits for its person about this job, if anything does. `open` opens that in the box. */
export function jobCard(cx, { job: j, more }, it, open) {
  const r = j.run, n = named(r.who), title = short(['ready', 'good'].includes(j.state) && r.result ? r.result.title : j.came?.title ?? j.text, 140), to = href('jobs', { sub: j.id }), busy = work.sending === j.id
  const out = html`<a class="k-out" href=${to} aria-label=${`Open the job: ${title}`}>the job<span aria-hidden="true"> →</span></a>`
  if (j.state === 'good') return html`<p class="two"><a class="wsk ok" href=${to}>${icon('check', 16)}<span class="el"><b>${title}</b>, done ${at(r.endedAt ?? r.since)}</span></a>${more ? html`<a class="tx" href=${href('work')}>${more} more on Work</a>` : ''}</p>`
  const b = (text, fn, cls = '') => html`<button type="button" class=${`btn xs${cls}`} ?disabled=${busy} onclick=${(e) => { if (e.detail < 2) fn() }}>${text}</button>`
  const back = b('Take it back', () => void does(j, 'take-back', {}, `You took it back from ${n}.`, true), ' calm')
  const begun = r.takenAt ? `job, started ${at(r.takenAt)}` : `job, given ${at(r.at)}`
  let right = '', body = '', acts = '', from = begun, top = ''
  if (j.state === 'ready') {
    const o = outcome(r.result), send = async (e) => { e.preventDefault(); const text = work.words.trim(); if (text && await does(j, 'again', { text }, `${n} does it again.`)) { Object.assign(work, { fix: null, words: '' }); changed() } }
    top = o.top; from = `handed in ${at(r.since)}`; right = r.fresh ? chip('New', 'on') : ''
    body = html`${o.body}${r.result.about ? says(face(r.who.id), n, short(r.result.about, 200)) : ''}`
    acts = work.fix === j.id ? html`<form class="twx" onsubmit=${send}><label class="vh" for=${`tw-${j.id}`}>What should be different</label><input id=${`tw-${j.id}`} class="fd" maxlength="2000" autocomplete="off" placeholder="What should be different?" value=${work.words} oninput=${(_e, i) => { work.words = i.value; changed() }}><button type="submit" class="btn xs pri" ?disabled=${busy || !work.words.trim()}>Do it again</button>${b('Never mind', () => { work.fix = null; changed() }, ' calm')}</form>`
      : html`${b('Good, thanks', () => void does(j, 'good', {}, `${n} knows that you liked it.`, true))}${b('Change something', () => { Object.assign(work, { fix: j.id, words: '' }); changed(); setTimeout(() => document.getElementById(`tw-${j.id}`)?.focus(), 0) })}`
  } else if (j.state === 'asks' && r.question) {
    right = need()
    body = html`${r.progress ? goesOn(j) : ''}${asked(cx, { text: r.question.text, options: r.question.options, busy: busy || (it && answering(it)), voice: true, give: (text) => (it ? answer(cx, it, { text }, `${n} has your answer: ${short(text, 80)}.`).then(loadJobs) : does(j, 'answer', { text }, `${n} has your answer.`)) })}`
    acts = html`${it ? html`<button type="button" class=${`btn xs${r.question.options.length ? ' calm' : ''}`} aria-expanded="false" onclick=${open}>${r.question.options.length ? 'In my own words' : 'Answer'}</button>` : ''}`
  } else if (j.state === 'cannot' || j.state === 'gone' || r.still) {
    right = need()
    body = j.state === 'cannot' ? says(face(r.who.id), n, short(r.said, 300)) : html`<p class="k-tx">${j.state === 'gone' ? `${n} is not there any more. Give it to somebody else.` : 'Nothing came of it for a day.'}</p>`
    acts = html`${it && j.state === 'cannot' ? html`<button type="button" class="btn xs" aria-expanded="false" onclick=${open}>Say what would help</button>` : html`<a class="btn xs" href=${to}>See to it</a>`}${back}`
  } else if (j.state === 'working') { right = live('Working'); body = goesOn(j); acts = back } else { right = chip('On its list'); acts = back }
  return html`<article class="k-up twk" aria-label=${`Job: ${title}`}>${top}<div class="k-in">${whose({ sign: face(r.who.id), name: n, from, right })}<h3 aria-level="2">${title}</h3>${body}<div class="k-acts">${acts}<span></span>${out}</div></div></article>`
}

// ---- what it asks
/** The question on amber, with the answers to press. None of them stands out: the home does not know which is better. */
function asked(cx, { text, options = [], pictures = null, stops = null, busy = false, voice = false, give = null }) {
  const press = (x) => html`<button type="button" class="btn xs" ?disabled=${busy} onclick=${(e) => { if (e.detail < 2) void give(x) }}>${x}</button>`
  return html`<div class=${`twq${voice ? ' vo' : ''}`}>${voice ? question(text) : html`<p class="nct">${text}</p>`}${stops ? html`<p class="twp">${stops}</p>` : ''}${!give || !options.length ? '' : pictures ? html`<div class="k-gl">${options.map((x, i) => html`<figure key=${x}>${media([pictures[i]])}${press(x)}</figure>`)}</div>` : html`<div class="tg">${options.map(press)}</div>`}</div>`
}
/** What stands where it was asked. Answers that say all there is to them are pressed here; for the rest, and for a permission,
 *  the box where one writes opens with everything that belongs to it. */
export function askCard(cx, it, open) {
  const w = it.wait, voice = w.from === 'talk' || w.answer === 'words', words = w.answer === 'words' && w.from !== 'temp' && !w.all && !w.which, files = w.files?.filter(Boolean) ?? [], pics = files.length > 0 && files.length === w.options?.length && files.every((f) => sort(f) === 'pic')
  const here = words && w.options?.length > 0 && (!files.length || pics), busy = answering(it), tell = (text) => answer(cx, it, { text }, text === DECIDE ? `${it.name} decides, and tells you what it took.` : `${it.name} has your answer: ${short(text, 80)}.`)
  const word = here ? 'In my own words' : words && !files.length ? 'Answer' : w.answer === 'yes' || w.permit ? 'See it and answer' : w.all ? `Answer ${w.all.length} questions` : 'See to it', about = aboutOf(it)
  return html`<article class="k-up twk" aria-label=${`${it.name}, ${wordOf(it).says}`}><div class="k-in">${whose({ sign: it.id === null ? '' : face(it.id), name: it.name, from: [w.from === 'talk' ? 'asks' : about, w.from === 'talk' && about ? `about ${about}` : '', it.at ? ago(it.at) : ''].filter(Boolean).join(', '), right: need() })}
${asked(cx, { text: w.permit ? `${it.name} wants to ${w.permit.title}` : it.text, options: w.options, pictures: pics ? w.files : null, stops: w.stops, busy, voice: voice && !w.permit, give: here ? tell : null })}
<div class="k-acts"><button type="button" class=${`btn xs${here ? ' calm' : ''}`} aria-expanded="false" aria-label=${`${word}: ${short(w.permit ? w.permit.title : it.text, 90)}`} onclick=${open}>${word}</button>${canDecide(w) && !w.options?.some((x) => /^you decide\b/i.test(x.trim())) ? html`<button type="button" class="btn xs calm" ?disabled=${busy} onclick=${() => void tell(DECIDE)}>You decide</button>` : ''}</div></div></article>`
}

// ---- what an agent sent
const row = (f, among) => fileLink(f, html`${icon('file', 18)}<span class="el">${f.name}</span><small>${weight(f.size)}</small>`, { among })
const topOf = (files) => { const pics = files.filter((f) => sort(f) === 'pic'), films = files.filter((f) => sort(f) === 'film'); return films.length === 1 && files.length === 1 ? filmTop(films[0]) : pics.length && pics.length === files.length ? html`<div class="k-media">${media(pics)}</div>` : '' }
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const filmTop = (f) => { const p = factsOf(f); return html`<div class="k-media twm">${media([f])}${Number.isFinite(p?.long) ? html`<span class="k-tag" aria-hidden="true">${mmss(p.long)}</span>` : ''}</div>` }
/** How large a picture is, in the words people have for it. */
const sharp = (a, b) => { const n = Math.min(a, b); return n >= 2160 ? '4K' : n >= 1080 ? 'full HD' : n >= 720 ? 'HD' : 'below HD' }
const shape = (a, b) => (a > b * 1.1 ? 'wide' : b > a * 1.1 ? 'upright' : 'square')
const sizeNum = (p) => (p.wide ? num('Picture', `${p.wide} × ${p.tall}`, `${shape(p.wide, p.tall)}, ${sharp(p.wide, p.tall)}`, sharp(p.wide, p.tall) === 'below HD' ? 'need' : '') : '')
/** The film this one sent before, as far as the conversation is loaded. */
function lastFilm(m, f) {
  const l = (chat.words.get(m.room) ?? []).filter((x) => x.id <= m.id && String(x.creature) === String(m.creature) && !x.gone).flatMap((x) => x.files.filter((y) => sort(y) === 'film')), i = l.findIndex((x) => x.id === f.id)
  return i > 0 ? l[i - 1] : null
}
function filmNums(m, f) {
  const p = factsOf(f), was = lastFilm(m, f), w = was && factsOf(was)
  if (!p || p.bad) return html`<p class="k-tx">${weight(f.size)}</p>`
  const d = Number.isFinite(p.long) && Number.isFinite(w?.long) ? Math.round(p.long - w.long) : null
  return html`<div class="k-nums">${num('Length', Number.isFinite(p.long) ? mmss(p.long) : '…', d === null ? weight(f.size) : d === 0 ? 'as long as the one before' : `${mmss(Math.abs(d))} ${d > 0 ? 'longer' : 'shorter'} than the one before`)}${sizeNum(p)}</div>`
}
/** file id -> its first lines, once they are there */
const heads = new Map(), MOST_READ = 200_000, LINES = 6
function headOf(f) {
  if (!isText(f.name) || f.size > MOST_READ || /\.html?$/i.test(f.name)) return ''
  if (!heads.has(f.id)) { heads.set(f.id, null); void fetch(fileUrl(f.id)).then((r) => (r.ok ? r.text() : '')).then((t) => { if (t.trim()) { heads.set(f.id, t.slice(0, 4000)); changed() } }, () => {}) }
  const t = heads.get(f.id)
  if (!t) return ''
  if (/\.(md|markdown|txt)$/i.test(f.name)) return html`<p class="k-tx k-vo">${short(t, 280)}</p>`
  return html`<pre class="k-cd k-mono" aria-label="How it begins">${t.trimEnd().split(/\r?\n/).slice(0, LINES).map((x, i) => html`<span><i>${i + 1}</i>${x.slice(0, 160)}\n</span>`)}</pre>`
}
const agents = (f) => !!f.erased || isAgentFile(f) || isTeamFile(f) || isLookFile(f)
/** Whether what came with a message stands under it as cards. In a room of more it stays as it was sent, and what
 *  belongs to answers or was said aloud stays in the message. */
export const isWork = (m) => m.creature !== null && !m.gone && !m.asks && m.files.length > 0 && roomOf(m.room)?.kind === 'one' && !m.files.some((f) => /^voice-[\d-]+\.(weba|m4a|ogg)$/.test(f.name))
/** The cards: one for each film, one for all pictures, and one for the rest. Whose they are stands over them, at the message. `act`: { keep, change }. */
export function workCards(m, act) {
  const by = (k) => m.files.filter((f) => sort(f) === k && !agents(f)), films = by('film'), pics = by('pic'), snds = by('snd'), docs = by('file'), own = m.files.filter(agents), one = docs.length === 1 && !snds.length ? docs[0] : null
  const c = [
    ...films.map((f) => ({ key: f.id, name: f.name, top: filmTop(f), body: filmNums(m, f) })),
    ...(pics.length ? [{ key: 'pics', name: pics.length === 1 ? pics[0].name : `${pics.length} pictures`, top: html`<div class="k-media">${media(pics)}</div>`, body: '', size: weight(pics.reduce((n, f) => n + f.size, 0)) }] : []),
    ...(one ? [{ key: 'one', name: one.name, top: '', body: headOf(one), first: isText(one.name) ? html`<button type="button" class="btn xs" aria-label=${`Open ${one.name}`} onclick=${() => void openFile(one, m.files)}>Open it</button>` : html`<a class="btn xs" href=${fileUrl(one.id)} download=${one.name} aria-label=${`Save ${one.name}`}>Save it</a>`, size: weight(one.size) }]
      : snds.length || docs.length ? [{ key: 'rest', name: snds.length + docs.length === 1 ? snds[0].name : docs.length ? `${snds.length + docs.length} files` : `${snds.length} sounds`, top: '', body: html`${snds.length ? media(snds) : ''}${docs.length ? html`<ul class="twf" aria-label="Files">${docs.map((f) => html`<li key=${f.id}>${row(f, m.files)}</li>`)}</ul>` : ''}` }] : []),
  ]
  // what can be done is about the message, so it stands once, under the last of them
  const acts = (x) => html`<div class="k-acts">${x.first ?? ''}<button type="button" class="btn xs" aria-pressed=${String(m.pinned)} onclick=${act.keep}>${m.pinned ? html`${icon('check', 14)}Kept` : 'Keep it'}</button><button type="button" class="btn xs" onclick=${act.change}>Say what to change</button></div>`
  return html`<div class="tws" key="works">${c.map((x, i) => html`<article class="k-up twk" key=${x.key} aria-label=${`${m.name ?? 'Someone'} sent ${x.name}`}>${x.top}<div class="k-in"><h3 aria-level="2">${x.name}${x.size ? html` <small>${x.size}</small>` : ''}</h3>${x.body}${i === c.length - 1 ? acts(x) : ''}</div></article>`)}${own.length ? media(m.files.filter((f) => agents(f))) : ''}</div>`
}
