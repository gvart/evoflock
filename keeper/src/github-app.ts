import { createSign } from 'node:crypto'
import type { May, Values } from './connection-kinds.ts'
import { Refused } from './formats.ts'
import { forgotten, remembered, sizeOf, Unsure } from './tool-kit.ts'

/** How this home speaks to GitHub: as an app of its own there, which the person made with one press (github-sign.ts). Its
 *  private key makes a pass for ten minutes, and that a key for one hour, only for the projects the person chose. No answer of this
 *  file holds one of them. */
export const GITHUB = { web: 'https://github.com', api: 'https://api.github.com' }
export type Obj = Record<string, any>
/** `main`: the branch that nobody but the person changes. */
export type Project = { id: number; name: string; private: boolean; main: string; link: string }
type Home = { id: number; link: string; paused: boolean }

const MB = 1024 * 1024, MAX_PROJECTS = 1000
const AGENT = 'evoflock'
/** What is remembered of one app. It is the same for whoever asks. */
const about = (v: Values) => ({ key: `github ${String(v.app)} ${String(v.key).slice(-60)}`, now: Date.now() })
const plain = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 300)

/** What proves that it is this app, for a few minutes. A clock that is a little wrong does no harm. */
function pass(v: Values): string {
  const s = Math.floor(Date.now() / 1000), part = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url')
  const text = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iat: s - 60, exp: s + 540, iss: String(v.app) })}`
  return `${text}.${createSign('RSA-SHA256').update(text).sign(String(v.key)).toString('base64url')}`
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
const GONE = 'GitHub does not know this app any more. Your person has to connect GitHub again'

/** The account it was let into, or null as long as the person has not chosen any projects. There is never more than one: such an app is only
 *  for the account that made it. */
export const homeOf = (v: Values, signal: AbortSignal, ms = 60_000): Promise<Home | null> => remembered(about(v), 'home', async () => {
  const r = await fetch(`${GITHUB.api}/app/installations`, { redirect: 'error', signal, headers: headers(pass(v)) }), l = await read(r)
  if (r.status === 401 || r.status === 404) throw new Refused(422, GONE)
  if (!r.ok || !Array.isArray(l)) throw wrong(r.status, l, r, false)
  const x = (l as Obj[]).find((y) => String(y.account?.login).toLowerCase() === String(v.owner).toLowerCase())
  return x ? { id: Number(x.id), link: String(x.html_url), paused: !!x.suspended_at } : null
}, ms)
export const NOT_CHOSEN = 'No project is chosen at GitHub yet. Your person does that on the page of this connection'
/** The key for the next hour. */
const keyNow = (v: Values, signal: AbortSignal): Promise<string> => remembered(about(v), 'key', async () => {
  const home = await homeOf(v, signal)
  if (!home) { forgotten(about(v), 'home'); throw new Refused(409, NOT_CHOSEN) }
  if (home.paused) throw new Refused(409, 'This app is suspended at GitHub. Your person can switch it on again there')
  const r = await fetch(`${GITHUB.api}/app/installations/${home.id}/access_tokens`, { method: 'POST', redirect: 'error', signal, headers: headers(pass(v)) }), t = await read(r)
  if (r.status === 404) { forgotten(about(v), 'home'); throw new Refused(409, NOT_CHOSEN) }
  if (r.status === 401) throw new Refused(422, GONE)
  if (!r.ok || typeof t.token !== 'string') throw wrong(r.status, t, r, false)
  return t.token
}, 50 * 60_000)
const stale = (v: Values) => { for (const k of ['key', 'home', 'projects']) forgotten(about(v), k) }
/** After the person changed something at GitHub, so that it counts at once. */
export const lookAgain = stale

/** One call with the key of this hour. One that ended before its time is made new once. */
export async function withKey(v: Values, signal: AbortSignal, call: (key: string) => Promise<Response>): Promise<Response> {
  const r = await call(await keyNow(v, signal))
  if (r.status !== 401) return r
  await r.body?.cancel()
  stale(v)
  return call(await keyNow(v, signal))
}
/** Asks GitHub's API. It throws what is wrong. */
export async function api(v: Values, signal: AbortSignal, path: string, body?: Obj, method = body ? 'POST' : 'GET'): Promise<any> {
  const r = await withKey(v, signal, (k) => fetch(GITHUB.api + path, { method, redirect: method === 'GET' ? 'follow' : 'error', signal, headers: headers(k, body ? { 'content-type': 'application/json' } : {}), ...(body ? { body: JSON.stringify(body) } : {}) }))
  const x = r.status === 204 ? {} : await read(r)
  if (!r.ok) throw wrong(r.status, x, r, method !== 'GET')
  return x
}
/** Reads anything there, as it comes. A redirect, such as to a log, is followed without the key. */
export async function rawOf(v: Values, signal: AbortSignal, path: string, accept: string, max: number): Promise<{ type: string; body: Buffer }> {
  let r = await withKey(v, signal, (k) => fetch(GITHUB.api + path, { redirect: 'manual', signal, headers: headers(k, { accept }) }))
  const to = r.status >= 300 && r.status < 400 ? URL.parse(r.headers.get('location') ?? '') : null
  if (to) { await r.body?.cancel(); r = to.origin === new URL(GITHUB.api).origin ? await withKey(v, signal, (k) => fetch(to, { redirect: 'error', signal, headers: headers(k, { accept }) })) : await fetch(to, { redirect: 'error', signal, headers: { 'user-agent': AGENT } }) }
  if (!r.ok) throw wrong(r.status, await read(r), r, false)
  return { type: r.headers.get('content-type') ?? 'text/plain', body: await sizeOf(r, max) }
}
export const projectOf = (x: Obj): Project => ({ id: Number(x.id), name: String(x.full_name), private: x.private !== false, main: String(x.default_branch ?? 'main'), link: String(x.html_url) })
/** Those the person chose for it at GitHub. */
export const projectsOf = (v: Values, signal: AbortSignal): Promise<Project[]> => remembered(about(v), 'projects', async () => {
  const out: Project[] = []
  for (let page = 1; out.length < MAX_PROJECTS; page++) {
    const x = await api(v, signal, `/installation/repositories?per_page=100&page=${page}`), l = (x.repositories ?? []) as Obj[]
    out.push(...l.map(projectOf))
    if (l.length < 100) break
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}, 60_000)

/** What an agent may do in a project: change it by itself, ask before it opens or says something there, or only read. What the person did not
 *  set follows from who sees the project. It is kept by the number of the project, which stays when it gets another name. */
export type Projects = Record<string, May>
export const settingOf = (set: Projects | undefined, p: Pick<Project, 'id' | 'private'>): May => set?.[String(p.id)] ?? (p.private ? 'alone' : 'ask')
export const stricter = (a: May, b: May): May => (a === 'look' || b === 'look' ? 'look' : a === 'ask' || b === 'ask' ? 'ask' : 'alone')

/** Whose name stands on what is done with git. */
export const botOf = (v: Values): { name: string; email: string } => ({ name: `${v.slug}[bot]`, email: `${v.bot ? `${v.bot}+` : ''}${v.slug}[bot]@users.noreply.github.com` })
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
