import { request, type RequestOptions } from 'node:https'
import type { IncomingMessage } from 'node:http'
import { connect, type PeerCertificate } from 'node:tls'
import type { Host, Hosts } from './pairing.ts'
import { cleanMachine, type Machine } from './machine.ts'
import { fingerprint } from './tls.ts'
import { readNeeds, without, type Needs } from './needs.ts'
import { isPlace, type Place } from './environments.ts'
import { cleanVersioned, type Versioned } from './upgrade.ts'
import { Links } from './link.ts'

export type HostStatus = { id: string; name: string; url: string; pairedAt: number; status: 'online' | 'unreachable' | 'unknown'; lastSeen: number | null; /** it calls the house itself, so the house need not reach its address */ linked: boolean; /** as it last said; null when it never did */ machine: Machine | null }
export type RemoteCreature = Record<string, unknown> & { id: string; host: string }
export type AgentResponse = { status: number; headers: IncomingMessage['headers']; stream: IncomingMessage; body(): Promise<Buffer> }

/** The observatory's side of its paired hosts: requests to them as the observatory (its client certificate), each host
 *  checked by the fingerprint it was paired with; and what each host last said it has. */
export class Federation {
  private readonly hostsReg: Hosts
  private readonly now: () => number
  private readonly seen = new Map<string, { at: number; creatures: Record<string, unknown>[] }>()
  private readonly wants = new Map<string, Needs>()
  /** how much each of a host's creatures wrote that was not read, as it was told last */
  private readonly unread = new Map<string, Map<number, number>>()
  /** what was answered on a host: a list it was asked for before that still has it */
  private readonly answered = new Map<string, Map<string, number>>()
  /** the questions for a host's list are numbered: an answer that comes late does not replace a newer one */
  private asked = 0
  private readonly heard = new Map<string, number>()
  private readonly machines = new Map<string, Machine>()
  private readonly places = new Map<string, Place>()
  private readonly versions = new Map<string, Versioned>()
  private readonly failed = new Set<string>()
  private readonly calling = new Set<string>()
  /** Takes what a host just said of its creatures, and gives back how many messages of each the owner has not read, by its
   *  number there: a host keeps no such marks itself. */
  told: ((hostId: string, creatures: Record<string, unknown>[]) => Promise<Map<number, number>>) | null = null
  /** how long a host may be silent: a stream beats every 25 s; a command waits on the host's helper (up to 130 s) */
  timeouts = { get: 60_000, other: 140_000 }
  /** the connections that hosts opened to the house themselves: used before a host's address is tried */
  readonly links: Links
  constructor(hosts: Hosts, now: () => number) { this.hostsReg = hosts; this.now = now; this.links = new Links({ pinOf: (id) => hosts.byId(id)?.fingerprint ?? null, now, came: (id) => this.back(id) }) }
  /** One that was away, or has just joined, opened a connection: it need not wait for the next round. */
  private back(id: string): void {
    if (this.calling.has(id) || (this.seen.has(id) && !this.failed.has(id))) return
    this.calling.add(id)
    void this.ask(id).finally(() => this.calling.delete(id))
  }

  /** One request to a host's API. Only what the caller passes goes: never the browser's cookie or address. */
  async request(hostId: string, method: string, path: string, headers: Record<string, string>, body?: Buffer, timeoutMs = method === 'GET' || method === 'HEAD' ? this.timeouts.get : this.timeouts.other): Promise<AgentResponse> {
    const h = this.hostsReg.byId(hostId)
    if (!h) throw new Error('no such host')
    // a connection the host opened itself, if it keeps any: the same TLS goes over it, so it is checked just the same
    const link = await this.links.take(hostId)
    const c = this.hostsReg.client()
    const u = new URL(h.url)
    const isHost = (_name: string, cert: PeerCertificate) => (cert.raw && fingerprint(cert.raw) === h.fingerprint ? undefined : new Error('not the paired host'))
    const o: RequestOptions = {
      host: u.hostname, port: Number(u.port) || 443, method, path, headers: { ...headers, ...(body ? { 'content-length': String(body.length) } : {}) },
      key: c.key, cert: c.cert, ca: c.ca,
      // the host is who it was when it paired: its certificate's fingerprint, not its name or address
      checkServerIdentity: isHost,
    }
    // a new connection each time, so every one is checked against the pin (a pooled one would not be)
    if (link) o.createConnection = () => connect({ socket: link, key: c.key, cert: c.cert, ca: c.ca, checkServerIdentity: isHost })
    else o.agent = false
    return new Promise((resolve, reject) => {
      const r = request(o, (res) => resolve({
        status: res.statusCode ?? 502, headers: res.headers, stream: res,
        body: () => new Promise((ok, no) => { const ch: Buffer[] = []; res.on('data', (x: Buffer) => ch.push(x)); res.on('end', () => ok(Buffer.concat(ch))); res.on('error', no) }),
      }))
      r.setTimeout(timeoutMs, () => r.destroy(new Error('timed out')))
      r.on('error', (err) => reject(new Error(`that host cannot be reached (${err.message})`)))
      r.end(body)
    })
  }

