// Jobs: say what you need, choose who does it, and find the result here. A job for a team is a project: pages/projects.js.
import { del, get, patch, post } from '../lib/api.js'
import { byId, house, nameOf, refresh, stateOf } from '../lib/house.js'
import { creature } from '../lib/creature.js'
import { menuFor } from '../lib/menu.js'
import { usd } from '../lib/jar.js'
import { when } from '../lib/time.js'
import { ask, icon, isPhone, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { able, and, carry, change, chips, clip, copy, face, files, keep, nameIn, short, soon, SPARK, timeField, zoneHere } from './jobs-parts.js'

// ---- the new job: kept while the app is open, so that a look at another page loses nothing
const D = { q: '', who: null, when: 'now', days: 'mon,tue,wed,thu,fri,sat,sun', time: '07:30', files: [], fit: null, team: null, teamOwn: null, lead: null, most: '4', show: 'each' }
const EACH = 'mon,tue,wed,thu,fri,sat,sun', WORK = 'mon,tue,wed,thu,fri', END = 'sat,sun'
const DAY_NAMES = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' }
const daysSay = (key) => (key === EACH ? 'Every day' : key === WORK ? 'On workdays' : key === END ? 'At weekends' : key.includes(',') ? `On ${and(key.split(',').map((d) => DAY_NAMES[d].slice(0, 3)))}` : `Every ${DAY_NAMES[key]}`)
const dayOptions = (now) => [...new Set([EACH, WORK, END, ...Object.keys(DAY_NAMES), now])].map((value) => ({ value, label: daysSay(value) }))
const repeatSays = (r) => `${daysSay(r.days.join())} at ${r.time}${r.zone === zoneHere() ? '' : ` (${r.zone.split('/').pop().replace(/_/g, ' ')})`}`
const TEAM = 'team', FIT = 'fit'
const MOST = ['2', '4', '10', '20', '50', '']
export const mostOptions = (now = null, over = 0) => [...new Set([...MOST, ...(now === null ? [] : [String(now)])])].filter((v) => v === '' || Number(v) > over).sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a - b)).map((value) => ({ value, label: value ? `up to $${value}` : 'as much as it takes' }))

/** Whom it goes to: what was chosen, or the only one there is, or whoever fits best. */
function who() {
  const l = able()
  if (D.who === TEAM && l.length > 1) return TEAM
  if (l.length === 1) return l[0].id
  return l.some((c) => String(c.id) === String(D.who)) ? Number(D.who) : FIT
}
let asked = 0, timer = 0
/** Asks whom the words fit, a moment after the last letter. It costs nothing: no model is asked. */
function fits(cx) {
  clearTimeout(timer)
  const n = ++asked, w = who(), text = D.q.trim()
  if (!text || (w !== FIT && w !== TEAM)) return
  timer = setTimeout(async () => {
    try {
      const { fit } = await post(w === TEAM ? '/team-projects/fit' : '/jobs/fit', { text })
      if (n !== asked) return
      if (w === TEAM) D.team = fit; else D.fit = fit
    } catch (err) { if (n !== asked || err.status === 401) return; if (w === TEAM) D.team = null; else D.fit = { error: err.message } }
    cx.draw()
  }, 450)
}
const choose = (cx, w) => { D.who = w; if (w === TEAM) D.teamOwn = D.lead = null; cx.draw(); fits(cx) }

