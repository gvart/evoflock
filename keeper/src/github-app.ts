import type { May, Values } from './connection-kinds.ts'
import { Refused } from './formats.ts'
import { grantFrom, keyNow, markOfGrant, type Grant } from './grants.ts'
import { forgotten, remembered, sizeOf, Unsure } from './tool-kit.ts'

/** How this home speaks to GitHub: with what the person allowed the app Evoflock there (github-sign.ts). It reaches only the
 *  projects they chose. The key ends after some hours, and only evoflock.com can have it made new, because only the site has the secret of the
 *  app. The keys themselves are here and nowhere else, and no answer of this file holds one. */
export const GITHUB = { web: 'https://github.com', api: 'https://api.github.com', site: 'https://evoflock.com' }
export type Obj = Record<string, any>
/** `main`: the branch that nobody but the person changes. `write`: the person themself may change it there. */
export type Project = { id: number; name: string; private: boolean; main: string; link: string; write: boolean }

const MB = 1024 * 1024, MAX_PROJECTS = 2000
const AGENT = 'evoflock'
const plain = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 300)
/** What is remembered of one sign-in. It is the same for whoever asks. */
const about = (v: Values) => ({ key: `github ${markOfGrant(v.grant)}`, now: Date.now() })
const AGAIN = 'the sign-in at GitHub has ended. Your person has to sign in again on the page of this connection'

async function renewed(g: Grant): Promise<Grant> {
  if (!g.next) throw new Refused(422, AGAIN)
  let r: Response, x: Obj
  try {
    r = await fetch(`${GITHUB.site}/connect/github/renew`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000), headers: { 'content-type': 'application/json', 'user-agent': AGENT }, body: JSON.stringify({ next: g.next }) })
    x = await r.json().catch(() => ({})) as Obj
  } catch { throw new Refused(502, 'evoflock.com cannot be reached, and only it can renew the sign-in at GitHub. Try again later') }
  if (r.status === 422) throw new Refused(422, AGAIN)
  const got = r.ok ? grantFrom(x) : null
  if (!got) throw new Refused(502, 'evoflock.com could not renew the sign-in at GitHub. Try again later')
  return got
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

// ---- as whom an agent works: as the app Evoflock itself, or in the name of the person who signed in
export type By = 'app' | 'me'
/** What the person set for single projects. Left out: as the app. */
export type Bys = Record<string, By>
export const byOf = (set: Bys | undefined, id: number): By => set?.[String(id)] ?? 'app'
/** The keys of the app, each for one project and an hour. They are only here, and are asked for again after a new start. */
const appKeys = new Map<string, { key: string; until: number; of: string }>(), asking = new Map<string, Promise<string | null>>()
const HOUR_MS = 60 * 60_000, SOON_MS = 5 * 60_000
/** Where to ask GitHub's app for a key: evoflock.com has the only thing that makes one. null: it does not do that (yet), so the person's name is all there is. */
async function appKeyNow(v: Values, p: Project, was?: string): Promise<string | null> {
  const of = markOfGrant(v.grant), at = `${of} ${p.id}`, had = appKeys.get(at), now = Date.now()
  if (had && had.key !== was && had.until - SOON_MS > now) return had.key
  const ask = async (): Promise<string | null> => {
    const once = async (key: string) => {
      try {
        const r = await fetch(`${GITHUB.site}/connect/github/app`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000), headers: { 'content-type': 'application/json', 'user-agent': AGENT }, body: JSON.stringify({ key, project: p.name }) })
        return { status: r.status, x: await r.json().catch(() => ({})) as Obj }
      } catch { return { status: 0, x: {} as Obj } }
    }
    const mine = (was?: string) => keyNow(v.grant, 'GitHub', renewed, was), key = await mine()
    let r = await once(key)
    if (r.status === 422) r = await once(await mine(key))
    if (r.status === 200 && typeof r.x.key === 'string' && r.x.key && Number.isFinite(r.x.until)) {
      for (const [k, x] of appKeys) if (x.until < now) appKeys.delete(k)
      appKeys.set(at, { key: r.x.key, until: r.x.until, of })
      return r.x.key
    }
    // a site from before this, or one without the key of the app
    if (r.status === 503 || r.status === 404) return null
    if (r.status === 422) throw new Refused(422, AGAIN)
    if (r.status === 403) throw new Refused(403, `Evoflock may not work in ${p.name} under its own name: the app is not let in there, or your person may not change that project. Your person can let you work in their name, on the page of this connection`)
    if (r.status === 429) throw new Refused(429, 'evoflock.com was asked too often for a key to work with at GitHub. Try again in an hour')
    // the old one is good for some minutes yet
    if (had && had.key !== was && had.until - 30_000 > now) return had.key
    throw new Refused(502, 'evoflock.com cannot be reached, and only it can give you the key to work as Evoflock at GitHub. Try again later')
  }
  const going = asking.get(at) ?? ask().finally(() => asking.delete(at))
  asking.set(at, going)
  return going
}
/** Every key of the app that a sign-in stands for now, so that none gets into an answer. */
export const appSecrets = (v: Values): string[] => { const of = markOfGrant(v.grant); return [...appKeys.values()].filter((x) => x.of === of).map((x) => x.key) }
/** What commits carry, so that GitHub shows them as Evoflock's. null: the site does not make keys of the app. Undefined: nobody can say now. */
export type Bot = { name: string; mail: string }
export const botOf = (v: Values, signal: AbortSignal): Promise<Bot | null | undefined> => remembered(about(v), 'bot', async () => {
  const r = await fetch(`${GITHUB.site}/connect/github/app`, { signal, redirect: 'error', headers: { 'user-agent': AGENT } })
  if (r.status === 404) { await r.body?.cancel(); return null }
  const x = await r.json().catch(() => null) as Obj | null, name = r.ok ? x?.name : undefined
  if (name === null) return null
  if (typeof name !== 'string' || !/^[\w-]{1,100}\[bot\]$/.test(name)) throw new Refused(502, 'evoflock.com did not say who it is at GitHub')
  const u = await api(v, signal, `/users/${encodeURIComponent(name)}`)
  if (!Number.isSafeInteger(u.id)) throw new Refused(502, 'GitHub did not say who Evoflock is there')
  return { name, mail: `${u.id}+${name}@users.noreply.github.com` }
}, HOUR_MS).catch(() => undefined)

