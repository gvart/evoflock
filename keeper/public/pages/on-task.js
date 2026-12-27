// The first page of one that comes for a task: give it one, what it did so far, and how it starts each time.
import { of, post } from '../lib/api.js'
import { house, living, nameOf, refresh } from '../lib/house.js'
import { ago, date } from '../lib/time.js'
import { ask, did, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { change, chips, clip, zoneHere } from './jobs-parts.js'
import { thinksWith } from './model.js'
import { rowsOf } from './work-rows.js'

export const LIMITS = [[5, '5 minutes'], [15, '15 minutes'], [60, '1 hour']].map(([value, label]) => ({ value, label }))
/** Those who live here all the time, and those who come for a task. */
export const comes = (c) => !!c?.onTask
export const residents = () => living().filter((c) => !comes(c))
/** Who can come for a task: one with a room of its own on this computer that takes jobs. */
export const mayCome = (c) => !!c?.alive && !c.host && c.id !== 1 && c.mode !== 'alone' && !c.copy

/** `minutes`: the longest it may be at one task; null: it lives here from now on. */
export const letIt = (id, minutes, agents) => of(id).put('/creature/on-task', { minutes, ...(agents === undefined ? {} : { agents }) })
export const CALLERS = [{ value: 'agents', label: 'You and your agents' }, { value: 'me', label: 'Only you' }]
export async function letItCome(c) {
  const name = nameOf(c)
  if (!await ask({ title: `Let ${name} come only for tasks?`, text: `From then on ${name} starts when you or one of your agents give it a task, hands in the result and is gone again. It starts each time as it is now, and forgets what it saw in a task. You can let it live here again whenever you want.`, yes: 'Let it come for tasks', no: 'Not now' })) return false
  const ok = await did(() => letIt(c.id, 15, true), `${name} comes for tasks from now on.`)
  if (ok) await refresh()
  return ok
}
export async function letItLive(c) {
  const ok = await did(() => letIt(c.id, null), `${nameOf(c)} lives here now.`)
  if (ok) await refresh()
  return ok
}
/** The jobs of one, the newest first, as [{job, usd}]: what it cost, where that is known. */
export const tasksOf = (jobs, id) => (jobs ?? []).filter((j) => String(j.run?.who?.id ?? j.who?.id) === String(id))
/** "6 tasks, the last one 2 days ago" */
export function cameSo(jobs, id) {
  const l = tasksOf(jobs, id), n = l.reduce((s, j) => s + (j.runs ?? 0), 0), last = Math.max(0, ...l.map((j) => j.run?.since ?? 0))
  return n ? `${n === 1 ? 'One task' : `${n} tasks, the last one`} ${ago(last)}` : 'No task yet'
}

const D = new Map()
const draft = (id) => D.get(String(id)) ?? D.set(String(id), { q: '', files: [] }).get(String(id))
async function call(cx, me) {
  const d = draft(me.id), text = d.q.trim()
  if (!text) return cx.el.querySelector('#otq')?.focus()
  const r = await change(cx, (b) => post('/jobs', b), { body: { text, who: me.id, zone: zoneHere(), when: 'now', ...(d.files.length ? { files: d.files.map((f) => f.id) } : {}) }, words: `${nameOf(me)} has it.` })
  if (r) { D.delete(String(me.id)); cx.draw() }
}
const usd = (v) => (v >= 0.995 ? `$${v.toFixed(2)}` : v >= 0.01 ? `${Math.round(v * 100)} ${Math.round(v * 100) === 1 ? 'cent' : 'cents'}` : 'less than a cent')

function heading(me, s) {
  const name = nameOf(me)
  if (s.is === 'paused') return [`${name} is on pause`, 'It takes no task until you end the pause. What you give it waits.']
  if (!me.onTask.ready) return [`${name} gets ready`, 'It wakes up once and gets to know itself. That is how it will start each time. A task that you give it now waits for that.']
  if (me.onTask.here) return [`${name} is here for a task`, 'It hands in the result, and is gone again.']
  return [`${name} comes when you call it`, 'It starts when you give it a task, hands in the result and is gone again.']
}
/** `mine`: what waits for the person, as the first page shows it. */
export function taskHome(cx, me, s, needs = '') {
  const name = nameOf(me), d = cx.data ?? {}, f = draft(me.id), draw = () => cx.draw(), lock = house.now?.lock, model = thinksWith(d.mind, d.settings?.settings), [title, line] = heading(me, s)
  const all = tasksOf(d.jobs?.jobs, me.id), rows = rowsOf({ jobs: all }), shown = cx.state.all ? rows : rows.slice(0, 6), paid = all.filter((j) => typeof j.cost?.usd === 'number'), sum = paid.reduce((n, j) => n + j.cost.usd, 0), n = all.reduce((x, j) => x + (j.runs ?? 0), 0)
  const fact = (what, value, more = '') => html`<div class="otf"><dt>${what}</dt><dd><b>${value}</b>${more}</dd></div>`
  const set = async (minutes, agents) => { if (await did(() => letIt(me.id, minutes, agents), 'Saved.')) { await refresh(); cx.draw() } }
  const live = async () => { if (await letItLive(me)) cx.reload() }
  return html`<div class="ott"><section><h1>${title}</h1><p class="hsub">${line}</p>${s.is === 'paused' ? html`<div class="tg hbtn"><button type="button" class="btn pri" onclick=${() => did(() => of(me.id).post('/command', { do: 'resume' }), `${name} is off pause.`).then((ok) => ok && refresh()).then(() => cx.reload())}>End the pause</button></div>` : ''}
<form class="otb" onsubmit=${(e) => { e.preventDefault(); void call(cx, me) }}><label for="otq">What should ${name} do?</label><textarea id="otq" class="fd" maxlength="4000" placeholder="Is the price list right? Compare it with the invoices." value=${f.q} oninput=${(_e, el) => { f.q = el.value; cx.draw() }}></textarea>${chips(f.files, draw)}<div class="tg">${clip(f.files, draw)}<button type="submit" class="btn pri" ?disabled=${!f.q.trim()}>Call ${name}</button></div></form>${needs}
<h2 class="lab">${n ? `${n} ${n === 1 ? 'task' : 'tasks'} so far` : 'What it did'}</h2>${rows.length ? html`<ul class="otl">${shown.map((r) => html`<li key=${r.key}><a href=${cx.href(...r.to)}><span class="otw"><b class="el">${r.title}</b>${r.job.by ? html`<span class="sm">Called by ${r.job.by.name ?? 'an agent'}</span>` : ''}</span><span class=${`k-chip ${r.s === 'w' ? 'need' : r.s === 'd' ? 'ok' : r.s === 'p' ? '' : 'on'}`}>${r.how}</span><span class="sm">${r.when}</span></a></li>`)}</ul>${rows.length > shown.length ? html`<button type="button" class="tx" onclick=${() => cx.set({ all: true })}>Show all ${rows.length}</button>` : ''}` : html`<p class="hno">Nothing yet. Its results will stand here, also when it is gone.</p>`}</section>
<section class="ota" aria-labelledby="oth"><h2 class="lab" id="oth">How it starts</h2><dl>
${fact('The same each time', me.onTask.ready && lock ? `As it was on ${date(lock.at)}` : 'As it is once it is ready', html` <a class="tx" href=${cx.href('versions')}>Versions</a>`)}
${model ? fact('Thinks with', model, html` <a class="tx" href=${cx.href('model')}>Change</a>`) : ''}
<div class="otf"><dt>Stops at the latest after</dt><dd>${pick({ label: 'Stops at the latest after', value: me.onTask.minutes, options: LIMITS, onchange: (v) => set(Number(v)) })}</dd></div>
<div class="otf"><dt>Who may call it</dt><dd>${pick({ label: 'Who may call it', value: me.onTask.agents ? 'agents' : 'me', options: CALLERS, onchange: (v) => set(me.onTask.minutes, v === 'agents') })}</dd></div>
${paid.length ? fact('Cost so far', usd(sum), n > 1 ? html` <span class="sm">about ${usd(sum / n)} each time</span>` : '') : ''}</dl>
<p class="sm">${name} forgets each task when it is done, but the results stay here. To teach it something, let it live here for a while.</p><button type="button" class="btn" ?disabled=${me.onTask.ready && me.onTask.here} onclick=${live}>Let it live here</button></section></div>`
}
