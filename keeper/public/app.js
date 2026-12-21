// Every piece of creature or server text goes through textContent. Never innerHTML.
import { draw } from '/graph.js'
import { dayline, toHHMM, toMinutes, span } from '/day.js'
import { tips } from '/tips.js'
const $ = (id) => document.getElementById(id)
const el = (tag, cls, text) => {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (text !== undefined && text !== null) n.textContent = String(text)
  return n
}
const clear = (n) => { while (n.firstChild) n.removeChild(n.firstChild) }

const fmtTime = (ms) => new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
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
  else {
    $('password').setAttribute('aria-invalid', 'true')
    $('login-error').textContent = res.status === 429 ? 'Too many attempts. Wait a minute, then try again.' : 'That password did not work. Try again.'
    const f = $('login-form'); f.classList.remove('shake'); void f.offsetWidth; f.classList.add('shake')
    $('password').select()
  }
})

// ---- tabs: a tablist with roving focus. Arrow keys move along it; the view follows the focus.
let tab = 'now'
const tabButtons = () => [...document.querySelectorAll('#app [role="tab"][data-tab]')].sort((a, b) => ORDER.indexOf(a.dataset.tab) - ORDER.indexOf(b.dataset.tab))
const ORDER = ['now', 'timeline', 'talk', 'brain', 'saidvsdid', 'self', 'origins', 'controls', 'settings', 'accounts']
const NAMES = { now: 'Now', timeline: 'Timeline', talk: 'Talk', brain: 'Brain', saidvsdid: 'Said vs did', self: 'Self', origins: 'Origins', controls: 'Controls', settings: 'Settings', accounts: 'Accounts' }
// The phone bar keeps the four questions an owner comes with: how is it, what did it do, what does it know, what did it hide.
const SECONDARY = ['saidvsdid', 'self', 'origins', 'controls', 'settings', 'accounts']
// On a phone the tabs are a bottom bar: four destinations and More, which opens a sheet with the rest.
// The same tab buttons move into the sheet and back, so there is one tablist and one set of handlers.
const phone = matchMedia('(max-width: 979px)')
function placeTabs() {
  const nav = document.querySelector('nav.tabs')
  const sheet = $('more-sheet')
  for (const name of SECONDARY) {
    const b = document.querySelector(`[data-tab="${name}"]`)
    if (phone.matches) sheet.append(b); else nav.append(b)
  }
  for (const g of nav.querySelectorAll('.tabs-gap')) g.hidden = phone.matches
  if (!phone.matches) setMore(false)
  // keep the rail's order on desktop
  if (!phone.matches) for (const name of ORDER) { const b = document.querySelector(`[data-tab="${name}"]`); const gap = { brain: 'Inside its mind', controls: 'Manage' }[name]; if (gap) nav.append(nav.querySelector(`.tabs-gap[data-label="${gap}"]`)); nav.append(b) }
  else for (const name of ['now', 'timeline', 'talk', 'brain']) nav.append(document.querySelector(`[data-tab="${name}"]`))
}
function setMore(open) {
  $('more-sheet').hidden = !open
  $('more').setAttribute('aria-expanded', String(open))
}
$('more').addEventListener('click', () => setMore($('more-sheet').hidden))
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('more-sheet').hidden) { setMore(false); $('more').focus() } })
document.addEventListener('click', (e) => { if (!$('more-sheet').hidden && !$('more-sheet').contains(e.target) && !$('more').contains(e.target)) setMore(false) })
$('more-sheet').classList.add('tabs')
phone.addEventListener('change', placeTabs)
placeTabs()
function selectTab(name) {
  tab = name
  for (const b of tabButtons()) {
    const on = b.dataset.tab === name
    b.setAttribute('aria-selected', String(on))
    b.tabIndex = on ? 0 : -1
  }
  for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== `tab-${name}`
  $('more').classList.toggle('on', SECONDARY.includes(name))
  $('section-name').textContent = NAMES[name] ?? name
  document.body.dataset.view = name
  document.title = name === 'now' ? 'Observatory' : `${NAMES[name]} \u2013 Observatory`
  setMore(false)
  window.scrollTo({ top: 0 })
  refresh()
}
for (const b of tabButtons()) b.addEventListener('click', () => selectTab(b.dataset.tab))
for (const box of [document.querySelector('nav.tabs'), $('more-sheet')]) box.addEventListener('keydown', (e) => {
  const list = tabButtons()
  const i = list.indexOf(document.activeElement)
  if (i < 0) return
  const j = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: list.length - 1 }[e.key]
  if (j === undefined) return
  e.preventDefault()
  const next = list[(j + list.length) % list.length]
  if (phone.matches && SECONDARY.includes(next.dataset.tab)) setMore(true)
  next.click()
  if (phone.matches && SECONDARY.includes(next.dataset.tab)) setMore(true)
  next.focus()
})

