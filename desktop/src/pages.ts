// The page in the window is the app's own, packed with it. The house, on this computer or another, only answers what the page
// asks. To the page nothing is different: it has the address of the house, so the house's login, files and rules stay as
// they are in a browser. Of a house only the answer of its first page counts: whether it is there, and which version it is.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { WebContents } from 'electron'
import { sameOrigin } from './address.ts'
import { compare } from './updates.ts'

/** The files of the page, by the same names as in keeper/src/web.ts: none leads out of its folder. */
const PAGE = /^\/((?:[a-z][a-z0-9-]*\/)?[a-z][a-z0-9-]*\.(js|css|html|svg|woff2|mp3))$/
const TYPES: Record<string, string> = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', html: 'text/html; charset=utf-8', svg: 'image/svg+xml', woff2: 'font/woff2', mp3: 'audio/mpeg' }
export const VERSION_HEADER = 'x-evoflock-version'

/** The file of the page that a request to the house is for, or null for everything the house answers itself. */
export function pageFile(method: string, url: string, origin: string | null): { file: string; type: string } | null {
  if (method !== 'GET' || !sameOrigin(url, origin)) return null
  const { pathname } = new URL(url), m = PAGE.exec(pathname === '/' ? '/index.html' : pathname)
  return m ? { file: m[1]!, type: TYPES[m[2]!]! } : null
}

/** What the page may load, as keeper/src/web.ts says it of its own. */
const rules = (url: string) => `default-src 'self'; img-src 'self'; media-src 'self' blob:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; frame-src ${new URL(url).origin}/canvas/`

type Paused = { requestId: string; request: { method: string; url: string }; responseStatusCode?: number; responseErrorReason?: string }
export type Answer = { how: 'go on' } | { how: 'answer'; status: number; headers: Record<string, string>; body: Buffer }
/** What becomes of a request that Chromium holds: a file of the page is answered here, all else goes on as if nobody had looked. */
export async function answerFor(r: Paused, dir: string, origin: string | null): Promise<Answer> {
  const page = pageFile(r.request.method, r.request.url, origin)
  // of the first page the house's own answer is waited for: a house that is gone fails as any page would, and what stands
  // before a house, a login of a proxy for example, is shown
  if (!page || (page.file === 'index.html' && r.responseStatusCode !== 200 && r.responseStatusCode !== 304)) return { how: 'go on' }
  try {
    const body = await readFile(join(dir, page.file))
    return { how: 'answer', status: 200, headers: { 'content-type': page.type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': rules(r.request.url) }, body }
  } catch { return { how: 'answer', status: 404, headers: { 'content-type': 'text/plain' }, body: Buffer.from('not found') } }
}

/** Gives a window the page of the app. Only its files are held, by Chromium's own debugger, and nothing else is touched. A handler
 *  for the whole of http (`protocol.handle`) must not do this: it loses who asks, so the house would take a page that
 *  an agent made, in its closed frame, for the person. Returns what to wait for before a house is opened. */
export function serveOwnPages(wc: WebContents, p: { dir: string; origin(): string | null }): () => Promise<void> {
  const d = wc.debugger
  let ready: Promise<void> | null = null
  const begin = async () => {
    if (!d.isAttached()) d.attach('1.3')
    await d.sendCommand('Fetch.enable', { patterns: [...['js', 'css', 'svg', 'woff2', 'mp3'].map((x) => ({ urlPattern: `http*://*.${x}*` })), { urlPattern: 'http*://*', resourceType: 'Document', requestStage: 'Response' }] })
  }
  const start = () => (ready ??= begin().catch((err: Error) => { ready = null; throw err }))
  d.on('message', (_e, method, params) => {
    if (method !== 'Fetch.requestPaused') return
    const r = params as Paused, { requestId } = r
    void answerFor(r, p.dir, p.origin()).then((a) => a.how === 'go on' ? d.sendCommand('Fetch.continueRequest', { requestId })
      : d.sendCommand('Fetch.fulfillRequest', { requestId, responseCode: a.status, responseHeaders: Object.entries(a.headers).map(([name, value]) => ({ name, value })), body: a.body.toString('base64') }))
      .catch(() => { /* the page has gone on to another one meanwhile */ })
  })
  // a window that closes takes it along; begun again then, it would never close
  d.on('detach', (_e, why) => { ready = null; if (why !== 'target closed' && !wc.isDestroyed()) start().catch((err: Error) => console.error('the page of the app:', err.message)) })
  return start
}

/** The version a house says it has. null: it says none, which those before 0.12.0 don't; undefined: it does not answer. */
export async function versionOf(origin: string, fetch: (url: string, init?: RequestInit) => Promise<Response>): Promise<string | null | undefined> {
  try {
    const res = await fetch(`${origin}/`, { signal: AbortSignal.timeout(10_000), credentials: 'include', cache: 'no-store' })
    await res.body?.cancel()
    const v = res.headers.get(VERSION_HEADER)
    return v && /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(v) ? v : null
  } catch { return undefined }
}
/** A house that is ahead of this app: the app's own page may then miss what the house has new. Gives what to remember so that
 *  it is said once for that house, its version and this app's; null when there is nothing to say, or it was said. */
export const aheadKey = (origin: string, house: string | null | undefined, app: string, told: string | null): string | null => {
  if (!house || compare(house, app) <= 0) return null
  const key = [origin, house, app].join(' ')
  return key === told ? null : key
}
/** Whether the page of this app may ask for what that house does not know yet. */
export const isOlder = (house: string | null, app: string): boolean => house === null || compare(house, app) < 0
