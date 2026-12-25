// The way through the doors: the app asks the house, again and again, what agents want done on this computer, does it
// itself and answers. Nothing reaches into this computer from outside: the app dials out, with the page's own login, so it
// is the same whether the agents live in Docker here, in a small Linux of their own or on another computer.
import { useDoor, type Door, type DoorCall, type Doors, type Hands } from './doors.ts'

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>
type Parts = {
  doors: Doors
  fetch: Fetch
  origin(): string | null
  /** the name of this computer, as the person reads it in the house */
  computerName: string
  hands: Hands
  changed(): void
  now?(): number
  sleep?(ms: number): Promise<void>
}
type Row = Record<string, unknown>
const obj = (v: unknown): Row => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Row : {})
const WAIT_MS = 8000, IDLE_MS = 5000, MAX_PAUSE_MS = 60_000, SYNC_MS = 5 * 60_000

export class Doorway {
  private readonly p: Parts
  private running = false
  private stopNow: AbortController | null = null
  private syncedAt = -Infinity
  /** why the house does not know of a door, in words for the person; null when all is well */
  trouble: string | null = null
  constructor(p: Parts) { this.p = p }
  private now() { return (this.p.now ?? Date.now)() }

  private async call(method: string, path: string, body?: unknown, ms = 10_000): Promise<{ status: number; body: Row }> {
    const origin = this.p.origin()
    if (origin === null) throw new Error('no house')
    const res = await this.p.fetch(origin + path, {
      method, signal: AbortSignal.any([AbortSignal.timeout(ms), ...(this.stopNow ? [this.stopNow.signal] : [])]), credentials: 'include', redirect: 'error', cache: 'no-store',
      // the observatory takes a change only from its own page: this is the app that shows it
      ...(body === undefined ? (method === 'GET' ? {} : { headers: { origin } }) : { headers: { 'content-type': 'application/json', origin }, body: JSON.stringify(body) }),
    })
    let data: unknown = null
    try { data = await res.json() } catch { /* not JSON: the status tells */ }
    return { status: res.status, body: obj(data) }
  }

  private valuesOf(d: Door) { const secret = `${this.p.doors.computer}.${d.id}`; return d.kind === 'browser' ? { on: this.p.computerName, secret } : d.kind === 'program' ? { program: d.name, on: this.p.computerName, secret } : { where: d.name, on: this.p.computerName, change: d.change, secret } }
  /** Tells the house of a door it does not know yet. It is given to nobody: the person chooses who may use it. */
  private async announce(d: Door): Promise<void> {
    for (const name of [`${d.name} on ${this.p.computerName}`, `${d.name} on ${this.p.computerName} (${d.id.slice(0, 4)})`]) {
      const r = await this.call('POST', '/api/connections', { kind: d.kind, name: name.slice(0, 60), values: this.valuesOf(d), may: d.change ? 'ask' : 'look' })
      if (r.status === 200 && typeof r.body.id === 'string') { this.p.doors.set(d.id, { connection: r.body.id }); return }
      if (r.status === 401) throw new Error('Sign in to your house first; then the folder shows up there.')
      if (r.status === 404 || r.status === 405 || /kind/i.test(String(r.body.error ?? ''))) throw new Error('This house is older than the app and does not know this yet. Update it first.')
      if (!/name/i.test(String(r.body.error ?? ''))) throw new Error(typeof r.body.error === 'string' ? r.body.error : 'The house did not take it.')
    }
    throw new Error('The house has something of that name already.')
  }
  /** Brings the house and this computer together: a new door is told, and one that the person removed there is closed here
   *  too. A door that cannot be told stays open here and leads nowhere until it can. */
  async sync(): Promise<void> {
    const origin = this.p.origin(), mine = this.p.doors.of(origin)
    this.syncedAt = this.now()
    if (origin === null || !mine.length) { this.trouble = null; return }
    try {
      const r = await this.call('GET', '/api/connections')
      if (r.status === 401) throw new Error('Sign in to your house first; then agents can use these folders.')
      if (r.status !== 200 || !Array.isArray(r.body.connections)) throw new Error('The house can’t be asked about its connections right now.')
      const there = new Set(r.body.connections.map((c) => obj(c)).filter((c) => c.kind === 'folder' || c.kind === 'browser' || c.kind === 'program').map((c) => String(c.id)))
      for (const d of mine) {
        if (d.connection === null) await this.announce(d)
        else if (!there.has(d.connection)) this.p.doors.close(d.id) // removed in the house: closed here as well
      }
      this.trouble = null
    } catch (err) { this.trouble = (err as Error).message }
    this.p.changed()
  }
  /** Opened or closed for changes: the house shows the same, and asks before each change again. */
  async level(d: Door): Promise<void> {
    if (d.connection === null || d.kind !== 'folder') return this.sync()
    try {
      const r = await this.call('PATCH', `/api/connections/${d.connection}`, { values: { change: d.change }, may: d.change ? 'ask' : 'look' })
      if (r.status !== 200) throw new Error(typeof r.body.error === 'string' ? r.body.error : 'The house did not take it.')
    } catch { /* what counts is decided here: the house only shows it */ }
  }
  /** The door is closed here already; the house forgets it too, when it can be reached. */
  async forget(d: Door): Promise<void> {
    if (d.connection !== null) try { await this.call('DELETE', `/api/connections/${d.connection}`) } catch { /* it leads nowhere any more */ }
  }

  /** One round: what waits is done and answered. False when the house could not be asked. */
  async once(wait = WAIT_MS): Promise<boolean> {
    const origin = this.p.origin(), doors = this.p.doors
    const r = await this.call('POST', '/api/doors/next', { computer: doors.computer, wait }, wait + 12_000)
    if (r.status !== 200 || !Array.isArray(r.body.calls)) return false
    for (const c of r.body.calls as DoorCall[]) {
      // the house this was fetched from, not one that was chosen meanwhile
      const a = await useDoor(doors, this.p.origin() === origin ? origin : null, c, this.p.hands, () => this.now())
      await this.call('POST', '/api/doors/answer', { computer: doors.computer, id: c.id, answer: a }).catch(() => { /* the agent is told that nobody knows */ })
      this.p.changed()
    }
    return true
  }
  /** Runs until stop(). With no door open for this house it asks nothing. */
  start(): void {
    if (this.running) return
    this.running = true
    this.stopNow = new AbortController()
    const sleep = this.p.sleep ?? ((ms: number) => new Promise<void>((r) => { const t = setTimeout(r, ms); this.stopNow?.signal.addEventListener('abort', () => { clearTimeout(t); r() }, { once: true }) }))
    void (async () => {
      let pause = IDLE_MS
      while (this.running) {
        if (!this.p.doors.of(this.p.origin()).length) { await sleep(IDLE_MS); continue }
        if (this.now() - this.syncedAt > (this.trouble ? IDLE_MS * 4 : SYNC_MS)) await this.sync()
        let ok = false
        try { ok = await this.once() } catch { /* the house is away */ }
        if (ok) pause = IDLE_MS
        else { await sleep(pause); pause = Math.min(pause * 2, MAX_PAUSE_MS) }
      }
    })()
  }
  stop(): void { this.running = false; this.stopNow?.abort(); this.stopNow = null }
}