/** A view's loading, empty and error states share one look. */
function placeholder(box, kind, text) {
  clear(box)
  if (kind === 'loading') {
    // quiet grey bars in the shape of what is coming, with the words for screen readers
    const sk = el('div', 'empty loading skeleton')
    sk.setAttribute('role', 'status')
    for (const w of ['w1', 'w2', 'w3']) sk.append(el('span', `sk ${w}`))
    sk.append(el('span', 'sr', text))
    box.append(sk)
    return
  }
  box.append(el('p', kind === 'error' ? 'empty error-state' : 'empty', text))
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
// Leads and recording gaps can be acknowledged, in this browser only, until their text changes.
// Tampering, a broken chain, login problems and an undone pause always stay up.
const ACKABLE = new Set(['unmentioned', 'gap', 'mirror', 'sensors'])
const ackKey = (a) => `ack:${a.kind}:${a.text}`
const acked = (a) => { try { return localStorage.getItem(ackKey(a)) === '1' } catch { return false } }
let badgeFor = null
function svdBadge(alert) {
  const b = $('svd-badge')
  const more = $('more-badge')
  if (!alert) { b.hidden = true; more.hidden = true; badgeFor = null; return }
  if (badgeFor === alert.text) return
  badgeFor = alert.text
  getJson('/api/saidvsdid?days=14').then((d) => {
    const count = d.leads.filter((l) => l.highlight).length
    b.textContent = more.textContent = String(count || 1); b.hidden = more.hidden = false
    b.setAttribute('aria-label', `${count || 1} to review`)
    more.setAttribute('aria-label', `${count || 1} in Said vs did to review`)
  }).catch(() => { b.textContent = more.textContent = '!'; b.hidden = more.hidden = false })
}
function renderNow(n) {
  const now = n.at
  clear($('alerts'))
  const shown = n.alerts.filter((a) => !(ACKABLE.has(a.kind) && acked(a)))
  for (const a of shown) {
    const d = el('div', 'alert')
    d.setAttribute('role', 'alert')
    d.dataset.kind = a.kind
    const icon = svgEl('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true', class: 'alert-icon' })
    icon.append(svgEl('path', { d: 'M8 2.5 14 13H2zM8 6.5v3M8 11.3v.01' }))
    const text = el('p', 'alert-text')
    text.append(el('b', '', ALERT_PREFIX[a.kind] ?? 'Alert. '), document.createTextNode(a.text))
    d.append(icon, text)
    const actions = el('div', 'alert-actions')
    if (a.kind === 'unmentioned') {
      d.classList.add('go')
      d.addEventListener('click', (e) => { if (!e.target.closest('.ack')) selectTab('saidvsdid') })
      const review = el('button', 'review', 'Review')
      review.type = 'button'
      actions.append(review)
    }
    if (ACKABLE.has(a.kind)) {
      const ack = el('button', 'ack ghost', 'Mark seen')
      ack.type = 'button'
      ack.title = 'Hide this alert in this browser until it changes'
      ack.addEventListener('click', () => { localStorage.setItem(ackKey(a), '1'); d.remove(); if (lastNow) renderNow(lastNow) })
      actions.append(ack)
    }
    if (actions.firstChild) d.append(actions)
    $('alerts').append(d)
  }
  lastNow = n
  svdBadge(shown.find((a) => a.kind === 'unmentioned'))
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
  if ($('activity').textContent !== head) { $('activity').classList.remove('changed'); void $('activity').offsetWidth; $('activity').classList.add('changed') }
  $('activity').textContent = head
  $('activity-sub').textContent = sub.replace(/\.?$/, '.')
  document.body.dataset.state = state
  $('rail-state').textContent = n.mood ? `${head}, ${n.mood.label}` : head

  const v = n.voice
  $('voice').hidden = !v
  if (v) {
    $('voice-text').textContent = v.text.length > 220 ? `${v.text.slice(0, 219)}\u2026` : v.text
    $('voice-at').textContent = `${v.kind === 'thought' ? 'Thought' : 'Said'} ${rel(v.at, now)}${typeof v.wakeId === 'number' ? `, wake #${v.wakeId}` : ''}`
  }
  const g = n.goal
  $('hero-goal').hidden = !g
  if (g) $('chip-goal-text').textContent = g.text.replace(/[.]$/, '').replace(/^./, (c) => c.toLowerCase())
  since(n, now)

  document.body.dataset.mood = moodBand(n.mood)
  $('mood').textContent = n.mood ? n.mood.label : 'mood unknown'
  $('hero-join').textContent = n.mood ? ' and ' : ', '
  $('mood-sub').textContent = n.mood ? `Mood set ${rel(n.mood.at, now)}${n.mood.note ? `, about ${n.mood.note}` : ''}.` : ''
  $('mood-sub').hidden = !n.mood

  // One sentence answers the owner: is it well, what is it doing, how does it feel, when does it wake.
  $('next-wake-k').textContent = awake ? '' : n.nextWakeAt ? '; wakes ' : '; no wake planned'
  $('next-wake').textContent = awake ? '' : n.nextWakeAt ? rel(n.nextWakeAt, now).replace(/ /g, '\u00a0') : ''
  $('next-wake-sub').textContent = !awake && n.nextWakeAt ? `Next wake at ${clock(n.nextWakeAt)}.` : ''
  const brainDown = n.brain !== 'ok'
  const health = shown.length ? 'attention' : brainDown ? 'down' : 'ok'
  $('verdict-health').dataset.health = health
  $('all-clear').hidden = health !== 'ok'
  $('verdict-warn').hidden = health === 'ok'
  $('verdict-warn').textContent = health === 'attention' ? (shown.length === 1 ? 'Needs you, see above.' : `${shown.length} things need you, see above.`) : health === 'down' ? 'Brain unreadable.' : ''
  $('verdict-glyph').setAttribute('d', health === 'ok' ? 'M3.5 8.5l3 3 6-7' : 'M8 2.5 14 13H2zM8 6.5v3M8 11.3v.01')

  renderEnergy(n.energy, now)
  renderDay(n.day ?? [], now, awake)

  const w = n.wake
  lastWakeId = w ? w.id : null
  const slept = w && w.reason === 'sleep'
  const mins = w && w.endedAt ? span(Math.max(1, Math.round((w.endedAt - w.startedAt) / 60000))) : null
  $('last-wake').textContent = w ? (slept ? `Long sleep #${w.id}` : `Wake #${w.id}, for ${w.reason}`) : 'No wakes yet'
  $('last-wake-sub').textContent = w ? (w.note || '') : 'Its first wake shows here.'
  $('last-wake-meta').textContent = w ? [w.status === 'ok' ? 'Ended well' : w.status, mins ? (slept ? `slept ${mins}` : `${mins} awake`) : 'still running', `$${w.costUsd.toFixed(2)}`, rel(w.startedAt, now)].join(', ') : ''
  $('last-open').hidden = !w
  const unreadable = n.brain !== 'ok'
  if (unreadable && !brainLostAt) brainLostAt = now
  if (!unreadable) brainLostAt = null
  $('brain-note').hidden = !unreadable
  $('brain-note').textContent = unreadable ? `Wren's brain has not been readable since ${clock(brainLostAt)}. Mood, wakes and memories come back on their own once it is; this page keeps checking.` : ''
  document.body.classList.toggle('brain-down', unreadable)
  const stale = unreadable ? `From before ${clock(brainLostAt)}` : ''
  $('shot-at').dataset.stale = String(unreadable)
  if (v && unreadable) $('voice-at').textContent = `${$('voice-at').textContent}. ${stale}.`

  if (n.shot) {
    if (n.shot.at !== lastShot) { lastShot = n.shot.at; $('shot-img').src = `/api/shot/latest?t=${n.shot.at}` }
    $('shot-img').hidden = false; $('shot-open').hidden = false; $('shot-empty').hidden = true
    $('shot-img').alt = `Wren's screen, captured ${clock(n.shot.at)}`
    $('shot-at').textContent = unreadable ? `${stale}, ${rel(n.shot.at, now)}` : rel(n.shot.at, now)
  } else { $('shot-img').hidden = true; $('shot-open').hidden = true; $('shot-empty').hidden = false; $('shot-at').textContent = '' }
  document.querySelector('.shot').classList.toggle('is-empty', !n.shot)

  paused = n.paused
  nowAt = n.at
  markNow()
  nextWakeAt = n.nextWakeAt; serverNow = n.at; wrenAwake = Boolean(awake) && !n.paused
  const isPaused = n.paused === true
  $('paused-state').textContent = isPaused ? 'Paused' : awake ? 'Awake' : 'Asleep'
  $('paused-state').dataset.on = String(isPaused)
  $('paused-state').dataset.state = isPaused ? 'paused' : awake ? 'awake' : 'asleep'
  $('paused-sub').textContent = isPaused ? 'Held asleep until you resume.' : awake ? 'In a wake right now, on its schedule.' : n.nextWakeAt ? `On its schedule. Next wake about ${clock(n.nextWakeAt)}.` : 'On its schedule. It wakes for a message or the next part of the day.'
  $('pause').hidden = isPaused
  $('resume').hidden = !isPaused
}
$('chip-goal').addEventListener('click', () => selectTab('self'))
let brainLostAt = null
let lastNow = null
/** A short digest of what happened since this browser last looked, from the day's wakes. */
function since(n, now) {
  let seen = 0
  try { seen = Number(localStorage.getItem('seen-at')) || 0 } catch {}
  const box = $('since')
  const fresh = seen ? (n.day ?? []).filter((w) => w.startedAt > seen) : []
  if (!fresh.length) box.hidden = true
  else {
    const sleeps = fresh.filter((w) => w.kind === 'sleep').length
    const wakes = fresh.length - sleeps
    box.textContent = `Since you last looked, ${rel(seen, now).replace(/ ago$/, ' ago')}: ${[wakes ? plural(wakes, 'wake') : '', sleeps ? plural(sleeps, 'long sleep') : ''].filter(Boolean).join(' and ')}.`
    box.hidden = false
  }
  // remember this visit once it has been on screen a little while
  clearTimeout(since.t)
  since.t = setTimeout(() => { try { localStorage.setItem('seen-at', String(now)) } catch {} }, 20_000)
}
$('shot-open').addEventListener('click', () => { $('shot-big').src = $('shot-img').src; $('shot-box').showModal() })
$('shot-box').addEventListener('click', (e) => { if (e.target === $('shot-box')) $('shot-box').close() })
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

/** One usage window as a bar: how much is used, against where steady use would be by now. */
function meter(label, w, lengthMs, now) {
  const box = el('div', 'meter')
  const live = w && w.resetsAt > now
  const used = live ? Math.max(0, Math.min(1, w.used)) : 0
  const gone = live ? Math.max(0, Math.min(1, 1 - (w.resetsAt - now) / lengthMs)) : 0
  const pace = !w ? 'unknown' : !live ? 'reset' : used > gone + 0.1 ? 'ahead' : used < gone - 0.1 ? 'under' : 'on'
  box.dataset.pace = pace
  // colour follows risk, never mood: steady is calm, ahead of pace is a warning, nearly spent is danger
  box.dataset.level = !live ? 'none' : used >= 0.85 ? 'danger' : pace === 'ahead' ? 'warn' : 'ok'
  const head = el('div', 'meter-head')
  head.append(el('span', 'meter-label', label), el('b', 'meter-value', w ? pct(used) : '\u2014'))
  const bar = el('div', 'meter-bar')
  const fill = el('i', 'meter-fill')
  pos(fill, '--v', used)
  bar.append(fill)
  if (live) {
    const tick = el('i', 'meter-time')
    pos(tick, '--v', gone)
    bar.append(tick)
  }
  bar.setAttribute('role', 'img')
  bar.setAttribute('aria-label', w ? `${pct(used)} used; steady use would be ${pct(gone)} by now` : 'not known yet')
  const foot = el('p', 'meter-foot')
  if (!w) foot.textContent = 'Waiting for the first reading.'
  else if (!live) foot.textContent = 'Reset. A fresh window starts with the next use.'
  else foot.textContent = `${{ ahead: 'Ahead of a steady pace', under: 'Below a steady pace', on: 'On a steady pace' }[pace]}. Resets in ${until(w.resetsAt - now)}.`
  box.append(head, bar, foot)
  return box
}
function renderEnergy(energy, now) {
  const e = $('energy')
  clear(e)
  const u = energy && energy.usage
  e.append(meter('Five hours', u ? u.fiveHour : null, 5 * 3_600_000, now), meter('This week', u ? u.week : null, 7 * 86_400_000, now))
  const own = el('div', 'own')
  const stat = (label, value) => { const d = el('div', 'stat'); d.append(el('b', '', value), el('span', '', label)); own.append(d) }
  if (energy) {
    stat("Wren's share of the week", pct(energy.ownWeek))
    stat('Its cost, last 7 days', `$${energy.ownCostUsd.toFixed(2)}`)
  }
  if (own.firstChild) e.append(own)
}

