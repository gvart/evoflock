// Settings: the day schedule editor, limits and models, controls, backups with a typed-name restore, and its accounts.
import { $, el, api, getJson, postJson, clock, minOfDay, when, spanWords, MIN } from './util.js'
import { S, computeState, liveWake, kick, applyTheme } from './app.js'
import { nameOf, lifeGate, drawLifeLine, drawPart } from './life.js'
import { claudeBox } from './claude.js'
import { loadHosts } from './hosts.js'

let setClaude = null
/** Its mind: only a server with the life cycle can connect Claude from here. */
function drawMind() {
  const has = !!S.now && 'setupDone' in S.now
  $('mind-card').hidden = !has
  $('toc-mind').hidden = !has
  if (has) (setClaude ??= claudeBox($('set-claude'))).load()
}

/** End this life now: only for a living creature with a name, on a server with the life cycle. */
function drawDanger() {
  const c = S.now?.creature
  const show = !!c && c.state !== 'dead'
  $('g-danger').hidden = !show
  $('toc-danger').hidden = !show
  $('toc-part').hidden = !show
  if (show) $('end-word').textContent = endWord()
}
/** The exact words to type: its name, or "life <id>" while it has none. */
const endWord = () => { const c = S.now?.creature; return c?.name ? c.name.trim() : `life ${c?.lifeId}` }
const endMatches = () => !!S.now?.creature && $('end-name').value.trim() === endWord()

/** The word typed to confirm a restore: its name, or RESTORE while it has none. */
const confirmWord = () => (S.now?.creature && !S.now.creature.name ? 'RESTORE' : nameOf().toUpperCase())

const DAY_MIN = 1440
const SNAP = 30
const MIN_PART = 30
const MAX_PARTS = 8
const DEFAULT_RUN = 60
const DEFAULT_REST = 5

let loaded = null // what the helper last returned
let parts = [] // the draft: [{ start, share 0..100, maxRun | null, maxRest | null }], sorted by start
let sel = 0
let status = 'idle' // idle | dirty | saved | error
let errorText = ''
let tab = 'schedule'

// ---- schedule model (pure)
const hm = (m) => `${String(Math.floor(((m % DAY_MIN) + DAY_MIN) % DAY_MIN / 60)).padStart(2, '0')}:${String(((m % 60) + 60) % 60).padStart(2, '0')}`
const toMin = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m }
export const lenOf = (ps, i) => ((ps[(i + 1) % ps.length].start - ps[i].start + DAY_MIN) % DAY_MIN) || DAY_MIN
const endOf = (ps, i) => ps[(i + 1) % ps.length].start
const snap = (m) => Math.round(m / SNAP) * SNAP
export function shareWord(s) { return s === 0 ? 'Sleeps' : s <= 25 ? 'A little' : s <= 55 ? 'Some' : s <= 85 ? 'A lot' : 'All it likes' }
export function minWords(m) { if (m < 60) return `${m} min`; const h = Math.floor(m / 60), r = m % 60; return r ? `${h} h ${r} min` : `${h} h` }

