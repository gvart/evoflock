import { createSign, createVerify, X509Certificate } from 'node:crypto'
import { request as plain, type IncomingMessage } from 'node:http'
import { request as secure } from 'node:https'
import type { Socket } from 'node:net'
import type { Duplex } from 'node:stream'
import { fingerprint } from './tls.ts'

// A paired computer that the house cannot reach: behind a home router, or with an address that changes. It calls the house
// itself and keeps a few connections open. When the house has something to ask, it takes one of them and speaks over it just
// as it would over a connection of its own making: TLS inside, the house as the client with its certificate, the computer
// answering with the one it was paired with. So a connection that somebody else opened in its name is of no use to them.

export const LINK = 'evoflock-link', LINK_PATH = '/api/hosts/link'
const GO = 'GO\n', OK = 'OK\n'
/** how far the clocks of the two may be apart */
const CLOCKS = 10 * 60_000
const words = (hostId: string, at: string) => `${LINK}\n${hostId}\n${at}`

/** What a paired computer sends along when it opens a connection for the house: who it is, and its key's word for it. This
 *  only keeps strangers from filling the house with connections; whom the house speaks to is settled by the TLS inside. */
export function linkProof(hostId: string, key: string, cert: string, now: number): Record<string, string> {
  const at = String(now)
  return { 'x-link-host': hostId, 'x-link-at': at, 'x-link-cert': Buffer.from(cert).toString('base64'), 'x-link-proof': createSign('sha256').update(words(hostId, at)).sign(key, 'base64') }
}
/** The paired computer that opened it, or null. `pinOf`: the fingerprint a host was paired with. */
export function checkProof(headers: IncomingMessage['headers'], pinOf: (hostId: string) => string | null, now: number): string | null {
  const one = (k: string) => (typeof headers[k] === 'string' ? headers[k] as string : '')
  const id = one('x-link-host'), at = one('x-link-at'), cert = one('x-link-cert'), proof = one('x-link-proof')
  if (!/^h\d{1,6}$/.test(id) || !/^\d{1,16}$/.test(at) || !cert || cert.length > 8000 || !proof || proof.length > 2000) return null
  if (Math.abs(now - Number(at)) > CLOCKS) return null
  const pin = pinOf(id)
  if (!pin) return null
  try {
    const pem = Buffer.from(cert, 'base64').toString('utf8')
    if (fingerprint(pem) !== pin) return null
    return createVerify('sha256').update(words(id, at)).verify(new X509Certificate(pem).publicKey, proof, 'base64') ? id : null
  } catch { return null }
}

/** Reads exactly the three letters the other side says first, and nothing after them. */
function hear(s: Socket, want: string, ms: number): Promise<boolean> {
  return new Promise((done) => {
    const end = (ok: boolean) => { clearTimeout(t); s.off('readable', read); s.off('close', gone); s.off('error', gone); done(ok) }
    const read = () => { const b = s.read(want.length) as Buffer | null; if (b) end(b.toString('latin1') === want) }
    const gone = () => end(false)
    // 0: as long as it takes
    const t = ms ? setTimeout(gone, ms) : undefined
    s.on('readable', read); s.once('close', gone); s.once('error', gone)
    read()
  })
}

/** The house's side: the connections that paired computers opened and that wait to be used. */
export class Links {
  private readonly idle = new Map<string, Socket[]>()
  private readonly waiting = new Map<string, ((s: Socket) => void)[]>()
  private readonly last = new Map<string, number>()
  private readonly o: { pinOf(hostId: string): string | null; now(): number; most?: number; /** a paired computer opened one */ came?(hostId: string): void }
  constructor(o: Links['o']) { this.o = o }

