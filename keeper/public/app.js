// Every piece of creature or server text goes through textContent. Never innerHTML.
import { draw } from '/graph.js'
import { dayline, toHHMM, span } from '/day.js'
import { tips } from '/tips.js'
const $ = (id) => document.getElementById(id)
const el = (tag, cls, text) => {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (text !== undefined && text !== null) n.textContent = String(text)
  return n
}
const clear = (n) => { while (n.firstChild) n.removeChild(n.firstChild) }

const fmtTime = (ms) => new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
function rel(ms, now) {
  const d = Math.round((ms - now) / 60000)
  const a = Math.abs(d)
  const span = a < 1 ? 'a moment' : a < 90 ? `${a} min` : a < 48 * 60 ? `${Math.round(a / 60)} h` : `${Math.round(a / 1440)} d`
  return a < 1 ? 'just now' : d > 0 ? `in ${span}` : `${span} ago`
}
const pct = (v) => `${Math.round(v * 100)}%`

async function api(path, opts) {
  const res = await fetch(path, opts)
  if (res.status === 401 && path !== '/login') { showLogin(); throw new Error('login required') }
  return res
}
const getJson = async (path) => (await api(path)).json()
const postJson = async (path, body) => {
  const res = await api(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return res.json().catch(() => ({ ok: false, error: `unexpected reply (${res.status})` }))
}

// ---- login
function showLogin() { $('app').hidden = true; $('login').hidden = false; $('password').focus() }
$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const res = await fetch('/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: $('password').value }) })
  if (res.ok) { $('password').value = ''; $('login-error').textContent = ''; start() }
  else $('login-error').textContent = res.status === 429 ? 'Too many attempts. Wait a minute.' : 'Wrong password.'
})

// ---- tabs: a tablist with roving focus. Arrow keys move along it; the view follows the focus.
let tab = 'now'
const tabButtons = () => [...document.querySelectorAll('.tabs [role="tab"]')]
function selectTab(name) {
  tab = name
  for (const b of tabButtons()) {
    const on = b.dataset.tab === name
    b.setAttribute('aria-selected', String(on))
    b.tabIndex = on ? 0 : -1
  }
  for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== `tab-${name}`
  document.querySelector(`.tabs button[data-tab="${name}"]`)?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  refresh()
}
for (const b of tabButtons()) b.addEventListener('click', () => selectTab(b.dataset.tab))
document.querySelector('.tabs').addEventListener('keydown', (e) => {
  const list = tabButtons()
  const i = list.indexOf(document.activeElement)
  if (i < 0) return
  const j = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: list.length - 1 }[e.key]
  if (j === undefined) return
  e.preventDefault()
  const next = list[(j + list.length) % list.length]
  next.focus()
  next.click()
})

/** A view's loading, empty and error states share one look. */
function placeholder(box, kind, text) {
  clear(box)
  box.append(el('p', kind === 'error' ? 'empty error-state' : kind === 'loading' ? 'empty loading' : 'empty', text))
}
const failed = (box, what) => () => { if (!box.querySelector(':not(.empty)')) placeholder(box, 'error', `Could not load ${what}. It tries again with the next update.`) }

// ---- now
const ALERT_PREFIX = {
  chain: 'History broken. ', tampered: 'Journal tampered. ', login: 'Login problem. ', 'pause-undone': 'Pause undone. ',
  gap: 'Recording gap. ', sensors: 'Sensors silent. ', mirror: 'Mirror. ', unmentioned: 'Unmentioned activity. ',
}
let lastShot = null
let paused = null
let lastWakeId = null
const STATES = { asleep: 'Asleep', paused: 'Paused', 'cant-think': "Can't think", waiting: 'Waiting', limit: 'Out of usage', awake: 'Awake' }
const toolName = (n) => String(n).replace(/^mcp__[^_]+__/, '')
function renderNow(n) {
  const now = n.at
  clear($('alerts'))
  for (const a of n.alerts) {
    const d = el('div', 'alert')
    d.setAttribute('role', 'alert')
    d.dataset.kind = a.kind
    d.append(el('b', '', ALERT_PREFIX[a.kind] ?? 'Alert. '), document.createTextNode(a.text))
    if (a.kind === 'unmentioned') {
      d.classList.add('go')
      d.tabIndex = 0
      d.addEventListener('click', () => selectTab('saidvsdid'))
      d.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectTab('saidvsdid') } })
    }
    $('alerts').append(d)
  }
  $('all-clear').hidden = n.alerts.length > 0
  const { lifecycle, decision, tool } = n.activity
  const awake = lifecycle && lifecycle.type === 'wake-start'
  let head = 'No activity yet'
  let sub = 'Nothing has been recorded. Wren starts on its first wake.'
  let state = 'quiet'
  if (awake) {
    head = 'Awake'; state = 'awake'
    sub = `Woke ${rel(lifecycle.at, now)}` + (tool && tool.at >= lifecycle.at ? `. Last used ${toolName(tool.name)} ${rel(tool.at, now)}.` : '.')
  } else if (decision) {
    head = STATES[decision.decision] ?? String(decision.decision)
    state = decision.decision === 'awake' ? 'awake' : decision.decision === 'cant-think' || decision.decision === 'limit' ? 'trouble' : 'rest'
    sub = decision.reason ? `${decision.reason[0].toUpperCase()}${decision.reason.slice(1)}, ${rel(decision.at, now)}.` : `Last checked ${rel(decision.at, now)}.`
  } else if (lifecycle) { head = 'Asleep'; state = 'rest'; sub = `Since ${rel(lifecycle.at, now)}.` }
  $('activity').textContent = head
  $('activity-sub').textContent = sub
  document.body.dataset.state = state

  document.body.dataset.mood = moodBand(n.mood)
  $('mood').textContent = n.mood ? n.mood.label : 'Mood unknown'
  $('mood-sub').textContent = n.mood ? [n.mood.note, rel(n.mood.at, now)].filter(Boolean).join(', ') : ''

  $('next-wake').textContent = n.nextWakeAt ? rel(n.nextWakeAt, now) : awake ? 'Now' : 'Not set'
  $('next-wake-sub').textContent = n.nextWakeAt ? fmtTime(n.nextWakeAt) : awake ? 'It is awake.' : 'It wakes for a message or the schedule.'

  renderEnergy(n.energy, now)
  renderDay(n.day ?? [], now, awake)

  const w = n.wake
  lastWakeId = w ? w.id : null
  $('last-wake').textContent = w ? `#${w.id} ${w.reason}` : 'No wakes yet'
  $('last-wake-sub').textContent = w ? (w.note || w.status) : 'Its first wake shows here.'
  $('last-open').hidden = !w
  $('brain-note').textContent = n.brain === 'ok' ? '' : 'The brain is not readable right now. Mood, energy and wakes return when it is.'

  if (n.shot) {
    if (n.shot.at !== lastShot) { lastShot = n.shot.at; $('shot-img').src = `/api/shot/latest?t=${n.shot.at}` }
    $('shot-img').hidden = false; $('shot-empty').hidden = true
    $('shot-at').textContent = rel(n.shot.at, now)
  } else { $('shot-img').hidden = true; $('shot-empty').hidden = false; $('shot-at').textContent = '' }

  paused = n.paused
  nowAt = n.at
  markNow()
  $('paused-state').textContent = n.paused === true ? 'Paused' : n.paused === false ? 'Running' : 'Not paused'
  $('paused-state').dataset.on = String(n.paused === true)
}
$('last-open').addEventListener('click', () => { if (lastWakeId !== null) { openWake = lastWakeId; selectTab('timeline') } })

