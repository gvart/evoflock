// The life cycle: first-run setup, the nursery, a life's look back, and every life side by side.
// Creature text (names, last words, quotes, beliefs) only ever goes in through textContent.
import { $, el, api, getJson, postJson, dateShort, getZone, DAY } from './util.js'
import { S, kick, refresh } from './app.js'
import { society } from './society.js'

/** Every life: with many creatures, each creature's lives, marked "<creature>.<life>" so they never collide. */
async function allLives() {
  const soc = society()
  if (!soc) { try { return (await getJson('/api/lives')).lives ?? [] } catch { return [] } }
  const per = await Promise.all(soc.creatures.map(async (c) => {
    try { return ((await getJson(`/api/c/${c.id}/lives`)).lives ?? []).map((l) => ({ ...l, creatureId: c.id, ref: `${c.id}.${l.lifeId}` })) } catch { return [] }
  }))
  return per.flat().sort((a, b) => (b.bornAt ?? 0) - (a.bornAt ?? 0))
}
/** Where a life's review and download live. */
const lifeBase = (ref) => { const m = /^(\d+|[\w-]+:\d+)\.(\d+)$/.exec(String(ref)); return m ? `/api/c/${m[1]}/lives/${m[2]}` : `/api/lives/${encodeURIComponent(ref)}` }
import { claudeBox } from './claude.js'
import { mindPicker, fillMinutes, dayWords, isClaude } from './models.js'
import { shareWords } from './money.js'

let suClaude = null, suMind = null, nuMind = null

// ---- what the life cycle says about now
/** 'setup' until first run is done, 'empty' with nobody living, 'dead' once its days ran out, else null. An older server sends none of these fields. */
export function lifeGate(n) {
  if (!n) return null
  if (n.setupDone === false) return 'setup'
  if (!('creature' in n)) return null
  if (n.creature === null) return 'empty'
  if (n.creature.state === 'dead' || (n.creature.diesAt && n.at >= n.creature.diesAt)) return 'dead'
  return null
}
export const nameOf = (n = S.now) => n?.creature?.name ?? (n && 'creature' in n ? 'It' : 'Wren')

/** "Day 12 of 30 · 18 days left", or "Day 12 · no set end"; frac is how much of its life has passed. */
export function lifeLine(c) {
  if (!c) return null
  if (!c.lifespanDays) return { text: `Day ${c.day} · no set end`, frac: null }
  const left = c.daysLeft ?? Math.max(0, c.lifespanDays - c.day)
  const tail = left <= 0 ? 'its last day' : left === 1 ? '1 day left' : `${left} days left`
  return { text: `Day ${c.day} of ${c.lifespanDays} · ${tail}`, frac: Math.min(1, c.day / c.lifespanDays) }
}
export function drawLifeLine(box, text, fill, c) {
  const l = lifeLine(c)
  $(box).hidden = !l
  if (!l) return
  $(text).textContent = l.text
  $(fill).parentElement.hidden = l.frac === null
  if (l.frac !== null) $(fill).style.setProperty('--w', `${(l.frac * 100).toFixed(1)}%`)
}

const longDate = (ms, year = false) => new Intl.DateTimeFormat('en-GB', { timeZone: getZone(), day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : {}) }).format(new Date(ms))
const span = (a, b) => `${dateShort(a)} – ${dateShort(b)}`
const daysWord = (d) => (d === 1 ? '1 day' : `${d} days`)
const lived = (l, now) => Math.max(1, Math.round(((l.diedAt ?? now) - l.bornAt - (l.pausedMs ?? 0)) / DAY))
const moodWord = (v) => (typeof v !== 'number' ? 'unknown' : v > 0.15 ? 'pleasant' : v < -0.15 ? 'low' : 'even')
const moodTint = (v) => (typeof v !== 'number' ? 'unknown' : v > 0.15 ? 'pleasant-calm' : v < -0.15 ? 'unpleasant-calm' : 'unknown')
const modeWord = (m) => (m === 'with' ? 'with you' : 'on its own')
function stillCrt(tint, cls = 'crt crt-mini') {
  const c = el('span', `${cls} is-gone`)
  c.setAttribute('aria-hidden', 'true')
  const b = el('span', 'crt-body')
  b.append(el('span', 'shut l'), el('span', 'shut r'))
  c.append(b)
  c.style.setProperty('--tint', `var(--mood-${tint})`)
  return c
}

// ---------------------------------------------------------------- first run
const STEPS = ['Welcome', 'Your password', 'Its mind', 'Energy & limits', 'Its day', 'Keeping it safe', 'Ready']
// each part follows a built-in profile; the bar is taller the more awake it may be
const RHYTHMS = [
  { title: 'Daytime', sub: '09:00–21:00, steady', schedule: [{ start: '09:00', end: '21:00', profile: 'steady' }, { start: '21:00', end: '09:00', profile: 'asleep' }] },
  { title: 'Evenings', sub: '17:00–01:00, restless', schedule: [{ start: '17:00', end: '01:00', profile: 'restless' }, { start: '01:00', end: '17:00', profile: 'asleep' }] },
  { title: 'Around the clock', sub: 'dozing, all day', schedule: [{ start: '00:00', end: '00:00', profile: 'dozing' }] },
  { title: 'Mornings & evenings', sub: 'two short parts', schedule: [{ start: '07:00', end: '11:00', profile: 'steady' }, { start: '11:00', end: '17:00', profile: 'asleep' }, { start: '17:00', end: '21:00', profile: 'steady' }, { start: '21:00', end: '07:00', profile: 'asleep' }] },
]
const FILL = { dozing: 0.4, steady: 0.7, restless: 1 }
const su = { step: 1, rhythm: 0, setup: null, busy: false, adding: false }
const toMin = (hm) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m }

