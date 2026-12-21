// Story: a day in plain words, the week as small dials, each wake with what it did, and its projects.
import { weekSvg } from './dial.js'
import { $, el, getJson, clock, minOfDay, midnight, dur, dateLong, dayShort, dayLong, home, DAY, MIN } from './util.js'
import { S, arcsFor, madeFrom, projectNode, markSeen } from './app.js'

let offset = 0 // days back from today
let picked = null // the chosen wake's id
let wanted = null // a wake asked for by the address
const MAX_LINES = 60

export function initStory() {
  $('day-prev').addEventListener('click', () => { offset = Math.min(6, offset + 1); picked = null; render() })
  $('day-next').addEventListener('click', () => { offset = Math.max(0, offset - 1); picked = null; render() })
}

export async function showStory(sub) {
  markSeen()
  wanted = /^\d+$/.test(sub) ? Number(sub) : null
  try { [S.week, S.today] = await Promise.all([getJson('/api/week'), getJson('/api/today')]) } catch { /* show what we have */ }
  if (wanted !== null) {
    const w = (S.week?.wakes ?? []).find((x) => x.id === wanted)
    if (w) { offset = Math.round((midnight(S.now.at) - midnight(w.startedAt)) / DAY); picked = w.id }
  }
  render()
}

const titleOf = (w) => {
  if (w.kind === 'sleep') return 'Long sleep'
  const note = (w.note ?? '').trim()
  if (note) { const s = note.split(/(?<=[.!?])\s/)[0]; return s.length > 90 ? `${s.slice(0, 88)}…` : s }
  return w.reason ? `Woke for ${w.reason}` : 'A wake'
}
const endWords = (w) => (w.status === 'error' ? 'ended in error' : /cut|limit|timeout/.test(w.status ?? '') ? 'cut off at its limit' : 'rested')

function daysOf(t) {
  const today = midnight(t)
  const out = []
  for (let i = 6; i >= 0; i--) {
    const from = midnight(today - i * DAY + DAY / 2) // a day back, kept at local midnight across a clock change
    const to = i === 0 ? today + DAY : midnight(from + DAY + DAY / 2)
    const list = (S.week?.wakes ?? []).filter((w) => (w.endedAt ?? t) >= from && w.startedAt < to)
    out.push({ i, from, to, list, wakes: list.filter((w) => w.kind !== 'sleep' && w.startedAt >= from) })
  }
  return out
}

