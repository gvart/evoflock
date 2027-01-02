// One job: what was asked, how it stands, what came of it, and all you can do with it. All of them are on the page Work.
import { get, patch, post } from '../lib/api.js'
import { byId, nameOf, refresh } from '../lib/house.js'
import { took } from '../lib/jar.js'
import { chip, live, segs, whose } from '../lib/parts.js'
import { when } from '../lib/time.js'
import { rich } from '../lib/rich.js'
import { icon, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { asSeen } from '../lib/work-card.js'
import { able, change, chips, clip, copy, dayOptions, face, files, keep, nameIn, remove, short, soon, timeField } from './jobs-parts.js'

// ---- one job, on paper
const does = (cx, j, word, o = {}) => change(cx, (b) => post(`/jobs/${j.id}/${word}${asSeen(j)}`, b), o)
const others = (j) => [...(able().length > 2 ? [{ value: 'fit', label: 'Whoever fits best' }] : []), ...able().map((c) => ({ value: c.id, label: nameOf(c) }))]
const whoPick = (cx, j) => (able().length > 1 || !able().some((c) => c.id === j.who.id) ? pick({ value: able().some((c) => c.id === j.who.id) ? j.who.id : null, label: 'Who does it', options: others(j), onchange: (v) => change(cx, (b) => patch(`/jobs/${j.id}`, b), { body: { who: v === 'fit' ? v : Number(v) }, words: ({ job }) => `${nameIn(job.who)} has it now.` }) }) : '')
const plainText = (o) => [o.title, o.about, o.text, o.items.map((i) => `- ${[i.title, i.about, i.note].filter(Boolean).join(', ')}`).join('\n')].filter(Boolean).join('\n\n')
/** A field with a button, for an answer or for what should be different. */
function words(cx, { label, hold = '', go, send, open = true }) {
  const st = cx.state, list = st.files ??= []
  return html`<form class="jfx" key="fx" onsubmit=${async (e) => { e.preventDefault(); const text = (st.fx ?? '').trim(); if (!text) return; if (await send({ text, ...(list.length ? { files: list.map((f) => f.id) } : {}) })) cx.set({ fx: '', files: [], fix: false }) }}><label for="jf">${label}</label>${chips(list, cx.draw)}<div class="tg"><input id="jf" class="fd" maxlength="2000" placeholder=${hold} value=${st.fx ?? ''} oninput=${(_e, t) => cx.set({ fx: t.value })}>${clip(list, cx.draw)}<button type="submit" class="btn grn" ?disabled=${!(st.fx ?? '').trim()}>${go}</button>${open ? '' : html`<button type="button" class="btn" onclick=${() => cx.set({ fix: false })}>Never mind</button>`}</div></form>`
}
const undone = (cx, j, r, text) => html`<p class="jok" role="status"><span>${text}</span>${r.undo ? html`<button type="button" onclick=${() => does(cx, j, 'undo')}>Undo</button>` : ''}</p>`
function outcome(o, old) {
  return html`<div class=${old ? 'old' : ''} key="out">${o.text ? html`<div class="jtx" tabindex="0" role="region" aria-label="The text">${rich(o.text)}</div>` : ''}${o.items.length ? html`<ul class="jit">${o.items.map((i) => html`<li><span><b>${i.title}</b>${i.about ? html`<small>${i.about}</small>` : ''}</span>${i.note ? html`<b>${i.note}</b>` : ''}</li>`)}</ul>` : ''}${files(o.files)}</div>`
}
function heading(j, r, st) {
  if (st === 'asks' && r.question) return r.question.text
  return r?.result && ['ready', 'good'].includes(st) ? r.result.title : short(j.came?.title ?? j.text, 140)
}
/** What began it, when nobody did: its words are of somebody outside, so they are kept apart. */
function came(cx, j) {
  const c = j.came
  if (!c) return ''
  return html`<p class="by">Started by <a href=${cx.href('starts', { sub: c.start })}>${c.name}</a></p>${c.text ? html`<details class="jvo" key="came"><summary>What came from outside</summary><div class="jtx" tabindex="0" role="region" aria-label="What came from outside">${c.text}</div></details>` : ''}${c.link ? html`<p class="by"><a href=${c.link} target="_blank" rel="noopener noreferrer">Open it where it came from<span class="vh"> (opens a new page)</span></a></p>` : ''}`
}
/** Whose it is, since when it stands so, and how: as on the card in Talk. */
function top(j, r, st) {
  const who = r?.who ?? j.who, at = (ms) => (ms ? when(ms) : ''), since = at(r?.since ?? r?.at)
  const [from, right] = { ready: [`handed in ${since}`, r?.fresh ? chip('New', 'on') : ''], good: [`handed in ${at(r?.turns.findLast((t) => t.kind === 'result')?.at ?? r?.since)}`, chip('Done', 'ok')], asks: [`asks you, ${since}`, chip('Needs you', 'need')], cannot: [`since ${since}`, chip('Needs you', 'need')], gone: ['', chip('Needs you', 'need')],
    working: [`job, started ${at(r?.takenAt ?? r?.since)}`, r?.still ? chip('Needs you', 'need') : live('Working')], given: [`job, given ${since}`, r?.still ? chip('Needs you', 'need') : chip('On its list')], back: ['job', chip('Taken back')], later: ['job', chip(j.repeat ? 'Comes again' : 'Later')] }[st] ?? ['job', '']
  return whose({ sign: face(who, 22), name: nameIn(who), from, right })
}
function paper(cx, d) {
  const j = d.job, S = cx.state, chosen = d.runs.find((x) => String(x.id) === String(S.run)), now = d.runs[0] ?? null, r = chosen ?? now, old = r !== now, n = nameIn(r?.who ?? j.who)
  const st = old ? r.state : j.state, res = r?.result, title = heading(j, r, st), mine = r?.turns.findLast((t) => t.by === 'you'), still = !old && r?.still
  const again = (o) => does(cx, j, 'again', { body: o }), answer = (o) => does(cx, j, 'answer', { body: o })
  const back = html`<button type="button" class="btn" onclick=${() => does(cx, j, 'take-back')}>Take it back</button>`
  const p = r?.progress, part = p?.of ? p.done / p.of : null
  return html`<div class="ppr" key=${`j${j.id}`}>${top(j, r, st)}<h2>${title}</h2>
${title === j.text ? '' : html`<p class="by">${j.by ? 'It was asked' : 'You asked'}: “${j.text}”</p>`}${came(cx, j)}${j.by ? html`<p class="by">Called by <a href=${cx.href('home', { c: j.by.id })}>${j.by.name ?? `Agent ${j.by.id}`}</a>. What comes of it goes back to it.</p>` : ''}${['ready', 'good'].includes(st) && mine?.kind === 'change' ? html`<p class="by">Then you wanted: “${mine.text}”</p>` : ''}${files(j.files)}
${!old && ['given', 'working'].includes(st) && mine && ['answer', 'change'].includes(mine.kind) ? undone(cx, j, r, mine.kind === 'change' ? `${n} does it again. You asked: “${mine.text}”` : `You answered: “${mine.text}”`) : ''}
${st === 'later' && !j.repeat ? html`<p class="by">${j.nextAt < Date.now() - 60_000 ? `${n} was to begin ${when(j.nextAt)}, and has not yet` : `${n} begins ${soon(j.nextAt)}`}.</p>` : ''}
${still ? html`<p class="jwr">${icon('warn', 18)}Nothing came of it for a day. Give it to somebody else, or take it back.</p>` : ''}
${st === 'given' && !still && !(mine && mine.kind !== 'question') ? html`<p class="by">${n} has it on its list. You find the result here, and a dot at Work tells you when it’s there.</p>` : ''}
${st === 'working' && !still ? html`<div class="jpg">${part === null ? '' : p.of <= 24 ? segs(Array.from({ length: p.of }, (_, i) => (i < p.done ? 'ok' : i === p.done ? 'go' : '')), `${p.done ?? 0} of ${p.of} done`) : html`<span class="tr" aria-hidden="true"><span style=${`width:${Math.round(part * 100)}%`}></span></span>`}<p>${p ? `${p.of ? `${p.done} of ${p.of}` : p.done ?? ''} ${p.text}`.trim() : `${n} is at it since ${when(r.takenAt ?? r.since)}.`}</p></div>` : ''}
${st === 'cannot' ? html`<p class="jwr">${icon('warn', 18)}${n} can’t do it: ${r.said}</p>` : ''}
${st === 'gone' ? html`<p class="jwr">${icon('warn', 18)}Whoever did it is not there any more. Give it to somebody else.</p>` : ''}
${st === 'back' ? (j.by && r?.turns.at(-1)?.kind === 'cannot' ? html`<p class="by">${n} did not do it: ${r.turns.at(-1).text}</p>` : undone(cx, j, r ?? { undo: true }, 'You took it back.')) : ''}
${res && st !== 'back' ? html`${res.about ? html`<p class="by">${res.about}</p>` : ''}${outcome(res, !['ready', 'good'].includes(st))}` : ''}
${old ? '' : html`
${st === 'asks' ? html`${r.question.options.length ? html`<div class="tg jac">${r.question.options.map((o) => html`<button type="button" class="btn grn" onclick=${() => answer({ text: o })}>${o}</button>`)}</div>` : ''}${words(cx, { label: r.question.options.length ? 'Or in your own words' : 'Your answer', go: 'Answer', send: answer })}` : ''}
${st === 'cannot' ? words(cx, { label: 'What would help it?', go: 'Try again', send: answer }) : ''}
${st === 'ready' && !S.fix && !j.by ? html`<div class="tg jac"><button type="button" class="btn grn" onclick=${() => does(cx, j, 'good')}>Good, thanks</button><button type="button" class="btn" onclick=${() => { cx.set({ fix: true }); cx.el.querySelector('#jf')?.focus() }}>Change something</button></div>` : ''}
${st === 'good' && !S.fix ? undone(cx, j, r, `Done. ${n} knows that you liked it.`) : ''}
${['ready', 'good'].includes(st) && S.fix ? words(cx, { label: 'What should be different?', hold: 'What should it do differently?', go: 'Do it again', send: again, open: false }) : ''}
${j.repeat ? html`<div class="tg jrep"><span class="lab">${j.series === 'on' && j.nextAt ? `Comes ${r ? 'again ' : ''}${soon(j.nextAt)}${j.left ? `. ${j.left === 1 ? 'One time was' : `${j.left} times were`} left out, as this one is not over` : ''}` : j.series === 'paused' ? 'On pause' : 'Stopped. It doesn’t come any more.'}</span>${j.series === 'stopped' ? html`<button type="button" class="btn" onclick=${() => does(cx, j, 'go')}>Start again</button>` : html`${pick({ value: j.repeat.days.join(), label: 'On which days', options: dayOptions(j.repeat.days.join()), onchange: (v) => change(cx, (b) => patch(`/jobs/${j.id}`, b), { body: { repeat: { days: v.split(',') } } }) })}<label class="vh" for="ht">At what time</label>${timeField({ id: 'ht', value: j.repeat.time, onchange: (v) => v !== j.repeat.time && change(cx, (b) => patch(`/jobs/${j.id}`, b), { body: { repeat: { time: v } } }) })}<button type="button" class="btn" onclick=${() => does(cx, j, j.series === 'paused' ? 'go' : 'pause')}>${j.series === 'paused' ? 'Go on' : 'Pause'}</button><button type="button" class="btn" onclick=${() => does(cx, j, 'stop')}>Stop it</button>`}${j.once ? html`<button type="button" class="btn" onclick=${() => does(cx, j, 'once')}>Do it once now</button>` : ''}</div>` : ''}
${['given', 'working', 'asks', 'cannot', 'gone', 'later'].includes(st) && !(j.repeat && !r) ? html`<div class="tg jac">${whoPick(cx, j)}${st === 'later' ? html`<button type="button" class="btn" onclick=${() => change(cx, (b) => patch(`/jobs/${j.id}`, b), { body: { when: 'now' } })}>Do it now</button>` : ''}${back}</div>` : j.repeat && j.series !== 'stopped' ? html`<div class="tg jac">${whoPick(cx, j)}</div>` : ''}`}</div>`
}
/** Of one that repeats: the results that came while nobody looked, each a press away. Older ones than ten are in the list of times. */
function missed(cx, d) {
  const S = cx.state, l = d.runs.filter((r) => S.missed?.includes(r.id) && r.result)
  return l.length ? html`<section class="jms" aria-labelledby="jmsh"><h3 class="lab" id="jmsh">${l.length === 1 ? 'One more came' : `${l.length} more came`} since you last looked</h3><ul>${l.slice(0, 10).map((r) => html`<li key=${r.id}><button type="button" class="tx" aria-label=${`${r.result.title}, ${when(r.endedAt ?? r.since)}`} aria-pressed=${String(String(S.run) === String(r.id))} onclick=${() => cx.set({ run: String(S.run) === String(r.id) ? null : r.id, how: null, fix: false })}>${r.result.title}</button><span class="sm">${when(r.endedAt ?? r.since)}</span></li>`)}</ul></section>` : ''
}
/** What it cost, as far as there is a price. Null: not known yet, so nothing is said. */
function cost(j, r) {
  const one = r?.cost, all = j.repeat && j.runs > 1 ? j.cost : null, part = 'on a plan or a free model, which has no price here'
  const say = (c) => (took(c) ? `${took(c)}${c.counted || c.week ? '' : `, and a part ran ${part}`}` : c.counted ? 'nothing yet' : null)
  if (!one && !all) return ''
  const now = one && (say(one) ? `Used ${say(one)}.` : `It ran ${part}.`), sum = all && say(all) && `All times together: ${say(all)}.`
  return html`<p class="sm jco">${[now, sum].filter(Boolean).join(' ')}</p>`
}
const PART = { who: 'who it is', memory: 'what it starts from', model: 'what it thinks with', reach: 'what it can reach', code: 'its own program' }
/** The mark of the one who did it, and whether it was the same one as the time before. Null: not known, so nothing is said. */
function made(cx, r) {
  const m = r?.made
  if (!m) return ''
  const diff = (m.changed ?? []).map((k) => PART[k]).filter(Boolean), who = nameIn(r.who)
  const line = m.changed === null ? '' : diff.length ? ` Since it last worked on this, something was changed: ${diff.join(', ')}.` : ` Nothing about ${who} was changed since it last worked on this.`
  return html`<p class="sm jco jmk">${who}’s mark then: <a href=${cx.href('steady', { c: r.who.id })}>${m.mark}</a>.${line}</p>`
}
const KIND = { question: 'asked', answer: 'You answered', change: 'You wanted it different', cannot: 'could not do it', result: 'handed it in' }
function under(cx, d) {
  const j = d.job, S = cx.state, r = d.runs.find((x) => String(x.id) === String(S.run)) ?? d.runs[0], n = nameIn(r?.who ?? j.who), res = r?.result, over = j.group === 'done', open = ['given', 'working', 'asks', 'cannot', 'gone', 'later'].includes(j.state) || (j.repeat && j.series !== 'stopped')
  const turns = r?.turns ?? [], h = S.how
  return html`<div class="tg jun">${d.runs.length > 1 ? pick({ value: r.id, label: 'Which time', options: d.runs.map((x, i) => ({ value: x.id, label: i ? when(x.at) : `The last time, ${when(x.at)}` })), onchange: (v) => cx.set({ run: v, how: null, fix: false }) }) : ''}
${res ? html`<button type="button" class="tx" onclick=${() => copy(plainText(res))}>Copy</button><button type="button" class="tx" onclick=${() => keep(res.title, plainText(res))}>Save</button>` : ''}
${r?.takenAt ? html`<button type="button" class="tx" aria-expanded=${String(!!h)} onclick=${() => how(cx, j, r)}>How it did it</button>` : ''}
${turns.length > 1 ? html`<button type="button" class="tx" aria-expanded=${String(!!S.said)} onclick=${() => cx.set({ said: !S.said })}>What was said</button>` : ''}
${byId(r?.who.id ?? j.who.id)?.alive ? html`<button type="button" class="tx" onclick=${() => cx.talkTo({ creature: r?.who.id ?? j.who.id, about: short(j.text, 60) })}>Talk about it</button>` : ''}
${open ? html`<button type="button" class="tx" aria-expanded=${String(S.edit !== undefined)} onclick=${() => cx.set({ edit: S.edit === undefined ? j.text : undefined })}>Change what you asked</button>` : ''}
${over || (j.repeat && j.series === 'stopped') ? html`<button type="button" class="tx" onclick=${() => remove(cx, j)}>Take it off the list</button>` : ''}</div>${cost(j, r)}${made(cx, r)}
${S.edit !== undefined && open ? html`<form class="jed" onsubmit=${async (e) => { e.preventDefault(); if (S.edit.trim() && await change(cx, (b) => patch(`/jobs/${j.id}`, b), { body: { text: S.edit.trim() }, words: 'Changed.' })) cx.set({ edit: undefined }) }}><label for="je">What should be done</label><textarea id="je" class="fd" maxlength="4000" value=${S.edit} oninput=${(_e, t) => cx.set({ edit: t.value })}></textarea><div class="tg"><button type="submit" class="btn pri" ?disabled=${!S.edit.trim() || S.edit.trim() === j.text}>Keep it</button><button type="button" class="btn" onclick=${() => cx.set({ edit: undefined })}>Never mind</button></div></form>` : ''}
${h ? html`<section class="jhw" aria-label="How it did it">${h.wait ? html`<p class="sm" role="status">Looking it up…</p>` : h.error ? html`<p role="alert">${h.error}</p>` : html`${h.said.length ? html`<ol>${h.said.map((t) => html`<li>${t}</li>`)}</ol>` : ''}${h.seen.length ? html`<h3 class="lab">What the record shows</h3><ul>${h.seen.map((t) => html`<li>${t}</li>`)}</ul>` : ''}${!h.said.length && !h.seen.length ? html`<p>Nothing was noted.</p>` : ''}${h.whole ? '' : html`<p class="sm">A part of the record can’t be read any more.</p>`}${h.wakes.length ? html`<p class="tg">${h.wakes.map((w, i) => html`<a class="sm" href=${cx.href('wake', { c: w.creature, sub: w.wake })}>${h.wakes.length > 1 ? `The full record, part ${i + 1}` : 'The full record, for experts'}</a>`)}</p>` : ''}`}</section>` : ''}
${S.said && turns.length > 1 ? html`<section class="jhw" aria-label="What was said"><ul class="jsd">${turns.map((t) => html`<li><small>${t.by === 'you' ? '' : `${n} `}${KIND[t.kind]}, ${when(t.at)}</small>${t.result && t !== turns.findLast((x) => x.result) ? html`<details class="jvo"><summary>${t.result.title}</summary>${outcome(t.result, true)}</details>` : html`${t.result?.title ?? rich(t.text ?? '')}${files(t.files)}`}</li>`)}</ul></section>` : ''}`
}
async function how(cx, j, r) {
  if (cx.state.how) return cx.set({ how: null })
  cx.set({ how: { wait: true } })
  let v
  try { v = await get(`/jobs/${j.id}/how?run=${r.id}`, cx.signal) } catch (err) { if (err.name === 'AbortError') return; v = { error: err.message } }
  if (cx.state.how?.wait && cx.data.at?.job.id === j.id) cx.set({ how: v })
}

const idOf = (cx) => (/^\d+$/.test(cx.sub[0] ?? '') ? Number(cx.sub[0]) : null)

export default {
  css: true, every: 5000,
  async load(cx) {
    const id = idOf(cx)
    let one = null
    try { one = await get(`/jobs/${id}`, cx.signal) } catch (err) { if (err.status !== 404) throw err }
    // kept while the page is open: from then on they count as seen
    if (one?.job.missed) cx.state.missed ??= one.runs.slice(1).filter((r) => r.fresh && r.state === 'ready').slice(0, one.job.missed).map((r) => r.id)
    if ((one?.job.run?.fresh || one?.job.missed) && !document.hidden) void post(`/jobs/${id}/seen`).then(() => refresh(), () => {})
    return { id, at: one }
  },
  turn(cx) {
    Object.assign(cx.state, { missed: null, run: null, how: null, said: false, fix: false, fx: '', files: [], edit: undefined })
    cx.el.scrollTop = 0
    void cx.reload()
  },
  view(cx) {
    const d = cx.data, id = idOf(cx), one = d.id === id ? d.at : null
    return html`<div class="mainx jbp j1" key="one"><div><h1 class="vh">One job</h1><a class="tx jbk" href=${cx.href('work')}>${icon('back', 18)}Work</a></div><section class="jpp" aria-label="The job">${one ? html`${paper(cx, one)}${missed(cx, one)}${under(cx, one)}` : d.id === id ? html`<div class="none"><h2>This job is not there any more</h2><p>It was taken off the list.</p></div>` : html`<div class="sk" style="height:220px;margin-top:52px"></div>`}</section></div>`
  },
}
