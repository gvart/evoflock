// What every page knows: who lives here and how they are. One poll for the whole app; pages listen with onHouse().
import { get } from './api.js'
import { elsewhere, myClock, myTime, setZone } from './time.js'

const kept = () => { try { const m = localStorage.getItem('meant'); return m && /^#\/(?:agent|pair)\/@/.test(m) ? m : null } catch { return null } }
export const house = {
  /** [{id, name, alive, awake, mode, state, lifeId, day, mood, host, body, on call ...}] as GET /api/creatures has them, with `body` from their evolution */
  creatures: [], hosts: [], /** the computer of this house: {name, warmth, feels} */ here: null,
  /** copies in a test or an experiment: in no list of who lives here, but they have a name and a face */ copies: [],
  /** the creature whose pages are open; its /now in `now` */
  chosen: null, now: null,
  /** GET /api/needs: what waits for the person */ needs: null,
  /** GET /api/jobs, in short: how many results were not looked at. What waits for an answer is in Talk */ freshJobs: 0,
  /** training or an experiment that waits for a decision */ labWaits: 0,
  /** the agents that were written here and not woken, the newest first: `drafts` of GET /api/drafts */ drafts: [],
  /** what this person has on evoflock.com (lib/published.js) */ shared: [],
  /** GET /api/training: the drafts that agents train; null: this house is older than that */ training: null,
  /** GET /api/home: who looks after it, and whether that was asked; null: not known, or this house is older than that */ home: null,
  /** GET /api/team-projects, newest first, and what waits in them; null: not known yet */ projects: null, projectWaits: [],
  /** GET /api/whiteboards, those that are open; null: not known yet */ boards: null, /** GET /api/jobs */ jobs: [],
  /** GET /api/setup */ setup: null,
  /** the address of an agent on evoflock.com that was opened before the welcome was finished */ meant: kept(),
  loaded: false, offline: false, /** the list of who lives here was read at least once */ known: false,
}
const listeners = new Set()
/** Keeps what was opened, or forgets it. */
export function mean(hash) { house.meant = hash; try { if (hash) localStorage.setItem('meant', hash); else localStorage.removeItem('meant') } catch { /* private window: as long as this page */ } }
export const onHouse = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
const tell = () => { for (const fn of listeners) fn(house) }
/** Takes the drafts from what the house has just said. */
export function takeDrafts(r) { const l = r?.drafts ?? []; if (JSON.stringify(l) !== JSON.stringify(house.drafts)) { house.drafts = l; tell() } }
export function takeShared(l) { if (JSON.stringify(l) !== JSON.stringify(house.shared)) { house.shared = l; tell() } }
const named = (s) => s.trim().toLowerCase()
/** Who lives here under this name, or was woken from a draft of this name and then called otherwise. */
export const livesAs = (name) => living().find((c) => named(nameOf(c)) === named(name)) ?? living().find((c) => c.draft && named(c.draft) === named(name)) ?? null
/** Those of them that nobody here was woken from, or has the name of. */
export const untried = () => { const l = new Set(living().flatMap((c) => [nameOf(c), c.draft ?? nameOf(c)]).map(named)); return house.drafts.filter((d) => !l.has(named(d.name))) }
/** Asks for them. Looking into the homes of the agents takes a moment, so no page waits for it; an older house has no such list. */
export const askTraining = () => get('/training').then(takeTraining, () => {})
/** Asks who looks after the home. An older house knows nothing of it, and nobody is asked there. */
export const askHome = () => get('/home').then(({ creature, later }) => { house.home = { creature, later }; tell() }, () => {})
/** Takes the projects and whiteboards from what the house has just said: the menu and the head of each place show them. */
/** An older house may not say yet who is in a project and where they talk: such a one is no place. */
export function takeProjects(v) { if (!v?.projects) return; const r = { projects: v.projects.filter((p) => p.team && (p.room ?? null) !== null), waiting: v.waiting }, same = JSON.stringify([r.projects, r.waiting ?? []]) === JSON.stringify([house.projects, house.projectWaits]); if (!same) { house.projects = r.projects; house.projectWaits = r.waiting ?? []; tell() } }
export function takeBoards(r) { if (!r?.whiteboards) return; const l = r.whiteboards.filter((b) => !b.closed); if (JSON.stringify(l) !== JSON.stringify(house.boards)) { house.boards = l; tell() } }
/** Asks for both. They change seldom, so this is asked now and then, and a page that knows more says so. */
/** One after the other: the house may be a small computer. */
export async function askPlaces() { await get('/team-projects').then(takeProjects, () => {}); await get('/whiteboards').then(takeBoards, () => {}) }
export const askDrafts = () => Promise.all([get('/drafts').then(takeDrafts, () => {}), askTraining()])
/** Takes what is trained from what the house has just said. */
export function takeTraining(r) { if (JSON.stringify(r) !== JSON.stringify(house.training)) { house.training = r; tell() } }

/** One that chose no name yet goes by its role. */
export const nameOf = (c) => c?.name ?? c?.role ?? (c ? `Agent ${c.id}` : '')
export const byId = (id) => [...house.creatures, ...house.copies].find((c) => String(c.id) === String(id)) ?? null
export const chosen = () => byId(house.chosen) ?? house.creatures.find((c) => c.alive) ?? house.creatures[0] ?? null
/** Somebody lives here, is being born, or did live here. A place where the birth failed is in the list too. */
const settled = (c) => c.alive || c.host || (c.lifeId ?? null) !== null || c.birth?.state === 'preparing'
/** Its birth failed, and nobody lived in its place before: it has no page but the one that says so. */
export const unborn = (c) => !!c && !c.alive && !c.host && c.birth?.state === 'failed' && (c.lifeId ?? null) === null
/** Nobody ever woke here, so the welcome is not over, also when its last press failed: no other page is of use until then.
 *  While the list could not be read, only a setup that was never finished says so. */
export const unset = () => (house.setup?.setupDone === false || house.known) && !house.creatures.some(settled)
export const living = () => house.creatures.filter((c) => c.alive)
/** Whether it can be given work: it lives on the home's own computer, and not on its own. The server has the last word. */
export const takesJobs = (c) => !!c?.alive && !c.host && c.mode !== 'alone'

/** Whether a word wakes it now, however long it wanted to rest. */
export const wakesFor = (c) => !!c?.alive && !c.awake && !c.holds && (c.reach ? c.reach.now : !!c.onCall)
/** When one that a word does not wake reads it: "at 07:00", or '' when nobody knows. On the owner's clock. */
export const hearsAt = (c) => { const t = c?.holds && c.reach?.now ? c.holds.until : c?.reach ? c.reach.until ?? (c.reach.why === 'alone' ? c.nextWakeAt : null) : c?.paused ? null : c?.nextWakeAt; return t > Date.now() + 30_000 ? myTime(t) : '' }
/** The hours in which a word of the owner reaches it, on the owner's clock, as a sentence; '' when they are not known. */
export function reachWords(c) {
  const r = c?.reach
  if (!c?.alive || !r) return ''
  if (r.why === 'alone') return 'It lives on its own, and reads what you write when it likes.'
  if (r.why === 'task') return 'It comes when you give it a task, and reads what you write then.'
  const l = [...r.times], whole = l.length === 1 && l[0].to - l[0].from >= 86_340_000
  if (whole) return r.onCall ? 'It is on call: you can reach it at any hour.' : 'You can reach it at any hour.'
  if (!l.length) return 'It sleeps all day, so what you write waits. You can wake it.'
  // the stretch it is in now goes on tomorrow at the same hour
  const a = l[0], z = l.at(-1)
  if (l.length > 1 && z.to - a.from >= 86_340_000) { l.shift(); l[l.length - 1] = { from: z.from, to: a.to } }
  const s = l.map((x) => `${myClock(x.from)} to ${myClock(x.to)}`)
  return `You can reach it from ${s.length > 1 ? `${s.slice(0, -1).join(', from ')} and from ${s.at(-1)}` : s[0]}${elsewhere() ? ', your time' : ''}.`
}
/** Where it lives and what it may do there, as a sentence; '' when that is not known. */
export function livesWords(c) {
  if (!c?.alive || !c.runtime) return ''
  const on = (c.host ? house.hosts.find((h) => h.id === c.host)?.name : house.here?.name) ?? (c.host ? 'its computer' : 'this computer')
  if (c.runtime !== 'bare') return `It lives in a room of its own on ${on}, and can’t manage that computer.`
  return `It lives on ${on} itself${c.manages === true ? ' and may manage it' : c.manages === false ? ', but may not manage it' : ''}.`
}
/** Who it took over from, or who took over from it, in a sentence. */
export function handedWords(c) {
  const h = c?.handed, name = (id) => { const x = byId(id); return x?.alive ? nameOf(x) : 'one whose life is over' }
  if (!h) return ''
  return [h.from !== undefined ? `It took over from ${name(h.from)}${h.trouble ? `, but ${h.trouble} did not come along` : ''}.` : '', h.to !== undefined ? `It handed over to ${name(h.to)}.` : ''].filter(Boolean).join(' ')
}
/** The computers that are too hot now: {name, warmth}. */
export const tooHot = () => [house.here && { ...house.here, name: house.here.name ?? 'This computer' }, ...house.hosts.filter((h) => h.status === 'online').map((h) => ({ ...h.machine, name: h.name }))].filter((m) => m?.feels === 'hot')
/** One that comes for a task is here only for that; before that it gets ready once. */
const taskState = (c) => (!c.onTask.ready ? { is: c.awake ? 'awake' : 'asleep', word: 'gets ready' } : c.onTask.here ? { is: 'awake', word: 'here for a task' } : { is: 'called', word: 'comes when called' })
/** How it is, in a word and a line. `now`: its /now, if there is one. */
export function stateOf(c, now = String(c?.id) === String(house.chosen) ? house.now : null) {
  if (!c) return { is: 'none', word: 'nobody' }
  if (c.birth?.state === 'preparing') return { is: 'waking', word: 'is being born' }
  if (c.birth?.state === 'failed') return { is: 'failed', word: 'could not be born' }
  if (!c.alive) return { is: 'ended', word: 'its life is over' }
  if (c.host && house.hosts.find((h) => h.id === c.host)?.status === 'unreachable') return { is: 'away', word: 'can’t be reached' }
  if (c.onTask && !c.paused) return taskState(c)
  if (now?.pause || now?.paused || c.paused) return { is: 'paused', word: 'on pause' }
  if (c.awake) return { is: 'awake', word: 'awake' }
  if (c.reach?.why === 'stopped') return { is: 'asleep', word: 'does not run' }
  return { is: 'asleep', word: (now ? now.wake?.kind === 'sleep' : c.longSleep) ? 'in its long sleep' : 'rests' }
}

/** How many things wait for you. `needs.count` says of how many agents. */
export const waitsIn = (needs) => (needs?.creatures ?? []).reduce((n, r) => n + r.reasons.reduce((m, x) => m + (x.kind === 'asks' ? x.waits?.length ?? 0 : 1), 0), needs?.others?.length ?? 0)
/** The rows of the list that are about one agent; its cards stand in its conversation. */
export const needsOf = (id) => (house.needs?.creatures ?? []).filter((r) => String(r.id) === String(id))
/** Whether what it asked in Talk stands as a card now, so that it isn't there twice. */
export const isCard = (m) => !!m.asks?.open && needsOf(m.creature).some((r) => r.reasons.some((x) => x.waits?.some((w) => w.id === `k${m.id}`)))
const quiet = (p) => p.catch((err) => { if (err.status === 401) throw err; return null })

// ---- what is being answered: it leaves the list with the press, not when the server has made a new one
/** The list as the server said it last, and when that was asked for. */
let told = null, toldAt = 0
/** key -> when the server had done it; 0 while it is on its way. */
const left = new Map()
/** How one thing of the list is called on the pages: `w` and its id for what waits, or the kind of trouble and whose it is. */
export const keyOfWait = (w) => `w${w.id}`
export const keyOfReason = (r, id) => `${r.kind}-${r.what}-${id}`
function without(needs) {
  const stays = (key) => !left.has(key), others = needs.others.filter((w) => stays(keyOfWait(w)))
  const creatures = needs.creatures.flatMap((r) => {
    const reasons = r.reasons.flatMap((x) => {
      if (x.kind !== 'asks') return stays(keyOfReason(x, r.id)) ? [x] : []
      const waits = (x.waits ?? []).filter((w) => stays(keyOfWait(w)))
      return waits.length === (x.waits ?? []).length ? [x] : waits.length ? [{ ...x, waits, text: waits[0].text }] : []
    })
    return reasons.length ? [{ ...r, reasons, level: reasons[0].level, at: reasons[0].at }] : []
  })
  const counts = Object.fromEntries(Object.keys(needs.counts).map((k) => [k, creatures.filter((r) => r.reasons.some((x) => x.kind === k)).length]))
  return { ...needs, creatures, others, counts, count: creatures.length + others.length, yes: [...creatures.flatMap((r) => r.reasons.flatMap((x) => x.waits ?? [])), ...others].filter((w) => w.answer === 'yes').length }
}
const showNeeds = () => { house.needs = told && left.size ? without(told) : told }
/** Takes a list of the server; `asked`: when it was asked for (clock()). One from before the last is not taken. */
export function takeNeeds(needs, asked) {
  if (!needs || asked < toldAt) return
  // what is said only where somebody looks at the computer itself stands apart, so that no other page shows or counts it
  told = needs.machine?.some((m) => m.quiet) ? { ...needs, machine: needs.machine.filter((m) => !m.quiet), asked: needs.machine.filter((m) => m.quiet) } : needs; toldAt = asked
  // whoever asked after it was done was told the truth about it: if it is in there, it needs you again
  for (const [key, done] of left) if (done && done <= asked) left.delete(key)
  showNeeds()
}
export const clock = () => performance.now()
/** Takes one thing off the list while its answer is on the way. Then done(), or back() when the server refused. */
export function leave(key) {
  const end = (fn) => () => { fn(); showNeeds(); tell() }
  end(() => left.set(key, 0))()
  return { done: end(() => left.set(key, clock())), back: end(() => left.delete(key)) }
}

let running = null, next = null, rest = 0 // a house that is slow to answer is asked less often
/** Asks for everything now; pages call it after something was changed. What is being asked already may be from before that
 *  change: whoever waits then waits for the one after it. Who lives here is asked at once all the same. */
export function refresh() {
  if (running) { void askCreatures().catch(() => {}); return next ??= running.then(() => { next = null; return refresh() }) }
  const began = performance.now()
  running = ask().finally(() => { running = null; const at = performance.now(); rest = at + 3 * (at - began) })
  return running
}
/** Takes who lives here. `body`: how each looks, as far as it was asked. */
function takeCreatures(list, body) {
  house.hosts = list.hosts ?? []; house.here = list.here ?? null
  const all = list.creatures.map((c) => ({ ...c, body: body(String(c.id)) ?? null }))
  house.creatures = all.filter((c) => !c.copy); house.copies = all.filter((c) => c.copy)
}
/** Who lives here and who did: another list than the last one is shown at once, whatever else is still being asked. */
const whoIn = (l) => l.map((c) => `${c.id}${c.alive ? '' : '-'}`).sort().join()
let asks = 0, newest = { ask: 0, list: null } // an answer that comes late never replaces that to a later question
async function askCreatures() {
  const mine = ++asks, list = await get('/creatures'), had = [...house.creatures, ...house.copies]
  if (mine < newest.ask) return
  newest = { ask: mine, list }
  if (house.known && whoIn(list.creatures) !== whoIn(had)) { takeCreatures(list, (id) => had.find((c) => String(c.id) === id)?.body); tell() }
}
async function askNow() {
  const c = chosen()
  if (!c) return
  const now = await quiet(get(`/c/${c.id}/now`))
  // another one may have been chosen while this was asked
  if (String(chosen()?.id) === String(c.id)) { house.now = now ?? (String(house.chosen) === String(c.id) ? house.now : null); if (now) setZone(now.timeZone) }
}
async function ask() {
  try {
    const asked = clock(), [, bodies, needs, jobs, trials] = await Promise.all([askCreatures(), quiet(get('/society/evolution')), quiet(get('/needs')), quiet(get('/jobs')), quiet(get('/trials'))])
    const body = new Map((bodies?.creatures ?? []).map((b) => [String(b.creatureId), b.evolution?.body ?? null]))
    takeCreatures(newest.list, (id) => body.get(id))
    house.known = true
    takeNeeds(needs, asked)
    if (jobs?.jobs) house.jobs = jobs.jobs
    house.freshJobs = (jobs?.jobs ?? []).filter((j) => j.run?.fresh && j.group !== 'needs').length
    house.labWaits = (trials?.runs ?? []).filter((r) => r.waits === true || r.state === 'waiting').length
    await askNow()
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
  if (!house.known) return
  // of one that lives here only its own is asked: everything else is asked for every few seconds, and would hold up the page that
  // opens. One that is only being born, or whose life is over, may have changed altogether since
  const c = chosen()
  if (c?.alive && !c.birth) void askNow().then(tell, () => {}); else void refresh()
}
try { house.chosen = localStorage.getItem('creature') } catch { /* private window */ }

let timer = null
export const start = () => { stop(); timer = setInterval(() => { if (!document.hidden && !running && performance.now() >= rest) void refresh() }, 5000); return refresh() }
export const stop = () => { clearInterval(timer); timer = null }
document.addEventListener('visibilitychange', () => { if (!document.hidden && timer) void refresh() })