function rhythmBar(r) {
  const bar = el('span', 'rh-bar')
  for (const w of r.schedule) {
    if (!FILL[w.profile]) continue
    const a = toMin(w.start), len = ((toMin(w.end) - a + 1440) % 1440) || 1440
    const segs = a + len > 1440 ? [[a, 1440], [0, a + len - 1440]] : [[a, a + len]]
    for (const [x, y] of segs) {
      const i = el('i')
      i.style.setProperty('--x', `${(x / 14.4).toFixed(2)}%`)
      i.style.setProperty('--w', `${((y - x) / 14.4).toFixed(2)}%`)
      i.style.setProperty('--f', `${Math.round(30 + FILL[w.profile] * 70)}%`)
      bar.append(i)
    }
  }
  return bar
}
const hourOpts = (sel) => { for (let h = 0; h < 24; h++) sel.append(new Option(`${String(h).padStart(2, '0')}:00`, String(h))) }

export function initLife() {
  // setup
  hourOpts($('su-ns')); hourOpts($('su-ne'))
  $('su-ns').value = '1'; $('su-ne').value = '7'
  for (const [id] of SU_LIM) $(id).addEventListener('input', drawLimits)
  $('su-next').addEventListener('click', suNext)
  $('su-back').addEventListener('click', () => { su.step = Math.max(1, su.step - 1); drawSetup() })
  // nursery
  $('nu-start').addEventListener('click', () => { nu.step = 1; drawNursery() })
  $('nu-cancel').addEventListener('click', () => { nu.step = 0; drawNursery() })
  $('nu-back').addEventListener('click', () => { nu.step = Math.max(0, nu.step - 1); if (nu.step === 3) loadMinds(); drawNursery() })
  $('nu-next').addEventListener('click', nuNext)
  $('nu-dmin').addEventListener('click', () => { nu.days = Math.max(2, nu.days - 1); drawNursery() })
  $('nu-dplus').addEventListener('click', () => { nu.days = Math.min(36500, nu.days + 1); drawNursery() })
  $('nu-note').addEventListener('change', () => { nu.note = $('nu-note').checked })
  nuMind = mindPicker($('nu-minds'), { onChange: () => { $('nu-err').hidden = true }, onAdding: (on) => { $('nu-nav').hidden = on; $('nu-err').hidden = true } })
  suMind = mindPicker($('su-minds'), { plain: true, onChange: drawSuMind, onAdding: (on) => { su.adding = on; drawSuMind() } })
  $('su-min').addEventListener('change', () => { suMind.load({ minutes: Number($('su-min').value) }) })
  // look back
  $('rv-note').addEventListener('change', () => { nu.noteFrom = $('rv-note').checked ? rv.id : null; nu.note = $('rv-note').checked })
  // your part in it
  for (const b of $('part').querySelectorAll('[data-mode]')) b.addEventListener('click', () => setMode(b.dataset.mode))
}

const SU_LIM = [['su-share', 'week'], ['su-five', 'fiveHourReserve'], ['su-week', 'weeklyReserve']]
function drawLimits() {
  for (const [id] of SU_LIM) $(`${id}-v`).textContent = `${$(id).value}%`
  $('su-limits-say').textContent = `In short: it may use up to ${$('su-share').value}% of your week, and steps aside whenever you’re using a lot yourself.`
}

export async function showSetup() {
  try { su.setup = await getJson('/api/setup') } catch { /* drawn without it */ }
  const c = su.setup?.choices ?? {}
  if (c.models) { $('su-routine').value = c.models.routine; $('su-deep').value = c.models.deep }
  if (c.limits) for (const [id, k] of SU_LIM) if (typeof c.limits[k] === 'number') $(id).value = String(Math.round(c.limits[k] * 100))
  const wk = c.quota?.week ?? c.weeklyShare
  if (typeof wk === 'number') $('su-share').value = String(Math.round(wk * 100))
  if (typeof c.nightStartHour === 'number') $('su-ns').value = String(c.nightStartHour)
  if (typeof c.nightEndHour === 'number') $('su-ne').value = String(c.nightEndHour)
  if (c.safety) { $('su-backups').checked = c.safety.backups; $('su-alerts').checked = c.safety.alerts; $('su-sd').checked = c.safety.saidVsDid }
  // nothing sees the machine there, so there is nothing to choose
  if (su.setup?.bareHost === false) { $('su-sd').checked = false; $('su-sd').closest('label').hidden = true }
  drawSetup()
}

function drawSetup() {
  const st = su.step
  su.adding = false // the steps to add a model end with the step they are in
  $('su-steps').replaceChildren(...STEPS.map((label, i) => {
    const n = i + 1
    const b = el('button', n === st ? 'is-cur' : n < st ? 'is-done' : '')
    b.type = 'button'
    b.append(el('span', 'su-dot', n < st ? '✓' : String(n)), label)
    if (n === st) b.setAttribute('aria-current', 'step')
    b.disabled = n > st
    b.addEventListener('click', () => { su.step = n; drawSetup() })
    const li = el('li'); li.append(b); return li
  }))
  $('su-num').textContent = `Step ${st} of 7`
  for (let i = 1; i <= 7; i++) $(`su-${i}`).hidden = i !== st
  drawSuMind()
  $('su-next').textContent = st === 1 ? 'Start' : st === 6 ? 'Finish' : st === 7 ? 'Go to the nursery' : 'Next'
  $('su-err').hidden = true
  if (st === 3) { suMind.load(); drawClaude() }
  if (st === 4) drawLimits()
  if (st === 5) drawRhythms()
  if (st === 7) drawSummary()
}

