import { mock, test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type RequestListener } from 'node:http'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { makeWorld, PASSWORD } from './fixtures/seed.ts'
import { mindWorld, PRICE } from './fixtures/minds.ts'
import { BASE, byToken, givenTo, keyReader, largestOf, normalUrl, priceMark, putGiven, readModels, saveKey, saveModel } from '../src/models.ts'
import { PAID, startRelay } from '../src/relay.ts'
import { MONEY_WHY, whyEnded } from '../src/thread.ts'
import { untouched } from './fixtures/spend.ts'
import { call as useTool, fakePi, good } from './fixtures/probe.ts'
import { startFakeOpenai } from '../../engine/test/fixtures/fake-openai.mjs'
import { KeyRefused, look, servedPictures } from '../src/look.ts'
import type { WebOptions } from '../src/web.ts'
import { remoteId } from '../src/board-server.ts'
import { request as httpsRequest } from 'node:https'
import { checkReply, Hosts, pairRequest } from '../src/pairing.ts'
import { newCsr } from '../src/tls.ts'
import { farHost, farModel, farOf } from '../src/far.ts'
import { readTokens } from '../src/connection-store.ts'

const KEY = 'sk-local-SENTINEL-key-9876'
const time = { kind: 'time', minutesPerDay: 60 }

