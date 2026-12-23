// Story: a stretch of its life you can zoom, from a few hours to its whole life. A big dial for the shape of its
// days, bars for time awake, a strip of every wake, and each wake told as a thread of what it thought and did.
import { daySvg } from './dial.js'
import { $, el, getJson, home, hrefFor, clock, minOfDay, midnight, dur, dateLong, dateShort, dayShort, dayLong, DAY, HOUR } from './util.js'
import { S, arcsFor, madeFrom, projectNode, markSeen } from './app.js'
import { thread, wakeTitle } from './thread.js'
import { windowFor, zoom, pan, buckets, ticks, at, canGoForward } from './timeline.js'

let win = null // the window shown: {from, to, range}
let picked = null // the chosen wake's id
const known = new Map() // every wake fetched so far, by id
let oldest = Infinity // the oldest wake id fetched by paging
let noMore = false
const MAX_WAKES = 80

const bornAt = () => S.now?.creature?.bornAt ?? Math.min(...[...known.values()].map((w) => w.startedAt), S.now?.at ?? Date.now())

/** Forget the last creature's wakes, before watching another. */
export function resetStory() { win = null; picked = null; known.clear(); oldest = Infinity; noMore = false; detailFor = null }

export function initStory() {
  $('day-prev').addEventListener('click', () => move(pan(win, -1, S.now.at)))
  $('day-next').addEventListener('click', () => move(pan(win, 1, S.now.at)))
  $('tl-in').addEventListener('click', () => move(zoom(win, 0.5, S.now.at, bornAt())))
  $('tl-out').addEventListener('click', () => move(zoom(win, 2, S.now.at, bornAt())))
  for (const b of $('tl-range').querySelectorAll('button')) {
    b.addEventListener('click', () => move(windowFor(b.dataset.range, S.now.at, bornAt())))
  }
}

async function move(w) {
  win = w
  picked = null
  await fill()
  render()
}

export async function showStory(sub) {
  markSeen()
  const wanted = /^\d+$/.test(sub) ? Number(sub) : null
  try { [S.week, S.today] = await Promise.all([getJson('/api/week'), getJson('/api/today')]) } catch { /* show what we have */ }
  for (const w of S.week?.wakes ?? []) known.set(w.id, { ...known.get(w.id), ...w })
  if (!win) win = windowFor('day', S.now.at, bornAt())
  if (wanted !== null) {
    const w = known.get(wanted)
    if (w) { picked = w.id; if (w.startedAt < win.from || w.startedAt >= win.to) win = windowFor('day', w.startedAt, bornAt()) }
  }
  await fill()
  render()
}

/** Page back through older wakes until the window is covered. */
async function fill() {
  for (let pages = 0; pages < 60 && !noMore && win.from < Math.min(...[...known.values()].map((w) => w.startedAt), Infinity); pages++) {
    let data
    try { data = await getJson(`/api/wakes${Number.isFinite(oldest) ? `?before=${oldest}` : ''}`) } catch { return }
    const rows = data.wakes ?? []
    if (!rows.length) { noMore = true; return }
    for (const w of rows) { if (!known.has(w.id)) known.set(w.id, w); oldest = Math.min(oldest, w.id) }
    if (rows.length < 30) noMore = true
  }
}