export function fromWindows(ws) {
  return ws.map((w) => ({ start: toMin(w.start), share: Math.round(w.share * 100), maxRun: w.maxWakeMinutes ?? null, maxRest: w.maxRestMinutes ?? null }))
    .sort((a, b) => a.start - b.start)
}
export function toWindows(ps) {
  return ps.map((p, i) => ({
    start: hm(p.start), end: hm(endOf(ps, i)), share: Math.round(p.share) / 100,
    ...(p.maxRun === null ? {} : { maxWakeMinutes: p.maxRun }),
    ...(p.maxRest === null ? {} : { maxRestMinutes: p.maxRest }),
  }))
}
/** Applies an edit, then keeps every run within its part: a run as long as its part grows and shrinks with it. */
function edit(fn) {
  const full = parts.map((p, i) => p.maxRun !== null && p.maxRun >= lenOf(parts, i))
  const ids = parts.map((p) => p)
  fn()
  parts.sort((a, b) => a.start - b.start)
  parts.forEach((p, i) => {
    const len = lenOf(parts, i)
    const was = ids.indexOf(p)
    if (p.maxRun !== null && (p.maxRun > len || (was >= 0 && full[was]))) p.maxRun = len
  })
  if (status !== 'error') status = 'idle'
  errorText = ''
  draw()
}
/** Moves part i's start to m, if both it and the part before stay at least 30 minutes. */
export function canMove(ps, i, m) {
  if (ps.length < 2) return false
  const prev = ps[(i - 1 + ps.length) % ps.length], next = ps[(i + 1) % ps.length]
  const fromPrev = (m - prev.start + DAY_MIN) % DAY_MIN, toNext = (next.start - m + DAY_MIN) % DAY_MIN
  return fromPrev >= MIN_PART && toNext >= MIN_PART && fromPrev + toNext <= lenOf(ps, (i - 1 + ps.length) % ps.length) + lenOf(ps, i)
}
function moveStart(i, m) {
  m = ((m % DAY_MIN) + DAY_MIN) % DAY_MIN
  if (!canMove(parts, i, m)) return false
  const p = parts[i]
  edit(() => { p.start = m })
  sel = parts.indexOf(p)
  draw()
  return true
}

// ---- data
export async function loadSettings() {
  const res = await api('/api/settings')
  if (!res.ok) throw new Error('settings unavailable')
  const d = await res.json()
  loaded = d
  if (status !== 'dirty' && !isDirty()) { parts = fromWindows(d.settings.schedule); sel = Math.min(sel, parts.length - 1) }
  fillLimits(false)
  return d.settings
}
const isDirty = () => loaded && parts.length && JSON.stringify(toWindows(parts)) !== JSON.stringify(toWindows(fromWindows(loaded.settings.schedule)))

