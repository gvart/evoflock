// The form for a new job on the page Work: what should be done, who does it, and when. For one, for several who each do it
// on their own, or for a team, which makes it a project (projects.js).
import { has as feature } from '../lib/features.js'
import { post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, nameOf, stateOf } from '../lib/house.js'
import { often } from '../lib/often.js'
import { ask, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { able, and, carry, change, chips, clip, dayOptions, daysSay, EACH, halts, KINDS_OF, limitPicks, nameIn, paidBy, rhythmPicks, timeField, zoneHere } from './jobs-parts.js'

// ---- the new job: kept while the app is open, so that a look at another page loses nothing
const D = { q: '', /** who does it was chosen by the address */ came: false, who: null, each: [], cannot: [], when: 'now', days: EACH, time: '07:30', files: [], fit: null, team: null, teamOwn: null, lead: null, most: 4, mostWeek: 0.1, mostHours: 10, show: 'each', rhythm: { days: ['mon', 'tue', 'wed', 'thu', 'fri'], time: '09:00', report: 'mon' } }
const TEAM = 'team', FIT = 'fit', SEVERAL = 'several'
/** In the place of one agent every job is for that one. */
let only = null
/** Whom it goes to: what was chosen, or the only one there is, or whoever fits best. */
function who() {
  const l = able()
  if (only !== null) return only
  if ((D.who === TEAM || D.who === SEVERAL) && l.length > 1) return D.who
  if (l.length === 1) return l[0].id
  return l.some((c) => String(c.id) === String(D.who)) ? Number(D.who) : FIT
}
/** What goes on without an end is looked after by one that stays, alone or in charge of a team. */
const canStay = () => { const w = who(); return feature('auto') && w !== SEVERAL && !byId(w)?.onTask }
const endless = () => D.when === 'endless' && canStay()
/** 'now' where what was chosen does not go with whom it goes to. */
const whenNow = () => (D.when === 'endless' && !canStay() ? 'now' : D.when)
const REST = { label: 'Goes on, without an end', value: 'endless' }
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
/** Whether the box asks for more than one line: who is in the team. Then it stands at the top of the page, as at its foot it would lie over everything. */
export const spreads = () => [TEAM, SEVERAL].includes(who())
const choose = (cx, w) => {
  const was = spreads()
  D.who = w; if (w === TEAM) D.teamOwn = D.lead = null
  cx.draw(); fits(cx)
  // it went from the foot to the top, or back: the page and the words go along
  if (was !== spreads() && cx.sub[0] !== 'new') { if (spreads()) cx.el.scrollTop = 0; cx.el.querySelector('#jq')?.focus({ preventScroll: true }) }
}

function whoPick(cx) {
  const l = able()
  return l.length < 2 || only !== null ? '' : pick({ value: who(), label: 'Who does it', options: [{ value: FIT, label: 'Whoever fits best' }, ...(feature('team') ? [{ value: TEAM, label: 'A team, together' }] : []), { value: SEVERAL, label: 'Several, each on its own' }, ...l.map((c) => ({ value: c.id, label: nameOf(c) }))], onchange: (v) => choose(cx, [FIT, TEAM, SEVERAL].includes(v) ? v : Number(v)) })
}
/** Those who are taken in, to press; with many here, only them, and a list for one more. */
function crew(label, ids, flip, l = able()) {
  const shown = l.length > 12 ? l.filter((c) => ids.includes(c.id)) : l, rest = l.filter((c) => !shown.includes(c))
  return html`<div class="who" role="group" aria-label=${label}>${shown.map((c) => html`<button type="button" key=${c.id} aria-pressed=${String(ids.includes(c.id))} onclick=${() => flip(c.id)}>${creature(c, 30, { awake: ids.includes(c.id) })}<span class="el">${nameOf(c)}</span></button>`)}${rest.length ? pick({ value: null, label: ids.length ? 'One more' : 'Choose one', options: rest.map((c) => ({ value: c.id, label: nameOf(c) })), onchange: (v) => flip(Number(v)) }) : ''}</div>`
}
const flipped = (l, id) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id])
const dayWords = (days) => daysSay(days).replace(/^[EOA]/, (x) => x.toLowerCase())
/** The words say that it comes back, but it is given for now: one press makes it so. */
function comesBack(cx) {
  const o = D.when === 'now' && feature('auto') ? often(D.q) : null
  return o ? html`<button type="button" class="btn xs" onclick=${() => { Object.assign(D, { when: 'again', ...o }); cx.draw(); cx.el.querySelector('#jq')?.focus() }}>Do it ${dayWords(o.days)} at ${o.time}</button>` : ''
}
function hint() {
  const w = who(), c = byId(w), n = nameOf(c)
  if (endless() && w !== TEAM) return !D.q.trim() ? 'Something to look after from now on, such as an app that stays healthy or a channel that grows.' : w === FIT && !D.fit?.id ? D.fit?.error ?? '' : `${w === FIT ? nameIn(D.fit) : n} looks at it first and writes down what it would try. Nothing begins before you have seen that list.`
  if (w === TEAM) return D.q.trim() ? '' : 'Something too large for one: they share the work, and you see the plan before anything starts.'
  if (w === SEVERAL) return ''
  if (!D.q.trim()) return 'Something to find, write, sort, plan or watch.'
  // one whose program has stopped begins nothing by itself
  if (w === FIT) return D.fit?.error ?? (D.fit ? `${nameIn(D.fit)} would take it. ${halts(byId(D.fit.id)) ? 'Its program does not run, so it begins once that is started again.' : D.fit.why.text}` : '')
  if (halts(c)) return `The program of ${n} does not run, so it begins once that is started again.`
  if (stateOf(c).is === 'paused') return `${n} is on pause, so it begins when the pause is over.`
  if (c.onTask) return !c.onTask.ready ? `${n} still gets ready, and begins right after.` : D.when === 'now' ? `${n} comes for it, and is gone when it is done.` : `${n} comes for it each time, and is gone when it is done.`
  return D.when === 'now' ? `${n} ${c.awake ? 'is awake and begins soon' : 'wakes up for it'}. In its hours for sleep it waits.` : D.when === 'tonight' ? `${n} begins at 20:00.` : `${n} does it ${dayWords(D.days)} at ${D.time}.`
}
/** More than this many at once are asked about first: each does the whole job, and each costs. */
const MANY = 5
async function give(cx) {
  const text = D.q.trim(), w = who(), several = w === SEVERAL, ids = several ? eachIds() : []
  if (!text || (several && !ids.length)) return
  if (w === TEAM) return plan(cx)
  if (endless()) return stay(cx)
  if (ids.length > MANY && !await ask({ title: `Give it to ${ids.length} agents?`, text: `Each of them does all of it, so it costs about ${ids.length} times as much as one.`, yes: `Give it to ${ids.length}`, no: 'Not yet' })) return
  const body = { text, who: several ? ids : w, zone: zoneHere(), ...(D.files.length ? { files: D.files.map((f) => f.id) } : {}), ...(D.when === 'again' ? { repeat: { days: D.days.split(','), time: D.time, zone: zoneHere() } } : { when: whenNow() }) }
  const r = await change(cx, (b) => post('/jobs', b), { body, words: ({ job, jobs }) => (jobs ? `${and(jobs.slice(0, 3).map((x) => nameIn(x.who)).concat(jobs.length > 3 ? [`${jobs.length - 3} more`] : []))} ${jobs.length > 1 ? 'have' : 'has'} it.` : `${nameIn(job.who)} has it.`) })
  if (!r) return
  Object.assign(D, { q: '', files: [], fit: null, when: 'now', ...(several ? { who: null, each: [], cannot: [] } : {}) })
  cx.set({ which: 'all' })
  cx.el.querySelector('#jq')?.focus()
  // back does not lead to the form as it was filled in
  if (cx.sub[0] === 'new') location.replace(cx.href('work'))
}