function whoRow(cx) {
  const l = able(), w = who(), many = l.length > 5, first = many ? [...l.filter((c) => c.id === w), ...l.filter((c) => c.id !== w)].slice(0, 4) : l, rest = l.filter((c) => !first.includes(c))
  if (l.length < 2) return ''
  const chip = (k, name, pic) => html`<button type="button" key=${k} aria-pressed=${String(w === k)} onclick=${() => choose(cx, k)}>${pic}<span class="el">${name}</span></button>`
  return html`<div class="who" role="group" aria-label="Who does it">${chip(FIT, 'Whoever fits best', html`<span class="wic">${icon(SPARK)}</span>`)}${first.map((c) => chip(c.id, nameOf(c), creature(c, 30, { awake: true })))}${rest.length ? pick({ value: null, label: 'Somebody else', options: rest.map((c) => ({ value: c.id, label: nameOf(c) })), onchange: (v) => choose(cx, Number(v)) }) : ''}${chip(TEAM, 'A team', html`<span class="wtm">${l.slice(0, 3).map((c) => creature(c, 24, { awake: true }))}</span>`)}</div>`
}
function hint() {
  const w = who(), c = byId(w), n = nameOf(c)
  if (w === TEAM) return D.q.trim() ? '' : 'Something too large for one: they share the work, and you see the plan before anything starts.'
  if (!D.q.trim()) return 'Something to find, write, sort, plan or watch.'
  if (w === FIT) return D.fit?.error ?? (D.fit ? `${nameIn(D.fit)} would take it. ${D.fit.why.text}` : '')
  if (stateOf(c).is === 'paused') return `${n} is on pause, so it begins when the pause is over.`
  return D.when === 'now' ? `${n} ${c.awake ? 'is awake and begins soon' : 'wakes up for it'}. In its hours for sleep it waits.` : D.when === 'tonight' ? `${n} begins at 20:00.` : `${n} does it ${daysSay(D.days).replace(/^[EOA]/, (x) => x.toLowerCase())} at ${D.time}.`
}
async function give(cx) {
  const text = D.q.trim(), w = who()
  if (!text) return
  if (w === TEAM) return plan(cx)
  const body = { text, who: w, zone: zoneHere(), ...(D.files.length ? { files: D.files.map((f) => f.id) } : {}), ...(D.when === 'again' ? { repeat: { days: D.days.split(','), time: D.time, zone: zoneHere() } } : { when: D.when }) }
  const r = await change(cx, (b) => post('/jobs', b), { body, words: ({ job }) => `${nameIn(job.who)} has it.` })
  if (!r) return
  Object.assign(D, { q: '', files: [], fit: null, when: 'now' }); cx.state.focus = true
  cx.go('jobs', { sub: r.job.id })
}