export function initSettings() {
  for (const b of document.querySelectorAll('[data-st]')) b.addEventListener('click', () => { location.hash = `#/settings/${b.dataset.st}` })
  const tabs = [...document.querySelectorAll('[data-st]')]
  for (const b of tabs) b.addEventListener('keydown', (e) => {
    const vis = tabs.filter((x) => x.offsetParent !== null)
    const i = vis.indexOf(b)
    const j = e.key === 'ArrowRight' ? (i + 1) % vis.length : e.key === 'ArrowLeft' ? (i + vis.length - 1) % vis.length : -1
    if (j >= 0) { e.preventDefault(); vis[j].focus(); location.hash = `#/settings/${vis[j].dataset.st}` }
  })
  // schedule editor
  const p = () => parts[sel]
  $('share-minus').addEventListener('click', () => edit(() => { p().share = Math.max(0, p().share - 5) }))
  $('share-plus').addEventListener('click', () => edit(() => { p().share = Math.min(100, p().share + 5) }))
  for (const [word, v] of [['Sleep', 0], ['A little', 25], ['Some', 50], ['A lot', 75], ['All', 100]]) {
    const b = el('button', '', word); b.type = 'button'; b.dataset.share = String(v)
    b.addEventListener('click', () => edit(() => { p().share = v }))
    $('presets').append(b)
  }
  $('run-minus').addEventListener('click', () => edit(() => { p().maxRun = Math.max(0, Math.min(p().maxRun ?? DEFAULT_RUN, lenOf(parts, sel)) - 15) }))
  $('run-plus').addEventListener('click', () => edit(() => { p().maxRun = Math.min(lenOf(parts, sel), (p().maxRun ?? DEFAULT_RUN) + 15) }))
  $('run-default').addEventListener('click', () => edit(() => { p().maxRun = null }))
  $('rest-minus').addEventListener('click', () => edit(() => { p().maxRest = Math.max(0, (p().maxRest ?? DEFAULT_REST) - 5) }))
  $('rest-plus').addEventListener('click', () => edit(() => { p().maxRest = Math.min(DAY_MIN, (p().maxRest ?? DEFAULT_REST) + 5) }))
  $('rest-default').addEventListener('click', () => edit(() => { p().maxRest = null }))
  $('start-minus').addEventListener('click', () => moveStart(sel, snap(p().start - SNAP)))
  $('start-plus').addEventListener('click', () => moveStart(sel, snap(p().start + SNAP)))
  $('end-minus').addEventListener('click', () => { const j = (sel + 1) % parts.length; const keep = parts[sel]; if (moveStart(j, snap(parts[j].start - SNAP))) { sel = parts.indexOf(keep); draw() } })
  $('end-plus').addEventListener('click', () => { const j = (sel + 1) % parts.length; const keep = parts[sel]; if (moveStart(j, snap(parts[j].start + SNAP))) { sel = parts.indexOf(keep); draw() } })
  $('split').addEventListener('click', () => {
    const cur = p(), len = lenOf(parts, sel)
    let mid = snap(cur.start + len / 2)
    if ((mid - cur.start + DAY_MIN) % DAY_MIN < MIN_PART) mid += SNAP
    if (len - ((mid - cur.start + DAY_MIN) % DAY_MIN) < MIN_PART) mid -= SNAP
    edit(() => { parts.push({ ...cur, start: mid % DAY_MIN }) })
    sel = parts.indexOf(cur)
    draw()
  })
  $('merge').addEventListener('click', () => {
    const cur = p()
    edit(() => { parts.splice((sel + 1) % parts.length, 1) })
    sel = parts.indexOf(cur)
    draw()
  })
  $('sched-discard').addEventListener('click', () => { parts = fromWindows(loaded.settings.schedule); sel = Math.min(sel, parts.length - 1); status = 'idle'; draw() })
  $('sched-save').addEventListener('click', saveSchedule)
  // limits
  for (const id of ['set-share', 'set-five', 'set-week']) $(id).addEventListener('input', () => fillLimits(true))
  for (const id of ['set-routine', 'set-deep', 'set-night-start', 'set-night-end']) $(id).addEventListener('change', () => fillLimits(true))
  for (const id of ['set-night-start', 'set-night-end']) for (let h = 0; h < 24; h++) { const o = el('option', '', `${String(h).padStart(2, '0')}:00`); o.value = String(h); $(id).append(o) }
  $('lim-save').addEventListener('click', saveLimits)
  // controls
  $('ctl-pause').addEventListener('click', async () => {
    const paused = !!S.now?.paused
    ctlMsg(paused ? 'Resuming…' : 'Pausing…')
    const r = await postJson('/api/command', { do: paused ? 'resume' : 'pause' })
    ctlMsg(r.ok ? (paused ? 'Resumed. It wakes on its schedule again.' : 'Paused. It won’t wake until you resume.') : `Didn’t work: ${r.error ?? 'the Pi did not answer'}`, !r.ok)
    kick()
  })
  $('ctl-wake').addEventListener('click', async () => {
    ctlMsg('Waking it…')
    const r = await postJson('/api/command', { do: 'wake-now' })
    ctlMsg(r.ok ? 'It wakes within a minute.' : `Didn’t work: ${r.error ?? 'the Pi did not answer'}`, !r.ok)
    kick()
  })
  // backups and restore
  $('bk-now').addEventListener('click', async () => {
    $('bk-now').disabled = true
    bkMsg('Backing up…')
    const r = await postJson('/api/command', { do: 'backup' })
    $('bk-now').disabled = false
    bkMsg(r.ok ? 'Backed up.' : `Not backed up: ${r.error ?? 'the Pi did not answer'}`, !r.ok)
    loadBackups()
  })
  $('end-name').addEventListener('input', () => { $('end-go').disabled = !endMatches() })
  $('end-go').addEventListener('click', async () => {
    if (!endMatches()) return
    $('end-go').disabled = true
    $('end-msg').className = 'small'
    $('end-msg').textContent = 'Ending its life…'
    const r = await postJson('/api/creature/end', { name: $('end-name').value.trim() })
    if (!r.ok) { $('end-msg').className = 'small is-err'; $('end-msg').textContent = `It was not ended: ${r.error ?? 'the Pi did not answer'}`; $('end-go').disabled = !endMatches(); return }
    $('end-name').value = ''
    $('end-msg').textContent = 'Its life has ended. It is archived; nothing was deleted.'
    await kick()
    location.hash = '#/nursery'
  })
  $('rs-name').addEventListener('input', () => { $('rs-go').disabled = $('rs-name').value.trim().toUpperCase() !== confirmWord() })
  $('rs-keep').addEventListener('click', closeRestore)
  $('rs-go').addEventListener('click', async () => {
    if ($('rs-name').value.trim().toUpperCase() !== confirmWord() || !restoring) return
    $('rs-go').disabled = true
    bkMsg('Backing up its brain as it is now, then restoring…')
    const r = await postJson('/api/command', { do: 'restore', name: restoring })
    closeRestore()
    bkMsg(r.ok ? 'Restored. Its brain from before is kept as a backup, so you can undo this.' : `Not restored: ${r.error ?? 'the Pi did not answer'}`, !r.ok)
    loadBackups()
    kick()
  })
  // accounts
  $('acc-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    const account = { service: $('acc-service').value.trim(), username: $('acc-user').value.trim(), secret: $('acc-secret').value }
    accMsg('Adding…')
    const r = await postJson('/api/command', { do: 'accounts-add', account })
    $('acc-secret').value = '' // never kept, whatever happened
    if (!r.ok) { accMsg(`Not added: ${r.error ?? 'the Pi did not answer'}`, true); return }
    $('acc-service').value = ''; $('acc-user').value = ''
    accMsg(`Added ${account.service}. Its secret is stored on the Pi and won’t be shown again.`)
    loadAccounts()
  })
}