const goesOn = () => ({ endless: true, rhythm: { ...D.rhythm, zone: zoneHere() } })
/** A project without an end, for one agent. */
async function stay(cx) {
  const w = who(), one = w === FIT ? D.fit?.id : w
  if (!one) return
  const r = await change(cx, (b) => post('/team-projects', b), { body: { about: D.q.trim(), ...(D.files.length ? { files: D.files.map((f) => f.id) } : {}), team: [one], lead: one, most: D.most, mostWeek: D.mostWeek, mostHours: D.mostHours, ...goesOn() } })
  if (!r) return
  Object.assign(D, { q: '', files: [], fit: null, when: 'now' })
  cx.go('projects', { sub: r.project.id })
}
const uses = (cx, ids) => html`<label>${endless() ? 'May use each week' : 'May use'} ${limitPicks(paidBy(ids), (k) => D[KINDS_OF[k]], () => 0, (k, v) => { D[KINDS_OF[k]] = v; cx.draw() })}</label>`
const rhythm = (cx) => rhythmPicks(D.rhythm, (o) => { Object.assign(D.rhythm, o); cx.draw() })

// ---- several, each on its own
const eachIds = () => { const l = able(); return D.each.filter((id) => l.some((c) => c.id === id)) }
function eachBox(cx) {
  const ids = eachIds(), n = ids.length
  return html`<section class="jtb"><h2>Who gets it</h2><p class="sm">${n ? `Each does all of it on its own, so you get ${n === 1 ? 'one result' : `${n} results to compare`}.` : 'Each does all of it on its own. Press those who get it.'}</p>${D.cannot.length ? html`<p class="sm">${and(D.cannot)} can’t take a job: ${D.cannot.length > 1 ? 'they live on their own or on another computer.' : 'it lives on its own or on another computer.'}</p>` : ''}
${crew('Who gets it', ids, (id) => { D.each = flipped(ids, id); cx.draw() })}${n > 1 && feature('team') ? html`<div class="tg"><button type="button" class="tx" onclick=${() => { Object.assign(D, { who: TEAM, teamOwn: ids, lead: null }); cx.draw(); fits(cx) }}>Make them a team instead</button></div>` : ''}</section>`
}

