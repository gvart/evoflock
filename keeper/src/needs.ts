import type { Federation } from './federation.ts'
import type { Alert } from './web.ts'
import type { AskView } from './connection-asks.ts'
import type { Always, Permit } from './permits.ts'
import type { PlanSpent } from './plan-use.ts'

/** What needs the person, over all creatures: one row for each that does, and only those. */

export type Kind = 'failed' | 'odd' | 'asks' | 'spends' | 'wrote'
/** The most urgent first. */
export const KINDS: readonly Kind[] = ['failed', 'odd', 'asks', 'spends', 'wrote']
/** One thing that waits for an answer. answer: how, at POST /api/needs/<id>: yes: {yes, why}; words: {text}; done: {done, text}; look: not there, only
 *  where `see` leads. */
export type Wait = { id: string; from: 'call' | 'role' | 'project' | 'job' | 'training' | 'body' | 'whiteboard' | 'talk' | 'temp' | 'files' | 'start'; /** which of its kind */ what: string; /** 0: nobody lives who could stand for it */ creature: number; at: number; text: string
  answer: 'yes' | 'words' | 'done' | 'look'; /** to choose from; other words are an answer too */ options: string[]; /** the file that goes with each of them, where there is one */ files?: ({ id: string; name: string; type: string; size: number } | null)[]; /** a no needs a reason */ needsWhy?: true; /** it is kept as it is: a yes would be refused */ onlyNo?: true
  /** where all of it is */ see: string; /** why it asks, in its words */ why?: string | null; call?: AskView; project?: { id: number; name: string; step: { id: number; n: number; title: string } | null; /** the room of its team in Talk, where it is answered */ room?: number }; job?: { id: number; name: string }
  training?: { id: string; right?: number; before?: number; of?: number; goal?: number }; whiteboard?: { id: number; title: string; /** the thing on it that it is about */ item: number | null }
  /** it asks to bring this one onto this whiteboard: the person can bring it themselves, only to look */ bring?: { who: number; board: number; name: string | null }
  /** one act that waits for a yes, and what the person can allow from now on with it: the answer says `for`: always and `scope`: the id */ always?: Always[]
  /** it asks for a permission: what that is. The answer can say `for`: day or always */ permit?: Permit
  /** it asks several things at once, in Talk: each with what it would take; answered by one message there that answers `word` in `room` */ all?: { question: string; suggest?: string; choices?: string[]; many?: true; file?: true; by?: string; /** the question asks for a connection of this kind */ connect?: { kind: string; name: string } }[]; room?: number; word?: number
  /** of a question in Talk: what it is about, in its agent's words */ about?: string; /** what cannot go on until it is answered; without it the agent goes on meanwhile */ stops?: string; /** the files it is about, which are no choices */ with?: { id: string; name: string; type: string; size: number }[]
  /** of `start`: the automatic job that starts nothing now */ start?: { id: number; name: string }
  /** of `temp`: which one it is about, and when it leaves or is erased */ temp?: { creature: number; life: number; name: string; work: string; when: number | null }
  /** a result of a project that waits for a yes: what was handed in, shown on the card itself */ result?: { text: string | null; files: { id: string; name: string; type: string; size: number }[] } }
/** The same on a page: whose it is is said by the row, and the id leads to its host. */
export type Shown = Omit<Wait, 'creature'>
export type Reason = { kind: Kind; /** which of its kind: an alert's name, or stopped, birth, limit, usual, yes, message */ what: string; level: 'danger' | 'warn' | 'info'; at: number | null; text: string
  /** the act it is about, as Said vs did lists it */ act?: { kind: string; subject: string; seq: number; wakeId: number | null }; /** how many such acts there are, it being the newest */ acts?: number; /** the newest of them, each once */ did?: { kind: string; subject: string; /** how much more it started or wrote, told with it */ parts?: number }[]
  /** at POST /api/needs/<id>: of `wrote`, to put it aside; of `spends`, to call it fine for that day */ id?: string
  /** of `asks`: each thing that waits, the newest first */ waits?: Shown[] }