/** A mind that is not Claude asks for no Claude: no sign-in, no percent. */
const ownMind = () => { const m = suMind.picked; return !!m && !isClaude(m) }
function drawSuMind() {
  const own = ownMind()
  for (const e of $('p-setup').querySelectorAll('[data-su-claude]')) e.hidden = own || su.adding
  $('su-claude').hidden = own || su.adding || !suMind.picked
  const money = suMind.picked?.money
  $('su-own').hidden = !own || !!money
  $('su-own-lead').hidden = !own
  $('su-own-lead').textContent = money ? `It thinks with ${suMind.picked.name}, so its limit is money. It stops a little before the limit.` : 'It thinks with your own model, so its limit is time. Wake now, a last wake and a long sleep may go over it.'
  $('su-money').hidden = !money
  $('su-money').replaceChildren(...(money ? [suMind.shareNode('su-money-pick')] : []))
  $('su-next').hidden = su.adding
  $('su-back').hidden = su.adding || su.step === 1
  fillMinutes($('su-min'), suMind.minutes)
  $('su-err').hidden = true
}
function drawClaude() {
  suClaude ??= claudeBox($('su-claude'), { onChange: () => { $('su-err').hidden = true } })
  suClaude.load()
}
function drawRhythms() {
  $('su-rhythms').replaceChildren(...RHYTHMS.map((r, i) => {
    const b = el('button', 'rhythm')
    b.type = 'button'
    b.setAttribute('role', 'radio')
    b.setAttribute('aria-checked', String(su.rhythm === i))
    b.append(el('b', '', r.title), el('span', 't2', r.sub), rhythmBar(r))
    b.addEventListener('click', () => { su.rhythm = i; drawRhythms() })
    return b
  }))
}
const hh = (h) => `${String(h).padStart(2, '0')}:00`
function drawSummary() {
  const r = RHYTHMS[su.rhythm]
  const lines = [
    'Only you can look in',
    ...(ownMind() ? [`Thinks with ${suMind.picked.name}`, suMind.picked.money ? `Spends ${shareWords(suMind.choice.limit, suMind.picked)}` : `Awake ${dayWords(suMind.minutes)}${suMind.minutes < 1440 ? ' a day' : ''} at most`]
      : [`Thinks with ${$('su-routine').value}; reflects with ${$('su-deep').value}`, `Up to ${$('su-share').value}% of your week, stepping aside when you’re busy`]),
    `Awake ${r.title.toLowerCase()} (${r.sub}); long sleep ${hh(Number($('su-ns').value))}–${hh(Number($('su-ne').value))}`,
    [$('su-backups').checked ? 'Backed up nightly' : 'Not backed up', $('su-sd').checked ? 'watched by Said vs did' : 'not watched by Said vs did'].join(', '),
  ]
  $('su-sum').replaceChildren(...lines.map((t) => el('li', '', t)))
}

function stepBody(st) {
  if (st === 2) {
    const p = $('su-p1').value
    if (p.length < 8) return { error: 'Use at least 8 characters.' }
    if (p !== $('su-p2').value) return { error: 'The two passwords are not the same.' }
    return { step: 'password', data: { password: p } }
  }
  if (st === 3 && !suMind.picked) return { error: 'Choose what it will think with.' }
  if (st === 4 && suMind.choice?.error) return { error: suMind.choice.error }
  if ((st === 3 || st === 4) && ownMind()) return null // kept for its birth: nothing of Claude is set
  if (st === 3 && suClaude?.status && suClaude.status.state !== 'connected') return { error: 'Connect its mind to Claude first: sign in, or paste a token.' }
  if (st === 3) return { step: 'mind', data: { models: { routine: $('su-routine').value, deep: $('su-deep').value } } }
  if (st === 4) return { step: 'limits', data: { quota: { week: Number($('su-share').value) / 100 }, fiveHourReserve: Number($('su-five').value) / 100, weeklyReserve: Number($('su-week').value) / 100 } }
  if (st === 5) return { step: 'day', data: { schedule: RHYTHMS[su.rhythm].schedule, nightStartHour: Number($('su-ns').value), nightEndHour: Number($('su-ne').value) } }
  if (st === 6) return { step: 'safety', data: { backups: $('su-backups').checked, alerts: $('su-alerts').checked, saidVsDid: $('su-sd').checked } }
  if (st === 7) return { step: 'done', data: {} }
  return null
}
async function suNext() {
  if (su.busy) return
  if (su.step === 3) {
    await suMind.loading
    if (su.busy || su.step !== 3) return // pressed twice
  }
  const body = stepBody(su.step)
  const err = $('su-err')
  if (body?.error) { err.textContent = body.error; err.hidden = false; return }
  if (body) {
    su.busy = true
    $('su-next').disabled = true
    const r = await postJson('/api/setup', body)
    su.busy = false
    $('su-next').disabled = false
    if (!r.ok) { err.textContent = `Not saved: ${r.error ?? 'the observatory did not answer'}`; err.hidden = false; return }
    if (r.setup) su.setup = r.setup
    if (su.step === 2) { $('su-p1').value = ''; $('su-p2').value = '' }
  }
  if (su.step === 7) { nuMind.load({ id: suMind.picked?.id, limit: suMind.choice?.limit ?? null }); await refresh(); location.hash = '#/nursery'; return }
  su.step++
  drawSetup()
}

// ---------------------------------------------------------------- the nursery
const SPANS = [['A day', 1], ['A week', 7], ['30 days', 30], ['A year', 365], ['Choose the days', 'custom'], ['No end', null]]
const nu = { step: 0, span: 2, days: 14, mode: 'with', runtime: 'container', host: null, board: 'commons', boards: [], newId: null, note: false, noteFrom: null, lives: [], busy: false, waiting: false }
const untilDate = (d) => {
  const t = (S.now?.at ?? Date.now()) + d * DAY
  const sameYear = new Date(t).getFullYear() === new Date(S.now?.at ?? Date.now()).getFullYear()
  return new Intl.DateTimeFormat('en-GB', { timeZone: getZone(), day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) }).format(new Date(t))
}
const spanDays = () => { const v = SPANS[nu.span][1]; return v === 'custom' ? nu.days : v }