const endWords = (w) => (w.why ? `ended early: ${w.why}` : w.status === 'error' ? 'ended in error' : /cut|limit|timeout/.test(w.status ?? '') ? 'cut off at its limit' : 'rested')
const withToday = (w) => ({ ...w, ...((S.today?.wakes ?? []).find((x) => x.id === w.id) ?? {}), kind: w.kind })
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`

function heading(t) {
  const { from, to, range } = win
  if (range === 'day' && to - from <= DAY + 2 * HOUR) {
    const d = Math.round((midnight(t) - from) / DAY)
    return [d === 0 ? 'Today' : d === 1 ? 'Yesterday' : dayLong(from + HOUR), dateLong(from + HOUR)]
  }
  if (range === 'life') return ['Its whole life', `${dateShort(from)} to ${to >= t - HOUR ? 'now' : dateShort(to)}`]
  if (range === 'hours') return [`${clock(from)} to ${clock(to)}`, dateLong(from)]
  const days = Math.round((to - from) / DAY)
  const label = to >= t - HOUR ? (days === 7 ? 'This week' : `The last ${days} days`) : `${days} days`
  return [label, `${dateShort(from)} to ${dateShort(to - 1)}`]
}

function render() {
  const n = S.now
  if (!n || !win) return
  const t = n.at
  const life = bornAt()
  const [h, sub] = heading(t)
  $('story-h').textContent = h
  $('story-date').textContent = sub
  for (const b of $('tl-range').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.range === win.range))
  $('day-prev').disabled = win.from <= life
  $('day-next').disabled = !canGoForward(win, t)
  $('tl-in').disabled = win.to - win.from <= HOUR
  $('tl-out').disabled = win.from <= life && win.to >= t - HOUR

  const all = [...known.values()].map(withToday)
  const inWin = all.filter((w) => (w.endedAt ?? t) > win.from && w.startedAt < win.to)
  const wakes = inWin.filter((w) => w.kind !== 'sleep')

  // the big dial: one day as it was, or for a longer stretch every day laid over each other
  const oneDay = win.to - win.from <= DAY + 2 * HOUR
  const dayFrom = oneDay ? midnight(win.from + HOUR) : null
  let arcs = { wakes: [], sleeps: [] }
  if (oneDay) arcs = arcsFor(inWin, dayFrom, Math.min(t, dayFrom + DAY))
  else for (let d = midnight(win.from); d < win.to; d = midnight(d + DAY + DAY / 2)) {
    const a = arcsFor(inWin, d, Math.min(t, d + DAY)); arcs.wakes.push(...a.wakes); arcs.sleeps.push(...a.sleeps)
  }
  const dial = $('story-dial')
  dial.innerHTML = daySvg({ wakes: arcs.wakes.map((a) => ({ a: a.a, b: a.b, live: a.live })), sleeps: arcs.sleeps.map((a) => ({ a: a.a, b: a.b, live: a.live })), now: oneDay && dayFrom === midnight(t) ? minOfDay(t) : null })
  dial.classList.toggle('is-many', !oneDay)
  dial.firstElementChild?.setAttribute('aria-label', oneDay ? `${h}: ${plural(wakes.length, 'wake')} on a 24-hour ring` : `${plural(wakes.length, 'wake')} laid on one 24-hour ring`)
  $('dial-cap').textContent = oneDay ? 'Its day as a clock: midnight at the top.' : 'Every day in this stretch laid on one clock: where wakes pile up is when it tends to be awake.'

  // bars: time awake per hour, day or week, each one a step into that stretch
  const bs = buckets(win, inWin, t)
  const top = Math.max(...bs.map((b) => b.awake + b.asleep), 1)
  const labelEvery = Math.ceil(bs.length / (matchMedia('(min-width: 800px)').matches ? 12 : 6))
  const bucketName = (b) => (b.step < DAY ? clock(b.from) : b.step === DAY ? (bs.length <= 7 ? dayShort(b.from) : dateShort(b.from)) : `week of ${dateShort(b.from)}`)
  $('week').replaceChildren(...bs.map((b) => {
    const li = el('li')
    const btn = el('button', 'tbar')
    btn.type = 'button'
    btn.style.setProperty('--f', String(b.awake / top))
    btn.style.setProperty('--s', String(b.asleep / top))
    btn.classList.toggle('is-now', b.from <= t && t < b.to)
    btn.setAttribute('aria-label', `${bucketName(b)}: ${b.awake ? `awake ${dur(b.awake)}` : 'not awake'}${b.wakes ? `, ${plural(b.wakes, 'wake')}` : ''}${b.asleep ? `, long sleep ${dur(b.asleep)}` : ''}`)
    btn.title = btn.getAttribute('aria-label')
    btn.append(el('span', 'bar-s'), el('span', 'bar-a'))
    btn.addEventListener('click', () => move(b.step >= DAY ? windowFor(b.step === DAY ? 'day' : 'week', b.to - HOUR, bornAt()) : { from: b.from - 2 * b.step, to: Math.min(b.to + 2 * b.step, Math.ceil(t / HOUR) * HOUR), range: 'hours' }))
    li.append(btn)
    return li
  }))
  $('bar-labels').replaceChildren(...bs.map((b, i) => el('li', '', i % labelEvery === 0 ? bucketName(b) : '')))
  const awake = bs.reduce((a, b) => a + b.awake, 0)
  const busiest = bs.reduce((a, b) => (b.awake > a.awake ? b : a), bs[0])
  $('week-sum').textContent = awake ? `${dur(awake)} awake in all · most ${bs[0].step < DAY ? `at ${clock(busiest.from)}` : bs[0].step === DAY ? `on ${dateShort(busiest.from)}` : `in the week of ${dateShort(busiest.from)}`}` : 'Not awake in this stretch.'

  // the strip: every wake and sleep in the window, to scale
  const strip = $('strip-in')
  strip.replaceChildren()
  for (const w of inWin) {
    const a = at(win, w.startedAt), b = at(win, w.endedAt ?? t)
    const s = el('button', `tl-w${w.kind === 'sleep' ? ' is-sleep' : ''}${w.id === picked ? ' is-pick' : ''}`)
    s.type = 'button'
    s.style.setProperty('left', `${a}%`)
    s.style.setProperty('width', `${Math.max(b - a, 0.4)}%`)
    s.setAttribute('aria-label', `${clock(w.startedAt)}: ${wakeTitle(w)}`)
    s.title = `${clock(w.startedAt)} · ${wakeTitle(w)}`
    s.addEventListener('click', () => pick(w.id))
    strip.append(s)
  }
  if (t >= win.from && t <= win.to) { const now = el('span', 'strip-now'); now.style.setProperty('left', `${at(win, t)}%`); strip.append(now) }
  $('strip-ticks').replaceChildren(...ticks(win, matchMedia('(min-width: 800px)').matches ? 8 : 4).map((k) => {
    const li = el('li', '', k.day ? (win.to - win.from > 21 * DAY ? dateShort(k.at) : dayShort(k.at)) : clock(k.at))
    li.style.setProperty('left', `${at(win, k.at)}%`)
    return li
  }))

  // what it made (phones only; the wide page shows it in the wake)
  const made = madeFrom(S.today, win.from, win.to).filter((m) => m.kind !== 'web').slice(0, 4)
  $('story-made-sec').hidden = !made.length
  $('story-made').replaceChildren(...made.map((m) => { const li = el('li'); li.append(el('b', '', m.title), el('code', '', m.sub)); return li }))

  // the sentence
  const sleeps = inWin.filter((w) => w.kind === 'sleep').length
  const goals = [...new Set(wakes.flatMap((w) => w.goals ?? []))]
  const bits = []
  bits.push(wakes.length ? `${plural(wakes.length, 'wake')}${sleeps ? sleeps === 1 ? ' and a long sleep' : ` and ${sleeps} long sleeps` : ''}` : sleeps ? 'Only its long sleep' : '')
  if (goals.length) bits.push(`it worked on ${goals.slice(0, 2).join(' and ')}`)
  if (made.length) bits.push(`made ${made.slice(0, 2).map((m) => m.title).join(' and ')}`)
  const sum = bits.filter(Boolean)
  $('story-sum').textContent = sum.length ? `${sum.join(', ').replace(/^./, (c) => c.toUpperCase())}.` : (win.to >= t - HOUR ? 'Nothing yet.' : 'A quiet stretch.')

  // the wakes, newest first
  const list = inWin.filter((w) => w.kind === 'sleep' || w.startedAt >= win.from).sort((a, b) => b.startedAt - a.startedAt)
  $('story-empty').hidden = list.length > 0
  if (picked === null || !list.some((w) => w.id === picked)) picked = list.find((w) => w.kind !== 'sleep')?.id ?? list[0]?.id ?? null
  const multiDay = win.to - win.from > DAY + 2 * HOUR
  $('wakes').replaceChildren(...list.slice(0, MAX_WAKES).map((w) => {
    const li = el('li')
    const b = el('button', `wake-btn${w.kind === 'sleep' ? ' is-sleep' : ''}`)
    b.type = 'button'
    b.dataset.wake = String(w.id)
    b.setAttribute('aria-current', String(w.id === picked))
    const live = w.endedAt === null || w.endedAt === undefined
    const len = dur((w.endedAt ?? t) - w.startedAt)
    const meta = w.kind === 'sleep' ? (live ? 'going over its memories now' : `${len} · went over its memories`) : live ? `${len} so far · awake now` : `${len} · ${endWords(w)}`
    const body = el('span')
    body.append(el('span', 'wake-title', wakeTitle(w)), el('span', 'wake-meta', multiDay ? `${dateShort(w.startedAt)} · ${meta}` : meta))
    b.append(el('span', 'wake-time', clock(w.startedAt)), body)
    b.addEventListener('click', () => pick(w.id))
    li.append(b)
    return li
  }))
  if (list.length > MAX_WAKES) $('wakes').append(el('li', 'small t2 wakes-more', `And ${list.length - MAX_WAKES} more. Zoom in to see them.`))
  $('wake-detail').hidden = picked === null
  if (picked !== null) detail(list.find((w) => w.id === picked), t)

  // projects
  const pj = (S.today?.projects ?? []).filter((g) => g.status !== 'dropped' || g.lastTouched > t - 7 * DAY).slice(0, 8)
  $('projects').replaceChildren(...pj.map((g) => { const li = el('li'); li.append(projectNode(g)); return li }))
  $('projects-empty').hidden = pj.length > 0
}

function pick(id) {
  picked = id
  history.replaceState(null, '', hrefFor(`#/story/${id}`))
  render()
}