function ctlMsg(t, bad = false) { $('ctl-msg').textContent = t; $('ctl-msg').classList.toggle('is-err', bad) }
function bkMsg(t, bad = false) { $('bk-msg').textContent = t; $('bk-msg').classList.toggle('is-err', bad) }
function accMsg(t, bad = false) { $('acc-msg').textContent = t; $('acc-msg').classList.toggle('is-err', bad) }

export async function showSettings(sub) {
  const want = ['schedule', 'limits', 'accounts', 'hosts'].includes(sub) ? sub : (tab === 'accounts' && !matchMedia('(min-width: 800px)').matches ? 'schedule' : tab)
  tab = want
  for (const b of document.querySelectorAll('[data-st]')) { b.setAttribute('aria-selected', String(b.dataset.st === want)); b.tabIndex = b.dataset.st === want ? 0 : -1 }
  for (const id of ['schedule', 'limits', 'accounts', 'hosts']) $(`sp-${id}`).hidden = id !== want
  $('p-settings').querySelector('.st-seg').hidden = want === 'accounts' && !matchMedia('(min-width: 800px)').matches
  if (want === 'schedule') {
    try { S.settings = await loadSettings(); $('sched-off').hidden = true } catch { $('sched-off').textContent = 'The schedule can’t be read right now. Is the helper running on the Pi?'; $('sched-off').hidden = !!loaded }
    draw()
  }
  if (want === 'limits') { try { S.settings = await loadSettings() } catch { /* shown below */ } fillLimits(false); controls(); loadBackups(); drawMind(); drawDanger() }
  if (want === 'accounts') loadAccounts()
  if (want === 'hosts') loadHosts()
  applyTheme()
}
export function settingsTick() { if (!$('p-settings').hidden) { if (tab === 'limits') controls(); if (tab === 'schedule') nowLine() } }

// ---- drawing the schedule
function nowLine() {
  const t = S.now?.at
  const line = $('chart-now')
  line.hidden = !t
  if (t) line.style.setProperty('left', `${(minOfDay(t) / DAY_MIN) * 100}%`)
}