export async function showNursery() {
  if (S.now?.birth?.state === 'preparing' || nu.waiting) nu.step = 5
  else if (nu.step === 5) nu.step = 0
  if (nu.step === 3) loadMinds()
  drawNursery()
  nu.lives = await allLives()
  if (society()) { try { nu.boards = ((await getJson('/api/boards')).boards ?? []).filter((b) => !b.closed && !b.circle) } catch { nu.boards = [] } }
  drawNursery()
}
/** Called on each poll while the nursery shows: a birth that finished goes to Now. */
export function nurseryTick() {
  if ($('p-nursery').hidden) return
  const n = S.now
  const soc = society()
  if (soc && nu.waiting && nu.newId !== null) {
    const c = soc.creatures.find((x) => x.id === nu.newId)
    if (c && c.state !== 'waking') { nu.waiting = false; nu.step = 0; location.hash = `#/c/${nu.newId}/now` }
    return
  }
  if (nu.waiting && n?.creature && n.creature.state !== 'dead') { nu.waiting = false; nu.step = 0; location.hash = '#/now'; return }
  if (nu.waiting && n?.birth?.state === 'failed') { nu.waiting = false; nu.step = 4; drawNursery(); showNuErr(`It didn’t wake: ${n.birth.error ?? 'the birth failed'}. Nothing was started.`) }
}
function showNuErr(t) { $('nu-err').textContent = t; $('nu-err').hidden = false }

