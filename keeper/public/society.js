// Many creatures: the switcher (rail on a wide screen, a strip on a phone) and All creatures, an overview of every one.
// A server with one creature sends no `society` in /api/now, and none of this shows.
import { $, el, getScope, clock, minOfDay, midnight, dur, pct, moodQuad, QUAD_WORDS, setCreature, MIN } from './util.js'
import { awakeToday, inForce, withEntry } from './models.js'
import { moneyOf } from './money.js'
import { S, computeState, asleepWord, arcsFor } from './app.js'
import { drawUnread } from './unread.js'

let last = null
/** The registry: {creatures: [{id, name, state, runtime, lifeId, awake, mood, ...}], bare: {free}}, or null with one creature. `bare` is null where
 *  the observatory runs in a container: it has no bare slot. */
export const society = () => last

/** Reads GET /api/creatures (a server with the life cycle only) and keeps it in plain terms. */
export async function loadSociety() {
  if (!last && (!S.now || !('setupDone' in S.now))) return last
  let d
  try { const res = await fetch('/api/creatures'); if (!res.ok) return last; d = await res.json() } catch { return last }
  if (!Array.isArray(d?.creatures)) return last
  const creatures = d.creatures.map((c) => ({ ...c, mood: typeof c.mood === 'string' ? { label: c.mood } : c.mood, state: c.birth?.state === 'preparing' ? 'waking' : c.state ? c.state : c.alive ? 'alive' : c.lifeId === null ? 'empty' : 'dead' }))
  const bare = creatures.find((c) => c.runtime === 'bare' && !c.host)
  const hosts = Array.isArray(d.hosts) ? d.hosts : []
  last = { creatures, hosts, bare: d.bareHost === false ? null : { free: !bare || (!bare.alive && !bare.birth) } }
  return last
}

/** The computer a creature lives on: null for this one. */
export const hostOf = (c) => (c?.host ? last?.hosts?.find((h) => h.id === c.host) ?? { id: c.host, name: c.host, status: 'unknown' } : null)
const isOff = (c) => hostOf(c)?.status === 'unreachable'
/** The host of the creature being watched, if it lives elsewhere. */
export const scopeHost = () => hostOf(last?.creatures.find((c) => c.id === getScope()))
/** The last /now seen of a creature this visit, if any. */
export const lastNowOf = (id) => nows.get(id) ?? null
function hostBadge(c) {
  const h = hostOf(c)
  if (!h) return null
  const b = el('span', 'host-badge', `on ${h.name}`)
  b.title = isOff(c) ? `On ${h.name}, which can’t be reached` : `On ${h.name}`
  return b
}
export const nameOf = (c) => (c?.name ? c.name : c ? `Creature ${c.id}` : '')
const STATE_WORDS = { waking: 'waking', alive: 'alive', dying: 'its last day', dead: 'its life is over', empty: 'no one yet' }
/** The words under a creature's name: what it is doing, as well as the registry knows. */
function stateWord(c, n) {
  if (n) {
    const st = computeState(n, c.id)
    if (st.body === 'dead') return 'its life is over'
    if (!n.creature && n.creature !== undefined) return 'no one yet'
    if (st.card === 'stopped') return 'stopped'
    return { awake: 'awake', asleep: asleepWord(n, c.id), longsleep: 'in its long sleep', paused: 'paused', firstday: 'brand new' }[st.body] ?? 'alive'
  }
  return c.awake ? 'awake' : STATE_WORDS[c.state] ?? c.state ?? ''
}
export function lookOf(c, n) {
  if (!n && isOff(c)) return { tint: 'unknown', asleep: true, faded: true } // a computer that can't be reached: grey, as stopped is
  if (n) {
    const st = computeState(n, c.id)
    if (st.card === 'stopped') return { tint: 'unknown', asleep: true, dim: true }
    const quad = moodQuad(n.mood) ?? 'unknown'
    return { awake: { tint: quad, awake: true }, asleep: { tint: quad, asleep: true }, longsleep: { tint: 'pleasant-calm', asleep: true }, paused: { tint: 'unpleasant-calm', asleep: true, faded: true }, firstday: { tint: 'pleasant-calm' }, dead: { tint: 'gone', asleep: true } }[st.body] ?? { tint: quad }
  }
  if (c.state === 'dead') return { tint: 'gone', asleep: true }
  if (c.state === 'empty') return { tint: 'unknown', dim: true }
  return { tint: c.mood ? moodQuad(c.mood) ?? 'pleasant-calm' : 'pleasant-calm', awake: !!c.awake, asleep: !c.awake }
}
export function crt(size, look) {
  const s = el('span', `crt ${size}`)
  s.setAttribute('aria-hidden', 'true')
  const b = el('span', 'crt-body')
  b.append(el('span', 'eye l'), el('span', 'eye r'), el('span', 'shut l'), el('span', 'shut r'))
  s.append(b)
  setCreature(s, look)
  return s
}

