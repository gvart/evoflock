// Every piece of creature or server text goes through textContent. Never innerHTML.
import { draw } from '/graph.js'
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

// ---- tabs
let tab = 'now'
function selectTab(name) {
  tab = name
  for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.tab === name))
  for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== `tab-${name}`
  refresh()
}
for (const b of document.querySelectorAll('.tabs button')) b.addEventListener('click', () => selectTab(b.dataset.tab))

// ---- now
let lastShot = null
let paused = null
function renderNow(n) {
  const now = n.at
  clear($('alerts'))
  for (const a of n.alerts) {
    const d = el('div', 'alert')
    d.setAttribute('role', 'alert')
    d.dataset.kind = a.kind
    d.append(el('b', '', { chain: 'History broken. ', tampered: 'Journal tampered. ', login: 'Login problem. ', 'pause-undone': 'Pause undone. ' }[a.kind] ?? 'Alert. '), document.createTextNode(a.text))
    $('alerts').append(d)
  }
  const { lifecycle, decision, tool } = n.activity
  const awake = lifecycle && lifecycle.type === 'wake-start'
  let head = 'No activity recorded'
  let sub = ''
  if (awake) {
    head = 'Awake'
    sub = `since ${rel(lifecycle.at, now)}` + (tool && tool.at >= lifecycle.at ? `, last used ${String(tool.name).replace(/^mcp__[^_]+__/, '')} ${rel(tool.at, now)}` : '')
  } else if (decision) {
    head = { asleep: 'Asleep', paused: 'Paused', 'cant-think': "Can't think", waiting: 'Waiting', limit: 'Out of usage', awake: 'Awake' }[decision.decision] ?? String(decision.decision)
    sub = (decision.reason ? `${decision.reason}, ` : '') + rel(decision.at, now)
  } else if (lifecycle) { head = 'Asleep'; sub = `since ${rel(lifecycle.at, now)}` }
  $('activity').textContent = head
  $('activity-sub').textContent = sub

  $('mood').textContent = n.mood ? n.mood.label : 'Unknown'
  $('mood-sub').textContent = n.mood ? [n.mood.note, rel(n.mood.at, now)].filter(Boolean).join(', ') : ''

  $('next-wake').textContent = n.nextWakeAt ? rel(n.nextWakeAt, now) : 'Not scheduled'
  $('next-wake-sub').textContent = n.nextWakeAt ? fmtTime(n.nextWakeAt) : ''

  const e = $('energy')
  clear(e)
  const row = (label, value, used) => {
    const r = el('div', 'energy-row'); r.append(el('span', '', label), el('b', '', value)); e.append(r)
    if (used !== null) { const bar = el('div', 'bar' + (used > 0.8 ? ' high' : '')); const fill = el('i'); fill.style.width = `${Math.round(Math.min(1, used) * 100)}%`; bar.append(fill); e.append(bar) }
  }
  if (n.energy && n.energy.usage) {
    row('Five-hour window used', pct(n.energy.usage.fiveHour.used), n.energy.usage.fiveHour.used)
    row('Week used', pct(n.energy.usage.week.used), n.energy.usage.week.used)
  } else row('Usage', 'unknown', null)
  if (n.energy) {
    row('Its share this week', pct(n.energy.ownWeek), n.energy.ownWeek)
    row('Its cost, last 7 days', `$${n.energy.ownCostUsd.toFixed(2)}`, null)
  }

  const w = n.wake
  $('last-wake').textContent = w ? `#${w.id} ${w.reason}` : 'No wakes yet'
  $('last-wake-sub').textContent = w ? [w.status, w.note].filter(Boolean).join(': ') : ''
  $('brain-note').textContent = n.brain === 'ok' ? '' : 'The brain is not readable right now. Mood, energy and wakes will return when it is.'

  if (n.shot) {
    if (n.shot.at !== lastShot) { lastShot = n.shot.at; $('shot-img').src = `/api/shot/latest?t=${n.shot.at}` }
    $('shot-img').hidden = false; $('shot-empty').hidden = true
    $('shot-at').textContent = `Screen, ${rel(n.shot.at, now)}`
  } else { $('shot-img').hidden = true; $('shot-empty').hidden = false; $('shot-at').textContent = '' }

  paused = n.paused
  $('paused-state').textContent = n.paused === true ? 'Paused' : n.paused === false ? 'Running' : 'Not paused'
}

// ---- timeline
let wakes = []
let openWake = null
async function loadWakes(more) {
  const before = more && wakes.length ? wakes[wakes.length - 1].id : ''
  const data = await getJson(`/api/wakes${before ? `?before=${before}` : ''}`)
  wakes = more ? wakes.concat(data.wakes) : data.wakes
  const list = $('wake-list')
  clear(list)
  if (data.brain === 'unavailable' && !wakes.length) list.append(el('p', 'note', 'The brain is not readable right now.'))
  else if (!wakes.length) list.append(el('p', 'note', 'No wakes yet.'))
  for (const w of wakes) {
    const b = el('button', 'wake')
    b.dataset.wake = w.id
    const head = el('div', 'head'); head.append(el('span', '', `#${w.id}  ${fmtTime(w.startedAt)}`), el('span', w.status === 'error' ? 'status-error' : '', `${w.status}  $${w.costUsd.toFixed(2)}`))
    b.append(head, el('div', 'reason', w.reason))
    if (w.kind === 'sleep') b.append(sleepLine(w.sleep))
    if (w.actions.length) b.append(el('div', 'note', `${w.actions.length} actions: ${[...new Set(w.actions.map((a) => a.replace(/^mcp__[^_]+__/, '')))].join(', ')}`))
    if (w.note) b.append(el('div', 'note', w.note))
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
$('back').addEventListener('click', () => { openWake = null; $('wake-detail').hidden = true; $('wake-list').hidden = false; loadWakes(false) })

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
  b.addEventListener('click', () => { pickNode(node); $('node-detail').scrollIntoView({ block: 'nearest' }) })
  li.append(b)
  if (extra) li.append(extra)
  return li
}
function originTree(o) {
  const li = originItem(o.node, o.wake)
  if (o.sources.length) { const ol = el('ol'); for (const s of o.sources) ol.append(originTree(s)); li.append(ol) }
  return li
}
async function loadOrigin(id) {
  const o = $('origin')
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
$('limits-form').addEventListener('submit', (e) => {
  e.preventDefault()
  const cmd = { do: 'limits' }
  for (const [id, key] of [['lim-share', 'weeklyShare'], ['lim-five', 'fiveHourReserve'], ['lim-week', 'weeklyReserve']]) {
    const v = $(id).value.trim()
    if (v !== '') cmd[key] = Number(v) / 100
  }
  if (Object.keys(cmd).length === 1) return status('Enter at least one limit.')
  run(cmd, 'Saving...', 'Limits saved.')
})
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

// ---- refresh and live
let timer = null
function refresh() {
  getJson('/api/now').then(renderNow).catch(() => {})
  if (tab === 'timeline' && openWake === null) loadWakes(false).catch(() => {})
  if (tab === 'timeline' && openWake !== null) openStream({ id: openWake }).catch(() => {})
  if (tab === 'brain') loadBrain().catch(() => {})
  if (tab === 'self') loadSelf().catch(() => {})
  if (tab === 'talk') loadMessages().catch(() => {})
  if (tab === 'controls') loadBackups().catch(() => {})
}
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
