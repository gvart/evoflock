// Settings: the day schedule editor, limits and models, controls, backups with a typed-name restore, and its accounts.
import { $, el, api, getJson, postJson, getScope, hrefFor, clock, minOfDay, when, spanWords, MIN } from './util.js'
import { S, computeState, nextWake, wakeClock, liveWake, kick, applyTheme, renderNow } from './app.js'
import { nameOf, lifeGate, drawLifeLine, drawPart } from './life.js'
import { claudeBox } from './claude.js'
import { loadHosts } from './hosts.js'
import { changedIn, showAccounts } from './accounts.js'
import { showModels, loadMind, mindPicker, inForce, awakeToday, fillMinutes, dayWords, isClaude, raiseLimit, MAY_GO_OVER } from './models.js'
import { moneyOf, shareForm, shareState, shareLimit, shareWords } from './money.js'
import { scopeHost } from './society.js'

let setClaude = null, setMinds = null, changing = false
/** Its mind: only a server with the life cycle can connect Claude or give another model from here. */
function drawMind() {
  const has = !!S.now && 'setupDone' in S.now
  $('mind-card').hidden = !has
  if (!has) return
  const m = S.mind, now = inForce(m)
  $('mind-say').textContent = now ? `${nameOf()} thinks with ${now.model.name}.` : m ? `${nameOf()} has no model yet. Connect Claude here, or choose another one.` : 'It thinks with Claude. Connect it here.'
  const away = !!scopeHost()
  const first = m?.waiting && !m.before // it had none until now
  $('mind-say').hidden = !!first
  const note = away ? 'Another model is not possible yet for a creature on another computer.'
    : first ? `From its next wake it thinks with ${m.model.name}.`
    : m?.waiting ? `From its next wake it thinks with ${m.model.name}. Until then it has ${now.model.name}.`
    : m?.before ? `If it is awake now, this wake still has ${m.before.name}.`
    : now && !S.now.paused && !liveWake(S.now) && S.now.thinks && (S.now.thinks === 'claude') !== isClaude(now.model) ? `By its own account it thinks with ${S.now.thinks === 'claude' ? 'Claude' : 'another model'} now.` : ''
  $('mind-note').textContent = note
  $('mind-note').hidden = !note
  const alive = S.now.creature && S.now.creature.state !== 'dead'
  $('mind-change').hidden = changing || away || !m || !alive
  $('mind-all').hidden = changing || away
  $('mind-pick').hidden = !changing
  // Claude's sign-in is there for a creature that has it, or is about to
  const was = $('set-claude').hidden
  const claude = changing ? isClaude(setMinds.picked) : !now || isClaude(now.model)
  $('set-claude').hidden = !claude
  if (claude && (was || !setClaude)) (setClaude ??= claudeBox($('set-claude'))).load()
  for (const e of $('sp-limits').querySelectorAll('[data-claude-only]')) e.hidden = !!now && !isClaude(now.model)
}
function mindMsg(t, bad = false) { $('mind-msg').textContent = t; $('mind-msg').classList.toggle('is-err', bad) }
function initMindCard() {
  setMinds = mindPicker($('set-minds'), { onChange: () => { if (changing) drawMind() }, onAdding: (on) => { $('mind-acts').hidden = on } })
  const close = () => { changing = false; drawMind(); $('mind-change').focus() }
  $('mind-change').addEventListener('click', async () => {
    mindMsg('')
    await setMinds.load({ id: S.mind?.model?.id, limit: S.mind?.limit ?? null })
    changing = true
    drawMind()
    $('set-minds').querySelector('input:checked, input:enabled')?.focus()
  })
  $('mind-keep').addEventListener('click', () => { mindMsg(''); close() })
  $('mind-use').addEventListener('click', async () => {
    const c = setMinds.choice
    if (!c) return mindMsg('Choose a model first.', true)
    if (c.error) return mindMsg(c.error, true)
    const { name } = setMinds.picked
    const who = nameOf(), scope = getScope() // another creature may be looked at before the answer
    $('mind-use').disabled = true
    const r = await giveModel(c)
    $('mind-use').disabled = false
    const other = scope !== getScope()
    if (!r.ok) return mindMsg(`${other ? `${who} was not changed` : 'Not changed'}: ${stop(r.error)}`, true)
    if (!other) close()
    mindMsg(r.waiting && !other ? '' : `Saved. ${who} thinks with ${name} from its next wake.`)
    renderNow()
  })
  // the time it may be awake, where its other limits are
  const saveLimit = async (limit) => {
    const id = S.mind?.model?.id, who = nameOf(), scope = getScope()
    $('aw-msg').classList.toggle('is-err', !!limit.error)
    $('aw-msg').textContent = limit.error ?? ''
    if (limit.error) return
    $('aw-save').disabled = $('aw-share-save').disabled = true
    const r = await giveModel({ model: id, limit })
    $('aw-save').disabled = $('aw-share-save').disabled = false
    $('aw-msg').classList.toggle('is-err', !r.ok)
    $('aw-msg').textContent = r.ok ? `Saved. It counts from ${who}’s next wake.` : `${scope === getScope() ? 'Not saved' : `Not saved for ${who}`}: ${stop(r.error)}`
    if (r.ok) { awFor = null; draw(); renderNow() }
  }
  $('aw-save').addEventListener('click', () => saveLimit({ kind: 'time', minutesPerDay: Number($('aw-min').value) }))
  $('aw-share-save').addEventListener('click', () => saveLimit(shareLimit(share)))
  $('aw-raise').addEventListener('click', () => { const mo = moneyOf(S.mind); if (mo?.model) raiseLimit(mo.model.id, mo.usedUp) })
}
/** With one full stop: some of the server's sentences have theirs. */
const stop = (s) => (/[.!?]$/.test(s) ? s : `${s}.`)
async function giveModel(body) {
  let r = { ok: false }
  try {
    const res = await api('/api/creature/model', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    r = { ...await res.json(), ok: res.ok }
  } catch { /* said below */ }
  if (r.ok) await loadMind()
  return r.ok ? r : { ok: false, error: r.error ?? 'the observatory did not answer' }
}
let awFor = null // the limit the choice of time was last filled from
let share = shareState(null) // what is chosen for its share, as it is typed
/** Its limit in time or in money, in the place of the percents. */
function drawAwake() {
  const mo = moneyOf(S.mind)
  $('aw-money').hidden = !mo?.model
  $('aw-row').hidden = !!mo
  $('aw-raise').hidden = !mo?.usedUp || mo.own
  $('aw-left').hidden = !mo
  if (mo) return drawMoney(mo)
  $('aw-label').textContent = 'Awake today'
  const aw = awakeToday(S.mind, S.now?.energy)
  $('aw-box').hidden = !aw
  $('q-grid').hidden = !!aw
  $('q-h').textContent = aw ? 'Its time' : 'Its quota'
  $('q-lead').textContent = aw ? `It thinks with ${inForce(S.mind).model.name}, so its limit is time. Its wakes and sleeps count together, from midnight to midnight. ${MAY_GO_OVER}` : 'How much of your Claude allowance it may use. This counts only its own use, not yours.'
  if (!aw) return null
  $('aw-used').textContent = aw.text
  $('aw-bar').style.setProperty('width', `${Math.round(aw.frac * 100)}%`)
  if (awFor !== aw.max) { awFor = aw.max; fillMinutes($('aw-min'), aw.max ?? undefined) }
  return aw
}

function drawMoney(mo) {
  $('aw-box').hidden = false
  $('q-grid').hidden = true
  $('q-h').textContent = 'Its money'
  $('q-lead').textContent = `It thinks with ${inForce(S.mind).model.name}, so its limit is money. It stops a little before the limit, and wakes again when there is more.`
  $('aw-label').textContent = 'Spent today'
  $('aw-used').textContent = mo.today
  $('aw-bar').style.setProperty('width', `${Math.round(mo.frac * 100)}%`)
  $('aw-left').textContent = mo.lines.join(' ')
  // filled anew only when it changed, or a look at the page would wipe what is being typed
  const key = JSON.stringify([mo.share, mo.model?.id, mo.model?.money.day, mo.model?.money.week])
  if (mo.model && awFor !== key) { awFor = key; share = shareState(mo.share); $('aw-share').replaceChildren(shareForm(mo.model, share, 'aw-share-pick')) }
  return null
}

/** End this life now: only for a living creature with a name, on a server with the life cycle. */
function drawDanger() {
  const c = S.now?.creature
  const show = !!c && c.state !== 'dead'
  $('g-danger').hidden = !show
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
let loaded = null // what the helper last returned
// the draft of the whole Limits tab, saved together: its quota (0..100), the profiles, and the parts of its day
let parts = [] // [{ start, profile }], sorted by start
let profiles = [] // [{ id, name, builtin, maxSessionMinutes | null, maxRestMinutes | null }]
let quota = null // { fiveHour, week }, whole percents
let sel = 0
let status = 'idle' // idle | dirty | saved | error
let errorText = ''
let editing = null // the profile being edited: an id, 'new', or null
let deleting = null
let newIds = 0
let tab = 'schedule'

// ---- schedule model (pure)
const hm = (m) => `${String(Math.floor(((m % DAY_MIN) + DAY_MIN) % DAY_MIN / 60)).padStart(2, '0')}:${String(((m % 60) + 60) % 60).padStart(2, '0')}`
const toMin = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m }
export const lenOf = (ps, i) => ((ps[(i + 1) % ps.length].start - ps[i].start + DAY_MIN) % DAY_MIN) || DAY_MIN
const endOf = (ps, i) => ps[(i + 1) % ps.length].start
const snap = (m) => Math.round(m / SNAP) * SNAP
export function minWords(m) { if (m < 60) return `${m} min`; const h = Math.floor(m / 60), r = m % 60; return r ? `${h} h ${r} min` : `${h} h` }

// ---- the wire shape, in one place: what the helper sends, and the patch sent back
export function fromWindows(ws) {
  return ws.map((w) => ({ start: toMin(w.start), profile: w.profile ?? null })).sort((a, b) => a.start - b.start)
}
export function toWindows(ps) {
  return ps.map((p, i) => ({ start: hm(p.start), end: hm(endOf(ps, i)), profile: p.profile }))
}
const fromQuota = (q) => ({ fiveHour: Math.round((q?.fiveHour ?? 1) * 100), week: Math.round((q?.week ?? 1) * 100) })
const toQuota = (q) => ({ fiveHour: q.fiveHour / 100, week: q.week / 100 })
const ownProfiles = (ps) => ps.filter((p) => !p.builtin).map(({ id, name, maxSessionMinutes, maxRestMinutes }) => ({ id, name, maxSessionMinutes, maxRestMinutes }))
function fromLoaded() {
  const st = loaded.settings
  parts = fromWindows(st.schedule ?? [])
  profiles = structuredClone(st.profiles ?? [])
  quota = fromQuota(st.quota)
  sel = Math.min(sel, Math.max(0, parts.length - 1))
}
/** Only what changed, as one settings patch. */
export function patchOf() {
  if (!loaded) return {}
  const st = loaded.settings, out = {}
  if (JSON.stringify(quota) !== JSON.stringify(fromQuota(st.quota))) out.quota = toQuota(quota)
  if (JSON.stringify(ownProfiles(profiles)) !== JSON.stringify(ownProfiles(st.profiles ?? []))) out.profiles = ownProfiles(profiles)
  if (JSON.stringify(toWindows(parts)) !== JSON.stringify(toWindows(fromWindows(st.schedule ?? [])))) out.schedule = toWindows(parts)
  return out
}
const isDirty = () => Object.keys(patchOf()).length > 0
const profileOf = (id) => profiles.find((p) => p.id === id) ?? null
/** "Steady: sessions up to 1 h, rests up to 45 min" */
export function profileWords(p) {
  if (!p) return 'no profile'
  if (p.maxSessionMinutes === 0) return 'sleeps through'
  const sess = p.maxSessionMinutes === null ? 'awake as long as the part lasts' : `sessions up to ${minWords(p.maxSessionMinutes)}`
  const rest = p.maxRestMinutes === null ? 'rests as long as it likes' : `rests up to ${minWords(p.maxRestMinutes)}`
  return `${sess}, ${rest}`
}
/** How awake a profile lets it be, on the accent scale the day chart uses: asleep, then 1 (least) to 4 (most). */
const lvOf = (id) => {
  const p = profileOf(id)
  if (!p) return 1
  if (p.maxSessionMinutes === 0) return 'asleep'
  if (p.maxSessionMinutes === null) return 4
  return p.maxSessionMinutes >= 60 ? 3 : p.maxSessionMinutes >= 20 ? 2 : 1
}
function edit(fn) {
  fn()
  parts.sort((a, b) => a.start - b.start)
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
/** Another creature is watched: drafts belong to the last one, so they go. */
export function resetSettings() { loaded = null; quota = null; parts = []; profiles = []; status = 'idle'; errorText = ''; changing = false; awFor = null; raise = null; $('ctl-raise').hidden = true; mindMsg(''); $('aw-msg').textContent = ''; closeForm(); closeDelete() }
export async function loadSettings() {
  const res = await api('/api/settings')
  if (!res.ok) throw new Error('settings unavailable')
  const d = await res.json()
  loaded = d
  if (!quota || !isDirty()) fromLoaded() // a poll never wipes unsaved changes
  fillLimits(false)
  return d.settings
}

export function initSettings() {
  initMindCard()
  for (const b of document.querySelectorAll('[data-st]')) b.addEventListener('click', () => { location.hash = `#/settings/${b.dataset.st}` })
  const tabs = [...document.querySelectorAll('[data-st]')]
  for (const b of tabs) b.addEventListener('keydown', (e) => {
    const vis = tabs.filter((x) => x.offsetParent !== null)
    const i = vis.indexOf(b)
    const j = e.key === 'ArrowRight' ? (i + 1) % vis.length : e.key === 'ArrowLeft' ? (i + vis.length - 1) % vis.length : -1
    if (j >= 0) { e.preventDefault(); vis[j].focus(); location.hash = `#/settings/${vis[j].dataset.st}` }
  })
  // the Limits tab: quota, parts and profiles
  for (const k of ['five', 'week']) $(`q-${k}`).addEventListener('input', () => { if (!quota) return; quota[k === 'five' ? 'fiveHour' : 'week'] = Number($(`q-${k}`).value); edit(() => {}) })
  const p = () => parts[sel]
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
  $('pf-new').addEventListener('click', () => openForm('new'))
  $('pf-cancel').addEventListener('click', closeForm)
  for (const id of ['pf-sess', 'pf-rest']) $(id).addEventListener('focus', () => { $(`${id}-min`).checked = true })
  $('pf-form').addEventListener('submit', (e) => { e.preventDefault(); submitForm() })
  $('pf-del-keep').addEventListener('click', closeDelete)
  $('pf-del-go').addEventListener('click', () => {
    const gone = deleting, to = $('pf-del-to').value
    if (!gone || (parts.some((x) => x.profile === gone) && !to)) return
    closeDelete()
    edit(() => {
      for (const x of parts) if (x.profile === gone) x.profile = to
      profiles = profiles.filter((x) => x.id !== gone)
    })
  })
  $('sched-discard').addEventListener('click', () => { fromLoaded(); closeForm(); closeDelete(); status = 'idle'; draw() })
  $('sched-save').addEventListener('click', saveSchedule)
  // limits
  for (const id of ['set-five', 'set-week']) $(id).addEventListener('input', () => fillLimits(true))
  for (const id of ['set-routine', 'set-deep', 'set-night-start', 'set-night-end']) $(id).addEventListener('change', () => fillLimits(true))
  for (const id of ['set-night-start', 'set-night-end']) for (let h = 0; h < 24; h++) { const o = el('option', '', `${String(h).padStart(2, '0')}:00`); o.value = String(h); $(id).append(o) }
  $('lim-save').addEventListener('click', saveLimits)
  // controls
  $('ctl-pause').addEventListener('click', async () => {
    const paused = !!S.now?.paused
    ctlMsg(paused ? 'Resuming…' : 'Pausing…')
    const r = await postJson('/api/command', { do: paused ? 'resume' : 'pause' })
    ctlMsg(r.ok ? (paused ? 'Resumed. It wakes on its schedule again.' : 'Paused. It won’t wake until you resume.') : `Didn’t work: ${r.error ?? 'the observatory did not answer'}`, !r.ok)
    kick()
  })
  $('ctl-wake').addEventListener('click', async () => {
    ctlMsg('Waking it…')
    $('ctl-raise').hidden = true
    const r = await postJson('/api/command', { do: 'wake-now' })
    const none = !r.ok && /money for (today|this week) is used up|limit .*too low to begin/.exec(r.error ?? '')
    ctlMsg(r.ok ? 'It wakes within a minute.' : none ? r.error : `Didn’t work: ${r.error ?? 'the observatory did not answer'}`, !r.ok)
    if (none) {
      await loadMind() // whether its own share is out, or the money of its model
      const mo = moneyOf(S.mind)
      raise = mo?.model ? () => (mo.own ? (location.hash = hrefFor('#/settings/schedule')) : raiseLimit(mo.model.id, none[1] === 'this week' ? 'week' : 'day')) : null
      $('ctl-raise').hidden = !raise
    }
    kick()
  })
  $('ctl-raise').addEventListener('click', () => raise?.())
  // backups and restore
  $('bk-now').addEventListener('click', async () => {
    $('bk-now').disabled = true
    bkMsg('Backing up…')
    const r = await postJson('/api/command', { do: 'backup' })
    $('bk-now').disabled = false
    bkMsg(r.ok ? 'Backed up.' : `Not backed up: ${r.error ?? 'the observatory did not answer'}`, !r.ok)
    loadBackups()
  })
  $('end-name').addEventListener('input', () => { $('end-go').disabled = !endMatches() })
  $('end-go').addEventListener('click', async () => {
    if (!endMatches()) return
    $('end-go').disabled = true
    $('end-msg').className = 'small'
    $('end-msg').textContent = 'Ending its life…'
    const r = await postJson('/api/creature/end', { name: $('end-name').value.trim() })
    if (!r.ok) { $('end-msg').className = 'small is-err'; $('end-msg').textContent = `It was not ended: ${r.error ?? 'the observatory did not answer'}`; $('end-go').disabled = !endMatches(); return }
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
    bkMsg(r.ok ? 'Restored. Its brain from before is kept as a backup, so you can undo this.' : `Not restored: ${r.error ?? 'the observatory did not answer'}`, !r.ok)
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
    if (!r.ok) { accMsg(`Not added: ${r.error ?? 'the observatory did not answer'}`, true); return }
    $('acc-service').value = ''; $('acc-user').value = ''
    accMsg(`Added ${account.service}. Its secret is stored on the machine it lives on and won’t be shown again.`)
    loadAccounts()
  })
}

let raise = null // where the limit that is used up is raised
function ctlMsg(t, bad = false) { $('ctl-msg').textContent = t; $('ctl-msg').classList.toggle('is-err', bad) }
function bkMsg(t, bad = false) { $('bk-msg').textContent = t; $('bk-msg').classList.toggle('is-err', bad) }
function accMsg(t, bad = false) { $('acc-msg').textContent = t; $('acc-msg').classList.toggle('is-err', bad) }

/** On a phone these are no tabs, but pages behind a link. */
const onItsOwn = (t) => ['accounts', 'shared'].includes(t) && !matchMedia('(min-width: 800px)').matches

export async function showSettings(sub) {
  const want = ['schedule', 'limits', 'accounts', 'shared', 'hosts', 'models'].includes(sub) ? sub : (onItsOwn(tab) ? 'schedule' : tab)
  tab = want
  for (const b of document.querySelectorAll('[data-st]')) { b.setAttribute('aria-selected', String(b.dataset.st === want)); b.tabIndex = b.dataset.st === want ? 0 : -1 }
  for (const id of ['schedule', 'limits', 'accounts', 'shared', 'hosts', 'models']) $(`sp-${id}`).hidden = id !== want
  $('p-settings').querySelector('.st-seg').hidden = onItsOwn(want)
  if (want === 'schedule' || want === 'limits') await loadMind()
  if (want === 'schedule') {
    try { S.settings = await loadSettings(); $('sched-off').hidden = true } catch { $('sched-off').textContent = 'The schedule can’t be read right now. Is the helper running on its machine?'; $('sched-off').hidden = !!loaded }
    draw()
  }
  if (want === 'limits') { try { S.settings = await loadSettings() } catch { /* shown below */ } fillLimits(false); controls(); loadBackups(); drawMind(); drawDanger() }
  if (want === 'accounts') loadAccounts()
  if (want === 'shared') showAccounts()
  if (want === 'hosts') loadHosts()
  if (want === 'models') showModels()
  applyTheme()
}
/** Less often: the list of the models, with what was spent. An open form in it stays. */
export function settingsSlowTick() { if (!$('p-settings').hidden && tab === 'models') showModels() }
export function settingsTick() { if (!$('p-settings').hidden) { if (tab === 'limits') controls(); if (tab === 'schedule') { nowLine(); drawAwake() } } }

// ---- drawing the schedule
function nowLine() {
  const t = S.now?.at
  const line = $('chart-now')
  line.hidden = !t
  if (t) line.style.setProperty('left', `${(minOfDay(t) / DAY_MIN) * 100}%`)
  line.classList.toggle('is-late', !!t && minOfDay(t) / DAY_MIN > 0.85) // its label reads leftwards, inside the chart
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
      const pf = profileOf(p.profile)
      const bar = el('button', `chart-part pf-${lvOf(p.profile)}${pf?.maxSessionMinutes === 0 ? ' is-asleep' : ''}`)
      bar.type = 'button'
      if ((b - a) / DAY_MIN < 0.16) bar.classList.add('is-narrow') // too thin for its name on a phone; the list below says it
      bar.dataset.part = String(i)
      bar.dataset.profile = String(p.profile)
      bar.setAttribute('aria-pressed', String(i === sel))
      bar.setAttribute('aria-label', `${hm(p.start)} to ${hm(endOf(parts, i))}: ${pf?.name ?? 'no profile'}`)
      if (k > 0) { bar.tabIndex = -1; bar.setAttribute('aria-hidden', 'true') }
      bar.style.setProperty('left', `calc(${(a / DAY_MIN) * 100}% + 3px)`)
      bar.style.setProperty('width', `calc(${((b - a) / DAY_MIN) * 100}% - 6px)`)
      if ((b - a) >= 120 && pf) bar.append(el('span', '', pf.name))
      else if (pf?.maxSessionMinutes === 0 && (b - a) >= 60) bar.append(el('span', '', '☾'))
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
  // the list of parts: a coloured band and a sentence each
  $('parts').replaceChildren(...parts.map((p, i) => {
    const li = el('li')
    const b = el('button', `pf-${lvOf(p.profile)}`)
    b.type = 'button'
    b.dataset.part = String(i)
    b.setAttribute('aria-current', String(i === sel))
    const pf = profileOf(p.profile)
    b.append(el('i', 'pf-band'), el('b', '', `${hm(p.start)}–${hm(endOf(parts, i))} · ${pf?.name ?? 'No profile'}`), el('span', '', profileWords(pf)))
    b.addEventListener('click', () => { sel = i; draw() })
    li.append(b)
    return li
  }))
  // the selected part
  const p = parts[sel], len = lenOf(parts, sel)
  const pf = profileOf(p.profile)
  $('part-say').textContent = `${hm(p.start)}–${hm(endOf(parts, sel))} · ${pf ? `${pf.name}: ${profileWords(pf)}` : 'No profile yet: pick one below'}`
  $('pick').replaceChildren(...profiles.map((x) => {
    const b = el('button', `pick-b pf-${lvOf(x.id)}`)
    b.type = 'button'
    b.setAttribute('role', 'radio')
    b.setAttribute('aria-checked', String(x.id === p.profile))
    b.dataset.profile = x.id
    b.append(el('i', 'pf-dot'), el('span', '', x.name))
    b.addEventListener('click', () => edit(() => { p.profile = x.id }))
    return b
  }))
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
  drawQuota()
  drawProfiles()
  if (quota) {
    const awake = parts.filter((x) => profileOf(x.profile)?.maxSessionMinutes !== 0).length
    const aw = drawAwake(), mo = moneyOf(S.mind)
    const may = mo ? `may spend ${shareWords(mo.share, mo.model)}` : aw ? `may be awake ${aw.max === null ? 'for its time' : dayWords(aw.max)}${aw.max !== null && aw.max < 1440 ? ' a day' : ''}` : `may use ${quota.fiveHour}% of each five-hour allowance and ${quota.week}% of each week`
    $('lm-sum').textContent = `${nameOf()} ${may}. Its day has ${parts.length === 1 ? 'one part' : `${parts.length} parts`}${awake < parts.length ? `, and it sleeps through ${parts.length - awake === 1 ? 'one' : parts.length - awake}` : ''}.`
  }
  // the save bar
  const dirty = isDirty()
  if (dirty && status !== 'error') status = 'dirty'
  if (!dirty && status === 'dirty') status = 'idle'
  const bar = $('save-bar')
  bar.classList.toggle('is-dirty', status === 'dirty' || status === 'error')
  bar.classList.toggle('is-saved', status === 'saved')
  $('save-say').textContent = status === 'error' ? `Not saved: ${errorText}` : status === 'dirty' ? `Unsaved changes — nothing changes for ${nameOf()} until you save.` : status === 'saved' ? `Saved. It applies from ${nameOf()}’s next wake.` : `This is how ${nameOf()} lives now.`
  $('sched-save').disabled = !dirty
  $('sched-discard').disabled = !dirty
}

/** Its quota: the two sliders, and how much of its own share it has used. */
function drawQuota() {
  if (!quota) return
  const e = S.now?.energy
  for (const [k, key, own, span] of [['five', 'fiveHour', e?.ownFiveHour, 'this 5-hour window'], ['week', 'week', e?.ownWeek, 'this week']]) {
    $(`q-${k}`).value = String(quota[key])
    $(`q-${k}-v`).textContent = quota[key] === 0 ? 'nothing' : `${quota[key]}%`
    $(`q-${k}-cap`).style.setProperty('left', `${quota[key]}%`)
    const known = typeof own === 'number'
    $(`q-${k}-bar`).style.setProperty('width', `${known ? Math.min(100, Math.round(own * 100)) : 0}%`)
    $(`q-${k}-used`).textContent = !known ? `Its own use ${span} is not known yet.`
      : `It has used ${Math.round(own * 100)}% ${span}${quota[key] > 0 ? `, ${Math.min(100, Math.round((own * 100 / quota[key]) * 100))}% of what it may` : ''}.`
  }
}

/** The profiles: built-ins first, then yours, each with plain words and its numbers. */
function drawProfiles() {
  $('pf-new').disabled = profiles.filter((x) => !x.builtin).length >= 16
  $('pf-list').replaceChildren(...profiles.map((x) => {
    const li = el('li', `pf-card card pf-${lvOf(x.id)}`)
    li.dataset.profile = x.id
    const head = el('div', 'pf-head')
    head.append(el('i', 'pf-dot'), el('b', 'pf-name', x.name))
    if (x.builtin) head.append(el('span', 'pf-tag', 'built in'))
    const used = parts.filter((q) => q.profile === x.id).length
    const nums = el('dl', 'pf-nums')
    nums.append(el('dt', '', 'Awake at once'), el('dd', '', x.maxSessionMinutes === null ? 'the whole part' : x.maxSessionMinutes === 0 ? 'never' : minWords(x.maxSessionMinutes)), el('dt', '', 'Rest between'), el('dd', '', x.maxSessionMinutes === 0 ? 'asleep' : x.maxRestMinutes === null ? 'no limit' : x.maxRestMinutes === 0 ? 'none' : `up to ${minWords(x.maxRestMinutes)}`))
    li.append(head, el('p', 'pf-words t2', `${profileWords(x).replace(/^\w/, (c) => c.toUpperCase())}.`), nums, el('p', 'pf-use small t2', used ? `Used by ${used === 1 ? 'one part' : `${used} parts`} of its day.` : 'Not used yet.'))
    if (!x.builtin) {
      const row = el('div', 'pf-acts')
      const ed = el('button', 'link-btn', 'Edit'); ed.type = 'button'; ed.setAttribute('aria-label', `Edit ${x.name}`)
      const del = el('button', 'link-btn', 'Delete'); del.type = 'button'; del.setAttribute('aria-label', `Delete ${x.name}`)
      ed.addEventListener('click', () => openForm(x.id))
      del.addEventListener('click', () => openDelete(x.id))
      row.append(ed, del)
      li.append(row)
    }
    return li
  }))
}
function openForm(id) {
  closeDelete()
  editing = id
  const x = id === 'new' ? { name: '', maxSessionMinutes: 60, maxRestMinutes: null } : profileOf(id)
  $('pf-form-h').textContent = id === 'new' ? 'A new profile' : `Edit ${x.name}`
  $('pf-ok').textContent = id === 'new' ? 'Add profile' : 'Keep changes'
  $('pf-name').value = x.name
  $('pf-sess-whole').checked = x.maxSessionMinutes === null
  $('pf-sess-min').checked = x.maxSessionMinutes !== null
  $('pf-sess').value = String(x.maxSessionMinutes ?? 60)
  $('pf-rest-none').checked = x.maxRestMinutes === null
  $('pf-rest-min').checked = x.maxRestMinutes !== null
  $('pf-rest').value = String(x.maxRestMinutes ?? 30)
  $('pf-err').hidden = true
  $('pf-form').hidden = false
  $('pf-new').hidden = true
}
function closeForm() { editing = null; $('pf-form').hidden = true; $('pf-new').hidden = false }
function submitForm() {
  const name = $('pf-name').value.trim()
  const sess = $('pf-sess-whole').checked ? null : Math.round(Number($('pf-sess').value))
  const rest = $('pf-rest-none').checked ? null : Math.round(Number($('pf-rest').value))
  const bad = !name ? 'Give it a name.'
    : profiles.some((x) => x.id !== editing && x.name.toLowerCase() === name.toLowerCase()) ? 'There is already a profile with that name.'
    : sess !== null && !(sess >= 1 && sess <= 1440) ? 'Awake at once must be 1 to 1440 minutes, or the whole part.'
    : rest !== null && !(rest >= 0 && rest <= 1440) ? 'A rest must be 0 to 1440 minutes, or no limit.' : null
  if (bad) { $('pf-err').textContent = bad; $('pf-err').hidden = false; return }
  const was = editing
  closeForm()
  edit(() => {
    if (was === 'new') profiles.push({ id: `new-${++newIds}`, name, builtin: false, maxSessionMinutes: sess, maxRestMinutes: rest })
    else Object.assign(profileOf(was), { name, maxSessionMinutes: sess, maxRestMinutes: rest })
  })
}
function openDelete(id) {
  closeForm()
  deleting = id
  const x = profileOf(id)
  const n = parts.filter((q) => q.profile === id).length
  $('pf-del-h').textContent = `Delete ${x.name}?`
  $('pf-del-text').textContent = n ? `${n === 1 ? 'One part' : `${n} parts`} of its day ${n === 1 ? 'uses' : 'use'} it. Pick the profile ${n === 1 ? 'that part' : 'those parts'} will follow instead.` : 'No part of its day uses it.'
  const others = profiles.filter((q) => q.id !== id)
  $('pf-del-to').replaceChildren(...others.map((q) => { const o = el('option', '', q.name); o.value = q.id; return o }))
  $('pf-del-to').closest('.rs-row').querySelector('label').hidden = !n
  $('pf-del-to').hidden = !n
  $('pf-del').hidden = false
  ;(n ? $('pf-del-to') : $('pf-del-go')).focus()
}
function closeDelete() { deleting = null; $('pf-del').hidden = true }

async function saveSchedule() {
  const set = patchOf()
  if (!Object.keys(set).length) return
  $('sched-save').disabled = true
  const r = await postJson('/api/command', { do: 'settings', set })
  if (!r.ok) { status = 'error'; errorText = r.error ?? 'the observatory did not answer'; draw(); return }
  try { S.settings = await loadSettings() } catch { loaded = { ...loaded, settings: { ...loaded.settings, ...set } } }
  fromLoaded()
  status = 'saved'
  draw()
  kick()
}

// ---- limits, models and night
const LIM = [['set-five', 'fiveHourReserve'], ['set-week', 'weeklyReserve']]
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
  if (!r.ok) { $('lim-say').textContent = `Not saved: ${r.error ?? 'the observatory did not answer'}`; $('lim-say').classList.add('is-err'); $('lim-save').disabled = false; return }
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
  $('ct-sum').textContent = lifeGate(n) === 'dead' ? 'Its life is over; what it left is kept in Lives.' : `${head.replace(/^In its/, `${W} is in its`)}. You can pause it or wake it, choose how it thinks, and bring back an older night.`
  drawLifeLine('ctl-life', 'ctl-life-text', 'ctl-life-fill', n.creature?.state === 'dead' ? null : n.creature)
  drawPart()
  const since = live ? live.startedAt : (n.day ?? []).filter((w) => w.endedAt).at(-1)?.endedAt
  $('ctl-sub').textContent = [since ? `Since ${clock(since)}` : null, !n.paused && nextWake(n) ? `next wake ${wakeClock(nextWake(n), n.at)}` : null].filter(Boolean).join(' · ')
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
  $('bk-say').textContent = newest ? `Every night, kept on the machine it lives on. Last one ${when(newest, t).toLowerCase()}.` : 'None yet.'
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
  try { list = (await getJson('/api/accounts')).accounts ?? [] } catch { accMsg('Accounts can’t be read right now. Is the helper running on its machine?', true); return }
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
    const cell = el('td')
    // removing goes by the name: its own entry beside a given one would take that along
    if (a.central) cell.append(changedIn())
    else if (!list.some((b) => b.central && b.service === a.service && b.username === a.username)) cell.append(rm)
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
        accMsg(r.ok ? `Removed ${a.service}.` : `Not removed: ${r.error ?? 'the observatory did not answer'}`, !r.ok)
        loadAccounts()
      })
    })
    tr.append(svc, el('td', '', a.username), by, cell)
    return tr
  }))
  void MIN
}
