import { test } from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { makeWorld, T0 } from './fixtures/seed.ts'
import { agent } from './fixtures/agents.ts'
import { Federation } from '../src/federation.ts'
import { LINK, LINK_PATH, checkProof, keepLinks, linkProof } from '../src/link.ts'
import { Hosts } from '../src/pairing.ts'
import { fingerprint, newCsr } from '../src/tls.ts'

async function world() {
  let hosts!: Hosts, fed!: Federation
  const w = await makeWorld({ seed: false, web: (d) => { hosts = new Hosts(d, () => T0, { boardPort: 8443 }); fed = new Federation(hosts, () => T0); return { federation: { hosts, fed }, keeperData: d } } })
  return { w, hosts, fed }
}
/** Knocks at the house as a paired computer would, and says how the house answered. */
const knock = (base: string, headers: Record<string, string>, path = LINK_PATH) => new Promise<number>((done, no) => {
  const r = request(new URL(path, base), { agent: false, headers: { connection: 'Upgrade', upgrade: LINK, ...headers } })
  r.on('response', (res) => { res.resume(); done(res.statusCode ?? 0) }); r.on('upgrade', (_res, s) => { s.destroy(); done(101) }); r.on('error', no); r.end()
})
const until = async (is: () => boolean) => { for (let i = 0; i < 200 && !is(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(is(), 'it did not come') }

test('a paired computer that can’t be reached calls the house itself, and the house speaks to it over that', async () => {
  const { w, hosts, fed } = await world()
  // its address leads nowhere: all that works is what it opens itself
  const a = await agent(hosts, 'attic', { away: true })
  const said: string[] = []
  let links: ReturnType<typeof keepLinks> | null = null
  try {
    await fed.poll()
    assert.deepEqual(fed.hosts().map((h) => [h.id, h.status, h.linked]), [['h1', 'unreachable', false]])
    links = keepLinks({ state: () => ({ hostId: a.id, observatory: w.base }), tls: () => ({ key: a.key, cert: a.cert }), give: (s) => a.server.emit('connection', s), idle: 2, now: () => T0, log: (l) => said.push(l) })
    await until(() => fed.links.linked('h1'))
    // it is asked as soon as it calls, not only in the next round
    await until(() => fed.hosts()[0]!.status === 'online')
    assert.deepEqual(fed.hosts().map((h) => [h.id, h.status, h.linked]), [['h1', 'online', true]])
    assert.deepEqual(fed.creatures().map((c) => [c.id, c.name]), [['h1:1', 'Moss'], ['h1:2', null]])
    assert.deepEqual(said, ['connected to the house'])
    // more at once than it keeps open: each is taken, and another is opened in its place
    const many = await Promise.all(Array.from({ length: 7 }, (_, i) => fed.request('h1', 'POST', `/api/c/2/echo${i}`, { 'content-type': 'application/json' }, Buffer.from(`{"n":${i}}`)).then(async (r) => [r.status, JSON.parse((await r.body()).toString())])))
    assert.deepEqual(many.map(([status, b]) => [status, b.url, b.body]), Array.from({ length: 7 }, (_, i) => [201, `/api/c/2/echo${i}`, `{"n":${i}}`]))
    // a stream comes as it is written
    const live = await fed.request('h1', 'GET', '/api/c/2/live', {})
    assert.equal((await live.body()).toString(), 'data: 1\n\ndata: 2\n\n')
    // one that is dropped halfway does not look whole
    const dropped = await fed.request('h1', 'GET', '/api/c/2/dropped', {})
    await assert.rejects(dropped.body())
    assert.ok(a.seen.includes('GET /api/c/2/live'))
  } finally { links?.close(); await a.close(); await w.close() }
})

test('only a paired computer opens such a connection, and one that was opened in its name is of no use', async () => {
  const { w, hosts, fed } = await world()
  const a = await agent(hosts, 'attic', { away: true })
  try {
    const good = linkProof(a.id, a.key, a.cert, T0)
    assert.equal(checkProof(good, (id) => hosts.byId(id)?.fingerprint ?? null, T0), 'h1')
    assert.equal(await knock(w.base, {}), 403)
    assert.equal(await knock(w.base, good, '/api/hosts/other'), 404)
    assert.equal(await knock(w.base, { ...good, 'x-link-host': 'h2' }), 403, 'a host nobody paired')
    assert.equal(await knock(w.base, { ...good, 'x-link-at': String(T0 + 3_600_000) }), 403, 'said for another time')
    assert.equal(await knock(w.base, linkProof(a.id, a.key, a.cert, T0 - 3_600_000)), 403, 'an old one')
    // somebody with a key of their own, and with the host's certificate but not its key
    const other = newCsr('agent')
    assert.equal(await knock(w.base, { ...linkProof(a.id, other.key, a.cert, T0) }), 403)
    assert.notEqual(fingerprint(a.cert), '')
    assert.equal(fed.links.linked('h1'), false)
    // a connection that is not the host's own, although the house took it for one: the TLS inside finds out
    const fake = await new Promise<import('node:net').Socket>((done, no) => { const r = request(new URL(LINK_PATH, w.base), { agent: false, headers: { connection: 'Upgrade', upgrade: LINK, ...good } }); r.on('upgrade', (_res, s) => done(s)); r.on('error', no); r.end() })
    fake.on('data', (d) => { if (String(d) === 'GO\n') fake.write('OK\n'); else fake.write('not TLS at all') })
    await assert.rejects(fed.request('h1', 'GET', '/api/creatures', {}, undefined, 3000), /cannot be reached/)
    fake.destroy()
    // a host that left: what it opened is closed, and it opens nothing more
    await fed.forget('h1'); hosts.remove('h1')
    assert.equal(await knock(w.base, good), 403)
  } finally { await a.close(); await w.close() }
})
