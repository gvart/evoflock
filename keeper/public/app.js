// The observatory: a hash router over six places, a poll of /api/now, and Now itself.
import { daySvg, pt } from './dial.js'
import {
  $, el, api, getJson, postJson, setAuthLost, setZone, clock, dayKey, dayLong, dayShort, dateShort, minOfDay, midnight, dur, pct, clamp, home, base, sig,
  moodQuad, QUAD_WORDS, setCreature, ICON, MIN, HOUR, DAY, setScope, getScope, cidOf, scoped,
} from './util.js'
import { society, loadSociety, drawSwitcher, showAll, scopeHost, lastNowOf, warmNows } from './society.js'
import { showSociety, initBoard, boardsTick } from './board.js'
import { refreshUnread } from './unread.js'
import { initHosts } from './hosts.js'
import { initAccounts } from './accounts.js'
import { initModels, loadMind, awakeToday, inForce, isClaude } from './models.js'
import { moneyOf, moreAt, usedUpWords } from './money.js'
import { showStory, initStory, resetStory } from './story.js'
import { showProject, showProjectCards } from './projects.js'
import { showMind, initMind } from './mind.js'
import { showCanvas, stopCanvas, renderCanvasNow, initCanvas } from './canvas.js'
import { showTalk, initTalk, talkTick } from './talk.js'
import { showSaidDid, initSaidDid } from './saiddid.js'
import { showSettings, initSettings, settingsTick, settingsSlowTick, loadSettings, resetSettings } from './settings.js'
import { initLife, lifeGate, nameOf, drawLifeLine, showSetup, showNursery, nurseryTick, showLives, showReview, drawPart } from './life.js'

// ---- theme: follows the device unless chosen
const themeQuery = matchMedia('(prefers-color-scheme: light)')
export function applyTheme() {
  const chosen = localStorage.getItem('theme') ?? 'system'
  document.documentElement.dataset.theme = chosen === 'system' ? (themeQuery.matches ? 'light' : 'dark') : chosen
  for (const b of document.querySelectorAll('[data-theme-set]')) b.setAttribute('aria-checked', String(b.dataset.themeSet === chosen))
}
applyTheme()
themeQuery.addEventListener('change', applyTheme)
for (const b of document.querySelectorAll('[data-theme-set]')) {
  b.addEventListener('click', () => { localStorage.setItem('theme', b.dataset.themeSet); applyTheme() })
}

// ---- shared state other places read
export const S = { now: null, mind: null, settings: null, today: null, week: null, state: 'loading', body: 'asleep', fails: 0, lastOkAt: null }
const STOP_AFTER = 20 * MIN // its program silent for this long, or a planned wake this late, means its service is down
const DEFAULT_RUN = 60

// ---- login
function showLogin() {
  stopCanvas()
  stopPolling()
  $('app').hidden = true
  $('login').hidden = false
  $('password').focus()
}
setAuthLost(showLogin)
$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  $('login-error').hidden = true
  const res = await fetch('/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: $('password').value }) })
  if (res.ok) { $('password').value = ''; start(); return }
  let msg = 'That password did not work.'
  try { const d = await res.json(); if (res.status === 429 && d.error) msg = 'Too many tries. Wait a minute, then try again.' } catch { /* keep the plain message */ }
  $('login-error').textContent = msg
  $('login-error').hidden = false
})