// ---- a team: who is in it, and who makes the plan
const teamIds = () => D.teamOwn ?? D.team?.team.map((x) => x.id) ?? []
const leadId = () => { const t = teamIds(); return D.lead === 'you' ? 'you' : t.includes(D.lead) ? D.lead : t.includes(D.team?.lead) ? D.team.lead : t[0] ?? null }
async function plan(cx) {
  const team = teamIds(), lead = leadId()
  if (!team.length) return
  const r = await change(cx, (b) => post('/team-projects', b), { body: { about: D.q.trim(), ...(D.files.length ? { files: D.files.map((f) => f.id) } : {}), team, lead: lead === 'you' ? null : lead, most: D.most ? Number(D.most) : null, show: D.show } })
  if (!r) return
  Object.assign(D, { q: '', files: [], team: null, teamOwn: null, lead: null })
  cx.go('projects', { sub: r.project.id })
}
function teamBox(cx) {
  const ids = teamIds(), lead = leadId(), l = able(), shown = l.length > 12 ? l.filter((c) => ids.includes(c.id)) : l, rest = l.filter((c) => !shown.includes(c))
  if (!D.team && !D.teamOwn) return html`<p class="sm" role="status">Looking who fits…</p>`
  const flip = (id) => { D.teamOwn = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]; cx.draw() }
  const boss = lead === 'you' ? null : byId(lead)
  return html`<section class="jtb"><h2>Who works on it</h2><p class="sm">These fit best. Press one to take it in or leave it out.</p>
<div class="who" role="group" aria-label="The team">${shown.map((c) => html`<button type="button" key=${c.id} aria-pressed=${String(ids.includes(c.id))} onclick=${() => flip(c.id)}>${creature(c, 30, { awake: ids.includes(c.id) })}<span class="el">${nameOf(c)}</span></button>`)}${rest.length ? pick({ value: null, label: 'One more', options: rest.map((c) => ({ value: c.id, label: nameOf(c) })), onchange: (v) => flip(Number(v)) }) : ''}</div>
<div class="tg jst"><label>In charge ${pick({ value: lead, label: 'In charge', options: [...ids.map((id) => ({ value: id, label: nameOf(byId(id)) })), { value: 'you', label: 'You' }], onchange: (v) => { D.lead = v === 'you' ? v : Number(v); cx.draw() } })}</label><label>May use ${pick({ value: D.most, label: 'May use', options: mostOptions(), onchange: (v) => { D.most = v; cx.draw() } })}</label><label>Shows you ${pick({ value: D.show, label: 'Shows you', options: [{ value: 'each', label: 'every finished step' }, { value: 'end', label: 'only the end' }], onchange: (v) => { D.show = v; cx.draw() } })}</label></div>
<div class="tg jgo"><p>${!ids.length ? 'Take in at least one.' : boss ? `${nameOf(boss)} wakes up and makes the plan: who does what, and in which order. Nothing else starts before you have seen it.` : 'You write the steps yourself, and start it when you are ready.'}</p><button type="button" class="btn pri big" ?disabled=${!ids.length} onclick=${() => plan(cx)}>${boss ? 'Make the plan' : 'Write the plan'}</button></div></section>`
}
const EXAMPLES = { one: ['Find a train to Hamburg on Friday', 'Shorten this text to one page', 'Every morning: what is new about my subject?'], team: ['A small book about the birds on my balcony', 'A website for my café', 'A party for 20 people'] }
function form(cx) {
  const w = who(), team = w === TEAM, has = !!D.q.trim(), bare = !has && (team || !cx.data.jobs.length)
  return html`<div class="jnw"><form class="jbw" onsubmit=${(e) => { e.preventDefault(); void give(cx) }}><label class="vh" for="jq">What should be done?</label><textarea id="jq" maxlength=${team ? 2000 : 4000} placeholder="What should be done? For example: find a train to Hamburg on Friday" value=${D.q} oninput=${(_e, t) => { D.q = t.value; cx.draw(); fits(cx) }} onkeydown=${(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void give(cx) } }}></textarea>${chips(D.files, cx.draw)}
<div class="jbb">${whoRow(cx)}${clip(D.files, cx.draw)}${team ? '' : html`${pick({ value: D.when, label: 'When', options: [{ value: 'now', label: 'Now' }, { value: 'tonight', label: 'Tonight' }, { value: 'again', label: 'Again and again' }, { value: 'event', label: 'When something happens' }], onchange: (v) => { if (v === 'event') { Object.assign(carry, { text: D.q, who: w }); D.q = ''; return cx.go('starts', { sub: 'new' }) } D.when = v; cx.draw() } })}<button type="submit" class="btn pri jgv" ?disabled=${!has || (D.when === 'again' && !D.time)}>Give it</button>`}</div></form>
<div class="tg jhn">${!team && D.when === 'again' ? html`${pick({ value: D.days, label: 'On which days', options: dayOptions(D.days), onchange: (v) => { D.days = v; cx.draw() } })}<label class="vh" for="jt">At what time</label>${timeField({ id: 'jt', value: D.time, onchange: (v) => { D.time = v; cx.draw() } })}` : ''}<p role="status">${hint()}</p></div>
${bare ? html`<div class="xpre" role="group" aria-label="Examples">${EXAMPLES[team ? 'team' : 'one'].map((t) => html`<button type="button" onclick=${() => { D.q = t; cx.draw(); fits(cx); cx.el.querySelector('#jq')?.focus() }}>${t}</button>`)}</div>` : ''}</div>`
}

