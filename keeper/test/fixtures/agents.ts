import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'node:https'
import { Hosts, checkReply, pairRequest } from '../../src/pairing.ts'
import { fingerprint, newCsr } from '../../src/tls.ts'

/** A paired agent: answers /api/creatures, and echoes anything else; only the observatory's client cert gets in. */
export async function agent(hosts: Hosts, name: string, o: { /** the house can't reach its address: it has to call the house itself */ away?: boolean; /** it says which version it runs, and brings itself to a newer one when asked */ version?: string } = {}) {
  const { code } = hosts.newCode()
  const csr = newCsr('agent')
  let port = 0
  // pair with a placeholder url, then serve on a real port with the signed cert
  const reply = checkReply(code, hosts.accept(pairRequest(code, csr.csr, 'https://127.0.0.1:1', name)))
  const seen: string[] = []
  let upgrade: { to: string; state: 'running'; at: number } | null = null
  const server = createServer({ key: csr.key, cert: reply.cert, ca: reply.ca, requestCert: true, rejectUnauthorized: true }, (req, res) => {
    const fp = fingerprint((req.socket as any).getPeerCertificate(true).raw)
    if (fp !== reply.clientFingerprint) { res.writeHead(401); return res.end() }
    seen.push(`${req.method} ${req.url}`)
    if (req.url === '/api/creatures' && req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ creatures: [{ id: 1, runtime: 'bare', name: 'Moss', alive: true, state: 'alive', day: 3, lifeId: 1 }, { id: 2, runtime: 'container', name: null, alive: false, state: 'empty', day: null, lifeId: null }] })) }
    if (o.version && req.url === '/api/machine') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ model: 'Test box', room: null, warmth: null, feels: null, onSince: null, place: 'system', version: o.version, upgrades: true, upgrade })) }
    if (o.version && req.url === '/api/upgrade' && req.method === 'POST') {
      let b = ''
      req.on('data', (c) => (b += c))
      req.on('end', () => { const to = JSON.parse(b).version; const later = to.localeCompare(o.version!, 'en', { numeric: true }) > 0; if (later) upgrade = { to, state: 'running', at: 1 }; res.writeHead(later ? 200 : 409, { 'content-type': 'application/json' }); res.end(JSON.stringify(later ? { ok: true } : { ok: false, error: `It runs ${o.version} already.` })) })
      return
    }
    // a command the helper takes its time over
    if (req.url === '/api/c/2/slow') { setTimeout(() => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}') }, 300); return }
    // a stream the host drops halfway
    if (req.url === '/api/c/2/dropped') { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('data: 1\n\n'); setTimeout(() => res.socket?.destroy(), 50); return }
    if (req.url === '/api/c/2/now') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ name: 'Remote two', state: 'awake' })) }
    if (req.url === '/api/c/2/live') { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('data: 1\n\n'); setTimeout(() => res.end('data: 2\n\n'), 50); return }
    if (req.url === '/api/c/2/canvas/file?version=5&path=index.html') { res.writeHead(200, { 'content-type': 'application/octet-stream' }); return res.end('far away') }
    if (req.url?.startsWith('/api/c/2/canvas/file')) { res.writeHead(404); return res.end() }
    let b = ''
    req.on('data', (c) => (b += c))
    // a birth, as the host's steward answers it: its own number for the new creature
    if (req.url === '/api/creatures' && req.method === 'POST') { req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); const got = JSON.parse(b); res.end(JSON.stringify({ ok: true, lifeId: 4, ...(got.runtime === 'container' ? { creatureId: 3 } : {}), got })) }); return }
    req.on('end', () => { res.writeHead(201, { 'content-type': 'application/json', 'set-cookie': 'x=1' }); res.end(JSON.stringify({ url: req.url, method: req.method, body: b, cookie: req.headers.cookie ?? null })) })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as any).port
  // the host's address as it will be known
  const all = JSON.parse(readFileSync(join((hosts as any).dir, 'hosts.json'), 'utf8'))
  if (!o.away) all.hosts.find((h: any) => h.id === reply.hostId).url = `https://127.0.0.1:${port}`
  if (!o.away) writeFileSync(join((hosts as any).dir, 'hosts.json'), JSON.stringify(all))
  return { id: reply.hostId, seen, server, key: csr.key, cert: reply.cert, close: () => new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections() }) }
}
