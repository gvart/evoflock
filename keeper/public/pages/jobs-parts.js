// What the pages Work, one job, one project and the automatic jobs share: how a change is sent, files, times to come, and who can be asked.
import { del, Failed } from '../lib/api.js'
import { bringFile } from '../lib/chat.js'
import { href } from '../routes.js'
import { creature } from '../lib/creature.js'
import { byId, house, living, nameOf, refresh, stateOf } from '../lib/house.js'
import { fileLink } from '../lib/media.js'
import { clock, date, DAY, midnight, weekday, when } from '../lib/time.js'
import { ask, icon, pick, say } from '../lib/ui.js'
import { html } from '../lib/view.js'

export const CLIP = 'M13 6l-6 6a2 2 0 0 0 3 3l6-6a4 4 0 0 0-6-6l-6 6'
export const short = (s, n = 90) => { const l = String(s ?? '').replace(/\s+/g, ' ').trim(); return l.length > n ? `${l.slice(0, n - 1).trimEnd()}…` : l }
export const and = (l) => (l.length < 2 ? l[0] ?? '' : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)
export const nameIn = (who) => who?.name ?? (who ? `Agent ${who.id}` : 'You')
/** The face of somebody a job or a step names; also of one that is not there any more. */
export const face = (who, w, o) => creature(byId(who?.id) ?? { id: who?.id ?? 0 }, w, o)
/** "today at 18:20", "tomorrow at 07:30", "on Thursday at 07:30", "on 3 Jan at 07:30"; what is over as everywhere else. */
export function soon(ms, now = Date.now()) {
  if (ms < now - 60_000) return when(ms)
  const d = Math.round((midnight(ms) - midnight(now)) / DAY)
  return `${d < 1 ? 'today' : d === 1 ? 'tomorrow' : d < 7 ? `on ${weekday(ms)}` : `on ${date(ms)}`} at ${clock(ms)}`
}
/** What was typed on the page Work, taken along to the page where a job is made to begin by itself. */
export const carry = { text: '', who: null }
/** The clock that the app shows is the one that counts for what is typed. */
export const zoneHere = () => house.now?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
/** Who can take work: lives here, on this machine, and not on its own. The server has the last word. */
export const able = () => living().filter((c) => !c.host && c.mode !== 'alone')

/** Sends something; where the server first wants a word from the person, asks for it. Null: the person said no. */
async function sure(call, body) {
  try { return await call(body) } catch (err) {
    const needs = err instanceof Failed ? err.body?.needs : null
    if (needs === 'names' && !body.namesOk) {
      const n = and(err.body.names)
      return (await ask({ title: `Mention ${n}?`, text: `Somebody who reads this doesn’t know ${n} yet. After this they do.`, yes: 'Send it', no: 'Change it' })) ? sure(call, { ...body, namesOk: true }) : null
    }
    if (needs === 'join' && !body.joinOk) {
      const n = nameOf(byId(err.body.creature)) || 'it'
      return (await ask({ title: `Take ${n} into the team?`, text: `${n} gets to know the others and what the project is about.`, yes: `Take ${n} in` })) ? sure(call, { ...body, joinOk: true }) : null
    }
    throw err
  }
}
let busy = false
/** Does one change of the page: sends it, says what came of it, and asks for everything anew. Null when nothing was changed. */
export async function change(cx, call, { body = {}, words = '', undo } = {}) {
  if (busy) return null
  busy = true
  try {
    const v = await sure(call, body)
    if (v === null) return null
    if (words) say(typeof words === 'function' ? words(v) : words, undo ? { undo } : {})
    void refresh(); await cx.reload()
    return v
  } catch (err) {
    if (err.status !== 401) say(err.message, { bad: true })
    // it changed meanwhile: show how it is now
    if (err.status === 409 || err.status === 404) void cx.reload()
    return null
  } finally { busy = false }
}