  /** A request to open one, on the house's own port. Answers it, and keeps the connection if it is from a paired computer. */
  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const no = (status: string) => { socket.on('error', () => {}); socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`) }
    if ((req.url ?? '').split('?')[0] !== LINK_PATH || String(req.headers.upgrade).toLowerCase() !== LINK) return no('404 Not Found')
    const id = head.length ? null : checkProof(req.headers, this.o.pinOf, this.o.now())
    if (!id) return no('403 Forbidden')
    const s = socket as Socket
    s.write(`HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: ${LINK}\r\n\r\n`)
    s.setKeepAlive(true, 20_000)
    this.last.set(id, this.o.now())
    setImmediate(() => this.o.came?.(id))
    const next = this.waiting.get(id)?.shift()
    if (next) return next(s)
    const list = this.idle.get(id) ?? []
    this.idle.set(id, list)
    const out = () => { const i = list.indexOf(s); if (i >= 0) list.splice(i, 1) }
    // it waits in silence: whatever comes before the house spoke ends it
    const stop = () => { out(); s.destroy() }
    s.once('close', out); s.once('error', stop); s.once('end', stop); s.once('readable', () => { if (list.includes(s)) stop() })
    list.push(s)
    while (list.length > (this.o.most ?? 8)) list[0]!.destroy(), list.shift()
  }

  /** Whether this computer called lately: then the house waits a moment for a connection from it before trying its address. */
  linked(hostId: string): boolean { return (this.idle.get(hostId)?.length ?? 0) > 0 || this.o.now() - (this.last.get(hostId) ?? -Infinity) < 5 * 60_000 }

  /** One connection to speak over, told that its turn has come; null when the computer does not call. */
  async take(hostId: string, waitMs = 4000): Promise<Socket | null> {
    for (let tries = 0; tries < 4; tries++) {
      const list = this.idle.get(hostId)
      let s = list?.pop() ?? null
      if (s) { s.removeAllListeners('close'); s.removeAllListeners('end'); s.removeAllListeners('readable'); s.removeAllListeners('error') }
      else if (this.linked(hostId)) s = await new Promise<Socket | null>((done) => {
        const mine = (x: Socket) => { clearTimeout(t); done(x) }
        const q = this.waiting.get(hostId) ?? []
        this.waiting.set(hostId, q)
        const t = setTimeout(() => { const i = q.indexOf(mine); if (i >= 0) q.splice(i, 1); done(null) }, waitMs)
        q.push(mine)
      })
      if (!s) return null
      if (s.destroyed) continue
      s.on('error', () => {})
      s.write(GO)
      if (await hear(s, OK, 5000)) return s
      s.destroy()
    }
    return null
  }

  /** A computer left the house: what it opened is closed. */
  forget(hostId: string): void {
    for (const s of this.idle.get(hostId) ?? []) s.destroy()
    this.idle.delete(hostId); this.last.delete(hostId)
  }
  close(): void { for (const id of [...this.idle.keys()]) this.forget(id) }
}

/** The paired computer's side: keeps a few connections to the house open, and hands each one over when the house takes it.
 *  `give` gets a connection on which the house is about to begin TLS, as if it had just come in from outside. */
export function keepLinks(o: { state(): { hostId: string; observatory: string } | null; tls(): { key: string; cert: string } | null; give(s: Socket): void; now?: () => number; idle?: number; /** an idle one is opened anew after this long, as routers forget silent connections */ freshMs?: number; log?: (line: string) => void }): { close(): void } {
  const want = o.idle ?? 4, fresh = o.freshMs ?? 4 * 60_000, now = o.now ?? Date.now
  const open = new Set<Socket>(), timers = new Set<NodeJS.Timeout>()
  let closed = false, opening = 0, wait = 1000, said = ''
  const later = (fn: () => void, ms: number) => { const t = setTimeout(() => { timers.delete(t); fn() }, ms); t.unref(); timers.add(t) }
  const say = (line: string) => { if (line !== said) { said = line; o.log?.(line) } }
  const fill = () => { while (!closed && open.size + opening < want) one() }
  const failed = (why: string) => { opening--; say(`the house takes no connection from here (${why}); trying again`); later(fill, wait); wait = Math.min(wait * 2, 60_000) }
  function one() {
    const st = o.state(), tls = o.tls()
    if (!st || !tls) return void later(fill, 5000)
    opening++
    let u: URL
    try { u = new URL(LINK_PATH, st.observatory) } catch { return failed('its address can’t be read') }
    const req = (u.protocol === 'https:' ? secure : plain)(u, { method: 'GET', agent: false, headers: { connection: 'Upgrade', upgrade: LINK, ...linkProof(st.hostId, tls.key, tls.cert, now()) } })
    req.setTimeout(20_000, () => req.destroy(new Error('timed out')))
    req.on('error', (err) => failed(err.message))
    // a house from before it took such connections answers like any page
    req.on('response', (res) => { res.resume(); req.destroy(); opening--; say(`the house takes no connection from here (it answered ${res.statusCode})`); later(fill, 5 * 60_000) })
    req.on('upgrade', (_res, socket: Socket, head) => {
      opening--
      if (closed) return void socket.destroy()
      // the house may take it in the same breath as it answers
      if (head.length) socket.unshift(head)
      wait = 1000; say('connected to the house')
      socket.setTimeout(0); socket.setKeepAlive(true, 20_000)
      open.add(socket)
      const t = setTimeout(() => socket.destroy(), fresh + Math.floor(Math.random() * 20_000)); t.unref()
      const gone = () => { clearTimeout(t); if (open.delete(socket)) later(fill, 200) }
      socket.once('close', gone); socket.on('error', () => {})
      void hear(socket, GO, 0).then((go) => {
        if (!go || closed) return void socket.destroy()
        // the house took it: it is no longer one of those that wait, and another is opened in its place
        clearTimeout(t); socket.off('close', gone); open.delete(socket); fill()
        socket.write(OK)
        o.give(socket)
      })
    })
    req.end()
  }
  fill()
  return { close() { closed = true; for (const t of timers) clearTimeout(t); for (const s of open) s.destroy() } }
}