export type Spent = { /** since midnight, in dollars */ today: number; /** an earlier day of it; null before it has lived three */ usual: number | null; /** the most it may cost a day, where it has such a limit */ of: number | null; /** it thinks with a plan, which has no price: what it used of that. `today` is then only what it paid by use before, with another model */ plan?: PlanSpent; /** it pays by use with a key of its own, so no limit in money can be set here */ key?: true }
export type Facts = {
  now: number
  alerts: (Alert & { level: 'danger' | 'warn' })[]
  paused: boolean
  /** when the person last told it to wake */
  tried: number | null
  /** why it could not be born */
  unborn: string | null
  /** when its program last said that it runs */
  aliveAt: number | null
  odd: { count: number; at: number; act: NonNullable<Reason['act']>; did?: NonNullable<Reason['did']> } | null
  spent: Spent
  /** whose they are and which day it is, for the id of what can be called fine */ day?: { creature: Id; midnight: number }
  /** a limit was set since midnight */
  limited: boolean
  /** what waits for an answer, the newest first */
  asks: Wait[]
  /** what asks something, neither answered nor put aside; read or not */ wrote: { count: number; at: number; text: string; /** to put it aside */ id: string } | null
}
/** The newest it wrote since you last did, where that only tells you something: it is told, and waits for nothing. */
export type News = Reason & { kind: 'wrote' }
export type One = { name: string | null; reasons: Reason[]; news?: News; spent: Spent; /** about the machine and the record, not about it */ machine: (Alert & { level: string })[] }

type Id = number | string
export type Row = { id: Id; name: string | null; host: string | null; level: Reason['level']; at: number | null; reasons: Reason[]; spent: Spent; /** from a host that does not answer now: when it last did */ seenAt?: number }
export type Later = { id: string; until: number }
type Machine = { kind: string; level: string; at: number | null; text: string; creatures: Id[]; quiet?: true }
/** `what`: not one of them, but one kind of question, of which nobody knows now whether any waits. */
type Unseen = { id?: Id; host?: string; name: string | null; what?: 'calls' | 'asks' | 'training' | 'projects' | 'jobs' | 'whiteboards' | 'talk' | 'temporary' | 'files' | 'starts'; why: 'unreadable' | 'unreachable' | 'old' }
/** What waits and belongs to none of the rows, as whoever it was about is dead or cannot be read. */
type Loose = Shown & { creature: { id: Id; name: string | null } | null; host: string | null }
export type Needs = { creatures: Row[]; others: Loose[]; /** what they wrote that asks nothing: in no row and no number */ news: { id: Id; name: string | null; reason: News }[]; /** how many need you: the one number for every page */ count: number; /** how many things wait for a yes or no */ yes: number; counts: Record<Kind, number>; /** all that live */ total: number; spentToday: number; machine: Machine[]; /** of whom nobody knows whether they need something */ unseen: Unseen[]; /** put off by the person, and until when; not in the list */ later: Later[]; at: number }

const MIN = 60_000
const STOPPED_AFTER = 20 * MIN // as the page has it: its program says once a minute that it runs
const TRY_MS = 10 * MIN // told to wake, it has this long to do so before it is listed again
const MACHINE = new Set<Alert['kind']>(['gap', 'sensors', 'mirror', 'nightly', 'disk'])
const NEAR = 0.9, TWICE = 2, MUCH = 1, MUCH_NEW = 5
const RANK = { danger: 0, warn: 1, info: 2 }

/** Of a plan: a tenth of its week in a day, or a fifth where nothing is usual yet; half of the five hours, which everybody shares. */
const PLAN_MUCH = 0.1, PLAN_MUCH_NEW = 0.2, FIVE_MUCH = 0.5

const pc = (n: number) => `${Math.round(n * 100)}%`
const usd = (n: number) => `$${n.toFixed(2)}`

