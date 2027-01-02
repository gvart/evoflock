import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { SERVICE_AT } from '../../src/connection-kinds.ts'
import { GITHUB } from '../../src/github-app.ts'
import { GOOGLE } from '../../src/google-sign.ts'
import { BUFFER_SIGN } from '../../src/service-sign.ts'
import { BUFFER } from '../../src/tool-buffer.ts'

/** Stand-ins for everything a sign-in with one press meets: evoflock.com, Google with YouTube and a calendar, Buffer, and tool servers that
 *  want a sign-in. Every key works once to make a new one, as at Buffer and Notion. Its sign-in pages say yes at once. */
export async function signIns() {
  const s = {
    at: '', apps: { google: { id: '482-app.apps.googleusercontent.com', secret: 'SENTINEL-app-secret' }, buffer: { id: 'buffer-app' }, canva: { id: 'canva-app' } } as Record<string, unknown>,
    /** who says yes there */ who: { id: 'UC1', title: 'Tide and Clock', mail: 'robin@example.org', sub: '77', buffer: 'b1' }, no: false, /** no key to renew it with */ once: false, scope: null as string | null,
    /** of the tool server */ meta: {} as Record<string, unknown>, about: {} as Record<string, unknown>, iss: null as string | null, lasts: 3600, resource: true,
    tokens: [] as Record<string, string>[], registered: [] as Record<string, any>[], asked: [] as URL[], revoked: [] as string[], stolen: false, /** a tool answers with a thing that has a title, not with plain words */ things: false, calls: [] as string[], ended: false, down: false, /** what it says it wants when nobody is signed in */ asks: 'read write' as string | null, /** it registers nobody */ closed: false, /** a tool server of a test's own in place of the usual tools */ own: null as null | { tools: object[]; call(name: string, input: Record<string, unknown>): { answer?: unknown; error?: string } | Promise<{ answer?: unknown; error?: string }> }, /** plays a tool that changes something: what it answers is the failure it says, nothing when it worked */ act: null as null | ((q: string) => Promise<string | void> | string | void),
  }
  let n = 0
  const live = new Map<string, { access: string; client: string; challenge: string; redirect: string }>(), good = new Set<string>()
  const answer = async (req: IncomingMessage, res: ServerResponse, u: URL, body: string) => {
    const json = (v: unknown, status = 200, headers = {}) => void res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(v))
    const key = (req.headers.authorization ?? '').replace('Bearer ', ''), p = u.pathname
    if (p === '/connect/apps') return json(s.apps)
    if (p === '/connect/back') {
      const q = u.searchParams, home = Buffer.from(q.get('state')!.split('.')[1]!, 'base64url').toString()
      return void res.writeHead(302, { location: `${home}/auth/in?${q}` }).end()
    }
    if (p.endsWith('/auth')) {
      s.asked.push(u)
      const q = u.searchParams, code = `SENTINEL-code-${++n}`, back = new URL(q.get('redirect_uri')!)
      live.set(code, { access: '', client: q.get('client_id')!, challenge: q.get('code_challenge')!, redirect: back.href })
      back.searchParams.set('state', q.get('state')!)
      if (s.no) back.searchParams.set('error', 'access_denied'); else back.searchParams.set('code', code)
      if (p === '/s/auth' && (s.iss ?? s.meta.authorization_response_iss_parameter_supported)) back.searchParams.set('iss', s.iss ?? s.at)
      return void res.writeHead(302, { location: back.href }).end()
    }
    if (p === '/g/revoke') {
      const was = new URLSearchParams(body).get('token')!, x = live.get(was); s.revoked.push(was)
      if (s.down) return void res.destroy()
      if (!x) return json({ error: 'invalid_token' }, 400)
      live.delete(was); good.delete(x.access)
      return json({})
    }
    if (p.endsWith('/token')) {
      const q = Object.fromEntries(new URLSearchParams(body)); s.tokens.push(q)
      if (s.down) return void res.destroy()
      const x = live.get(q.code ?? q.refresh_token ?? '')
      if (s.ended || !x || x.client !== q.client_id) { s.stolen = s.stolen || !s.ended; return json({ error: 'invalid_grant', error_description: 'SENTINEL' }, 400) }
      if (q.code && (createHash('sha256').update(q.code_verifier ?? '').digest('base64url') !== x.challenge || q.redirect_uri !== x.redirect)) return json({ error: 'invalid_grant' }, 400)
      // without prompt=consent the real ones give a key for an hour, and none to renew it with
      const google = p === '/g/token', canva = p === '/connect/canva/token', access = `SENTINEL-access-${++n}`, next = (google && q.refresh_token) || (q.code && !canva && (s.once || !s.asked.at(-1)!.searchParams.get('prompt')?.includes('consent'))) ? undefined : `SENTINEL-next-${n}`
      if (google && q.client_secret !== 'SENTINEL-app-secret') return json({ error: 'invalid_client' }, 401)
      if (!google || q.code) live.delete(q.code ?? q.refresh_token!)
      if (x.access) good.delete(x.access)
      good.add(access)
      if (next) live.set(next, { ...x, access })
      const asked = s.asked.at(-1)!.searchParams.get('scope') ?? '', id = `x.${Buffer.from(JSON.stringify({ sub: s.who.sub, email: s.who.mail })).toString('base64url')}.y`
      return json({ access_token: access, token_type: 'Bearer', expires_in: s.lasts, scope: s.scope ?? asked.replace(' email ', ' https://www.googleapis.com/auth/userinfo.email '), ...(next ? { refresh_token: next } : {}), ...(google ? { id_token: id } : {}) })
    }
    if (p.startsWith('/.well-known/oauth-protected-resource')) return s.resource ? json({ resource: `${s.at}/mcp`, authorization_servers: [s.at], scopes_supported: ['read'], ...s.about }) : json({}, 404)
    if (p === '/.well-known/oauth-authorization-server') return json({ issuer: s.at, authorization_endpoint: `${s.at}/s/auth`, token_endpoint: `${s.at}/s/token`, registration_endpoint: `${s.at}/register`, code_challenge_methods_supported: ['S256'], scopes_supported: ['read', 'offline_access'], token_endpoint_auth_methods_supported: ['none'], ...s.meta })
    if (p === '/register' && s.closed) return json({ error: 'invalid_redirect_uri' }, 400)
    if (p === '/register') { const v = JSON.parse(body); s.registered.push(v); return json({ client_id: `app-${s.registered.length}`, token_endpoint_auth_method: v.token_endpoint_auth_method }, 201) }
    if (p === '/mcp' && !good.has(key)) return json({}, 401, { 'www-authenticate': s.resource ? `Bearer resource_metadata="${s.at}/.well-known/oauth-protected-resource/mcp"${s.asks ? `, scope="${s.asks}"` : ''}` : 'Bearer' })
    if (p === '/mcp' || p === '/plain' || (p === '/calendar' && good.has(key))) {
      const { id, method, params } = JSON.parse(body); s.calls.push(method)
      if (method === 'server/discover') return json({ jsonrpc: '2.0', id, result: { supportedVersions: ['2026-07-28'] } })
      // a service of a test's own: its tools, and what each answers
      if (s.own && method === 'tools/list') return json({ jsonrpc: '2.0', id, result: { tools: s.own.tools } })
      if (s.own && method === 'tools/call') { const said = await s.own.call(String(params.name), params.arguments ?? {}); return json({ jsonrpc: '2.0', id, result: said.error ? { isError: true, content: [{ type: 'text', text: said.error }] } : { content: [{ type: 'text', text: JSON.stringify(said.answer) }] } }) }
      if (method === 'tools/list') return json({ jsonrpc: '2.0', id, result: { tools: [{ name: 'search', description: 'Finds pages.', annotations: { readOnlyHint: true }, inputSchema: { type: 'object', properties: { q: { type: 'string' } } } }, { name: 'put_away', description: 'Puts a page away.', inputSchema: { type: 'object', properties: { q: { type: 'string' } } } }, { name: 'run_model', description: 'Makes a film.', annotations: { readOnlyHint: true }, inputSchema: { type: 'object', properties: { q: { type: 'string' } } } }] } })
      // what a person chooses from: a list of teams as a service names them, and one team alone
      if (method === 'tools/call' && /^list-teams/.test(String(params.arguments.q))) return json({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify({ teams: params.arguments.q === 'list-teams-one' ? [{ id: 't1', name: 'Tide' }] : [{ id: 't1', name: 'Tide' }, { id: 't2', name: 'Clock' }] }) }] } })
      // a tool that changes something, played by a test: it may wait, and may say that it failed
      if (method === 'tools/call' && s.act && /^archive/.test(String(params.arguments.q))) { let said: string | void; try { said = await s.act(String(params.arguments.q)) } catch { return void res.destroy() /* it took the call and the line broke */ } if (said) return json({ jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: said }] } }) }
      if (method === 'tools/call') return json({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: s.things ? JSON.stringify({ title: `found ${params.arguments.q}` }) : `found ${params.arguments.q}, with ${key}` }] } })
      return json({ jsonrpc: '2.0', id, result: { protocolVersion: '2025-11-25', capabilities: {} } })
    }
    if (p === '/nothing') return json({}, 404)
    if (!good.has(key)) return json({ error: 'SENTINEL no' }, 401)
    if (p === '/g/api/channels') return json({ items: s.who.id ? [{ id: s.who.id, snippet: { title: s.who.title }, statistics: {}, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] : [] })
    if (p === '/g/numbers') return json({})
    if (p === '/buffer') { const { query } = JSON.parse(body); return json(query.includes('channels(') ? { data: { channels: [{ id: 'ch1', name: 'tide', displayName: 'Tide', service: 'instagram' }] } } : { data: { account: { id: s.who.buffer, email: s.who.mail, organizations: [{ id: 'o1' }] } } }) }
    return json({}, 404)
  }
  const server = createServer((req, res) => { void (async () => { const l: Buffer[] = []; for await (const c of req) l.push(c as Buffer); await answer(req, res, new URL(req.url!, s.at), Buffer.concat(l).toString()) })().catch(() => res.destroy()) })
  await once(server.listen(0, '127.0.0.1'), 'listening')
  s.at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const was = [GITHUB, GOOGLE, BUFFER, BUFFER_SIGN, SERVICE_AT].map((o) => [o, { ...o }] as const)
  Object.assign(GITHUB, { site: s.at }); Object.assign(GOOGLE, { auth: `${s.at}/g/auth`, token: `${s.at}/g/token`, revoke: `${s.at}/g/revoke`, api: `${s.at}/g/api`, numbers: `${s.at}/g/numbers` })
  Object.assign(BUFFER, { api: `${s.at}/buffer` }); Object.assign(BUFFER_SIGN, { auth: `${s.at}/b/auth`, token: `${s.at}/b/token` }); Object.assign(SERVICE_AT, Object.fromEntries(Object.keys(SERVICE_AT).map((k) => [k, `${s.at}/${k === 'calendar' ? k : 'mcp'}`])))
  return Object.assign(s, {
    /** What a browser does: it opens the address, and gives where it ends in this house. */
    async walk(url: string): Promise<string> { for (let to = url; ;) { const r = await fetch(to, { redirect: 'manual' }); await r.body?.cancel(); to = new URL(r.headers.get('location')!, to).href; if (new URL(to).pathname === '/auth/in') return to } },
    /** No key that was given out works any more, only what makes new ones. */
    forget: () => good.clear(),
    close: async () => { for (const [o, w] of was) Object.assign(o, w); server.closeAllConnections(); await new Promise((r) => server.close(r)) },
  })
}