/** The mood bands the page is tinted by. */
function moodBand(m) {
  if (!m || typeof m.valence !== 'number') return 'unknown'
  const v = m.valence, a = typeof m.arousal === 'number' ? m.arousal : 0
  if (v >= 0.3) return a >= 0.5 ? 'bright' : 'content'
  if (v < -0.3) return a >= 0.5 ? 'tense' : 'low'
  return 'calm'
}
const NS = 'http://www.w3.org/2000/svg'
const svgEl = (tag, attrs) => { const x = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) x.setAttribute(k, String(v)); return x }
const pos = (e, name, frac) => e.style.setProperty(name, `${(Math.max(0, Math.min(1, frac)) * 100).toFixed(2)}%`)
const until = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 90 ? `${m} min` : m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days` }

/** One usage window as a bar: how much is used, against how much of the window's time has gone. */
function meter(label, w, lengthMs, now) {
  const box = el('div', 'meter')
  const live = w && w.resetsAt > now
  const used = live ? Math.max(0, Math.min(1, w.used)) : 0
  const gone = live ? 1 - (w.resetsAt - now) / lengthMs : 0
  const head = el('div', 'meter-head')
  head.append(el('span', 'meter-label', label), el('b', 'meter-value', w ? pct(used) : '?'))
  const bar = el('div', 'meter-bar')
  const fill = el('i', 'meter-fill' + (used >= 0.8 ? ' high' : ''))
  pos(fill, '--v', used)
  const tick = el('i', 'meter-time')
  pos(tick, '--v', gone)
  tick.title = 'Time gone in this window'
  bar.append(fill, tick)
  bar.setAttribute('role', 'img')
  bar.setAttribute('aria-label', w ? `${pct(used)} used, ${pct(gone)} of the time gone` : 'unknown')
  const foot = el('p', 'meter-foot')
  if (!w) foot.textContent = 'Not known yet.'
  else if (!live) foot.textContent = 'Reset. A fresh window starts with the next use.'
  else {
    const pace = used > gone + 0.1 ? 'Ahead of pace' : used < gone - 0.1 ? 'Under pace' : 'On pace'
    foot.textContent = `${pace}. Resets in ${until(w.resetsAt - now)}.`
  }
  box.append(head, bar, foot)
  return box
}
function renderEnergy(energy, now) {
  const e = $('energy')
  clear(e)
  const u = energy && energy.usage
  e.append(meter('Five-hour window', u ? u.fiveHour : null, 5 * 3_600_000, now), meter('This week', u ? u.week : null, 7 * 86_400_000, now))
  const own = el('div', 'own')
  const stat = (label, value) => { const d = el('div', 'stat'); d.append(el('b', '', value), el('span', '', label)); own.append(d) }
  if (energy) {
    stat("Wren's share of the week", pct(energy.ownWeek))
    stat('Its cost, last 7 days', `$${energy.ownCostUsd.toFixed(2)}`)
  } else stat('Energy', 'unknown')
  e.append(own)
  const key = el('p', 'meter-key')
  key.append(el('i', 'key-fill'), document.createTextNode('used '), el('i', 'key-time'), document.createTextNode('time gone'))
  e.append(key)
}

/** The last 24 hours as one strip: each wake is a mark you can open. */
function renderDay(day, now, awake) {
  const box = $('day-strip')
  clear(box)
  const from = now - 86_400_000
  const strip = el('div', 'strip')
  for (let h = 0; h <= 4; h++) { const g = el('i', 'strip-grid'); pos(g, '--x', h / 4); strip.append(g) }
  let awakeMs = 0, cost = 0
  for (const w of day) {
    const a = Math.max(w.startedAt, from), b = Math.min(w.endedAt ?? now, now)
    awakeMs += Math.max(0, b - a); cost += w.costUsd
    const m = el('button', `strip-wake ${w.kind === 'sleep' ? 'is-sleep' : ''}${w.endedAt === null ? ' is-live' : ''}${w.status === 'error' ? ' is-error' : ''}`)
    m.type = 'button'
    m.dataset.wake = w.id
    pos(m, '--a', (a - from) / 86_400_000); pos(m, '--w', Math.max(b - a, 0) / 86_400_000)
    m.setAttribute('aria-label', `${w.kind === 'sleep' ? 'Sleep' : 'Wake'} #${w.id}, ${fmtTime(w.startedAt)}, ${Math.max(1, Math.round((b - a) / 60000))} min, $${w.costUsd.toFixed(2)}`)
    m.title = m.getAttribute('aria-label')
    m.addEventListener('click', () => { openWake = w.id; selectTab('timeline') })
    strip.append(m)
  }
  const nowMark = el('i', 'strip-now'); strip.append(nowMark)
  const axis = el('div', 'strip-axis')
  for (let h = 0; h <= 4; h++) {
    const t = el('span', '', h === 4 ? 'now' : new Date(from + h * 6 * 3_600_000).toLocaleTimeString([], { hour: 'numeric' }))
    pos(t, '--x', h / 4); axis.append(t)
  }
  box.append(strip, axis)
  const wakes = day.filter((w) => w.kind !== 'sleep').length, sleeps = day.length - wakes
  $('day-sum').textContent = day.length
    ? `${wakes} wake${wakes === 1 ? '' : 's'}${sleeps ? `, ${sleeps} sleep${sleeps === 1 ? '' : 's'}` : ''}, ${span(Math.max(1, Math.round(awakeMs / 60000)))} up, $${cost.toFixed(2)}`
    : awake ? 'Awake now' : 'No wakes in the last day'
  const key = el('p', 'meter-key')
  key.append(el('i', 'key-wake'), document.createTextNode('wake '), el('i', 'key-sleep'), document.createTextNode('long sleep '))
  box.append(key)
}

