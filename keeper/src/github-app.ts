import { createHash } from 'node:crypto'
import type { May, Values } from './connection-kinds.ts'
import { Refused } from './formats.ts'
import { readSealed, writeSealed, type Place } from './seal.ts'
import { forgotten, remembered, sizeOf, Unsure } from './tool-kit.ts'

/** How this home speaks to GitHub: with what the person allowed the app Evoflock there (github-sign.ts). It reaches only the
 *  projects they chose. The key ends after some hours, and only evoflock.com can have it made new, because only the site has the secret of the
 *  app. The keys themselves are here and nowhere else, and no answer of this file holds one. */
export const GITHUB = { web: 'https://github.com', api: 'https://api.github.com', site: 'https://evoflock.com' }
export type Obj = Record<string, any>
/** `main`: the branch that nobody but the person changes. `write`: the person themself may change it there. */
export type Project = { id: number; name: string; private: boolean; main: string; link: string; write: boolean }
/** What a sign-in gave. `until`: when the key ends; null: never */
export type Grant = { key: string; next: string | null; until: number | null }

const MB = 1024 * 1024, MAX_PROJECTS = 2000
const AGENT = 'evoflock', EARLY_MS = 10 * 60_000
const plain = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 300)
const mark = (s: unknown) => createHash('sha256').update(String(s)).digest('hex')
/** What is remembered of one sign-in. It is the same for whoever asks. */
const about = (v: Values) => ({ key: `github ${mark(v.grant)}`, now: Date.now() })
const AGAIN = 'the sign-in at GitHub has ended. Your person has to sign in again on the page of this connection'

export function grantFrom(v: unknown): Grant | null {
  try {
    const g = (typeof v === 'string' ? JSON.parse(v) : v) as Obj
    return typeof g?.key === 'string' && g.key && (g.next === null || typeof g.next === 'string') && (g.until === null || Number.isFinite(g.until)) ? { key: g.key, next: g.next, until: g.until } : null
  } catch { return null }
}
/** The newest keys, by the mark of the sign-in they came from. Each makes the one before it worthless, so they are written down as
 *  soon as they are here: by the relay alone, in a file of its own, locked as the connections are. */