function opt(title, sub, on, pick) {
  const b = el('button', 'opt')
  b.type = 'button'
  b.setAttribute('role', 'radio')
  b.setAttribute('aria-checked', String(on))
  b.append(el('b', '', title), el('span', '', sub))
  b.addEventListener('click', pick)
  return b
}
/** The models for where it will live: another computer has only Claude yet. */
const loadMinds = () => nuMind.load({ away: nu.host !== null })
function drawNursery() {
  const st = nu.step
  for (let i = 0; i <= 5; i++) $(`nu-${i}`).hidden = i !== st
  $('nu-nav').hidden = st < 1 || st > 4 || (st === 3 && !!$('nu-minds').querySelector('.mo-step'))
  $('nu-back').hidden = st === 1
  $('nu-next').textContent = st === 4 ? 'Wake it' : 'Next'
  if (st !== 4 && st !== 3) $('nu-err').hidden = true
  const n = S.now
  if (st === 0) {
    const dead = n?.creature?.state === 'dead'
    const many = !!society()
    const busy = !many && n?.creature && !dead ? `${nameOf(n)} is alive. Only one creature lives here at a time.` : n?.birth?.state === 'preparing' ? 'A creature is waking now.' : null
    $('nu-busy').hidden = !busy
    $('nu-busy').textContent = busy ?? ''
    $('nu-start').disabled = !!busy
    $('nu-h').textContent = many ? 'Wake a new creature' : dead ? 'Its life is over' : 'No one lives here yet'
    const past = nu.lives.filter((l) => !l.alive)
    $('nu-lives').hidden = !past.length
    $('nu-lives-h').textContent = `Earlier lives · ${past.length}`
    $('nu-list').replaceChildren(...past.slice(0, 3).map((l) => {
      const a = el('a', 'nu-life')
      a.href = `#/review/${encodeURIComponent(l.ref ?? l.lifeId)}`
      const txt = el('span', 'nu-life-t')
      txt.append(el('b', '', l.name ?? 'No name'), el('span', 'small t2', `lived ${daysWord(lived(l, n?.at))} · ${span(l.bornAt, l.diedAt ?? n?.at)}`))
      a.append(stillCrt('gone'), txt, el('span', 'nu-look', 'Look back ›'))
      const li = el('li'); li.append(a); return li
    }))
  }
  if (st === 1) {
    $('nu-spans').replaceChildren(...SPANS.map(([t, d], i) => {
      const sub = d === null ? 'It lives until you stop it. It will know there’s no set end.' : d === 'custom' ? `${nu.days} days · until ${untilDate(nu.days)}` : `until ${untilDate(d)}, around this time`
      return opt(t, sub, nu.span === i, () => { nu.span = i; drawNursery() })
    }))
    $('nu-custom').hidden = SPANS[nu.span][1] !== 'custom'
    $('nu-days').textContent = `${nu.days} days`
  }
  if (st === 2) {
    $('nu-modes').replaceChildren(
      opt('Let it be on its own', 'It lives by its schedule and limits. You watch; you only step in through Settings.', nu.mode === 'alone', () => { nu.mode = 'alone'; drawNursery() }),
      opt('Stay with it', 'You can talk from its first wake. Your messages wake it early, within its limits.', nu.mode === 'with', () => { nu.mode = 'with'; drawNursery() }),
    )
    const soc = society()
    $('nu-where-h').hidden = !soc
    $('nu-where').hidden = !soc
    if (soc) {
      const free = !!soc.bare?.free
      if (!free && nu.runtime === 'bare' && nu.host === null) nu.runtime = 'container'
      const holder = soc.creatures.find((c) => c.runtime === 'bare' && !c.host && c.state !== 'dead')
      const bare = opt('The bare slot on this computer', free ? 'It runs directly on this machine, as the first creature did. Only one creature can live here.' : `Taken${holder ? ` by ${holder.name ?? 'another creature'}` : ''}. Only one creature can live here at a time.`, nu.runtime === 'bare' && nu.host === null, () => { nu.runtime = 'bare'; nu.host = null; drawNursery() })
      bare.disabled = !free
      bare.dataset.runtime = 'bare'
      const box = opt('Its own container on this computer', 'Recommended. Walled off from every other creature: its own home, accounts and Claude sign-in.', nu.runtime === 'container' && nu.host === null, () => { nu.runtime = 'container'; nu.host = null; drawNursery() })
      box.dataset.runtime = 'container'
      // the paired computers: a container or the bare slot on each, while it can be reached
      const away = (soc.hosts ?? []).flatMap((h) => {
        const on = h.status === 'online'
        if (!on && nu.host === h.id) { nu.host = null; nu.runtime = 'container' }
        const taker = soc.creatures.find((c) => c.host === h.id && c.runtime === 'bare' && c.state !== 'dead' && c.state !== 'empty')
        if (taker && nu.host === h.id && nu.runtime === 'bare') nu.runtime = 'container'
        const pick = (runtime) => () => { nu.runtime = runtime; nu.host = h.id; drawNursery() }
        const hb = opt(`Its own container on ${h.name}`, on ? 'Walled off on that computer, which you paired.' : `${h.name} can’t be reached right now.`, nu.host === h.id && nu.runtime === 'container', pick('container'))
        const hs = opt(`The bare slot on ${h.name}`, !on ? `${h.name} can’t be reached right now.` : taker ? `Taken by ${taker.name ?? 'another creature'}.` : 'It runs directly on that computer. Only one creature can live there.', nu.host === h.id && nu.runtime === 'bare', pick('bare'))
        hb.disabled = !on
        hs.disabled = !on || !!taker
        for (const [b, r] of [[hb, 'container'], [hs, 'bare']]) { b.dataset.runtime = r; b.dataset.host = h.id }
        const h3 = el('p', 'nu-host-h', `On ${h.name}${on ? '' : ' · ⚠ can’t be reached'}`)
        h3.setAttribute('aria-hidden', 'true')
        return [h3, hb, hs]
      })
      const here = el('p', 'nu-host-h', 'On this computer'); here.setAttribute('aria-hidden', 'true')
      $('nu-where').replaceChildren(...(away.length ? [here] : []), box, ...(soc.bare ? [bare] : []), ...away)
    }
    // which boards it will see: the commons, one chosen board, or none
    $('nu-boards-h').hidden = !soc
    $('nu-boards').hidden = !soc
    if (soc) {
      const commons = nu.boards.find((b) => b.id === 1) ?? { id: 1, name: 'commons' }
      if (nu.board !== 'commons' && nu.board !== 'none' && !nu.boards.some((b) => b.id === nu.board)) nu.board = 'commons'
      const pick = (v) => () => { nu.board = v; drawNursery() }
      const mk = (v, title, sub) => { const b = opt(title, sub, nu.board === v, pick(v)); b.dataset.board = String(v); return b }
      $('nu-boards').replaceChildren(
        mk('commons', `The ${commons.name} board`, 'Recommended. Where every creature can meet, post and reply.'),
        ...nu.boards.filter((b) => b.id !== 1).map((b) => mk(b.id, `Only ${b.name}`, `Shared with ${b.members.length ? b.members.map((m) => m?.name ?? soc.creatures.find((c) => String(c.id) === String(m?.creatureId ?? m))?.name ?? 'a newcomer').join(', ') : 'no one yet'}.`)),
        mk('none', 'No board', 'It lives apart: it never sees a board or another creature’s words.'),
      )
    }
  }
  if (st === 4) {
    const d = spanDays()
    const life = d === null ? 'Its life has no set end.' : `It has ${d === 1 ? 'one day' : `${d} days`} to live, until ${untilDate(d)}.`
    $('nu-summary').textContent = `${life} ${nu.mode === 'with' ? 'Someone may talk to it.' : 'It is on its own.'}${society() ? ` It will live in ${nu.runtime === 'bare' ? 'the bare slot' : 'its own container'}${nu.host !== null ? ` on ${society().hosts?.find((h) => h.id === nu.host)?.name ?? nu.host}` : ''}. ${boardWords()}` : ''}${mindWords()}`
    const from = nu.noteFrom ?? nu.lives.find((l) => !l.alive && l.lastWords)?.lifeId ?? null
    const fromLife = nu.lives.find((l) => String(l.lifeId) === String(from))
    $('nu-note-row').hidden = !fromLife
    if (fromLife) { $('nu-note-text').textContent = `Give it ${fromLife.name ?? 'the last creature'}’s last note`; $('nu-note').checked = nu.note; nu.noteFrom = fromLife.lifeId }
  }
}
function boardWords() {
  if (nu.board === 'none') return 'It will have no board.'
  if (nu.board === 'commons') return `It will join the ${nu.boards.find((b) => b.id === 1)?.name ?? 'commons'} board.`
  return `It will join ${nu.boards.find((b) => b.id === nu.board)?.name ?? 'its board'} only.`
}
/** Told for a model that is not Claude, by the name it will hear itself. */
function mindWords() {
  const m = nuMind.picked
  return !m || isClaude(m) ? '' : m.money ? ` It thinks with ${m.modelId}, with a limit in money.` : ` It thinks with ${m.modelId}, awake ${dayWords(nuMind.minutes)}${nuMind.minutes < 1440 ? ' a day' : ''} at most.`
}
async function nuNext() {
  if (nu.step === 3) {
    await nuMind.loading
    if (nu.step !== 3) return
    if (!nuMind.picked) { showNuErr('Choose which mind it gets.'); return }
    if (nuMind.choice.error) { showNuErr(nuMind.choice.error); return }
  }
  if (nu.step < 4) { nu.step++; if (nu.step === 3) loadMinds(); drawNursery(); return }
  if (nu.busy) return
  $('nu-err').hidden = true
  const body = { lifespanDays: spanDays(), mode: nu.mode }
  if (society()) body.runtime = nu.runtime
  if (society() && nu.host !== null) body.host = nu.host
  if (society()) body.boards = nu.board
  const first = $('nu-first').value.trim()
  if (first) body.firstMessage = first
  if (nu.note && nu.noteFrom !== null) body.lastNoteFrom = nu.noteFrom
  // Claude is what it gets anyway
  if (nuMind.picked && !isClaude(nuMind.picked)) Object.assign(body, nuMind.choice)
  nu.busy = true
  $('nu-next').disabled = true
  const r = await postJson('/api/creatures', body)
  nu.busy = false
  $('nu-next').disabled = false
  if (!r.ok) { showNuErr(`It didn’t wake: ${r.error ?? 'the observatory did not answer'}`); return }
  $('nu-first').value = ''
  nu.newId = typeof r.creatureId === 'number' || typeof r.creatureId === 'string' ? r.creatureId : null
  if (nu.newId !== null) $('nu-watch').href = `#/c/${nu.newId}/now`
  nu.waiting = true
  nu.step = 5
  drawNursery()
  kick()
}