// ---- the list: jobs of one creature, and projects of a team, by what they need
const GROUPS = [['needs', 'Needs you'], ['ready', 'Ready for you'], ['working', 'Working'], ['repeating', 'Again and again'], ['done', 'Done']]
const SOME_DONE = 8
const groupOf = (j) => (j.group === 'needs' ? 'needs' : j.state === 'ready' ? 'ready' : j.group)
/** One line on how it stands, and its weight: q needs you, w quiet, '' good news. */
function stands(j) {
  const r = j.run
  if (j.group === 'needs') return ['q', { asks: `Asks you: ${short(r?.question?.text, 60)}`, cannot: 'Can’t do it', gone: 'Nobody does it any more' }[j.state] ?? 'Nothing came of it for a day']
  if (j.state === 'ready') return ['', `Ready since ${when(r.since)}`]
  if (j.repeat && !['given', 'working'].includes(j.state)) return ['w', j.series === 'paused' ? 'Paused' : j.series === 'stopped' ? 'Stopped' : repeatSays(j.repeat)]
  if (j.state === 'later') return ['w', `Begins ${soon(j.nextAt)}`]
  if (j.state === 'given') return ['w', r.asked && !r.takenAt ? 'Does it again' : 'On its list']
  if (j.state === 'working') return ['w', r.progress ? [r.progress.of ? `${r.progress.done} of ${r.progress.of}` : r.progress.done, r.progress.text].filter((x) => x || x === 0).join(' ') : 'Working on it']
  return ['w', j.state === 'back' ? 'Taken back' : `Done ${when(r?.endedAt ?? j.createdAt)}`]
}
function projectGroup(p, waiting) { return ['done', 'ended'].includes(p.state) ? 'done' : p.state === 'planned' || waiting.some((w) => w.project === p.id) ? 'needs' : 'working' }
export const projectSays = (p, waiting = []) => (p.state === 'planning' ? 'A team, the plan is being made' : p.state === 'planned' ? (p.of ? 'A team, the plan waits for you' : 'A team without steps yet') : p.state === 'done' ? 'A team, done' : p.state === 'ended' ? 'A team, ended early' : `A team, ${waiting.some((w) => w.project === p.id) ? 'waits for you, ' : p.state === 'paused' ? 'on pause, ' : ''}${p.done} of ${p.of} steps done`)
export const trio = (team) => html`<span class="tri3" aria-hidden="true">${team.slice(0, 3).map((x, i) => html`<span>${face(x, i ? 28 : 30, { awake: true })}</span>`)}</span>`
/** What the page lists: [{key, group, at, job | project}] */
function rows(d) {
  const w = d.projects?.waiting ?? []
  return [...d.jobs.map((j) => ({ group: groupOf(j), at: j.run?.since ?? j.createdAt, job: j })), ...(d.projects?.projects ?? []).map((p) => ({ group: projectGroup(p, w), at: p.endedAt ?? p.startedAt ?? p.createdAt, project: p }))].sort((a, b) => b.at - a.at)
}
const firstJob = (d) => { const l = rows(d).filter((x) => x.job); for (const [g] of GROUPS) { const f = l.find((x) => x.group === g); if (f) return f.job.id } return null }
function card(cx, x, at) {
  if (x.project) { const p = x.project, w = cx.data.projects.waiting, needs = x.group === 'needs'; return html`<a class="jcd" key=${`p${p.id}`} href=${cx.href('projects', { sub: p.id })}>${trio(p.team)}<span><b class="cl">${p.name}</b><span class=${`st ${needs ? 'q' : 'w'}`}>${projectSays(p, w)}</span></span>${p.fresh ? html`<span class="nwd" role="img" aria-label="new"></span>` : icon('next', 18)}</a>` }
  const j = x.job, [k, words] = stands(j)
  return html`<a class="jcd" key=${`j${j.id}`} data-cx="job" data-id=${j.id} href=${cx.href('jobs', { sub: j.id })} aria-current=${j.id === at ? 'true' : null}>${face(j.who, 48, { awake: true, face: j.state === 'ready' ? 'happy' : 'awake' })}<span><b class="cl">${short(j.came?.title ?? j.text, 120)}</b><span class=${`st ${k}`}>${words}</span></span>${j.run?.fresh ? html`<span class="nwd" role="img" aria-label="new"></span>` : ''}</a>`
}
function list(cx, at) {
  const all = rows(cx.data)
  return html`<section class="jls" aria-label="All jobs">${GROUPS.map(([g, name]) => {
    const l = all.filter((x) => x.group === g), some = g === 'done' && !cx.state.all ? l.slice(0, SOME_DONE) : l
    return l.length ? html`<h2 class="lab" key=${`h${g}`}>${name}</h2><div key=${g}>${some.map((x) => card(cx, x, at))}</div>${some.length < l.length ? html`<button type="button" class="tx" key="all" onclick=${() => cx.set({ all: true })}>Show all ${l.length}</button>` : ''}` : ''
  })}</section>`
}