let where: Place | null = null
const newest = new Map<string, Grant>(), renewing = new Map<string, Promise<Grant>>()
export function keepKeysIn(p: Place | null): void {
  where = p
  newest.clear()
  if (p) try { for (const [k, g] of Object.entries((readSealed(p) ?? {}) as Obj)) { const x = grantFrom(g); if (x) newest.set(k, x) } } catch (err) { console.error('the newest keys for GitHub:', (err as Error).message) }
}
function keep(k: string, g: Grant): void {
  newest.delete(k); newest.set(k, g)
  while (newest.size > 200) newest.delete(newest.keys().next().value!)
  // it still works until the next start
  if (where) try { writeSealed(where, Object.fromEntries(newest)) } catch (err) { console.error('the newest keys for GitHub could not be saved:', (err as Error).message) }
}
async function renewed(k: string, g: Grant): Promise<Grant> {
  if (!g.next) throw new Refused(422, AGAIN)
  let r: Response, x: Obj
  try {
    r = await fetch(`${GITHUB.site}/connect/github/renew`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000), headers: { 'content-type': 'application/json', 'user-agent': AGENT }, body: JSON.stringify({ next: g.next }) })
    x = await r.json().catch(() => ({})) as Obj
  } catch { throw new Refused(502, 'evoflock.com cannot be reached, and only it can renew the sign-in at GitHub. Try again later') }
  if (r.status === 422) throw new Refused(422, AGAIN)
  const got = r.ok ? grantFrom(x) : null
  if (!got) throw new Refused(502, 'evoflock.com could not renew the sign-in at GitHub. Try again later')
  keep(k, got)
  return got
}
/** The key as it is now. `was`: one that GitHub did not accept any more. */
async function keyNow(v: Values, was?: string): Promise<string> {
  const k = mark(v.grant), g = newest.get(k) ?? grantFrom(v.grant)
  if (!g) throw new Refused(409, 'nobody has signed in at GitHub for this connection yet')
  if (was ? g.key !== was : g.until === null || g.until - EARLY_MS > Date.now()) return g.key
  const going = renewing.get(k) ?? renewed(k, g).finally(() => renewing.delete(k))
  renewing.set(k, going)
  try { return (await going).key } catch (err) {
    // the old one is good for some minutes yet
    if (!was && g.until !== null && g.until - 30_000 > Date.now() && err instanceof Refused && err.status === 502) return g.key
    throw err
  }
}
const headers = (auth: string, more: Record<string, string> = {}) => ({ accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': AGENT, authorization: `Bearer ${auth}`, ...more })
async function read(r: Response): Promise<any> {
  const b = await sizeOf(r, 8 * MB)
  try { return JSON.parse(b.toString('utf8')) } catch { return {} }
}
/** What GitHub says is wrong, in one line. */
function wrong(status: number, v: Obj, r: Response, changes: boolean): Refused {
  const more = Array.isArray(v?.errors) ? v.errors.map((e: any) => plain(typeof e === 'string' ? e : e?.message ?? [e?.field, e?.code].filter(Boolean).join(' '))).filter(Boolean).join('; ') : ''
  const said = [plain(v?.message), more].filter(Boolean).join(': ')
  if (status === 429 || (status === 403 && (r.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(said)))) return new Refused(429, 'GitHub answers no more for now, it was asked too often. Try again later')
  if (status >= 500) return changes ? new Unsure(502, `GitHub has trouble (${status})`) : new Refused(502, `GitHub has trouble (${status})`)
  if (status === 404) return new Refused(404, 'GitHub has nothing there, or this connection may not see it')
  if (status === 403 && /not accessible by integration/i.test(said)) return new Refused(403, 'GitHub does not allow this with this connection')
  return new Refused(status === 401 ? 422 : status >= 400 ? status : 502, `GitHub said no${said ? `: ${said}` : ` (${status})`}`)
}
export const NOT_CHOSEN = 'No project is chosen at GitHub yet. Your person does that on the page of this connection'
/** After the person changed something at GitHub, so that it counts at once. */
export const lookAgain = (v: Values): void => forgotten(about(v), 'projects')

/** One call with the key as it is now. When it ended before its time it is made new once. */
export async function withKey(v: Values, call: (key: string) => Promise<Response>): Promise<Response> {
  const key = await keyNow(v), r = await call(key)
  if (r.status !== 401) return r
  await r.body?.cancel()
  return call(await keyNow(v, key))
}
/** Asks GitHub's API. It throws what is wrong. */
export async function api(v: Values, signal: AbortSignal, path: string, body?: Obj, method = body ? 'POST' : 'GET'): Promise<any> {
  const r = await withKey(v, (k) => fetch(GITHUB.api + path, { method, redirect: method === 'GET' ? 'follow' : 'error', signal, headers: headers(k, body ? { 'content-type': 'application/json' } : {}), ...(body ? { body: JSON.stringify(body) } : {}) }))
  const x = r.status === 204 ? {} : await read(r)
  if (!r.ok) throw wrong(r.status, x, r, method !== 'GET')
  return x
}
/** Reads anything there, as it comes. A redirect, such as to a log, is followed without the key. */
export async function rawOf(v: Values, signal: AbortSignal, path: string, accept: string, max: number): Promise<{ type: string; body: Buffer }> {
  let r = await withKey(v, (k) => fetch(GITHUB.api + path, { redirect: 'manual', signal, headers: headers(k, { accept }) }))
  const to = r.status >= 300 && r.status < 400 ? URL.parse(r.headers.get('location') ?? '') : null
  if (to) { await r.body?.cancel(); r = to.origin === new URL(GITHUB.api).origin ? await withKey(v, (k) => fetch(to, { redirect: 'error', signal, headers: headers(k, { accept }) })) : await fetch(to, { redirect: 'error', signal, headers: { 'user-agent': AGENT } }) }
  if (!r.ok) throw wrong(r.status, await read(r), r, false)
  return { type: r.headers.get('content-type') ?? 'text/plain', body: await sizeOf(r, max) }
}
export const projectOf = (x: Obj): Project => ({ id: Number(x.id), name: String(x.full_name), private: x.private !== false, main: String(x.default_branch ?? 'main'), link: String(x.html_url), write: x.permissions?.push !== false })
/** Those the person chose for Evoflock at GitHub, in their own account and in every organization. */
export const projectsOf = (v: Values, signal: AbortSignal): Promise<Project[]> => remembered(about(v), 'projects', async () => {
  const out = new Map<number, Project>()
  const pages = async (path: string, name: string, each: (x: Obj) => unknown) => {
    for (let page = 1; page <= 20; page++) { const l = ((await api(v, signal, `${path}?per_page=100&page=${page}`))[name] ?? []) as Obj[]; for (const x of l) await each(x); if (l.length < 100) return }
  }
  await pages('/user/installations', 'installations', (i) => (i.suspended_at || out.size >= MAX_PROJECTS ? undefined : pages(`/user/installations/${Number(i.id)}/repositories`, 'repositories', (x) => out.set(Number(x.id), projectOf(x)))))
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name))
}, 60_000)

/** What an agent may do in a project: change it by itself, ask before it opens or says something there, or only read. Where the person themself may
 *  only read, so may the agent. What they did not set follows from who sees the project. It is kept by the number of the project, which stays when it gets another name. */
export type Projects = Record<string, May>
export const settingOf = (set: Projects | undefined, p: Pick<Project, 'id' | 'private' | 'write'>): May => (!p.write ? 'look' : null) ?? set?.[String(p.id)] ?? (p.private ? 'alone' : 'ask')
export const stricter = (a: May, b: May): May => (a === 'look' || b === 'look' ? 'look' : a === 'ask' || b === 'ask' ? 'ask' : 'alone')

/** What GitHub knows the person by, without their real address. */
export const mailOf = (v: Values): string => `${v.user}+${v.owner}@users.noreply.github.com`
/** Whose projects they are: git asks this connection for these. It never waits long, a wake stands behind it. */
export async function ownersOf(v: Values): Promise<string[]> {
  const own = typeof v.owner === 'string' && v.owner ? [v.owner] : []
  const more = await Promise.race([projectsOf(v, AbortSignal.timeout(20_000)).then((l) => l.map((p) => p.name.split('/')[0]!), () => []), new Promise<string[]>((r) => setTimeout(r, 1500, []).unref())])
  return [...new Set([...own, ...more])].filter((o) => /^[\w-]{1,100}$/.test(o))
}
/** One of them by its name, `owner/project` or only `project`. Asked again when it is not there: it may have been chosen just now. */
export async function findProject(v: Values, signal: AbortSignal, name: string): Promise<Project | null> {
  const want = name.trim().replace(/^https?:\/\/[^/]+\//i, '').replace(/(\.git)?\/*$/, '').toLowerCase()
  const of = (l: Project[]) => l.find((p) => p.name.toLowerCase() === want) ?? (want.includes('/') ? undefined : l.filter((p) => p.name.toLowerCase().endsWith(`/${want}`)).find((_, __, some) => some.length === 1))
  const had = of(await projectsOf(v, signal))
  if (had) return had
  forgotten(about(v), 'projects')
  return of(await projectsOf(v, signal)) ?? null
}