/** One call with the key as it is now. When it ended before its time it is made new once. `as`: the project it is done in as the app, if not in the person's name. */
export async function withKey(v: Values, call: (key: string) => Promise<Response>, as?: Project | null): Promise<Response> {
  if (as) {
    const key = await appKeyNow(v, as)
    if (key) {
      const r = await call(key)
      if (r.status !== 401) return r
      await r.body?.cancel()
      const again = await appKeyNow(v, as, key)
      if (again) return call(again)
    }
  }
  const now = (was?: string) => keyNow(v.grant, 'GitHub', renewed, was), key = await now(), r = await call(key)
  if (r.status !== 401) return r
  await r.body?.cancel()
  return call(await now(key))
}
/** Asks GitHub's API. It throws what is wrong. */
export async function api(v: Values, signal: AbortSignal, path: string, body?: Obj, method = body ? 'POST' : 'GET', as?: Project | null): Promise<any> {
  const r = await withKey(v, (k) => fetch(GITHUB.api + path, { method, redirect: method === 'GET' ? 'follow' : 'error', signal, headers: headers(k, body ? { 'content-type': 'application/json' } : {}), ...(body ? { body: JSON.stringify(body) } : {}) }), as)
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
/** What the app's own extension reads there by its path, such as a card for a pull request: a search, or what lies in a project the person chose. */
export async function lookAt(v: Values, signal: AbortSignal, path: string, max: number): Promise<{ type: string; body: Buffer }> {
  const u = path.startsWith('/') && !/[\\#]/.test(path) ? URL.parse(`https://x${path}`) : null, parts = u?.pathname.split('/') ?? []
  // some servers read these as a way up, which is not seen here
  if (!u || u.host !== 'x' || /(^|\/|%2f)(\.|%2e){1,2}(\/|%2f|$)|%5c/i.test(u.pathname)) throw new Refused(400, 'that is no path of GitHub that can be read here')
  if (u.pathname !== '/search/issues') {
    if (parts[1] !== 'repos' || !parts[2] || !parts[3]) throw new Refused(400, 'only what lies in a project, or a search, can be read here')
    const p = await findProject(v, signal, `${decodeURIComponent(parts[2])}/${decodeURIComponent(parts[3])}`)
    if (!p) throw new Refused(404, 'this project is not one of those you chose for this connection')
    u.pathname = ['', 'repos', ...p.name.split('/'), ...parts.slice(4)].join('/')
  }
  return rawOf(v, signal, u.pathname + u.search, 'application/vnd.github+json', max)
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
/** What commits carry: Evoflock's address, and in the projects of `mine` that of the person. */
export async function mailsOf(v: Values, set: Bys | undefined): Promise<{ email: string; other?: { email: string; projects: string[] } }> {
  const soon = <T>(p: Promise<T>) => Promise.race([p.catch(() => undefined), new Promise<undefined>((r) => setTimeout(r, 1500, undefined).unref())]), me = mailOf(v)
  const [bot, all] = await Promise.all([soon(botOf(v, AbortSignal.timeout(20_000))), Object.values(set ?? {}).includes('me') ? soon(projectsOf(v, AbortSignal.timeout(20_000))) : []])
  if (!bot) return { email: me }
  const mine = (all ?? []).filter((p) => byOf(set, p.id) === 'me').map((p) => p.name).filter((n) => /^[\w-]+\/[\w.-]+$/.test(n))
  return { email: bot.mail, ...(mine.length ? { other: { email: me, projects: mine } } : {}) }
}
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