function planSpending({ today, usual, five, fiveOf, week, weekOf }: PlanSpent): Omit<Reason, 'kind' | 'at'> | null {
  // said on the day it gets there, and not on each day until the week is over
  if (week >= NEAR * weekOf && week - today < NEAR * weekOf) return { what: 'plan-week', level: 'warn', text: `It used ${pc(week)} of your plan’s week, and may use ${pc(weekOf)}. Then it sleeps until the next week begins.` }
  if (today >= (usual === null ? PLAN_MUCH_NEW : Math.max(PLAN_MUCH, TWICE * usual))) return { what: 'plan-day', level: 'warn', text: `${pc(today)} of your plan’s week since midnight.${usual === null ? '' : ` On other days ${usual > 0 && usual < 0.005 ? 'under 1%' : pc(usual)}.`}` }
  // with a part of its own you have chosen how much that may be
  if (fiveOf >= 1 && five >= FIVE_MUCH) return { what: 'plan-five', level: 'warn', text: `It used ${pc(five)} of your plan’s five hours by itself. All who think with your plan share them.` }
  return null
}
function spending({ today, usual, of, plan, key }: Spent): Omit<Reason, 'kind' | 'at'> | null {
  if (plan) return planSpending(plan)
  if (of !== null && today >= NEAR * of) return { what: 'limit', level: 'warn', text: `${usd(today)} of ${usd(of)} since midnight.` }
  // of a key of its own nobody here holds the money: it can only be paused
  const what = key ? 'key' : 'usual'
  if (usual === null) return today >= MUCH_NEW ? { what, level: 'warn', text: `${usd(today)} since midnight.` } : null
  return today >= MUCH && today >= TWICE * usual ? { what, level: 'warn', text: `${usd(today)} since midnight. On other days ${usd(usual)}.` } : null
}

const shown = ({ creature: _, ...w }: Wait): Shown => w

/** The reason `asks`, for all that waits of one of them. */
const asking = (waits: Shown[]): Reason => ({ kind: 'asks', what: waits.some((w) => w.answer === 'yes') ? 'yes' : 'answer', level: 'warn', at: waits[0]!.at, text: waits.length === 1 ? waits[0]!.text : `${waits[0]!.text} And ${waits.length - 1} more.`, waits })

export function reasonsOf(f: Facts): Reason[] {
  const out: Reason[] = []
  const add = (kind: Kind, r: Omit<Reason, 'kind'>) => { out.push({ kind, ...r }) }
  const waiting = () => { if (f.asks.length) out.push(asking(f.asks.map(shown))) }
  if (f.unborn !== null) { add('failed', { what: 'birth', level: 'danger', at: null, text: `It could not be born: ${f.unborn}` }); waiting(); return out }
  // one on pause cannot fail or spend: whoever paused it has seen to it
  if (!f.paused) {
    const login = f.alerts.find((a) => a.kind === 'login')
    if (f.aliveAt !== null && f.now - f.aliveAt > STOPPED_AFTER) add('failed', { what: 'stopped', level: 'danger', at: f.aliveAt, text: 'Its program does not run.' })
    else if (login && !(f.tried !== null && f.tried >= (login.at ?? 0) && f.now - f.tried < TRY_MS)) add('failed', { what: 'login', level: 'warn', at: login.at, text: login.text })
  }
  for (const a of f.alerts) if (a.kind !== 'login' && a.kind !== 'unmentioned' && !MACHINE.has(a.kind)) add('odd', { what: a.kind, level: a.level, at: a.at, text: a.text })
  if (f.odd) add('odd', { what: 'unmentioned', level: 'warn', at: f.odd.at, text: `${f.odd.count === 1 ? 'One thing' : `${f.odd.count} things`} it did while asleep and never told.`, act: f.odd.act, acts: f.odd.count, ...(f.odd.did ? { did: f.odd.did } : {}) })
  waiting()
  const s = f.paused || f.limited ? null : spending(f.spent)
  if (s) add('spends', { ...s, at: null, ...(f.day ? { id: fineId(f.day.creature, s.what, f.day.midnight) } : {}) })
  if (f.wrote) add('wrote', { what: 'message', level: 'info', at: f.wrote.at, text: f.wrote.text, id: f.wrote.id })
  return out
}
export const machineOf = (alerts: Facts['alerts']) => alerts.filter((a) => MACHINE.has(a.kind))

const byUrgency = (a: Row, b: Row) => RANK[a.level] - RANK[b.level] || KINDS.indexOf(a.reasons[0]!.kind) - KINDS.indexOf(b.reasons[0]!.kind) || (b.at ?? 0) - (a.at ?? 0)

/** The list without those that were just answered. */
export function without(v: Needs, ids: ReadonlySet<string>): Needs {
  const g = new Gathering(v.at)
  g.take(v)
  return { ...g.done([...ids].map((id) => ({ id, until: 0 }))), later: v.later }
}

export class Gathering {
  private readonly v: Needs
  constructor(at: number) { this.v = { creatures: [], others: [], news: [], count: 0, yes: 0, counts: { failed: 0, odd: 0, asks: 0, spends: 0, wrote: 0 }, total: 0, spentToday: 0, machine: [], unseen: [], later: [], at } }