// ---- router
const PLACES = ['now', 'story', 'project', 'mind', 'canvas', 'talk', 'saiddid', 'settings', 'lives', 'review', 'nursery', 'setup', 'all', 'society']
// with many creatures these belong to no one creature; every other place is the chosen creature's
const GLOBAL = new Set(['lives', 'review', 'nursery', 'setup', 'all', 'society'])
const TITLES = { project: 'Project', society: 'Society', all: 'All creatures', now: 'Observatory', story: 'Story', mind: 'Mind', canvas: 'Canvas', talk: 'Talk', saiddid: 'Said vs did', settings: 'Settings', lives: 'Lives', review: 'Look back', nursery: 'Observatory', setup: 'Observatory · first run' }
// with nobody living, these show the nursery instead
const NEEDS_CREATURE = new Set(['now', 'story', 'project', 'mind', 'canvas', 'talk', 'saiddid'])
let place = null, gate = null, blank = false
/** "#/c/2/story/5" or "#/story/5": the creature (if named), the place, and what follows. */
function parseHash() {
  const parts = location.hash.replace(/^#\/?/, '').split('?')[0].split('/')
  let cid = null
  if (parts[0] === 'c' && cidOf(parts[1]) !== null) { cid = cidOf(parts[1]); parts.splice(0, 2) }
  return { cid, p: parts[0] || 'now', sub: parts[1] ?? '' }
}
function route() {
  const { cid, p, sub } = parseHash()
  let want = PLACES.includes(p) ? p : 'now'
  if (society() && !GLOBAL.has(want)) {
    const id = cid ?? getScope()
    if (cid === null) history.replaceState(null, '', `#/c/${id}/${location.hash.replace(/^#\/?/, '') || 'now'}`)
    if (id !== getScope()) { switchTo(id); return }
  }
  drawSwitcher(GLOBAL.has(want) ? null : getScope(), want)
  // a creature on a computer that can't be reached, not seen yet this visit: only the banner says anything
  if (!S.now && !GLOBAL.has(want) && scopeHost()?.status === 'unreachable') { for (const pl of PLACES) $(`p-${pl}`).hidden = true; blank = true; return }
  gate = lifeGate(S.now)
  if (gate === 'setup') want = 'setup'
  else if (want === 'setup') want = 'now'
  else if (gate === 'empty' && NEEDS_CREATURE.has(want)) want = 'nursery'
  if ((want === 'all' || want === 'society') && !society()) want = 'now'
  document.body.classList.toggle('is-setup', want === 'setup')
  for (const id of PLACES) $(`p-${id}`).hidden = id !== want
  for (const a of document.querySelectorAll('[data-place]')) {
    if (a.classList.contains('place')) continue
    // Said vs did and Canvas live under Settings on a phone
    const on = a.dataset.place === want || (a.classList.contains('tab') && (want === 'saiddid' || want === 'canvas') && a.dataset.place === 'settings') || (want === 'project' && a.dataset.place === 'story')
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current')
  }
  const own = want === 'settings' && { accounts: 'Its accounts', shared: 'Accounts' }[sub]
  const sub2 = want === 'saiddid' || want === 'canvas' || own
  $('top-back').hidden = !sub2
  $('top-title').textContent = own || TITLES[want]
  document.title = want === 'now' ? 'Observatory' : `${TITLES[want]} · Observatory`
  const changed = place !== want || want === 'review'
  place = want
  if (changed) window.scrollTo(0, 0)
  if (want === 'story') { showStory(sub); showProjectCards() }
  if (want === 'project') showProject(decodeURIComponent(sub))
  if (want === 'mind') showMind(sub)
  if (want === 'canvas') showCanvas(); else stopCanvas()
  if (want === 'talk') showTalk()
  // these two read what refreshSlow brings
  if (want === 'saiddid') slowly.then(() => { if (place === want) showSaidDid() })
  if (want === 'settings') slowly.then(() => { if (place === want) showSettings(sub) })
  if (want === 'now') renderNow(true)
  if (want === 'now' && changed && S.mind?.limit?.kind === 'money') loadMind().then(() => renderNow()) // what was spent since
  if (want === 'setup') showSetup()
  if (want === 'nursery') showNursery()
  if (want === 'lives') showLives()
  if (want === 'review') showReview(decodeURIComponent(sub))
  if (want === 'all') showAll()
  if (want === 'society') showSociety(sub)
}

/** Watch another creature: its data replaces the last one's everywhere. */
async function switchTo(id) {
  stopCanvas()
  localStorage.setItem('creature', String(id))
  setScope(id)
  S.now = S.mind = S.today = S.week = S.settings = null
  resetStory()
  resetSettings()
  $('loading').hidden = false
  for (const pl of PLACES) $(`p-${pl}`).hidden = true
  await refresh()
  $('loading').hidden = true
  refreshSlow()
  listen()
  route()
}
addEventListener('hashchange', route)

// ---- polling: /api/now every 15 s, sooner when the live stream says something happened
let timer = null, source = null, soon = null, slow = null
function stopPolling() {
  clearInterval(timer); clearInterval(slow); timer = slow = null
  source?.close(); source = null
}
async function refresh() {
  try {
    const n = await getJson('/api/now')
    S.fails = 0
    S.lastOkAt = n.at
    setZone(n.timeZone)
    S.now = n
    S.nowOf = getScope()
    $('offline').hidden = true
    document.body.classList.remove('stale')
    if ((lifeGate(n) !== gate && place) || blank) { blank = false; route() }
    renderNow()
    await loadSociety()
    if (society() && place) drawSwitcher(GLOBAL.has(place) ? null : getScope(), place)
    if (society()) warmNows().then(() => { if (place) drawSwitcher(GLOBAL.has(place) ? null : getScope(), place) })
    refreshUnread()
    boardsTick()
    talkTick()
    if (place === 'canvas') showCanvas()
    settingsTick()
    nurseryTick()
  } catch (err) {
    if (String(err.message) === 'login required') return
    S.fails++
    // a creature on another computer that can't be reached: say so at once, and keep what it last said
    await loadSociety()
    const h = scopeHost()
    if (h?.status === 'unreachable') {
      if (S.nowOf !== getScope()) { S.now = lastNowOf(getScope()); S.nowOf = getScope() }
      $('offline').textContent = `Can’t reach ${h.name} — showing what it last said.`
      $('offline').hidden = false
      document.body.classList.add('stale')
      if (place) drawSwitcher(GLOBAL.has(place) ? null : getScope(), place)
      return
    }
    if (S.fails >= 2 && S.now) {
      $('offline').textContent = `Can't reach the observatory. Showing ${clock(S.lastOkAt)}.`
      $('offline').hidden = false
      document.body.classList.add('stale')
    }
  }
}
/** What a place shows later than the rest: asked for together, and no place waits for it to be on screen. */
let slowly = Promise.resolve()
function refreshSlow() {
  const id = getScope()
  const keep = (k, p) => p.then((v) => { if (id === getScope()) S[k] = v }, () => { /* keep the last; without settings the ring shows no allowed parts */ })
  slowly = Promise.all([keep('today', getJson('/api/today')), keep('week', getJson('/api/week')), keep('settings', loadSettings()), loadMind()]).then(() => renderNow())
  return slowly
}
function kick() { clearTimeout(soon); soon = setTimeout(() => { refresh(); refreshSlow() }, 600) }

async function start() {
  $('login').hidden = true
  $('app').hidden = false
  stopPolling()
  if (!S.now) { $('loading').hidden = false; for (const id of PLACES) $(`p-${id}`).hidden = true }
  await refresh()
  if (society()) { // many creatures: watch the one in the address, else the last one watched, else the first
    const ids = society().creatures.map((c) => c.id)
    const want = parseHash().cid ?? cidOf(localStorage.getItem('creature'))
    setScope(ids.includes(want) ? want : ids[0] ?? 1)
    await refresh()
  }
  $('loading').hidden = true
  refreshSlow()
  route()
  timer = setInterval(refresh, 15_000)
  slow = setInterval(() => { refreshSlow(); settingsSlowTick() }, 120_000)
  listen()
}
function listen() {
  source?.close()
  try {
    source = new EventSource(scoped('/api/live'))
    source.onmessage = (e) => {
      let ev = {}
      try { ev = JSON.parse(e.data) } catch { /* a heartbeat */ }
      if (/^(wake-|decision|paused|resumed|said|model-text|model-thinking|rested|owner-)/.test(ev.type ?? '')) kick()
    }
  } catch { /* polling alone still works */ }
}

// ---- Now: the state machine, first match wins
export function liveWake(n) { return (n?.day ?? []).find((w) => w.endedAt === null || w.endedAt === undefined) ?? null }
/** Its last decision, when that was to wait for money. */
const broke = (n) => { const d = n.activity?.decision; return d?.decision === 'waiting' && /: money$/.test(d.reason ?? '') ? d : null }
const mindless = (n) => n.activity?.decision?.decision === 'no-mind'
/** "at 23:00" today, else with its day. */
const atTime = (ms, t) => `${dayKey(ms) === dayKey(t) ? '' : `on ${dayLong(ms)} ${dateShort(ms)} `}at ${clock(ms)}`
/** What it thinks with: of the one that is watched it is read anew more often. */
const mindOf = (n) => (n === S.now ? S.mind : n.mind)
/** Why it cannot think until its person does something about its model: { text, action, href }, else null. Money that is used up is none: that passes. */
export function needsModel(n, id) {
  if (n.paused || liveWake(n)) return null
  const mo = moneyOf(mindOf(n), id), to = { action: 'Open Models', href: '#/settings/models' }
  if (mo?.stuck) return mo.own ? { text: mo.stuck, action: 'Open its limits', href: '#/settings/schedule' } : { text: mo.stuck, ...to }
  if (mindless(n)) return { text: 'The settings of its model can’t be read, so it can’t think. Give it another model.', ...to }
  const f = inForce(mindOf(n))
  // nearly always its key; a few other refusals look the same from there
  if (n.activity?.decision?.decision === 'cant-think' && f && !isClaude(f.model)) return { text: 'Its model turned it away, most likely because of the key, so it can’t think. Check the key, then wake it.', ...to }
  return null
}
/** When it can really wake again; null when that is not known, or nothing it does by itself. */
export function nextWake(n, id) {
  if (needsModel(n, id)) return null
  const k = moneyOf(mindOf(n), id)?.usedUp
  const at = Math.max(n.nextWakeAt ?? 0, k ? moreAt(k, n.at) : 0)
  return at > n.at ? at : null
}
/** "00:20", or "Mon 00:00" when that is more than a day away. */
export const wakeClock = (at, t) => `${at - t < DAY ? '' : `${dayShort(at)} `}${clock(at)}`
/** What one that sleeps is doing, in a few words. */
export const asleepWord = (n, id) => { const at = nextWake(n, id); return needsModel(n, id) ? 'can’t think' : at ? `asleep · wakes ${wakeClock(at, n.at)}` : 'asleep' }
export function computeState(n, id) {
  if (!n) return { card: null, body: 'loading' }
  const t = n.at
  const live = liveWake(n)
  const needs = lifeGate(n) === 'dead' ? null : needsModel(n, id)
  const alerts = sortAlerts((n.alerts ?? []).filter((a) => !isAcked(a) && !(needs && a.kind === 'login'))) // that one says the same, less exactly
  const danger = alerts.filter((a) => a.level === 'danger')
  const brainDown = n.brain !== 'ok'
  const sensorsDown = alerts.some((a) => a.kind === 'sensors')
  const firstWakes = (n.day ?? []).filter((w) => w.kind !== 'sleep').length
  let body
  if (lifeGate(n) === 'dead') return { card: null, body: 'dead', alerts, live: null }
  if (n.paused) body = 'paused'
  else if (n.firstWakeAt && t - n.firstWakeAt < DAY && firstWakes <= 1) body = 'firstday'
  else if (live && live.kind === 'sleep') body = 'longsleep'
  else if (!live) body = 'asleep'
  else body = 'awake'
  let card = null
  // its program writes once a minute that it runs, whatever the creature does. One from before that did not: then the schedule
  // has to tell, and one that waits for money is due when it looks again, and one without a model it can use never
  if (!n.paused && (n.aliveAt ? t - n.aliveAt > STOP_AFTER : !live && n.nextWakeAt && !mindless(n) && t - Math.max(n.nextWakeAt, broke(n)?.until ?? 0) > STOP_AFTER)) card = 'stopped'
  else if (danger.length) card = 'attention'
  else if (needs) card = 'model'
  else if (brainDown || sensorsDown) card = 'error'
  else if (alerts.length) card = 'warn'
  return { card, body, alerts, live, needs }
}
// Leads, gaps, the mirror and the sensors can be put away in this browser until their text changes.
// Security alerts (a broken record, a changed journal, an undone pause) and login trouble always stay.
const ACKABLE = new Set(['unmentioned', 'gap', 'mirror', 'sensors'])
const ackKey = (a) => `ack:${a.kind}:${a.text}`
export const isAcked = (a) => ACKABLE.has(a.kind) && !a.security && localStorage.getItem(ackKey(a)) === '1'
export function ackAlert(a) { if (ACKABLE.has(a.kind) && !a.security) localStorage.setItem(ackKey(a), '1') }
const LEVEL_RANK = { danger: 0, warn: 1 }
export const sortAlerts = (a) => [...a].sort((x, y) => (LEVEL_RANK[x.level] ?? 2) - (LEVEL_RANK[y.level] ?? 2) || (y.at ?? 0) - (x.at ?? 0))

/** Where a part of the schedule sits: parts sorted by start, each running to the next. */
export function partsOf(settings) {
  const sched = settings?.schedule
  if (!Array.isArray(sched) || !sched.length) return []
  const m = (s) => { const [h, mm] = String(s).split(':').map(Number); return h * 60 + mm }
  return sched.map((w) => ({ start: m(w.start), end: m(w.end), share: typeof w.share === 'number' ? Math.round(w.share * 100) : settings.profiles?.find((p) => p.id === w.profile)?.maxSessionMinutes === 0 ? 0 : 100, maxRun: w.maxWakeMinutes ?? null, maxRest: w.maxRestMinutes ?? null }))
}
function partAt(parts, minute) {
  return parts.find((p) => (p.end > p.start ? minute >= p.start && minute < p.end : minute >= p.start || minute < p.end)) ?? null
}

/** Today's wakes and long sleeps as dial arcs, in minutes since local midnight. */
export function arcsFor(list, from, t) {
  const wakes = [], sleeps = []
  for (const w of list) {
    const end = w.endedAt ?? t
    if (end < from || w.startedAt >= from + DAY) continue
    const a = w.startedAt < from ? 0 : minOfDay(w.startedAt)
    const b = end >= from + DAY ? 1440 : minOfDay(end)
    const arc = { a, b: Math.max(b, a), live: w.endedAt === null || w.endedAt === undefined, id: w.id, w }
    ;(w.kind === 'sleep' ? sleeps : wakes).push(arc)
  }
  return { wakes, sleeps }
}

function nowCopy(n, st) {
  const t = n.at
  const live = st.live
  const parts = partsOf(S.settings)
  switch (st.card === 'stopped' ? 'stopped' : st.card === 'error' && n.brain !== 'ok' ? 'error' : st.body) {
    case 'dead': {
      const c = n.creature
      const days = Math.max(1, Math.round(((c.diesAt ?? t) - c.bornAt - (c.pausedMs ?? 0)) / DAY))
      return { h: 'Its life is over.', s: `${nameOf(n)} lived ${days === 1 ? '1 day' : `${days} days`}${c.lifespanDays ? ', as it was told' : ''}` }
    }
    case 'stopped': return { h: `${nameOf(n)} is stopped`, s: `Not by you · ${n.aliveAt ? `last heard from ${atTime(n.aliveAt, t)}` : `it was due ${atTime(n.nextWakeAt, t)}`}` }
    case 'error': {
      const last = (n.day ?? []).filter((w) => w.endedAt).at(-1)
      return { h: nameOf(n), s: last ? `Last seen awake at ${clock(last.endedAt)}` : 'Its brain cannot be read right now' }
    }
    case 'paused': return { h: `${nameOf(n)} is paused`, s: 'It won’t wake until you resume' }
    case 'firstday': return live
      ? { h: 'Someone new is waking up', s: `No name yet · its first wake began ${dur(t - live.startedAt)} ago` }
      : { h: 'Someone new is here', s: nextWake(n) ? `No name yet · wakes ${atTime(nextWake(n), t)}` : 'No name yet' }
    case 'longsleep': return { h: 'In its long sleep', s: n.nextWakeAt && n.nextWakeAt > t ? `Going over its memories · back around ${clock(n.nextWakeAt)}` : 'Going over its memories' }
    case 'asleep': {
      const next = nextWake(n), k = moneyOf(S.mind)?.usedUp
      if (st.needs) return { h: `${nameOf(n)} is asleep`, s: 'It can’t think with its model as it is' }
      // nothing before there is more
      if (k && next > (n.nextWakeAt ?? 0)) return { h: `${nameOf(n)} is asleep`, s: `It waits for more money for its model · wakes ${atTime(next, t)}` }
      if (broke(n) && !k) return { h: `${nameOf(n)} is asleep`, s: `It waits for more money for its model${broke(n).until > t ? ` · looks again ${atTime(broke(n).until, t)}` : ''}` }
      return { h: `${nameOf(n)} is asleep`, s: next ? `Wakes at ${clock(next)} · in ${dur(next - t)}` : 'No wake planned yet' }
    }
    default: {
      const p = partAt(parts, minOfDay(live.startedAt))
      const by = live.startedAt + (p?.maxRun ?? DEFAULT_RUN) * MIN
      return { h: `${nameOf(n)} is awake`, s: `${dur(t - live.startedAt)} in · back to sleep by ${clock(Math.max(by, t))}` }
    }
  }
}

const CARD_COPY = {
  stopped: (n) => ({ cls: '', title: `${nameOf(n)} has stopped`, text: `${n.aliveAt ? `It was last heard from ${atTime(n.aliveAt, n.at)}` : `It was due to wake ${atTime(n.nextWakeAt, n.at)} and hasn’t`}, so its service may not be running. Your schedule is unchanged.`, action: 'Open controls', href: '#/settings/limits' }),
  error: (n) => n.brain !== 'ok'
    ? { cls: 'is-warn', title: 'Can’t read its mind', text: 'Its brain can’t be read right now. Mood and words may be stale; energy and the ring are live.', action: 'Check its machine', href: '#/settings/limits' }
    : { cls: 'is-warn', title: 'The machine’s sensors are quiet', text: sortAlerts(n.alerts).find((a) => a.kind === 'sensors')?.text ?? '', action: 'See Said vs did', href: '#/saiddid' },
}
const ALERT_COPY = {
  unmentioned: { title: 'Needs you', action: 'See what happened', href: '#/saiddid' },
  'pause-undone': { title: 'Your pause was undone', action: 'Open controls', href: '#/settings/limits' },
  chain: { title: 'Its record doesn’t add up', action: 'See its story', href: '#/story' },
  tampered: { title: 'Its journal was changed', action: 'See its story', href: '#/story' },
  login: { title: 'It may not be able to think', action: 'Open controls', href: '#/settings/limits' },
  gap: { title: 'Recording stopped for a while', action: 'See its story', href: '#/story' },
  mirror: { title: 'The off-site copy needs a look', action: 'See backups', href: '#/settings/limits' },
  sensors: { title: 'The machine’s sensors are quiet', action: 'See Said vs did', href: '#/saiddid' },
}

let lastSig = {}
function changed(key, v) { const s = sig(v); if (lastSig[key] === s) return false; lastSig[key] = s; return true }

function renderNow(force = false) {
  const n = S.now
  if (!n) return
  if (force) lastSig = {}
  const st = computeState(n)
  S.state = st.card ?? st.body
  S.body = st.body
  const t = n.at
  const quad = moodQuad(n.mood)
  const brainDown = n.brain !== 'ok'

  // creature, everywhere it appears
  const look = {
    awake: { tint: quad ?? 'unknown', awake: true },
    asleep: { tint: quad ?? 'unknown', asleep: true },
    longsleep: { tint: 'pleasant-calm', asleep: true },
    paused: { tint: 'unpleasant-calm', asleep: true, faded: true },
    firstday: { tint: 'pleasant-calm', awake: !!st.live },
    dead: { tint: 'gone', asleep: true },
  }[st.body] ?? { tint: 'unknown' }
  if (st.card === 'stopped') Object.assign(look, { tint: 'unknown', awake: false, asleep: true, dim: true })
  if (brainDown) Object.assign(look, { tint: 'unknown', awake: false, asleep: false })
  for (const id of ['crt', 'rail-crt', 'talk-crt', 'ctl-crt']) setCreature($(id), look)
  document.documentElement.style.setProperty('--tint', `var(--mood-${look.tint})`)
  const sleepy = look.asleep && st.card !== 'stopped' && st.body !== 'dead'
  $('crt-wrap').classList.toggle('is-asleep', sleepy && !brainDown)
  $('crt-wrap').classList.toggle('is-dark', st.card === 'stopped')
  $('zz').textContent = st.body === 'longsleep' ? '✧' : 'z'
  document.body.classList.toggle('dim', (st.body === 'asleep' || st.body === 'longsleep') && !st.card)

  // what it thinks with comes later than the rest, and changes the word under its name
  if (place && changed('switcher', [getScope(), st.card, asleepWord(n)])) drawSwitcher(GLOBAL.has(place) ? null : getScope(), place)

  // names, the rail and the life line
  const W = nameOf(n)
  for (const s of document.querySelectorAll('.nm')) s.textContent = W
  const gateNow = lifeGate(n)
  $('rail-name').textContent = gateNow === 'empty' ? 'No one yet' : W
  $('rail-wake').hidden = gateNow !== 'empty' && gateNow !== 'dead'
  document.body.classList.toggle('is-empty', gateNow === 'empty')
  document.body.classList.toggle('is-dead', gateNow === 'dead')
  drawLifeLine('life-line', 'life-text', 'life-fill', st.body === 'dead' ? null : n.creature)
  $('dead-actions').hidden = st.body !== 'dead'
  if (st.body === 'dead') $('dead-look').href = `#/review/${encodeURIComponent(society() ? `${getScope()}.${n.creature.lifeId}` : n.creature.lifeId)}`
  $('energy').hidden = st.body === 'dead'
  $('mood-line').hidden = st.body === 'dead'
  const rail = { awake: 'awake', asleep: asleepWord(n), longsleep: 'in its long sleep', paused: 'paused', firstday: 'brand new', dead: 'its life is over' }[st.body]
  $('rail-state').textContent = gateNow === 'empty' ? 'the nursery is empty' : st.card === 'stopped' ? 'stopped' : rail
  $('rail-state').classList.toggle('is-awake', st.body === 'awake' && st.card !== 'stopped')

  // alerts: the bell, the counts, the card
  const count = st.alerts.length + (st.card === 'stopped' ? 1 : 0) + (st.needs ? 1 : 0)
  $('bell-count').hidden = count === 0
  $('bell-count').textContent = String(count)
  $('bell').setAttribute('aria-label', count ? `Alerts, ${count} new` : 'Alerts, none')
  const unmentioned = st.alerts.filter((a) => a.kind === 'unmentioned').length
  for (const id of ['rail-count', 'st-sd-count']) { $(id).hidden = !unmentioned; $(id).textContent = String(unmentioned) }

  let card = null
  if (st.card === 'stopped' || st.card === 'error') card = CARD_COPY[st.card](n)
  else if (st.card === 'model') card = { cls: '', title: 'Needs you', ...st.needs }
  else if (st.card) {
    const a = st.alerts[0]
    const c = ALERT_COPY[a.kind] ?? { title: 'Needs you', action: 'Open controls', href: '#/settings/limits' }
    card = { kind: a.kind, cls: a.level === 'danger' ? '' : 'is-warn', title: c.title, text: a.text, action: c.action, href: c.href }
  }
  $('alert-card').hidden = !card
  $('verdict').hidden = !!card || st.body === 'dead'
  if (card) {
    $('alert-card').className = `alert-card ${card.cls}`
    $('alert-card').dataset.kind = card.kind ?? st.card
    $('alert-title').textContent = card.title
    $('alert-text').textContent = card.text
    $('alert-action').textContent = card.action
    $('alert-action').href = card.href
    const more = st.alerts.length + (st.needs ? 1 : 0) - (st.card === 'stopped' || (st.card === 'error' && brainDown) ? 0 : 1)
    $('alert-more').textContent = more > 0 ? `+${more} more` : ''
  } else {
    const paused = st.body === 'paused'
    $('verdict').classList.toggle('is-paused', paused)
    $('verdict-title').textContent = paused ? 'Paused.' : 'All well.'
    $('verdict-text').textContent = paused
      ? `${n.pause?.byOwner === false ? 'Not by you' : 'By you'}${n.pause?.at ? `, at ${clock(n.pause.at)}` : ''}.`
      : st.body === 'firstday' ? 'It’s brand new.' : 'Nothing needs you.'
  }

  // the state in words
  const copy = nowCopy(n, st)
  $('headline').textContent = copy.h
  $('subline').textContent = copy.s
  const word = brainDown || st.card === 'stopped' ? 'unknown' : st.body === 'longsleep' ? 'dreaming' : st.body === 'paused' ? 'unaware' : (n.mood?.label ?? 'unknown')
  $('mood-word').textContent = word
  $('mood-quad').textContent = !brainDown && quad && st.body !== 'longsleep' && st.body !== 'paused' ? ` — ${QUAD_WORDS[quad]}` : ''
  $('paused-actions').hidden = st.body !== 'paused'

  renderBubble(n, st)
  if (changed('dial', [n.day, nextWake(n), Math.floor(t / MIN), S.settings?.schedule, st.body, st.card])) renderDial(n, st)
  if (changed('energy', [n.energy, S.mind, Math.floor(t / (5 * MIN)), S.settings?.fiveHourReserve, S.settings?.weeklyReserve])) renderEnergy(n)
  if (changed('made', [S.today?.wakes, dayOf(t)])) renderMade(t)
  if (changed('shot', n.shot)) renderShot(n)
  if (changed('canvas', n.canvas)) renderCanvasNow(n)
  if (changed('project', n.goals)) renderProject(n)
  renderAway(n)
}
const dayOf = (t) => midnight(t)

function renderBubble(n, st) {
  const b = $('bubble'), q = $('quote'), meta = $('quote-meta')
  let text = '', quiet = false
  const metaParts = []
  const t = n.at
  const goal = n.goals?.find((g) => g.status === 'active') ?? n.goal
  if (st.body === 'dead') {
    const w = n.creature.lastWords
    text = w ? `“${w}”` : 'It left no last words.'; quiet = !w
    metaParts.push('its last words')
  } else if (n.brain !== 'ok') {
    text = 'Its words will come back when its brain can be read again.'; quiet = true
    const last = (n.day ?? []).filter((w) => w.endedAt).at(-1)
    metaParts.push(last ? `nothing new since ${clock(last.endedAt)}` : 'nothing new')
  } else if (st.body === 'awake' || (st.body === 'firstday' && st.live)) {
    const v = n.voice && st.live && n.voice.at >= st.live.startedAt ? n.voice : null
    if (v) { text = `“${v.text}”`; metaParts.push(`${v.kind === 'said' ? 'said aloud' : 'thinking'} ${clock(v.at)}`) }
    else if (st.body === 'firstday') { text = 'It hasn’t said anything yet. Its first words will appear here.'; quiet = true; metaParts.push('nothing yet') }
    else if (n.voice) { text = `“${n.voice.text}”`; metaParts.push(`its last words, ${clock(n.voice.at)}`) }
    else { text = 'Nothing said yet this wake.'; quiet = true }
  } else {
    const w = n.wake
    if (w?.note) {
      text = `“${w.note}”`
      metaParts.push(st.body === 'longsleep' ? `its last words before the long sleep, ${clock(w.endedAt ?? w.startedAt)}` : `its note to itself before resting, ${clock(w.endedAt ?? w.startedAt)}`)
    } else if (n.voice) { text = `“${n.voice.text}”`; metaParts.push(`its last words, ${clock(n.voice.at)}`) }
    else { text = 'It hasn’t said anything yet.'; quiet = true }
  }
  if (changed('bubble', [text, metaParts, goal?.text, quiet])) {
    if (q.textContent !== text) { q.textContent = text; openQuote(false) } // one being read stays open
    meta.textContent = metaParts.join(' · ')
    if (goal?.text && !quiet) { meta.append(' · working on ', el('b', '', goal.text)) }
    b.classList.toggle('is-quiet', quiet)
  }
  void t
}

/** A long note shows its first lines; the button is there only when some of it is cut. */
function openQuote(open) {
  const b = $('quote-all')
  $('quote').classList.toggle('is-open', open)
  b.setAttribute('aria-expanded', String(open))
  b.textContent = open ? 'Show less' : 'Read all'
  if (!open) b.hidden = $('quote').scrollHeight <= $('quote').clientHeight + 1
}
$('quote-all').addEventListener('click', () => openQuote(!$('quote').classList.contains('is-open')))
new ResizeObserver(() => { if (!$('quote').classList.contains('is-open')) openQuote(false) }).observe($('quote'))

let scrubUsed = false
function renderDial(n, st) {
  const t = n.at
  const from = midnight(t)
  const { wakes, sleeps } = arcsFor(n.day ?? [], from, t)
  const parts = partsOf(S.settings)
  const nowM = minOfDay(t)
  const next = st.body !== 'paused' && st.body !== 'dead' && st.card !== 'stopped' && nextWake(n) && nextWake(n) - t < DAY ? minOfDay(nextWake(n)) : null
  const dial = $('dial')
  dial.classList.toggle('is-paused', st.body === 'paused')
  dial.classList.toggle('is-long', st.body === 'longsleep')
  dial.classList.toggle('is-dead', st.body === 'dead')
  $('dial-svg').innerHTML = daySvg({ wakes, sleeps, parts, now: nowM, next })
  const sentence = []
  const ls = sleeps[0]
  if (ls) sentence.push(ls.live ? `the long sleep began at ${clock(ls.w.startedAt)}` : `long sleep from ${clock(ls.w.startedAt)}`)
  sentence.push(wakes.length ? `${wakes.length} wake${wakes.length === 1 ? '' : 's'} so far${wakes[0] ? `, the first at ${clock(wakes[0].w.startedAt)}` : ''}` : 'no wakes yet')
  sentence.push(`now ${clock(t)}`)
  if (next !== null) sentence.push(`next wake ${clock(nextWake(n))}`)
  $('dial-svg').firstElementChild.setAttribute('aria-label', `Today on a 24-hour ring: ${sentence.join(', ')}.${parts.length ? ' The inner ring shows when it is allowed to be active.' : ''}`)
  // a link at the middle of each wake's arc opens it in Story
  const hits = $('dial-hits')
  hits.replaceChildren()
  const size = dial.clientWidth || 300
  for (const w of wakes) {
    const [x, y] = pt((w.a + w.b) / 2, 136)
    const a = el('a')
    a.href = `#/story/${w.id}`
    a.setAttribute('aria-label', `Open the wake at ${clock(w.w.startedAt)}`)
    a.style.setProperty('left', `${(x * size) / 320}px`)
    a.style.setProperty('top', `${(y * size) / 320}px`)
    hits.append(a)
  }
  if (!scrubUsed) { $('scrub').value = String(Math.round(nowM / 10) * 10); $('scrub-label').textContent = `now · ${clock(t)}`; $('scrub-mark').hidden = true }
  else scrubTo(Number($('scrub').value))
}
function scrubTo(m) {
  const n = S.now
  if (!n) return
  const t = n.at
  const { wakes, sleeps } = arcsFor(n.day ?? [], midnight(t), t)
  const nowM = minOfDay(t)
  const hit = wakes.find((w) => m >= w.a && m <= Math.max(w.b, w.a + 6))
  const sl = sleeps.find((w) => m >= w.a && m <= w.b)
  const hm = `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
  const what = m > nowM + 5 ? 'still to come' : hit ? `awake · ${hit.w.reason ?? 'a wake'}` : sl ? 'in its long sleep' : 'asleep'
  $('scrub-label').textContent = `${hm} — ${what}`
  const size = $('dial').clientWidth || 420
  const [x, y] = pt(m, 136)
  const mark = $('scrub-mark')
  mark.hidden = false
  mark.style.setProperty('left', `${(x * size) / 320}px`)
  mark.style.setProperty('top', `${(y * size) / 320}px`)
}
$('scrub').addEventListener('input', () => { scrubUsed = true; scrubTo(Number($('scrub').value)) })

/** "Behind the steady pace", "On pace", "A little ahead of pace", "Well ahead": how used compares with an even spend. */
export function paceWords(used, expected) {
  const d = (used - expected) * 100
  if (d < -5) return 'Behind the steady pace'
  if (d <= 5) return 'On pace'
  if (d <= 20) return 'A little ahead of pace'
  return 'Well ahead'
}
function renderEnergy(n) {
  const t = n.at
  const v = $('energy-verdict')
  // a limit in time: nothing here is about Claude then
  const mo = moneyOf(S.mind)
  const aw = mo ?? awakeToday(S.mind, n.energy)
  $('m-awake').hidden = !aw
  for (const e of [$('m-five'), $('m-week'), $('energy').querySelector('.own')]) e.hidden = !!aw
  $('m-awake').querySelector('.m-label').textContent = mo ? 'Spent today' : 'Awake today'
  $('m-awake').querySelector('.m-pace').textContent = !mo ? 'It starts again at midnight.' : mo.lines.join(' ')
  if (mo) {
    $('m-awake').querySelector('.m-used').textContent = mo.today
    $('m-awake').querySelector('.bar-fill').style.setProperty('--w', pct(mo.frac))
    v.textContent = mo.stuck ? 'Can’t think' : !mo.known ? '' : mo.usedUp ? usedUpWords(mo.usedUp).split('.')[0] : mo.low ? 'Running low' : 'Plenty left'
    v.classList.toggle('is-low', mo.low)
    return
  }
  if (aw) {
    $('m-awake').querySelector('.m-used').textContent = aw.text
    $('m-awake').querySelector('.bar-fill').style.setProperty('--w', pct(aw.frac))
    v.textContent = aw.max === null ? '' : aw.frac >= 1 ? 'Used up for today' : aw.frac > 0.85 ? 'Running low' : 'Plenty left'
    v.classList.toggle('is-low', aw.frac > 0.85)
    return
  }
  const u = n.energy?.usage
  const meters = [['m-five', u?.fiveHour, 5 * HOUR, S.settings?.fiveHourReserve, (r) => clock(r)], ['m-week', u?.week, 7 * DAY, S.settings?.weeklyReserve, (r) => `${new Intl.DateTimeFormat('en-GB', { weekday: 'short' }).format(new Date(r))} ${clock(r)}`]]
  let low = false, known = false
  for (const [id, w, span, reserve, fmt] of meters) {
    const box = $(id)
    if (!w || typeof w.used !== 'number') {
      box.querySelector('.m-used').textContent = 'not known yet'
      box.querySelector('.bar-fill').style.setProperty('--w', '0%')
      box.querySelector('.bar-pace').hidden = true
      box.querySelector('.m-pace').textContent = 'It shows after its next wake.'
      continue
    }
    known = true
    const used = clamp(w.used, 0, 1)
    const reset = typeof w.resetsAt === 'number' ? w.resetsAt : null
    const expected = reset ? clamp(1 - (reset - t) / span, 0, 1) : null
    if (used > 0.85 || (typeof reserve === 'number' && used >= reserve)) low = true
    box.querySelector('.m-used').textContent = `${pct(used)} used`
    box.querySelector('.bar-fill').style.setProperty('--w', pct(used))
    const tick = box.querySelector('.bar-pace')
    tick.hidden = expected === null
    if (expected !== null) tick.style.setProperty('--x', pct(expected))
    box.querySelector('.m-pace').textContent = [expected !== null ? `${paceWords(used, expected)} (│ ${pct(expected)})` : null, reset ? `refills ${fmt(reset)}` : null].filter(Boolean).join(' · ')
  }
  v.textContent = !known ? '' : low ? 'Running low' : 'Plenty left'
  v.classList.toggle('is-low', low)
  const e = n.energy
  $('energy-own').textContent = e ? `This week it used ${pct(e.ownWeek ?? 0)} of your allowance itself, about $${Number(e.ownCostUsd ?? 0).toFixed(2)}.` : 'Not known yet.'
}

/** Files it wrote and things it looked up, newest first, from /api/today. */
export function madeFrom(today, from, to = Infinity) {
  const out = []
  const seen = new Set()
  for (const w of [...(today?.wakes ?? [])].sort((a, b) => b.startedAt - a.startedAt)) {
    if (w.startedAt < from || w.startedAt >= to) continue
    for (const f of w.files ?? []) if (!seen.has(f)) { seen.add(f); out.push({ kind: /(^|\/)face(\/|\.|$)/.test(f) ? 'face' : 'file', title: base(f), sub: home(f), at: w.startedAt, wake: w.id }) }
    if (w.web) out.push({ kind: 'web', title: `Looked up ${w.web} thing${w.web === 1 ? '' : 's'}`, sub: 'on the web', at: w.startedAt, wake: w.id })
  }
  return out
}
function renderMade(t) {
  const items = madeFrom(S.today, midnight(t)).slice(0, 3)
  const list = $('made-list')
  list.replaceChildren(...items.map((m) => {
    const li = el('li')
    const ic = el('span', 'made-ic'); ic.innerHTML = ICON[m.kind] ?? ICON.file
    const tx = el('span', 'made-t'); tx.append(el('b', '', m.title), el('code', '', m.sub))
    li.append(ic, tx)
    return li
  }))
  $('made-empty').hidden = items.length > 0 || !S.today
}
function renderShot(n) {
  const img = $('shot-img')
  if (n.shot) {
    const src = scoped(`/api/shot/latest?at=${n.shot.at}`)
    if (img.getAttribute('src') !== src) img.src = src
    img.hidden = false
    $('shot-empty').hidden = true
    $('shot-meta').textContent = `After its last wake · ${clock(n.shot.at)}`
  } else {
    img.hidden = true
    $('shot-empty').hidden = false
    $('shot-meta').textContent = ''
  }
}

/** A project with its steps: progress, then what is done and what comes next. */
export function projectNode(g, { steps = 4 } = {}) {
  const box = el('div', `pj${g.status === 'dropped' ? ' is-dropped' : ''}`)
  const state = el('span', `pj-state${g.status === 'active' ? ' is-active' : ''}`, g.status === 'active' ? 'active' : g.status === 'done' ? '✓ done' : g.status === 'dropped' ? '– dropped' : g.status)
  box.append(state, el('p', 'pj-title', g.text))
  const p = g.progress ?? { done: 0, total: 0 }
  if (p.total) {
    const bar = el('div', 'bar pj-bar'); const f = el('i', 'bar-fill'); f.style.setProperty('--w', `${Math.round((p.done / p.total) * 100)}%`); bar.append(f)
    bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', `${p.done} of ${p.total} steps done`)
    box.append(bar, el('p', 'pj-sub', `${p.done} of ${p.total} steps done`))
    const live = (g.steps ?? []).filter((s) => s.status !== 'dropped')
    const firstPending = live.findIndex((s) => s.status !== 'done')
    const shown = live.slice(Math.max(0, firstPending - 1), Math.max(0, firstPending - 1) + steps)
    const ol = el('ol', 'pj-steps')
    for (const s of shown) ol.append(el('li', s.status === 'done' ? 'is-done' : s === live[firstPending] ? 'is-next' : '', s.text))
    box.append(ol)
  } else box.append(el('p', 'pj-sub', 'no steps yet'))
  return box
}
function renderProject(n) {
  const g = (n.goals ?? []).find((x) => x.status === 'active')
  $('now-project').hidden = !g
  if (g) $('np-body').replaceChildren(projectNode(g))
}

// ---- "Since you last looked"
const AWAY_AFTER = 3 * HOUR
let awayFor = null, awayBusy = false
export function markSeen(t = S.now?.at ?? Date.now()) { localStorage.setItem('lastSeenAt', String(t)); $('away').hidden = true; awayFor = null }
async function renderAway(n) {
  const t = n.at
  const seen = Number(localStorage.getItem('lastSeenAt'))
  if (!seen) { localStorage.setItem('lastSeenAt', String(t)); return }
  if (t - seen <= AWAY_AFTER) { $('away').hidden = true; return }
  if (awayFor === seen || awayBusy) return
  awayBusy = true
  try {
    const [week, msgs, self] = await Promise.all([getJson('/api/week').catch(() => null), getJson('/api/messages').catch(() => null), getJson('/api/self').catch(() => null)])
    const bullets = []
    const wakes = (week?.wakes ?? []).filter((w) => w.kind !== 'sleep' && w.startedAt > seen)
    if (wakes.length) {
      const why = [...new Set(wakes.map((w) => w.reason).filter(Boolean))].slice(0, 2)
      bullets.push(`${wakes.length} wake${wakes.length === 1 ? '' : 's'}${why.length ? ` — ${why.join(', ')}` : ''}`)
    }
    const made = madeFrom(S.today, seen).filter((m) => m.kind !== 'web')
    if (made.length) bullets.push(made.length === 1 ? `Made ${made[0].sub}` : `Made ${made.length} things, like ${made[0].sub}`)
    const revised = (self?.beliefs ?? []).flatMap((b) => (b.revisions ?? []).filter((r) => r.at > seen).map(() => b)).at(-1)
    if (revised) bullets.push(`Changed its mind: “${revised.text}”`)
    const sent = (msgs?.messages ?? []).filter((m) => m.direction === 'out' && m.at > seen).length
    if (sent) bullets.push(`Sent you ${sent === 1 ? 'a message' : `${sent} messages`}`)
    awayFor = seen
    if (!bullets.length) { $('away').hidden = true; return }
    $('away-time').textContent = clock(seen)
    $('away-list').replaceChildren(...bullets.slice(0, 3).map((b) => el('li', '', b)))
    $('away').hidden = false
  } finally { awayBusy = false }
}
$('away-ok').addEventListener('click', () => markSeen())

// ---- actions shared by Now and Settings
export async function command(cmd) { return postJson('/api/command', cmd) }
$('resume').addEventListener('click', async () => {
  $('resume').disabled = true
  const r = await command({ do: 'resume' })
  $('resume').disabled = false
  if (r.ok) kick()
})
export { kick, refresh, renderNow }

initBoard(); initHosts(); initModels(); initAccounts(); initStory(); initMind(); initCanvas(); initTalk(); initSaidDid(); initSettings(); initLife()

// loops rest while nobody is looking
document.addEventListener('visibilitychange', () => document.documentElement.classList.toggle('hidden-page', document.hidden))

// ---- go
api('/api/now').then((r) => (r.ok ? start() : showLogin())).catch(showLogin)