// ---- one wake, as a thread

const KIND_WORD = { thought: 'Thought', said: 'Said', decided: 'Decided' }

function rawToggle(li, e) {
  const raw = el('button', 'link-btn raw-btn', 'raw')
  raw.type = 'button'
  raw.setAttribute('aria-expanded', 'false')
  raw.setAttribute('aria-label', `Raw event at ${clock(e.at)}`)
  raw.addEventListener('click', () => {
    const open = li.querySelector(':scope > pre')
    if (open) { open.remove(); raw.setAttribute('aria-expanded', 'false'); return }
    li.append(el('pre', '', JSON.stringify({ type: e.type, at: e.at, payload: e.payload }, null, 2)))
    raw.setAttribute('aria-expanded', 'true')
  })
  return raw
}

function threadNode(item) {
  if (item.kind === 'run') {
    const li = el('li', 'th-run')
    const btn = el('button', 'th-run-btn')
    btn.type = 'button'
    btn.setAttribute('aria-expanded', 'false')
    btn.append(el('time', '', clock(item.at)), el('span', 'th-run-label', item.label), el('span', 'th-run-n', String(item.items.length)))
    const inner = el('ol', 'th-run-items')
    inner.hidden = true
    btn.addEventListener('click', () => {
      const open = inner.hidden
      inner.hidden = !open
      btn.setAttribute('aria-expanded', String(open))
      if (open && !inner.childElementCount) {
        inner.append(...item.items.map((x) => { const r = el('li'); r.append(el('time', '', clock(x.at)), el('span', '', x.text), rawToggle(r, x.e)); return r }))
      }
    })
    li.append(btn, inner)
    return li
  }
  const li = el('li', `th-${item.kind}`)
  li.append(el('time', '', clock(item.at)))
  const body = el('div', 'th-body')
  if (KIND_WORD[item.kind]) body.append(el('span', 'th-kind', KIND_WORD[item.kind]))
  body.append(el(item.kind === 'said' ? 'q' : 'p', 'th-text', item.text))
  li.append(body, rawToggle(li, item.e))
  return li
}

