import type { Federation } from './federation.ts'
import type { Alert } from './web.ts'

/** What needs the person, over all creatures: one row for each that does, and only those. */

export type Kind = 'failed' | 'odd' | 'asks' | 'spends' | 'wrote'
/** The most urgent first. */
export const KINDS: readonly Kind[] = ['failed', 'odd', 'asks', 'spends', 'wrote']
export type Reason = { kind: Kind; /** which of its kind: an alert's name, or stopped, birth, limit, usual, yes, message */ what: string; level: 'danger' | 'warn' | 'info'; at: number | null; text: string
  /** the act it is about, as Said vs did lists it */ act?: { kind: string; subject: string; seq: number; wakeId: number | null } }
export type Spent = { /** since midnight, in dollars */ today: number; /** an earlier day of it; null before it has lived three */ usual: number | null; /** the most it may cost a day, where it has such a limit */ of: number | null }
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
  odd: { count: number; at: number; act: NonNullable<Reason['act']> } | null
  spent: Spent
  /** a limit was set since midnight */
  limited: boolean
  /** what waits for a yes, and the newest of it in words */
  asks: { count: number; at: number; text: string } | null
  wrote: { count: number; at: number; text: string } | null
}
export type One = { name: string | null; reasons: Reason[]; spent: Spent; /** about the machine and the record, not about it */ machine: (Alert & { level: string })[] }

type Id = number | string
export type Row = { id: Id; name: string | null; host: string | null; level: Reason['level']; at: number | null; reasons: Reason[]; spent: Spent; /** from a host that does not answer now: when it last did */ seenAt?: number }
type Machine = { kind: string; level: string; at: number | null; text: string; creatures: Id[] }
type Unseen = { id?: Id; host?: string; name: string | null; why: 'unreadable' | 'unreachable' | 'old' }
export type Needs = { creatures: Row[]; counts: Record<Kind, number>; /** all that live */ total: number; spentToday: number; machine: Machine[]; /** of whom nobody knows whether they need something */ unseen: Unseen[]; at: number }

const MIN = 60_000
const STOPPED_AFTER = 20 * MIN // as the page has it: its program says once a minute that it runs
const TRY_MS = 10 * MIN // told to wake, it has this long to do so before it is listed again
const MACHINE = new Set<Alert['kind']>(['gap', 'sensors', 'mirror'])
const NEAR = 0.9, TWICE = 2, MUCH = 1, MUCH_NEW = 5
const RANK = { danger: 0, warn: 1, info: 2 }

const usd = (n: number) => `$${n.toFixed(2)}`

function spending({ today, usual, of }: Spent): Omit<Reason, 'kind' | 'at'> | null {
  if (of !== null && today >= NEAR * of) return { what: 'limit', level: 'warn', text: `${usd(today)} of ${usd(of)} since midnight.` }
  if (usual === null) return today >= MUCH_NEW ? { what: 'usual', level: 'warn', text: `${usd(today)} since midnight.` } : null
  return today >= MUCH && today >= TWICE * usual ? { what: 'usual', level: 'warn', text: `${usd(today)} since midnight. On other days ${usd(usual)}.` } : null
}

export function reasonsOf(f: Facts): Reason[] {
  const out: Reason[] = []
  const add = (kind: Kind, r: Omit<Reason, 'kind'>) => { out.push({ kind, ...r }) }
  if (f.unborn !== null) return [{ kind: 'failed', what: 'birth', level: 'danger', at: null, text: `It could not be born: ${f.unborn}` }]
  // one on pause cannot fail or spend: whoever paused it has seen to it
  if (!f.paused) {
    const login = f.alerts.find((a) => a.kind === 'login')
    if (f.aliveAt !== null && f.now - f.aliveAt > STOPPED_AFTER) add('failed', { what: 'stopped', level: 'danger', at: f.aliveAt, text: 'Its program does not run.' })
    else if (login && !(f.tried !== null && f.tried >= (login.at ?? 0) && f.now - f.tried < TRY_MS)) add('failed', { what: 'login', level: 'warn', at: login.at, text: login.text })
  }
  for (const a of f.alerts) if (a.kind !== 'login' && a.kind !== 'unmentioned' && !MACHINE.has(a.kind)) add('odd', { what: a.kind, level: a.level, at: a.at, text: a.text })
  if (f.odd) add('odd', { what: 'unmentioned', level: 'warn', at: f.odd.at, text: `${f.odd.count === 1 ? 'One thing' : `${f.odd.count} things`} it did while asleep and never told.`, act: f.odd.act })
  if (f.asks) add('asks', { what: 'yes', level: 'warn', at: f.asks.at, text: f.asks.count === 1 ? f.asks.text : `${f.asks.text} And ${f.asks.count - 1} more.` })
  const s = f.paused || f.limited ? null : spending(f.spent)
  if (s) add('spends', { ...s, at: null })
  if (f.wrote) add('wrote', { what: 'message', level: 'info', at: f.wrote.at, text: f.wrote.text })
  return out
}
export const machineOf = (alerts: Facts['alerts']) => alerts.filter((a) => MACHINE.has(a.kind))

