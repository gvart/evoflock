import { mock, test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, type IncomingMessage } from 'node:http'
import { createServer as createHttps } from 'node:https'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assign, normalUrl, readModels, saveModel } from '../src/models.ts'
import { startRelay } from '../src/relay.ts'
import { untouched } from './fixtures/spend.ts'
import { checkReply, Hosts, pairRequest } from '../src/pairing.ts'
import { boardServerCert, fingerprint, newCsr } from '../src/tls.ts'
import { farDoor, startDoor } from '../src/far-door.ts'
import { FAR_BASE, FAR_HEADER, farEntry, farModel, farOf, mirrorOf, setFar, setFarHost } from '../src/far.ts'
import { checkGive } from '../src/minds.ts'
import { REMOTE_BASE } from '../src/board-server.ts'
import { markOf, saveToken } from '../src/connection-store.ts'
import { mindWorld } from './fixtures/minds.ts'
import { readFileSync } from 'node:fs'

const KEY = 'sk-very-secret-key-9876'
type Got = { url: string; headers: IncomingMessage['headers']; body: string }

/** A house with a model and its key, and paired computers whose creature 2 was given that model: the model's server, the
 *  relay and the door of the house, and for each computer its own door and relay. */
async function world(t: TestContext, own: { models?: string; connections?: string } = {}) {
  const got: Got[] = []
  const server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => { got.push({ url: req.url!, headers: req.headers, body: Buffer.concat(chunks).toString() }); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"said":"hello"}') })
  })
  await once(server.listen(0, '127.0.0.1'), 'listening')
  const log = mock.method(console, 'log', () => {}), err = mock.method(console, 'error', () => {})
  const closing: (() => unknown)[] = [() => { server.closeAllConnections(); server.close() }, () => log.mock.restore(), () => err.mock.restore()]
  t.after(async () => { for (const c of closing) await c() })

  // the house
  const house = own.models ?? mkdtempSync(join(tmpdir(), 'far-house-')), keeper = mkdtempSync(join(tmpdir(), 'far-keeper-'))
  saveModel(house, { id: 'm1', name: 'Own model', provider: 'local', modelId: 'own:8b', deepId: null, baseUrl: normalUrl(`127.0.0.1:${(server.address() as AddressInfo).port}`), keyEnd: null, contextWindow: 32_000, test: null })
  const houseConnections = own.connections ?? mkdtempSync(join(tmpdir(), 'far-connections-'))
  const relay = await startRelay({ dir: house, port: 0, host: '127.0.0.1', spend: untouched, keyOf: (id) => (id === 'm1' ? KEY : null), connections: houseConnections })
  const hosts = new Hosts(keeper, Date.now, { boardPort: 0 })
  const door = farDoor({ hosts, relay: `http://127.0.0.1:${relay.port}` })
  const listener = createHttps({ ...boardServerCert(join(keeper, 'tls')), requestCert: true, rejectUnauthorized: true }, (req, res) => { void door(req, res).then((took) => { if (!took) { res.writeHead(404); res.end() } }) })
  await once(listener.listen(0, '127.0.0.1'), 'listening')
  const board = `https://127.0.0.1:${(listener.address() as AddressInfo).port}`
  closing.push(() => relay.close(), () => { listener.closeAllConnections(); listener.close() })

  /** A paired computer whose creature 2 has the model; `far`: the number the house knows that creature by. */
  async function computer(name: string, far: number, its: { models?: string; connections?: string } = {}) {
    const { code } = hosts.newCode(), csr = newCsr('agent')
    const reply = checkReply(code, hosts.accept(pairRequest(code, csr.csr, `https://${name}.example:8444`, name)))
    const dir = mkdtempSync(join(tmpdir(), 'far-agent-')), models = its.models ?? mkdtempSync(join(tmpdir(), 'far-models-'))
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'agent.key'), csr.key)
    writeFileSync(join(dir, 'agent.json'), JSON.stringify({ hostId: reply.hostId, observatory: 'http://house', cert: reply.cert, ca: reply.ca, clientFingerprint: reply.clientFingerprint, board, boardFingerprint: fingerprint(boardServerCert(join(keeper, 'tls')).cert) }))
    // as the web app of the house does it: a token in the house, and what the computer is told
    const given = assign(house, far, 'm1', { kind: 'time', minutesPerDay: 60 })
    setFarHost(house, far, reply.hostId)
    saveModel(models, mirrorOf(farEntry(readModels(house)[0]!)))
    const own = assign(models, 2, farModel('m1'), checkGive(models, farModel('m1'), { kind: 'time', minutesPerDay: 60 }).limit)
    setFar(models, 2, { mind: given.token })
    const out = await startDoor({ dir, port: 0 })
    const connections = its.connections ?? mkdtempSync(join(tmpdir(), 'far-connections-'))
    const r = await startRelay({ dir: models, port: 0, host: '127.0.0.1', spend: untouched, keyOf: () => null, door: `http://127.0.0.1:${out.port}`, connections })
    closing.push(() => r.close(), () => out.close())
    return { id: reply.hostId, models, connections, token: own.token, houseToken: given.token, relay: r.port, door: out.port }
  }
  const call = async (port: number, token: string, o: { path?: string; headers?: Record<string, string>; method?: string } = {}) => {
    const r = await fetch(`http://127.0.0.1:${port}${o.path ?? '/v1/chat/completions'}`, { method: o.method ?? 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...o.headers }, ...(o.method === 'GET' ? {} : { body: JSON.stringify({ model: 'own:8b', messages: [{ role: 'user', content: 'hi' }] }) }) })
    return { status: r.status, text: await r.text() }
  }
  return { got, house, houseConnections, relay, computer, call, board }
}

