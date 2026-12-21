import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:https'
import { Federation } from '../src/federation.ts'
import { Hosts, checkReply, pairRequest } from '../src/pairing.ts'
import { fingerprint, newCsr } from '../src/tls.ts'

/** A paired agent: answers /api/creatures, and echoes anything else; only the observatory's client cert gets in. */
async function agent(hosts: Hosts, name: string) {
  const { code } = hosts.newCode()
  const csr = newCsr('agent')
  let port = 0
  // pair with a placeholder url, then serve on a real port with the signed cert
  const reply = checkReply(code, hosts.accept(pairRequest(code, csr.csr, 'https://127.0.0.1:1', name)))
  const seen: string[] = []
  const server = createServer({ key: csr.key, cert: reply.cert, ca: reply.ca, requestCert: true, rejectUnauthorized: true }, (req, res) => {
    const fp = fingerprint((req.socket as any).getPeerCertificate(true).raw)
    if (fp !== reply.clientFingerprint) { res.writeHead(401); return res.end() }
    seen.push(`${req.method} ${req.url}`)
    if (req.url === '/api/creatures') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ creatures: [{ id: 1, runtime: 'bare', name: 'Moss', alive: true }, { id: 2, runtime: 'container', name: null, alive: true }] })) }
    if (req.url === '/api/c/2/live') { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('data: 1\n\n'); setTimeout(() => res.end('data: 2\n\n'), 50); return }
    let b = ''
    req.on('data', (c) => (b += c))
    req.on('end', () => { res.writeHead(201, { 'content-type': 'application/json', 'set-cookie': 'x=1' }); res.end(JSON.stringify({ url: req.url, method: req.method, body: b, cookie: req.headers.cookie ?? null })) })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as any).port
  // the host's address as it will be known
  const all = JSON.parse(require_('fs').readFileSync(join((hosts as any).dir, 'hosts.json'), 'utf8'))
  all.hosts.find((h: any) => h.id === reply.hostId).url = `https://127.0.0.1:${port}`
  require_('fs').writeFileSync(join((hosts as any).dir, 'hosts.json'), JSON.stringify(all))
  return { id: reply.hostId, seen, close: () => new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections() }) }
}
import { createRequire } from 'node:module'
const require_ = createRequire(import.meta.url)

test('creatures of every paired host are listed by global ids, with each host online or not', async () => {
  const k = mkdtempSync(join(tmpdir(), 'fed-'))
  const now = { t: 5000 }
  const hosts = new Hosts(k, () => now.t, { boardPort: 8443 })
  const a = await agent(hosts, 'attic')
  const b = await agent(hosts, 'shed')
  const f = new Federation(hosts, () => now.t)
  try {
    await f.poll()
    assert.deepEqual(f.creatures().map((c) => [c.id, c.host, c.name]), [['h1:1', 'h1', 'Moss'], ['h1:2', 'h1', null], ['h2:1', 'h2', 'Moss'], ['h2:2', 'h2', null]])
    assert.deepEqual(f.hosts().map((h) => [h.id, h.name, h.status, h.lastSeen]), [['h1', 'attic', 'online', 5000], ['h2', 'shed', 'online', 5000]])
    await b.close()
    now.t = 9000
    await f.poll()
    assert.deepEqual(f.hosts().map((h) => [h.id, h.status, h.lastSeen]), [['h1', 'online', 9000], ['h2', 'unreachable', 5000]])
    assert.equal(f.creatures().filter((c) => c.host === 'h2').length, 2, 'last seen, still listed')
    hosts.remove('h1')
    assert.deepEqual(f.creatures().map((c) => c.host), ['h2', 'h2'])
  } finally { await a.close(); await b.close() }
})

test('a request is passed to its host as the observatory, never with the browser cookie; a stream streams; an impostor is refused', async () => {
  const k = mkdtempSync(join(tmpdir(), 'fed-'))
  const hosts = new Hosts(k, () => 1, { boardPort: 8443 })
  const a = await agent(hosts, 'attic')
  const f = new Federation(hosts, () => 1)
  try {
    const r = await f.request('h1', 'POST', '/api/c/2/command', { 'content-type': 'application/json' }, Buffer.from('{"do":"pause"}'))
    assert.equal(r.status, 201)
    const body = JSON.parse((await r.body()).toString())
    assert.deepEqual(body, { url: '/api/c/2/command', method: 'POST', body: '{"do":"pause"}', cookie: null })
    const live = await f.request('h1', 'GET', '/api/c/2/live', {})
    assert.equal((await live.body()).toString(), 'data: 1\n\ndata: 2\n\n')
    await assert.rejects(f.request('h9', 'GET', '/x', {}), /no such host/)
    // a different certificate at the host's address is not the host
    const all = JSON.parse(require_('fs').readFileSync(join(k, 'hosts.json'), 'utf8'))
    all.hosts[0].fingerprint = 'AA:' + all.hosts[0].fingerprint.slice(3)
    require_('fs').writeFileSync(join(k, 'hosts.json'), JSON.stringify(all))
    await assert.rejects(f.request('h1', 'GET', '/api/creatures', {}), /cannot be reached/)
  } finally { await a.close() }
})
