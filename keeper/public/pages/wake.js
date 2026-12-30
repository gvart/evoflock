// Story, days: a bar for each day, the wakes of one day, and one wake told in steps. Under wake/<n>/steps: everything it did.
import { Failed, of } from '../lib/api.js'
import { house, nameOf } from '../lib/house.js'
import { clock, date, DAY, dayKey, long, midnight, weekday } from '../lib/time.js'
import { icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { around, frame, isUp, number, some } from './story-parts.js'
import * as log from './wake-log.js'

const idOf = (cx) => (/^\d{1,15}$/.test(cx.sub[0] ?? '') ? Number(cx.sub[0]) : null)
const inLog = (cx) => idOf(cx) !== null && cx.sub[1] === 'steps'
const dayBefore = (at, n = 1) => { let d = midnight(at); for (; n > 0; n--) d = midnight(d - DAY / 2); return d }
const dayAfter = (at) => midnight(midnight(at) + DAY + DAY / 2)
const today = () => midnight(Date.now())
const across = () => (innerWidth < 1240 ? 7 : 14)

// ---- the wakes that are known here. `below`: which one comes before which, so that a gap is seen
const store = (cx) => (cx.state.wakes ??= { known: new Map(), below: new Map(), top: 0 })
function keep(cx, rows, before) {
  const { known, below } = store(cx), l = [...rows].sort((a, b) => b.id - a.id)
  l.forEach((w, i) => { known.set(w.id, { ...known.get(w.id), ...w }); if (l[i + 1]) below.set(w.id, l[i + 1].id) })
  if (before !== undefined) { below.set(before, l[0]?.id ?? 0); if (l.length < 30 && l.length) below.set(l.at(-1).id, 0) }
}
async function older(cx, before) {
  const r = await of(cx.id).get(`/wakes?before=${before}`, cx.signal)
  if (r.brain === 'unavailable') throw new Failed('Its days can’t be read right now.', 503)
  keep(cx, r.wakes, before)
  return r.wakes
}
/** The last day that is shown, and the first. */
const endOf = (cx) => cx.state.end ?? today()
const startOf = (cx) => dayBefore(endOf(cx), across() - 1)
/** Asks for older ones until the days shown are full. */
async function fill(cx) {
  const { known, below } = store(cx), turn = cx.state.turn = (cx.state.turn ?? 0) + 1, from = dayBefore(endOf(cx), 13), to = dayAfter(endOf(cx))
  const after = [...known.values()].filter((w) => w.startedAt >= to).map((w) => w.id)
  let id = after.length ? Math.min(...after) : Math.max(0, ...known.keys())
  for (let asked = 0; id > 0 && asked < 80;) {
    if ((known.get(id)?.startedAt ?? Infinity) < from) break
    if (!below.has(id)) { asked++; await older(cx, id); if (turn !== cx.state.turn) return; cx.draw() }
    id = below.get(id) ?? 0
  }
}
/** The day of a wake that an address names, with those after it on that day. */
async function goTo(cx, id) {
  const { known } = store(cx)
  if (!known.has(id)) { const l = await older(cx, id + 1); if (!l.some((w) => w.id === id)) { cx.state.lost = id; return } }
  const w = known.get(id), end = dayAfter(w.startedAt)
  cx.state.lost = null; cx.state.day = midnight(w.startedAt)
  if (cx.state.day <= dayBefore(today(), across() - 1) || cx.state.day > endOf(cx) || cx.state.day < startOf(cx)) cx.state.end = cx.state.day > dayBefore(today(), across()) ? null : cx.state.day
  if (cx.state.end) for (let up = id + 31, i = 0; i < 20 && ![...known.values()].some((x) => x.id > id && x.startedAt >= end); up += 30, i++) { const l = await older(cx, up); if (l.length && l[0].id < up - 1) break }
}
const ofDay = (cx, day) => { const k = dayKey(day + DAY / 2); return [...store(cx).known.values()].filter((w) => dayKey(w.startedAt) === k).sort((a, b) => b.startedAt - a.startedAt) }
/** The day that is looked at: the one that was pressed, else the last one with something in it. */
function dayOf(cx) {
  if (cx.state.day) return cx.state.day
  for (let i = 0, d = endOf(cx); i < across(); i++, d = dayBefore(d)) if (ofDay(cx, d).length) return d
  return endOf(cx)
}
function open(cx) {
  const id = idOf(cx)
  if (id !== null) return store(cx).known.get(id) ?? null
  const l = ofDay(cx, dayOf(cx))
  return l.find((w) => w.kind !== 'sleep') ?? l[0] ?? null
}

// ---- one wake
async function look(cx, w, again = false) {
  const t = (cx.state.told ??= new Map()), had = w && t.get(w.id)
  if (!w || (had && !again && !had.error && had.ended === w.endedAt)) return
  if (!had) t.set(w.id, { ended: w.endedAt })
  try {
    const [r] = await Promise.all([of(cx.id).get(`/wakes/${w.id}`, cx.signal), w.kind === 'sleep' && w.sleep === undefined ? older(cx, w.id + 1) : null])
    t.set(w.id, { ended: w.endedAt, thread: r.thread ?? [], cut: r.truncated || r.threadTruncated })
  } catch (err) { if (isUp(err)) return; if (!t.get(w.id)?.thread) t.set(w.id, { ended: w.endedAt, error: err.message }) }
  cx.draw()
}
const title = (w) => (w.kind === 'sleep' ? 'Long sleep' : w.title || w.note || (w.endedAt ? 'A quiet wake' : 'Awake now'))
const how = (w) => {
  const t = long((w.endedAt ?? Date.now()) - w.startedAt)
  if (!w.endedAt) return w.kind === 'sleep' ? `${t} so far` : `awake now, ${t} so far`
  return w.why ? `${t}, ended early` : w.status === 'error' ? `${t}, ended in an error` : w.status === 'limit' ? `${t}, cut off at its limit` : t
}
const K = { Thought: 'var(--t3)', Did: 'var(--t3)', Decided: 'var(--ok)', Made: 'var(--acc)', Said: 'var(--mood-a)', Slept: 'var(--sleep-hi)' }
const DECIDED = { set_goal: 'A new goal: ', step: 'A step: ', update_goal: 'About a goal: ', update_self: 'Who it is: ', choose_name: 'Its name: ', rest: 'To rest: ' }
const decided = (x) => { const bare = x.text === x.tool ? '' : x.text.replace(new RegExp(`^${x.tool}: `), ''); return `${DECIDED[x.tool] ?? ''}${bare}`.replace(/: $/, '') || x.text }
const WRITES = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])
/** Where a file it wrote can be opened: [project, path], or null when it is in none. The same rule as the server's. */
export function placeOf(file) {
  const p = file.startsWith('/') ? /^\/home\/creature\/(.+)$/.exec(file)?.[1].split('/') : ['home', ...file.split('/')]
  if (!p || p.some((x) => !x || x.startsWith('.'))) return null
  return p[0] === 'home' ? (p.length >= 3 ? [`home/${p[1]}`, p.slice(2).join('/')] : null) : p.length >= 2 ? [p[0], p.slice(1).join('/')] : null
}
const made = (cx, files) => files.map((f, i) => { const at = placeOf(f), name = f.replace(/^\/home\/creature\/(home\/)?/, ''); return html`${i ? ', ' : ''}${at ? html`<a href=${cx.href('files', { sub: at })}>${name}</a>` : name}` })
const step = (kind, at, body, key) => html`<li key=${key} style=${`--k:${K[kind]}`}><span class="k">${kind}</span> <span class="sm">${clock(at)}</span>${body}</li>`
const longer = (cx, key, text, cls = 'sf') => { const o = cx.state.opened ?? {}, big = text.length > 360; return html`<p class=${`${cls}${big && !o[key] ? ' cl' : ''}`}>${text}</p>${big ? html`<button type="button" class="tx" aria-expanded=${String(!!o[key])} onclick=${() => cx.set({ opened: { ...o, [key]: !o[key] } })}>${o[key] ? 'Show less' : 'Read all'}</button>` : ''}` }
function did(cx, x, key) {
  const o = cx.state.opened ?? {}, files = [...new Set(x.items.filter((i) => WRITES.has(i.name) && !i.isError).map((i) => i.text))], rest = x.items.filter((i) => !WRITES.has(i.name) || i.isError)
  const words = files.length ? x.summary.replace(/(^|, )\d+ files? changed/, '').replace(/^, /, '') : x.summary
  return html`${rest.length ? step('Did', x.at, html`<p class="did">${words || some(rest.length, 'thing')}</p><button type="button" class="tx" aria-expanded=${String(!!o[key])} onclick=${() => cx.set({ opened: { ...o, [key]: !o[key] } })}>${o[key] ? 'Hide them' : 'Show them'}</button>${o[key] ? html`<ul class="mn">${rest.map((i) => html`<li>${i.text}${i.isError ? ' (did not work)' : ''}</li>`)}</ul>` : ''}`, key) : ''}${files.length ? step('Made', x.items.find((i) => WRITES.has(i.name)).at, html`<p class="did">${made(cx, files)}</p>`, `${key}m`) : ''}`
}
const NIGHT = [['merges', (n) => `Joined ${n === 1 ? 'memories' : `${n} groups of memories`} that said the same`], ['beliefs', (n) => `Came to believe ${n === 1 ? 'something' : `${n} things`} new`], ['revisions', (n) => `Changed its mind about ${some(n, 'thing')}`], ['links', (n) => `Saw how ${n === 1 ? 'two memories belong' : `${n} pairs of memories belong`} together`], ['contradictions', (n) => `Found ${some(n, 'thing')} that can’t both be true`], ['self', () => 'Wrote anew who it is']]
function night(w) {
  const a = w.sleep?.applied, l = a ? NIGHT.filter(([k]) => a[k] > 0).map(([k, f]) => f(a[k])) : []
  if (!w.endedAt) return html`<p class="did">It goes over its memories now.</p>`
  return l.length ? html`<ol class="wst">${l.map((t) => html`<li style=${`--k:${K.Slept}`}><p class="did">${t}</p></li>`)}</ol>` : html`<p>${w.sleep?.status && w.sleep.status !== 'applied' ? 'It went over its memories, but nothing came of it this time.' : 'It went over its memories.'}</p>`
}
/** A picture of its screen is taken when a wake ends, where it has one; only the newest is kept to look at. */
function screen(cx, w) {
  const at = String(cx.house.chosen) === String(cx.id) ? cx.house.now?.shot?.at : null
  return at && w.endedAt && at > w.endedAt - 60_000 && at < w.endedAt + 600_000 ? html`<h3 class="lab">Its screen when it ended</h3><img class="wsh" src=${of(cx.id).url(`/shot/latest?at=${at}`)} alt=${`The screen of ${nameOf(cx.creature)} at ${clock(at)}`}>` : ''
}
function told(cx, w) {
  if (!w) return html`<section class="stp" id="wd">${cx.state.lost ? html`<h2 class="wti">That wake isn’t known here</h2><p>It may be from an earlier life.</p>` : ''}</section>`
  const t = cx.state.told?.get(w.id), items = (t?.thread ?? []).filter((x) => x.kind === 'tools' || x.text), sleep = w.kind === 'sleep'
  const project = items.filter((x) => x.kind === 'tools').flatMap((x) => x.items).filter((i) => WRITES.has(i.name) && !i.isError).map((i) => placeOf(i.text)).filter(Boolean).at(-1)
  return html`<section class="stp" id="wd" aria-label="The wake that is open"><p class="sm">${date(w.startedAt)}, ${clock(w.startedAt)}, ${how(w)}</p><h2 class="sf wti">${title(w)}</h2>${w.why ? html`<p class="wwy">It ended early: ${w.why}.</p>` : ''}
${sleep ? night(w) : t?.error ? html`<p>${t.error}</p>` : !t?.thread ? html`<div class="sk" style="height:160px"></div>` : items.length ? html`${t.cut ? html`<p class="sm" style="margin-bottom:12px">Only the last part of this wake is shown.</p>` : ''}<ol class="wst">${items.map((x, i) => { const key = `${w.id}.${x.at}.${i}`; return x.kind === 'tools' ? did(cx, x, key) : step({ thought: 'Thought', said: 'Said', decision: 'Decided' }[x.kind], x.at, longer(cx, key, x.kind === 'said' ? `“${x.text}”` : x.kind === 'decision' ? decided(x) : x.text), key) })}</ol>` : html`<p style="color:var(--t2)">${w.endedAt ? 'Nothing was written down of this wake.' : 'It has only just woken up.'}</p>`}
${w.note && w.endedAt ? html`<h3 class="lab">${sleep ? 'What it took from the night' : 'Its note to itself'}</h3><p class="sf wnt">“${w.note}”</p>` : ''}
${screen(cx, w)}${t?.thread || t?.error || sleep ? html`<div class="tg wac">${project ? html`<a class="btn" href=${cx.href('files', { sub: project[0] })}>See what it made</a>` : ''}<a class="tx" href=${cx.href('wake', { sub: [w.id, 'steps'] })}>Every step</a></div>` : ''}</section>`
}

