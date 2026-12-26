import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { boardServerCert, ensureCa, fingerprint, newCsr, signCsr } from './tls.ts'

/** A host the observatory is paired with. */
export type Host = { id: string; name: string; url: string; fingerprint: string; pairedAt: number }
export type PairRequest = { csr: string; url: string; name: string; mac: string }
export type PairReply = { hostId: string; cert: string; ca: string; clientFingerprint: string; boardPort: number; boardFingerprint: string; mac: string }

export const CODE_MS = 10 * 60_000
/** a code for several computers: long enough to go round a room of them */
export const MANY_MS = 60 * 60_000
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ' // Crockford: no I, L, O, U
const norm = (code: string) => code.toUpperCase().replace(/[^0-9A-Z]/g, '')
const mac = (code: string, parts: (string | number)[]) => createHmac('sha256', norm(code)).update(parts.map(String).join('\n')).digest('hex')
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
const replyParts = (r: Omit<PairReply, 'mac'>) => [r.hostId, r.cert, r.ca, r.clientFingerprint, r.boardPort, r.boardFingerprint]

/** What the agent sends: its request, its address and name, and proof it holds the code. The code itself stays home. */
export function pairRequest(code: string, csr: string, url: string, name: string): PairRequest {
  return { csr, url, name, mac: mac(code, [csr, url, name]) }
}

/** The observatory's reply, checked against the code: only the code holder could have made it. */
export function checkReply(code: string, r: PairReply): Omit<PairReply, 'mac'> {
  if (typeof r?.mac !== 'string' || !same(r.mac, mac(code, replyParts(r)))) throw new Error('that reply is not from the observatory the code came from')
  const { mac: _, ...rest } = r
  return rest
}

/** The observatory's side: one-time codes, the paired hosts (KEEPER_DATA/hosts.json) and its own CA and client certificate. */
export class Hosts {
  private readonly pending = new Map<string, { until: number; many: boolean }>()
  private readonly dir: string
  private readonly tlsDir: string
  private readonly now: () => number
  private readonly o: { boardPort: number }
  constructor(dir: string, now: () => number, o: { boardPort: number }) {
    this.dir = dir; this.now = now; this.o = o
    this.tlsDir = join(dir, 'tls')
  }

  private file() { return join(this.dir, 'hosts.json') }
  private read(): { next: number; hosts: Host[] } {
    try { const v = JSON.parse(readFileSync(this.file(), 'utf8')); return { next: Number(v.next) || 1, hosts: Array.isArray(v.hosts) ? v.hosts : [] } } catch { return { next: 1, hosts: [] } }
  }
  private write(v: { next: number; hosts: Host[] }) {
    mkdirSync(this.dir, { recursive: true })
    const tmp = `${this.file()}.tmp`
    writeFileSync(tmp, JSON.stringify(v, null, 2), { mode: 0o640 })
    chmodSync(tmp, 0o640)
    renameSync(tmp, this.file())
  }

  list(): Host[] { return this.read().hosts }
  byId(id: string): Host | null { return this.list().find((h) => h.id === id) ?? null }
  byFingerprint(fp: string): Host | null { return this.list().find((h) => h.fingerprint === fp) ?? null }

  /** The observatory's own client certificate, which agents pin; made with the CA the first time. */
  client(): { key: string; cert: string; ca: string } {
    const ca = ensureCa(this.tlsDir).cert
    const key = join(this.tlsDir, 'client.key'), crt = join(this.tlsDir, 'client.crt')
    if (!existsSync(crt)) {
      const c = newCsr('observatory')
      writeFileSync(key, c.key, { mode: 0o600 })
      writeFileSync(crt, signCsr(this.tlsDir, c.csr))
    }
    return { key: readFileSync(key, 'utf8'), cert: readFileSync(crt, 'utf8'), ca }
  }

  /** `many`: one code for several computers, good for an hour; else it works once, for ten minutes. */
  newCode(o: { many?: boolean } = {}): { code: string; expiresAt: number; many: boolean } {
    const t = this.now(), many = o.many === true
    for (const [c, p] of this.pending) if (p.until <= t) this.pending.delete(c)
    const raw = Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
    const expiresAt = t + (many ? MANY_MS : CODE_MS)
    this.pending.set(raw, { until: expiresAt, many })
    return { code: `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`, expiresAt, many }
  }

  /** A host asks to pair: the code it proves it holds is used up, its request is signed, and it is pinned. */
  accept(b: PairRequest): PairReply {
    const t = this.now()
    const code = [...this.pending].find(([c, p]) => p.until > t && typeof b?.mac === 'string' && typeof b.csr === 'string' && typeof b.url === 'string' && typeof b.name === 'string' && same(b.mac, mac(c, [b.csr, b.url, b.name])))?.[0]
    if (!code) throw new Error('that code is wrong, used or too old')
    let url: URL
    try { url = new URL(b.url) } catch { throw new Error('url must be https://host:port') }
    if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.username) throw new Error('url must be https://host:port')
    const name = b.name.trim().slice(0, 60) || url.hostname
    if (!this.pending.get(code)!.many) this.pending.delete(code)
    const cert = (ensureCa(this.tlsDir), signCsr(this.tlsDir, b.csr))
    const all = this.read()
    // the same computer once more, as when it was installed again: it stays who it was, and so do those who live there
    const was = all.hosts.find((h) => h.url === url.origin && h.name === name)
    const host: Host = { id: was?.id ?? `h${all.next}`, name, url: url.origin, fingerprint: fingerprint(cert), pairedAt: t }
    this.write({ next: was ? all.next : all.next + 1, hosts: was ? all.hosts.map((h) => (h === was ? host : h)) : [...all.hosts, host] })
    const r = { hostId: host.id, cert, ca: this.client().ca, clientFingerprint: fingerprint(this.client().cert), boardPort: this.o.boardPort, boardFingerprint: fingerprint(boardServerCert(this.tlsDir).cert) }
    return { ...r, mac: mac(code, replyParts(r)) }
  }

  /** Unpaired: its pin is forgotten, so neither the board nor the observatory will talk to it again. */
  remove(id: string): boolean {
    const all = this.read()
    if (!all.hosts.some((h) => h.id === id)) return false
    this.write({ next: all.next, hosts: all.hosts.filter((h) => h.id !== id) })
    return true
  }
}
