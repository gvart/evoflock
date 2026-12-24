// What the shell reads from the observatory and asks of it: the same addresses the page uses, with the page's own login.

export type Need = { kind: string; text: string; security: boolean }
export type Creature = {
  id: string
  name: string
  awake: boolean
  paused: boolean
  /** a --mood-* suffix, as on the page */
  tint: string
  /** one line: what it does now, or until when it sleeps */
  line: string
  unread: number
  /** false while it lives on its own: then it can't be written to */
  talks: boolean
  /** false when the computer it lives on, or its own part of the observatory, does not answer */
  reachable: boolean
  needs: Need[]
  /** the newest message, when the creature wrote it */
  wrote: { text: string; at: number } | null
}
export type Message = { id: number; mine: boolean; text: string; at: number; readAt: number | null; time: string }
export type Seen = { status: 'login' } | { status: 'offline' } | { status: 'ok'; creatures: Creature[] }
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>

export class LoginNeeded extends Error {}

const TIMEOUT = 10_000
const AT_ONCE = 6
type Row = Record<string, unknown>
const obj = (v: unknown): Row => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Row : {})
const list = (v: unknown): Row[] => (Array.isArray(v) ? v.map(obj) : [])
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
/** 2 here, "h1:2" on another host: nothing else is ever put into an address. */
const ID = /^(?:h\d{1,6}:)?\d{1,4}$/

export function clock(at: number, timeZone: string | null): string {
  const o = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const
  try { return new Intl.DateTimeFormat('en-GB', { ...o, timeZone: timeZone ?? undefined }).format(at) } catch { return new Intl.DateTimeFormat('en-GB', o).format(at) }
}

function tintOf(mood: Row): string {
  const v = num(mood.valence), a = num(mood.arousal)
  return v === null || a === null ? 'pleasant-calm' : `${v >= 0 ? 'pleasant' : 'unpleasant'}-${a >= 0 ? 'lively' : 'calm'}`
}

/** One creature, from its line in /api/creatures and its own /now (null when that could not be read). */
export function creatureFrom(row: Row, now: Row | null, unread: number): Creature {
  const id = String(row.id)
  const awake = row.awake === true
  const paused = now?.paused === true
  const zone = str(now?.timeZone), at = num(now?.at) ?? 0, next = num(now?.nextWakeAt)
  const goal = str(list(now?.goals).find((g) => g.status === 'active')?.text)
  const message = obj(now?.message)
  const wroteAt = num(message.at), wroteText = str(message.text)
  return {
    id, name: str(row.name) ?? `Creature ${id}`, awake: awake && !paused, paused,
    tint: now ? tintOf(obj(now.mood)) : 'unknown',
    line: !now ? 'Can’t be reached' : paused ? 'Paused' : awake ? goal ?? 'Awake' : next !== null && next > at ? `Sleeps until ${clock(next, zone)}` : 'Asleep',
    unread, talks: row.mode !== 'alone', reachable: now !== null,
    needs: list(now?.alerts).filter((a) => a.level === 'danger' || a.kind === 'login').map((a) => ({ kind: String(a.kind), text: str(a.text) ?? 'Something needs a look.', security: a.security === true })),
    wrote: message.direction === 'out' && wroteAt !== null && wroteText ? { text: wroteText, at: wroteAt } : null,
  }
}

export class Observatory {
  readonly origin: string
  private readonly fetch: Fetch
  constructor(origin: string, fetch: Fetch) { this.origin = origin; this.fetch = fetch }

  private async ask(path: string, body?: unknown): Promise<{ status: number; body: Row }> {
    const res = await this.fetch(this.origin + path, {
      signal: AbortSignal.timeout(TIMEOUT), credentials: 'include', redirect: 'error', cache: 'no-store',
      // the observatory takes a change only from its own page: this is the app that shows it
      ...(body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json', origin: this.origin }, body: JSON.stringify(body) }),
    })
    if (res.status === 401) throw new LoginNeeded('login required')
    let data: unknown = null
    try { data = await res.json() } catch { /* not JSON: the status tells */ }
    return { status: res.status, body: obj(data) }
  }
  private async get(path: string): Promise<Row> {
    const r = await this.ask(path)
    if (r.status !== 200) throw new Error(`${path}: ${r.status}`)
    return r.body
  }
  private of(id: string): string {
    if (!ID.test(id)) throw new Error('no such creature')
    return `/api/c/${id}`
  }

  /** Whether an observatory answers here at all: before a login it says that it wants one. */
  async isThere(): Promise<boolean> {
    try {
      const r = await this.ask('/api/creatures')
      return r.status === 200 && Array.isArray(r.body.creatures)
    } catch (err) {
      if (err instanceof LoginNeeded) return true
      throw err
    }
  }

  async look(): Promise<Seen> {
    try {
      const rows = list((await this.get('/api/creatures')).creatures).filter((c) => c.alive === true && ID.test(String(c.id)))
      const unread = obj(obj(await this.get('/api/unread').catch(ifLogin({}))).talk).byCreature
      const creatures: Creature[] = []
      for (let i = 0; i < rows.length; i += AT_ONCE) {
        creatures.push(...await Promise.all(rows.slice(i, i + AT_ONCE).map(async (row) => {
          const now = await this.get(`${this.of(String(row.id))}/now`).catch(ifLogin(null))
          return creatureFrom(row, now, num(obj(unread)[String(row.id)]) ?? 0)
        })))
      }
      return { status: 'ok', creatures }
    } catch (err) { return { status: err instanceof LoginNeeded ? 'login' : 'offline' } }
  }

  private async command(id: string, c: Row): Promise<void> {
    const r = await this.ask(`${this.of(id)}/command`, c)
    if (r.status !== 200 || r.body.ok === false) throw new Error(str(r.body.error) ?? 'the observatory did not answer')
  }
  pause(id: string) { return this.command(id, { do: 'pause' }) }
  resume(id: string) { return this.command(id, { do: 'resume' }) }
  write(id: string, text: string) { return this.command(id, { do: 'message', text }) }

  async messages(id: string): Promise<Message[]> {
    const zone = str((await this.get(`${this.of(id)}/now`)).timeZone)
    const d = await this.get(`${this.of(id)}/messages`)
    if (d.brain === 'unavailable') throw new Error('its messages can’t be read right now')
    return list(d.messages).flatMap((m) => {
      const n = num(m.id), at = num(m.at)
      return n === null || at === null || typeof m.text !== 'string' ? [] : [{ id: n, mine: m.direction === 'in', text: m.text, at, readAt: num(m.readAt), time: clock(at, zone) }]
    })
  }
  /** Its messages count as read, here and on the page. */
  async markRead(id: string): Promise<void> {
    this.of(id)
    await this.ask('/api/reads', { talk: /^\d+$/.test(id) ? Number(id) : id })
  }
}

const ifLogin = <T>(otherwise: T) => (err: unknown): T => { if (err instanceof LoginNeeded) throw err; return otherwise }
