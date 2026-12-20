// Every piece of creature or server text goes through textContent. Never innerHTML.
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
    if (w.actions.length) b.append(el('div', 'note', `${w.actions.length} actions: ${[...new Set(w.actions.map((a) => a.replace(/^mcp__[^_]+__/, '')))].join(', ')}`))
    if (w.note) b.append(el('div', 'note', w.note))
    b.addEventListener('click', () => openStream(w))
    list.append(b)
  }
  $('more-wakes').hidden = data.wakes.length < 30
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