test('the numbers of far creatures are the ones the boards give', () => assert.equal(FAR_BASE, REMOTE_BASE))

test('a creature on a paired computer thinks with a model of the house, and the key stays in the house', async (t) => {
  const w = await world(t)
  const a = await w.computer('one', FAR_BASE)
  const r = await w.call(a.relay, a.token)
  assert.equal(r.status, 200)
  assert.equal(r.text, '{"said":"hello"}')
  assert.equal(w.got.length, 1)
  assert.equal(w.got[0]!.headers.authorization, `Bearer ${KEY}`)
  assert.equal(w.got[0]!.headers[FAR_HEADER], undefined)
  assert.equal(JSON.parse(w.got[0]!.body).model, 'own:8b')
  // the paired computer holds no key and no address of the model
  const kept = JSON.stringify(readModels(a.models))
  assert.ok(!kept.includes(KEY) && !/127\.0\.0\.1/.test(kept))
})

test('a token of the house opens nothing but through the door, from the computer its creature lives on', async (t) => {
  const w = await world(t)
  const a = await w.computer('one', FAR_BASE), b = await w.computer('two', FAR_BASE + 1)
  // straight at the relay of the house, as a creature of the house could try it
  assert.equal((await w.call(w.relay.port, a.houseToken)).status, 401)
  assert.equal((await w.call(w.relay.port, a.houseToken, { headers: { [FAR_HEADER]: b.id } })).status, 401)
  // through the door of the other computer, which says who it is itself
  assert.equal((await w.call(b.door, a.houseToken, { path: '/far/v1/chat/completions', headers: { [FAR_HEADER]: a.id } })).status, 401)
  assert.equal((await w.call(a.door, a.houseToken, { path: '/far/v1/chat/completions' })).status, 200)
  // a creature there cannot use the door for anything but models and connections
  assert.equal((await w.call(a.door, a.houseToken, { path: '/far/spend', method: 'GET' })).status, 404)
  assert.equal((await w.call(a.door, a.houseToken, { path: '/spend', method: 'GET' })).status, 404)
  assert.equal(w.got.length, 1)
})

test('without the house nothing is answered, and what was taken away in the house is gone at once', async (t) => {
  const w = await world(t)
  const a = await w.computer('one', FAR_BASE)
  // a wrong token of its own computer
  assert.equal((await w.call(a.relay, 'f'.repeat(64))).status, 401)
  const { unassign } = await import('../src/models.ts')
  unassign(w.house, FAR_BASE)
  assert.equal((await w.call(a.relay, a.token)).status, 401)
  setFar(a.models, 2, { mind: null })
  assert.equal(farOf(a.models, 2), null)
  assert.equal((await w.call(a.relay, a.token)).status, 503)
  assert.equal(w.got.length, 0)
})

test('a house without the pairing lets no one in', async (t) => {
  const w = await world(t)
  const r = await fetch(`${w.board}/far/v1/chat/completions`, { method: 'POST' }).then((x) => x.status, () => 'refused')
  assert.equal(r, 'refused')
})