function draw() {
  if (!parts.length) return
  sel = Math.max(0, Math.min(sel, parts.length - 1))
  const chart = $('chart-in')
  chart.replaceChildren()
  parts.forEach((p, i) => {
    const len = lenOf(parts, i)
    const segs = p.start + len > DAY_MIN ? [[p.start, DAY_MIN], [0, p.start + len - DAY_MIN]] : [[p.start, p.start + len]]
    segs.forEach(([a, b], k) => {
      const bar = el('button', `chart-part${p.share === 0 ? ' is-zero' : ''}`)
      bar.type = 'button'
      bar.dataset.part = String(i)
      bar.setAttribute('aria-pressed', String(i === sel))
      bar.setAttribute('aria-label', `${hm(p.start)} to ${hm(endOf(parts, i))}: ${p.share === 0 ? 'sleeps through' : `${shareWord(p.share)}, ${p.share}%`}`)
      if (k > 0) { bar.tabIndex = -1; bar.setAttribute('aria-hidden', 'true') }
      bar.style.setProperty('left', `calc(${(a / DAY_MIN) * 100}% + 3px)`)
      bar.style.setProperty('width', `calc(${((b - a) / DAY_MIN) * 100}% - 6px)`)
      bar.style.setProperty('height', `${p.share === 0 ? 40 : 30 + p.share * 0.7}%`)
      if (p.share > 0 && (b - a) >= 90) { bar.append(el('span', '', `${p.share}%`)); if ((b - a) >= 180) bar.append(el('small', '', shareWord(p.share))) }
      else if (p.share === 0 && (b - a) >= 150) bar.append(el('small', '', 'Sleeps'))
      bar.addEventListener('click', () => { sel = i; draw() })
      chart.append(bar)
    })
  })
  // a handle at every edge between two parts
  if (parts.length > 1) parts.forEach((p, i) => {
    const h = el('button', 'chart-handle')
    h.type = 'button'
    h.dataset.edge = String(i)
    h.setAttribute('role', 'slider')
    h.setAttribute('aria-label', `Edge at ${hm(p.start)}, between two parts`)
    const prev = parts[(i - 1 + parts.length) % parts.length], next = parts[(i + 1) % parts.length]
    const lo = prev.start + MIN_PART, hi = next.start - MIN_PART + (next.start <= p.start ? DAY_MIN : 0)
    h.setAttribute('aria-valuemin', String(lo % DAY_MIN))
    h.setAttribute('aria-valuemax', String(hi % DAY_MIN))
    h.setAttribute('aria-valuenow', String(p.start))
    h.setAttribute('aria-valuetext', hm(p.start))
    h.style.setProperty('left', `${(p.start / DAY_MIN) * 100}%`)
    h.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: -SNAP, ArrowDown: -SNAP, ArrowRight: SNAP, ArrowUp: SNAP, PageDown: -120, PageUp: 120 }[e.key]
      let to = null
      if (step) to = snap(p.start + step)
      if (e.key === 'Home') to = Math.ceil(lo / SNAP) * SNAP
      if (e.key === 'End') to = Math.floor(hi / SNAP) * SNAP
      if (to === null) return
      e.preventDefault()
      if (moveStart(parts.indexOf(p), to)) $('chart-in').querySelector(`[data-edge="${parts.indexOf(p)}"]`)?.focus()
    })
    h.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      h.setPointerCapture(e.pointerId)
      h.classList.add('is-drag')
      const box = $('chart').getBoundingClientRect()
      const move = (ev) => {
        const m = snap(((ev.clientX - box.left) / box.width) * DAY_MIN)
        const idx = parts.indexOf(p)
        if (m !== p.start && canMove(parts, idx, ((m % DAY_MIN) + DAY_MIN) % DAY_MIN)) { moveStart(idx, m) }
      }
      const up = () => { h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); draw(); $('chart-in').querySelector(`[data-edge="${parts.indexOf(p)}"]`)?.focus() }
      h.addEventListener('pointermove', move)
      h.addEventListener('pointerup', up)
      h.addEventListener('pointercancel', up)
    })
    chart.append(h)
  })
  nowLine()
  // night
  const st = loaded?.settings
  if (st) {
    const a = st.nightStartHour * 60, b = st.nightEndHour * 60
    const band = $('night-band')
    for (const old of band.querySelectorAll('i')) old.remove()
    const len = ((b - a + DAY_MIN) % DAY_MIN) || DAY_MIN
    const segs = a + len > DAY_MIN ? [[a, DAY_MIN], [0, a + len - DAY_MIN]] : [[a, a + len]]
    for (const [x, y] of segs) {
      const i = el('i')
      i.style.setProperty('left', `${(x / DAY_MIN) * 100}%`)
      i.style.setProperty('width', `${((y - x) / DAY_MIN) * 100}%`)
      band.prepend(i)
    }
    const left = segs.length > 1 ? 0 : a
    $('night-text').textContent = `night ${hm(a)}–${hm(b)} · its long sleep happens here`
    $('night-text').style.setProperty('left', `${Math.min((left / DAY_MIN) * 100, 62)}%`)
  }
  // the list of parts
  $('parts').replaceChildren(...parts.map((p, i) => {
    const li = el('li')
    const b = el('button')
    b.type = 'button'
    b.dataset.part = String(i)
    b.setAttribute('aria-current', String(i === sel))
    const run = p.maxRun ?? DEFAULT_RUN
    b.append(el('b', '', `${hm(p.start)} – ${hm(endOf(parts, i))}`), el('span', '', p.share === 0 ? 'Sleeps through' : `${shareWord(p.share)} · ${p.share}% · up to ${minWords(Math.min(run, lenOf(parts, i)))} a wake`))
    b.addEventListener('click', () => { sel = i; draw() })
    li.append(b)
    return li
  }))
  // the selected part
  const p = parts[sel], len = lenOf(parts, sel)
  const run = Math.min(p.maxRun ?? DEFAULT_RUN, len), rest = p.maxRest ?? DEFAULT_REST
  $('part-say').textContent = p.share === 0
    ? `From ${hm(p.start)} to ${hm(endOf(parts, sel))}, ${nameOf()} sleeps through.`
    : `From ${hm(p.start)} to ${hm(endOf(parts, sel))}, ${nameOf()} may use up to ${p.share}% of each five-hour allowance, and stay awake up to ${minWords(run)} at a time. Between wakes it rests at most ${minWords(rest)}.`
  $('share-val').textContent = `${p.share}%`
  $('share-minus').disabled = p.share <= 0
  $('share-plus').disabled = p.share >= 100
  for (const b of $('presets').children) b.setAttribute('aria-pressed', String(Number(b.dataset.share) === p.share))
  $('run-val').textContent = p.maxRun === null ? `${minWords(run)}` : minWords(p.maxRun)
  $('run-val').classList.toggle('t2', p.maxRun === null)
  $('run-minus').disabled = run <= 0
  $('run-plus').disabled = (p.maxRun ?? DEFAULT_RUN) >= len
  $('run-default').hidden = p.maxRun === null
  $('rest-val').textContent = minWords(rest)
  $('rest-val').classList.toggle('t2', p.maxRest === null)
  $('rest-minus').disabled = rest <= 0
  $('rest-default').hidden = p.maxRest === null
  $('start-val').textContent = hm(p.start)
  $('end-val').textContent = hm(endOf(parts, sel))
  const one = parts.length < 2
  for (const id of ['start-minus', 'start-plus', 'end-minus', 'end-plus']) $(id).disabled = one
  if (!one) {
    const j = (sel + 1) % parts.length
    $('start-minus').disabled = !canMove(parts, sel, ((snap(p.start - SNAP) % DAY_MIN) + DAY_MIN) % DAY_MIN)
    $('start-plus').disabled = !canMove(parts, sel, snap(p.start + SNAP) % DAY_MIN)
    $('end-minus').disabled = !canMove(parts, j, ((snap(parts[j].start - SNAP) % DAY_MIN) + DAY_MIN) % DAY_MIN)
    $('end-plus').disabled = !canMove(parts, j, snap(parts[j].start + SNAP) % DAY_MIN)
  }
  $('split').disabled = parts.length >= MAX_PARTS || len < 2 * MIN_PART
  $('merge').disabled = one
  // the save bar
  const dirty = isDirty()
  if (dirty && status !== 'error') status = 'dirty'
  if (!dirty && status === 'dirty') status = 'idle'
  const bar = $('save-bar')
  bar.classList.toggle('is-dirty', status === 'dirty' || status === 'error')
  bar.classList.toggle('is-saved', status === 'saved')
  $('save-say').textContent = status === 'error' ? `Not saved: ${errorText}` : status === 'dirty' ? `Unsaved changes — nothing changes for ${nameOf()} until you save.` : status === 'saved' ? `Saved. It applies from ${nameOf()}’s next wake.` : `This is the schedule ${nameOf()} lives by now.`
  $('sched-save').disabled = !dirty
  $('sched-discard').disabled = !dirty
}

