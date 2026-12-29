import { createServer, type Server } from 'node:http'

/** The end of a sign-in at Google. Google sends the browser only to this very computer, and the house may live on another one: so the
 *  app waits here for that one visit, and sends the browser on to the house. What it carries is worth nothing without
 *  what the house kept, and without the word of this one sign-in nothing is sent on. */
const PORT = 1456, WAIT_MS = 20 * 60_000
const PATHS = ['/auth/in', '/auth/google']
export type WayBack = { path: string; state: string }
/** What a page that is about to open says of its way back; null when that does not end here. */
export function wayBackOf(url: string, port = PORT): WayBack | null {
  const q = URL.parse(url)?.searchParams, to = URL.parse(q?.get('redirect_uri') ?? ''), state = q?.get('state')
  return to && state && to.origin === `http://127.0.0.1:${port}` && PATHS.includes(to.pathname) && !to.search ? { path: to.pathname, state } : null
}
export class Waits {
  private server: Server | null = null
  private timer: NodeJS.Timeout | undefined
  private readonly port: number
  constructor(port = PORT) { this.port = port }
  /** Waits for it. `origin`: where the house is. Where something else has the port, the person pastes the address, as in a browser. */
  async for(url: string, origin: string | null): Promise<boolean> {
    const way = wayBackOf(url, this.port)
    if (!way || !origin) return false
    await this.stop()
    const s = this.server = createServer((req, res) => {
      const u = URL.parse(req.url ?? '', 'http://127.0.0.1')
      if (req.method !== 'GET' || req.headers.host !== `127.0.0.1:${this.port}` || u?.pathname !== way.path || u.searchParams.get('state') !== way.state) { res.writeHead(404, { 'content-type': 'text/plain' }).end('There is nothing here.'); return }
      res.writeHead(302, { location: `${origin}${way.path}${u.search}`, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', connection: 'close' }).end(() => { void this.stop() })
    })
    return new Promise((done) => {
      s.once('error', () => { if (this.server === s) this.server = null; done(false) })
      s.listen(this.port, '127.0.0.1', () => { this.timer = setTimeout(() => { void this.stop() }, WAIT_MS); this.timer.unref(); done(true) })
    })
  }
  stop(): Promise<void> {
    clearTimeout(this.timer)
    const s = this.server
    this.server = null
    return new Promise((done) => { if (!s?.listening) return done(); s.close(() => done()); s.closeIdleConnections() })
  }
}
