// What every page knows: who lives here and how they are. One poll for the whole app; pages listen with onHouse().
import { get } from './api.js'
import { clock, setZone } from './time.js'

export const house = {
  /** [{id, name, alive, awake, mode, state, lifeId, day, mood, host, body, on call ...}] as GET /api/creatures has them, with `body` from their evolution */
  creatures: [], hosts: [],
  /** copies in a test or an experiment: in no list of who lives here, but they have a name and a face */ copies: [],
  /** the creature whose pages are open; its /now in `now` */
  chosen: null, now: null,
  /** GET /api/needs: what waits for the person */ needs: null,
  /** GET /api/jobs, in short: how many came back and were not looked at */ freshJobs: 0,
  /** training or an experiment that waits for a decision */ labWaits: 0,
  loaded: false, offline: false,
}
const listeners = new Set()
export const onHouse = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
const tell = () => { for (const fn of listeners) fn(house) }

export const nameOf = (c) => c?.name ?? (c ? `Creature ${c.id}` : '')
export const byId = (id) => [...house.creatures, ...house.copies].find((c) => String(c.id) === String(id)) ?? null
export const chosen = () => byId(house.chosen) ?? house.creatures.find((c) => c.alive) ?? house.creatures[0] ?? null
export const living = () => house.creatures.filter((c) => c.alive)

/** When one that sleeps hears what is said to it: "at 15:03", or '' when nobody knows. */
export const hearsAt = (c) => (c?.nextWakeAt > Date.now() + 30_000 ? `at ${clock(c.nextWakeAt)}` : '')
/** How it is, in a word and a line. `now`: its /now, if there is one. */
export function stateOf(c, now = String(c?.id) === String(house.chosen) ? house.now : null) {
  if (!c) return { is: 'none', word: 'nobody' }
  if (c.birth?.state === 'preparing') return { is: 'waking', word: 'is being born' }
  if (c.birth?.state === 'failed') return { is: 'failed', word: 'could not be born' }
  if (!c.alive) return { is: 'ended', word: 'its life is over' }
  if (c.host && house.hosts.find((h) => h.id === c.host)?.status === 'unreachable') return { is: 'away', word: 'can’t be reached' }
  if (now?.pause || now?.paused || c.paused) return { is: 'paused', word: 'on pause' }
  if (c.awake) return { is: 'awake', word: 'awake' }
  return { is: 'asleep', word: now?.wake?.kind === 'sleep' ? 'in its long sleep' : 'rests' }
}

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
    house.needs = needs ?? house.needs
    house.freshJobs = (jobs?.fresh ?? 0) + (jobs?.waiting?.length ?? 0)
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