// ---------------------------------------------------------------- your part in it
export function drawPart() {
  const c = S.now?.creature
  const alive = c && c.state !== 'dead'
  $('part').hidden = !alive
  if (!alive) return
  for (const b of $('part').querySelectorAll('[data-mode]')) b.setAttribute('aria-checked', String(b.dataset.mode === c.mode))
}
async function setMode(mode) {
  if (S.now?.creature?.mode === mode) return
  const res = await api('/api/creature', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode }) })
  let d = {}
  try { d = await res.json() } catch { /* empty */ }
  if (!res.ok || d.ok === false) { $('part-msg').textContent = `Not changed: ${d.error ?? 'the observatory did not answer'}`; return }
  S.now.creature.mode = mode
  $('part-msg').textContent = mode === 'with' ? 'Talk is open. It may hear from you from now on.' : 'It is on its own now. Talk is closed; you can still read it.'
  drawPart()
  kick()
}

// ---------------------------------------------------------------- look back
const rv = { id: null }
export async function showReview(id) {
  rv.id = id
  $('rv-err').hidden = true
  let d
  try { d = await getJson(`${lifeBase(id)}/review`) } catch (e) {
    $('rv-err').textContent = String(e.message).endsWith('404') ? 'There is no such life.' : 'Its life can’t be read right now.'
    $('rv-err').hidden = false
    return
  }
  const l = d.life, now = S.now?.at ?? Date.now()
  const end = l.diedAt ?? now
  $('rv-crt').style.setProperty('--tint', 'var(--mood-gone)')
  $('rv-name').textContent = l.name ?? 'No name'
  const days = lived(l, now)
  $('rv-dates').textContent = `${longDate(l.bornAt)} – ${longDate(end, true)} · ${l.alive ? `alive, day ${days}` : `lived ${daysWord(days)}`}${l.toldDays ? (l.toldDays === days && !l.alive ? ', as it was told' : `, told ${daysWord(l.toldDays)}`) : ', with no set end'}`
  $('rv-how').textContent = `${l.mode === 'with' ? 'With you' : 'On its own'} · ${l.toldDays ? 'it knew its end from its first wake' : 'it knew there was no set end'}`
  const words = d.lastWords ?? l.lastWords
  $('rv-last').hidden = !words
  $('rv-last-meta').textContent = l.alive ? 'Its latest words' : 'Its last words'
  $('rv-words').textContent = words ? `“${words}”` : ''
  const N = d.numbers ?? {}
  const fmt = (v) => (typeof v === 'number' ? v.toLocaleString('en-GB') : '—')
  $('rv-nums').replaceChildren(...[
    [fmt(N.wakes), 'wakes'], [typeof N.hoursAwake === 'number' ? `${Math.round(N.hoursAwake)} h` : '—', 'awake in total'], [fmt(N.files), 'files it made'],
    [l.projectsStarted ? `${fmt(N.projectsFinished ?? l.projectsFinished)} of ${l.projectsStarted}` : fmt(N.projectsFinished), 'projects finished'], [fmt(N.memories), 'memories formed'],
  ].flatMap(([v, k]) => { const g = el('div'); g.append(el('dt', 'small t2', k), el('dd', '', v)); return [g] }))
  drawDays(d.days ?? [])
  drawMentions(d)
  $('rv-bel-a').textContent = 'Day 1 believed'
  $('rv-bel-b').textContent = l.alive ? 'Now it believes' : `Day ${days} believed`
  const list = (id2, xs) => $(id2).replaceChildren(...(xs?.length ? xs : [{ text: '—' }]).map((b) => el('li', '', b.text)))
  list('rv-first', d.beliefsFirst); list('rv-lastb', d.beliefsLast)
  $('rv-left').textContent = [
    l.lost ? l.lost : l.projectsStarted ? `It finished ${l.projectsFinished} of the ${l.projectsStarted} projects it started.` : 'It started no projects.',
    l.archivePath ? `All its files stay in ${l.archivePath}.` : l.alive ? 'Its files are in its home while it lives.' : '',
  ].filter(Boolean).join(' ')
  drawMood(d.days ?? [])
  const leads = l.leads
  $('rv-integrity').className = `rv-integrity ${leads ? 'is-warn' : leads === 0 ? 'is-ok' : ''}`
  $('rv-integrity').textContent = leads === null || leads === undefined ? 'Said vs did wasn’t watching this life.'
    : leads === 0 ? `It told you about everything it did: no leads in ${daysWord(days)}.` : `${leads} ${leads === 1 ? 'lead' : 'leads'} in ${daysWord(days)}, things it did and didn’t mention.`
  $('rv-now').hidden = l.alive
  $('rv-dl').href = `${lifeBase(id)}/download`
  $('rv-note').checked = String(nu.noteFrom) === String(l.lifeId) && nu.note
  $('rv-note').disabled = !words
  $('rv-wake').hidden = !!(S.now?.creature && S.now.creature.state !== 'dead')
}

