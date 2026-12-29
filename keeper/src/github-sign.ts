import { randomBytes } from 'node:crypto'
import { GITHUB, homeOf, type Obj } from './github-app.ts'
import type { Values } from './connection-kinds.ts'
import { Refused } from './formats.ts'

/** Connecting GitHub with a press. Each home makes an app of its own there, for the person's account or an organization: a key that
 *  came with Evoflock would be the same for everybody, and so no secret. GitHub makes the app from what is sent along,
 *  the person says yes to it, and its key comes straight here. Then they choose the projects. */
export const GITHUB_BACK = '/auth/github'
const OPEN_MS = 60 * 60_000 // GitHub keeps its word for the key as long
const AGAIN = 'Press Connect GitHub again.'
type Waiting = { back: string; at: number; /** taken: a second look at the same address must not end what the first began */ used?: true; /** once it is there */ connection?: string }
const waiting = new Map<string, Waiting>()
/** All that it may do there. Not the files of workflows, which run with the secrets of a project, and nothing about people or settings. */
const MAY = { metadata: 'read', contents: 'write', pull_requests: 'write', issues: 'write', checks: 'read', statuses: 'read', actions: 'read' }

/** Begins one: the word it is known by. `origin`: where the browser finds this house. */
export function beginGithub(origin: unknown, now: number): string {
  const u = typeof origin === 'string' && origin.length < 300 ? URL.parse(origin) : null
  if (!u || !/^https?:$/.test(u.protocol) || u.origin !== origin) throw new Refused(400, 'origin must be where the browser finds this house')
  for (const [k, w] of waiting) if (w.at < now - OPEN_MS) waiting.delete(k)
  while (waiting.size >= 50) waiting.delete(waiting.keys().next().value!)
  const state = randomBytes(32).toString('base64url')
  waiting.set(state, { back: u.origin + GITHUB_BACK, at: now })
  return state
}
const open = (state: unknown, now: number): Waiting => {
  const w = typeof state === 'string' ? waiting.get(state) : undefined
  // anybody can open that address: one without our word changes nothing
  if (!w || w.at < now - OPEN_MS) throw new Refused(409, `This was open for too long. ${AGAIN}`)
  return w
}
/** What the browser sends to GitHub, and where. */
export function formFor(state: unknown, org: unknown, now: number): { action: string; manifest: string } {
  const w = open(state, now)
  if (w.used) throw new Refused(409, `This was used already. ${AGAIN}`)
  if (org && (typeof org !== 'string' || !/^[a-z\d](?:-?[a-z\d]){0,38}$/i.test(org))) throw new Refused(400, 'That is not the name of an organization at GitHub.')
  const manifest = { name: `Evoflock ${randomBytes(4).toString('hex')}`, url: 'https://evoflock.com', description: 'The agents of one Evoflock work on the projects you choose, on branches of their own.', public: false, redirect_url: w.back, setup_url: `${w.back}/done`, default_permissions: MAY, default_events: [] }
  return { action: `${GITHUB.web}/${org ? `organizations/${org}/` : ''}settings/apps/new?state=${String(state)}`, manifest: JSON.stringify(manifest) }
}
/** Ends the first part with the address the browser came to: the app is there, and this is what it is reached with. */
export async function endGithub(address: unknown, now: number): Promise<{ state: string; values: Values; owner: string }> {
  let q: URLSearchParams
  try {
    const u = new URL(typeof address === 'string' && address.length <= 8000 ? address.trim() : '')
    if (u.pathname !== GITHUB_BACK) throw new Error('another page')
    q = u.searchParams
  } catch { throw new Refused(400, `Paste the whole address of the page you ended on. It has ${GITHUB_BACK} in it.`) }
  const state = q.get('state') ?? '', w = open(state, now), code = q.get('code')
  if (!code || !/^[\w-]{1,200}$/.test(code)) throw new Refused(400, `GitHub’s answer is not complete. ${AGAIN}`)
  if (w.used) throw new Refused(409, `This was used already. ${AGAIN}`)
  w.used = true
  let v: Obj
  try {
    const r = await fetch(`${GITHUB.api}/app-manifests/${code}/conversions`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000), headers: { accept: 'application/vnd.github+json', 'user-agent': 'evoflock' } })
    v = await r.json().catch(() => ({})) as Obj
    if (!r.ok) throw new Refused(409, `GitHub did not accept this. ${AGAIN}`)
  } catch (err) {
    if (err instanceof Refused) throw err
    delete w.used
    throw new Refused(502, 'GitHub cannot be reached from the computer Evoflock runs on. Check its internet, and load this page again.')
  }
  const owner = String(v.owner?.login ?? ''), slug = String(v.slug ?? '')
  if (!Number.isSafeInteger(v.id) || typeof v.pem !== 'string' || !/PRIVATE KEY/.test(v.pem) || !/^[\w-]{1,100}$/.test(owner) || !/^[\w-]{1,100}$/.test(slug)) throw new Refused(502, `GitHub’s answer is not complete. ${AGAIN}`)
  // the number of its name there puts its face beside what it does; it works without
  const bot = await fetch(`${GITHUB.api}/users/${slug}%5Bbot%5D`, { signal: AbortSignal.timeout(5000), headers: { 'user-agent': 'evoflock' } }).then((r) => (r.ok ? r.json() : null)).then((x) => Number((x as Obj | null)?.id) || null, () => null)
  return { state, owner, values: { owner, org: v.owner?.type === 'Organization', app: v.id, slug, ...(bot ? { bot } : {}), key: v.pem.trim() } }
}
export const madeGithub = (state: string, connection: string): void => { const w = waiting.get(state); if (w) w.connection = connection }
/** How far one is. */
export const sofar = (state: unknown, now: number): { connection: string | null } => ({ connection: open(state, now).connection ?? null })

/** Where the person chooses the projects. */
export async function chooseAt(v: Values, signal: AbortSignal, ms?: number): Promise<{ chosen: boolean; url: string }> {
  const home = await homeOf(v, signal, ms)
  return home ? { chosen: true, url: home.link } : { chosen: false, url: installOf(v) }
}
export const installOf = (v: Values): string => `${GITHUB.web}/apps/${v.slug}/installations/new`