const size = (n) => (n === 1 ? '1 byte' : n < 1000 ? `${n} bytes` : n < 1e6 ? `${Math.round(n / 1000)} kB` : `${(n / 1e6).toFixed(1)} MB`)
const chip = (f, among) => fileLink(f, html`${icon('file', 20)}<span class="el">${f.name}</span><small>${size(f.size)}</small>`, { among })
/** Files that came with something, to open or keep. */
export const files = (list) => (list?.length ? html`<ul class="jfl" aria-label="Files">${list.map((f) => html`<li>${chip(f, list)}</li>`)}</ul>` : '')
/** The files of something that can still be changed: open one, leave one out, add some. `save` gets the whole new list. */
export const filesOf = (list, save) => html`<div class="tg jfs"><ul class="jfl" aria-label="Files">${list.map((f) => html`<li key=${f.id}>${chip(f, list)}<button type="button" aria-label=${`Leave out ${f.name}`} onclick=${() => save(list.filter((x) => x !== f))}>${icon('close', 16)}</button></li>`)}</ul><label class="tx jfa">Add a file<input type="file" class="vh" multiple onchange=${async (_e, el) => { const more = [...el.files], l = [...list]; el.value = ''; await bring(l, more, () => {}); if (l.length > list.length) void save(l) }}></label></div>`
/** Files to send along: `list` is changed in place, `draw` draws the page again. */
export async function bring(list, from, draw) {
  for (const f of from) {
    if (list.length >= 20) { say('Twenty files are the most.', { bad: true }); break }
    try { list.push(await bringFile(f)) } catch (err) { if (err.status !== 401) say(err.message || 'The file could not be brought.', { bad: true }) }
    draw()
  }
}
export const clip = (list, draw) => html`<label class="btn jcl" data-tip="Add a file"><span class="vh">Add a file</span>${icon(CLIP)}<input type="file" class="vh" multiple onchange=${(_e, el) => { const l = [...el.files]; el.value = ''; void bring(list, l, draw) }}></label>`
export const chips = (list, draw) => (list.length ? html`<div class="tg jch">${list.map((f, i) => html`<span class="gdc" key=${f.id}><span class="el">${f.name}</span><button type="button" aria-label=${`Leave out ${f.name}`} onclick=${() => { list.splice(i, 1); draw() }}>${icon('close', 16)}</button></span>`)}</div>` : '')

/** "7", "730", "7:30" and "07.30" as "07:30"; '' when it is no time of a day. */
export function timeOf(t) {
  const m = /^\s*(\d{1,2})(?:\s*[:.h ]?\s*(\d{2}))?\s*$/.exec(t), h = Number(m?.[1]), n = Number(m?.[2] ?? 0)
  return m && h < 24 && n < 60 ? `${String(h).padStart(2, '0')}:${String(n).padStart(2, '0')}` : ''
}
/** A time of the day, with 24 hours as everywhere in the app; the browser's own field has twelve in some languages.
 *  `onchange` only gets a time that can be read. */
export const timeField = ({ id, value, onchange = () => {} }) => html`<input id=${id} class="fd tmf" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="07:30" value=${value} onchange=${(_e, t) => { const v = timeOf(t.value); if (v) { t.value = v; onchange(v) } else { t.value = value; say('Write a time such as 07:30.', { bad: true }) } }}>`
/** Copies, also where the page has no right to the clipboard: over plain http it has none. */
export async function copy(text) {
  try { await navigator.clipboard.writeText(text) } catch {
    const t = document.createElement('textarea'), had = document.activeElement
    t.value = text; t.className = 'vh'; document.body.append(t); t.select()
    const ok = document.execCommand('copy'); t.remove(); had?.focus({ preventScroll: true })
    if (!ok) return say('It could not be copied.', { bad: true })
  }
  say('Copied.')
}
/** Keeps a text as a file on the person's computer. */
export function keep(name, text) {
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }))
  a.href = url; a.download = `${name.replace(/[^\p{L}\p{N} ,.-]+/gu, '').trim().slice(0, 60) || 'Result'}.md`
  a.click(); setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