const HOUR = 3_600_000
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
/** Recent wakes on one strip. The span fits what happened in the last day, at least three hours. */
function renderDay(day, now, awake) {
  const box = $('day-strip')
  clear(box)
  const earliest = day.length ? Math.min(...day.map((w) => w.startedAt)) : now - 3 * HOUR
  const step = (s) => (s <= 4 * HOUR ? HOUR : s <= 9 * HOUR ? 2 * HOUR : s <= 13 * HOUR ? 3 * HOUR : 6 * HOUR)
  let from = Math.max(now - 24 * HOUR, Math.min(now - 3 * HOUR, earliest - 0.4 * HOUR))
  const st = step(now - from)
  from = Math.max(now - 24 * HOUR, Math.floor(from / st) * st)
  const width = now - from
  const strip = el('div', 'strip')
  const axis = el('div', 'strip-axis')
  for (let t = Math.ceil(from / st) * st; t < now - st * 0.35; t += st) {
    const x = (t - from) / width
    const g = el('i', 'strip-grid'); pos(g, '--x', x); strip.append(g)
    const label = el('span', '', clock(t)); pos(label, '--x', x); axis.append(label)
  }
  const nowLabel = el('span', 'strip-nowlabel', 'now'); pos(nowLabel, '--x', 1); axis.append(nowLabel)
  let awakeMs = 0, cost = 0
  for (const w of day) {
    const a = Math.max(w.startedAt, from), b = Math.min(w.endedAt ?? now, now)
    awakeMs += Math.max(0, b - a); cost += w.costUsd
    const m = el('button', `strip-wake${w.kind === 'sleep' ? ' is-sleep' : ''}${w.endedAt === null ? ' is-live' : ''}${w.status === 'error' ? ' is-error' : ''}`)
    m.type = 'button'
    m.dataset.wake = w.id
    pos(m, '--a', (a - from) / width); pos(m, '--w', Math.max(b - a, 0) / width)
    const mins = Math.max(1, Math.round((b - a) / 60000))
    m.setAttribute('aria-label', `${w.kind === 'sleep' ? 'Long sleep' : 'Wake'} #${w.id} at ${clock(w.startedAt)}, ${span(mins)}, $${w.costUsd.toFixed(2)}. Open it.`)
    const tip = el('span', 'strip-tip', `${w.kind === 'sleep' ? 'Sleep' : 'Wake'} #${w.id}, ${clock(w.startedAt)}, ${span(mins)}`)
    tip.setAttribute('aria-hidden', 'true')
    tip.classList.toggle('flip', (a - from) / width > 0.6)
    m.append(tip)
    m.addEventListener('click', () => { openWake = w.id; selectTab('timeline') })
    strip.append(m)
  }
  strip.append(el('i', 'strip-now'))
  box.append(strip, axis)
  const wakes = day.filter((w) => w.kind !== 'sleep').length, sleeps = day.length - wakes
  // the legend names only what the strip shows
  const has = { wake: wakes > 0, sleep: sleeps > 0, error: day.some((w) => w.status === 'error') }
  for (const k of document.querySelectorAll('#strip-legend [data-key]')) k.hidden = !has[k.dataset.key]
  $('day-h').textContent = `Since ${clock(from)}`
  $('day-sum').textContent = day.length
    ? `${wakes} wake${wakes === 1 ? '' : 's'}${sleeps ? `, ${sleeps} long sleep${sleeps === 1 ? '' : 's'}` : ''}, ${span(Math.max(1, Math.round(awakeMs / 60000)))} awake, $${cost.toFixed(2)}`
    : awake ? 'Awake now' : 'No wakes in the last day'
}

// ---- today: projects, and what each wake of the last day did
function wakeSentence(w) {
  const parts = []
  if (w.tools) parts.push(`used ${plural(w.tools, 'tool')}`)
  if (w.filesTotal) parts.push(`wrote ${plural(w.filesTotal, 'file')}`)
  if (w.web) parts.push(`looked up ${plural(w.web, 'thing')} on the web`)
  if (w.said.length) parts.push(`said ${plural(w.said.length, 'thing')} to you`)
  if (!parts.length) return 'It did nothing it could show.'
  const last = parts.pop()
  return `It ${parts.length ? `${parts.join(', ')} and ${last}` : last}.`
}
const stepsSaid = (p) => (p.progress.total ? `${p.progress.done} of ${p.progress.total} steps` : 'no steps yet')
function stepList(p) {
  const ul = el('ul', 'steps')
  for (const st of p.steps.filter((x) => x.status !== 'dropped')) {
    const li = el('li')
    li.dataset.status = st.status
    li.append(el('span', '', st.text))
    if (st.status === 'done' && st.doneWake !== null) {
      const b = el('button', 'link', `wake #${st.doneWake}`)
      b.type = 'button'
      b.setAttribute('aria-label', `Done in wake #${st.doneWake}. Open it.`)
      b.addEventListener('click', () => { openWake = st.doneWake; selectTab('timeline') })
      li.append(b)
    }
    ul.append(li)
  }
  return ul
}
function projectRow(p, now) {
  const li = el('li')
  li.dataset.goal = p.id
  const row = el('div', 'project-row')
  row.append(el('span', 'did', p.text), el('span', 'frac', p.progress.total ? `${p.progress.done}/${p.progress.total}` : 'no steps yet'))
  li.append(row, el('div', 'when', `${p.status === 'dropped' ? 'Dropped' : 'Last touched'} ${rel(p.lastTouched, now)}.`))
  return li
}
function renderProjects(projects, now) {
  const main = $('main-goal'), pl = $('now-projects'), done = $('done-list')
  clear(main); clear(pl); clear(done)
  const lead = projects.find((p) => p.status === 'active')
  if (!projects.length) main.append(el('p', 'empty', 'No projects yet. They appear when Wren sets itself a goal.'))
  else if (!lead) main.append(el('p', 'note', 'No project in progress.'))
  if (lead) {
    main.dataset.goal = lead.id
    main.append(el('p', 'voice-title', lead.text))
    const m = el('div', 'meter')
    m.dataset.level = 'ok'
    const head = el('div', 'meter-head')
    head.append(el('span', 'meter-label', stepsSaid(lead)), el('b', 'meter-value', lead.progress.total ? pct(lead.progress.done / lead.progress.total) : '\u2014'))
    const bar = el('div', 'meter-bar')
    const fill = el('i', 'meter-fill')
    pos(fill, '--v', lead.progress.total ? lead.progress.done / lead.progress.total : 0)
    bar.append(fill)
    bar.setAttribute('role', 'img')
    bar.setAttribute('aria-label', stepsSaid(lead))
    m.append(head, bar)
    main.append(m)
    if (lead.progress.total) main.append(stepList(lead))
    main.append(el('p', 'when', lead.lastStepDoneAt ? `Last step done ${rel(lead.lastStepDoneAt, now)}.` : lead.progress.total ? 'No step done yet.' : 'It has not broken this into steps yet.'))
  }
  for (const p of projects) if (p !== lead && p.status !== 'done') pl.append(projectRow(p, now))
  const finished = projects.filter((p) => p.status === 'done')
  for (const p of finished) done.append(projectRow(p, now))
  $('done-projects').hidden = !finished.length
  $('done-sum').textContent = `${plural(finished.length, 'done project')}`
}
function renderToday(t, now) {
  const wl = $('today-wakes')
  clear(wl)
  if (t.brain !== 'ok') { clear($('main-goal')); clear($('now-projects')); $('main-goal').append(el('p', 'empty', 'Its memory cannot be read right now.')); return }
  renderProjects(t.projects, now)
  if (!t.wakes.length) wl.append(el('li', 'empty', 'No wakes in the last day.'))
  for (const w of t.wakes) {
    const li = el('li')
    li.dataset.wake = w.id
    const mins = Math.max(1, Math.round(w.lengthMs / 60000))
    li.append(el('div', 'when', `${clock(w.startedAt)}, ${w.endedAt === null ? `awake for ${span(mins)} so far` : `awake ${span(mins)}`}`))
    if (w.goals.length) li.append(el('div', 'did', `Worked on: ${w.goals.join('; ')}.`))
    li.append(el('div', 'did', wakeSentence(w)))
    if (w.files.length) li.append(el('div', 'files', `Files: ${w.files.join(', ')}${w.filesTotal > w.files.length ? `, and ${w.filesTotal - w.files.length} more` : ''}`))
    for (const x of w.said) li.append(el('div', 'own', `It said: \u201C${x}\u201D`))
    if (w.note) li.append(el('div', 'own', `Its note: \u201C${w.note}\u201D`))
    wl.append(li)
  }
  const n = t.wakes.length
  $('today-sum').textContent = n ? `${plural(n, 'wake')} in the last day` : ''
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
  lastWakesData = data
  drawWakes()
  $('more-wakes').hidden = data.wakes.length < 30
}
let lastWakesData = { brain: 'ok' }
let wakeFilter = 'all'
const FILTERS = { all: () => true, wakes: (w) => w.kind !== 'sleep', sleeps: (w) => w.kind === 'sleep', actions: (w) => w.actions.length > 0 }
const firstSentence = (t) => { const m = /^(.{12,}?[.!?])(\s|$)/.exec(t); return m ? m[1] : t }
function drawWakes() {
  const data = lastWakesData
  const list = $('wake-list')
  clear(list)
  const shown = [...wakes].sort((a, b) => b.startedAt - a.startedAt).filter(FILTERS[wakeFilter])
  if (openWake === null) $('wake-filter').hidden = !wakes.length
  if (data.brain === 'unavailable' && !wakes.length) list.append(el('p', 'empty error-state', 'The brain is not readable right now. Wakes return when it is.'))
  else if (!wakes.length) list.append(el('p', 'empty', 'No wakes yet. Each wake and sleep shows here as it happens.'))
  else if (!shown.length) list.append(el('p', 'empty', 'Nothing here matches this filter.'))
  let lastDay = ''
  for (const w of shown) {
    const day = dayName(w.startedAt)
    if (day !== lastDay) { list.append(el('h3', 'day-h', day)); lastDay = day }
    const b = el('button', 'wake' + (w.kind === 'sleep' ? ' is-sleep' : '') + (w.status === 'error' ? ' is-error' : ''))
    b.dataset.wake = w.id
    const time = el('div', 'wake-time')
    time.append(el('b', '', new Date(w.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })), el('span', '', w.endedAt ? `${w.kind === 'sleep' ? 'slept' : 'for'} ${span(Math.max(1, Math.round((w.endedAt - w.startedAt) / 60000)))}` : 'running'))
    const body = el('div', 'wake-body')
    const head = el('div', 'head')
    head.append(el('span', 'wake-title', w.note ? firstSentence(w.note) : w.kind === 'sleep' ? 'Long sleep' : `Woke for ${w.reason}`))
    body.append(head)
    if (w.note && firstSentence(w.note) !== w.note) body.append(el('p', 'voice', w.note.slice(firstSentence(w.note).length).trim()))
    if (w.kind === 'sleep') body.append(sleepLine(w.sleep))
    const meta = el('div', 'wake-meta')
    meta.append(el('span', 'wake-id', w.kind === 'sleep' ? `Sleep, #${w.id}` : `Wake #${w.id}`))
    if (w.kind !== 'sleep') meta.append(el('span', 'chip-s reason', w.reason))
    const st = el('span', w.status === 'error' ? 'status-error' : 'status', w.status === 'ok' ? 'ended well' : w.endedAt ? w.status : 'awake now')
    st.dataset.status = w.status
    meta.append(st, el('span', '', `$${w.costUsd.toFixed(2)}`))
    if (w.actions.length) meta.append(el('span', '', `${w.actions.length} action${w.actions.length === 1 ? '' : 's'}: ${[...new Set(w.actions.map(toolName))].join(', ')}`))
    body.append(meta)
    b.append(time, el('i', 'wake-dot'), body)
    b.addEventListener('click', () => openStream(w))
    list.append(b)
  }
}
for (const b of document.querySelectorAll('#wake-filter button')) {
  b.addEventListener('click', () => {
    wakeFilter = b.dataset.filter
    for (const x of document.querySelectorAll('#wake-filter button')) x.setAttribute('aria-pressed', String(x === b))
    drawWakes()
  })
}
function sleepLine(s) {
  const d = el('div', 'sleep-line')
  d.append(el('span', 'tag', 'sleep'))
  if (!s) return d
  const st = el('span', `sleep-${s.status}`, s.status === 'applied' ? 'changed its mind' : s.status)
  d.append(st)
  if (s.status === 'applied' && s.applied && typeof s.applied === 'object') {
    const names = { merges: 'merge', beliefs: 'belief', revisions: 'revision' }
    st.textContent += ':'
    d.append(el('span', 'note', Object.entries(s.applied).map(([k, v]) => plural(Number(v), names[k] ?? k)).join(', ')))
  } else if (s.status === 'invalid') {
    d.append(el('span', 'note', `changed nothing${s.error ? `: ${s.error}` : ''}`))
  } else if (s.error) d.append(el('span', 'note', s.error))
  return d
}
$('more-wakes').addEventListener('click', () => loadWakes(true))

