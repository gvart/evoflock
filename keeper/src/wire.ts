import { connect as connectPlain, type Socket } from 'node:net'
import { connect as connectTls } from 'node:tls'
import { Refused } from './formats.ts'

/** A line to a mail server, always encrypted: from the first byte, or after both sides agreed to it and before anything is
 *  said that matters. Reads lines and counted bytes. */
export type Server = { host: string; port: number; /** the encryption begins on request */ later: boolean }
const MAX_LINE = 1024 * 1024
const NL = 10

/** "mail.example.org" or "mail.example.org:1993" */
export function serverOf(text: string, port: number, later: number[]): Server | null {
  const m = /^([a-z0-9]([a-z0-9.-]{0,250}[a-z0-9])?)(?::(\d{1,5}))?$/i.exec(text.trim()), n = m?.[3] ? Number(m[3]) : port
  return m && n > 0 && n < 65536 ? { host: m[1]!.toLowerCase(), port: n, later: later.includes(n) } : null
}

export class Wire {
  #sock: Socket
  #have: Buffer = Buffer.alloc(0)
  #queue: Buffer[] = []
  #wake: (() => void) | null = null
  #over: Error | null = null
  #read = 0
  readonly #max: number
  readonly #signal: AbortSignal
  readonly #stop = () => { this.#end(new Error('stopped')); this.#sock.destroy() }

  private constructor(sock: Socket, signal: AbortSignal, max: number) {
    this.#sock = sock; this.#signal = signal; this.#max = max
    signal.addEventListener('abort', this.#stop, { once: true })
    this.#listen()
  }
  /** `max`: the most bytes that are read in all. */
  static async open(s: Server, signal: AbortSignal, max: number): Promise<Wire> {
    signal.throwIfAborted()
    const sock = s.later ? connectPlain({ host: s.host, port: s.port }) : connectTls({ host: s.host, port: s.port, servername: s.host })
    await ready(sock, s.later ? 'connect' : 'secureConnect', signal)
    return new Wire(sock, signal, max)
  }
  #listen(): void {
    this.#sock.on('data', (b: Buffer) => {
      this.#read += b.length
      if (this.#read > this.#max) { this.#end(new Refused(502, 'its answer is too long')); this.#sock.destroy(); return }
      this.#queue.push(b); this.#wake?.()
    })
    this.#sock.on('error', (err) => this.#end(err))
    this.#sock.on('close', () => this.#end(Object.assign(new Error('closed'), { code: 'ECONNRESET' })))
  }
  #end(err: Error): void { this.#over ??= err; this.#wake?.() }
  async #more(): Promise<Buffer> {
    while (!this.#queue.length) {
      if (this.#over) throw this.#over
      await new Promise<void>((r) => { this.#wake = r })
      this.#wake = null
    }
    return this.#queue.shift()!
  }
  /** One line without its end, a character for each byte. */
  async line(): Promise<string> {
    let from = 0
    for (;;) {
      const i = this.#have.indexOf(NL, from)
      if (i >= 0) { const l = this.#have.toString('latin1', 0, i).replace(/\r$/, ''); this.#have = this.#have.subarray(i + 1); return l }
      if (this.#have.length > MAX_LINE) throw new Refused(502, 'it answered in a form that cannot be read')
      from = this.#have.length
      this.#have = Buffer.concat([this.#have, await this.#more()])
    }
  }
  async bytes(n: number): Promise<Buffer> {
    if (n > this.#max) throw new Refused(502, 'its answer is too long')
    const parts = [this.#have]
    for (let size = this.#have.length; size < n;) { const b = await this.#more(); parts.push(b); size += b.length }
    const all = Buffer.concat(parts)
    this.#have = all.subarray(n)
    return all.subarray(0, n)
  }
  write(b: string | Buffer): void { if (this.#over) throw this.#over; this.#sock.write(b) }
  /** From here on encrypted. What came before that must not count as said after it. */
  async encrypt(host: string): Promise<void> {
    if (this.#have.length || this.#queue.length) throw new Refused(502, 'it said more than it should before the encryption began')
    const plain = this.#sock
    plain.removeAllListeners('data'); plain.removeAllListeners('error'); plain.removeAllListeners('close')
    const sock = connectTls({ socket: plain, servername: host })
    this.#sock = sock
    await ready(sock, 'secureConnect', this.#signal)
    this.#listen()
  }
  close(): void { this.#signal.removeEventListener('abort', this.#stop); this.#sock.on('error', () => {}); this.#sock.destroy() }
}
const ready = (sock: Socket, event: string, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const bad = (err?: unknown) => { signal.removeEventListener('abort', stop); sock.destroy(); reject(err instanceof Error ? err : Object.assign(new Error('closed'), { code: 'ECONNRESET' })) }
  const stop = () => bad(new Error('stopped'))
  signal.addEventListener('abort', stop, { once: true })
  sock.once('error', bad); sock.once('close', bad)
  sock.once(event, () => { signal.removeEventListener('abort', stop); sock.off('error', bad); sock.off('close', bad); resolve() })
})