// ---- jobs that come again, and what somebody may use
export const EACH = 'mon,tue,wed,thu,fri,sat,sun', WORK = 'mon,tue,wed,thu,fri', END = 'sat,sun'
const DAY_NAMES = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' }
export const daysSay = (key) => (key === EACH ? 'Every day' : key === WORK ? 'On workdays' : key === END ? 'At weekends' : key.includes(',') ? `On ${and(key.split(',').map((d) => DAY_NAMES[d].slice(0, 3)))}` : `Every ${DAY_NAMES[key]}`)
export const dayOptions = (now) => [...new Set([EACH, WORK, END, ...Object.keys(DAY_NAMES), now])].map((value) => ({ value, label: daysSay(value) }))
/** The choices of when a project without an end is taken up, and when it reports. `set` gets what was changed. */
export const rhythmPicks = (r, set, id = 'rt') => html`<label>Works on it ${pick({ value: r.days.join(), label: 'Works on it', options: dayOptions(r.days.join()), onchange: (v) => set({ days: v.split(',') }) })}</label><label>at ${timeField({ id, value: r.time, onchange: (v) => set({ time: v }) })}</label><label>Reports to you ${pick({ value: r.report, label: 'Reports to you', options: Object.keys(DAY_NAMES).map((value) => ({ value, label: daysSay(value).toLowerCase().replace(/ (.)/, (x) => x.toUpperCase()) })), onchange: (v) => set({ report: v }) })}</label>`
const MOST = ['2', '4', '10', '20', '50', '']

/** In what somebody's use is counted: dollars, parts of the plan's week, or hours awake where neither is known. */
export const KINDS_OF = { money: 'most', plan: 'mostWeek', time: 'mostHours' }
export const paidBy = (ids) => { const l = new Set(ids.map((id) => byId(id)?.pays).filter(Boolean)); return l.size ? l : new Set(['money']) }
const LIMITS = {
  money: { list: MOST, label: 'May use, in dollars', says: (v) => `up to $${v}` },
  plan: { list: ['0.05', '0.1', '0.2', '0.5', ''], label: 'May use, of your plan’s week', says: (v) => `${Math.round(v * 1000) / 10}% of your plan’s week` },
  time: { list: ['5', '10', '20', '50', ''], label: 'May use, in hours awake', says: (v) => `${v} hours awake` },
}
/** The lists to choose how much a project may use, one for each way its people are paid. `now(kind)`: its limit, null for none; `over(kind)`: what is used already. */
export const limitPicks = (kinds, now, over, onchange, id) => ['money', 'plan', 'time'].filter((k) => kinds.has(k)).map((k, i) => {
  const L = LIMITS[k], v = now(k), values = [...new Set([...L.list, ...(v == null ? [] : [String(v)])])].filter((x) => x === '' || Number(x) > over(k)).sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a - b))
  return pick({ id: i ? undefined : id, value: v == null ? '' : String(v), label: kinds.size > 1 ? L.label : 'May use', options: values.map((x) => ({ value: x, label: x ? L.says(x) : 'as much as it takes' })), onchange: (x) => onchange(k, x === '' ? null : Number(x)) })
})

export async function remove(cx, j) {
  if (!await ask({ title: 'Take it off the list?', text: 'Its results and files go with it. This can’t be undone.', yes: 'Take it off', no: 'Keep it', red: true })) return false
  const gone = await change({ reload: async () => {} }, () => del(`/jobs/${j.id}`), { words: 'It is off the list.' })
  if (gone) cx.go('work')
  void cx.reload()
  return !!gone
}

/** Its program has stopped: nothing reaches it until that is started again. One on a task has no program of its own. */
export const halts = (c) => c?.reach?.why === 'stopped' && !c.onTask && stateOf(c).is !== 'paused'
/** When one begins with what it was just given. */
export function beginsWhen(c, n, does) {
  const s = stateOf(c)
  if (s.is === 'paused') return `${n} is on pause. It ${does} when the pause is over.`
  if (halts(c)) return html`The program of ${n} does not run, so this waits until it is started again. <a href=${href('home', { c: c.id })}>See ${n}</a>`
  return s.is === 'awake' ? `${n} is awake. This takes a few minutes.` : `${n} has to wake up for this, so it takes a few minutes. In its hours for sleep it waits.`
}
