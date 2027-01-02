import type { IncomingMessage, ServerResponse } from 'node:http'

/** What the page sends with each change, a new one for each press. Pressed again because no answer came, it is the same one. */
export const ONCE = 'x-evoflock-once'
const KEY = /^[\w-]{8,64}$/
const KEEP_MS = 3_600_000, MOST = 300, LARGEST = 512 * 1024
type Sent = { status: number; head: Record<string, string | number | string[]>; body: string | Buffer }

/** A change whose answer got lost on the way is not made a second time when it is asked for again: the answer of the first is given. */
export class Once {
  private readonly kept = new Map<string, { at: number; sent: Promise<Sent | null> }>()
  private readonly now: () => number
  constructor(now: () => number) { this.now = now }

  /** True: it was made before, and is answered here. Asked only for who is signed in. */
  async again(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    const mark = req.headers[ONCE]
    if (req.method === 'GET' || req.method === 'HEAD' || typeof mark !== 'string' || !KEY.test(mark)) return false
    const key = `${req.method} ${path} ${mark}`
    for (const [k, v] of this.kept) { if (this.now() - v.at < KEEP_MS && this.kept.size < MOST) break; this.kept.delete(k) }
    const had = this.kept.get(key)
    if (had) {
      req.resume()
      // the first may still be at it
      const sent = await had.sent
      if (sent) { res.writeHead(sent.status, sent.head); res.end(sent.body); return true }
      // that one came to nothing, and its body is read already
      res.writeHead(503, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      res.end('{"ok":false,"error":"it did not work; try it again"}')
      return true
    }
    this.kept.set(key, { at: this.now(), sent: this.answerOf(res, () => this.kept.delete(key)) })
    return false
  }

  /** What is answered. Null for a failure of this house and for what is no plain answer: those are forgotten, so that it can be tried again. */
  private answerOf(res: ServerResponse, forget: () => void): Promise<Sent | null> {
    return new Promise((done) => {
      const head = res.writeHead.bind(res), end = res.end.bind(res), write = res.write.bind(res)
      let plain = true, said: Sent['head'] = {}
      const over = (sent: Sent | null) => { if (!sent) forget(); done(sent) }
      res.writeHead = ((status: number, ...a: unknown[]) => { const h = a.at(-1); if (typeof h === 'object' && h !== null && !Array.isArray(h)) said = { ...h } as Sent['head']; return (head as (...x: unknown[]) => ServerResponse)(status, ...a) }) as typeof res.writeHead
      res.write = ((...a: unknown[]) => { plain = false; return (write as (...x: unknown[]) => boolean)(...a) }) as typeof res.write
      res.end = ((...a: unknown[]) => {
        const b = typeof a[0] === 'string' || Buffer.isBuffer(a[0]) ? a[0] : ''
        over(plain && res.statusCode < 500 && b.length <= LARGEST ? { status: res.statusCode, head: said, body: b } : null)
        return (end as (...x: unknown[]) => ServerResponse)(...a)
      }) as typeof res.end
    })
  }
}