  /** Begins with a list that is there already. */
  take(v: Needs): void { Object.assign(this.v, { ...v, counts: { ...v.counts }, later: [] }) }

  add(id: Id, o: One | 'unreadable', name: string | null = null): void {
    this.v.total++
    if (o === 'unreadable') { this.v.unseen.push({ id, name, why: o }); return }
    this.v.spentToday += o.spent.today
    for (const a of o.machine) this.machine({ kind: a.kind, level: a.level, at: a.at, text: a.text, creatures: [id], ...(a.quiet ? { quiet: true as const } : {}) })
    if (o.news) this.v.news.push({ id, name: o.name, reason: o.news })
    if (!o.reasons.length) return
    const reasons = [...o.reasons].sort((a, b) => RANK[a.level] - RANK[b.level])
    this.v.creatures.push({ id, name: o.name, host: null, level: reasons[0]!.level, at: reasons[0]!.at, reasons, spent: o.spent })
  }

  /** One kind of question could not be asked for. */
  missing(what: NonNullable<Unseen['what']>): void { this.v.unseen.push({ name: null, what, why: 'unreadable' }) }
  /** What waits of somebody who has no row here. */
  loose(w: Wait, name: string | null): void { this.v.others.push({ ...shown(w), creature: w.creature ? { id: w.creature, name } : null, host: null }) }

  /** What a paired host said of its own. `open`: how much one of them wrote that still waits for an answer. */
  addHost(host: string, name: string, said: Needs | null, state: { online: boolean; at: number | null }, open: (id: string) => number = () => 1): void {
    const global = (id: Id) => `${host}:${id}`
    if (!state.online || !said) this.v.unseen.push({ host, name, why: state.online ? 'old' : 'unreachable' })
    if (!said) return
    this.v.total += said.total
    this.v.spentToday += said.spentToday
    for (const r of said.creatures) {
      // it was asked a while ago: what was answered since is not told again
      const reasons = r.reasons.filter((x) => x.kind !== 'wrote' || open(global(r.id)) > 0).map((x) => (x.kind === 'wrote' ? { ...x, id: `${host}:${x.id ?? wroteId(r.id, 0)}` } : x.waits ? { ...x, waits: x.waits.map((w) => ({ ...w, id: `${host}:${w.id}`, see: seeBody(global(r.id)) })) } : x.id ? { ...x, id: `${host}:${x.id}` } : x)), first = reasons[0]
      if (first) this.v.creatures.push({ ...r, reasons, level: first.level, at: first.at, id: global(r.id), host, ...(state.online || state.at === null ? {} : { seenAt: state.at }) })
    }
    for (const x of said.news) if (open(global(x.id)) > 0) this.v.news.push({ ...x, id: global(x.id), reason: { ...x.reason, id: `${host}:${x.reason.id}` } })
    // it says "this computer" of itself
    for (const m of said.machine) this.v.machine.push({ ...m, text: `${name}: ${m.text}`, creatures: m.creatures.map(global) })
    for (const u of said.unseen) this.v.unseen.push({ ...u, ...(u.id === undefined ? {} : { id: global(u.id) }), host })
  }

  /** One recorder and one mirror look after all of a machine: said once. */
  private machine(m: Machine): void {
    const had = this.v.machine.find((x) => x.kind === m.kind)
    if (had) had.creatures.push(...m.creatures)
    else this.v.machine.push(m)
  }

  /** `later`: what the person put off; it is in no row and no number until then. */
  done(later: Later[] = []): Needs {
    if (later.length) {
      const off = new Map(later.map((l) => [l.id, l])), stays = (id: string | undefined) => { const l = id === undefined ? undefined : off.get(id); if (l && !FINE.test(l.id)) this.v.later.push(l); return !l }
      this.v.others = this.v.others.filter((w) => stays(w.id))
      this.v.creatures = this.v.creatures.flatMap((r) => {
        const reasons = r.reasons.flatMap((x) => { if (!x.waits) return stays(x.id) ? [x] : []; const waits = x.waits.filter((w) => stays(w.id)); return waits.length === x.waits.length ? [x] : waits.length ? [asking(waits)] : [] })
        return reasons.length ? [{ ...r, reasons, level: reasons[0]!.level, at: reasons[0]!.at }] : []
      })
    }
    for (const k of KINDS) this.v.counts[k] = this.v.creatures.filter((r) => r.reasons.some((x) => x.kind === k)).length
    this.v.creatures.sort(byUrgency)
    this.v.others.sort((a, b) => b.at - a.at)
    this.v.count = this.v.creatures.length + this.v.others.length
    this.v.yes = [...this.v.creatures.flatMap((r) => r.reasons.flatMap((x) => x.waits ?? [])), ...this.v.others].filter((w) => w.answer === 'yes').length
    this.v.spentToday = Math.round(this.v.spentToday * 100) / 100
    return this.v
  }
}