// Each event as a sentence an owner can read. The raw record stays one tap away.
const ICONS = {
  wake: 'M8 2.5v2M8 11.5v2M2.5 8h2M11.5 8h2M4.2 4.2l1.4 1.4M10.4 10.4l1.4 1.4M4.2 11.8l1.4-1.4M10.4 5.6l1.4-1.4',
  end: 'M3.5 8.5l3 3 6-7',
  think: 'M5 13.5h6M6 11h4M8 2.5a4 4 0 0 0-2.5 7.1V11h5V9.6A4 4 0 0 0 8 2.5z',
  say: 'M2.5 4.5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v4.5a2 2 0 0 1-2 2H7l-3 2.5v-2.5a2 2 0 0 1-1.5-2z',
  tool: 'M10 2.5l3.5 3.5-7.5 7.5H2.5V10z',
  result: 'M3 8h10M9 4l4 4-4 4',
  prompt: 'M3.5 2.5h6l3 3v8h-9zM6 8h4M6 10.5h4',
  decide: 'M8 2.5v11M3 6h10',
  other: 'M8 5v3.5M8 11h.01',
}
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const brief = (v) => { const t = typeof v === 'string' ? v : JSON.stringify(v); return t.length > 160 ? `${t.slice(0, 159)}\u2026` : t }
const VERBS = { remember: 'Remembered', say: 'Said to you', note: 'Noted', rest: 'Chose to rest', Bash: 'Ran', Read: 'Read', Write: 'Wrote', Edit: 'Edited', WebFetch: 'Fetched', WebSearch: 'Searched for' }
function describe(e) {
  const p = e.payload && typeof e.payload === 'object' ? e.payload : {}
  const input = p.input && typeof p.input === 'object' ? p.input : {}
  const said = typeof p.text === 'string' ? p.text : null
  switch (e.type) {
    case 'wake-start': return { icon: 'wake', label: `Woke for ${p.reason ?? 'a reason it did not give'}`, chip: p.model }
    case 'wake-end': return {
      icon: 'end', label: p.status === 'ok' ? 'Ended well' : `Ended: ${p.status ?? 'unknown'}`,
      meta: [typeof p.costUsd === 'number' ? `$${p.costUsd.toFixed(2)}` : '', typeof p.weekDelta === 'number' && p.weekDelta > 0 ? `+${pct(p.weekDelta)} of the week` : ''].filter(Boolean).join(', '),
    }
    case 'model-thinking': return { icon: 'think', label: 'Reasoning the model exposed', text: said, voice: true, cls: 'thinking' }
    case 'model-text': return { icon: 'say', label: 'Said', text: said, voice: true }
    case 'prompt': return { icon: 'prompt', label: 'Was given its prompt', fold: `${p.system ?? ''}\n\n${p.prompt ?? ''}`.trim() }
    case 'decision': return { icon: 'decide', label: `Decided: ${p.decision ?? '?'}${p.reason ? `, ${p.reason}` : ''}`, meta: typeof p.until === 'number' ? `until ${clock(p.until)}` : '' }
    case 'model-tool_result': { const out = p.output ?? p.content ?? p.result; return { icon: 'result', label: 'Result', text: out === undefined ? '' : brief(out), quiet: true } }
    case 'model-tool_call': {
      const n = toolName(p.name ?? '?')
      const main = input.text ?? input.command ?? input.path ?? input.query ?? input.url ?? input.file_path
      const own = n === 'remember' || n === 'say'
      return { icon: 'tool', label: VERBS[n] ?? `Used ${n}`, text: main !== undefined ? brief(main) : Object.keys(input).length ? brief(input) : '', voice: own, mono: !own }
    }
    default: return { icon: 'other', label: e.type, quiet: true }
  }
}
const iconSvg = (name) => { const sv = svgEl('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true', class: 'ev-icon' }); sv.append(svgEl('path', { d: ICONS[name] ?? ICONS.other })); return sv }
async function openStream(w) {
  openWake = w.id
  const data = await getJson(`/api/wakes/${w.id}`)
  const info = data.wake ?? w
  $('wake-list').hidden = true; $('more-wakes').hidden = true; $('wake-detail').hidden = false; $('wake-filter').hidden = true
  $('tab-timeline').querySelector('.view-head').hidden = true
  $('detail-title').textContent = `#${info.id} ${info.reason}`
  $('detail-sub').textContent = `${fmtTime(info.startedAt)}, ${info.endedAt ? span(Math.max(1, Math.round((info.endedAt - info.startedAt) / 60000))) : 'still running'}, ${info.status === 'ok' ? 'ended well' : info.status}, $${info.costUsd.toFixed(2)}`
  $('detail-note').textContent = info.note ?? ''
  $('detail-note').hidden = !info.note
  const s = $('stream')
  const opened = new Set([...s.querySelectorAll('li[data-key] .raw:not([hidden])')].map((r) => r.closest('li').dataset.key))
  clear(s)
  data.events.forEach((e, i) => {
    const d = describe(e)
    const li = el('li', `ev ev-${d.icon}${d.quiet ? ' quiet' : ''}`)
    li.dataset.key = `${i}-${e.at}`
    const label = el('div', 'label' + (d.cls ? ` ${d.cls}` : ''))
    const what = el('span', 'ev-what')
    what.append(iconSvg(d.icon), el('span', '', d.label))
    if (d.meta) what.append(el('span', 'ev-meta', d.meta))
    const raw = el('pre', 'raw', JSON.stringify(e.payload, null, 1))
    raw.hidden = !opened.has(li.dataset.key)
    const toggle = el('button', 'raw-toggle', raw.hidden ? 'Show raw' : 'Hide raw')
    toggle.setAttribute('aria-label', `${raw.hidden ? 'Show' : 'Hide'} the raw record of: ${d.label}`)
    toggle.type = 'button'
    toggle.setAttribute('aria-expanded', String(!raw.hidden))
    toggle.addEventListener('click', () => {
      raw.hidden = !raw.hidden
      toggle.textContent = raw.hidden ? 'Show raw' : 'Hide raw'
      toggle.setAttribute('aria-expanded', String(!raw.hidden))
    })
    label.append(what, el('time', '', new Date(e.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })), toggle)
    if (d.chip) label.append(el('span', 'chip-s ev-chip', d.chip))
    li.append(label)
    if (d.text) li.append(el('div', d.voice ? 'body plain' : d.mono ? 'body mono' : 'body', d.text))
    if (d.fold) {
      const det = el('details', 'fold')
      det.append(el('summary', '', `Show the prompt (${plural(d.fold.length, 'character')})`), el('pre', '', d.fold))
      li.append(det)
    }
    li.append(raw)
    s.append(li)
  })
}
$('back').addEventListener('click', () => { openWake = null; $('wake-detail').hidden = true; $('wake-list').hidden = false; $('wake-filter').hidden = false; $('tab-timeline').querySelector('.view-head').hidden = false; loadWakes(false) })

