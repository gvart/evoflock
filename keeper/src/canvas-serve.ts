import { randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Now } from './clock.ts'

/** A creature's canvas is a stranger's program in the browser of whoever looks. It is served from a path of its own, given
 *  out after login for a short time, with headers that leave it no way out: neither to the network nor to the observatory.
 *  The first three functions also travel, as source, to where the picture is made: they use nothing from outside themselves. */

/** What every file of a canvas is served with. `base` is the full address of its folder: never 'self', which is all of this server. */
export function canvasHeaders(base: string): Record<string, string> {
  const own = (extra: string) => `${base} ${extra}`
  const off = ['accelerometer', 'ambient-light-sensor', 'bluetooth', 'browsing-topics', 'camera', 'clipboard-read', 'clipboard-write', 'display-capture', 'encrypted-media', 'fullscreen',
    'gamepad', 'geolocation', 'gyroscope', 'hid', 'identity-credentials-get', 'idle-detection', 'local-fonts', 'magnetometer', 'microphone', 'midi', 'otp-credentials', 'payment', 'picture-in-picture',
    'publickey-credentials-create', 'publickey-credentials-get', 'screen-wake-lock', 'serial', 'storage-access', 'usb', 'web-share', 'window-management', 'xr-spatial-tracking']
  return {
    'content-security-policy': [
      "default-src 'none'", `script-src ${own("'unsafe-inline' data: blob:")}`, `style-src ${own("'unsafe-inline' data: blob:")}`,
      ...['img', 'media', 'font'].map((k) => `${k}-src ${own('data: blob:')}`),
      ...['connect', 'frame', 'worker', 'object', 'manifest'].map((k) => `${k}-src 'none'`), "form-action 'none'", "base-uri 'none'", "frame-ancestors 'self'", "webrtc 'block'", 'sandbox allow-scripts',
    ].join('; '),
    // what the policy does not cover (WebRTC, name lookups, connections made ahead) ends here, in browsers that know it
    'connection-allowlist': `("${base}*")`,
    // the frame has an origin of its own, so its fonts and modules come from "elsewhere"
    'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin', 'cross-origin-opener-policy': 'same-origin', 'origin-agent-cluster': '?1',
    'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'x-dns-prefetch-control': 'off', 'cache-control': 'no-store',
    'permissions-policy': off.map((k) => `${k}=()`).join(', '),
  }
}

export function canvasType(name: string): string {
  const T: Record<string, string> = {
    html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
    json: 'application/json', txt: 'text/plain; charset=utf-8', vtt: 'text/vtt', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
    avif: 'image/avif', ico: 'image/x-icon', mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', flac: 'audio/flac',
    mp4: 'video/mp4', webm: 'video/webm', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  }
  return T[name.toLowerCase().split('.').pop() ?? ''] ?? 'application/octet-stream'
}

/** The file an address asks for, from the address as it was sent: null for anything that is not plainly a way down. */
export function canvasPath(raw: string): string | null {
  if (/\\|%(2e|2f|5c|00)/i.test(raw)) return null
  let rel: string
  try { rel = decodeURIComponent(raw) } catch { return null }
  if (rel === '' || rel.endsWith('/')) rel += 'index.html'
  return rel.split('/').every((p) => p !== '' && !p.startsWith('.') && !/[\\\0]/.test(p)) ? rel : null
}

/** The host a request came to, when it can stand in a policy. */
export const plainHost = (h: string | undefined): string | null => (h !== undefined && /^[\w.-]+(:\d+)?$/.test(h) ? h : null)

const LIVE_MS = 30 * 60_000
const DOT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const NOTHING = { 'content-security-policy': "default-src 'none'; sandbox", 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' }

type Read = (rel: string) => Promise<Buffer | null>

export class LiveCanvases {
  private readonly given = new Map<string, { origin: string; version: string; until: number; read: Read; last?: Promise<Buffer | null> }>()
  private readonly now: Now
  constructor(now: Now) { this.now = now }

  /** An address for this version, for whoever has logged in at `origin`. Its files come without the login: the address is all there is. */
  give(origin: string, version: string, read: Read, page = 'index.html'): string {
    for (const [t, g] of this.given) if (g.until <= this.now()) this.given.delete(t)
    const token = randomBytes(16).toString('hex')
    this.given.set(token, { origin, version, until: this.now() + LIVE_MS, read })
    return `/canvas/${token}/${version}/${page.split('/').map(encodeURIComponent).join('/')}`
  }

  /** Answers everything under /canvas/. Never with a redirect. */
  async answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = (req.url ?? '').split('?')[0]!
    // a page is only for a frame. Over plain http the browser does not say what it is for
    const dest = req.headers['sec-fetch-dest']
    const framed = dest === undefined || dest === 'iframe'
    const no = (headers: Record<string, string> = NOTHING) => { res.writeHead(404, headers); res.end() }
    if (req.method !== 'GET') return no()
    const probe = /^\/canvas\/probe\/(on|off|dot\.png)$/.exec(url)?.[1]
    if (probe === 'dot.png') { res.writeHead(200, { ...NOTHING, 'content-type': 'image/png' }); return void res.end(DOT) }
    if (probe) return framed ? probePage(res, probe === 'on', plainHost(req.headers.host)) : no()
    const m = /^\/canvas\/([0-9a-f]{32})\/(\d+)\/(.*)$/.exec(url)
    const g = m && this.given.get(m[1]!)
    if (!g || g.version !== m[2] || g.until <= this.now()) return no()
    const headers = canvasHeaders(`${g.origin}/canvas/${m[1]}/${g.version}/`)
    const rel = canvasPath(m[3]!)
    const type = rel === null ? '' : canvasType(rel)
    if (rel === null || dest === 'document' || (type.startsWith('text/html') && !framed)) return no(headers)
    // one at a time for each address, and none that nobody waits for: a page can ask for far more than it takes
    const data = await (g.last = (g.last ?? Promise.resolve(null)).catch(() => null).then(() => (res.destroyed ? null : g.read(rel))))
    if (res.destroyed) return
    if (!data) return no(headers)
    res.writeHead(200, { ...headers, 'content-type': type, 'content-length': String(data.length) })
    res.end(data)
  }
}

/** Two frames tell whether this browser closes a page in: a picture that the policy allows must load in the one without the
 *  list of allowed connections, and not in the one whose list is empty. */
function probePage(res: ServerResponse, on: boolean, host: string | null): void {
  res.writeHead(200, {
    ...NOTHING, 'content-type': 'text/html; charset=utf-8', 'referrer-policy': 'no-referrer',
    'content-security-policy': `default-src 'none'; script-src 'unsafe-inline'; img-src ${host ? `${host}/canvas/probe/dot.png` : "'none'"}; frame-ancestors 'self'; sandbox allow-scripts`,
    ...(on ? { 'connection-allowlist': '()' } : {}),
  })
  res.end(`<!doctype html><script>const i = new Image(), say = (v) => parent.postMessage(v, '*'); i.onload = () => say('loaded'); i.onerror = () => say('blocked'); i.src = 'dot.png?' + Math.random()</script>`)
}