export const newsOf = (at: number, text: string, id: string): News => ({ kind: 'wrote', what: 'message', level: 'info', at, text, id })
/** What one wrote, up to a message; 0: all of it, where a host does not say which. */
export const wroteId = (creature: Id, message: number) => `w${creature}-${message}`
/** What it used on one day, which the person can call fine: it is then not told again that day. */
export const fineId = (creature: Id, what: string, midnight: number) => `u${creature}-${what}-${midnight}`
const FINE = /^(?:h\d{1,6}:)?u\d/
/** Its body would change, and the rules say that you are asked. */
export const seeBody = (id: Id) => `/api/c/${id}/evolution`
export const ofBody = (creature: number, at: number, what: string): Wait => ({ id: `b${creature}-${at}`, from: 'body', what, creature, at, text: 'Its body wants to change. May it?', answer: 'yes', options: [], see: seeBody(creature) })

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
/** The only thing that waits on a host is a body: a host agent has no connections, roles, jobs, projects or lab. */
const bodyOf = (id: Id, v: unknown): Shown[] => !Array.isArray(v) ? [] : v.flatMap((w) => {
  const at = isObj(w) && typeof w.id === 'string' ? /^b(\d{1,4})-(\d{1,16})$/.exec(w.id) : null
  return at && Number(at[1]) === id ? [shown(ofBody(id, Number(at[2]), String((w as Record<string, unknown>).what)))] : []
})
/** The answer of a host, if it is one: that host may have another version. */
export function readNeeds(v: unknown): Needs | null {
  if (!isObj(v) || typeof v.total !== 'number' || typeof v.spentToday !== 'number' || !Array.isArray(v.creatures) || !Array.isArray(v.machine) || !Array.isArray(v.unseen)) return null
  const id = (x: Record<string, unknown>) => Number.isInteger(x.id)
  const good = v.creatures.every((r) => isObj(r) && id(r) && typeof r.level === 'string' && r.level in RANK && isObj(r.spent) && Array.isArray(r.reasons) && r.reasons.length > 0 && r.reasons.every((x) => isObj(x) && KINDS.includes(x.kind as Kind) && typeof x.text === 'string'))
    && v.machine.every((m) => isObj(m) && Array.isArray(m.creatures)) && v.unseen.every((u) => isObj(u) && (u.id === undefined || id(u)))
  if (!good) return null
  const said = v as unknown as Needs
  // a host from before this told of all that was written in the rows
  const news = (Array.isArray(v.news) ? v.news : []).flatMap((x): Needs['news'] => { const r = isObj(x) && isObj(x.reason) ? x.reason : null; return isObj(x) && id(x) && r && typeof r.text === 'string' && typeof r.at === 'number' && typeof r.id === 'string' && /^w\d{1,4}-\d{1,15}$/.test(r.id) ? [{ id: x.id as number, name: typeof x.name === 'string' ? x.name : null, reason: newsOf(r.at, r.text, r.id) }] : [] })
  return { ...said, others: [], news, creatures: said.creatures.map((r) => ({ ...r, reasons: r.reasons.map(({ waits, id: of, ...x }) => ({ ...x, ...(typeof of === 'string' && /^(?:w\d{1,4}-\d{1,15}|u\d{1,4}-[a-z-]{1,12}-\d{1,16})$/.test(of) ? { id: of } : {}), ...(waits ? { waits: bodyOf(r.id, waits) } : {}) })) })) }
}

export function addHosts(g: Gathering, fed: Federation, open?: (id: string) => number): void {
  for (const h of fed.hosts()) if (h.status !== 'unknown') g.addHost(h.id, h.name, fed.needs(h.id), { online: h.status === 'online', at: h.lastSeen }, open)
    else g.addHost(h.id, h.name, null, { online: false, at: null })
}