const nows = new Map() // the latest /api/c/:id/now of each creature, for the overview and the switcher
const hrefOf = (id, place) => `#/c/${id}/${['all', 'society', 'lives', 'review', 'nursery', 'setup'].includes(place) ? 'now' : place}`

/** Draws the switcher. `id` is the creature watched, or null on a page for all of them. */
export function drawSwitcher(id = getScope(), place = 'now') {
  const soc = society()
  $('switcher').hidden = !soc
  $('sw-top').hidden = !soc
  document.body.classList.toggle('is-society', !!soc)
  for (const a of document.querySelectorAll('[data-society-only]')) a.hidden = !soc
  if (!soc) return
  if (S.now && id !== null) nows.set(id, Object.assign(S.now, S.mind ? { mind: S.mind } : {})) // kept for when another one is watched
  const items = (wide) => soc.creatures.map((c) => {
    const a = el('a', `sw-item${wide ? '' : ' sw-chip'}${isOff(c) ? ' is-off' : ''}`)
    a.href = hrefOf(c.id, place)
    a.dataset.creature = String(c.id)
    if (c.id === id) a.setAttribute('aria-current', 'true')
    const n = nows.get(c.id)
    const tx = el('span', 'sw-t')
    const badge = hostBadge(c)
    const sub = el('span', 'sw-s')
    // the rail has room for one short line: the state, then where it lives; the time is in the label and on Now
    const word = wide ? stateWord(c, n).replace(/ · wakes .*$/, '') : stateWord(c, n)
    if (isOff(c)) sub.append(el('span', 'warn-t', '⚠\u00a0unreachable'))
    else { sub.append(word); if (badge) sub.append(' · ', badge) }
    tx.append(el('b', '', nameOf(c)), sub)
    a.append(crt('crt-mini', lookOf(c, n)), tx)
    a.setAttribute('aria-label', `${nameOf(c)}${badge ? ` on ${hostOf(c).name}` : ''}, ${isOff(c) ? 'can’t be reached, ' : ''}${stateWord(c, n)}`)
    return a
  })
  $('sw-list').replaceChildren(...items(true).map((a) => { const li = el('li'); li.append(a); return li }))
  const all = el('a', 'sw-chip sw-allchip', 'All')
  all.href = '#/all'
  if (place === 'all') all.setAttribute('aria-current', 'true')
  $('sw-top').replaceChildren(all, ...items(false))
  $('sw-all').toggleAttribute('aria-current', place === 'all')
  if (place === 'all') $('sw-all').setAttribute('aria-current', 'page')
  drawUnread()
}

async function nowOf(id) {
  const res = await fetch(`/api/c/${id}/now`)
  if (!res.ok) throw new Error(String(res.status))
  const n = await res.json()
  try { n.mind = await withEntry(await (await fetch(`/api/c/${id}/creature/model`)).json()) } catch { /* its card says nothing about it */ }
  return n
}

/** All creatures: a card each, then one 24-hour lane per creature, so their days line up. */
/** Reads each reachable creature's /now once, so every mini creature wears its own mood from the start. */
let warmed = null
export function warmNows() {
  const soc = society()
  if (!soc) return Promise.resolve()
  warmed ??= Promise.all(soc.creatures.filter((c) => !isOff(c) && !nows.has(c.id)).map(async (c) => { try { nows.set(c.id, await nowOf(c.id)) } catch { /* its registry entry stands in */ } }))
  return warmed
}
export async function showAll() {
  const soc = society()
  if (!soc) return
  draw()
  await Promise.all(soc.creatures.filter((c) => !isOff(c)).map(async (c) => { try { nows.set(c.id, await nowOf(c.id)) } catch { /* shown as unknown */ } }))
  draw()
  drawSwitcher(null, 'all')
}

