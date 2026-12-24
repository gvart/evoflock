// Pausing one creature, how it thinks, whether you may talk to it, and the end of its life.
import { of } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { house, nameOf, refresh, stateOf } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { clock, DAY, midnight, MIN, when } from '../lib/time.js'
import { ask, did, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'
import { kindOf, slotsOf } from './day-paint.js'
import { quiet } from './team-parts.js'

const PLANS = [['sonnet', 'Sonnet'], ['opus', 'Opus'], ['haiku', 'Haiku']].map(([value, label]) => ({ value, label }))
const HOURS = [20, 21, 22, 23, 0, 1, 2, 3, 4].map((h) => ({ value: h, label: `${String(h).padStart(2, '0')}:00` }))
/** Seven in the morning, in so many days. */
const morning = (days) => midnight(midnight(Date.now()) + days * DAY + 12 * 60 * MIN) + 7 * 60 * MIN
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
  const line = on ? (until ? `It wakes on ${long(until)}.` : 'It sleeps until you wake it.') : c.onCall ? 'It is on call: it wakes when somebody writes to it.' : n?.nextWakeAt > Date.now() ? `It wakes again at ${when(n.nextWakeAt)}.` : 'It lives by its day.'
  return html`<section class="bx ctp">${creature(c, 64)}<div><h2 class="h2">${nameOf(c)} is ${s.word === 'rests' ? 'resting' : s.word}</h2><p>${line}</p></div><button type="button" class="btn pri" ?disabled=${cx.state.busy} onclick=${() => order(cx, { do: on ? 'resume' : 'pause' }, on ? `${nameOf(c)} is off pause.` : `${nameOf(c)} is on pause.`)}>${on ? 'End the pause' : 'Pause'}</button></section>
${on ? html`<div class="ctu"><span>Until</span>${pick({ label: 'Until', value: until ?? '', options, disabled: cx.state.busy, onchange: (v) => order(cx, { do: 'pause', ...(v ? { until: Number(v) } : {}) }, v ? `It wakes on ${long(Number(v))}.` : 'It sleeps until you wake it.') })}<span class="sm">Days on pause don’t count as days of its life.</span></div>` : ''}`
}
function thinks(cx) {
  const m = cx.data.model?.model, s = cx.data.settings?.settings, claude = !m || m.id === 'claude', busy = cx.state.busy
  if (!s) return ''
  const sleeps = slotsOf(s.schedule).some((q) => q.kind && kindOf(q) === 'sleep'), row = (name, what) => html`<div class="rw"><span>${name}</span><span>${what}</span></div>`
  const model = (key, label) => pick({ label, value: s.models[key], options: PLANS, disabled: busy, onchange: (v) => settings(cx, { models: { [key]: v } }) })
  return html`<section><h2 class="h2" style="margin-bottom:6px">How it thinks</h2>${row('Model', html`<a class="tx" href=${cx.href('models')}>${m?.name ?? 'See the models'}</a>`)}${claude ? html`${row('Everyday wakes', model('routine', 'Model for everyday wakes'))}${row('Long sleep', model('deep', 'Model for its long sleep'))}` : ''}${row('Long sleep starts', sleeps ? html`<a class="tx" href=${cx.href('day')}>In its hours for sleep</a>` : pick({ label: 'Long sleep starts', value: s.nightStartHour, options: HOURS.some((h) => h.value === s.nightStartHour) ? HOURS : [{ value: s.nightStartHour, label: `${String(s.nightStartHour).padStart(2, '0')}:00` }, ...HOURS], disabled: busy, onchange: (v) => settings(cx, { nightStartHour: Number(v) }) }))}<p class="sm" style="margin-top:8px">It keeps its memories when this changes.</p></section>`
}
async function end(cx, c, word) {
  if (!await ask({ title: `End ${nameOf(c)}’s life now?`, text: 'This can’t be undone.', yes: 'End this life', no: 'Keep it', red: true })) return
  cx.set({ busy: true })
  const ok = await did(() => of(cx.id).post('/creature/end', { name: word }), `${nameOf(c)}’s life is over.`)
  if (ok) { await refresh(); cx.go('home', { c: c.id }) }
  cx.set({ busy: false, typed: '' })
}

export default {
  css: true, every: 20_000,
  async load(cx) {
    const c = of(cx.id), [set, model] = await Promise.all([quiet(c.get('/settings', cx.signal)), quiet(c.get('/creature/model', cx.signal))])
    return { settings: set, model }
  },
  view(cx) {
    const c = cx.creature
    if (!c) return ''
    const top = { title: 'Pause or end', line: 'Pause it, change how it thinks, or end its life.' }, st = cx.state
    if (!c.alive) return frame(cx, { ...top, body: empty('Its life is over', 'There is nothing left to pause or to change.', html`<a class="btn pri" href=${cx.href('home', { c: c.id })}>Look back at it</a>`) })
    const s = stateOf(c), me = house.now?.creature, left = me?.lifespanDays ? Math.max(0, me.lifespanDays - me.day) : null, word = c.name ?? `life ${c.lifeId}`, alone = c.mode === 'alone'
    const part = (v, label) => html`<button type="button" class="ch" role="radio" aria-checked=${String(alone === v)} aria-pressed=${String(alone === v)} ?disabled=${st.busy} onclick=${() => alone !== v && change(cx, () => of(cx.id).patch('/creature', { mode: v ? 'alone' : 'with' }), v ? 'You only watch now.' : 'You can talk to it now.')}>${label}</button>`
    return frame(cx, { ...top, body: html`<div class="ctl"><div>${pause(cx, c, s)}
<section><h2 class="h2" style="margin-bottom:10px">Your part in it</h2><div role="radiogroup" aria-label="Your part in it" class="sg">${part(false, 'You can talk to it')}${part(true, 'You only watch')}</div><p class="sm" style="margin-top:10px">${alone ? 'It lives on its own: it gets no messages and no jobs from you.' : 'Your messages wake it early, within its limits.'}</p></section>${thinks(cx)}</div>
<div><section class="bx ctp" data-z="23"><div><h2 class="h2">Versions</h2><p>Every night is kept. Go back, lock it, or grow someone new.</p></div><a class="btn" href=${cx.href('versions')}>Open</a></section>
<section class="bx cte"><h2 class="h2">End this life</h2><p>It ends at once${left ? `, ${left === 1 ? 'a day' : `${left} days`} early` : ''}, without last words. You can still look back at it. This can’t be undone.</p><label for="end">Type ${word} to confirm</label><div class="tg"><input id="end" class="fd" autocomplete="off" spellcheck="false" value=${st.typed ?? ''} oninput=${(_e, f) => cx.set({ typed: f.value })}><button type="button" class="btn red" ?disabled=${(st.typed ?? '').trim() !== word || st.busy} onclick=${() => end(cx, c, word)}>End this life</button></div></section></div></div>` })
  },
}