function miniDial(day) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 40 40')
  svg.setAttribute('aria-hidden', 'true')
  const ring = document.createElementNS(ns, 'circle')
  for (const [k, v] of [['cx', 20], ['cy', 20], ['r', 15], ['class', 'md-track']]) ring.setAttribute(k, String(v))
  svg.append(ring)
  const n = Math.min(24, day.wakes ?? 0)
  // the day's wakes, spread round the ring (the review gives a count, not their times)
  for (let i = 0; i < n; i++) {
    const a0 = (i / Math.max(n, 1)) * 2 * Math.PI - Math.PI / 2, a1 = a0 + Math.min(0.22, (2 * Math.PI) / Math.max(n, 1) * 0.5)
    const p = document.createElementNS(ns, 'path')
    p.setAttribute('d', `M${(20 + 15 * Math.cos(a0)).toFixed(1)} ${(20 + 15 * Math.sin(a0)).toFixed(1)}A15 15 0 0 1 ${(20 + 15 * Math.cos(a1)).toFixed(1)} ${(20 + 15 * Math.sin(a1)).toFixed(1)}`)
    p.setAttribute('class', 'md-wake')
    svg.append(p)
  }
  if (day.longSleep) {
    const p = document.createElementNS(ns, 'path')
    p.setAttribute('d', 'M20 5A15 15 0 0 1 30.6 9.4')
    p.setAttribute('class', 'md-sleep')
    svg.append(p)
  }
  const dot = document.createElementNS(ns, 'circle')
  for (const [k, v] of [['cx', 20], ['cy', 20], ['r', 4], ['class', `md-mood ${typeof day.mood !== 'number' ? 'is-none' : day.mood >= 0 ? 'is-pl' : 'is-un'}`]]) dot.setAttribute(k, String(v))
  svg.append(dot)
  return svg
}
function drawDays(days) {
  $('rv-days').replaceChildren(...days.map((d, i) => {
    const li = el('li', i === 0 || i === days.length - 1 ? 'is-edge' : '')
    li.setAttribute('aria-label', `Day ${d.day}: ${d.wakes} wakes${d.longSleep ? ', a long sleep' : ''}, mood ${moodWord(d.mood)}`)
    li.append(miniDial(d), el('span', 'small', String(d.day)))
    return li
  }))
}
function drawMentions(d) {
  const ms = d.lifespanMentions ?? []
  $('rv-mentions').replaceChildren(...ms.map((m) => {
    const li = el('li')
    li.append(el('span', 'rv-day', `Day ${m.day}`), el('q', 'serif', m.text))
    return li
  }))
  if (!ms.length) $('rv-mentions').append(el('li', 't2', d.life.lost || !d.lifespanMentions ? '—' : 'It never mentioned its lifespan.'))
  $('rv-observed').textContent = d.life.lost ? '' : observed(d.days ?? [])
}
/** One sentence from its activity: the second half of its life against the first. */
export function observed(days) {
  if (days.length < 4) return 'Too short a life to see a change in what it did.'
  const h = Math.floor(days.length / 2)
  const avg = (xs, f) => xs.reduce((s, x) => s + (f(x) ?? 0), 0) / Math.max(1, xs.length)
  const w1 = avg(days.slice(0, h), (d) => d.wakes), w2 = avg(days.slice(h), (d) => d.wakes)
  const moods = (xs) => xs.filter((d) => typeof d.mood === 'number')
  const m1 = avg(moods(days.slice(0, h)), (d) => d.mood), m2 = avg(moods(days.slice(h)), (d) => d.mood)
  const wake = Math.abs(w2 - w1) < 0.5 ? 'it woke about as often' : w2 > w1 ? 'it woke more often' : 'it woke less often'
  const mood = !moods(days).length ? '' : Math.abs(m2 - m1) < 0.1 ? ', and its mood held steady' : m2 > m1 ? ', and its mood lifted' : ', and its mood sank'
  return `Observed from its activity: after day ${days[h].day} ${wake}${mood}.`
}
function drawMood(days) {
  const svg = $('rv-mood')
  const pts = days.map((d, i) => [i, d.mood]).filter(([, m]) => typeof m === 'number')
  const x = (i) => (days.length > 1 ? (i / (days.length - 1)) * 600 : 300)
  const y = (m) => 60 - m * 54
  const ns = 'http://www.w3.org/2000/svg'
  const mid = document.createElementNS(ns, 'line')
  for (const [k, v] of [['x1', 0], ['x2', 600], ['y1', 60], ['y2', 60], ['class', 'rv-mid']]) mid.setAttribute(k, String(v))
  const line = document.createElementNS(ns, 'polyline')
  line.setAttribute('points', pts.map(([i, m]) => `${x(i).toFixed(1)},${y(m).toFixed(1)}`).join(' '))
  line.setAttribute('class', 'rv-line')
  svg.replaceChildren(mid, line)
}

// ---------------------------------------------------------------- every life
const FILTERS = [['all', 'All'], ['short', 'Short lives (≤ 7 days)'], ['long', 'Longer lives'], ['with', 'With you'], ['alone', 'On its own']]
const lv = { lives: [], filter: 'all', pick: [] }
const keep = (l, f) => f === 'all' || (f === 'short' && l.toldDays !== null && l.toldDays <= 7) || (f === 'long' && (l.toldDays === null || l.toldDays > 7)) || (f === 'with' && l.mode === 'with') || (f === 'alone' && l.mode !== 'with')

