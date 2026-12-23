import { mock, test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type RequestListener } from 'node:http'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { makeWorld, PASSWORD } from './fixtures/seed.ts'
import { mindWorld } from './fixtures/minds.ts'
import { byToken, keyReader, normalUrl, readModels, saveKey, saveModel } from '../src/models.ts'
import { startRelay } from '../src/relay.ts'
import { untouched } from './fixtures/spend.ts'
import { call as useTool, fakePi, good } from './fixtures/probe.ts'
import { startFakeOpenai } from '../../engine/test/fixtures/fake-openai.mjs'
import { look } from '../src/look.ts'
import type { WebOptions } from '../src/web.ts'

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
    assert.deepEqual(rest, { name: 'Home server', provider: 'local', modelId: 'qwen3:8b', deepId: null, baseUrl: 'http://host:11434/v1', keyEnd: '9876', contextWindow: null, warning: null, test: null })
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
    saveModel(m.models, { ...e, test: { at: 1, answered: true, tools: false, error: null } })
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
    const routes: [string, string][] = [['POST', '/api/models'], ['PATCH', '/api/models/x'], ['DELETE', '/api/models/x'], ['POST', '/api/models/look'], ['POST', '/api/models/x/test'], ['PUT', '/api/creature/model'], ['PUT', '/api/c/1/creature/model']]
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

test('a creature on another machine cannot be given a model yet, at birth or later', async () => {
  const asked: string[] = []
  const fed = {
    hosts: { byId: (id: string) => (id === 'h1' ? { id } : undefined) },
    fed: { creatures: () => [], hosts: () => [], request: async (_h: string, method: string, path: string, _headers: unknown, body?: Buffer) => { asked.push(`${method} ${path} ${body}`); return { status: 200, headers: {}, body: async () => Buffer.from('{"ok":true,"creatureId":3}') } } },
  } as unknown as WebOptions['federation']
  const { call, close } = await world(() => ({ federation: fed }))
  const born = { host: 'h1', runtime: 'container', lifespanDays: null, mode: 'with' }
  try {
    for (const r of [await call('PUT', '/api/c/h1:3/creature/model', { model: 'claude', limit: { kind: 'usage' } }), await call('PUT', '/api/c/h1%3A3/creature/model?x', {}), await call('POST', '/api/creatures', { ...born, model: 'm1', limit: time })]) {
      assert.equal(r.status, 409)
      assert.match(r.body.error, /not possible yet for a creature on another machine/)
    }
    assert.deepEqual(asked, [])
    assert.equal((await call('POST', '/api/creatures', { ...born, model: 'claude', limit: { kind: 'usage' } })).status, 200)
    assert.deepEqual(asked, [`POST /api/creatures ${JSON.stringify({ runtime: 'container', lifespanDays: null, mode: 'with' })}`], 'Claude is what it gets anyway')
  } finally { await close() }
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