test('its calls to connections go to the house too, under the same rule', async (t) => {
  const w = await world(t)
  const a = await w.computer('one', FAR_BASE), b = await w.computer('two', FAR_BASE + 1)
  const word = 'c'.repeat(64)
  // the creature holds the token; its computer and the house each know it by its mark
  saveToken(a.connections, 2, markOf(word))
  saveToken(w.houseConnections, FAR_BASE, markOf(word))
  const list = (port: number, o: { path?: string; headers?: Record<string, string> } = {}) => w.call(port, word, { method: 'GET', path: '/connections', ...o })
  // not marked as one that has its connections in the house: its own computer answers, which has none
  const own = await list(a.relay)
  setFar(a.models, 2, { connections: true })
  const far = await list(a.relay)
  assert.equal(far.status, 200)
  assert.equal(far.text, own.text, 'the house has given it nothing either')
  assert.deepEqual(farOf(a.models, 2), { mind: a.houseToken, connections: true })
  // the token alone, elsewhere, opens nothing
  assert.equal((await list(w.relay.port)).status, 401)
  assert.equal((await list(w.relay.port, { headers: { [FAR_HEADER]: a.id } })).status, 200, 'only the door of the house can say so: it is the one that reaches the relay from this computer')
  assert.equal((await list(b.door, { path: '/far/connections' })).status, 401)
  assert.equal((await list(a.door, { path: '/far/connections' })).status, 200)
  // taken away in the house
  saveToken(w.houseConnections, FAR_BASE, null)
  assert.equal((await list(a.relay)).status, 401)
})

test('a connection of the house is given to a creature on a paired computer, used there, and taken back', async (t) => {
  const SECRET = 'ha-secret-token-12345'
  const asked: { url: string; auth: string | undefined }[] = []
  const service = createServer((req, res) => { asked.push({ url: req.url!, auth: req.headers.authorization }); res.writeHead(200, { 'content-type': 'application/json' }); res.end(`{"light":"on","echo":"${SECRET}"}`) })
  await once(service.listen(0, '127.0.0.1'), 'listening')
  t.after(() => { service.closeAllConnections(); service.close() })
  // two whole installations: the house and the paired computer, each with its own helper
  const house = mindWorld(), there = mindWorld()
  const w = await world(t, { models: house.models, connections: house.connections })
  const a = await w.computer('one', FAR_BASE, { models: there.models, connections: there.connections })
  const add = await house.s.handle({ do: 'connection-add', set: { kind: 'homeassistant', name: 'House lights', values: { address: `http://127.0.0.1:${(service.address() as AddressInfo).port}`, secret: SECRET } } } as any)
  assert.equal(add.ok, true, add.error)
  const id = add.connect!.about!.id
  // the paired computer makes the way in for its creature, and tells the house only the mark of its token
  const way = await there.s.handle({ do: 'far-set', creature: 1, connections: true } as any)
  assert.equal(way.ok, true, way.error)
  const { token } = JSON.parse(readFileSync(join(there.e.dataDir, 'control', 'connect.json'), 'utf8'))
  assert.equal(way.far!.mark, markOf(token))
  assert.ok(!JSON.stringify(way).includes(token))
  const far = { host: a.id, life: 1, mark: way.far!.mark }
  // not given yet: the house answers, and has nothing for it
  const list = async () => JSON.parse((await w.call(a.relay, token, { method: 'GET', path: '/connections' })).text)
  assert.equal((await w.call(a.relay, token, { method: 'GET', path: '/connections' })).status, 401, 'the house does not know it yet')
  const gave = await house.s.handle({ do: 'connection-give', id, creature: FAR_BASE, give: true, far } as any)
  assert.equal(gave.ok, true, gave.error)
  assert.deepEqual((await list()).connections.map((c: any) => c.name), ['House lights'])
  // it uses it: the secret is added in the house, and taken out of the answer
  const used = await fetch(`http://127.0.0.1:${a.relay}/connections/${id}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ method: 'GET', path: '/api/states' }) })
  const text = await used.text()
  assert.equal(used.status, 200, text)
  assert.deepEqual(asked, [{ url: '/api/states', auth: `Bearer ${SECRET}` }])
  assert.ok(!text.includes(SECRET))
  // the house lists it among those who have it, and a creature of the house's own number cannot be passed off as far
  const all = await house.s.handle({ do: 'connection-list' } as any)
  assert.deepEqual(all.connect!.connections![0]!.who, [FAR_BASE])
  assert.equal((await house.s.handle({ do: 'connection-give', id, creature: 1, give: true, far } as any)).status, 400)
  assert.equal((await house.s.handle({ do: 'connection-give', id, creature: FAR_BASE + 5, give: true, far: { host: a.id, life: 1 } } as any)).status, 409)
  // taken back in the house: at once nothing is left there
  assert.equal((await house.s.handle({ do: 'connection-give', id, creature: FAR_BASE, give: false, far: { host: a.id, life: 1 } } as any)).ok, true)
  assert.deepEqual((await list()).connections, [])
  // and when its life ends, its token opens nothing
  await house.s.handle({ do: 'connection-give', id, creature: FAR_BASE, give: true, far } as any)
  assert.equal((await house.s.handle({ do: 'far-gone', far: FAR_BASE } as any)).ok, true)
  assert.equal((await w.call(a.relay, token, { method: 'GET', path: '/connections' })).status, 401)
  assert.equal(asked.length, 1)
})
