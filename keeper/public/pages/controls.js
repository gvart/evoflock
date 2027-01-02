// Pausing one creature, when its long sleep starts, whether you may talk to it, and the end of its life.
import { get, of, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { house, nameOf, refresh, stateOf } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { clock, morning, when } from '../lib/time.js'
import { ask, did, pick, toggle } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'
import { overBox } from './home-caretaker.js'
import { countsOnIt } from '../lib/counts-on.js'
import { kindOf, slotsOf } from './day-paint.js'
import { letItCome, letItLive, mayCome } from './on-task.js'
import { quiet } from './team-parts.js'

const HOURS = [20, 21, 22, 23, 0, 1, 2, 3, 4].map((h) => ({ value: h, label: `${String(h).padStart(2, '0')}:00` }))
const long = (ms) => `${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' }).format(ms)}, ${clock(ms)}`

async function change(cx, fn, words) {
  if (cx.state.busy) return
  cx.set({ busy: true })
  if (await did(fn, words)) await Promise.all([refresh(), cx.reload()])
  cx.set({ busy: false })
}
const order = (cx, body, words) => change(cx, () => of(cx.id).post('/command', body), words)
const settings = (cx, set) => order(cx, { do: 'settings', set }, 'Saved. It counts from its next wake.')

function pause(cx, c, s) {
  const n = house.now, on = s.is === 'paused', until = n?.pause?.until ?? null, days = [['', 'I wake it'], [morning(1), 'tomorrow morning'], [morning(7), 'in a week'], [morning(14), 'in two weeks']]
  const same = days.find(([v]) => v === until), options = [...days, ...(until && !same ? [[until, long(until)]] : [])].map(([value, label]) => ({ value, label }))
  const line = on ? (until ? `It wakes on ${long(until)}.` : 'It sleeps until you wake it.') : c.onTask ? 'It takes a task when you give it one.' : c.onCall ? 'It is on call: it wakes when somebody writes to it.' : n?.nextWakeAt > Date.now() ? `It wakes again at ${when(n.nextWakeAt)}.` : 'It lives by its day.'
  return html`<section class="bx ctp">${creature(c, 64)}<div><h2 class="h2">${nameOf(c)} is ${s.word === 'rests' ? 'resting' : s.word === 'comes when called' ? 'gone until you call it' : s.word === 'gets ready' ? 'getting ready' : s.word}</h2><p>${line}</p></div><button type="button" class="btn pri" ?disabled=${cx.state.busy} onclick=${() => order(cx, { do: on ? 'resume' : 'pause' }, on ? `${nameOf(c)} is off pause.` : `${nameOf(c)} is on pause.`)}>${on ? 'End the pause' : 'Pause'}</button></section>
${on && !c.onTask ? html`<div class="ctu"><span>Until</span>${pick({ label: 'Until', value: until ?? '', options, disabled: cx.state.busy, onchange: (v) => order(cx, { do: 'pause', ...(v ? { until: Number(v) } : {}) }, v ? `It wakes on ${long(Number(v))}.` : 'It sleeps until you wake it.') })}<span class="sm">Days on pause don’t count as days of its life.</span></div>` : ''}`
}
function longSleep(cx) {
  const s = cx.data.settings?.settings, busy = cx.state.busy
  if (!s) return ''
  const sleeps = slotsOf(s.schedule).some((q) => q.kind && kindOf(q) === 'sleep'), row = (name, what) => html`<div class="rw"><span>${name}</span><span>${what}</span></div>`
  return html`<section><h2 class="h2" style="margin-bottom:6px">Its long sleep</h2>${row('Starts', sleeps ? html`<a class="tx" href=${cx.href('day')}>In its hours for sleep</a>` : pick({ label: 'Long sleep starts', value: s.nightStartHour, options: HOURS.some((h) => h.value === s.nightStartHour) ? HOURS : [{ value: s.nightStartHour, label: `${String(s.nightStartHour).padStart(2, '0')}:00` }, ...HOURS], disabled: busy, onchange: (v) => settings(cx, { nightStartHour: Number(v) }) }))}</section>`
}
/** What is left of it. One on another computer can only be looked back at. */
const KEPT = (c) => (c.host ? 'You can still look back at it. This can’t be undone.' : 'What it knew and its files are kept: under Agents, “Past agents”, you can look back at it or bring it back in a new life.')
/** A new one takes over: it starts with a clean mind and what this one leaves it. */
async function handOver(cx, c, files) {
  const name = nameOf(c), on = house.here?.name ?? 'the computer'
  if (!await ask({ title: `Hand over from ${name} to a new agent?`, text: `${name} goes on pause and keeps everything. The new one starts with a clean mind.${c.runtime === 'bare' ? ` It lives in a room of its own, so it may not manage ${on} as ${name} may.` : ''} It gets no sign-ins and no permissions from ${name}.`, yes: 'Hand over', no: 'Not now' })) return
  cx.set({ busy: true })
  const r = await did(() => post('/hand-over', { creature: c.id, files, ...((cx.state.heir ?? '').trim() ? { name: cx.state.heir.trim() } : {}) }), 'The new one is being born. This takes a few minutes.')
  cx.set({ busy: false })
  if (r) { await refresh(); cx.go('home', { c: r.creatureId }) }
}
function heir(cx, c) {
  const st = cx.state, files = st.files ?? true, name = nameOf(c)
  if (typeof c.id !== 'number' || c.copy || c.onTask || c.mode === 'alone') return ''
  return html`<section class="bx cth"><h2 class="h2">Hand over to a new agent</h2><p>For a fresh start without telling everything again. The new one gets what you two said, the open goals, projects and whiteboards of ${name}. ${name} goes on pause.</p><label for="heir">Its name, if you like</label><input id="heir" class="fd" autocomplete="off" maxlength="40" value=${st.heir ?? ''} oninput=${(_e, f) => cx.set({ heir: f.value })}><div class="rw"><span>Copy its files too</span>${toggle({ on: files, label: 'Copy its files too', disabled: st.busy, onchange: (v) => cx.set({ files: v }) })}</div><p class="sm">Files that look like passwords or keys stay with ${name}.</p><button type="button" class="btn pri" ?disabled=${st.busy} onclick=${() => handOver(cx, c, files)}>Hand over</button></section>`
}
/** How much memory its container may use: more for work that is ended otherwise, such as making a voice. */
function room(cx, c) {
  if (!c.room || (!c.room.larger && c.room.memoryGb === 2)) return ''
  const set = async (v) => { cx.set({ busy: true }); if (await did(() => of(c.id).put('/creature/room', { memory: Number(v) }), `${nameOf(c)} has ${v} GB from its next start.`)) await cx.reload(); cx.set({ busy: false }) }
  return html`<section class="bx ctp"><div><h2 class="h2">Memory</h2><p>Most work fits in 2 GB. Some programs, such as one that makes a voice, are ended there and need more. It holds from the next time ${nameOf(c)} starts.</p></div>${pick({ label: 'Memory', value: c.room.memoryGb, options: [{ value: 2, label: '2 GB' }, { value: 4, label: '4 GB' }], disabled: cx.state.busy, onchange: set })}</section>`
}
/** Whether it lives here all the time or comes for a task, and the way to the other one. */
function living(cx, c) {
  if (c.home || (!c.onTask && !mayCome(c))) return ''
  const turn = (fn) => async () => { cx.set({ busy: true }); if (await fn(c)) await cx.reload(); cx.set({ busy: false }) }
  return c.onTask ? html`<section class="bx ctp"><div><h2 class="h2">${nameOf(c)} comes for a task</h2><p>It starts when you give it a task, and is gone again when it is done. While it lives here it learns, and has days of its own.</p></div><button type="button" class="btn" ?disabled=${cx.state.busy || (c.onTask.ready && c.onTask.here)} onclick=${turn(letItLive)}>Let it live here</button></section>`
    : html`<section class="bx ctp"><div><h2 class="h2">Only when you need it</h2><p>It can come for a task and be gone again after. Between tasks it does nothing and costs nothing.</p></div><button type="button" class="btn" ?disabled=${cx.state.busy} onclick=${turn(letItCome)}>Let it come for a task</button></section>`
}
async function end(cx, c, word) {
  const starts = (await quiet(get('/starts')))?.starts ?? []
  if (!await ask({ title: `End ${nameOf(c)}’s life now?`, text: countsOnIt(c, nameOf(c), { jobs: house.jobs ?? [], projects: house.projects ?? [], starts }) + KEPT(c), yes: 'End this life', no: 'Keep it', red: true })) return
  cx.set({ busy: true })
  const ok = await did(() => of(cx.id).post('/creature/end', { name: word }), `${nameOf(c)}’s life is over.`)
  if (ok) { await refresh(); cx.go('home', { c: c.id }) }
  cx.set({ busy: false, typed: '' })
}

export default {
  css: true, every: 20_000,
  async load(cx) {
    return { settings: await quiet(of(cx.id).get('/settings', cx.signal)) }
  },
  view(cx) {
    const c = cx.creature
    if (!c) return ''
    const top = c.home ? { title: 'Pause or start over', line: 'Pause it, or let it begin again from nothing.' } : { title: 'Pause, hand over or end', line: 'Pause it, choose your part in it, hand over to a new agent, or end its life.' }, st = cx.state
    if (!c.alive) return frame(cx, { ...top, body: empty('Its life is over', 'There is nothing left to pause or to change.', html`<a class="btn pri" href=${cx.href('home', { c: c.id })}>Look back at it</a>`) })
    const s = stateOf(c), me = house.now?.creature, left = me?.lifespanDays ? Math.max(0, me.lifespanDays - me.day) : null, word = c.name ?? `life ${c.lifeId}`, alone = c.mode === 'alone'
    const part = (v, label) => html`<button type="button" class="ch" aria-pressed=${String(alone === v)} ?disabled=${st.busy} onclick=${() => alone !== v && change(cx, () => of(cx.id).patch('/creature', { mode: v ? 'alone' : 'with' }), v ? 'You only watch now.' : 'You can talk to it now.')}>${label}</button>`
    return frame(cx, { ...top, body: html`<div class="ctl"><div>${pause(cx, c, s)}${living(cx, c)}${room(cx, c)}${c.onTask ? '' : c.home ? longSleep(cx) : html`
<section><h2 class="h2" style="margin-bottom:10px">Your part in it</h2><div role="group" aria-label="Your part in it" class="sg">${part(false, 'You can talk to it')}${part(true, 'You only watch')}</div><p class="sm" style="margin-top:10px">${alone ? 'It lives on its own: it gets no messages and no jobs from you.' : 'Your messages wake it early, within its limits.'}</p></section>${longSleep(cx)}`}</div>
<div><section class="bx ctp" data-z="23"><div><h2 class="h2">Versions</h2><p>Every night is kept. Go back, lock it, or grow someone new.</p></div><a class="btn" href=${cx.href('versions')}>Open</a></section>
${c.home ? overBox(cx, c) : html`${heir(cx, c)}<section class="bx cte"><h2 class="h2">End this life</h2><p>It ends at once${left ? `, ${left === 1 ? 'a day' : `${left} days`} early` : ''}, without last words. ${KEPT(c)}</p><label for="end">Type ${word} to confirm</label><div class="tg"><input id="end" class="fd" autocomplete="off" spellcheck="false" value=${st.typed ?? ''} oninput=${(_e, f) => cx.set({ typed: f.value })}><button type="button" class="btn red" ?disabled=${(st.typed ?? '').trim() !== word || st.busy} onclick=${() => end(cx, c, word)}>End this life</button></div></section>`}</div></div>` })
  },
}