  /** Asks every host what it has; one that does not answer keeps what it last said. */
  async poll(): Promise<void> { await Promise.all(this.hostsReg.list().map((h: Host) => this.ask(h.id))) }
  /** The same for one: between two rounds, when somebody was born there or it has just called again. */
  async ask(id: string): Promise<void> {
    try {
      const r = await this.request(id, 'GET', '/api/creatures', { accept: 'application/json' }, undefined, 10_000)
      if (r.status !== 200) throw new Error(`status ${r.status}`)
      const v = JSON.parse((await r.body()).toString('utf8'))
      if (!this.hostsReg.byId(id)) return // taken out meanwhile
      this.seen.set(id, { at: this.now(), creatures: Array.isArray(v?.creatures) ? v.creatures : [] })
      this.failed.delete(id)
      let unread = new Map<number, number>()
      try { unread = await this.told?.(id, this.seen.get(id)!.creatures) ?? unread } catch (err) { console.error('web: the chat of a paired host', (err as Error).message) }
      await Promise.all([this.askNeeds(id, unread), this.askMachine(id)])
    } catch { if (this.hostsReg.byId(id)) this.failed.add(id) }
  }

  /** What its creatures need the person for. A host from before there was such a list has none. */
  private async askNeeds(id: string, unread: Map<number, number>): Promise<void> {
    const n = ++this.asked
    this.unread.set(id, unread)
    const wrote = [...unread].filter(([, n]) => n > 0).map(([c, n]) => `${c}:${n}`).join(',')
    try {
      const r = await this.request(id, 'GET', `/api/needs${wrote ? `?wrote=${wrote}` : ''}`, { accept: 'application/json' }, undefined, 25_000)
      const said = r.status === 200 ? readNeeds(JSON.parse((await r.body()).toString('utf8'))) : null
      if (r.status !== 200) r.stream.resume()
      if (n < (this.heard.get(id) ?? 0)) return
      this.heard.set(id, n)
      const answered = this.answered.get(id)
      // a list that was asked for after an answer knows of it
      for (const [need, at] of answered ?? []) if (at < n) answered!.delete(need)
      if (said) this.wants.set(id, answered?.size ? without(said, new Set(answered.keys())) : said)
      else this.wants.delete(id)
    } catch { /* it keeps what it last said */ }
  }
  /** What computer it is. A host from before it could say so answers 404. */
  private async askMachine(id: string): Promise<void> {
    try {
      const r = await this.request(id, 'GET', '/api/machine', { accept: 'application/json' }, undefined, 10_000)
      if (r.status !== 200) return void r.stream.resume()
      const said: unknown = JSON.parse((await r.body()).toString('utf8'))
      const m = cleanMachine(said)
      if (m) this.machines.set(id, m)
      const place = (said as { place?: unknown } | null)?.place
      if (isPlace(place)) this.places.set(id, place)
      this.versions.set(id, cleanVersioned(said))
    } catch { /* it keeps what it last said */ }
  }
  /** One thing that waited on a host was answered: it is off the list now, not when the host is asked next. */
  settled(id: string, need: string): void {
    const l = this.answered.get(id) ?? new Map<string, number>()
    this.answered.set(id, l.set(need, this.asked))
    const had = this.wants.get(id)
    if (had) this.wants.set(id, without(had, new Set([need])))
  }
  /** Asks one host again what needs the person, after something was done there. */
  async look(id: string): Promise<void> { if (this.hostsReg.byId(id)) await this.askNeeds(id, this.unread.get(id) ?? new Map()) }
  needs(hostId: string): Needs | null { return this.wants.get(hostId) ?? null }
  /** What kind of place a host said it is; null when it is from before it could. */
  place(hostId: string): Place | null { return this.places.get(hostId) ?? null }
  /** Which version a host said it runs, and whether it can upgrade itself; nulls when it is from before it could say. */
  versioned(hostId: string): Versioned { return this.versions.get(hostId) ?? { version: null, upgrades: false, upgrade: null } }
  /** Asks a host to bring itself to a newer version, and notes what it answers until it is asked again. */
  async upgrade(hostId: string, version: string): Promise<{ status: number; body: Record<string, unknown> }> {
    const r = await this.request(hostId, 'POST', '/api/upgrade', { 'content-type': 'application/json', accept: 'application/json' }, Buffer.from(JSON.stringify({ version })), 30_000)
    let body: Record<string, unknown> = {}
    try { body = JSON.parse((await r.body()).toString('utf8')) } catch { /* an older one answers with a page */ }
    if (r.status === 200) await this.askMachine(hostId)
    return { status: r.status, body }
  }

  hosts(): HostStatus[] {
    return this.hostsReg.list().map((h) => {
      const s = this.seen.get(h.id)
      return { id: h.id, name: h.name, url: h.url, pairedAt: h.pairedAt, status: this.failed.has(h.id) ? 'unreachable' : s ? 'online' : 'unknown', lastSeen: s?.at ?? null, linked: this.links.linked(h.id), machine: this.machines.get(h.id) ?? null }
    })
  }

  /** Every paired host's creatures, by global id. */
  creatures(): RemoteCreature[] {
    return this.hostsReg.list().flatMap((h) => (this.seen.get(h.id)?.creatures ?? []).flatMap((c) => {
      const n = Number(c.id)
      return Number.isInteger(n) && n > 0 ? [{ ...c, id: `${h.id}:${n}`, host: h.id }] : []
    }))
  }

  /** A host was removed: tell it, if it listens, and forget what it said. */
  async forget(hostId: string): Promise<void> {
    try {
      const r = await this.request(hostId, 'POST', '/api/agent/forget', { 'content-type': 'application/json' }, Buffer.from('{}'), 5000)
      r.stream.resume()
      if (r.status !== 200) throw new Error(`it answered ${r.status}`)
    } catch (err) { console.error(`web: ${hostId} could not be told that it is out of the house:`, (err as Error).message) /* it is forgotten here either way */ }
    this.links.forget(hostId)
    this.seen.delete(hostId)
    this.versions.delete(hostId)
    this.wants.delete(hostId)
    this.machines.delete(hostId)
    this.places.delete(hostId)
    this.failed.delete(hostId)
  }
}
