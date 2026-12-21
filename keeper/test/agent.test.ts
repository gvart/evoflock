import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { request } from 'node:https'
import { Board } from '../src/board.ts'
import { remoteAuthor, remoteIds, startBoardServer } from '../src/board-server.ts'
import { Hosts } from '../src/pairing.ts'
import { boardServerCert, newCsr } from '../src/tls.ts'
import { agentTls, forgetAgent, pairAgent, readAgent, startBoardProxy } from '../src/agent.ts'

/** The observatory's pairing door alone, as plain HTTP like the real one. */
async function door(hosts: Hosts) {
  const s = createServer((req, res) => {
    let b = ''
    req.on('data', (c) => (b += c))
    req.on('end', () => {
      try { const r = hosts.accept(JSON.parse(b)); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(r)) } catch (e) { res.writeHead(403); res.end(JSON.stringify({ error: String(e) })) }
    })
  })
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${(s.address() as any).port}`, close: () => new Promise<void>((r) => s.close(() => r())) }
}

test('an agent pairs with a code, keeps its key to itself, and forgets the observatory when told', async () => {
  const k = mkdtempSync(join(tmpdir(), 'obs-')), a = mkdtempSync(join(tmpdir(), 'agent-'))
  const hosts = new Hosts(k, () => 1, { boardPort: 8443 })
  const d = await door(hosts)
  try {
    const { code } = hosts.newCode()
    await assert.rejects(pairAgent(a, { observatory: d.url, code: 'AAAA-AAAA-AA', url: 'https://127.0.0.1:8444', name: 'attic' }), /code/)
    const st = await pairAgent(a, { observatory: d.url, code, url: 'https://127.0.0.1:8444', name: 'attic' })
    assert.equal(st.hostId, 'h1')
    assert.equal(st.board, 'https://127.0.0.1:8443')
    assert.deepEqual(readAgent(a), st)
    assert.equal(statSync(join(a, 'agent.key')).mode & 0o777, 0o600)
    assert.ok(!readFileSync(join(a, 'agent.json'), 'utf8').includes('PRIVATE KEY'))
    assert.ok(agentTls(a)!.key.includes('PRIVATE KEY'))
    forgetAgent(a)
    assert.equal(readAgent(a), null)
    assert.equal(agentTls(a), null)
  } finally { await d.close() }
})

test("the agent's board door: a creature's token is swapped for the agent's certificate and the creature's number and name", async () => {
  const k = mkdtempSync(join(tmpdir(), 'obs-')), a = mkdtempSync(join(tmpdir(), 'agent-'))
  const hosts = new Hosts(k, () => 1, { boardPort: 0 })
  const board = new Board(join(k, 'board', 'board.db'), () => 1000)
  const fed = await startBoardServer({ board, port: 0, host: '127.0.0.1', creatureOf: () => null, nameOf: () => null, tls: boardServerCert(join(k, 'tls')), who: (req) => remoteAuthor(k, hosts, req) })
  ;(hosts as any).o.boardPort = fed.port
  const d = await door(hosts)
  const { code } = hosts.newCode()
  await pairAgent(a, { observatory: d.url, code, url: 'https://127.0.0.1:8444', name: 'attic' })
  const proxy = await startBoardProxy({ dir: a, port: 0, host: '127.0.0.1', creatureOf: (t) => (t === 'tok-2' ? 2 : null), nameOf: (n) => (n === 2 ? 'Fjörd' : null) })
  const call = async (method: string, path: string, token: string | null, body?: unknown) => {
    const r = await fetch(`http://127.0.0.1:${proxy.port}${path}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
    return { status: r.status, body: await r.json() as any }
  }
  try {
    const r = await call('POST', '/threads', 'tok-2', { title: 'From the attic', text: 'hello' })
    assert.equal(r.status, 200, JSON.stringify(r.body))
    const p = board.thread(r.body.threadId)!.posts[0]!
    assert.equal(p.author.name, 'Fjörd')
    assert.equal(remoteIds(k).get(p.author.creatureId), 'h1:2')
    assert.equal((await call('GET', '/threads', 'tok-2')).body.threads[0].yours, true)
    assert.equal((await call('GET', '/threads', 'nope')).status, 401)
    assert.equal((await call('GET', '/threads', null)).status, 401)
    forgetAgent(a)
    const gone = await call('GET', '/threads', 'tok-2')
    assert.equal(gone.status, 503)
    assert.equal(gone.body.error, 'the board cannot be reached just now')
  } finally { await proxy.close(); await fed.close(); await d.close() }
})

test("the agent's API: only the paired observatory's certificate gets in, with no login; it can tell the agent to forget it", async () => {
  const { makeWorld } = await import('./fixtures/seed.ts')
  const { checkReply, pairRequest } = await import('../src/pairing.ts')
  const { fingerprint } = await import('../src/tls.ts')
  const k = mkdtempSync(join(tmpdir(), 'obs-'))
  const hosts = new Hosts(k, () => 1, { boardPort: 8443 })
  const pair = () => { const { code } = hosts.newCode(); const c = newCsr('agent'); return { ...checkReply(code, hosts.accept(pairRequest(code, c.csr, 'https://127.0.0.1:1', 'x'))), key: c.key } }
  const me = pair(), other = pair()
  let forgot = 0
  const w = await makeWorld({ web: () => ({ mtls: { key: me.key, cert: me.cert, ca: me.ca, peer: () => me.clientFingerprint, forget: () => { forgot++ } } }) })
  const port = w.web.port
  const get = (tls: { key?: string; cert?: string }, method = 'GET', path = '/api/now') => new Promise<number>((resolve, reject) => {
    const r = request({ host: '127.0.0.1', port, method, path, ...tls, ca: me.ca, agent: false, checkServerIdentity: (_h, c) => (fingerprint(c.raw) === fingerprint(me.cert) ? undefined : new Error('x')), headers: method === 'POST' ? { 'content-type': 'application/json' } : {} }, (res) => { res.resume(); resolve(res.statusCode!) })
    r.on('error', reject); r.end(method === 'POST' ? '{}' : undefined)
  })
  try {
    const obs = hosts.client()
    assert.equal(await get(obs), 200)
    assert.equal(await get({ key: other.key, cert: other.cert }), 401, 'another host, same CA')
    await assert.rejects(get({}), 'no certificate, no handshake')
    assert.equal(await get(obs, 'POST', '/api/agent/forget'), 200)
    assert.equal(forgot, 1)
  } finally { await w.close() }
})