async function saveSchedule() {
  const schedule = toWindows(parts)
  $('sched-save').disabled = true
  const r = await postJson('/api/command', { do: 'settings', set: { schedule } })
  if (!r.ok) { status = 'error'; errorText = r.error ?? 'the Pi did not answer'; draw(); return }
  try { S.settings = await loadSettings() } catch { loaded = { ...loaded, settings: { ...loaded.settings, schedule } } }
  parts = fromWindows(loaded.settings.schedule)
  status = 'saved'
  draw()
  kick()
}

// ---- limits, models and night
const LIM = [['set-share', 'weeklyShare'], ['set-five', 'fiveHourReserve'], ['set-week', 'weeklyReserve']]
let limDraft = null
function fillLimits(fromInput) {
  const s = loaded?.settings
  if (!s) { $('lim-say').textContent = 'Limits can’t be read right now.'; return }
  if (!fromInput && !limDraft) {
    for (const [id, k] of LIM) $(id).value = String(Math.round(s[k] * 100))
    $('set-routine').value = s.models.routine
    $('set-deep').value = s.models.deep
    $('set-night-start').value = String(s.nightStartHour)
    $('set-night-end').value = String(s.nightEndHour)
  }
  for (const [id] of LIM) $(`${id}-v`).textContent = `${$(id).value}%`
  const patch = limitsPatch()
  limDraft = Object.keys(patch).length ? patch : null
  $('lim-save').disabled = !limDraft
  if (fromInput) $('lim-say').textContent = limDraft ? 'Unsaved changes — nothing changes until you save.' : ''
}
function limitsPatch() {
  const s = loaded?.settings
  if (!s) return {}
  const out = {}
  for (const [id, k] of LIM) { const v = Number($(id).value) / 100; if (Math.round(v * 100) !== Math.round(s[k] * 100)) out[k] = v }
  const models = {}
  if ($('set-routine').value !== s.models.routine) models.routine = $('set-routine').value
  if ($('set-deep').value !== s.models.deep) models.deep = $('set-deep').value
  if (Object.keys(models).length) out.models = models
  if (Number($('set-night-start').value) !== s.nightStartHour) out.nightStartHour = Number($('set-night-start').value)
  if (Number($('set-night-end').value) !== s.nightEndHour) out.nightEndHour = Number($('set-night-end').value)
  return out
}
async function saveLimits() {
  const set = limitsPatch()
  if (!Object.keys(set).length) return
  $('lim-save').disabled = true
  const r = await postJson('/api/command', { do: 'settings', set })
  if (!r.ok) { $('lim-say').textContent = `Not saved: ${r.error ?? 'the Pi did not answer'}`; $('lim-say').classList.add('is-err'); $('lim-save').disabled = false; return }
  $('lim-say').classList.remove('is-err')
  limDraft = null
  try { S.settings = await loadSettings() } catch { /* the next look reloads */ }
  fillLimits(false)
  $('lim-say').textContent = `Saved. It applies from ${nameOf()}’s next wake.`
  kick()
}