/** The web app over the real steward. */
async function world(over: (dir: string) => Partial<WebOptions> = () => ({}), o: Parameters<typeof mindWorld>[0] = {}) {
  const m = mindWorld(o)
  const w = await makeWorld({ web: (dir) => ({ keeperData: dir, creatureData: dir, send: (c) => m.s.handle(c), ...over(dir) }) })
  writeFileSync(join(w.dir, 'setup.json'), JSON.stringify({ setupDone: true, passwordChanged: true, choices: {} }))
  const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const r = await fetch(w.base + path, { method, headers: { cookie, origin: w.base, 'content-type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    return { status: r.status, body: await r.json() as any }
  }
  return { w, m, call, close: () => w.close() }
}
async function server(fn: RequestListener) {
  const s = createServer(fn)
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  return { at: `127.0.0.1:${(s.address() as AddressInfo).port}`, close: () => { s.closeAllConnections(); return new Promise((r) => s.close(r)) } }
}
const local = { name: 'Home server', provider: 'local', modelId: 'qwen3:8b', baseUrl: 'host:11434' }

test('host:11434, host:11434/, host:11434/v1 and host:11434/v1/ are one address', () => {
  for (const u of ['host:11434', 'host:11434/', 'host:11434/v1', 'host:11434/v1/']) assert.equal(normalUrl(u), 'http://host:11434/v1')
  for (const u of ['host/?', 'host/#x', 'http://host/v1?key=1']) assert.throws(() => normalUrl(u), /\?/)
})

test('a key is stored in the secret file and never returned; the entry shows its last four characters', async () => {
  const { m, w, call, close } = await world()
  try {
    const r = await call('POST', '/api/models', { ...local, key: KEY })
    assert.equal(r.status, 200)
    const { id, ...rest } = r.body
    assert.deepEqual(rest, { name: 'Home server', provider: 'local', modelId: 'qwen3:8b', deepId: null, baseUrl: 'http://host:11434/v1', keyEnd: '9876', contextWindow: null, warning: null, test: null, money: null, priceMark: null, pictures: null, speed: null })
    assert.equal(keyReader(m.models)(id, 'http://host:11434/v1'), KEY)
    const list = await call('GET', '/api/models')
    const change = await call('PATCH', `/api/models/${id}`, { name: 'N', key: KEY + '2' })
    assert.equal(change.body.keyEnd, '8762')
    const bad = await call('PATCH', `/api/models/${id}`, { key: KEY + ' \n' + KEY })
    assert.equal(bad.status, 400)
    const log = JSON.stringify(w.log.since(0, 1000))
    assert.match(log, /model-add/)
    for (const x of [r, list, change, bad, log]) assert.doesNotMatch(JSON.stringify(x), /SENTINEL/)
  } finally { await close() }
})

test('models are added, changed, listed with who uses them, and removed when nobody does', async () => {
  const { call, close } = await world()
  try {
    const { id } = (await call('POST', '/api/models', local)).body
    assert.equal((await call('PUT', '/api/creature/model', { model: id, limit: time })).status, 200)
    assert.deepEqual((await call('GET', '/api/models')).body.models.map((x: any) => [x.id, x.name, x.provider, x.usedBy.map((u: any) => u.id)]), [['claude', 'Claude', 'claude', []], [id, 'Home server', 'local', [1]]])
    const no = await call('DELETE', `/api/models/${id}`)
    assert.equal(no.status, 409)
    assert.match(no.body.error, /in use/)
    assert.deepEqual((await call('PUT', '/api/c/1/creature/model', { model: 'claude', limit: { kind: 'usage' } })), { status: 200, body: { ok: true } })
    assert.deepEqual((await call('DELETE', `/api/models/${id}`)), { status: 200, body: { ok: true } })
    assert.equal((await call('DELETE', `/api/models/${id}`)).status, 404)
    assert.equal((await call('PATCH', `/api/models/${id}`, { name: 'x' })).status, 404)
    assert.equal((await call('POST', '/api/models', { ...local, baseUrl: 'ftp://x' })).status, 400)
  } finally { await close() }
})

test('Claude on a creature that is already connected shows as a model used by it, with no mind.json written', async () => {
  const { w, m, call, close } = await world()
  try {
    writeFileSync(join(w.dir, 'lives.json'), JSON.stringify([{ lifeId: 1, name: null, bornAt: 1, lifespanDays: null, diesAt: null, diedAt: null, mode: 'with', archivePath: null, lastWords: null }]))
    const db = w.brain()
    db.prepare("INSERT OR REPLACE INTO state (key, value) VALUES ('name', 'Wren')").run()
    db.close()
    const { models } = (await call('GET', '/api/models')).body
    assert.deepEqual(models[0].usedBy, [{ id: 1, name: 'Wren' }])
    assert.equal(m.mindOf(1), null)
  } finally { await close() }
})

test('a model whose test failed on tools cannot be given: 409 with the reason', async () => {
  const { m, call, close } = await world()
  try {
    const e = (await call('POST', '/api/models', local)).body
    saveModel(m.models, { ...readModels(m.models)[0]!, test: { at: 1, answered: true, tools: false, error: null } })
    const r = await call('PUT', '/api/creature/model', { model: e.id, limit: time })
    assert.equal(r.status, 409)
    assert.match(r.body.error, /tools/)
    assert.equal((await call('POST', '/api/creatures', { runtime: 'container', lifespanDays: null, mode: 'with', model: e.id, limit: time })).status, 409)
    assert.equal((await call('PUT', '/api/creature/model', { model: e.id, limit: { kind: 'usage' } })).status, 400)
  } finally { await close() }
})

test('every new route needs the login and the same-origin check the others have', async () => {
  const { w, m, call, close } = await world()
  try {
    const routes: [string, string][] = [['POST', '/api/models'], ['PATCH', '/api/models/x'], ['DELETE', '/api/models/x'], ['POST', '/api/models/look'], ['POST', '/api/models/prices'], ['POST', '/api/models/largest'], ['POST', '/api/models/x/test'], ['PUT', '/api/creature/model'], ['PUT', '/api/c/1/creature/model']]
    for (const [method, path] of [['GET', '/api/models'], ...routes]) assert.equal((await call(method!, path!, method === 'GET' ? undefined : {}, { cookie: '' })).status, 401, `${method} ${path}`)
    for (const [method, path] of routes) {
      assert.equal((await call(method, path, {}, { origin: 'http://evil.example' })).status, 403, `${method} ${path}`)
      if (method !== 'DELETE') assert.equal((await call(method, path, {}, { 'content-type': 'text/plain' })).status, 415, `${method} ${path}`)
      assert.equal((await fetch(w.base + path, { method, headers: { cookie: (await login(w.base)), 'content-type': 'application/json' }, body: '{}' })).status, 403, 'an origin must be given')
    }
    for (const c of [{ do: 'model-add', set: { ...local, key: KEY } }, { do: 'creature-model', model: 'claude' }]) assert.equal((await call('POST', '/api/command', c)).status, 400)
    assert.equal((await m.s.handle({ do: 'model-list' })).models!.length, 1)
  } finally { await close() }
})
const login = async (base: string) => (await fetch(base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!

test('a creature on a paired computer gets a model of the house, at birth or later; the key and the limit stay in the house', async () => {
  const asked: { method: string; path: string; body: any }[] = []
  let answer = (_method: string, _path: string): { status: number; body: unknown } => ({ status: 200, body: { ok: true, creatureId: 3 } })
  const fed = {
    hosts: { byId: (id: string) => (id === 'h1' ? { id } : undefined) },
    fed: { creatures: () => [], hosts: () => [], ask: async () => {}, request: async (_h: string, method: string, path: string, _headers: unknown, body?: Buffer) => { asked.push({ method, path, body: body ? JSON.parse(body.toString()) : null }); const a = answer(method, path); return { status: a.status, headers: {}, body: async () => Buffer.from(JSON.stringify(a.body)) } } },
  } as unknown as WebOptions['federation']
  const { m, w, call, close } = await world(() => ({ federation: fed }))
  const born = { host: 'h1', runtime: 'container', lifespanDays: null, mode: 'with' }
  try {
    const e = (await call('POST', '/api/models', { ...local, key: KEY })).body
    const far = remoteId(w.dir, 'h1', 3), name = farModel(e.id)
    // at a birth: the computer hears of the model, gives it to the newborn, and then gets the token of the house for it
    const birth = await call('POST', '/api/creatures', { ...born, model: e.id, limit: time })
    assert.equal(birth.status, 200)
    assert.deepEqual(birth.body, { ok: true, creatureId: 'h1:3' })
    assert.deepEqual(asked.map((a) => `${a.method} ${a.path}`), ['PUT /api/far', 'POST /api/creatures', 'PUT /api/far'])
    assert.deepEqual(asked[0]!.body, { entry: { id: e.id, name: 'Home server', modelId: 'qwen3:8b', deepId: null, contextWindow: null, format: 'chat', money: false } })
    assert.deepEqual(asked[1]!.body, { runtime: 'container', lifespanDays: null, mode: 'with', model: name, limit: time })
    const given = givenTo(m.models, far)!
    assert.deepEqual(asked[2]!.body, { creature: 3, token: given.token })
    assert.deepEqual([given.model, given.limit], [e.id, time])
    assert.equal(farHost(m.models, far), 'h1')
    // nothing of the key or the address ever goes to that computer
    assert.ok(!JSON.stringify(asked).includes(KEY) && !JSON.stringify(asked).includes('11434'))
    // what it thinks with is shown as the model of the house
    answer = () => ({ status: 200, body: { model: { id: name, name: 'Home server' }, limit: time, waiting: true, before: null } })
    assert.deepEqual((await call('GET', '/api/c/h1:3/creature/model')).body, { model: { id: e.id, name: 'Home server' }, limit: time, waiting: true, before: null })
    // later, with another limit: the token stays
    asked.length = 0
    answer = () => ({ status: 200, body: { ok: true } })
    assert.equal((await call('PUT', '/api/c/h1:3/creature/model', { model: e.id, limit: { kind: 'time', minutesPerDay: 30 } })).status, 200)
    assert.deepEqual(asked, [{ method: 'PUT', path: '/api/far', body: { creature: 3, token: given.token, entry: asked[0]!.body.entry } }, { method: 'PUT', path: '/api/c/3/creature/model', body: { model: name, limit: { kind: 'time', minutesPerDay: 30 } } }])
    assert.deepEqual(givenTo(m.models, far)!.limit, { kind: 'time', minutesPerDay: 30 })
    // what the house would refuse for one of its own, it refuses here, and asks the computer nothing
    asked.length = 0
    assert.equal((await call('PUT', '/api/c/h1:3/creature/model', { model: 'nope', limit: time })).status, 404)
    assert.equal((await call('PUT', '/api/c/h1:3/creature/model', { model: e.id })).status, 400)
    assert.equal((await call('POST', '/api/creatures', { ...born, model: 'nope', limit: time })).status, 404)
    assert.deepEqual(asked, [])
    assert.deepEqual(givenTo(m.models, far)!.limit, { kind: 'time', minutesPerDay: 30 })
    // a computer that refuses: the house keeps what it had given before
    answer = (_m, path) => (path === '/api/far' ? { status: 200, body: { ok: true } } : { status: 409, body: { ok: false, error: 'nobody lives here' } })
    const no = await call('PUT', '/api/c/h1:3/creature/model', { model: e.id, limit: time })
    assert.deepEqual([no.status, no.body.error], [409, 'nobody lives here'])
    assert.deepEqual(givenTo(m.models, far)!.limit, { kind: 'time', minutesPerDay: 30 })
    // one that is too old to know of it
    answer = () => ({ status: 404, body: { error: 'not found' } })
    assert.match((await call('PUT', '/api/c/h1:3/creature/model', { model: e.id, limit: time })).body.error, /has to be updated/)
    assert.match((await call('POST', '/api/creatures', { ...born, model: e.id, limit: time })).body.error, /has to be updated/)
    // back to the plan that is connected there: the house takes its token away
    asked.length = 0
    answer = () => ({ status: 200, body: { ok: true } })
    assert.equal((await call('PUT', '/api/c/h1%3A3/creature/model?x', { model: 'claude', limit: { kind: 'usage' } })).status, 200)
    assert.deepEqual(asked, [{ method: 'PUT', path: '/api/c/3/creature/model', body: { model: 'claude' } }])
    assert.equal(givenTo(m.models, far), null)
    // a birth without a model of the house is as it was, and leaves nothing of an earlier life behind
    m.s.handle({ do: 'far-give', far, host: 'h1', model: e.id, limit: time } as any)
    asked.length = 0
    answer = () => ({ status: 200, body: { ok: true, creatureId: 3 } })
    assert.equal((await call('POST', '/api/creatures', { ...born, model: 'claude', limit: { kind: 'usage' } })).status, 200)
    assert.deepEqual(asked, [{ method: 'POST', path: '/api/creatures', body: { runtime: 'container', lifespanDays: null, mode: 'with' } }], 'Claude is what it gets anyway')
    assert.equal(givenTo(m.models, far), null)
    // unpaired: what its creatures had here opens nothing
    await m.s.handle({ do: 'far-give', far, host: 'h1', model: e.id, limit: time } as any)
    await m.s.handle({ do: 'far-forget', host: 'h1' } as any)
    assert.equal(givenTo(m.models, far), null)
    assert.equal(farHost(m.models, far), null)
    // joined again, that computer still names the model: here it is known to be taken away
    answer = () => ({ status: 200, body: { model: { id: name, name: 'Home server' }, limit: time, waiting: false, before: null } })
    assert.deepEqual((await call('GET', '/api/c/h1:3/creature/model')).body, { model: { id: e.id, name: 'Home server' }, limit: time, waiting: false, before: null, lost: true })
    assert.equal((await call('POST', '/api/command', { do: 'far-give', far, host: 'h1', model: e.id, limit: time })).status, 400)
  } finally { await close() }
})

test('a paired computer takes a model only from its house, and only as one of the house', async () => {
  const m = mindWorld()
  // the computer as its house reaches it: by the house's certificate, with no login and no page
  const hosts = new Hosts(mkdtempSync(join(tmpdir(), 'obs-')), () => 1, { boardPort: 8443 })
  const { code } = hosts.newCode(), csr = newCsr('agent'), me = checkReply(code, hosts.accept(pairRequest(code, csr.csr, 'https://127.0.0.1:1', 'x')))
  const w = await makeWorld({ web: (dir) => ({ keeperData: dir, creatureData: dir, send: (c) => m.s.handle(c), mtls: { key: csr.key, cert: me.cert, ca: me.ca, peer: () => me.clientFingerprint, forget: () => {} } }) })
  const call = (method: string, path: string, body: unknown) => new Promise<{ status: number; body: any }>((resolve, reject) => {
    const r = httpsRequest({ host: '127.0.0.1', port: w.web.port, method, path, ...hosts.client(), agent: false, checkServerIdentity: () => undefined, headers: { 'content-type': 'application/json' } }, (res) => {
      let text = ''
      res.on('data', (c) => (text += c)).on('end', () => resolve({ status: res.statusCode!, body: JSON.parse(text || '{}') }))
    })
    r.on('error', reject); r.end(JSON.stringify(body))
  })
  try {
    const entry = { id: 'm1', name: 'Home server', modelId: 'qwen3:8b', deepId: null, contextWindow: 64_000, format: 'chat', money: true }
    assert.deepEqual(await call('PUT', '/api/far', { entry }), { status: 200, body: { ok: true } })
    const [kept] = readModels(m.models)
    assert.deepEqual(kept, { id: 'farm1', name: 'Home server', provider: 'local', modelId: 'qwen3:8b', deepId: null, baseUrl: null, keyEnd: null, contextWindow: 64_000, far: { format: 'chat', money: true }, test: null })
    assert.equal((await call('PUT', '/api/far', { creature: 1, token: 'a'.repeat(64) })).status, 200)
    assert.deepEqual(farOf(m.models, 1), { mind: 'a'.repeat(64) })
    for (const bad of [{ entry: { ...entry, id: '../x' } }, { entry: { ...entry, format: 'odd' } }, { creature: 1, token: 'short' }, { creature: 0, token: 'a'.repeat(64) }, { token: 'a'.repeat(64) }]) assert.equal((await call('PUT', '/api/far', bad)).status, 400, JSON.stringify(bad))
    // a model that is not one of the house is not given here
    assert.equal((await call('PUT', '/api/creature/model', { model: 'm1', limit: time })).status, 409)
    assert.equal((await call('POST', '/api/creatures', { model: 'm1', limit: time })).status, 409)
    // the house counts the money: here it has no amount
    const gave = await call('PUT', '/api/creature/model', { model: 'farm1' })
    assert.equal(gave.status, 200, JSON.stringify(gave.body))
    assert.deepEqual(givenTo(m.models, 1)!.limit, { kind: 'money', day: null, week: null })
    assert.equal((await call('PUT', '/api/far', { creature: 1, token: null })).status, 200)
    assert.equal(farOf(m.models, 1), null)
  } finally { await w.close() }
})

test('a connection is given to a creature on a paired computer by its name there, "h1:3"', async () => {
  const asked: { method: string; path: string; body: any }[] = []
  let answer: { status: number; body: unknown } = { status: 200, body: { ok: true, mark: 'b'.repeat(64) } }
  const fed = {
    hosts: { byId: (id: string) => (id === 'h1' ? { id } : undefined) },
    fed: { creatures: () => [{ id: 'h1:3', host: 'h1', name: 'Far one', lifeId: 4, alive: true }], hosts: () => [], ask: async () => {}, request: async (_h: string, method: string, path: string, _headers: unknown, body?: Buffer) => { asked.push({ method, path, body: body ? JSON.parse(body.toString()) : null }); return { status: answer.status, headers: {}, body: async () => Buffer.from(JSON.stringify(answer.body)) } } },
  } as unknown as WebOptions['federation']
  const { m, w, call, close } = await world(() => ({ federation: fed }))
  try {
    const made = await call('POST', '/api/connections', { kind: 'homeassistant', name: 'House lights', values: { address: 'http://lights.example', secret: 'ha-secret-12345' } })
    assert.equal(made.status, 200, JSON.stringify(made.body))
    const id = made.body.id, far = remoteId(w.dir, 'h1', 3)
    const gave = await call('PUT', `/api/connections/${id}/creatures/h1:3`, { give: true })
    assert.deepEqual([gave.status, gave.body.ok], [200, true], JSON.stringify(gave.body))
    assert.deepEqual(asked, [{ method: 'PUT', path: '/api/far', body: { creature: 3, connections: true } }])
    assert.equal(readTokens(m.connections)[far], 'b'.repeat(64))
    assert.equal(farHost(m.models, far), 'h1')
    const list = (await call('GET', '/api/connections')).body
    assert.deepEqual(list.connections[0].who, [{ id: 'h1:3', name: 'Far one' }])
    assert.deepEqual(list.creatures.find((c: any) => c.id === 'h1:3'), { id: 'h1:3', name: 'Far one', asks: true })
    // it need not ask first; then it does again
    assert.equal((await call('PUT', '/api/connections/creatures/h1%3A3', { asks: false })).status, 200)
    assert.equal((await call('GET', '/api/connections')).body.creatures.find((c: any) => c.id === 'h1:3').asks, false)
    assert.equal(asked.length, 1, 'its computer is asked only for a way in')
    // taken back: nothing is asked of its computer
    assert.equal((await call('PUT', `/api/connections/${id}/creatures/h1:3`, { give: false })).status, 200)
    assert.deepEqual((await call('GET', '/api/connections')).body.connections[0].who, [])
    // nobody there, a computer that is not paired, and one that is too old
    assert.equal((await call('PUT', `/api/connections/${id}/creatures/h1:9`, { give: true })).status, 409)
    assert.equal((await call('PUT', `/api/connections/${id}/creatures/h7:3`, { give: true })).status, 409)
    answer = { status: 404, body: { error: 'not found' } }
    assert.match((await call('PUT', `/api/connections/${id}/creatures/h1:3`, { give: true })).body.error, /has to be updated/)
    assert.deepEqual((await call('GET', '/api/connections')).body.connections[0].who, [])
  } finally { await close() }
})

test('the door for a house is on a paired computer only', async () => {
  const { call, close } = await world()
  try { assert.equal((await call('PUT', '/api/far', { creature: 1, token: 'a'.repeat(64) })).status, 404) } finally { await close() }
})

test('look lists what the server has, with the window of a model that runs; the key goes with it', async () => {
  const seen: string[] = []
  const s = await server((req, res) => {
    seen.push(`${req.url} ${req.headers.authorization}`)
    res.setHeader('content-type', 'application/json')
    if (req.url === '/v1/models') res.end(JSON.stringify({ object: 'list', data: [{ id: 'qwen3:1.7b' }, { id: 'gemma:12b' }, { id: '--bad' }, { id: 5 }, null] }))
    else if (req.url === '/api/ps') res.end(JSON.stringify({ models: [{ name: 'qwen3:1.7b', model: 'qwen3:1.7b', size: 4935248772, details: { family: 'qwen3' }, size_vram: 4935248772, context_length: 32768 }] }))
    else { res.statusCode = 404; res.end() }
  })
  const { call, close } = await world()
  try {
    const r = await call('POST', '/api/models/look', { baseUrl: s.at, key: KEY })
    assert.deepEqual(r, { status: 200, body: { models: [{ id: 'qwen3:1.7b', contextWindow: 32768 }, { id: 'gemma:12b', contextWindow: null }] } })
    assert.deepEqual(seen.sort(), [`/api/ps Bearer ${KEY}`, `/v1/models Bearer ${KEY}`])
    assert.equal((await call('POST', '/api/models/look', { baseUrl: 'ftp://x' })).status, 400)
    assert.equal((await call('POST', '/api/models/look', { baseUrl: s.at, key: `${KEY}\n` + 'x y' })).status, 400)
  } finally { await close(); await s.close() }
})

test('a server at home says whether a model sees pictures, if it can', async () => {
  const s = await server((req, res) => {
    let b = ''
    req.on('data', (c) => { b += c }).on('end', () => {
      if (req.url !== '/api/show' || req.headers.authorization !== `Bearer ${KEY}`) { res.statusCode = 404; return res.end() }
      const { model } = JSON.parse(b)
      res.end(model === 'old' ? '{}' : JSON.stringify({ capabilities: ['completion', ...(model === 'gemma:12b' ? ['vision'] : [])] }))
    })
  })
  const base = normalUrl(s.at)
  try { assert.deepEqual(await Promise.all(['gemma:12b', 'qwen3', 'old'].map((m) => servedPictures(base, m, KEY))), [true, false, null]) } finally { await s.close() }
  assert.equal(await servedPictures(base, 'gemma:12b', KEY), null)
})

test('look: unreachable, a wrong key, a redirect, no list, too much and too slow each give a plain reason', async () => {
  let hit = 0
  const other = await server((_q, res) => { hit++; res.end('{"data":[]}') })
  const is = async (why: RegExp, fn: RequestListener, ms?: number) => {
    const s = await server((q, r) => { if (q.url === '/v1/models') fn(q, r); else { r.statusCode = 404; r.end() } })
    try { await assert.rejects(look(normalUrl(s.at), KEY, ms), (e: Error) => { assert.match(e.message, why); assert.doesNotMatch(e.message, /SENTINEL|ECONN|fetch|JSON/); return true }) } finally { await s.close() }
  }
  try {
    await is(/key/, (_q, r) => { r.statusCode = 401; r.end(KEY) })
    await is(/another address/, (_q, r) => { r.writeHead(302, { location: `http://${other.at}/v1/models` }); r.end() })
    await is(/no list of models/, (_q, r) => { r.statusCode = 404; r.end() })
    await is(/an error/, (_q, r) => { r.statusCode = 500; r.end() })
    await is(/not a list of models/, (_q, r) => { r.end('<html>') })
    await is(/not a list of models/, (_q, r) => { r.end('{"data":5}') })
    await is(/too long/, (_q, r) => { r.end(JSON.stringify({ data: [{ id: 'x'.repeat(1024 * 1024) }] })) })
    await is(/did not answer/, () => {}, 100)
    await is(/did not answer/, (_q, r) => { r.write('{"data":[') }, 100)
    assert.equal(hit, 0, 'a redirect is not followed')
  } finally { await other.close() }
  const gone = await server(() => {})
  await gone.close()
  await assert.rejects(look(normalUrl(gone.at), null), /nothing answers/)
  const { call, close } = await world()
  try {
    const r = await call('POST', '/api/models/look', { baseUrl: gone.at })
    assert.equal(r.status, 502)
    assert.match(r.body.error, /nothing answers/)
  } finally { await close() }
})

test('what a creature thinks with: the model, its limit, whether it still waits, and the earlier one', async () => {
  const { m, call, close } = await world()
  const get = async (path = '/api/creature/model') => { const r = await call('GET', path); assert.equal(r.status, 200); return r.body }
  try {
    const claude = { id: 'claude', name: 'Claude' }
    assert.deepEqual(await get(), { model: claude, limit: { kind: 'usage' }, waiting: false, before: null })
    const a = (await call('POST', '/api/models', local)).body, b = (await call('POST', '/api/models', { ...local, name: 'Other' })).body
    const end = m.wake()
    assert.deepEqual((await call('PUT', '/api/creature/model', { model: a.id, limit: time })).body, { ok: true, waiting: true })
    assert.deepEqual(await get('/api/c/1/creature/model'), { model: { id: a.id, name: 'Home server' }, limit: time, waiting: true, before: claude })
    end()
    await m.s.settleMinds()
    assert.deepEqual(await get(), { model: { id: a.id, name: 'Home server' }, limit: time, waiting: false, before: null })
    m.wake()
    assert.deepEqual((await call('PUT', '/api/creature/model', { model: b.id, limit: time })).body, { ok: true })
    assert.deepEqual(await get(), { model: { id: b.id, name: 'Other' }, limit: time, waiting: false, before: { id: a.id, name: 'Home server' } })
    const no = await call('DELETE', `/api/models/${a.id}`)
    assert.deepEqual([no.status, /in use/.test(no.body.error)], [409, true])
    assert.equal((await call('GET', '/api/creature/model', undefined, { cookie: '' })).status, 401)
  } finally { await close() }
})

test('a creature with no Claude and no other model has none', async () => {
  const { m, call, close } = await world()
  try {
    writeFileSync(m.envFile, '')
    assert.deepEqual((await call('GET', '/api/creature/model')).body, { model: null, limit: null, waiting: false, before: null })
  } finally { await close() }
})

// ---- the test of a model: web, steward, relay and a program that stands in for the real one

const until = async (what: () => boolean) => { for (let i = 0; i < 300 && !what(); i++) await sleep(10); assert.ok(what(), 'waited too long') }
/** A model server like Ollama: chat by script, and what runs now with its window. */
async function ollama(t: TestContext, script: Parameters<typeof startFakeOpenai>[0], window: () => number | null) {
  const chat = await startFakeOpenai(script)
  const s = await server(async (req, res) => {
    if (req.url === '/api/ps') return void res.end(JSON.stringify({ models: window() === null ? [] : [{ name: 'fake-model:latest', model: 'fake-model:latest', context_length: window() }] }))
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const r = await fetch(chat.url + req.url, { method: req.method!, headers: { 'content-type': 'application/json' }, ...(req.method === 'POST' ? { body: Buffer.concat(chunks) } : {}) })
    res.writeHead(r.status, { 'content-type': r.headers.get('content-type')! })
    res.end(Buffer.from(await r.arrayBuffer()))
  })
  t.after(async () => { await s.close(); await chat.close() })
  return { at: s.at, requests: chat.requests }
}
async function testWorld(t: TestContext, how: Parameters<typeof fakePi>[0] = {}, there = true) {
  for (const k of ['log', 'error'] as const) { const q = mock.method(console, k, () => {}); t.after(() => q.mock.restore()) }
  const relayAt = { dir: '', port: 0 }
  // the relay needs the folder, the steward the relay's port
  const relay = await startRelay({ get dir() { return relayAt.dir }, port: 0, spend: untouched, host: '127.0.0.1', keyOf: (id, url) => keyReader(relayAt.dir)(id, url) })
  const bin = fakePi(how)
  const x = await world(undefined, { relayPort: relay.port, test: () => (there ? { bin, timeoutMs: 20_000 } : null) })
  relayAt.dir = x.m.models
  t.after(async () => { await x.close(); await relay.close() })
  const add = async (at: string, over: object = {}) => (await x.call('POST', '/api/models', { name: 'M', provider: 'local', modelId: 'fake-model', baseUrl: at, ...over })).body
  const run = (id: string) => x.call('POST', `/api/models/${id}/test`, {})
  return { ...x, add, run, entry: (id: string) => readModels(x.m.models).find((m) => m.id === id) }
}

test('a test answers with the entry and its result, and its token stops working when it ends', async (t) => {
  const dump = join(mkdtempSync(join(tmpdir(), 'dump-')), 'd')
  const w = await testWorld(t, { dump })
  const s = await ollama(t, good, () => 32_768)
  const m = await w.add(s.at, { key: KEY })
  const r = await w.run(m.id)
  assert.equal(r.status, 200)
  assert.deepEqual({ ...r.body, test: { ...r.body.test, at: 0 } }, { ...m, contextWindow: 32_768, warning: r.body.warning, test: { at: 0, answered: true, tools: true, error: null } })
  assert.match(r.body.warning, /32,768 .*64,000/)
  assert.deepEqual((await w.call('GET', '/api/models')).body.models[1].test, r.body.test)
  const { env } = JSON.parse(readFileSync(dump, 'utf8'))
  assert.match(env.MIND_TOKEN, /^[0-9a-f]{64}$/)
  assert.equal(byToken(w.m.models, env.MIND_TOKEN), null)
  assert.doesNotMatch(JSON.stringify([r, env, w.w.log.since(0, 1000)]), /SENTINEL/)
})

test('what a creature is given follows the test: the window reaches one that has the model; too small a one, or no tools, is refused', async (t) => {
  const w = await testWorld(t)
  let window: number | null = 40_960
  const s = await ollama(t, [...good, ...good, ...good, { text: 'no' }], () => window)
  const m = await w.add(s.at)
  const give = () => w.call('PUT', '/api/creature/model', { model: m.id, limit: time })
  assert.equal((await give()).status, 200)
  await w.run(m.id)
  assert.equal(w.m.mindOf(1).contextWindow, 40_960)
  window = 4096
  assert.equal((await w.run(m.id)).body.contextWindow, 4096)
  assert.match((await give()).body.error, /16,000/)
  // the person gave the server more room, and tests again
  window = 65_536
  assert.deepEqual([(await w.run(m.id)).body.contextWindow, (await give()).status], [65_536, 200])
  assert.equal((await w.run(m.id)).body.test.tools, false)
  assert.match((await give()).body.error, /cannot use tools/)
})

test('a window the person set stays, also when the page sends the same one again', async (t) => {
  const w = await testWorld(t)
  const s = await ollama(t, [...good, ...good, ...good], () => 8192)
  const set = await w.add(s.at, { contextWindow: 20_000 })
  assert.equal((await w.run(set.id)).body.contextWindow, 20_000)
  const m = await w.add(s.at)
  assert.equal((await w.run(m.id)).body.contextWindow, 8192)
  await w.call('PATCH', `/api/models/${m.id}`, { name: 'Other', contextWindow: 8192 })
  assert.equal(w.entry(m.id)!.measured, true)
  await w.call('PATCH', `/api/models/${m.id}`, { contextWindow: 30_000 })
  assert.equal((await w.run(m.id)).body.contextWindow, 30_000)
})

test('one test at a time, others are answered meanwhile; a model changed or removed during it gets no result', async (t) => {
  const w = await testWorld(t)
  const s = await ollama(t, [{ ...useTool, hangMs: 1000 }, good[1]!, { ...useTool, hangMs: 1000 }, { ...useTool, hangMs: 1000 }], () => null)
  const m = await w.add(s.at), b = await w.add(s.at)
  // in an object, or awaiting it would wait for the answer too
  const begin = async () => { const n = s.requests.length; const r = { answer: w.run(m.id) }; await until(() => s.requests.length > n); return r }
  let one = await begin()
  const from = Date.now()
  const second = await w.run(b.id)
  assert.deepEqual([second.status, /one model is tested at a time/.test(second.body.error)], [409, true])
  await w.call('PATCH', `/api/models/${m.id}`, { name: 'Renamed' })
  assert.ok(Date.now() - from < 700)
  const r = await one.answer
  assert.deepEqual([r.status, r.body.name, r.body.test.tools], [200, 'Renamed', true])

  // from here on its token is no longer good for it: there is no second call
  one = await begin()
  assert.equal((await w.call('PATCH', `/api/models/${m.id}`, { modelId: 'fake-model2' })).status, 200)
  const changed = await one.answer
  assert.equal(changed.status, 409)
  assert.match(changed.body.error, /changed .*test it again/)
  assert.deepEqual([w.entry(m.id)!.test, w.entry(m.id)!.modelId], [null, 'fake-model2'])

  await w.call('PATCH', `/api/models/${m.id}`, { modelId: 'fake-model' })
  one = await begin()
  assert.equal((await w.call('DELETE', `/api/models/${m.id}`)).status, 200)
  const gone = await one.answer
  assert.equal(gone.status, 404)
  assert.equal(w.entry(m.id), undefined)
})

test('a key entered during the test: the old result is not kept', async (t) => {
  const w = await testWorld(t)
  const s = await ollama(t, [{ ...useTool, hangMs: 500 }, good[1]!], () => null)
  const m = await w.add(s.at)
  const r = w.run(m.id)
  await until(() => s.requests.length > 0)
  saveKey(w.m.models, m.id, KEY, m.baseUrl)
  assert.equal((await r).status, 409)
  assert.equal(w.entry(m.id)!.test, null)
})

test('no test for Claude, for a model that is not there, or without the program; trouble here is no result', async (t) => {
  const w = await testWorld(t, { crash: true })
  const s = await ollama(t, [], () => null)
  const m = await w.add(s.at)
  assert.equal((await w.run('claude')).status, 400)
  assert.equal((await w.run('gone')).status, 404)
  for (let i = 0; i < 2; i++) assert.equal((await w.run(m.id)).status, 500, 'the next one may run')
  assert.equal(w.entry(m.id)!.test, null)
  const none = await testWorld(t, {}, false)
  const r = await none.run((await none.add(s.at)).id)
  assert.equal(r.status, 409)
  assert.match(r.body.error, /this machine lacks the program/)
})

// ---- paid models

const none = { day: 0, week: 0, held: { day: 0, week: 0 }, open: 0, broken: 0, creatures: {} as Record<string, { day: number; week: number }> }
/** The web app with a paid model and a count that says what `now` holds; null: it does not answer. */
async function paidWorld(t: TestContext, over: Record<string, unknown> = {}) {
  const count: { now: object | null } = { now: {} }
  const s = await server((_q, res) => { if (count.now === null) res.statusCode = 500; res.end(JSON.stringify(count.now)) })
  const list = await server((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ data: [{ id: 'z/plain', context_length: 128_000, pricing: { prompt: '0.000002', completion: '0.00001' } }], key: req.headers.authorization })) })
  const x = await world(() => ({ reach: (base: string) => { if (base !== BASE.openrouter) throw new Error(`asked for ${base}`); return `http://${list.at}` } }), { relayPort: Number(s.at.split(':')[1]) })
  x.m.s.openDesk()
  t.after(async () => { await x.close(); await s.close(); await list.close() })
  const added = await x.call('POST', '/api/models', { name: 'Paid', provider: 'openrouter', modelId: 'z/plain', key: 'sk-or-SENTINEL-key-4321', money: { price: PRICE, day: 2, week: 10 }, ...over })
  const id: string = added.body.id
  const entry = async () => { const r = await x.call('GET', '/api/models'); assert.equal(r.status, 200); return r.body.models.find((m: any) => m.id === id) }
  return { ...x, count, id, added, entry, spend: (o: object) => { count.now = { [id]: { ...none, ...o } } } }
}

test('a paid model is shown with its price, its limits and what was spent; its key and the list behind the price are not', async (t) => {
  const w = await paidWorld(t)
  assert.equal(w.added.status, 200)
  w.spend({ day: 0.4201, week: 3.1, held: { day: 0.391, week: 0.391 }, broken: 0.7111 })
  const { money, ...m } = await w.entry()
  assert.equal(typeof money.checkedAt, 'number')
  assert.deepEqual({ ...money, checkedAt: 0 }, {
    price: PRICE, deepPrice: null, day: 2, week: 10, checkedAt: 0, page: 'https://openrouter.ai/z/plain', largest: 1.12, low: null,
    spentDay: 0.43, spentWeek: 3.1, held: { day: 0.4, week: 0.4 }, left: { day: 1.17, week: 6.5 }, unsure: 0.72, usedUp: null,
  })
  assert.deepEqual([m.provider, m.priceMark, m.keyEnd], ['openrouter', priceMark(readModels(w.m.models)[0]!), '4321'])
  assert.doesNotMatch(JSON.stringify(m), /SENTINEL|"list"/)
})

test('spent, left and held add up to the limit, and left is never more than there is', async (t) => {
  const w = await paidWorld(t)
  for (const [day, held] of [[0, 0], [0.07, 0.29], [0.425, 0.391], [1.001, 0.0000001], [1.999999999, 0], [1.12, 0.5], [2.4, 0.4]] as const) {
    w.spend({ day, week: day, held: { day: held, week: held } })
    const { money: m } = await w.entry()
    if (day + held < 2) assert.equal(Math.round((m.spentDay + m.held.day + m.left.day) * 100), 200, `${day} ${held}`)
    else assert.equal(m.left.day, 0)
    assert.ok(m.left.day <= Math.max(0, 2 - day - held) + 1e-9, `${day} ${held}`)
  }
})

test('used up means what wake-now means: no room for a wake to begin, for the day, the week or its own share', async (t) => {
  const w = await paidWorld(t)
  assert.equal((await w.call('PUT', '/api/creature/model', { model: w.id, limit: { kind: 'money', day: 1.5, week: 5 } })).status, 200)
  // an opening call costs up to $0.36
  const cases: [object, string | null, string | null][] = [
    [{}, null, null], [{ day: 1.65, week: 1.65 }, 'day', null], [{ day: 1.65, week: 1.65, open: 1 }, null, null], [{ day: 0, week: 9.65 }, 'week', null], [{ day: 1.9, week: 9.9 }, 'week', null],
    [{ day: 1.2, week: 1.2, creatures: { 1: { day: 1.2, week: 1.2 } } }, null, 'day'], [{ week: 4.8, creatures: { 1: { day: 0, week: 4.8 } } }, null, 'week'],
    [{ day: 1.3, week: 1.3, held: { day: 0.4, week: 0.4 } }, 'day', null],
  ]
  for (const [spent, model, own] of cases) {
    w.spend(spent)
    const e = await w.entry()
    assert.deepEqual([e.money.usedUp, e.usedBy[0].usedUp], [model, own], JSON.stringify(spent))
    const wake = await w.call('POST', '/api/command', { do: 'wake-now' })
    assert.equal(wake.status, model || own ? 409 : 200, JSON.stringify(spent))
    if (model || own) assert.match(wake.body.error, (model ?? own) === 'day' ? /^The money for today is used up\.$/ : /^The money for this week is used up\.$/)
  }
})

test('without the count the list is there all the same, its amounts are null and never 0; wake-now is 503', async (t) => {
  const w = await paidWorld(t)
  await w.call('PUT', '/api/creature/model', { model: w.id })
  for (const now of [null, {}]) {
    w.count.now = now
    const { money: m, usedBy: [u] } = await w.entry()
    assert.deepEqual([m.spentDay, m.spentWeek, m.held, m.left, m.unsure, m.usedUp, u.spentDay, u.usedUp, m.day], [null, null, null, null, null, null, null, null, 2])
  }
  w.count.now = null
  assert.equal((await w.call('POST', '/api/command', { do: 'wake-now' })).status, 503)
})

test('who uses it: the share, what was spent, when the life ends, and a share that no answer fits in any more', async (t) => {
  const w = await paidWorld(t)
  assert.equal((await w.call('PUT', '/api/creature/model', { model: w.id, limit: { kind: 'money', day: 1.2, week: null } })).status, 200)
  putGiven(w.m.models, 1, { ...givenTo(w.m.models, 1)!, lifeEnds: 1234 })
  w.spend({ day: 0.301, week: 0.301, creatures: { 1: { day: 0.301, week: 0.301 } } })
  assert.deepEqual((await w.entry()).usedBy, [{ id: 1, name: null, share: { day: 1.2, week: null }, never: null, low: false, spentDay: 0.31, spentWeek: 0.31, usedUp: null, ends: 1234 }])
  const m = readModels(w.m.models)[0]!
  saveModel(w.m.models, { ...m, money: { ...m.money!, price: { ...PRICE, output: 20 }, confirm: true } })
  const e = await w.entry()
  assert.deepEqual([e.usedBy[0].low, e.money.confirm, e.money.low], [true, true, null])
  saveModel(w.m.models, { ...m, money: { ...m.money!, price: { ...PRICE, output: 200 }, varies: true } })
  const f = await w.entry()
  assert.equal(f.money.varies, true)
  assert.match(f.money.low, /^One answer from this model can cost up to \$4\.16\. The daily limit must be at least that\.$/)
  // too little for even the start of an answer: of its own, or of the model
  const g = givenTo(w.m.models, 1)!
  saveModel(w.m.models, m)
  putGiven(w.m.models, 1, { ...g, limit: { kind: 'money', day: 0.01, week: null } })
  assert.equal((await w.entry()).usedBy[0].never, 'share')
  saveModel(w.m.models, { ...m, money: { ...m.money!, day: 0.01 } })
  assert.equal((await w.entry()).usedBy[0].never, 'model')
  await w.call('PUT', '/api/creature/model', { model: 'claude', limit: { kind: 'usage' } })
})

test('an entry whose money cannot be read is passed on as broken, not as one with hours', async (t) => {
  const w = await paidWorld(t)
  const file = join(w.m.models, 'models.json')
  writeFileSync(file, readFileSync(file, 'utf8').replace('"day": 2', '"day": "two"'))
  const e = await w.entry()
  assert.deepEqual([e.broken, e.money, e.name], [true, null, 'Paid'])
  assert.equal((await w.call('DELETE', `/api/models/${w.id}`)).status, 200)
})

test('prices: what the list says, or nothing, with the provider\'s own page', async (t) => {
  const w = await paidWorld(t)
  const get = (modelId?: string, provider: unknown = 'openrouter') => w.call('POST', '/api/models/prices', { provider, modelId })
  w.m.listed.now = [{ id: 'z/plain', contextWindow: 128_000, price: PRICE, thinks: true }, { id: 'z/auto', contextWindow: null, price: null, varies: true }]
  assert.deepEqual(await get('z/plain'), { status: 200, body: { price: PRICE, contextWindow: 128_000, page: 'https://openrouter.ai/z/plain' } })
  assert.deepEqual((await get('z/auto')).body, { price: null, contextWindow: null, page: 'https://openrouter.ai/z/auto', varies: true })
  assert.deepEqual((await get('z/new')).body, { price: null, contextWindow: null, page: 'https://openrouter.ai/z/new', missing: true })
  for (const [id, provider] of [['x', 'local'], ['x', 'toString'], ['x', 7], ['-x'], [undefined]] as const) assert.equal((await get(id, provider)).status, 400, `${id} ${provider}`)
  assert.equal((await w.call('GET', '/api/models/prices?provider=openrouter&modelId=z%2Fplain')).status, 404, 'a key must never come into an address')
})

test('the most one answer can cost at a price that is not saved is what a refusal of it names', async (t) => {
  const w = await paidWorld(t)
  const largest = (b: object) => w.call('POST', '/api/models/largest', { provider: 'openrouter', ...b })
  const over = { ...PRICE, over: { ...PRICE, input: 4, output: 17.5, above: 200_000 } }
  for (const [price, deepPrice, contextWindow] of [[PRICE, null, 64_000], [over, null, 64_000], [PRICE, { ...PRICE, output: 33.3333 }, 41_000]] as const) {
    const { largest: n } = (await largest({ price, deepPrice, contextWindow })).body
    const no = await w.call('POST', '/api/models', { name: 'x', provider: 'openrouter', modelId: 'z/x', ...(deepPrice ? { deepId: 'z/d' } : {}), contextWindow, money: { price, ...(deepPrice ? { deepPrice } : {}), day: 0.01, week: 5 } })
    assert.match(no.body.error, new RegExp(`up to \\$${n.toFixed(2).replace('.', '\\.')}\\.`))
  }
  assert.equal((await largest({ price: PRICE })).body.largest, up(largestOf(readModels(w.m.models)[0]!)))
  for (const price of [null, { ...PRICE, output: -1 }, { input: 1 }]) assert.deepEqual([(await largest({ price })).status, /not a price/.test((await largest({ price })).body.error)], [400, true])
})
const up = (nano: number) => Math.ceil(nano / 1e7) / 100

test('look asks a provider at its fixed address, whatever address is sent, and never repeats the key', async (t) => {
  const w = await paidWorld(t)
  const r = await w.call('POST', '/api/models/look', { provider: 'openrouter', baseUrl: 'http://evil.example', key: KEY })
  assert.equal(r.status, 200)
  assert.deepEqual(r.body.models.map((m: any) => m.id), ['z/plain'])
  assert.doesNotMatch(JSON.stringify(r), /SENTINEL/)
})

test('a price is confirmed only with the mark it was shown with; a limit needs none', async (t) => {
  const w = await paidWorld(t)
  const patch = (money: object) => w.call('PATCH', `/api/models/${w.id}`, { money })
  const { priceMark } = await w.entry()
  assert.equal((await patch({ price: PRICE })).status, 409)
  assert.equal((await patch({ price: { ...PRICE, output: 11 }, priceMark })).status, 200)
  assert.equal((await patch({ price: PRICE, priceMark })).status, 409, 'an old form')
  assert.equal((await patch({ day: 3 })).status, 200)
})

test('every sentence about money has words of its own as the reason a wake ended', () => {
  for (const [k, says] of Object.entries(PAID)) for (const reason of ['limit', 'auth', 'error']) assert.equal(whyEnded({ reason, detail: `402: {"error":{"message":${JSON.stringify(says)}}}` }), MONEY_WHY[k], k)
  for (const reason of ['auth', 'error']) assert.equal(whyEnded({ reason, detail: 'Not logged in · Please run /login' }), 'it is not signed in to Claude yet')
  assert.equal(whyEnded({ reason: 'error', detail: PAID.day }), null, 'only with a status, as the machine writes it')
})

test('a wake whose cost is not known has none, not $0', async () => {
  const { w, call, close } = await world()
  try {
    const db = w.brain()
    const row = db.prepare("INSERT INTO wakes (id, reason, started_at, ended_at, status, cost_usd, pays) VALUES (?, 'timer', ?, ?, 'done', 0, 'money')")
    row.run(90, Date.now() - 5000, Date.now()); row.run(91, Date.now() - 4000, Date.now())
    db.close()
    w.log.append({ at: 1, wakeId: 90, source: 'creature', type: 'cost-unknown', payload: {} })
    w.log.append({ at: Date.now(), wakeId: 91, source: 'creature', type: 'cost-unknown', payload: {} })
    const { wakes } = (await call('GET', '/api/wakes')).body
    assert.deepEqual([90, 91].map((id) => wakes.find((x: any) => x.id === id).costUsd), [0, null], 'the first one belongs to an earlier life')
    assert.equal((await call('GET', '/api/wakes/91')).body.wake.costUsd, null)
    assert.equal((await call('GET', '/api/now')).body.wake.costUsd, null)
  } finally { await close() }
})

// ---- fix round 1

test('the most one answer can cost: a size that is none is 400, not 500', async (t) => {
  const w = await paidWorld(t)
  for (const contextWindow of [-1, 0, 1.5, 'x', 1e12, 9e15]) assert.equal((await w.call('POST', '/api/models/largest', { provider: 'openrouter', price: PRICE, contextWindow })).status, 400, String(contextWindow))
  for (const contextWindow of [null, undefined, 1, 64_000, 100_000_000]) assert.equal((await w.call('POST', '/api/models/largest', { provider: 'openrouter', price: { input: 10_000, cached: 10_000, write: 10_000, output: 10_000 }, contextWindow })).status, 200, String(contextWindow))
})

test('prices: a list that cannot be read is said, not taken for a model without a price', async (t) => {
  const w = await paidWorld(t)
  w.m.listed.now = new Error('gone')
  const r = await w.call('POST', '/api/models/prices', { provider: 'openrouter', modelId: 'z/plain' })
  assert.deepEqual([r.status, r.body.error], [503, 'The price list could not be read. Try again in a moment.'])
})

test('a price is saved only for the models it was shown for', async (t) => {
  const w = await paidWorld(t, { money: undefined })
  const money = { price: PRICE, day: 2, week: 10 }
  const patch = (b: object) => w.call('PATCH', `/api/models/${w.id}`, b)
  assert.equal((await patch({ modelId: 'z/dear' })).status, 200, 'another tab')
  const no = await patch({ money: { ...money, priceFor: ['z/plain', null] } })
  assert.deepEqual([no.status, no.body.error], [409, 'This is another model by now. Please look at its price.'])
  assert.equal(readModels(w.m.models)[0]!.money, undefined)
  for (const priceFor of ['z/dear', ['z/dear'], [null, null], {}]) assert.equal((await patch({ money: { ...money, priceFor } })).status, 409, JSON.stringify(priceFor))
  assert.equal((await patch({ money: { ...money, priceFor: ['z/dear', null] } })).status, 200)
  assert.equal(JSON.stringify(readModels(w.m.models)).includes('priceFor'), false)
})

test('wake-now with a model that cannot be used says so, and wakes nobody', async (t) => {
  const w = await paidWorld(t)
  assert.equal((await w.call('PUT', '/api/creature/model', { model: w.id, limit: { kind: 'money', day: 1.5, week: null } })).status, 200)
  const file = join(w.m.models, 'models.json'), good = readFileSync(file, 'utf8')
  writeFileSync(file, good.replace('"day": 2', '"day": "two"'))
  const broken = await w.call('POST', '/api/command', { do: 'wake-now' })
  assert.deepEqual([broken.status, broken.body.error], [409, 'The settings of its model cannot be read. Give it another one first.'])
  const l = JSON.parse(good); l[0].money.varies = true; writeFileSync(file, JSON.stringify(l))
  assert.equal((await w.call('POST', '/api/command', { do: 'wake-now' })).status, 409)
})

test('when its program was last heard of is passed on, and null when it never said', async () => {
  const { w, call, close } = await world()
  try {
    assert.equal((await call('GET', '/api/now')).body.aliveAt, null)
    const db = w.brain(); db.prepare("INSERT OR REPLACE INTO state (key, value) VALUES ('aliveAt', '1234')").run(); db.close()
    assert.equal((await call('GET', '/api/now')).body.aliveAt, 1234)
  } finally { await close() }
})

test('prices are read with the typed key, else the saved one of an entry; a refused one is said, and no key comes back or into a log', async (t) => {
  const w = await paidWorld(t)
  const lines: string[] = []
  for (const k of ['error', 'log'] as const) t.mock.method(console, k, (...a: unknown[]) => { lines.push(a.join(' ')) })
  const TYPED = 'sk-or-SENTINEL-typed-1111'
  const price = async (b: object) => { w.m.listed.asked.length = 0; const r = await w.call('POST', '/api/models/prices', { provider: 'openrouter', modelId: 'z/plain', ...b }); return [r.status, r.body.price?.input ?? r.body.error, w.m.listed.asked[0]?.[2]] }
  w.m.listed.now = (key) => (key === 'sk-or-SENTINEL-wrong' ? new KeyRefused('the server did not accept this key') : [{ id: 'z/plain', contextWindow: null, price: { ...PRICE, input: key === TYPED ? 7 : key ? 5 : 2 } }])
  assert.deepEqual(await price({}), [200, 2, null])
  assert.deepEqual(await price({ id: w.id }), [200, 5, 'sk-or-SENTINEL-key-4321'])
  assert.deepEqual(await price({ id: w.id, key: TYPED }), [200, 7, TYPED])
  const no = 'OpenRouter does not accept this key. Check it, or enter another one.'
  assert.deepEqual((await price({ key: 'sk-or-SENTINEL-wrong' })).slice(0, 2), [400, no])
  for (const b of [{ key: 7 }, { key: 'two words' }, { id: 7 }, { id: '../x' }, { extra: 1 }]) assert.equal((await price(b))[0], 400, JSON.stringify(b))
  w.m.listed.now = Object.assign([{ id: 'z/plain', contextWindow: null, price: PRICE }], { open: true as const })
  assert.equal((await w.call('POST', '/api/models/prices', { provider: 'openrouter', modelId: 'z/plain', key: TYPED })).body.open, true)
  assert.doesNotMatch(lines.join('\n') + JSON.stringify(w.w.log.since(0, 1000)), /SENTINEL/)
})