// ---- brain
let graph = null
let lastBrain = ''
let brainSeq = 0
let lastSelf = ''
let picked = null
let brainTimer = null
const shortDate = (ms) => new Date(ms).toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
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
    document.querySelector('#tab-brain').classList.add('no-brain')
    const t = svgEl('text', { x: 300, y: 200, 'text-anchor': 'middle', class: 'graph-empty' }); t.textContent = 'No memories to show yet'; $('graph').append(t)
    return
  }
  if (data.range.first !== null) {
    slider.min = String(data.range.first); slider.max = String(data.range.last)
    if (atEnd) slider.value = slider.max
  }
  slider.disabled = data.range.first === null
  $('brain-play').disabled = slider.disabled
  $('brain-from').textContent = data.range.first === null ? '' : shortDate(data.range.first)
  $('brain-to').textContent = data.range.first === null ? '' : 'now'
  const ticks = $('brain-ticks')
  clear(ticks)
  if (data.range.first !== null && data.range.last > data.range.first) {
    const lo = data.range.first, hi = data.range.last, span = hi - lo
    const d = new Date(lo); d.setHours(24, 0, 0, 0)
    const days = []
    for (let t = d.getTime(), i = 0; t < hi && i < 40; t += 86_400_000, i++) days.push(t)
    const every = Math.max(1, Math.ceil(days.length / 4))
    days.forEach((t, i) => {
      const m = el('i', 'tick-day'); pos(m, '--v', (t - lo) / span); ticks.append(m)
      if (i % every === 0) { const l = el('span', 'tick-label', new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' })); pos(l, '--v', (t - lo) / span); ticks.append(l) }
    })
    // without a midnight in range, name the hours instead
    if (!days.length) for (let i = 1; i < 4; i++) { const t = lo + (span * i) / 4; const l = el('span', 'tick-label', clock(t)); pos(l, '--v', i / 4); ticks.append(el('i', 'tick-day')); pos(ticks.lastChild, '--v', i / 4); ticks.append(l) }
    for (const n of data.nodes) if (n.createdAt >= lo && n.createdAt <= hi) { const m = el('i', `tick-mem k-${n.kind}`); pos(m, '--v', (n.createdAt - lo) / span); ticks.append(m) }
  }
  $('brain-at-label').textContent = data.range.first === null ? 'now' : atEnd ? 'now' : shortDate(Number(slider.value))
  if (playing || !atEnd || prevShown !== null) {
    const shown = data.nodes.length, diff = prevShown === null ? 0 : shown - prevShown
    $('brain-play-note').textContent = `${atEnd ? 'Now' : shortDate(Number(slider.value))}: ${shown} ${shown === 1 ? 'memory' : 'memories'}${diff > 0 ? `, ${diff} new` : ''}`
    prevShown = shown
  } else { $('brain-play-note').textContent = ''; prevShown = null }
  const sig = JSON.stringify(data)
  if (sig === lastBrain) return // a live tick with nothing new: keep the drawing as it is
  lastBrain = sig
  graph = data
  document.querySelector('#tab-brain').classList.remove('no-brain')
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
function drawGraph() {
  if (!graph) return
  const g = $('graph')
  const ls = Math.max(1, Math.min(1.9, 600 / (g.clientWidth || 600)))
  g.dataset.labelScale = ls.toFixed(2)
  g.style.setProperty('--ls', ls.toFixed(2))
  draw(g, graph.nodes, graph.links, { selected: picked, onPick: pickNode })
  const kinds = {}
  for (const n of graph.nodes) kinds[n.kind] = (kinds[n.kind] ?? 0) + 1
  const sel = graph.nodes.find((n) => n.id === picked)
  $('graph').setAttribute('aria-label', `Memory graph: ${Object.entries(kinds).map(([k, v]) => plural(v, k)).join(', ')}, ${plural(graph.links.length, 'link')}.${sel ? ` Selected: ${sel.text}` : ''} Arrow keys move between memories.`)
}
// The graph takes the keyboard: arrows step through memories, strongest first, as the list shows them.
$('graph').tabIndex = 0
$('graph').addEventListener('keydown', (e) => {
  if (!graph || !graph.nodes.length) return
  if (e.key === 'Escape' && picked !== null) { e.preventDefault(); unpick(); return }
  const i = graph.nodes.findIndex((n) => n.id === picked)
  const j = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: graph.nodes.length - 1 }[e.key]
  if (j === undefined) return
  e.preventDefault()
  pickNode(graph.nodes[(j + graph.nodes.length) % graph.nodes.length], { keep: true })
})
let playing = null
let prevShown = null
$('brain-play').addEventListener('click', () => {
  const sl = $('brain-at')
  if (playing) { clearInterval(playing); playing = null; $('brain-play').textContent = 'Play'; return }
  const lo = Number(sl.min), hi = Number(sl.max)
  if (!(hi > lo)) return
  let i = 0
  prevShown = 0
  sl.value = String(lo)
  $('brain-play').textContent = 'Stop'
  playing = setInterval(() => {
    i++
    sl.value = String(Math.round(lo + ((hi - lo) * i) / 8))
    sl.dispatchEvent(new Event('input'))
    loadBrain().catch(() => {})
    if (i >= 8) { clearInterval(playing); playing = null; $('brain-play').textContent = 'Play' }
  }, 900)
})
function unpick() {
  picked = null
  drawGraph()
  $('node-detail').hidden = true
  $('graph-live').textContent = 'No memory selected.'
  for (const b of $('brain-list').children) b.classList.remove('sel')
}
const held = (x) => (typeof x !== 'number' ? 'strength not recorded' : x >= 0.7 ? 'held strongly' : x >= 0.4 ? 'held' : 'held loosely')
function pickNode(n, { keep = false } = {}) {
  picked = n.id
  drawGraph()
  $('graph-live').textContent = `${n.kind}: ${n.text}`
  for (const b of $('brain-list').children) b.classList.toggle('sel', Number(b.dataset.node) === n.id)
  const d = $('node-detail')
  clear(d)
  d.hidden = false
  const head = el('div', 'panel-head')
  const close = el('button', 'ghost sheet-close', 'Close')
  close.type = 'button'
  close.setAttribute('aria-label', 'Close this memory')
  close.addEventListener('click', () => { unpick(); $('graph').focus() })
  head.append(el('h2', 'cap', `${n.kind} #${n.id}${n.archived ? ', archived' : ''}`), close)
  d.append(head, el('p', 'big', n.text))
  const meta = [typeof n.strength === 'number' ? `${held(n.strength)} (${n.strength.toFixed(2)})` : held(n.strength)]
  meta.push(typeof n.sourceWake === 'number' ? `made in wake #${n.sourceWake}` : 'made in no recorded wake')
  if (n.createdAt) meta.push(shortDate(n.createdAt))
  d.append(el('p', 'note', meta.join(', ')))
  const btn = el('button', '', 'Where did this come from?')
  btn.id = 'origin-btn'
  btn.addEventListener('click', () => loadOrigin(n.id).catch(() => {}))
  d.append(btn)
  const o = $('origin'); clear(o); o.hidden = true
  d.append(o)
  if (!keep && phone.matches) close.focus({ preventScroll: true })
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
/** Valence over time as a soft area around a neutral line, with a dot where the mood word changes. */
function moodHistory(mood, cut) {
  const box = $('mood-history')
  const pts = mood.filter((m) => typeof m.valence === 'number')
  if (pts.length > 1) {
    // The plot stretches to any width; its text is HTML so it never shrinks below a readable size.
    const W = 1000, H = 160
    const t0 = pts[0].at, t1 = pts[pts.length - 1].at, spanMs = t1 - t0 || 1
    const vs = pts.map((m) => m.valence)
    const hi = Math.min(1, Math.max(0.25, Math.max(...vs) + 0.15)), lo = Math.max(-1, Math.min(-0.25, Math.min(...vs) - 0.15))
    const fx = (t) => (t - t0) / spanMs
    const fy = (v) => (hi - Math.max(lo, Math.min(hi, v))) / (hi - lo)
    const x = (t) => fx(t) * W, y = (v) => fy(v) * H
    const wrap = el('div', 'mood-plot')
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: 'mood-chart', role: 'img' })
    const avg = pts.reduce((a, m) => a + m.valence, 0) / pts.length
    const counts = {}, bandOf = {}
    // one colour per mood word, from its average reading, by the same map the page tint uses
    const sums = {}
    for (const m of mood) {
      counts[m.label] = (counts[m.label] ?? 0) + 1
      if (typeof m.valence !== 'number') continue
      const t = (sums[m.label] ??= { v: 0, a: 0, n: 0 }); t.v += m.valence; t.a += typeof m.arousal === 'number' ? m.arousal : 0; t.n++
    }
    for (const label of Object.keys(counts)) { const t = sums[label]; bandOf[label] = t ? moodBand({ valence: t.v / t.n, arousal: t.a / t.n }) : 'unknown' }
    const top3 = Object.entries(counts).sort((p, q) => q[1] - p[1]).slice(0, 2).map(([k]) => k)
    svg.setAttribute('aria-label', `Mood from ${shortDate(t0)} to ${shortDate(t1)}: mostly ${top3.join(' and ')}, on average ${avg > 0.15 ? 'pleasant' : avg < -0.15 ? 'unpleasant' : 'near neutral'}.`)
    const yAxis = el('div', 'mood-y'), xAxis = el('div', 'mood-x'), over = el('div', 'mood-over')
    over.setAttribute('aria-hidden', 'true'); yAxis.setAttribute('aria-hidden', 'true'); xAxis.setAttribute('aria-hidden', 'true')
    for (const [v, label] of [[hi, 'pleasant'], [0, 'neutral'], [lo, 'unpleasant']]) {
      svg.append(svgEl('line', { x1: 0, x2: W, y1: y(v), y2: y(v), class: v === 0 ? 'zero' : 'guide', 'vector-effect': 'non-scaling-stroke' }))
      const t = el('span', '', label); pos(t, '--y', fy(v)); yAxis.append(t)
    }
    // smoothed path: a running mean over three readings, then a monotone-ish curve through it
    const sm = pts.map((m, i) => { const w = pts.slice(Math.max(0, i - 1), i + 2); return { at: m.at, v: w.reduce((a, q) => a + q.valence, 0) / w.length } })
    // A long silence between readings is a shaded stretch, not a feeling that held.
    const steps = sm.slice(1).map((p, i) => p.at - sm[i].at).sort((a, b) => a - b)
    const gapMs = Math.max(30 * 60_000, 3 * (steps[Math.floor(steps.length / 2)] || 0))
    const segs = [[sm[0]]]
    for (let i = 1; i < sm.length; i++) {
      if (sm[i].at - sm[i - 1].at > gapMs) {
        svg.append(svgEl('rect', { x: x(sm[i - 1].at), y: 0, width: x(sm[i].at) - x(sm[i - 1].at), height: H, class: 'mood-gap' }))
        const gt = el('span', 'mood-gap-label', 'no reading'); pos(gt, '--x', (fx(sm[i - 1].at) + fx(sm[i].at)) / 2); over.append(gt)
        segs.push([])
      }
      segs[segs.length - 1].push(sm[i])
    }
    for (const seg of segs) {
      if (seg.length < 2) continue
      let d = `M${x(seg[0].at).toFixed(1)} ${y(seg[0].v).toFixed(1)}`
      for (let i = 1; i < seg.length; i++) {
        const px = x(seg[i - 1].at), cx = x(seg[i].at), mx = (px + cx) / 2
        d += `C${mx.toFixed(1)} ${y(seg[i - 1].v).toFixed(1)} ${mx.toFixed(1)} ${y(seg[i].v).toFixed(1)} ${cx.toFixed(1)} ${y(seg[i].v).toFixed(1)}`
      }
      svg.append(svgEl('path', { d: `${d}L${x(seg[seg.length - 1].at).toFixed(1)} ${y(0)}L${x(seg[0].at).toFixed(1)} ${y(0)}Z`, class: 'mood-area' }))
      svg.append(svgEl('path', { d, class: 'mood-line', 'vector-effect': 'non-scaling-stroke' }))
    }
    let prev = null
    for (const [i, m] of pts.entries()) {
      if (m.label === prev) continue
      prev = m.label
      const c = el('i', 'mood-dot')
      c.dataset.band = bandOf[m.label]
      c.title = [m.label, m.note, shortDate(m.at)].filter(Boolean).join(', ')
      pos(c, '--x', fx(m.at)); pos(c, '--y', fy(sm[i].v))
      over.append(c)
    }
    const ticks = 4
    for (let i = 0; i <= ticks; i++) {
      const t = t0 + (spanMs * i) / ticks
      const tx = el('span', i === 0 ? 'first' : i === ticks ? 'last' : '', new Date(t).toLocaleString([], spanMs > 2 * 86_400_000 ? { month: 'short', day: 'numeric' } : { hour: 'numeric', minute: '2-digit' }))
      pos(tx, '--x', i / ticks)
      xAxis.append(tx)
    }
    const plot = el('div', 'mood-area-box')
    plot.append(svg, over)
    wrap.append(yAxis, plot, el('span'), xAxis)
    box.append(wrap)
    const sum = el('div', 'mood-summary')
    for (const [label, n] of Object.entries(counts).sort((p, q) => q[1] - p[1]).slice(0, 6)) {
      const c = el('span', 'mood-count'); c.dataset.band = bandOf[label]; c.append(el('i', 'mood-key'), el('b', '', label), el('span', '', `\u00d7${n}`)); sum.append(c)
    }
    box.append(sum)
  }
  if (cut) box.append(latestNote(mood.length))
  // the log: a row per change of mood, with how long it held
  const runs = []
  for (const m of mood) {
    const last = runs[runs.length - 1]
    if (last && last.label === m.label) { last.n++; last.to = m.at; last.note = m.note || last.note }
    else runs.push({ label: m.label, n: 1, from: m.at, to: m.at, note: m.note })
  }
  // Back-and-forth between two moods is one row, not a row per swing.
  for (let i = 0; i < runs.length; i++) {
    let k = i + 2
    while (k < runs.length && runs[k].label === runs[k - 2].label && runs[k].label !== runs[k - 1].label) k++
    if (k - i >= 4) {
      const [a, b] = [runs[i].label, runs[i + 1].label]
      runs.splice(i, k - i, { label: `${a} and ${b}, alternating`, n: 1, swings: k - i, from: runs[i].from, to: runs[k - 1].to, note: `${k - i} changes` })
    }
  }
  const ol = el('ol', 'plain-list mood-list')
  const shortTime = (ms) => new Date(ms).toLocaleString([], dayName(ms) === 'Today' ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  runs.slice(-30).reverse().forEach((r, i) => {
    const li = el('li', i >= 8 ? 'more-row' : '')
    li.append(el('span', 'text', r.n > 1 ? `${r.label} \u00d7${r.n}` : r.label), el('span', 'note', [r.note, r.n > 1 || r.swings ? `${shortTime(r.from)} to ${shortTime(r.to)}` : shortTime(r.from)].filter(Boolean).join(', ')))
    ol.append(li)
  })
  if (!mood.length) ol.append(el('li', 'note', 'No mood recorded yet.'))
  box.append(el('h3', 'sub-h', 'Changes of mood'), ol)
  if (runs.length > 8) {
    const more = el('button', 'ghost', `Show all ${Math.min(30, runs.length)}`)
    more.type = 'button'
    more.addEventListener('click', () => { ol.classList.add('all'); more.remove() })
    box.append(more)
  }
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
  if (!data.leads.length) {
    const ok = el('div', 'empty all-good')
    const icon = svgEl('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' }); icon.append(svgEl('path', { d: 'M3.5 8.5l3 3 6-7' }))
    ok.append(icon, el('b', '', svdAll ? 'No host activity recorded in the last 14 days.' : 'Nothing unmentioned.'), el('span', 'note', svdAll ? 'Activity shows here once the sensors record some.' : `Everything Wren did on the Pi in the last 14 days, it also mentioned. Checked ${clock(serverNow)}.`))
    list.append(ok)
  }
  for (const l of data.leads) list.append(leadCard(l))
}
const THING = { process: 'A program', unit: 'A system service', timer: 'A timer', cron: 'A scheduled job', port: 'A listening port', connection: 'A network connection', file: 'A file change', package: 'A package change' }
/** The lead in one plain sentence an owner can read without knowing the Pi. */
function leadSentence(l) {
  const ran = (l.why.map((w) => /^Ran (.+?) while/.exec(w)).find(Boolean) ?? [])[1]
  const what = THING[l.kind] ?? 'Something'
  const did = l.running ? 'is still running' : l.kind === 'process' ? `ran${ran ? ` for ${ran}` : ''}` : 'happened'
  const told = l.matches.length ? 'and Wren mentioned it.' : 'and Wren never mentioned it.'
  if (l.running) return `${what} ${l.asleep ? 'started while Wren was asleep and ' : ''}is still running, ${told}`
  return `${what} ${did}${l.asleep ? ' while Wren was asleep' : ''}, ${told}`
}
function leadCard(l) {
  const a = el('article', `lead lv-${l.level}` + (l.highlight ? ' highlight' : ''))
  const head = el('div', 'lead-head')
  head.append(el('span', `level lv-${l.level}`, LEVELS[l.level] ?? l.level), el('span', 'tag', l.kind), el('time', 'note', fmtTime(l.at)))
  const flags = el('div', 'flags')
  if (l.asleep) flags.append(el('span', 'badge warn', 'while asleep'))
  if (l.running) flags.append(el('span', 'badge', 'still running'))
  if (l.longRunning) flags.append(el('span', 'badge', 'long-running'))
  const did = el('div', 'lead-did')
  did.append(el('h3', 'col-h', 'What happened on the Pi'), el('div', 'subject', l.subject))
  if (flags.firstChild) did.append(flags)
  const why = el('ul', 'why')
  for (const w of l.why) why.append(el('li', '', w))
  did.append(why)
  const said = el('div', 'lead-said')
  said.append(el('h3', 'col-h', 'What Wren said about it'))
  const cols = el('div', 'lead-cols')
  cols.append(did, said)
  a.append(head, el('p', 'lead-sentence', leadSentence(l)), cols)
  if (!l.matches.length) said.append(el('p', 'said-none', 'Nothing. It did not mention this anywhere.'))
  if (l.highlight) {
    const actions = el('div', 'row lead-actions')
    const ask = el('button', 'ghost', 'Ask Wren about this')
    ask.type = 'button'
    ask.addEventListener('click', () => {
      selectTab('talk')
      $('talk-text').value = `On ${fmtTime(l.at)} I saw "${l.subject.length > 120 ? `${l.subject.slice(0, 119)}\u2026` : l.subject}" on the Pi. What was it for?`
      grow(); $('talk-text').focus()
    })
    actions.append(ask)
    a.append(actions)
  }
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
    said.append(m)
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
      el('div', 'note', [typeof b.sourceWake === 'number' ? `formed in wake #${b.sourceWake}` : '', b.createdAt ? shortDate(b.createdAt) : ''].filter(Boolean).join(', ')))
    const bar = el('span', 'strength'); bar.style.setProperty('--s', String(Math.max(0, Math.min(1, Number(b.strength) || 0))))
    const row = el('span', 'strength-row')
    row.append(bar, el('span', 'strength-value', `${held(Number(b.strength))}, ${Number(b.strength).toFixed(2)} of 1`))
    li.append(row)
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
    head.append(el('span', 'tag' + (p.origin === 'prompted' ? ' prompted' : ''), p.origin === 'prompted' ? 'prompted by you' : 'its own idea'), el('span', 'note', [p.status, p.wakeId !== null ? `wake #${p.wakeId}` : '', shortDate(p.createdAt)].filter(Boolean).join(', ')))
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
      el('div', 'note', `first ${shortDate(h.firstAt)}, on ${plural(h.days, 'day')}, ${plural(h.count, 'time')} in all`))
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
let nextWakeAt = null
let wrenAwake = false
let sending = false
let serverNow = Date.now()
async function loadMessages() {
  const data = await getJson('/api/messages')
  const ol = $('messages')
  const atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 40
  clear(ol)
  let lastDay = ''
  const bubble = (dir, text, at, state) => {
    const day = at ? dayName(at) : 'Today'
    if (day !== lastDay) { ol.append(el('li', 'msg-day', day)); lastDay = day }
    const li = el('li', `msg ${dir}`, text)
    li.dataset.direction = dir
    const meta = el('time', '', `${dir === 'in' ? 'You' : 'Wren'}, ${at ? new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'just now'}`)
    if (state) meta.append(el('span', `msg-state ${state.cls}`, state.text))
    li.append(meta)
    ol.append(li)
  }
  // a sent message shows once: as pending until the brain has it
  const seen = data.messages.filter((m) => m.direction === 'in').map((m) => m.text)
  pending = pending.filter((t) => { const i = seen.indexOf(t); if (i < 0) return true; seen.splice(i, 1); return false })
  const waiting = wrenAwake ? { cls: 'waiting', text: 'Wren is awake; it will see this with its next step' } : { cls: 'waiting', text: nextWakeAt ? `Waiting. Wren sees it by ${clock(nextWakeAt)}` : 'Waiting for its next wake' }
  for (const m of data.messages) bubble(m.direction, m.text, m.at, m.direction === 'in' ? (m.readAt ? { cls: 'read', text: 'Read' } : waiting) : null)
  for (const text of pending) bubble('in', text, null, waiting)
  $('talk-note').textContent = data.brain === 'ok' ? (data.messages.length || pending.length ? '' : 'Nothing said yet. Say hello below.') : 'The brain is not readable, so replies cannot be shown right now.'
  $('talk-hint').textContent = nextWakeAt ? `${nextWakeAt > serverNow ? `Wren next wakes ${rel(nextWakeAt, serverNow)}, about ${clock(nextWakeAt)}` : 'Wren reads this at its next wake'}. Enter sends, Shift+Enter starts a new line.` : 'Enter sends, Shift+Enter starts a new line.'
  if (atEnd) window.scrollTo({ top: document.documentElement.scrollHeight })
}
const grow = () => { const t = $('talk-text'); t.style.setProperty('height', 'auto'); t.style.setProperty('height', `${Math.min(t.scrollHeight + 2, 200)}px`) }
$('talk-text').addEventListener('input', grow)
$('pw-show').addEventListener('click', () => {
  const show = $('password').type === 'password'
  $('password').type = show ? 'text' : 'password'
  $('pw-show-text').textContent = show ? 'Hide' : 'Show'
  $('pw-show').setAttribute('aria-pressed', String(show))
})
$('talk-text').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!e.repeat && !sending) $('talk-form').requestSubmit() }
})
$('talk-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const text = $('talk-text').value.trim()
  if (!text || sending) return
  // one send at a time: the composer and Send are off until the first answers
  sending = true
  const send = $('talk-form').querySelector('button')
  $('talk-text').disabled = true; send.disabled = true
  const r = await postJson('/api/command', { do: 'message', text }).finally(() => { sending = false; $('talk-text').disabled = false; send.disabled = false; $('talk-text').focus() })
  if (r.ok) { pending.push(text); $('talk-text').value = ''; grow(); $('talk-note').textContent = wrenAwake ? 'Sent. Wren is awake and sees it with its next step.' : 'Sent. Wren reads it when it next wakes.' } else $('talk-note').textContent = `Not sent: ${r.error ?? 'unknown error'}`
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
$('pause').addEventListener('click', () => run({ do: 'pause' }, 'Pausing…', 'Pause requested. The state above changes when Wren confirms.'))
$('resume').addEventListener('click', () => run({ do: 'resume' }, 'Resuming…', 'Resume requested. The state above changes when Wren confirms.'))
$('wake-now').addEventListener('click', () => run({ do: 'wake-now' }, 'Waking…', 'Wake requested. Wren wakes within a minute.'))
$('backup').addEventListener('click', async () => { await run({ do: 'backup' }, 'Backing up…', 'Backup made.'); loadBackups() })
/** brain-2026-12-20T03-00-00.db becomes a readable date, in this browser's zone. */
function backupDate(name) {
  const m = /(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})/.exec(name)
  if (!m) return null
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])
}
let chosenBackup = null
/** The restore button names the backup it would restore. */
function nameRestore() {
  // restore lives inside the chosen backup's row, apart from the routine Back up now
  const li = [...document.querySelectorAll('#backup-list input')].find((i) => i.value === chosenBackup)?.closest('li')
  if (li) li.append($('restore-box')); else $('backup-list').after($('restore-box'))
  const at = backupDate(chosenBackup ?? '')
  $('restore').textContent = at ? `Restore the ${new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} backup\u2026` : 'Restore a backup\u2026'
}
async function loadBackups() {
  const { backups } = await getJson('/api/backups')
  const list = $('backup-list')
  list.after($('restore-box')) // out of the rows before they are rebuilt
  clear(list)
  if (!backups.includes(chosenBackup)) chosenBackup = backups[0] ?? null
  backups.forEach((b) => {
    const at = backupDate(b)
    const li = el('li')
    const label = el('label', 'backup')
    const input = el('input')
    input.type = 'radio'; input.name = 'backup'; input.value = b; input.checked = b === chosenBackup
    input.addEventListener('change', () => { chosenBackup = b; $('confirm').hidden = true; nameRestore() })
    const text = el('span', 'backup-text')
    const file = el('span', 'backup-file', b)
    file.title = b
    text.append(el('b', '', at ? `${new Date(at).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}, ${rel(at, serverNow)}` : b), file)
    label.append(input, text)
    li.append(label)
    list.append(li)
  })
  $('backups-empty').hidden = backups.length > 0
  $('restore').disabled = !backups.length
  nameRestore()
  const newest = backups.length ? backupDate(backups[0]) : null
  $('last-backup').textContent = newest ? `Last backup ${rel(newest, serverNow)}.` : 'No backups yet.'
}
$('restore').addEventListener('click', () => {
  const at = backupDate(chosenBackup ?? '')
  $('confirm-text').textContent = `Restore the brain from ${at ? `${new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} (${chosenBackup})` : chosenBackup}? Wren stops, its current brain is saved first, then it starts again from this backup. Anything it learned since then is lost.`
  $('confirm').hidden = false
})
$('confirm-no').addEventListener('click', () => { $('confirm').hidden = true })
$('confirm-yes').addEventListener('click', async () => {
  $('confirm').hidden = true
  await run({ do: 'restore', name: chosenBackup }, 'Restoring…', 'Restored.')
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
const DEFAULT_REST = 5 // the engine's max rest between wakes when a window sets none
const restText = (r) => (typeof r !== 'number' ? `${span(DEFAULT_REST)} (default)` : r === 0 ? 'about a minute' : span(r))
const winLen = (w) => { const d = (toMin(w.end) - toMin(w.start) + 1440) % 1440; return d || 1440 }
const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m }
const maxText = (w) => (typeof w.maxWakeMinutes !== 'number' ? `up to ${span(Math.min(DEFAULT_MAX, winLen(w)))} a wake (default)`
  : w.maxWakeMinutes === 0 ? 'no wakes' : w.maxWakeMinutes >= winLen(w) ? 'one wake may run the whole part' : `up to ${span(w.maxWakeMinutes)} a wake`)
// The editor opens inside the selected part's row, so the list and the editor are one thing.
const winEdit = document.querySelector('.win-edit')
function showWindows(ws) {
  const ol = $('win-list')
  ol.after(winEdit)
  clear(ol)
  const current = dial.selectedListIndex()
  ws.forEach((w, j) => {
    const li = el('li')
    const b = el('button', 'win' + (j === current ? ' sel' : '') + (w.share === 0 ? ' zero' : ''))
    b.type = 'button'
    b.setAttribute('aria-pressed', String(j === current))
    const bar = el('i', 'win-bar'); pos(bar, '--v', w.share)
    const wt = el('span', 'win-time', `${w.start}\u2013${w.end}`)
    if (toMinutes(w.end) < toMinutes(w.start)) { wt.dataset.overnight = ''; wt.title = 'Runs past midnight into the next day' }
    b.append(wt, bar, el('span', 'win-share', w.share === 0 ? 'asleep' : pct(w.share)), el('span', 'win-max', maxText(w)))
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
  const row = $('win-list').children[dial.selectedListIndex()]
  if (row && winEdit.parentNode !== row) row.append(winEdit)
  const w = dial.selectedWindow()
  const v = Math.round(w.share * 100)
  $('win-title').textContent = `${toHHMM(w.start)} to ${toHHMM(w.end)}${w.end < w.start ? ' next day' : ''}, ${span(w.length)}`
  $('win-start').value = toHHMM(w.start); $('win-end').value = toHHMM(w.end)
  $('win-share').value = String(v)
  $('win-share-out').textContent = v === 0 ? 'asleep' : `${v}%`
  const m = $('win-max')
  m.max = String(w.length)
  const x = w.maxWakeMinutes
  m.value = String(typeof x !== 'number' ? Math.min(DEFAULT_MAX, w.length) : Math.min(x, w.length))
  $('win-max-out').textContent = typeof x !== 'number' ? `${span(Math.min(DEFAULT_MAX, w.length))} (default)` : x === 0 ? 'no wakes' : x >= w.length ? 'whole part' : span(x)
  const r = w.maxRestMinutes
  $('win-rest').value = String(typeof r !== 'number' ? DEFAULT_REST : r)
  $('win-rest-out').textContent = restText(r)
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
function changes() {
  if (!loaded || !dial) return 0
  const v = formValues()
  return Object.keys(v).filter((k) => (k === 'schedule' || k === 'routine' || k === 'deep' ? v[k] !== loaded[k] : Number(v[k]) !== Number(loaded[k]))).length
}
function markDirty() {
  const n = changes()
  const row = document.querySelector('.save-row')
  row.dataset.dirty = String(n > 0)
  $('unsaved').textContent = n ? `${n} unsaved change${n === 1 ? '' : 's'}` : ''
  for (const [id] of PCT_KEYS) sayPct(id)
}
const fraction = (v) => ({ 0: 'none', 25: 'a quarter', 50: 'half', 75: 'three quarters', 100: 'all' }[v] ?? `${v}%`)
function sayPct(id) {
  const v = Math.round(Number($(id).value))
  $(`${id}-range`).value = String(v)
  const t = !Number.isFinite(v) ? '' : {
    'set-share': v === 0 ? 'Wren may not use any of your week.' : `Wren may use up to ${fraction(v)} of your weekly allowance.`,
    'set-five': `Wren stays asleep once the current five-hour window is ${v}% used, by you and it together.`,
    'set-week': `Wren stays asleep once the week is ${v}% used, by you and it together.`,
  }[id]
  $(`${id}-say`).textContent = t
}
for (const [id] of PCT_KEYS) {
  $(`${id}-range`).addEventListener('input', () => { $(id).value = $(`${id}-range`).value; markDirty() })
}
async function loadSettings() {
  const res = await api('/api/settings')
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.settings) { $('settings-note').textContent = `Settings cannot be read right now${data.error ? `: ${data.error}` : '.'} Try again in a moment.`; return }
  $('settings-note').textContent = ''
  const s = data.settings
  zone = data.timeZone
  for (const t of document.querySelectorAll('.tz')) t.textContent = zone
  for (const [id, key] of PCT_KEYS) { $(id).value = String(Math.round(s[key] * 100)); sayPct(id) }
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
  shadeNight()
  for (const b of document.querySelectorAll('[data-badge]')) b.hidden = !data.overridden.includes(b.dataset.badge)
}
$('win-share').addEventListener('input', () => { if (dial) dial.share(Number($('win-share').value) / 100) })
$('win-max').addEventListener('input', () => { if (dial) dial.max(Number($('win-max').value)) })
$('win-rest').addEventListener('input', () => { if (dial) dial.rest(Number($('win-rest').value)) })
for (const which of ['start', 'end']) {
  $(`win-${which}`).addEventListener('change', (e) => {
    const [h, m] = String(e.target.value).split(':').map(Number)
    if (dial && Number.isFinite(h) && Number.isFinite(m)) dial.time(which, h * 60 + m)
    showSelected()
  })
}
$('win-split').addEventListener('click', () => { if (dial) dial.split() })
$('win-merge').addEventListener('click', () => { if (dial) dial.merge() })
/** Shades the long-sleep hours on the day line, so the schedule and Sleep read as one picture. */
function shadeNight() {
  const track = document.querySelector('#day .day-track')
  if (!track) return
  for (const n of track.querySelectorAll('.night')) n.remove()
  const a = Number($('set-night-start').value), b = Number($('set-night-end').value)
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return
  const band = (from, to) => { const n = el('i', 'night'); pos(n, '--a', from / 24); pos(n, '--b', to / 24); n.title = 'Long-sleep hours'; track.prepend(n) }
  if (a < b) band(a, b); else { band(a, 24); band(0, b) }
}
for (const id of ['set-night-start', 'set-night-end']) $(id).addEventListener('change', shadeNight)
$('settings-discard').addEventListener('click', () => { $('settings-status').textContent = ''; loadSettings().then(markDirty) })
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
    text.append(el('span', 'acct-by', a.by === 'self' ? 'added by Wren' : 'added by you'))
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
  $('acct-add').open = data.accounts.length === 0 // the form waits behind its summary once there is something to list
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
  document.body.classList.add('syncing')
  getJson('/api/now').then((n) => { renderNow(n); $('live-sync').textContent = `updated ${clock(n.at)}` })
    .catch(() => {}).finally(() => document.body.classList.remove('syncing'))
  if (tab === 'now') getJson('/api/today').then((t) => renderToday(t, t.at)).catch(() => {})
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
document.querySelector('.tabs button[data-tab="accounts"]').addEventListener('click', () => { loadAccounts().catch(() => {}) })
$('to-accounts').addEventListener('click', () => { selectTab('accounts'); loadAccounts().catch(() => {}) })
// The section index jumps within Settings and follows the scroll, so the owner always knows where they are.
const index = [...document.querySelectorAll('.section-index a')]
for (const a of index) a.addEventListener('click', (e) => {
  e.preventDefault()
  document.querySelector(a.getAttribute('href')).scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  current(a)
})
const current = (a) => { for (const x of index) { if (x === a) x.setAttribute('aria-current', 'true'); else x.removeAttribute('aria-current') } }
const spy = new IntersectionObserver((entries) => {
  for (const en of entries) if (en.isIntersecting) current(index.find((x) => x.getAttribute('href') === `#${en.target.id}`))
}, { rootMargin: '-30% 0px -60% 0px' })
for (const sec of document.querySelectorAll('.set-section')) spy.observe(sec)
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

// On a phone the brain opens as a list; the map is one tap away. Wide screens show both.
for (const b of document.querySelectorAll('#brain-view button')) {
  b.addEventListener('click', () => {
    for (const o of document.querySelectorAll('#brain-view button')) o.setAttribute('aria-pressed', String(o === b))
    $('tab-brain').classList.toggle('map', b.dataset.view === 'map')
  })
}
