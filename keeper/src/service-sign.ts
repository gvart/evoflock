import { createHash, randomBytes } from 'node:crypto'
import { SERVICE_AT, type Kind, type Values } from './connection-kinds.ts'
import { Refused } from './formats.ts'
import { GITHUB, type Obj } from './github-app.ts'
import { GOOGLE } from './google-sign.ts'
import { askKeys, Over, textOf, type Signed } from './service-keys.ts'
import { BUFFER } from './tool-buffer.ts'

/** Connecting a service with a press. The browser goes to the service's own page and comes back here with a code, and this house
 *  itself changes the code into keys, at the service. Where the service must know the address beforehand, the browser comes
 *  by evoflock.com, which only sends it on: the code alone is worth nothing, because the other half (the verifier) never leaves here. */
export const SERVICE_BACK = '/auth/in'
export const BUFFER_SIGN = { auth: 'https://auth.buffer.com/auth', token: 'https://auth.buffer.com/token' }
const TUBE = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/yt-analytics.readonly'], CALENDAR = ['calendarlist.readonly', 'events.freebusy', 'events.readonly', 'events'].map((x) => `https://www.googleapis.com/auth/calendar.${x}`)
const NOWHERE = 1456, OPEN_MS = 60 * 60_000, MAX_OPEN = 50, ASK_MS = 10_000, DAY_MS = 24 * 60 * 60_000
const AGAIN = 'Press Connect again.'
type Waiting = {
  kind: string; at: number; /** the connection that is signed in anew */ of: string | null; name: string; auth: string; verifier: string; redirect: string; scopes: string[]
  app: Pick<Signed, 'token' | 'client' | 'pass' | 'basic' | 'resource'>; /** who answers, where the service says so */ iss?: string; named?: true
  /** of a tool server */ address?: string; trust?: boolean
  /** its code was used */ over?: true; made?: string; wrong?: string
}
const waiting = new Map<string, Waiting>()
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

async function jsonAt(url: string, init: RequestInit = {}): Promise<{ status: number; body: Obj | null }> {
  const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(ASK_MS), ...init, headers: { accept: 'application/json', 'user-agent': 'evoflock', ...init.headers } })
  const text = await textOf(r)
  try { const v: unknown = JSON.parse(text); return { status: r.status, body: isObj(v) ? v : null } } catch { return { status: r.status, body: null } }
}
/** What evoflock.com is registered as at the services. It is no secret: every app that is installed somewhere shows it. */
async function appAt(service: 'google' | 'buffer' | 'canva', name: string): Promise<{ client: string; pass?: string }> {
  let v: Obj | null
  try { v = (await jsonAt(`${GITHUB.site}/connect/apps`)).body } catch { v = null }
  if (!v) throw new Refused(502, 'evoflock.com cannot be reached to begin the sign-in. Try again later, or use a key of your own')
  const a = v[service], ok = (x: unknown): x is string => typeof x === 'string' && /^[\x21-\x7e]{1,300}$/.test(x)
  if (!isObj(a) || !ok(a.id) || (service === 'google' && !ok(a.secret))) throw new Refused(409, `Evoflock is not registered at ${name} yet.${service === 'canva' ? '' : ' Use a key of your own instead'}`)
  return { client: a.id, ...(service === 'google' ? { pass: a.secret } : {}) }
}