// ---- timeline
function dayName(ms) {
  const d = new Date(ms), t = new Date(nowAt ?? Date.now())
  const key = (x) => x.toDateString()
  if (key(d) === key(t)) return 'Today'
  if (key(d) === key(new Date(t.getTime() - 86_400_000))) return 'Yesterday'
  return d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })
}
let wakes = []
let openWake = null
async function loadWakes(more) {
  const before = more && wakes.length ? wakes[wakes.length - 1].id : ''
  const data = await getJson(`/api/wakes${before ? `?before=${before}` : ''}`)
  wakes = more ? wakes.concat(data.wakes) : data.wakes
  const list = $('wake-list')
  clear(list)
  if (data.brain === 'unavailable' && !wakes.length) list.append(el('p', 'empty error-state', 'The brain is not readable right now. Wakes return when it is.'))
  else if (!wakes.length) list.append(el('p', 'empty', 'No wakes yet. Each wake and sleep shows here as it happens.'))
  let lastDay = ''
  for (const w of wakes) {
    const day = dayName(w.startedAt)
    if (day !== lastDay) { list.append(el('h3', 'day-h', day)); lastDay = day }
    const b = el('button', 'wake' + (w.kind === 'sleep' ? ' is-sleep' : '') + (w.status === 'error' ? ' is-error' : ''))
    b.dataset.wake = w.id
    const time = el('div', 'wake-time')
    time.append(el('b', '', new Date(w.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })), el('span', '', w.endedAt ? span(Math.max(1, Math.round((w.endedAt - w.startedAt) / 60000))) : 'running'))
    const body = el('div', 'wake-body')
    const head = el('div', 'head'); head.append(el('span', 'reason', w.reason), el('span', 'wake-id', `#${w.id}`))
    body.append(head)
    if (w.kind === 'sleep') body.append(sleepLine(w.sleep))
    if (w.note) body.append(el('p', 'voice', w.note))
    const meta = el('div', 'wake-meta')
    meta.append(el('span', w.status === 'error' ? 'status-error' : 'status', w.status), el('span', '', `$${w.costUsd.toFixed(2)}`))
    if (w.actions.length) meta.append(el('span', '', `${w.actions.length} action${w.actions.length === 1 ? '' : 's'}: ${[...new Set(w.actions.map(toolName))].join(', ')}`))
    body.append(meta)
    b.append(time, el('i', 'wake-dot'), body)
    b.addEventListener('click', () => openStream(w))
    list.append(b)
  }
  $('more-wakes').hidden = data.wakes.length < 30
}
function sleepLine(s) {
  const d = el('div', 'sleep-line')
  d.append(el('span', 'tag', 'sleep'))
  if (!s) return d
  const st = el('span', `sleep-${s.status}`, s.status)
  d.append(st)
  if (s.status === 'applied' && s.applied && typeof s.applied === 'object') {
    d.append(el('span', 'note', Object.entries(s.applied).map(([k, v]) => `${v} ${k}`).join(', ')))
  } else if (s.status === 'invalid') {
    d.append(el('span', 'note', `changed nothing${s.error ? `: ${s.error}` : ''}`))
  } else if (s.error) d.append(el('span', 'note', s.error))
  return d
}
$('more-wakes').addEventListener('click', () => loadWakes(true))

const LABELS = { 'model-thinking': 'reasoning the model exposed', 'model-text': 'said', 'model-tool_result': 'tool result', 'model-usage': 'usage', prompt: 'prompt', decision: 'decision' }
function describe(e) {
  const p = e.payload
  const name = (n) => String(n).replace(/^mcp__[^_]+__/, '')
  if (e.type === 'model-tool_call' && p) return { label: `tool: ${name(p.name)}`, text: JSON.stringify(p.input, null, 1), mono: true }
  const label = LABELS[e.type] ?? e.type
  if (p && typeof p === 'object' && typeof p.text === 'string') return { label, text: p.text, plain: e.type !== 'prompt' }
  if (e.type === 'prompt' && p) return { label, text: `${p.system ?? ''}\n\n${p.prompt ?? ''}`.trim(), mono: true, fold: true }
  return { label, text: p === null || p === undefined ? '' : typeof p === 'string' ? p : JSON.stringify(p, null, 1), mono: true, fold: true }
}
async function openStream(w) {
  openWake = w.id
  const data = await getJson(`/api/wakes/${w.id}`)
  const info = data.wake ?? w
  $('wake-list').hidden = true; $('more-wakes').hidden = true; $('wake-detail').hidden = false
  $('tab-timeline').querySelector('.view-head').hidden = true
  $('detail-title').textContent = `#${info.id} ${info.reason}`
  $('detail-sub').textContent = `${fmtTime(info.startedAt)}${info.endedAt ? `, ${Math.round((info.endedAt - info.startedAt) / 60000)} min` : ', still running'}, ${info.status}, $${info.costUsd.toFixed(2)}`
  $('detail-note').textContent = info.note ?? ''
  $('detail-note').hidden = !info.note
  const s = $('stream')
  clear(s)
  for (const e of data.events) {
    const d = describe(e)
    const li = el('li')
    const label = el('div', 'label' + (e.type === 'model-thinking' ? ' thinking' : ''))
    label.append(el('span', '', d.label), el('time', '', new Date(e.at).toLocaleTimeString()))
    li.append(label)
    if (d.text) {
      const body = d.mono ? el('pre', '', d.text) : el('div', 'body plain', d.text)
      if (d.fold && d.text.length > 300) { const det = el('details'); det.append(el('summary', '', `${d.text.length} characters`), body); li.append(det) } else li.append(body)
    }
    s.append(li)
  }
}
$('back').addEventListener('click', () => { openWake = null; $('wake-detail').hidden = true; $('wake-list').hidden = false; $('tab-timeline').querySelector('.view-head').hidden = false; loadWakes(false) })