/** The engine's own thread, in the shapes threadNode draws. */
function fromServer(list) {
  return [...list].sort((a, b) => a.at - b.at).map((x) => {
    const e = { type: x.kind, at: x.at, payload: x }
    if (x.kind === 'tools') {
      const label = `${String(x.summary ?? '').replace(/^./, (c) => c.toUpperCase())}${x.cwd ? ` in ${home(x.cwd)}` : ''}`
      const items = (x.items ?? []).map((i) => ({ at: i.at, text: `${String(i.text ?? '').replace(/\/home\/creature(\/home)?(?=\/|\s|$)/g, '~')}${i.isError ? ' (failed)' : ''}`, e: { type: i.name, at: i.at, payload: i } }))
      return items.length === 1 ? { kind: 'act', at: x.at, text: items[0].text, e } : { kind: 'run', at: x.at, label, items }
    }
    return { kind: x.kind === 'decision' ? 'decided' : x.kind, at: x.at, text: x.text, e }
  }).filter((x) => x.kind === 'run' || x.text)
}

let detailFor = null
async function detail(w, t) {
  if (!w) return
  const box = $('wake-detail')
  const key = `${w.id}:${w.endedAt}`
  if (detailFor === key) return
  detailFor = key
  const live = w.endedAt === null || w.endedAt === undefined
  const head = el('p', 'wd-meta', [`${dateShort(w.startedAt)}, ${clock(w.startedAt)}`, live ? `${dur(t - w.startedAt)} so far` : dur(w.endedAt - w.startedAt), w.kind === 'sleep' ? 'its long sleep' : w.reason ? `woke for ${w.reason}` : null].filter(Boolean).join(' · '))
  const title = el('h2', 'wd-title', wakeTitle(w))
  box.replaceChildren(head, title, el('p', 'small t2', 'Loading what it did…'))
  let data
  try { data = await getJson(`/api/wakes/${w.id}`) } catch { box.lastChild.textContent = 'What it did can’t be read right now.'; detailFor = null; return }
  if (detailFor !== key) return
  const events = data.events ?? []
  title.textContent = wakeTitle({ ...w, title: w.title ?? data.wake?.title }, events)
  const parts = []
  if (w.files?.length) parts.push(`wrote ${plural(w.filesTotal ?? w.files.length, 'file')}`)
  if (w.web) parts.push(`looked up ${plural(w.web, 'thing')}`)
  if (w.said?.length) parts.push(`said ${plural(w.said.length, 'thing')} aloud`)
  const items = data.thread ? fromServer(data.thread) : thread(events)
  const acts = items.reduce((a, x) => a + (x.kind === 'run' ? x.items.length : x.kind === 'act' ? 1 : 0), 0)
  const thoughts = items.filter((x) => x.kind === 'thought' || x.kind === 'said' || x.kind === 'decided').length
  if (!parts.length && acts) parts.push(`took ${plural(acts, 'step')}`)
  const sum = el('p', 'wd-sum', parts.length ? `It ${parts.join(', ').replace(/, ([^,]*)$/, ' and $1')}.` : '')
  const ol = el('ol', 'thread')
  ol.append(...items.map(threadNode))
  const kids = [head, title, sum]
  if (!thoughts && acts) kids.push(el('p', 'small t2 wd-quiet', 'It said nothing about its thinking in this wake; only what it did is shown.'))
  if (w.why && !live) kids.push(el('p', 'wd-why warn-t', `It ended early: ${w.why}.`))
  const did = (type, why) => events.some((e) => e.type === type && (!why || e.payload?.why === why))
  const stuck = events.find((e) => e.type === 'wake-stuck')?.payload?.text
  for (const [is, text] of [[did('wake-ending', 'quota'), 'What it may use was running out, so it was asked to finish.'], [did('wake-abort', 'rested'), 'It had already gone to rest when it was ended.'], [stuck, stuck], [did('cost-unknown'), 'What this wake cost is not known.']]) if (is) kids.push(el('p', 'small t2 wd-why', text))
  kids.push(ol)
  if (data.truncated) kids.push(el('p', 'small t2', 'Only its latest events are kept here.'))
  if (w.note && !live) {
    const note = el('div', 'wd-note')
    note.append(el('p', 'small t2', w.kind === 'sleep' ? 'What it took from the night' : 'Its note to itself on the way out'), el('q', '', w.note))
    kids.push(note)
  }
  box.replaceChildren(...kids)
}

