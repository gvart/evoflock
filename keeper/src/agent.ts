import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { request } from 'node:https'
import { join } from 'node:path'
import type { PeerCertificate } from 'node:tls'
import { SEND_MS } from './clock.ts'
import { lifeHeaders } from './afar.ts'
import type { People } from './chat.ts'
import { checkReply, pairRequest, type PairReply } from './pairing.ts'
import { fingerprint, newCsr } from './tls.ts'

/** A host agent's pairing with its observatory (agent.json), its key apart (agent.key, 0600). */
export type AgentState = { hostId: string; observatory: string; cert: string; ca: string; clientFingerprint: string; board: string; boardFingerprint: string }

const stateFile = (dir: string) => join(dir, 'agent.json')
const keyFile = (dir: string) => join(dir, 'agent.key')
function write(file: string, data: string, mode: number) {
  const tmp = `${file}.tmp`
  writeFileSync(tmp, data, { mode })
  chmodSync(tmp, mode)
  renameSync(tmp, file)
}

export function readAgent(dir: string): AgentState | null {
  try { return JSON.parse(readFileSync(stateFile(dir), 'utf8')) as AgentState } catch { return null }
}
/** The agent's own certificate and key, and the CA it trusts; null when not paired. */
export function agentTls(dir: string): { key: string; cert: string; ca: string } | null {
  const s = readAgent(dir)
  if (!s) return null
  try { return { key: readFileSync(keyFile(dir), 'utf8'), cert: s.cert, ca: s.ca } } catch { return null }
}
export function forgetAgent(dir: string) {
  rmSync(stateFile(dir), { force: true })
  rmSync(keyFile(dir), { force: true })
}

/** Pairs with an observatory: a new key that never leaves here, signed by it; its certificates pinned. */
export async function pairAgent(dir: string, o: { observatory: string; code: string; url: string; name: string }): Promise<AgentState> {
  const obs = new URL(o.observatory)
  const { key, csr } = newCsr('agent')
  const r = await fetch(new URL('/api/hosts/accept', obs), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(pairRequest(o.code, csr, o.url, o.name)), signal: AbortSignal.timeout(60_000) })
  const body = (await r.json().catch(() => ({}))) as PairReply & { error?: string }
  if (!r.ok) throw new Error(`the observatory refused: ${body.error ?? r.status} (is the code right, and under 10 minutes old?)`)
  const got = checkReply(o.code, body)
  const state: AgentState = { hostId: got.hostId, observatory: obs.origin, cert: got.cert, ca: got.ca, clientFingerprint: got.clientFingerprint, board: `https://${obs.hostname}:${got.boardPort}`, boardFingerprint: got.boardFingerprint }
  mkdirSync(dir, { recursive: true, mode: 0o750 })
  write(keyFile(dir), key, 0o600)
  write(stateFile(dir), JSON.stringify(state, null, 2), 0o640)
  return state
}

const BODY_MAX = 8_000_000 // a 5 MB image as base64, and its words
/** The board for this host's creatures: each comes with its own token, which stays here. The request goes on to the
 *  observatory's board as this host, with the creature's number and the name it chose. */
export function startBoardProxy(o: { dir: string; port: number; host: string; creatureOf(token: string): number | null; nameOf(n: number): string | null; /** which life lives there, for the chat */ lifeOf?: People['life'] }): Promise<{ port: number; close(): Promise<void> }> {
  const fail = (res: ServerResponse, status: number, error: string) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error })) }
  async function handle(req: IncomingMessage, res: ServerResponse) {
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1]
    const n = token ? o.creatureOf(token) : null
    if (n === null) return fail(res, 401, 'this board needs your token')
    const st = readAgent(o.dir), tls = agentTls(o.dir)
    if (!st || !tls) return fail(res, 503, 'the board cannot be reached just now')
    // files of the chat are up to 1 GB: they go on as they come, both ways, and are measured where they are kept
    const flows = (req.url ?? '').startsWith('/chat/files')
    const chunks: Buffer[] = []
    let size = 0
    if (!flows) for await (const c of req) { size += (c as Buffer).length; if (size > BODY_MAX) return fail(res, 413, 'that is too large'); chunks.push(c as Buffer) }
    const body = Buffer.concat(chunks)
    const u = new URL(st.board)
    const name = o.nameOf(n)
    const up = request({
      host: u.hostname, port: Number(u.port), method: req.method, path: req.url, agent: false, ...tls,
      checkServerIdentity: (_h: string, cert: PeerCertificate) => (cert.raw && fingerprint(cert.raw) === st.boardFingerprint ? undefined : new Error('not the board')),
      headers: { 'x-creature': String(n), ...(name ? { 'x-creature-name': encodeURIComponent(name) } : {}), ...(req.headers['content-type'] ? { 'content-type': req.headers['content-type'] } : {}), ...(o.lifeOf ? lifeHeaders(o.lifeOf(n)) : {}),
        ...(!flows ? { 'content-length': String(body.length) } : req.headers['content-length'] !== undefined ? { 'content-length': req.headers['content-length'] } : {}) },
    }, (r) => {
      const more = Object.fromEntries(['content-length', 'content-disposition', 'content-security-policy', 'x-content-type-options'].flatMap((h) => (flows && typeof r.headers[h] === 'string' ? [[h, r.headers[h] as string]] : [])))
      res.writeHead(r.statusCode ?? 502, { 'content-type': r.headers['content-type'] ?? 'application/json; charset=utf-8', ...more })
      // cut short on its way, it must not look whole here
      r.on('error', () => res.destroy())
      r.pipe(res)
    })
    up.setTimeout(30_000, () => up.destroy(new Error('timed out')))
    up.on('error', () => { if (!res.headersSent) fail(res, 503, 'the board cannot be reached just now'); else if (flows) res.destroy(); else res.end() })
    res.on('close', () => { if (!res.writableEnded) up.destroy() })
    if (flows) { req.on('error', () => up.destroy()); req.pipe(up) } else up.end(body)
  }
  const server = createServer((req, res) => { handle(req, res).catch(() => { if (!res.headersSent) fail(res, 500, 'something went wrong'); else res.end() }) })
  server.requestTimeout = SEND_MS
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(o.port, o.host, () => resolve({
      port: (server.address() as { port: number }).port,
      close: () => new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections() }),
    }))
  })
}