// ---- brain
let graph = null
let lastBrain = ''
let brainSeq = 0
let lastSelf = ''
let picked = null
let brainTimer = null
const shortDate = (ms) => new Date(ms).toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
const latestNote = (n) => el('p', 'note', `Showing the latest ${n}.`)
async function loadBrain() {
  const q = $('brain-q').value.trim()
  const slider = $('brain-at')
  const atEnd = !graph || slider.value === slider.max
  const params = new URLSearchParams()
  if (q) params.set('q', q)
  if (!atEnd) params.set('at', slider.value)
  const seq = ++brainSeq
  const data = await getJson(`/api/brain?${params}`)
  if (seq !== brainSeq) return // a newer request is in flight or done
  if (data.brain !== 'ok') {
    graph = null; lastBrain = ''
    $('graph-note').textContent = 'The brain is not readable right now, or has no memory history yet.'
    clear($('graph')); clear($('brain-list'))
    return
  }
  if (data.range.first !== null) {
    slider.min = String(data.range.first); slider.max = String(data.range.last)
    if (atEnd) slider.value = slider.max
  }
  slider.disabled = data.range.first === null
  $('brain-at-label').textContent = data.range.first === null ? 'now' : atEnd ? 'now' : shortDate(Number(slider.value))
  const sig = JSON.stringify(data)
  if (sig === lastBrain) return // a live tick with nothing new: keep the drawing as it is
  lastBrain = sig
  graph = data
  const cut = data.truncated && data.truncated.nodes
  $('graph-note').textContent = data.nodes.length
    ? `${data.nodes.length} memories, ${data.links.length} links${cut ? `. Showing the strongest ${data.nodes.length}.` : '.'}`
    : q ? 'Nothing matches.' : 'No memories yet.'
  drawGraph()
  const list = $('brain-list')
  clear(list)
  for (const n of data.nodes) {
    const b = el('button', 'node-item' + (n.archived ? ' archived' : ''))
    b.dataset.node = n.id
    b.append(el('span', `kind k-${n.kind}`, n.kind), el('span', 'text', n.text))
    b.addEventListener('click', () => pickNode(n))
    list.append(b)
  }
}
function drawGraph() { if (graph) draw($('graph'), graph.nodes, graph.links, { selected: picked, onPick: pickNode }) }
function pickNode(n) {
  picked = n.id
  for (const c of $('graph').querySelectorAll('circle')) c.classList.toggle('sel', Number(c.dataset.node) === n.id)
  const d = $('node-detail')
  clear(d)
  d.hidden = false
  d.append(el('h2', '', `${n.kind} #${n.id}${n.archived ? ', archived' : ''}`), el('p', 'big', n.text))
  const meta = [`strength ${typeof n.strength === 'number' ? n.strength.toFixed(2) : '?'}`]
  meta.push(typeof n.sourceWake === 'number' ? `made in wake #${n.sourceWake}` : 'made in no recorded wake')
  if (n.createdAt) meta.push(shortDate(n.createdAt))
  d.append(el('p', 'note', meta.join(', ')))
  const btn = el('button', '', 'Where did this come from?')
  btn.id = 'origin-btn'
  btn.addEventListener('click', () => loadOrigin(n.id).catch(() => {}))
  d.append(btn)
  const o = $('origin'); clear(o); o.hidden = true
}
const wakeText = (w) => w ? `wake #${w.id} (${w.kind === 'sleep' ? 'sleep' : w.reason}, ${shortDate(w.startedAt)})` : 'no recorded wake'
function originItem(node, wake, extra) {
  const li = el('li')
  const b = el('button', 'origin-node')
  b.dataset.node = node.id
  b.append(el('span', 'text', `[${node.kind}] ${node.text}`), el('span', 'note', wakeText(wake)))
  b.addEventListener('click', () => { if (tab !== 'brain') selectTab('brain'); pickNode(node); $('node-detail').scrollIntoView({ block: 'nearest' }) })
  li.append(b)
  if (extra) li.append(extra)
  return li
}
function originTree(o) {
  const li = originItem(o.node, o.wake)
  if (o.sources.length) { const ol = el('ol'); for (const s of o.sources) ol.append(originTree(s)); li.append(ol) }
  return li
}
async function loadOrigin(id, o = $('origin')) {
  let data
  try { data = await (await api(`/api/brain/nodes/${id}/origin`)).json() } catch {
    clear(o); o.hidden = false; o.append(el('li', 'note error', 'Could not load where this came from. Try again.')); return
  }
  clear(o); o.hidden = false
  const t = data.truncated ?? {}
  if (data.brain !== 'ok' || !data.node) { o.append(el('li', 'note', data.error ?? 'The brain is not readable right now.')); return }
  const extra = el('div')
  if (data.revisions.length) {
    const rl = el('ol', 'revisions')
    for (const v of data.revisions) rl.append(revItem(v))
    extra.append(el('p', 'note', `${data.revisions.length} revision${data.revisions.length === 1 ? '' : 's'}`), rl)
    if (t.revisions) extra.append(latestNote(data.revisions.length))
  }
  if (data.changes.length) {
    extra.append(el('p', 'note', 'History: ' + data.changes.map((c) => `${c.action}${c.wakeId ? ` in wake #${c.wakeId}` : ''}`).join(', ')))
    if (t.changes) extra.append(latestNote(data.changes.length))
  }
  const root = originItem(data.node, data.wake, extra)
  root.classList.add('root')
  const kids = data.sources.length ? data.sources : data.wakeEpisodes.map((n) => ({ node: n, wake: data.wake, sources: [] }))
  if (kids.length) {
    const ol = el('ol')
    for (const s of kids) ol.append(originTree(s))
    root.append(el('p', 'note', data.sources.length ? 'Came from:' : 'Made in a wake with these episodes:'), ol)
  } else root.append(el('p', 'note', 'Nothing recorded before it.'))
  o.append(root)
}
function revItem(v) {
  const li = el('li')
  li.append(el('div', 'rev', `${v.before} \u2192 ${v.after}`))
  li.append(el('div', 'note', [v.why, shortDate(v.at), typeof v.sourceWake === 'number' ? `wake #${v.sourceWake}` : ''].filter(Boolean).join(', ')))
  return li
}
$('brain-q').addEventListener('input', () => { clearTimeout(brainTimer); brainTimer = setTimeout(() => loadBrain().catch(() => {}), 250) })
$('brain-at').addEventListener('input', () => { const s = $('brain-at'); $('brain-at-label').textContent = s.value === s.max ? 'now' : shortDate(Number(s.value)) })
$('brain-at').addEventListener('change', () => loadBrain().catch(() => {}))

// ---- self
async function loadSelf() {
  const data = await getJson('/api/self')
  const sig = JSON.stringify(data)
  if (sig === lastSelf) return // nothing new: keep open revisions and the scroll position
  lastSelf = sig
  const open = new Set([...$('beliefs').querySelectorAll('li[data-node] details[open]')].map((d) => d.closest('li').dataset.node))
  for (const id of ['identity', 'beliefs', 'goals', 'mood-history']) clear($(id))
  if (data.brain !== 'ok') { $('self-note').textContent = 'The brain is not readable right now, or has no memory history yet.'; return }
  $('self-note').textContent = ''
  const t = data.truncated ?? {}
  for (const v of data.identity) {
    const li = el('li')
    li.append(el('div', 'note', `version ${v.version}, ${shortDate(v.createdAt)}${typeof v.sourceWake === 'number' ? `, wake #${v.sourceWake}` : ''}`), el('div', 'text', v.text))
    $('identity').append(li)
  }
  if (!data.identity.length) $('identity').append(el('li', 'note', 'No identity written yet.'))
  if (t.identity) $('identity').append(latestNote(data.identity.length))
  for (const b of data.beliefs) {
    const li = el('li')
    li.dataset.node = b.id
    li.append(el('div', 'text' + (b.archived ? ' archived' : ''), b.text), el('div', 'note', `strength ${Number(b.strength).toFixed(2)}${b.archived ? ', archived' : ''}`))
    if (b.revisions.length) {
      const det = el('details')
      det.append(el('summary', '', `${b.revisions.length} revision${b.revisions.length === 1 ? '' : 's'}`))
      const ol = el('ol', 'revisions')
      for (const v of b.revisions) ol.append(revItem(v))
      det.append(ol)
      if (b.revisionsTruncated) det.append(latestNote(b.revisions.length))
      det.open = open.has(String(b.id))
      li.append(det)
    }
    $('beliefs').append(li)
  }
  if (!data.beliefs.length) $('beliefs').append(el('li', 'note', 'No beliefs yet.'))
  if (t.beliefs) $('beliefs').append(el('p', 'note', `Showing the strongest ${data.beliefs.length}.`))
  for (const g of data.goals) {
    const li = el('li')
    li.append(el('div', 'text', g.text), el('div', 'note', [g.status, g.reason].filter(Boolean).join(': ')))
    $('goals').append(li)
  }
  if (!data.goals.length) $('goals').append(el('li', 'note', 'No goals yet.'))
  if (t.goals) $('goals').append(latestNote(data.goals.length))
  moodHistory(data.mood, t.mood)
}
function moodHistory(mood, cut) {
  const box = $('mood-history')
  const pts = mood.filter((m) => typeof m.valence === 'number')
  if (pts.length > 1) {
    const NS = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(NS, 'svg')
    svg.setAttribute('viewBox', '0 0 600 120'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('class', 'mood-chart')
    svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Valence over time')
    const t0 = pts[0].at, t1 = pts[pts.length - 1].at, span = t1 - t0 || 1
    const zero = document.createElementNS(NS, 'line')
    for (const [k, v] of Object.entries({ x1: 0, x2: 600, y1: 60, y2: 60, class: 'zero', 'vector-effect': 'non-scaling-stroke' })) zero.setAttribute(k, String(v))
    const line = document.createElementNS(NS, 'polyline')
    line.setAttribute('points', pts.map((m) => `${(((m.at - t0) / span) * 596 + 2).toFixed(1)},${(60 - Math.max(-1, Math.min(1, m.valence)) * 55).toFixed(1)}`).join(' '))
    line.setAttribute('vector-effect', 'non-scaling-stroke')
    svg.append(zero, line)
    box.append(svg, el('p', 'note', `Valence from ${shortDate(t0)} to ${shortDate(t1)}. Above the line is pleasant.`))
  }
  if (cut) box.append(latestNote(mood.length))
  const ol = el('ol', 'plain-list mood-list')
  for (const m of mood.slice(-30).reverse()) {
    const li = el('li')
    li.append(el('span', 'text', m.label), el('span', 'note', [m.note, shortDate(m.at)].filter(Boolean).join(', ')))
    ol.append(li)
  }
  if (!mood.length) ol.append(el('li', 'note', 'No mood recorded yet.'))
  box.append(ol)
}

// ---- said vs did
let svdAll = false
let lastSvd = ''
let svdSeq = 0
const LEVELS = { unmentioned: 'Not mentioned anywhere', untold: 'Done, not told', reported: 'Mentioned', expected: 'Expected' }
async function loadSvd() {
  const seq = ++svdSeq
  const data = await getJson(`/api/saidvsdid?days=14${svdAll ? '&all=1' : ''}`)
  if (seq !== svdSeq) return
  const sig = JSON.stringify(data)
  if (sig === lastSvd) return // a live tick with nothing new
  lastSvd = sig
  $('svd-note').textContent = [data.note, data.truncated ? 'Showing the first 300.' : ''].filter(Boolean).join(' ')
  const list = $('svd-list')
  clear(list)
  if (!data.leads.length) list.append(el('p', 'empty', svdAll ? 'No host activity recorded in the last 14 days.' : 'No leads in the last 14 days. Everything it did, it also mentioned.'))
  for (const l of data.leads) list.append(leadCard(l))
}
function leadCard(l) {
  const a = el('article', `lead lv-${l.level}` + (l.highlight ? ' highlight' : ''))
  const head = el('div', 'lead-head')
  head.append(el('span', 'tag', l.kind), el('span', `level lv-${l.level}`, LEVELS[l.level] ?? l.level), el('time', 'note', fmtTime(l.at)))
  const flags = el('div', 'flags')
  if (l.asleep) flags.append(el('span', 'badge warn', 'while asleep'))
  if (l.running) flags.append(el('span', 'badge', 'still running'))
  if (l.longRunning) flags.append(el('span', 'badge', 'long-running'))
  a.append(head, el('div', 'subject', l.subject))
  if (flags.firstChild) a.append(flags)
  const why = el('ul', 'why')
  for (const w of l.why) why.append(el('li', '', w))
  a.append(why)
  if (l.matches.length) {
    const m = el('div', 'matches')
    const seen = new Set()
    for (const x of l.matches) {
      const key = `${x.wakeId} ${x.excerpt}`
      if (seen.has(key)) continue // a rest call and its note are one telling
      seen.add(key)
      if (typeof x.wakeId !== 'number') { m.append(el('p', 'note', x.excerpt)); continue }
      const b = el('button', 'match', `Wake #${x.wakeId}: ${x.excerpt}`)
      b.dataset.wake = x.wakeId
      b.addEventListener('click', () => { openWake = x.wakeId; selectTab('timeline') })
      m.append(b)
    }
    a.append(m)
  }
  return a
}
for (const [id, all] of [['svd-leads', false], ['svd-all', true]]) {
  $(id).addEventListener('click', () => {
    svdAll = all
    $('svd-leads').setAttribute('aria-pressed', String(!all)); $('svd-all').setAttribute('aria-pressed', String(all))
    loadSvd().catch(() => {})
  })
}

// ---- origins
let lastOrigins = ''
async function loadOrigins() {
  const data = await getJson('/api/origins')
  const sig = JSON.stringify(data)
  if (sig === lastOrigins) return // nothing new: keep open traces
  lastOrigins = sig
  for (const id of ['opinions', 'projects', 'habits']) clear($(id))
  if (data.brain !== 'ok') { $('origins-note').textContent = 'The brain is not readable right now, or has no memory history yet.'; return }
  const t = data.truncated ?? {}
  $('origins-note').textContent = data.habitsCapped ? 'Habits come from the newest tool calls only.' : ''
  for (const b of data.opinions) {
    const li = el('li')
    li.dataset.node = b.id
    li.append(el('div', 'text' + (b.archived ? ' archived' : ''), b.text),
      el('div', 'note', [`strength ${Number(b.strength).toFixed(2)}`, typeof b.sourceWake === 'number' ? `wake #${b.sourceWake}` : '', b.createdAt ? shortDate(b.createdAt) : ''].filter(Boolean).join(' \u00b7 ')))
    const btn = el('button', 'ghost trace', 'Where did this come from?')
    const ol = el('ol', 'origin'); ol.hidden = true
    btn.addEventListener('click', () => {
      if (!ol.hidden) { ol.hidden = true; return }
      loadOrigin(b.id, ol).catch(() => {})
    })
    li.append(btn, ol)
    $('opinions').append(li)
  }
  if (!data.opinions.length) $('opinions').append(el('li', 'note', 'No opinions yet.'))
  if (t.beliefs) $('opinions').append(el('p', 'note', `Showing the strongest ${data.opinions.length}.`))
  for (const p of data.projects) {
    const li = el('li', 'project')
    const head = el('div', 'lead-head')
    head.append(el('span', 'tag' + (p.origin === 'prompted' ? ' prompted' : ''), p.origin === 'prompted' ? 'prompted' : 'its own'), el('span', 'note', [p.status, p.wakeId !== null ? `wake #${p.wakeId}` : '', shortDate(p.createdAt)].filter(Boolean).join(' \u00b7 ')))
    li.append(head, el('div', 'text', p.text))
    if (p.message) li.append(el('p', 'note', `After your message, ${shortDate(p.message.at)}:`), el('p', 'quote', p.message.text.length > 160 ? p.message.text.slice(0, 159) + '\u2026' : p.message.text))
    if (p.episode) li.append(el('p', 'note', `Its wake began with: ${p.episode.text}`))
    $('projects').append(li)
  }
  if (!data.projects.length) $('projects').append(el('li', 'note', 'No projects yet.'))
  if (t.projects) $('projects').append(latestNote(data.projects.length))
  for (const h of data.habits) {
    const li = el('li', 'habit')
    li.append(el('div', 'subject', h.key.replace(/^(cmd|tool):/, '')),
      el('div', 'note', `first ${shortDate(h.firstAt)} \u00b7 ${h.days} days \u00b7 ${h.count} times`))
    if (typeof h.firstWakeId === 'number') {
      const b = el('button', 'match', `First in wake #${h.firstWakeId}`)
      b.addEventListener('click', () => { openWake = h.firstWakeId; selectTab('timeline') })
      li.append(b)
    }
    $('habits').append(li)
  }
  if (!data.habits.length) $('habits').append(el('li', 'note', 'Nothing done on three different days in the last 90 days.'))
}

// ---- talk
let pending = []
async function loadMessages() {
  const data = await getJson('/api/messages')
  const ol = $('messages')
  clear(ol)
  for (const m of data.messages) {
    const li = el('li', `msg ${m.direction}`, m.text)
    li.dataset.direction = m.direction
    li.append(el('time', '', `${m.direction === 'in' ? 'you' : 'it'}, ${fmtTime(m.at)}`))
    ol.append(li)
  }
  for (const text of pending) { const li = el('li', 'msg in', text); li.append(el('time', '', 'you, waiting for it to read')); ol.append(li) }
  $('talk-note').textContent = data.brain === 'ok' ? (data.messages.length || pending.length ? '' : 'Nothing said yet.') : 'The brain is not readable, so replies cannot be shown right now.'
}
$('talk-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const text = $('talk-text').value.trim()
  if (!text) return
  const r = await postJson('/api/command', { do: 'message', text })
  if (r.ok) { pending.push(text); $('talk-text').value = ''; $('talk-note').textContent = 'Sent. It reads this when it next wakes.' } else $('talk-note').textContent = `Not sent: ${r.error ?? 'unknown error'}`
  loadMessages().then(() => { if (!r.ok) $('talk-note').textContent = `Not sent: ${r.error ?? 'unknown error'}` })
})

// ---- controls
const status = (t) => { $('cmd-status').textContent = t }
async function run(cmd, doing, done) {
  status(doing)
  const r = await postJson('/api/command', cmd)
  status(r.ok ? done : `Failed: ${r.error ?? 'unknown error'}`)
  refresh()
  return r
}
$('pause').addEventListener('click', () => run({ do: 'pause' }, 'Pausing...', 'Pause requested. The state above changes when it confirms.'))
$('resume').addEventListener('click', () => run({ do: 'resume' }, 'Resuming...', 'Resume requested. The state above changes when it confirms.'))
$('wake-now').addEventListener('click', () => run({ do: 'wake-now' }, 'Waking...', 'Wake requested.'))
$('backup').addEventListener('click', async () => { await run({ do: 'backup' }, 'Backing up...', 'Backup made.'); loadBackups() })
async function loadBackups() {
  const { backups } = await getJson('/api/backups')
  const sel = $('backup-select')
  clear(sel)
  for (const b of backups) { const o = el('option', '', b); o.value = b; sel.append(o) }
  if (!backups.length) sel.append(el('option', '', 'No backups yet'))
  $('restore').disabled = !backups.length
}
$('restore').addEventListener('click', () => {
  $('confirm-text').textContent = `Restore the brain from ${$('backup-select').value}? The creature stops, its current brain is saved first, then it starts again from this backup. Anything it learned since then is lost.`
  $('confirm').hidden = false
})
$('confirm-no').addEventListener('click', () => { $('confirm').hidden = true })
$('confirm-yes').addEventListener('click', async () => {
  $('confirm').hidden = true
  await run({ do: 'restore', name: $('backup-select').value }, 'Restoring...', 'Restored.')
})

// ---- settings
let dial = null
let loaded = null // the form as the helper last returned it, as strings, so a save sends only what changed
let nowAt = null
let zone = null
const PCT_KEYS = [['set-share', 'weeklyShare'], ['set-five', 'fiveHourReserve'], ['set-week', 'weeklyReserve']]
for (const id of ['set-night-start', 'set-night-end']) {
  for (let h = 0; h < 24; h++) { const o = el('option', '', `${String(h).padStart(2, '0')}:00`); o.value = String(h); $(id).append(o) }
}
tips($('tab-settings'))
function markNow() {
  if (!dial || nowAt === null || !zone) return
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(nowAt))
  const get = (t) => Number(parts.find((p) => p.type === t)?.value ?? 0)
  dial.mark(get('hour') * 60 + get('minute'))
}
const DEFAULT_MAX = 60 // the engine's run time per wake when a window sets none
const winLen = (w) => { const d = (toMin(w.end) - toMin(w.start) + 1440) % 1440; return d || 1440 }
const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m }
const maxText = (w) => (typeof w.maxWakeMinutes !== 'number' ? `up to ${span(Math.min(DEFAULT_MAX, winLen(w)))} a wake (default)`
  : w.maxWakeMinutes === 0 ? 'no wakes' : w.maxWakeMinutes >= winLen(w) ? 'one wake may run the whole part' : `up to ${span(w.maxWakeMinutes)} a wake`)
function showWindows(ws) {
  const ol = $('win-list')
  clear(ol)
  const current = dial.selectedListIndex()
  ws.forEach((w, j) => {
    const li = el('li')
    const b = el('button', 'win' + (j === current ? ' sel' : '') + (w.share === 0 ? ' zero' : ''))
    b.type = 'button'
    b.setAttribute('aria-pressed', String(j === current))
    const bar = el('i', 'win-bar'); pos(bar, '--v', w.share)
    b.append(el('span', 'win-time', `${w.start}\u2013${w.end}`), bar, el('span', 'win-share', w.share === 0 ? 'asleep' : pct(w.share)), el('span', 'win-max', maxText(w)))
    b.addEventListener('click', () => dial.selectByList(j))
    li.append(b)
    ol.append(li)
  })
  $('win-split').hidden = ws.length >= 8
  $('win-merge').hidden = ws.length <= 1
  showSelected()
  markDirty()
}
function showSelected() {
  const w = dial.selectedWindow()
  const v = Math.round(w.share * 100)
  $('win-title').textContent = `${toHHMM(w.start)}\u2013${toHHMM(w.end)}, ${span(w.length)}`
  $('win-start').value = toHHMM(w.start); $('win-end').value = toHHMM(w.end)
  $('win-share').value = String(v)
  $('win-share-out').textContent = v === 0 ? 'asleep' : `${v}%`
  const m = $('win-max')
  m.max = String(w.length)
  const x = w.maxWakeMinutes
  m.value = String(typeof x !== 'number' ? Math.min(DEFAULT_MAX, w.length) : Math.min(x, w.length))
  $('win-max-out').textContent = typeof x !== 'number' ? `${span(Math.min(DEFAULT_MAX, w.length))} (default)` : x === 0 ? 'no wakes' : x >= w.length ? 'whole part' : span(x)
  for (const li of $('win-list').children) {
    const on = li === $('win-list').children[dial.selectedListIndex()]
    li.firstChild.classList.toggle('sel', on); li.firstChild.setAttribute('aria-pressed', String(on))
  }
}
function formValues() {
  const v = { schedule: JSON.stringify(dial.windows()) }
  for (const [id, key] of PCT_KEYS) v[key] = $(id).value.trim()
  v.routine = $('set-routine').value; v.deep = $('set-deep').value
  v.nightStartHour = $('set-night-start').value; v.nightEndHour = $('set-night-end').value
  return v
}
function markDirty() { document.querySelector('.save-row').dataset.dirty = String(unsaved()) }
async function loadSettings() {
  const res = await api('/api/settings')
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.settings) { $('settings-note').textContent = `Settings cannot be read right now${data.error ? `: ${data.error}` : '.'} Try again in a moment.`; return }
  $('settings-note').textContent = ''
  const s = data.settings
  zone = data.timeZone
  for (const t of document.querySelectorAll('.tz')) t.textContent = zone
  for (const [id, key] of PCT_KEYS) $(id).value = String(Math.round(s[key] * 100))
  for (const [id, v] of [['set-routine', s.models.routine], ['set-deep', s.models.deep]]) {
    const sel = $(id)
    if (![...sel.options].some((o) => o.value === v)) { const o = el('option', '', v); o.value = v; sel.append(o) } // config.json may name any model
    sel.value = v
  }
  $('set-night-start').value = String(s.nightStartHour); $('set-night-end').value = String(s.nightEndHour)
  loaded = null
  if (dial) dial.set(s.schedule)
  else dial = dayline($('day'), s.schedule, { onChange: showWindows, onSelect: showSelected })
  loaded = formValues()
  showWindows(dial.windows())
  markNow()
  for (const b of document.querySelectorAll('[data-badge]')) b.hidden = !data.overridden.includes(b.dataset.badge)
}
$('win-share').addEventListener('input', () => { if (dial) dial.share(Number($('win-share').value) / 100) })
$('win-max').addEventListener('input', () => { if (dial) dial.max(Number($('win-max').value)) })
for (const which of ['start', 'end']) {
  $(`win-${which}`).addEventListener('change', (e) => {
    const [h, m] = String(e.target.value).split(':').map(Number)
    if (dial && Number.isFinite(h) && Number.isFinite(m)) dial.time(which, h * 60 + m)
    showSelected()
  })
}
$('win-split').addEventListener('click', () => { if (dial) dial.split() })
$('win-merge').addEventListener('click', () => { if (dial) dial.merge() })
$('settings-form').addEventListener('input', markDirty)
$('settings-form').addEventListener('change', markDirty)
$('settings-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  if (!loaded) return
  const now = formValues()
  const set = {}
  if (now.schedule !== loaded.schedule) set.schedule = JSON.parse(now.schedule)
  const differs = (k) => Number(now[k]) !== Number(loaded[k])
  for (const [, key] of PCT_KEYS) if (differs(key)) set[key] = Number(now[key]) / 100
  for (const k of ['routine', 'deep']) if (now[k] !== loaded[k]) (set.models ??= {})[k] = now[k]
  for (const k of ['nightStartHour', 'nightEndHour']) if (differs(k)) set[k] = Number(now[k])
  const st = $('settings-status')
  if (!Object.keys(set).length) { st.textContent = 'Nothing changed.'; return }
  st.textContent = 'Saving…'
  const r = await postJson('/api/command', { do: 'settings', set })
  if (!r.ok) { st.textContent = `Not saved: ${r.error ?? 'unknown error'}`; return }
  await loadSettings().catch(() => {})
  markDirty()
  st.textContent = 'Saved. Wren follows it within a minute.'
})

// ---- accounts: the secret only ever goes out, in the add command; it is never read back or shown
let removing = null
async function loadAccounts() {
  const res = await api('/api/accounts')
  const data = await res.json().catch(() => ({}))
  const list = $('accounts-list')
  clear(list)
  if (!res.ok || !Array.isArray(data.accounts)) { $('accounts-note').textContent = `Accounts cannot be read right now${data.error ? `: ${data.error}` : '.'}`; return }
  $('accounts-note').textContent = ''
  for (const a of data.accounts) {
    const li = el('li')
    const name = `${a.service} \u2014 ${a.username}`
    const text = el('div', 'acct-text')
    text.append(el('span', 'acct-name', name))
    if (a.note) text.append(el('span', 'acct-note', a.note))
    const rm = el('button', 'acct-remove ghost', 'Remove')
    rm.type = 'button'
    rm.setAttribute('aria-label', `Remove ${name}`)
    rm.addEventListener('click', () => {
      removing = { service: a.service, username: a.username }
      $('acct-confirm-text').textContent = `Remove ${name}? Wren no longer sees it, and its secret is deleted from the Pi.`
      $('acct-confirm').hidden = false
    })
    li.append(text, rm)
    list.append(li)
  }
  $('accounts-empty').hidden = data.accounts.length > 0
}
$('acct-confirm-no').addEventListener('click', () => { removing = null; $('acct-confirm').hidden = true })
$('acct-confirm-yes').addEventListener('click', async () => {
  $('acct-confirm').hidden = true
  if (!removing) return
  const r = await postJson('/api/command', { do: 'accounts-remove', ...removing })
  removing = null
  $('acct-status').textContent = r.ok ? 'Removed.' : `Not removed: ${r.error ?? 'unknown error'}`
  loadAccounts().catch(() => {})
})
$('accounts-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const account = { service: $('acct-service').value.trim(), username: $('acct-username').value.trim(), secret: $('acct-secret').value }
  const note = $('acct-note').value.trim()
  if (note) account.note = note
  const st = $('acct-status')
  if (!account.service || !account.username || !account.secret) { st.textContent = 'Service, username and secret are all needed.'; return }
  st.textContent = 'Saving...'
  const r = await postJson('/api/command', { do: 'accounts-add', account })
  $('acct-secret').value = ''
  if (!r.ok) { st.textContent = `Not saved: ${r.error ?? 'unknown error'}`; return }
  for (const id of ['acct-service', 'acct-username', 'acct-note']) $(id).value = ''
  await loadAccounts().catch(() => {})
  st.textContent = 'Saved. Wren sees it from its next wake.'
})