// ---- controls
function controls() {
  const n = S.now
  if (!n) return
  drawDanger()
  const st = computeState(n)
  const live = liveWake(n)
  const W = nameOf()
  const head = lifeGate(n) === 'dead' ? 'Its life is over' : { awake: `${W} is awake`, asleep: `${W} is asleep`, longsleep: 'In its long sleep', paused: `${W} is paused`, firstday: `${W} is brand new` }[st.body] ?? W
  $('ctl-h').textContent = st.card === 'stopped' ? `${W} has stopped` : head
  drawLifeLine('ctl-life', 'ctl-life-text', 'ctl-life-fill', n.creature?.state === 'dead' ? null : n.creature)
  drawPart()
  const since = live ? live.startedAt : (n.day ?? []).filter((w) => w.endedAt).at(-1)?.endedAt
  $('ctl-sub').textContent = [since ? `Since ${clock(since)}` : null, !n.paused && n.nextWakeAt > n.at ? `next wake ${clock(n.nextWakeAt)}` : null].filter(Boolean).join(' · ')
  $('ctl-pause').textContent = n.paused ? 'Resume' : 'Pause'
  $('ctl-pause').classList.toggle('btn-acc', !!n.paused)
}

// ---- backups
let restoring = null
const backupAt = (name) => { const m = /(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})/.exec(name); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null }
async function loadBackups() {
  let list = []
  try { list = (await getJson('/api/backups')).backups ?? [] } catch { bkMsg('Backups can’t be read right now.', true) }
  const t = S.now?.at ?? Date.now()
  const newest = list[0] ? backupAt(list[0]) : null
  $('bk-say').textContent = newest ? `Every night, kept on the Pi. Last one ${when(newest, t).toLowerCase()}.` : 'None yet.'
  $('bk-empty').hidden = list.length > 0
  $('bk-rows').replaceChildren(...list.slice(0, 30).map((name) => {
    const at = backupAt(name)
    const tr = el('tr')
    tr.dataset.backup = name
    const go = el('button', 'link-btn', 'Restore…')
    go.type = 'button'
    go.setAttribute('aria-label', `Restore the backup from ${at ? when(at, t) : name}`)
    go.addEventListener('click', () => openRestore(name, at, t))
    const td = el('td'); td.append(go)
    tr.append(el('td', '', at ? when(at, t) : name), el('td', 'bk-file wide-only', name), td)
    return tr
  }))
}
function openRestore(name, at, t) {
  restoring = name
  $('rs-word').textContent = confirmWord()
  $('rs-h').textContent = `Turn ${nameOf()} back to ${at ? when(at, t) : name}?`
  $('rs-text').textContent = `It will forget everything it has lived since — ${at ? spanWords(t - at) : 'everything since then'} of memories, beliefs and projects. We take a backup of right now first, so you can undo this.`
  $('rs-name').value = ''
  $('rs-go').disabled = true
  $('restore').hidden = false
  $('rs-name').focus()
}
function closeRestore() { restoring = null; $('restore').hidden = true; $('rs-name').value = ''; $('rs-go').disabled = true }