// ---- a team: who is in it, and who makes the plan
/** Who comes only for a task is in no team: whoever leads can call it. */
const inTeam = () => able().filter((c) => !c.onTask)
const teamIds = () => { const ok = inTeam(); return (D.teamOwn ?? D.team?.team.map((x) => x.id) ?? []).filter((id) => ok.some((c) => c.id === id)) }
const leadId = () => { const t = teamIds(); return D.lead === 'you' ? 'you' : t.includes(D.lead) ? D.lead : t.includes(D.team?.lead) ? D.team.lead : t[0] ?? null }
async function plan(cx) {
  const team = teamIds(), lead = leadId()
  if (!team.length) return
  const r = await change(cx, (b) => post('/team-projects', b), { body: { about: D.q.trim(), ...(D.files.length ? { files: D.files.map((f) => f.id) } : {}), team, lead: lead === 'you' ? null : lead, most: D.most, mostWeek: D.mostWeek, mostHours: D.mostHours, show: D.show, ...(endless() && lead !== 'you' ? goesOn() : {}) } })
  if (!r) return
  // the next job is a job again, and not by itself one more project
  Object.assign(D, { q: '', files: [], who: null, when: 'now', team: null, teamOwn: null, lead: null })
  cx.go('projects', { sub: r.project.id })
}
function teamBox(cx) {
  const ids = teamIds(), lead = leadId()
  if (!D.team && !D.teamOwn) return html`<p class="sm" role="status">Looking who fits…</p>`
  const boss = lead === 'you' ? null : byId(lead), stays = endless() && !!boss
  return html`<section class="jtb"><h2>Who works on it</h2><p class="sm">These fit best. Press one to take it in or leave it out.</p>
${crew('The team', ids, (id) => { D.teamOwn = flipped(ids, id); cx.draw() }, inTeam())}
<div class="tg jst"><label>In charge ${pick({ value: lead, label: 'In charge', options: [...ids.map((id) => ({ value: id, label: nameOf(byId(id)) })), { value: 'you', label: 'You' }], onchange: (v) => { D.lead = v === 'you' ? v : Number(v); cx.draw() } })}</label>${feature('auto') && boss ? html`<label>Goes on ${pick({ value: stays ? 'endless' : 'done', label: 'Goes on', options: [{ value: 'done', label: 'until it is done' }, { value: 'endless', label: 'without an end' }], onchange: (v) => { Object.assign(D, v === 'endless' ? { when: v, show: 'end' } : { when: 'now', show: 'each' }); cx.draw() } })}</label>` : ''}${stays ? rhythm(cx) : ''}${uses(cx, ids)}<label>Shows you ${pick({ value: D.show, label: 'Shows you', options: [{ value: 'each', label: 'every finished step' }, { value: 'end', label: stays ? 'the weekly report' : 'only the end' }], onchange: (v) => { D.show = v; cx.draw() } })}</label></div>
<div class="tg jgo"><p>${!ids.length ? 'Take in at least one.' : stays ? `${nameOf(boss)} looks at it first and writes down what the team would try. Nothing begins before you have seen that list.` : boss ? `${nameOf(boss)} wakes up and makes the plan: who does what, and in which order. Nothing else starts before you have seen it.` : 'You write the steps yourself, and start it when you are ready.'}</p><button type="button" class="btn pri big" data-tip="Ctrl Enter" ?disabled=${!ids.length} onclick=${() => plan(cx)}>${stays ? 'Begin' : boss ? 'Make the plan' : 'Write the plan'}</button></div></section>`
}
const EXAMPLES = { one: ['Find a train to Hamburg on Friday', 'Shorten this text to one page', 'Every morning: what is new about my subject?'], team: ['A small book about the birds on my balcony', 'A website for my café', 'A party for 20 people'] }
/** What is asked, by whom and when. `bare`: there is no work yet, so examples stand under it. */
export function form(cx, bare, who_ = null) {
  only = who_
  const open = !!cx.state.asks || !!D.q.trim(), says = only === null ? 'What should be done?' : `What should ${nameOf(byId(only))} do?`
  const w = who(), team = w === TEAM, several = w === SEVERAL, has = !!D.q.trim(), n = several ? eachIds().length : 1
  return html`<div class=${`jnw${open ? ' open' : ''}`} onfocusin=${() => { if (!cx.state.asks) cx.set({ asks: true }) }}><form class="jbw" onsubmit=${(e) => { e.preventDefault(); void give(cx) }}><label class="vh" for="jq">${says}</label><textarea id="jq" rows="1" maxlength=${team ? 2000 : 4000} placeholder=${says} value=${D.q} oninput=${(_e, t) => { D.q = t.value; cx.draw(); fits(cx) }} onkeydown=${(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void give(cx) } }}></textarea>
<div class="jbb">${clip(D.files, cx.draw)}${whoPick(cx)}${team ? '' : html`${pick({ value: whenNow(), label: 'When', options: [{ value: 'now', label: 'Now' }, { value: 'tonight', label: 'Tonight' }, ...(feature('auto') ? [{ value: 'again', label: 'Again and again' }, ...(canStay() ? [REST] : []), { value: 'event', label: 'When something happens' }] : [])], onchange: (v) => { if (v === 'event') { Object.assign(carry, { text: D.q, who: several ? null : w }); D.q = ''; return cx.go('starts', { sub: 'new' }) } D.when = v; cx.draw() } })}<button type="submit" class="btn pri jgv" data-tip="Ctrl Enter" ?disabled=${!has || !n || (D.when === 'again' && !D.time) || (endless() && w === FIT && !D.fit?.id)}>${endless() ? 'Begin' : 'Give it'}${several && n > 1 ? ` to ${n}` : ''}</button>`}</div>${chips(D.files, cx.draw)}</form>
<div class="tg jhn">${!team && endless() ? html`<div class="tg jst">${rhythm(cx)}${uses(cx, [w === FIT ? D.fit?.id : w])}</div>` : ''}${!team && D.when === 'again' ? html`${pick({ value: D.days, label: 'On which days', options: dayOptions(D.days), onchange: (v) => { D.days = v; cx.draw() } })}<label class="vh" for="jt">At what time</label>${timeField({ id: 'jt', value: D.time, onchange: (v) => { D.time = v; cx.draw() } })}` : ''}${team ? '' : comesBack(cx)}<p role="status">${hint()}</p></div>
${!has && (team || bare) ? html`<div class="xpre" role="group" aria-label="Examples">${EXAMPLES[team ? 'team' : 'one'].map((t) => html`<button type="button" onclick=${() => { D.q = t; cx.draw(); fits(cx); cx.el.querySelector('#jq')?.focus() }}>${t}</button>`)}</div>` : ''}${several ? eachBox(cx) : team && has ? teamBox(cx) : ''}</div>`
}
/** #/work/new/2, #/work/new/2,5,7, /team and /fit come with somebody chosen, and what follows is what should be done. */
export function chosen(cx) {
  // the address chose who does it, and one went on without writing a word: the next job is asked for as ever
  if (D.came && !(cx.sub[0] === 'new' && cx.sub[1]) && !D.q.trim() && !D.files.length) Object.assign(D, { who: null, team: null, teamOwn: null, lead: null })
  D.came = cx.sub[0] === 'new' && !!cx.sub[1]
  if (!D.came) return
  const ids = cx.sub[1].split(',').map(Number)
  D.cannot = []
  if (cx.sub[2]) D.q = cx.sub[2].slice(0, 4000)
  if ([TEAM, FIT].includes(cx.sub[1])) D.who = cx.sub[1]
  else if (ids.length === 1) D.who = ids[0]
  else {
    const l = able()
    Object.assign(D, { who: SEVERAL, each: ids.filter((id) => l.some((c) => c.id === id)), cannot: ids.filter((id) => !l.some((c) => c.id === id)).map((id) => nameOf(byId(id))).filter(Boolean) })
  }
  fits(cx)
}
