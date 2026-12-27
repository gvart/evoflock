// What every page knows: who lives here and how they are. One poll for the whole app; pages listen with onHouse().
import { get } from './api.js'
import { elsewhere, myClock, myTime, setZone } from './time.js'

export const house = {
  /** [{id, name, alive, awake, mode, state, lifeId, day, mood, host, body, on call ...}] as GET /api/creatures has them, with `body` from their evolution */
  creatures: [], hosts: [],
  /** copies in a test or an experiment: in no list of who lives here, but they have a name and a face */ copies: [],
  /** the creature whose pages are open; its /now in `now` */
  chosen: null, now: null,
  /** GET /api/needs: what waits for the person */ needs: null,
  /** GET /api/jobs, in short: how many results were not looked at. What waits for an answer is in the Inbox */ freshJobs: 0,
  /** training or an experiment that waits for a decision */ labWaits: 0,
  /** GET /api/setup */ setup: null,
  /** the address of an agent on evoflock.com that was opened before the welcome was finished */ meant: null,
  loaded: false, offline: false, /** the list of who lives here was read at least once */ known: false,
}
const listeners = new Set()
export const onHouse = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
const tell = () => { for (const fn of listeners) fn(house) }

export const nameOf = (c) => c?.name ?? (c ? `Agent ${c.id}` : '')
export const byId = (id) => [...house.creatures, ...house.copies].find((c) => String(c.id) === String(id)) ?? null
export const chosen = () => byId(house.chosen) ?? house.creatures.find((c) => c.alive) ?? house.creatures[0] ?? null
/** Somebody lives here, is being born, or did live here. A place where the birth failed is in the list too. */
const settled = (c) => c.alive || c.host || (c.lifeId ?? null) !== null || c.birth?.state === 'preparing'
/** Nobody ever woke here, so the welcome is not over, also when its last press failed: no other page is of use until then.
 *  While the list could not be read, only a setup that was never finished says so. */
export const unset = () => (house.setup?.setupDone === false || house.known) && !house.creatures.some(settled)
export const living = () => house.creatures.filter((c) => c.alive)

/** Whether a word wakes it now, however long it wanted to rest. */
export const wakesFor = (c) => !!c?.alive && !c.awake && !c.holds && (c.reach ? c.reach.now : !!c.onCall)
/** When one that a word does not wake reads it: "at 07:00", or '' when nobody knows. On the owner's clock. */
export const hearsAt = (c) => { const t = c?.holds && c.reach?.now ? c.holds.until : c?.reach ? c.reach.until ?? (c.reach.why === 'alone' ? c.nextWakeAt : null) : c?.paused ? null : c?.nextWakeAt; return t > Date.now() + 30_000 ? myTime(t) : '' }
/** The hours in which a word of the owner reaches it, on the owner's clock, as a sentence; '' when they are not known. */
export function reachWords(c) {
  const r = c?.reach
  if (!c?.alive || !r) return ''
  if (r.why === 'alone') return 'It lives on its own, and reads what you write when it likes.'
  const l = [...r.times], whole = l.length === 1 && l[0].to - l[0].from >= 86_340_000
  if (whole) return r.onCall ? 'It is on call: you can reach it at any hour.' : 'You can reach it at any hour.'
  if (!l.length) return 'It sleeps all day, so what you write waits. You can wake it.'
  // the stretch it is in now goes on tomorrow at the same hour
  const a = l[0], z = l.at(-1)
  if (l.length > 1 && z.to - a.from >= 86_340_000) { l.shift(); l[l.length - 1] = { from: z.from, to: a.to } }
  const s = l.map((x) => `${myClock(x.from)} to ${myClock(x.to)}`)
  return `You can reach it from ${s.length > 1 ? `${s.slice(0, -1).join(', from ')} and from ${s.at(-1)}` : s[0]}${elsewhere() ? ', your time' : ''}.`
}
/** How it is, in a word and a line. `now`: its /now, if there is one. */
export function stateOf(c, now = String(c?.id) === String(house.chosen) ? house.now : null) {
  if (!c) return { is: 'none', word: 'nobody' }
  if (c.birth?.state === 'preparing') return { is: 'waking', word: 'is being born' }
  if (c.birth?.state === 'failed') return { is: 'failed', word: 'could not be born' }
  if (!c.alive) return { is: 'ended', word: 'its life is over' }
  if (c.host && house.hosts.find((h) => h.id === c.host)?.status === 'unreachable') return { is: 'away', word: 'can’t be reached' }
  if (now?.pause || now?.paused || c.paused) return { is: 'paused', word: 'on pause' }
  if (c.awake) return { is: 'awake', word: 'awake' }
  return { is: 'asleep', word: (now ? now.wake?.kind === 'sleep' : c.longSleep) ? 'in its long sleep' : 'rests' }
}

/** How many things wait in the Inbox. `needs.count` says of how many agents. */
export const waitsIn = (needs) => (needs?.creatures ?? []).reduce((n, r) => n + r.reasons.reduce((m, x) => m + (x.kind === 'asks' ? x.waits?.length ?? 0 : 1), 0), needs?.others?.length ?? 0)
const quiet = (p) => p.catch((err) => { if (err.status === 401) throw err; return null })
let running = null, again = false
/** Asks for everything now; pages call it after something was changed. */
export function refresh() {
  if (running) { again = true; return running }
  running = ask().finally(() => { running = null; if (again) { again = false; void refresh() } })
  return running
}
async function ask() {
  try {
    const list = await get('/creatures')
    const [bodies, needs, jobs, trials] = await Promise.all([quiet(get('/society/evolution')), quiet(get('/needs')), quiet(get('/jobs')), quiet(get('/trials'))])
    const body = new Map((bodies?.creatures ?? []).map((b) => [String(b.creatureId), b.evolution?.body ?? null]))
    house.hosts = list.hosts ?? []
    const all = list.creatures.map((c) => ({ ...c, body: body.get(String(c.id)) ?? null }))
    house.creatures = all.filter((c) => !c.copy); house.copies = all.filter((c) => c.copy)
    house.known = true
    house.needs = needs ?? house.needs
    house.freshJobs = (jobs?.jobs ?? []).filter((j) => j.run?.fresh && j.group !== 'needs').length
    house.labWaits = (trials?.runs ?? []).filter((r) => r.waits === true || r.state === 'waiting').length
    const c = chosen()
    if (c) {
      const now = await quiet(get(`/c/${c.id}/now`))
      // another one may have been chosen while this was asked
      if (String(chosen()?.id) === String(c.id)) { house.now = now ?? (String(house.chosen) === String(c.id) ? house.now : null); if (now) setZone(now.timeZone) }
    }
    house.offline = false
  } catch (err) {
    if (err.status === 401) return
    house.offline = true
  }
  house.loaded = true
  tell()
}
/** Opens another creature's pages. */
export function choose(id) {
  if (String(house.chosen) === String(id)) return
  house.chosen = id; house.now = null
  try { localStorage.setItem('creature', String(id)) } catch { /* private window */ }
  void refresh()
}
try { house.chosen = localStorage.getItem('creature') } catch { /* private window */ }

let timer = null
export const start = () => { stop(); timer = setInterval(() => { if (!document.hidden) void refresh() }, 5000); return refresh() }
export const stop = () => { clearInterval(timer); timer = null }
document.addEventListener('visibilitychange', () => { if (!document.hidden && timer) void refresh() })
