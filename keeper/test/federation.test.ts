import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { agent } from './fixtures/agents.ts'
import { Federation } from '../src/federation.ts'
import { Hosts } from '../src/pairing.ts'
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