// ---- the days
const nameDay = (d) => { const n = today(); return d === n ? 'Today' : d === dayBefore(n) ? 'Yesterday' : `${weekday(d + DAY / 2)}, ${date(d + DAY / 2)}` }
/** Another day or wake: the address follows, but Back leads out of the page, not through every one that was looked at. */
const address = (cx, sub) => { location.replace(cx.href('wake', sub === undefined ? {} : { sub })) }
function press(cx, day) { cx.set({ day }); if (cx.sub.length) address(cx); else void look(cx, open(cx)) }
function move(cx, n) {
  const to = n < 0 ? dayBefore(endOf(cx), across()) : Array.from({ length: across() }).reduce((d) => dayAfter(d), endOf(cx))
  cx.set({ end: to >= today() ? null : to, day: null })
  if (cx.sub.length) address(cx)
  void fill(cx).then(() => look(cx, open(cx))).catch((err) => { if (!isUp(err)) cx.set({ failed: err.message }) })
}
/** The two arrows beside the days; on a phone they stand beside the day's name, so that each day is wide enough to press. */
function arrows(cx) {
  const born = house.now?.creature?.bornAt ?? Math.min(...[...store(cx).known.values()].map((w) => w.startedAt), Infinity)
  return [html`<button type="button" class="btn" aria-label="Earlier days" ?disabled=${startOf(cx) <= born} onclick=${() => move(cx, -1)}>${icon('back')}</button>`, html`<button type="button" class="btn" aria-label="Later days" ?disabled=${endOf(cx) >= today()} onclick=${() => move(cx, 1)}>${icon('next')}</button>`]
}
function days(cx) {
  const n = across(), l = Array.from({ length: n }).reduce((a) => [a.length ? dayBefore(a[0]) : endOf(cx), ...a], []), on = dayOf(cx), counts = l.map((d) => ofDay(cx, d).length), top = Math.max(6, ...counts), high = isPhone() ? 66 : 82
  const [back, next] = arrows(cx)
  return html`<div class="wds">${isPhone() ? '' : back}<div class="wdb" role="group" aria-label="Days">${l.map((d, i) => html`<button key=${d} type="button" aria-label=${`${nameDay(d)}, ${some(counts[i], 'wake')}`} data-tip=${`${date(d + DAY / 2)}, ${some(counts[i], 'wake')}`} aria-pressed=${String(d === on)} onclick=${() => press(cx, d)}><i class=${counts[i] ? '' : 'no'} style=${`height:${counts[i] ? Math.round(8 + (counts[i] / top) * high) : 4}px`}></i><span class="wdn"><b>${d === today() ? 'Today' : weekday(d + DAY / 2).slice(0, 3)}</b><b>${d === today() && isPhone() ? 'Now' : weekday(d + DAY / 2).slice(0, 1)}</b></span></button>`)}</div>${isPhone() ? '' : next}</div>`
}
function main(cx, cur) {
  const day = dayOf(cx), l = ofDay(cx, day)
  return html`<section class="stc">${days(cx)}<div class="scr sin"><div class="wdh"><h2 class="h2">${nameDay(day)}</h2>${isPhone() ? arrows(cx) : ''}</div>${cx.state.failed ? html`<p class="wno" role="alert">${cx.state.failed}</p>` : ''}${l.map((w) => html`<button key=${w.id} type="button" class="rw wwk" aria-pressed=${String(w === cur)} onclick=${() => { address(cx, w.id); if (isPhone()) cx.state.to = true }}><span class="sm">${clock(w.startedAt)}</span><i class=${w.kind === 'sleep' ? 'z' : w.endedAt ? '' : 'on'}></i><span class="el"><span class="sf el">${title(w)}</span><span class="sm">${how(w)}</span></span></button>`)}${l.length ? '' : html`<p class="wno">${store(cx).known.size ? 'It wasn’t awake on this day.' : `${nameOf(cx.creature)} has not been awake yet.`}</p>`}</div></section>`
}
const brief = (ms) => { const m = Math.round(ms / 60_000); return m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60}` : `${m / 60} h` }

export default {
  css: true, every: 15_000, around: (cx, body) => (inLog(cx) ? body : around('wake')(cx, body)),
  async load(cx) {
    if (inLog(cx)) return { log: await log.load(cx, idOf(cx)) }
    const r = await of(cx.id).get('/week', cx.signal), id = idOf(cx), first = !cx.data?.days
    if (r.brain === 'unavailable') throw new Failed('Its days can’t be read right now.', 503)
    keep(cx, r.wakes)
    if (id !== null && (first || cx.state.went !== id)) { cx.state.went = id; await goTo(cx, id) }
    if (first) { cx.data = { days: true }; void fill(cx).catch((err) => { if (!isUp(err)) cx.set({ failed: err.message }) }) }
    const w = open(cx), l = look(cx, w, w ? !w.endedAt : false)
    if (first) await l
    return { days: true }
  },
  turn(cx) {
    const id = idOf(cx)
    if (inLog(cx) || !cx.data?.days) { cx.data = null; cx.state.went = null; cx.el.scrollTop = 0; void cx.reload(); return }
    if (id !== null && cx.state.went !== id) { cx.state.went = id; void goTo(cx, id).then(() => { cx.draw(); return Promise.all([look(cx, open(cx)), fill(cx)]) }).catch((err) => { if (!isUp(err)) cx.set({ failed: err.message }) }) } else void look(cx, open(cx))
  },
  drawn(cx) {
    if (!cx.state.to) return
    cx.state.to = false
    cx.el.querySelector('#wd')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  },
  view(cx) {
    if (inLog(cx)) return cx.data?.log ? log.view(cx, idOf(cx)) : ''
    if (!cx.data?.days) return ''
    const day = dayOf(cx), l = ofDay(cx, day), cur = open(cx), sum = (k) => l.filter((w) => (w.kind === 'sleep') === k).reduce((a, w) => a + (w.endedAt ?? Date.now()) - w.startedAt, 0), is = day === today() ? ' today' : ''
    const n = l.filter((w) => w.kind !== 'sleep').length
    return frame(cx, { at: 'wake', wide: 400, low: true, numbers: [number({ n, text: `${n === 1 ? 'wake' : 'wakes'}${is}` }), number({ n: brief(sum(false)), text: `awake${is}` }), number({ n: brief(sum(true)), text: 'long sleep', colour: 'var(--mood-c)' })], help: `A bar is a day. The taller it is, the more often ${nameOf(cx.creature)} woke.`, main: main(cx, cur), side: told(cx, cur) })
  },
}