// ---- one job, on paper
const does = (cx, j, word, o = {}) => change(cx, (b) => post(`/jobs/${j.id}/${word}`, b), o)
const others = (j) => [...(able().length > 2 ? [{ value: FIT, label: 'Whoever fits best' }] : []), ...able().map((c) => ({ value: c.id, label: nameOf(c) }))]
const whoPick = (cx, j) => (able().length > 1 || !able().some((c) => c.id === j.who.id) ? pick({ value: able().some((c) => c.id === j.who.id) ? j.who.id : null, label: 'Who does it', options: others(j), onchange: (v) => change(cx, (b) => patch(`/jobs/${j.id}`, b), { body: { who: v === FIT ? v : Number(v) }, words: ({ job }) => `${nameIn(job.who)} has it now.` }) }) : '')
const plainText = (o) => [o.title, o.about, o.text, o.items.map((i) => `- ${[i.title, i.about, i.note].filter(Boolean).join(', ')}`).join('\n')].filter(Boolean).join('\n\n')
/** A field with a button, for an answer or for what should be different. */
function words(cx, { label, hold = '', go, send, open = true }) {
  const st = cx.state, list = st.files ??= []
  return html`<form class="jfx" key="fx" onsubmit=${async (e) => { e.preventDefault(); const text = (st.fx ?? '').trim(); if (!text) return; if (await send({ text, ...(list.length ? { files: list.map((f) => f.id) } : {}) })) cx.set({ fx: '', files: [], fix: false }) }}><label for="jf">${label}</label>${chips(list, cx.draw)}<div class="tg"><input id="jf" class="fd" maxlength="2000" placeholder=${hold} value=${st.fx ?? ''} oninput=${(_e, t) => cx.set({ fx: t.value })}>${clip(list, cx.draw)}<button type="submit" class="btn grn" ?disabled=${!(st.fx ?? '').trim()}>${go}</button>${open ? '' : html`<button type="button" class="btn" onclick=${() => cx.set({ fix: false })}>Never mind</button>`}</div></form>`
}
const undone = (cx, j, r, text) => html`<p class="jok" role="status"><span>${text}</span>${r.undo ? html`<button type="button" onclick=${() => does(cx, j, 'undo')}>Undo</button>` : ''}</p>`
function outcome(o, old) {
  return html`<div class=${old ? 'old' : ''} key="out">${o.text ? html`<div class="jtx" tabindex="0" role="region" aria-label="The text">${o.text}</div>` : ''}${o.items.length ? html`<ul class="jit">${o.items.map((i) => html`<li><span><b>${i.title}</b>${i.about ? html`<small>${i.about}</small>` : ''}</span>${i.note ? html`<b>${i.note}</b>` : ''}</li>`)}</ul>` : ''}${files(o.files)}</div>`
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
function paper(cx, d) {
  const j = d.job, S = cx.state, chosen = d.runs.find((x) => String(x.id) === String(S.run)), now = d.runs[0] ?? null, r = chosen ?? now, old = r !== now, n = nameIn(r?.who ?? j.who)
  const st = old ? r.state : j.state, res = r?.result, title = heading(j, r, st), mine = r?.turns.findLast((t) => t.by === 'you'), still = !old && r?.still
  const again = (o) => does(cx, j, 'again', { body: o }), answer = (o) => does(cx, j, 'answer', { body: o })
  const back = html`<button type="button" class="btn" onclick=${() => does(cx, j, 'take-back')}>Take it back</button>`
  const p = r?.progress, part = p?.of ? p.done / p.of : null
  return html`<div class="ppr" key=${`j${j.id}`}><span class="pk">${face(r?.who ?? j.who, 76, { awake: true, face: ['ready', 'good'].includes(st) ? 'happy' : 'awake' })}</span><h2>${title}</h2>
${title === j.text ? '' : html`<p class="by">You asked: “${j.text}”</p>`}${came(cx, j)}${['ready', 'good'].includes(st) && mine?.kind === 'change' ? html`<p class="by">Then you wanted: “${mine.text}”</p>` : ''}${files(j.files)}
${!old && ['given', 'working'].includes(st) && mine && ['answer', 'change'].includes(mine.kind) ? undone(cx, j, r, mine.kind === 'change' ? `${n} does it again. You asked: “${mine.text}”` : `You answered: “${mine.text}”`) : ''}
${st === 'later' && !j.repeat ? html`<p class="by">${n} begins ${soon(j.nextAt)}.</p>` : ''}
${still ? html`<p class="jwr">${icon('warn', 18)}Nothing came of it for a day. Give it to somebody else, or take it back.</p>` : ''}
${st === 'given' && !still && !(mine && mine.kind !== 'question') ? html`<p class="by">${n} has it on its list. You find the result here, and a dot at Jobs tells you when it’s there.</p>` : ''}
${st === 'working' && !still ? html`<div class="jpg">${part === null ? '' : html`<span class="tr" aria-hidden="true"><span style=${`width:${Math.round(part * 100)}%`}></span></span>`}<p>${p ? `${p.of ? `${p.done} of ${p.of}` : p.done ?? ''} ${p.text}`.trim() : `${n} is at it since ${when(r.takenAt ?? r.since)}.`}</p></div>` : ''}
${st === 'cannot' ? html`<p class="jwr">${icon('warn', 18)}${n} can’t do it: ${r.said}</p>` : ''}
${st === 'gone' ? html`<p class="jwr">${icon('warn', 18)}Whoever did it is not there any more. Give it to somebody else.</p>` : ''}
${st === 'back' ? undone(cx, j, r ?? { undo: true }, 'You took it back.') : ''}
${res && st !== 'back' ? html`${res.about ? html`<p class="by">${res.about}</p>` : ''}${outcome(res, !['ready', 'good'].includes(st))}` : ''}
${old ? '' : html`
${st === 'asks' ? html`${r.question.options.length ? html`<div class="tg jac">${r.question.options.map((o) => html`<button type="button" class="btn grn" onclick=${() => answer({ text: o })}>${o}</button>`)}</div>` : ''}${words(cx, { label: r.question.options.length ? 'Or in your own words' : 'Your answer', go: 'Answer', send: answer })}` : ''}
${st === 'cannot' ? words(cx, { label: 'What would help it?', go: 'Try again', send: answer }) : ''}
${st === 'ready' && !S.fix ? html`<div class="tg jac"><button type="button" class="btn grn" onclick=${() => does(cx, j, 'good')}>Good, thanks</button><button type="button" class="btn" onclick=${() => { cx.set({ fix: true }); cx.el.querySelector('#jf')?.focus() }}>Change something</button></div>` : ''}
${st === 'good' && !S.fix ? undone(cx, j, r, `Done. ${n} knows that you liked it.`) : ''}
${['ready', 'good'].includes(st) && S.fix ? words(cx, { label: 'What should be different?', hold: 'What should it do differently?', go: 'Do it again', send: again, open: false }) : ''}
${j.repeat ? html`<div class="tg jrep"><span class="lab">${j.series === 'on' && j.nextAt ? `Comes ${r ? 'again ' : ''}${soon(j.nextAt)}` : j.series === 'paused' ? 'On pause' : 'Stopped. It doesn’t come any more.'}</span>${j.series === 'stopped' ? html`<button type="button" class="btn" onclick=${() => does(cx, j, 'go')}>Start again</button>` : html`${pick({ value: j.repeat.days.join(), label: 'On which days', options: dayOptions(j.repeat.days.join()), onchange: (v) => change(cx, (b) => patch(`/jobs/${j.id}`, b), { body: { repeat: { days: v.split(',') } } }) })}<label class="vh" for="ht">At what time</label>${timeField({ id: 'ht', value: j.repeat.time, onchange: (v) => v !== j.repeat.time && change(cx, (b) => patch(`/jobs/${j.id}`, b), { body: { repeat: { time: v } } }) })}<button type="button" class="btn" onclick=${() => does(cx, j, j.series === 'paused' ? 'go' : 'pause')}>${j.series === 'paused' ? 'Go on' : 'Pause'}</button><button type="button" class="btn" onclick=${() => does(cx, j, 'stop')}>Stop it</button>`}</div>` : ''}
${['given', 'working', 'asks', 'cannot', 'gone', 'later'].includes(st) && !(j.repeat && !r) ? html`<div class="tg jac">${whoPick(cx, j)}${st === 'later' ? html`<button type="button" class="btn" onclick=${() => change(cx, (b) => patch(`/jobs/${j.id}`, b), { body: { when: 'now' } })}>Do it now</button>` : ''}${back}</div>` : j.repeat && j.series !== 'stopped' ? html`<div class="tg jac">${whoPick(cx, j)}</div>` : ''}`}</div>`
}
/** What it cost, as far as there is a price. Null: not known yet, so nothing is said. */
function cost(j, r) {
  const one = r?.cost, all = j.repeat && j.runs > 1 ? j.cost : null, part = 'on a plan or a free model, which has no price here'
  const say = (c) => (c.counted ? (c.usd ? usd(c.usd) : 'nothing yet') : c.usd ? `${usd(c.usd)}, and a part ran ${part}` : null)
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
${S.said && turns.length > 1 ? html`<section class="jhw" aria-label="What was said"><ul class="jsd">${turns.map((t) => html`<li><small>${t.by === 'you' ? '' : `${n} `}${KIND[t.kind]}, ${when(t.at)}</small>${t.result && t !== turns.findLast((x) => x.result) ? html`<details class="jvo"><summary>${t.result.title}</summary>${outcome(t.result, true)}</details>` : html`${t.result?.title ?? t.text}${files(t.files)}`}</li>`)}</ul></section>` : ''}`
}
async function how(cx, j, r) {
  if (cx.state.how) return cx.set({ how: null })
  cx.set({ how: { wait: true } })
  let v
  try { v = await get(`/jobs/${j.id}/how?run=${r.id}`, cx.signal) } catch (err) { if (err.name === 'AbortError') return; v = { error: err.message } }
  if (cx.state.how?.wait && cx.data.at?.job.id === j.id) cx.set({ how: v })
}
async function remove(cx, j) {
  if (!await ask({ title: 'Take it off the list?', text: 'Its results and files go with it. This can’t be undone.', yes: 'Take it off', no: 'Keep it', red: true })) return
  if (await change({ reload: async () => {} }, () => del(`/jobs/${j.id}`), { words: 'It is off the list.' })) cx.go('jobs')
  void cx.reload()
}

const idOf = (cx) => (/^\d+$/.test(cx.sub[0] ?? '') ? Number(cx.sub[0]) : null)
/** #/jobs/new/2 and #/jobs/new/team come with somebody chosen. */
function chosen(cx) { if (cx.sub[0] === 'new' && cx.sub[1]) { D.who = cx.sub[1] === TEAM ? TEAM : Number(cx.sub[1]); fits(cx) } }
const at = async (id, signal) => { try { return await get(`/jobs/${id}`, signal) } catch (err) { if (err.status === 404) return null; throw err } }

export default {
  css: true, every: 5000,
  async load(cx) {
    const id = idOf(cx), [l, projects, one] = await Promise.all([get('/jobs', cx.signal), get('/team-projects', cx.signal).catch((err) => { if (err.name === 'AbortError' || err.status === 401) throw err; return null }), id === null ? null : at(id, cx.signal)])
    const d = { ...l, projects, id, at: one }
    // a wide window shows the first one beside the list
    if (id === null && !isPhone()) { const f = firstJob(d); d.at = f === null ? null : await at(f, cx.signal) }
    if (d.at?.job.run?.fresh && !document.hidden) void post(`/jobs/${d.at.job.id}/seen`).then(() => refresh(), () => {})
    return d
  },
  enter(cx) {
    chosen(cx); cx.draw()
    menuFor('job', (e) => { const j = cx.data?.jobs?.find((x) => String(x.id) === e.dataset.id); return j && { title: short(j.text, 30), items: [{ icon: 'next', text: 'Open', key: 'o', do: () => cx.go('jobs', { sub: j.id }) }, { icon: 'talk', text: 'Talk about it', key: 't', do: () => cx.talkTo({ creature: j.who.id, about: short(j.text, 60) }) }, { icon: 'copy', text: 'Copy what you asked', key: 'c', do: () => copy(j.text) }, ...(j.group === 'done' ? ['-', { icon: 'trash', text: 'Take it off the list', bad: true, do: () => remove(cx, j) }] : [])] } })
    if (cx.sub[0] === 'new' && !isPhone()) cx.el.querySelector('#jq')?.focus()
  },
  turn(cx) {
    Object.assign(cx.state, { run: null, how: null, said: false, fix: false, fx: '', files: [], edit: undefined })
    chosen(cx)
    if (isPhone()) cx.el.scrollTop = 0
    void cx.reload()
  },
  drawn(cx) {
    // a job that was just given: the focus goes to it, as its form is empty now
    if (cx.state.focus && cx.data?.at?.job.id === idOf(cx)) { cx.state.focus = false; (cx.el.querySelector('.jcd[aria-current]') ?? cx.el.querySelector('.jbk'))?.focus({ preventScroll: true }) }
  },
  view(cx) {
    const d = cx.data, id = idOf(cx), one = d.at && (id === null || d.at.job.id === id) ? d.at : null, phone = isPhone(), alone = phone && id !== null
    if (!able().length && !d.jobs.length) return html`<div class="none"><h1>Jobs</h1><p>${house.creatures.some((c) => c.alive) ? 'Nobody here can take a job now.' : 'Nobody lives here yet who could take a job.'}</p><a class="btn pri" href=${cx.href('birth')}>Wake one</a></div>`
    const detail = one ? html`${paper(cx, one)}${under(cx, one)}` : id !== null && d.id === id ? html`<div class="none"><h2>This job is not there any more</h2><p>It was taken off the list.</p></div>` : id !== null ? html`<div class="sk" style="height:220px;margin-top:52px"></div>` : ''
    if (alone) return html`<div class="mainx jbp" key="one"><div><h1 class="vh">Jobs</h1><a class="tx jbk" href=${cx.href('jobs')}>${icon('back', 18)}All jobs</a></div><section class="jpp">${detail}</section></div>`
    const team = who() === TEAM && D.q.trim()
    return html`<div class="mainx jbp" key="all"><header class="hdx"><div><h1>Jobs</h1><p class="ss">Say what you need. You get the result here, not a conversation.</p></div><div class="tg"><a class="btn" href=${cx.href('starts')}>Automatic jobs</a>${d.projects?.projects.length ? html`<a class="btn" href=${cx.href('projects')}>Projects</a>` : ''}</div></header>${able().length ? form(cx) : ''}
${team ? teamBox(cx) : d.jobs.length || d.projects?.projects.length ? html`<div class="jgr">${list(cx, one?.job.id)}${phone ? '' : html`<section class="jpp" aria-label="The job">${detail}</section>`}</div>` : html`<div class="none"><h2>No jobs yet</h2><p>What you ask for stands here, with its result, until you take it off the list.</p></div>`}</div>`
  },
}
