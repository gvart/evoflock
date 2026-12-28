// One day for many: choose a day, tick who gets it. Those ticked elsewhere come in the address: #/daymany/2,5
import { of, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, living, nameOf, refresh } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { icon, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { dayStrip, dayWords, kindOf, partsOf, slotsOf } from './day-paint.js'
import { listed, quiet } from './team-parts.js'

const KIND = { s: 'sleep', r: 'rest', w: 'work' }
const NIGHT = [...'wwwwwwrrssssssssssrrwwww'].flatMap((k) => Array(4).fill({ kind: KIND[k] }))
const MOST = 6 // days of theirs to choose from: the list is to be seen at once

/** The days to choose from: theirs, each only once, then two that nobody needs to have. */
function choices(cx) {
  const out = [], seen = new Set()
  for (const c of living()) {
    const s = cx.data.get(c.id)?.settings
    if (!s || out.length >= MOST || !s.schedule.some((p) => p.kind)) continue
    const slots = slotsOf(s.schedule).map((x) => ({ kind: kindOf(x) })), key = JSON.stringify(partsOf(slots))
    if (seen.has(key)) continue
    seen.add(key); out.push({ id: `c${c.id}`, name: `${nameOf(c)}’s day`, slots, c })
  }
  return [...out, { id: 'night', name: 'Night shift', slots: NIGHT }, { id: 'call', name: 'Only on call' }]
}
const ticked = (cx) => (cx.state.on ??= new Set((cx.sub[0] ?? '').split(',').filter((id) => byId(id)?.alive)))

async function give(cx, steps, words) {
  cx.set({ busy: true })
  try {
    const r = await post('/many', { steps }), bad = r.results.filter((x) => !x.ok), good = r.results.length - bad.length
    if (bad.length) say(bad.map((b) => `${nameOf(byId(b.creature)) || 'One'}: ${b.error}`).join(' '), { bad: true })
    cx.set({ busy: false, done: good ? words(good) : '', undo: r.undo?.length ? r.undo : null })
  } catch (err) { cx.set({ busy: false }); if (err.status !== 401) say(err.message, { bad: true }) }
  await Promise.all([refresh(), cx.reload()])
}

export default {
  css: true, remember: true,
  async load(cx) { return new Map(await Promise.all(living().map(async (c) => [c.id, await quiet(of(c.id).get('/settings', cx.signal))]))) },
  turn(cx) { cx.state.on = null; cx.state.done = '' },
  view(cx) {
    const st = cx.state, all = living(), days = choices(cx), day = days.find((d) => d.id === st.day) ?? days[0], on = ticked(cx), q = (st.q ?? '').trim().toLowerCase()
    const who = all.filter((c) => on.has(String(c.id))), shown = q ? all.filter((c) => nameOf(c).toLowerCase().includes(q)) : all
    const tick = (list, v) => { for (const c of list) if (v) on.add(String(c.id)); else on.delete(String(c.id)); cx.set({ done: '' }) }
    const go = () => give(cx, who.map((c) => ({ creature: c.id, do: 'day', schedule: day.slots ? partsOf(day.slots) : null, onCall: !day.slots })), (n) => { const w = n === who.length && n <= 3 ? listed(who.map(nameOf)) : `${n} of them`; return day.slots ? `${w} ${n === 1 ? 'has' : 'have'} this day from the next wake on.` : `${w} ${n === 1 ? 'sleeps' : 'sleep'} until somebody writes.` })
    return html`<div class="dmp"><header><a class="tx" href=${cx.href('agents', { sub: 'days' })}>${icon('back')}Day plans</a><h1>One day for many</h1><p>Choose a day, tick who gets it.</p></header>
${all.length ? html`<div class="dmc"><section><h2 class="h2">Which day?</h2><div role="group" aria-label="Which day" class="dmd">${days.map((d) => html`<button type="button" key=${d.id} aria-pressed=${String(d === day)} aria-label=${`${d.name}: ${d.slots ? dayWords(d.slots) : 'sleeps until somebody writes to it'}`} onclick=${() => cx.set({ day: d.id, done: '' })}><span class="f" aria-hidden="true">${d.c ? creature(d.c, 42) : icon(d.slots ? 'moon' : 'talk', 26)}</span><b>${d.name}</b>${d.slots ? dayStrip(d.slots) : html`<span class="sm">Sleeps until somebody writes to it</span>`}</button>`)}</div><p class="sm" style="margin-top:12px">Violet is sleep, green rest, blue work, grey anything.</p></section>
<section><div class="tg" style="justify-content:space-between;margin-bottom:10px"><h2 class="h2" style="margin:0">Who gets it?</h2><div class="tg" style="gap:0 14px">${all.length > 12 ? html`<label class="vh" for="dq">Find one</label><input id="dq" class="fd" type="search" autocomplete="off" placeholder="Find one" value=${st.q ?? ''} oninput=${(_e, f) => cx.set({ q: f.value })} style="width:150px">` : ''}<button type="button" class="tx" onclick=${() => tick(shown, true)}>${q ? 'All of these' : 'Everyone'}</button><button type="button" class="tx" onclick=${() => tick(all, false)}>Nobody</button></div></div>
<div role="group" aria-label="Who gets it" class="dmw">${shown.map((c) => { const v = on.has(String(c.id)); return html`<button type="button" key=${c.id} aria-pressed=${String(v)} onclick=${() => tick([c], !v)}>${creature(c, 30)}<span class="el">${nameOf(c)}</span>${v ? icon('check', 18, 2.4) : ''}</button>` })}</div>${shown.length ? '' : html`<p class="sm">Nobody has a name like that.</p>`}
<div class="tg" style="gap:8px 14px;margin-top:16px;min-height:52px">${st.done ? html`<p role="status" style="font-weight:600;color:var(--ok)">${st.done}</p>${st.undo ? html`<button type="button" class="tx" ?disabled=${st.busy} onclick=${() => give(cx, st.undo, () => 'Taken back.').then(() => cx.set({ undo: null }))}>Undo</button>` : ''}` : html`<button type="button" class="btn pri" ?disabled=${!who.length || st.busy} onclick=${go}>${who.length === 0 ? 'Give them this day' : who.length === 1 ? `Give ${nameOf(who[0])} this day` : who.length === 2 ? 'Give both this day' : `Give all ${who.length} this day`}</button><span class="sm">Their limits stay as they are.</span>`}</div></section></div>` : empty('Nobody lives here yet', 'There is nobody to give a day to.', html`<a class="btn pri" href=${cx.href('birth')}>Wake a new agent</a>`)}</div>`
  },
}
