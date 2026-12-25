import { createServer, request as httpRequest, type ClientRequest, type IncomingMessage, type OutgoingHttpHeaders, type ServerResponse } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { PeerCertificate, TLSSocket } from 'node:tls'
import { agentTls, readAgent } from './agent.ts'
import { FAR_HEADER } from './far.ts'
import type { Hosts } from './pairing.ts'
import { fingerprint } from './tls.ts'

/** The two doors between the relay of a paired computer and the relay of the house (see far.ts). Neither holds a key or
 *  reads a call: they carry it, and say for certain where it came from. Only calls to a model or a connection pass. */
const PASSES = /^\/far\/(v1|v1beta|connections)(\/|\?|$)/
// nothing that says who is calling but the token, and nothing that belongs to one hop only
const NOT_ON = /^(host|connection|keep-alive|transfer-encoding|upgrade|te|trailer|proxy-.*|cookie|x-far-.*|x-creature.*|x-forwarded-.*|forwarded)$/
const BACK = ['content-type', 'retry-after', 'etag', 'link', 'location', 'mcp-session-id', 'mcp-protocol-version']

const fail = (res: ServerResponse, status: number, error: string) => { if (res.headersSent) return void res.destroy(); res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error: { message: error } })) }
const AWAY = 'the house cannot be reached right now'
const kept = (req: IncomingMessage): OutgoingHttpHeaders => Object.fromEntries(Object.entries(req.headers).filter(([h, v]) => !NOT_ON.test(h) && typeof v === 'string'))

/** Carries a call on as it comes, both ways, without a limit in time: a model may be silent for minutes. */
function carry(req: IncomingMessage, res: ServerResponse, up: ClientRequest) {
  up.on('socket', (s) => s.setKeepAlive(true, 60_000))
  up.on('error', () => fail(res, 502, AWAY))
  up.on('response', (r) => {
    res.writeHead(r.statusCode ?? 502, Object.fromEntries(BACK.flatMap((h) => (r.headers[h] ? [[h, r.headers[h]!]] : []))))
    // cut short on its way, it must not look whole here
    r.on('error', () => res.destroy())
    r.on('aborted', () => res.destroy())
    r.pipe(res)
  })
  res.on('close', () => { if (!res.writableFinished) up.destroy() })
  req.on('error', () => up.destroy())
  req.pipe(up)
}

const listen = (server: ReturnType<typeof createServer>, port: number, host: string) => new Promise<{ port: number; close(): Promise<void> }>((resolve, reject) => {
  server.once('error', reject)
  server.listen(port, host, () => resolve({ port: (server.address() as { port: number }).port, close: () => new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections() }) }))
})

/** On a paired computer: where its relay hands over what is the house's to answer. It listens on this computer only. The
 *  call goes to the house as this computer, by the key that never left it, and only to the house it was paired with. */
export function startDoor(o: { dir: string; port: number; host?: string }): Promise<{ port: number; close(): Promise<void> }> {
  return listen(createServer((req, res) => {
    if (!PASSES.test(req.url ?? '')) return fail(res, 404, 'not found')
    const st = readAgent(o.dir), tls = agentTls(o.dir)
    if (!st || !tls) return fail(res, 503, AWAY)
    const u = new URL(st.board)
    carry(req, res, httpsRequest({
      host: u.hostname, port: Number(u.port), method: req.method, path: req.url, agent: false, ...tls, headers: kept(req),
      checkServerIdentity: (_h: string, cert: PeerCertificate) => (cert.raw && fingerprint(cert.raw) === st.boardFingerprint ? undefined : new Error('not the house')),
    }))
  }), o.port, o.host ?? '127.0.0.1')
}

/** In the house, behind the listener that asks every caller for a certificate the house signed: a call of a paired
 *  computer goes to the relay of the house, with the name of the computer it came from. False when the address is not
 *  for the door. */
export function farDoor(o: { hosts: Hosts; relay: string }): (req: IncomingMessage, res: ServerResponse) => Promise<boolean> {
  return async (req, res) => {
    if (!(req.url ?? '').startsWith('/far/')) return false
    if (!PASSES.test(req.url!)) { fail(res, 404, 'not found'); return true }
    const peer = (req.socket as TLSSocket).getPeerCertificate?.(true)
    const host = peer?.raw ? o.hosts.byFingerprint(fingerprint(peer.raw)) : null
    if (!host) { fail(res, 401, 'this computer is not paired with the house'); return true }
    carry(req, res, httpRequest(new URL(req.url!.slice('/far'.length), o.relay), { method: req.method, agent: false, headers: { ...kept(req), [FAR_HEADER]: host.id } }))
    return true
  }
}