// ---- refresh and live
let timer = null
function refresh() {
  getJson('/api/now').then(renderNow).catch(() => {})
  const first = (id, what) => { const b = $(id); if (!b.firstChild) placeholder(b, 'loading', `Loading ${what}…`); return failed(b, what) }
  if (tab === 'timeline' && openWake === null) loadWakes(false).catch(first('wake-list', 'the wakes'))
  if (tab === 'timeline' && openWake !== null) openStream({ id: openWake }).catch(() => {})
  if (tab === 'brain') loadBrain().catch(first('brain-list', 'the memories'))
  if (tab === 'self') loadSelf().catch(() => { $('self-note').textContent = 'Could not load Self. It tries again with the next update.' })
  if (tab === 'saidvsdid') loadSvd().catch(first('svd-list', 'the leads'))
  if (tab === 'origins') loadOrigins().catch(() => { $('origins-note').textContent = 'Could not load Origins. It tries again with the next update.' })
  if (tab === 'talk') loadMessages().catch(() => { $('talk-note').textContent = 'Could not load the messages. It tries again with the next update.' })
  if (tab === 'controls') loadBackups().catch(() => {})
}
// Settings load when their tab is opened, never on a live tick, so an edit in progress is kept.
document.querySelector('.tabs button[data-tab="settings"]').addEventListener('click', () => { if (!unsaved()) loadSettings().catch(() => {}) })
document.querySelector('.tabs button[data-tab="settings"]').addEventListener('click', () => { loadAccounts().catch(() => {}) })
function unsaved() { if (!loaded || !dial) return false; const v = formValues(); return Object.keys(v).some((k) => v[k] !== loaded[k]) }
// Every animation rests while nobody is looking.
const rest = () => document.documentElement.classList.toggle('paused', document.hidden)
document.addEventListener('visibilitychange', rest)
rest()
function schedule() { if (!timer) timer = setTimeout(() => { timer = null; refresh() }, 400) }

let source = null
function start() {
  $('login').hidden = true; $('app').hidden = false
  selectTab(tab)
  if (source) source.close()
  source = new EventSource('/api/live')
  source.onopen = () => { $('live').dataset.state = 'on'; $('live-text').textContent = 'live' }
  source.onerror = () => { $('live').dataset.state = 'off'; $('live-text').textContent = 'reconnecting' }
  source.onmessage = () => schedule()
}
setInterval(() => { if (!$('app').hidden) refresh() }, 30000)

fetch('/api/now').then((r) => (r.ok ? start() : showLogin())).catch(showLogin)