// ---- accounts
async function loadAccounts() {
  let list = []
  try { list = (await getJson('/api/accounts')).accounts ?? [] } catch { accMsg('Accounts can’t be read right now. Is the helper running on the Pi?', true); return }
  $('acc-empty').hidden = list.length > 0
  $('acc-rows').replaceChildren(...list.map((a) => {
    const tr = el('tr')
    tr.dataset.account = `${a.service}/${a.username}`
    const svc = el('td', '', a.service)
    if (a.note) svc.append(el('small', '', a.note))
    const by = el('td', 't2', a.by === 'self' ? nameOf() : 'you')
    const rm = el('button', 'link-btn', 'Remove')
    rm.type = 'button'
    rm.setAttribute('aria-label', `Remove ${a.service} ${a.username}`)
    const cell = el('td'); cell.append(rm)
    rm.addEventListener('click', () => {
      const keep = el('button', 'btn btn-s', 'Keep it'); keep.type = 'button'
      const yes = el('button', 'btn btn-s btn-dan', 'Remove it'); yes.type = 'button'
      const row = el('div', 'confirm-row'); row.append(keep, yes)
      cell.replaceChildren(row)
      yes.focus()
      keep.addEventListener('click', () => cell.replaceChildren(rm))
      yes.addEventListener('click', async () => {
        yes.disabled = true
        const r = await postJson('/api/command', { do: 'accounts-remove', service: a.service, username: a.username })
        accMsg(r.ok ? `Removed ${a.service}.` : `Not removed: ${r.error ?? 'the Pi did not answer'}`, !r.ok)
        loadAccounts()
      })
    })
    tr.append(svc, el('td', '', a.username), by, cell)
    return tr
  }))
  void MIN
}