function draw() {
  const soc = society()
  const t = S.now?.at ?? Date.now()
  const alive = soc.creatures.filter((c) => c.state !== 'dead' && c.state !== 'empty')
  const awake = soc.creatures.filter((c) => { const n = nows.get(c.id); const st = n && computeState(n, c.id); return n ? st.body === 'awake' && st.card !== 'stopped' : c.awake })
  $('all-sum').textContent = `${alive.length === 1 ? 'One creature lives' : `${alive.length} creatures live`} here${awake.length ? `; ${awake.length === 1 ? `${nameOf(awake[0])} is` : `${awake.length} are`} awake now` : '; all asleep right now'}.`
  $('all-cards').replaceChildren(...soc.creatures.map((c) => {
    const n = nows.get(c.id)
    const a = el('a', `all-card card${c.state === 'dead' ? ' is-dead' : ''}${isOff(c) ? ' is-off' : ''}`)
    a.href = `#/c/${c.id}/now`
    a.dataset.creature = String(c.id)
    const head = el('div', 'ac-head')
    const tx = el('div')
    const h2 = el('h2', 'ac-name', nameOf(c))
    const badge = hostBadge(c)
    if (badge) h2.append(' ', badge)
    tx.append(h2, el('p', 'ac-state', isOff(c) ? `⚠ Can’t reach ${hostOf(c).name} — showing what it last said` : stateWord(c, n)))
    head.append(crt('crt-card', lookOf(c, n)), tx)
    a.append(head)
    const cr = n?.creature ?? c
    const facts = el('dl', 'ac-facts')
    const fact = (k, v) => { if (v === null || v === undefined || v === '') return; facts.append(el('dt', '', k), el('dd', '', v)) }
    fact('Life', cr.day ? `Day ${cr.day}${cr.lifespanDays ? ` of ${cr.lifespanDays}` : ''}` : null)
    const quad = moodQuad(n?.mood ?? c.mood)
    fact('Mood', (n?.mood ?? c.mood)?.label ? `${(n?.mood ?? c.mood).label}${quad ? `, ${QUAD_WORDS[quad]}` : ''}` : null)
    fact('Thinks with', inForce(n?.mind)?.model.name)
    const aw = awakeToday(n?.mind, n?.energy)
    const mo = moneyOf(n?.mind, c.id)
    if (mo) fact('Spent today', mo.today)
    else if (aw) fact('Awake today', aw.text)
    else if (n?.energy) fact('Energy', `${pct(n.energy.ownWeek ?? 0)} of the week used`)
    fact('Lives in', `${c.runtime === 'bare' ? 'the bare slot' : c.runtime === 'container' ? 'its own container' : 'its home'}${hostOf(c) ? ` on ${hostOf(c).name}` : ''}`)
    a.append(facts)
    const words = cr.lastWords ?? c.lastWords ?? n?.voice?.text ?? null
    if (words) a.append(el('q', 'ac-words', words))
    return a
  }))
  // one lane each: today, midnight to midnight
  const from = midnight(t)
  $('all-lanes').replaceChildren(...soc.creatures.map((c) => {
    const n = nows.get(c.id)
    const li = el('li')
    li.append(el('span', 'lane-name', nameOf(c)))
    const lane = el('div', 'lane')
    const { wakes, sleeps } = arcsFor(n?.day ?? [], from, t)
    for (const s of [...sleeps.map((x) => [x, 'is-sleep']), ...wakes.map((x) => [x, ''])]) {
      const [a, cls] = s
      const i = el('i', cls)
      i.style.setProperty('left', `${(a.a / 1440) * 100}%`)
      i.style.setProperty('width', `${(Math.max(a.b - a.a, 6) / 1440) * 100}%`)
      i.title = `${clock(from + a.a * MIN)}, ${dur((a.b - a.a) * MIN)}`
      lane.append(i)
    }
    const now = el('span', 'lane-now'); now.style.setProperty('left', `${(minOfDay(t) / 1440) * 100}%`); lane.append(now)
    li.append(lane)
    return li
  }))
}