// ---- a tool server says by itself where to sign in (MCP's own rules for OAuth)
/** An address that keys may go to: locked on its way, or on the very server that was typed. */
function good(v: unknown, server: URL): string | null {
  const u = typeof v === 'string' && v.length < 2000 ? URL.parse(v) : null
  return u && !u.username && !u.password && (u.protocol === 'https:' || (u.protocol === 'http:' && u.origin === server.origin)) ? u.href : null
}
const same = (a: unknown, b: string) => String(a).replace(/\/$/, '') === b.replace(/\/$/, '')
const quoted = (h: string, name: string) => new RegExp(`\\b${name}="([^"]{1,2000})"`, 'i').exec(h)?.[1]
const words = (v: unknown): string[] => (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string' && /^[\x21\x23-\x5b\x5d-\x7e]{1,200}$/.test(x))
/** Where one signs in for a tool server, as this house is known there from now on; null when it wants no sign-in. */
async function serverApp(address: string, redirect: string, only?: readonly string[], ours?: { client: string; token: string }): Promise<Pick<Waiting, 'auth' | 'app' | 'scopes' | 'iss' | 'named'> | null> {
  const at = new URL(address), tell = (why: string) => new Refused(409, why)
  let r: Response
  try {
    r = await fetch(at, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(ASK_MS), headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'user-agent': 'evoflock' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'evoflock', version: '1' } } }) })
    await r.body?.cancel()
  } catch { throw new Refused(502, `${at.host} cannot be reached. Look at the address again`) }
  if (r.ok) return null
  if (r.status >= 300 && r.status < 400) throw tell('It sends us to another address. Type that one instead')
  if (r.status !== 401) throw tell(`There is no tool server at this address (${r.status}). Look at it again`)
  const head = r.headers.get('www-authenticate') ?? '', path = at.pathname.replace(/\/$/, '')
  const look = async (urls: (string | null)[], fits: (v: Obj) => boolean): Promise<Obj | null> => {
    for (const u of new Set(urls)) if (u) try { const { status, body } = await jsonAt(u); if (status === 200 && body && fits(body)) return body } catch { /* the next one */ }
    return null
  }
  const about = await look([good(quoted(head, 'resource_metadata'), at), `${at.origin}/.well-known/oauth-protected-resource${path}`, `${at.origin}${path}/.well-known/oauth-protected-resource`, `${at.origin}/.well-known/oauth-protected-resource`], (v) => {
    // keys for another server would open what is not meant here
    const u = URL.parse(String(v.resource)), p = u?.pathname.replace(/\/$/, '')
    return u?.origin === at.origin && (p === '' || path === p || path.startsWith(`${p}/`))
  })
  const issuer = about ? good(words(about.authorization_servers)[0], at) : at.origin
  if (!issuer) throw tell('It does not say where to sign in. Ask its maker for a key, and use that instead')
  const i = new URL(issuer), below = i.pathname.replace(/\/$/, '')
  const m = await look([`${i.origin}/.well-known/oauth-authorization-server${below}`, `${i.origin}/.well-known/openid-configuration${below}`, `${i.origin}${below}/.well-known/openid-configuration`], (v) => same(v.issuer, issuer))
  const auth = good(m?.authorization_endpoint, at), token = good(m?.token_endpoint, at)
  if (!m || !auth || !token) throw tell('It wants a sign-in, but not in a way that Evoflock knows. Ask its maker for a key, and use that instead')
  if (!words(m.code_challenge_methods_supported).includes('S256')) throw tell('Its sign-in is not safe enough: it does not protect what comes back (PKCE). Use a key instead')
  const can = words(m.scopes_supported), asked = quoted(head, 'scope')?.split(' ').filter(Boolean) ?? words(about?.scopes_supported), some = only ? asked.filter((x) => only.includes(x)) : asked, wanted = ours && only && !some.length ? only : some
  const scopes = [...new Set([...wanted, ...(can.includes('offline_access') ? ['offline_access'] : [])])]
  const resource = about ? String(about.resource) : at.href.replace(/#.*$/, ''), ways = words(m.token_endpoint_auth_methods_supported), register = good(m.registration_endpoint, at)
  // some register only apps they know, and take the page where Evoflock says who it is
  const known = m.client_id_metadata_document_supported === true && redirect === `${GITHUB.site}/connect/back` ? { client: `${GITHUB.site}/connect/client.json` } : null
  let app: { client: string; pass?: string; basic?: true } | null = ours ? { client: ours.client } : known
  if (register && !ours) {
    const way = !ways.length || ways.includes('none') ? 'none' : ways.includes('client_secret_post') ? 'client_secret_post' : 'client_secret_basic'
    let v: Obj | null = null
    try { v = (await jsonAt(register, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Evoflock', client_uri: GITHUB.site, redirect_uris: [redirect], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: way, ...(scopes.length ? { scope: scopes.join(' ') } : {}) }) })).body } catch { /* said below */ }
    if (typeof v?.client_id === 'string' && v.client_id) {
      const pass = typeof v.client_secret === 'string' && v.client_secret ? v.client_secret : undefined, told = typeof v.token_endpoint_auth_method === 'string' ? v.token_endpoint_auth_method : way
      app = { client: v.client_id, ...(pass && told !== 'none' ? { pass, ...(told === 'client_secret_basic' ? { basic: true as const } : {}) } : {}) }
    } else if (!known) throw new Refused(502, `${at.host} did not let Evoflock begin a sign-in. Try again later, or use a key instead`)
  }
  if (!app) throw tell('It lets in only apps that its maker knows, and Evoflock is not one of them yet. Ask for a key, and use that instead')
  return { auth, scopes, iss: String(m.issuer), ...(m.authorization_response_iss_parameter_supported === true ? { named: true as const } : {}), app: { token: ours?.token ?? token, resource, ...app } }
}

// ---- there and back
export type Begun = { state: string; url: string; /** the browser finds the way back by itself */ direct: boolean }
/** Begins one. `origin`: where the browser finds this house. `port`: the same, when both are on one computer. null: this tool server wants no sign-in at all. */
export async function beginService(kind: Kind, o: { origin: unknown; port: unknown; address?: string; trust?: boolean; of: string | null }, now: () => number): Promise<Begun | null> {
  const u = typeof o.origin === 'string' && o.origin.length < 300 ? URL.parse(o.origin) : null
  if (o.origin !== null && (!u || !/^https?:$/.test(u.protocol) || u.origin !== o.origin)) throw new Refused(400, 'origin must be where the browser finds this house')
  if (o.port !== null && !(Number.isSafeInteger(o.port) && (o.port as number) > 0 && (o.port as number) < 65536)) throw new Refused(400, 'port must be a port')
  const by = kind.by!, name = by === 'google' ? 'Google' : by === 'buffer' ? 'Buffer' : kind.at ? kind.name : URL.parse(String(o.address))?.host ?? 'the server'
  const here = by === 'google' || kind.local === true, word = randomBytes(24).toString('base64url'), verifier = randomBytes(48).toString('base64url')
  const redirect = here ? `http://127.0.0.1:${o.port ?? NOWHERE}${SERVICE_BACK}` : `${GITHUB.site}/connect/back`
  const state = here ? word : `${word}.${Buffer.from(u?.origin ?? `http://127.0.0.1:${NOWHERE}`).toString('base64url')}`
  let to: Pick<Waiting, 'auth' | 'app' | 'scopes' | 'iss' | 'named'>, more: Record<string, string> = {}
  const address = kind.at ? SERVICE_AT[kind.at] : o.address
  if (by === 'google') {
    const tube = kind.id === 'youtubeapp'
    to = { auth: GOOGLE.auth, app: { token: GOOGLE.token, ...(await appAt('google', name)) }, scopes: tube ? TUBE : ['openid', 'email', ...CALENDAR] }
    more = { access_type: 'offline', prompt: tube ? 'consent' : 'consent select_account' }
  } else if (by === 'buffer') {
    to = { auth: BUFFER_SIGN.auth, app: { token: BUFFER_SIGN.token, ...(await appAt('buffer', name)) }, scopes: ['posts:read', 'posts:write', 'account:read', 'assets:read', 'assets:write', 'offline_access'] }
    // without it Buffer gives a key for one hour and nothing to renew it with
    more.prompt = 'consent'
  } else {
    const found = await serverApp(address!, redirect, kind.scopes, kind.known ? { client: (await appAt('canva', name)).client, token: `${GITHUB.site}/connect/canva/token` } : undefined)
    if (!found) return null
    to = found
    if (to.scopes.includes('offline_access')) more.prompt = 'consent'
  }
  for (const [k, w] of waiting) if (w.at < now() - OPEN_MS) waiting.delete(k)
  while (waiting.size >= MAX_OPEN) waiting.delete(waiting.keys().next().value!)
  waiting.set(word, { kind: kind.id, at: now(), of: o.of, name, verifier, redirect, ...to, ...(by === 'mcp' ? { address: address!, trust: o.trust === true } : {}) })
  const url = new URL(to.auth)
  for (const [k, v] of Object.entries({ response_type: 'code', client_id: to.app.client, redirect_uri: redirect, state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', ...(to.scopes.length ? { scope: to.scopes.join(' ') } : {}), ...(to.app.resource ? { resource: to.app.resource } : {}), ...more })) url.searchParams.set(k, v)
  return { state: word, url: url.href, direct: here ? o.port !== null : u !== null }
}
const open = (state: unknown, now: number): Waiting => {
  const w = typeof state === 'string' ? waiting.get(state) : undefined
  // anybody can open that address: one without our word changes nothing
  if (!w || w.at < now - OPEN_MS) throw new Refused(409, `This was open for too long. ${AGAIN}`)
  return w
}
/** Who signed in, asked with the new key. */
async function whoIs(w: Waiting, key: string, all: Obj): Promise<{ owner: string; user: string; address?: string } | null> {
  const mine = { authorization: `Bearer ${key}` }, none = (why: string) => new Refused(409, why)
  if (w.kind === 'youtubeapp') {
    const c = (await jsonAt(`${GOOGLE.api}/channels?part=snippet&mine=true`, { headers: mine })).body?.items?.[0]
    if (typeof c?.id !== 'string') throw none(`There is no YouTube channel in that account, or YouTube cannot be asked right now. ${AGAIN}`)
    return { user: c.id, owner: String(c.snippet?.title ?? c.id) }
  }
  if (w.kind === 'gcal') {
    // it came from Google itself, straight to us, so its signature needs no check
    let id: Obj | null = null
    try { id = JSON.parse(Buffer.from(String(all.id_token).split('.')[1]!, 'base64url').toString('utf8')) } catch { /* said below */ }
    if (typeof id?.sub !== 'string' || !/^[^\s@/]+@[^\s@/]+$/.test(String(id.email))) throw none(`Google did not say whose calendar it is. ${AGAIN}`)
    return { user: id.sub, owner: String(id.email), address: SERVICE_AT.calendar }
  }
  if (w.kind === 'bufferapp') {
    const a = (await jsonAt(BUFFER.api, { method: 'POST', headers: { ...mine, 'content-type': 'application/json' }, body: JSON.stringify({ query: 'query { account { id email } }' }) })).body?.data?.account
    if (typeof a?.id !== 'string') throw none(`Buffer did not say whose account it is. ${AGAIN}`)
    return { user: a.id, owner: String(a.email ?? a.id) }
  }
  return null
}
export type Ended = { state: string; kind: string; of: string | null; /** what the connection is called at first */ name: string; service: string; values: Values }
/** Ends one with the address the browser came to. */
export async function endService(given: unknown, now: number): Promise<Ended> {
  let q: URLSearchParams
  try {
    const u = new URL(typeof given === 'string' && given.length <= 8000 ? given.trim() : '')
    if (u.pathname !== SERVICE_BACK) throw new Error('another page')
    q = u.searchParams
  } catch { throw new Refused(400, `Paste the whole address of the page you ended on. It has ${SERVICE_BACK} in it.`) }
  const state = (q.get('state') ?? '').split('.')[0]!, w = open(state, now)
  if (w.made) throw new Refused(409, 'This is connected already. You can close this page.')
  if (w.over) throw new Refused(409, w.wrong ?? 'This sign-in is being finished already.')
  // a code works once
  w.over = true
  try {
    if (w.iss && (q.get('iss') !== null ? !same(q.get('iss'), w.iss) : w.named)) throw new Refused(409, `Another service answered than the one you wanted, so nothing was connected. ${AGAIN}`)
    if (q.get('error')) throw new Refused(409, q.get('error') === 'access_denied' ? `You said no on the page of ${w.name}, so nothing was connected.` : `${w.name} did not finish the sign-in. ${AGAIN}`)
    const code = q.get('code')
    if (!code) throw new Refused(400, `What came back is not complete. ${AGAIN}`)
    const { grant, all } = await askKeys(w.app, { grant_type: 'authorization_code', code, code_verifier: w.verifier, redirect_uri: w.redirect }, w.name, AbortSignal.timeout(30_000)).catch((err) => { throw err instanceof Over ? new Refused(409, `${w.name} did not accept this sign-in. ${AGAIN}`) : err })
    if (w.app.token === GOOGLE.token) {
      const got = String(all.scope ?? '').split(' '), needs = w.scopes.filter((s) => s.startsWith('https:'))
      if (!needs.every((s) => got.includes(s))) throw new Refused(409, `You are signed in, but did not allow all of it. ${AGAIN.slice(0, -1)}, and tick every box on Google’s page.`)
    }
    // it would end within the day, and nobody would know why
    if (w.kind !== 'mcpapp' && grant.until !== null && grant.until < Date.now() + DAY_MS && !grant.next) throw new Refused(502, `${w.name} sent no lasting sign-in. ${AGAIN}`)
    const who = await whoIs(w, grant.key, all).catch((err) => { throw err instanceof Refused ? err : new Refused(502, `${w.name} cannot be reached right now. ${AGAIN}`) })
    const signed: Signed = { ...grant, ...w.app }, line = (s: string) => s.replace(/[\p{C}\u2028\u2029]+/gu, ' ').trim().slice(0, 60)
    const host = w.kind === 'mcpapp' ? new URL(w.address!).hostname.replace(/^(www|mcp|api)\./, '') : w.name
    return { state, kind: w.kind, of: w.of, service: w.name, name: line(who?.owner ?? host) || w.name, values: { ...(who ? { owner: line(who.owner) || w.name, user: who.user } : {}), ...(who?.address ?? w.address ? { address: who?.address ?? w.address! } : {}), ...(w.kind === 'mcpapp' && w.trust ? { trust: true } : {}), grant: JSON.stringify(signed) } }
  } catch (err) { w.wrong = err instanceof Refused ? err.message : `That did not work. ${AGAIN}`; throw err }
}
/** It is saved, or why it could not be. */
export const madeService = (state: string, r: { made: string } | { wrong: string }): void => { const w = waiting.get(state); if (w) { if ('made' in r) { w.made = r.made; delete w.wrong } else w.wrong = r.wrong } }
/** How far one is. */
export const serviceSofar = (state: unknown, now: number): { made: string | null; wrong?: string } => { const w = open(state, now); return { made: w.made ?? null, ...(w.wrong ? { wrong: w.wrong } : {}) } }