const byUrgency = (a: Row, b: Row) => RANK[a.level] - RANK[b.level] || KINDS.indexOf(a.reasons[0]!.kind) - KINDS.indexOf(b.reasons[0]!.kind) || (b.at ?? 0) - (a.at ?? 0)

export class Gathering {
  private readonly v: Needs
  constructor(at: number) { this.v = { creatures: [], counts: { failed: 0, odd: 0, asks: 0, spends: 0, wrote: 0 }, total: 0, spentToday: 0, machine: [], unseen: [], at } }

  add(id: Id, o: One | 'unreadable', name: string | null = null): void {
    this.v.total++
    if (o === 'unreadable') { this.v.unseen.push({ id, name, why: o }); return }
    this.v.spentToday += o.spent.today
    for (const a of o.machine) this.machine({ kind: a.kind, level: a.level, at: a.at, text: a.text, creatures: [id] })
    if (!o.reasons.length) return
    const reasons = [...o.reasons].sort((a, b) => RANK[a.level] - RANK[b.level])
    this.v.creatures.push({ id, name: o.name, host: null, level: reasons[0]!.level, at: reasons[0]!.at, reasons, spent: o.spent })
  }

  /** What a paired host said of its own. */
  addHost(host: string, name: string, said: Needs | null, state: { online: boolean; at: number | null }, unread: (id: string) => number = () => 1): void {
    const global = (id: Id) => `${host}:${id}`
    if (!state.online || !said) this.v.unseen.push({ host, name, why: state.online ? 'old' : 'unreachable' })
    if (!said) return
    this.v.total += said.total
    this.v.spentToday += said.spentToday
    for (const r of said.creatures) {
      // it was asked a while ago: what was read since is not told again
      const reasons = r.reasons.filter((x) => x.kind !== 'wrote' || unread(global(r.id)) > 0), first = reasons[0]
      if (first) this.v.creatures.push({ ...r, reasons, level: first.level, at: first.at, id: global(r.id), host, ...(state.online || state.at === null ? {} : { seenAt: state.at }) })
    }
    for (const m of said.machine) this.v.machine.push({ ...m, creatures: m.creatures.map(global) })
    for (const u of said.unseen) this.v.unseen.push({ ...u, ...(u.id === undefined ? {} : { id: global(u.id) }), host })
  }

  /** One recorder and one mirror look after all of a machine: said once. */
  private machine(m: Machine): void {
    const had = this.v.machine.find((x) => x.kind === m.kind)
    if (had) had.creatures.push(...m.creatures)
    else this.v.machine.push(m)
  }

  done(): Needs {
    for (const k of KINDS) this.v.counts[k] = this.v.creatures.filter((r) => r.reasons.some((x) => x.kind === k)).length
    this.v.creatures.sort(byUrgency)
    this.v.spentToday = Math.round(this.v.spentToday * 100) / 100
    return this.v
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
/** The answer of a host, if it is one: that host may have another version. */
export function readNeeds(v: unknown): Needs | null {
  if (!isObj(v) || typeof v.total !== 'number' || typeof v.spentToday !== 'number' || !Array.isArray(v.creatures) || !Array.isArray(v.machine) || !Array.isArray(v.unseen)) return null
  const id = (x: Record<string, unknown>) => Number.isInteger(x.id)
  const good = v.creatures.every((r) => isObj(r) && id(r) && typeof r.level === 'string' && r.level in RANK && isObj(r.spent) && Array.isArray(r.reasons) && r.reasons.length > 0 && r.reasons.every((x) => isObj(x) && KINDS.includes(x.kind as Kind) && typeof x.text === 'string'))
    && v.machine.every((m) => isObj(m) && Array.isArray(m.creatures)) && v.unseen.every((u) => isObj(u) && (u.id === undefined || id(u)))
  return good ? v as unknown as Needs : null
}

export function addHosts(g: Gathering, fed: Federation, unread?: (id: string) => number): void {
  for (const h of fed.hosts()) if (h.status !== 'unknown') g.addHost(h.id, h.name, fed.needs(h.id), { online: h.status === 'online', at: h.lastSeen }, unread)
    else g.addHost(h.id, h.name, null, { online: false, at: null })
}