function render() {
  const n = S.now
  if (!n) return
  const t = n.at
  const days = daysOf(t)
  const day = days[6 - offset]
  $('day-prev').disabled = offset >= 6
  $('day-next').disabled = offset <= 0
  $('story-h').textContent = offset === 0 ? 'Today' : offset === 1 ? 'Yesterday' : dayLong(day.from)
  $('story-date').textContent = dateLong(day.from)

  // the week
  const busiest = days.reduce((a, b) => (b.wakes.length > a.wakes.length ? b : a), days[0])
  const allSlept = days.slice(0, 6).every((d) => d.list.some((w) => w.kind === 'sleep'))
  $('week-sum').textContent = busiest.wakes.length
    ? `Busiest ${busiest.i === 0 ? 'today' : `on ${dayLong(busiest.from)}`}.${allSlept ? ' It had its long sleep every night.' : ''}`
    : 'A quiet week.'
  $('week').replaceChildren(...days.map((d) => {
    const li = el('li')
    const b = el('button')
    b.type = 'button'
    b.classList.toggle('is-today', d.i === 0)
    b.setAttribute('aria-current', String(d === day))
    const { wakes, sleeps } = arcsFor(d.list, d.from, Math.min(t, d.to))
    const dial = el('span'); dial.innerHTML = weekSvg({ wakes, sleeps })
    b.append(dial, el('span', 'wk-day', d.i === 0 ? 'Today' : dayShort(d.from)), el('span', 'wk-n', `${d.wakes.length} wake${d.wakes.length === 1 ? '' : 's'}`))
    b.setAttribute('aria-label', `${d.i === 0 ? 'Today' : dayLong(d.from)}: ${d.wakes.length} wake${d.wakes.length === 1 ? '' : 's'}`)
    b.addEventListener('click', () => { offset = d.i; picked = null; render() })
    li.append(b)
    return li
  }))

  // the day strip
  const end = Math.min(t, day.to)
  const { wakes, sleeps } = arcsFor(day.list, day.from, end)
  const strip = $('strip-in')
  strip.replaceChildren()
  for (const a of [...sleeps, ...wakes]) {
    const s = el('span', a.w.kind === 'sleep' ? 'is-sleep' : '', a.w.kind === 'sleep' && a.b - a.a > 60 ? 'long sleep' : '')
    s.style.setProperty('left', `${(a.a / 1440) * 100}%`)
    s.style.setProperty('width', `${(Math.max(a.b - a.a, 6) / 1440) * 100}%`)
    if (a.id === picked) s.classList.add('is-pick')
    strip.append(s)
  }
  if (offset === 0) { const now = el('span', 'strip-now'); now.style.setProperty('left', `${(minOfDay(t) / 1440) * 100}%`); strip.append(now) }

  // what it made
  const made = madeFrom(S.today, day.from, day.to).filter((m) => m.kind !== 'web').slice(0, 4)
  $('story-made-sec').hidden = !made.length
  $('story-made').replaceChildren(...made.map((m) => { const li = el('li'); li.append(el('b', '', m.title), el('code', '', m.sub)); return li }))

  // the summary, in a sentence
  const sl = day.list.find((w) => w.kind === 'sleep')
  const goals = [...new Set((S.today?.wakes ?? []).filter((w) => w.startedAt >= day.from && w.startedAt < day.to).flatMap((w) => w.goals ?? []))]
  const bits = []
  bits.push(day.wakes.length ? `${day.wakes.length} wake${day.wakes.length === 1 ? '' : 's'}${sl ? ' and a long sleep' : ''}` : sl ? 'Only its long sleep' : '')
  if (goals.length) bits.push(`it worked on ${goals.slice(0, 2).join(' and ')}`)
  if (made.length) bits.push(`made ${made.slice(0, 2).map((m) => m.title).join(' and ')}`)
  const sum = bits.filter(Boolean)
  $('story-sum').textContent = sum.length ? `${sum.join(', ').replace(/^./, (c) => c.toUpperCase())}.` : (offset === 0 ? 'Nothing yet today.' : 'A quiet day.')

  // the wakes, newest first
  const list = [...day.list].filter((w) => w.kind === 'sleep' || w.startedAt >= day.from).sort((a, b) => b.startedAt - a.startedAt)
  $('story-empty').hidden = list.length > 0 || offset !== 0
  if (picked === null || !list.some((w) => w.id === picked)) picked = list.find((w) => w.kind !== 'sleep')?.id ?? list[0]?.id ?? null
  $('wakes').replaceChildren(...list.map((w) => {
    const li = el('li')
    const b = el('button', `wake-btn${w.kind === 'sleep' ? ' is-sleep' : ''}`)
    b.type = 'button'
    b.dataset.wake = String(w.id)
    b.setAttribute('aria-current', String(w.id === picked))
    const live = w.endedAt === null || w.endedAt === undefined
    const len = dur((w.endedAt ?? t) - w.startedAt)
    const meta = w.kind === 'sleep' ? (live ? 'going over its memories now' : `${len} · went over its memories`) : live ? `${len} so far · awake now` : `${len} · ${endWords(w)}`
    const body = el('span')
    body.append(el('span', 'wake-title', titleOf(w)), el('span', 'wake-meta', meta))
    b.append(el('span', 'wake-time', clock(w.startedAt)), body)
    b.addEventListener('click', () => { picked = w.id; history.replaceState(null, '', `#/story/${w.id}`); render() })
    li.append(b)
    return li
  }))
  $('wake-detail').hidden = picked === null
  if (picked !== null) detail(list.find((w) => w.id === picked), t)

  // projects
  const pj = (S.today?.projects ?? []).filter((g) => g.status !== 'dropped' || g.lastTouched > t - 7 * DAY).slice(0, 8)
  $('projects').replaceChildren(...pj.map((g) => { const li = el('li'); li.append(projectNode(g)); return li }))
  $('projects-empty').hidden = pj.length > 0
}