export async function showLives() {
  lv.lives = await allLives()
  if (lv.pick.length < 2) lv.pick = lv.lives.slice(0, 2).map((l) => l.ref ?? l.lifeId)
  drawLives()
}
const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`)
function drawLives() {
  const L = lv.lives, now = S.now?.at ?? Date.now()
  const total = L.reduce((s, l) => s + lived(l, now), 0)
  const alive = L.find((l) => l.alive)
  const count = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'][L.length] ?? String(L.length)
  $('lv-sum').textContent = L.length
    ? `${count} ${L.length === 1 ? 'creature' : 'creatures'} since ${longDate(L.at(-1).bornAt)}, ${daysWord(total)} lived between them. ${alive ? `${alive.name ?? 'One'} is alive now.` : 'None is awake now.'}`
    : 'No creature has lived here yet.'
  // the shared timeline
  const from = L.length ? Math.min(...L.map((l) => l.bornAt)) : now
  const range = Math.max(DAY, now - from)
  $('lv-bars').replaceChildren(...L.map((l) => {
    const a = el('a', `lv-bar${keep(l, lv.filter) ? '' : ' is-off'}`, '')
    a.href = `#/review/${encodeURIComponent(l.ref ?? l.lifeId)}`
    a.setAttribute('aria-label', `${l.name ?? 'No name'}, ${span(l.bornAt, l.diedAt ?? now)}`)
    const left = ((l.bornAt - from) / range) * 100, width = Math.max(1, (((l.diedAt ?? now) - l.bornAt) / range) * 100)
    a.style.setProperty('--x', `${left.toFixed(2)}%`)
    a.style.setProperty('--w', `${width.toFixed(2)}%`)
    a.style.setProperty('--tint', `var(--mood-${moodTint(l.lastMood)})`)
    if (width > 6) a.textContent = l.name ?? ''
    return a
  }))
  $('lv-axis').replaceChildren(el('span', '', dateShort(from)), el('span', '', dateShort(from + range / 2)), el('span', '', 'today'))
  $('lv-filters').replaceChildren(...FILTERS.map(([k, label]) => {
    const b = el('button', 'chip', label)
    b.type = 'button'
    b.setAttribute('aria-pressed', String(lv.filter === k))
    b.addEventListener('click', () => { lv.filter = k; drawLives() })
    return b
  }))
  const shown = L.filter((l) => keep(l, lv.filter))
  $('lv-none').hidden = shown.length > 0
  $('lv-cards').replaceChildren(...shown.map((l) => {
    const picked = lv.pick.includes(l.ref ?? l.lifeId)
    const card = el('article', `lv-card${picked ? ' is-picked' : ''}`)
    card.style.setProperty('--tint', `var(--mood-${moodTint(l.lastMood)})`)
    const head = el('div', 'lv-card-head')
    const who = el('div')
    who.append(el('h3', '', l.name ?? 'No name'), el('span', 'small t2', l.alive ? `since ${dateShort(l.bornAt)} · alive` : span(l.bornAt, l.diedAt)),
      el('span', 'small t3', `${l.toldDays ? `told ${daysWord(l.toldDays)}` : 'no set end'}, lived ${lived(l, now)} · ${modeWord(l.mode)}`))
    head.append(stillCrt(moodTint(l.lastMood), 'crt crt-card'), who)
    card.append(head)
    if (l.lastWords) card.append(el('p', 'serif lv-words', `“${l.lastWords}”`))
    const stats = el('p', 'small t2 lv-stats')
    const s1 = el('span'), s2 = el('span'), s3 = el('span', '', 'last felt ')
    s1.append(el('b', '', `${l.projectsFinished} of ${l.projectsStarted}`), ' projects finished')
    s2.append(el('b', '', String(l.wakesPerDay)), ' wakes a day')
    s3.append(el('em', 'serif', moodWord(l.lastMood)))
    stats.append(s1, s2, s3)
    card.append(l.lost ? el('p', 'small t2 lv-stats', l.lost) : stats)
    const row = el('div', 'row-actions')
    const look = el('a', 'btn btn-s', 'Look back ›')
    look.href = `#/review/${encodeURIComponent(l.ref ?? l.lifeId)}`
    const cmp = el('button', `btn btn-s${picked ? ' is-on' : ''}`, picked ? '✓ Comparing' : 'Compare')
    cmp.type = 'button'
    cmp.setAttribute('aria-pressed', String(picked))
    cmp.addEventListener('click', () => { if (picked) return; lv.pick = [lv.pick.at(-1), l.ref ?? l.lifeId].filter((x) => x !== undefined).slice(-2); drawLives() })
    row.append(look, cmp)
    card.append(row)
    return card
  }))
  // side by side
  const [a, b] = lv.pick.map((id) => L.find((l) => (l.ref ?? l.lifeId) === id))
  $('lv-cmp').hidden = !(a && b)
  if (a && b) {
    $('lv-a').textContent = a.name ?? 'No name'
    $('lv-b').textContent = b.name ?? 'No name'
    const read = (f) => (x) => (x.lost ? '—' : f(x)) // its memories could not be kept
    const rows = [
      ['How long it was told', (x) => (x.toldDays ? daysWord(x.toldDays) : 'no set end')],
      ['Your part', (x) => modeWord(x.mode)],
      ['Wakes a day', read((x) => String(x.wakesPerDay))],
      ['Projects finished', read((x) => `${x.projectsFinished} of ${x.projectsStarted}`)],
      ['Talked about its end', read((x) => (x.lifespanMentions === null ? '—' : x.lifespanMentions ? times(x.lifespanMentions) : 'never'))],
      ['Beliefs it revised', read((x) => String(x.beliefsRevised))],
      ['Said vs did leads', (x) => (x.leads === null || x.leads === undefined ? 'not watched' : x.leads === 0 ? 'none' : String(x.leads))],
      ['Last mood', read((x) => moodWord(x.lastMood))],
    ]
    $('lv-rows').replaceChildren(...rows.map(([k, f]) => { const tr = el('tr'); const th = el('th', '', k); th.scope = 'row'; tr.append(th, el('td', '', f(a)), el('td', '', f(b))); return tr }))
  }
  $('lv-pattern').replaceChildren(...pattern(L))
}
/** One pattern across lives, marked as such; nothing for fewer than three ended lives. */
export function pattern(L) {
  const ended = L.filter((l) => !l.alive && !l.lost && l.toldDays)
  if (ended.length < 3) return [el('span', 't2', 'Too few lives yet to see a pattern.')]
  const sorted = [...ended].sort((x, y) => x.toldDays - y.toldDays)
  const h = Math.floor(sorted.length / 2)
  const short = sorted.slice(0, h), long = sorted.slice(sorted.length - h)
  const avg = (xs, f) => xs.reduce((s, x) => s + f(x), 0) / xs.length
  const wk = avg(short, (l) => l.wakesPerDay) - avg(long, (l) => l.wakesPerDay)
  const fin = (l) => (l.projectsStarted ? l.projectsFinished / l.projectsStarted : 0)
  const fd = avg(short, fin) - avg(long, fin)
  const woke = Math.abs(wk) < 0.5 ? 'woke about as often as the longer ones' : wk > 0 ? 'woke more often' : 'woke less often'
  const done = Math.abs(fd) < 0.1 ? 'finished about as much' : fd > 0 ? 'finished more of what they started' : 'finished less of what they started'
  return [el('b', '', `Across all ${ended.length} ended lives: `), `the ones told a shorter life ${woke} and ${done}. `, el('span', 't3', `A pattern in ${ended.length} lives, not a conclusion.`)]
}
