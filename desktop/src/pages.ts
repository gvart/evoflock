// The page in the window is the app's own, packed with it. The house, on this computer or another, only answers what the page
// asks. To the page nothing is different: it has the address of the house, so the house's login, files and rules stay as
// they are in a browser. Of a house only the answer of its first page counts: whether it is there, and which version it is.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Session } from 'electron'
import { sameOrigin } from './address.ts'
import { compare } from './updates.ts'

/** The files of the page, by the same names as in keeper/src/web.ts: none leads out of its folder. */
const PAGE = /^\/((?:[a-z][a-z0-9-]*\/)?[a-z][a-z0-9-]*\.(js|css|html|svg))$/
const TYPES: Record<string, string> = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', html: 'text/html; charset=utf-8', svg: 'image/svg+xml' }
export const VERSION_HEADER = 'x-evoflock-version'

/** The file of the page that a request to the house is for, or null for everything the house answers itself. */
export function pageFile(method: string, url: string, origin: string | null): { file: string; type: string } | null {
  if (method !== 'GET' || !sameOrigin(url, origin)) return null
  const { pathname } = new URL(url), m = PAGE.exec(pathname === '/' ? '/index.html' : pathname)
  return m ? { file: m[1]!, type: TYPES[m[2]!]! } : null
}

/** What the page may load, as keeper/src/web.ts says it of its own. */
const rules = (url: string) => `default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'; frame-src ${new URL(url).origin}/canvas/`

/** Answers for the house's address: `dir` holds the page, `house` asks the house itself. */
export async function answerPage(req: Request, p: { dir: string; origin: string | null; house(req: Request): Promise<Response> }): Promise<Response> {
  const page = pageFile(req.method, req.url, p.origin)
  if (!page) return p.house(req)
  if (page.file === 'index.html') {
    // a house that is gone fails here, as any page would. What stands before a house, a login of a proxy for example, is shown
    const theirs = await p.house(req)
    if (theirs.status !== 200 && theirs.status !== 304) return theirs
    await theirs.body?.cancel()
  }
  let data: Buffer
  try { data = await readFile(join(p.dir, page.file)) } catch { return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain' } }) }
  return new Response(new Uint8Array(data), { headers: { 'content-type': page.type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': rules(req.url) } })
}

export function serveOwnPages(net: Session, p: { dir: string; origin(): string | null }): void {
  const house = (req: Request) => net.fetch(req, { bypassCustomProtocolHandlers: true })
  for (const scheme of ['http', 'https']) net.protocol.handle(scheme, (req) => answerPage(req, { dir: p.dir, origin: p.origin(), house }))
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
/** Whether the page of this app may ask for what that house does not know yet. */
export const isOlder = (house: string | null, app: string): boolean => house === null || compare(house, app) < 0