/** One line per thing it did, in plain words. */
export function lineFor(e) {
  const p = e.payload ?? {}
  const i = p.input ?? {}
  const s = (v, n = 140) => { const x = String(v ?? '').trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x }
  switch (e.type) {
    case 'wake-start': return `Woke${p.reason ? `, for ${p.reason}` : ''}`
    case 'wake-end': return p.status === 'error' ? 'The wake ended in error' : 'Went back to sleep'
    case 'model-text': return `Said “${s(p.text)}”`
    case 'model-thinking': return `Reasoning the model exposed: ${s(p.text, 200)}`
    case 'said': return `Said aloud “${s(p.text)}”`
    case 'rested': return `Rested${p.note ? `: ${s(p.note)}` : ''}`
    case 'model-tool_call': {
      const name = String(p.name ?? '?').replace(/^mcp__[^_]+__/, '')
      switch (name) {
        case 'Write': return `Wrote ${home(i.file_path ?? '')}`
        case 'Edit': case 'MultiEdit': return `Changed ${home(i.file_path ?? '')}`
        case 'Read': return `Read ${home(i.file_path ?? '')}`
        case 'Bash': return `Ran ${s(i.command, 100)}`
        case 'WebSearch': return `Looked up “${s(i.query, 100)}”`
        case 'WebFetch': return `Opened ${s(i.url, 100)}`
        case 'say': return `Said “${s(i.text)}”`
        case 'remember': return `Remembered: ${s(i.text)}`
        case 'set_goal': return `Set itself a project: ${s(i.text)}`
        case 'update_goal': return 'Updated a project'
        case 'rest': return 'Decided to rest'
        default: return `Used ${name}`
      }
    }
    default: return null
  }
}

let detailFor = null
async function detail(w, t) {
  if (!w) return
  const box = $('wake-detail')
  const key = `${w.id}:${w.endedAt}`
  if (detailFor === key) return
  detailFor = key
  const live = w.endedAt === null || w.endedAt === undefined
  const head = el('p', 'wd-meta', [clock(w.startedAt), live ? `${dur(t - w.startedAt)} so far` : dur(w.endedAt - w.startedAt), w.kind === 'sleep' ? 'its long sleep' : w.reason ? `woke for ${w.reason}` : null].filter(Boolean).join(' · '))
  const title = el('h2', 'wd-title', titleOf(w))
  box.replaceChildren(head, title, el('p', 'small t2', 'Loading what it did…'))
  let data
  try { data = await getJson(`/api/wakes/${w.id}`) } catch { box.lastChild.textContent = 'What it did can’t be read right now.'; detailFor = null; return }
  if (detailFor !== key) return
  const tw = (S.today?.wakes ?? []).find((x) => x.id === w.id)
  const parts = []
  if (tw?.files?.length) parts.push(`wrote ${tw.filesTotal ?? tw.files.length} file${(tw.filesTotal ?? tw.files.length) === 1 ? '' : 's'}`)
  if (tw?.web) parts.push(`looked up ${tw.web} thing${tw.web === 1 ? '' : 's'}`)
  if (tw?.said?.length) parts.push(`said ${tw.said.length} thing${tw.said.length === 1 ? '' : 's'} aloud`)
  const sum = el('p', 'wd-sum', parts.length ? `It ${parts.join(', ').replace(/, ([^,]*)$/, ' and $1')}.` : '')
  const rows = (data.events ?? []).map((e) => ({ e, line: lineFor(e) })).filter((r) => r.line)
  const ol = el('ol', 'wd-lines')
  const draw = (all) => {
    ol.replaceChildren(...(all ? rows : rows.slice(0, MAX_LINES)).map(({ e, line }) => {
      const li = el('li', e.type === 'model-thinking' ? 'is-thought' : '')
      const raw = el('button', 'link-btn raw-btn', 'raw')
      raw.type = 'button'
      raw.setAttribute('aria-expanded', 'false')
      raw.setAttribute('aria-label', `Raw event at ${clock(e.at)}`)
      raw.addEventListener('click', () => {
        const open = li.querySelector('pre')
        if (open) { open.remove(); raw.setAttribute('aria-expanded', 'false'); return }
        li.append(el('pre', '', JSON.stringify({ type: e.type, at: e.at, payload: e.payload }, null, 2)))
        raw.setAttribute('aria-expanded', 'true')
      })
      li.append(el('time', '', clock(e.at)), el('span', '', line), raw)
      return li
    }))
  }
  draw(false)
  const kids = [head, title, sum, ol]
  if (rows.length > MAX_LINES) {
    const more = el('button', 'link-btn wd-more', `Show all ${rows.length}`)
    more.type = 'button'
    more.addEventListener('click', () => { draw(true); more.remove() })
    kids.push(more)
  }
  if (data.truncated) kids.push(el('p', 'small t2', 'Only its latest events are kept here.'))
  if (w.note && !live) {
    const note = el('div', 'wd-note')
    note.append(el('p', 'small t2', w.kind === 'sleep' ? 'What it took from the night' : 'Its note to itself on the way out'), el('q', '', w.note))
    kids.push(note)
  }
  box.replaceChildren(...kids)
  void MIN
}
