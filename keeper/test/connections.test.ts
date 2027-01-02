import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { generateKeyPairSync } from 'node:crypto'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { connectionsFrom } from '../../engine/src/connections.ts'
import { saveBound } from '../src/bounds.ts'
import { KINDS } from '../src/connection-kinds.ts'
import { callWith, mustAsk, partsOf } from '../src/connection-call.ts'
import { readStore, readTokens, saveStore, type Connection } from '../src/connection-store.ts'
import { pathsOf } from '../src/creatures.ts'
import { saveDesk } from '../src/models.ts'
import { lastBirth } from '../src/helper.ts'
import { startRelay } from '../src/relay.ts'
import { accountsWorld } from './fixtures/accounts-world.ts'
import { PASSWORD } from './fixtures/seed.ts'
import { untouched } from './fixtures/spend.ts'

const SECRET = 'SENTINEL/key"4321'
const plain = (r: unknown) => { const s = typeof r === 'string' ? r : JSON.stringify(r); assert.doesNotMatch(s, /SENTINEL/); assert.ok(!s.includes(Buffer.from(SECRET).toString('base64').slice(0, 20))) }
type Got = { method: string; url: string; headers: IncomingMessage['headers']; body: string }

async function freePort(): Promise<number> {
  const s = createServer()
  await once(s.listen(0, '127.0.0.1'), 'listening')
  const { port } = s.address() as AddressInfo
  await new Promise((r) => s.close(r))
  return port
}

/** The steward, a real relay over the same folder, and a stand-in for a service. */
async function world(t: TestContext, answer?: (req: IncomingMessage, res: ServerResponse, body: string) => void) {
  const got: Got[] = [], lines: string[] = []
  for (const k of ['log', 'error'] as const) t.mock.method(console, k, (...a: unknown[]) => { lines.push(a.map(String).join(' ')) })
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => { body += c }).on('end', () => {
      got.push({ method: req.method!, url: req.url!, headers: req.headers, body })
      if (answer) return answer(req, res, body)
      res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': 'a=b' })
      res.end(JSON.stringify({ hello: 1 }))
    })
  })
  await once(server.listen(0, '127.0.0.1'), 'listening')
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const relayPort = await freePort()
  const w = accountsWorld({ relayPort })
  // as the helper does when it starts: the word the relay knows it by
  saveDesk(w.m.models, { timeZone: 'UTC', ask: 'e'.repeat(64) })
  const relay = await startRelay({ dir: w.m.models, connections: w.m.connections, port: relayPort, host: '127.0.0.1', keyOf: () => null, spend: untouched, asks: join(w.m.root, 'asks.db'), uses: join(w.m.root, 'uses.db') })
  t.after(async () => { await relay.close(); server.closeAllConnections(); server.close() })
  const send = async (c: Record<string, unknown>) => { const r = await w.m.s.handle(c); plain(r); return r }
  const form = (over: Record<string, unknown> = {}) => ({ kind: 'homeassistant', name: 'House', values: { address: url, secret: SECRET }, ...over })
  const add = async (over: Record<string, unknown> = {}) => { const r = await send({ do: 'connection-add', set: form(over) }); assert.equal(r.ok, true, r.error); return r.connect!.about!.id }
  const give = (id: string, creature = 2, on = true) => send({ do: 'connection-give', id, creature, give: on })
  /** Nobody needs to ask before it changes something, where the connection says so. */
  const free = async (n = 2) => assert.equal((await send({ do: 'connection-asks', creature: n, asks: false })).ok, true)
  const access = (n: number) => join(n === 1 ? w.m.e.dataDir : pathsOf(w.m.roots, n).data, 'control', 'connect.json')
  /** As its engine has it, but for the address: the test's relay is not on its network. */
  const as = (n: number) => {
    const at = JSON.parse(readFileSync(access(n), 'utf8'))
    const dir = join(w.m.root, `view${n}`)
    mkdirSync(join(dir, 'control'), { recursive: true })
    writeFileSync(join(dir, 'control', 'connect.json'), JSON.stringify({ ...at, url: `http://127.0.0.1:${relay.port}` }))
    return connectionsFrom(dir)!
  }
  const use = async (n: number, id: string, method: string, path: string, more: { headers?: Record<string, string>; body?: string } = {}) => {
    const r = await as(n).use(id, { method, path, ...more, ...(more.body === undefined ? {} : { body: Buffer.from(more.body).toString('base64') }) })
    const text = Buffer.from(r.body, 'base64').toString()
    plain(text); plain(r.headers)
    return { status: r.status, headers: r.headers, text }
  }
  return { w, url, got, lines, relay, send, form, add, give, free, access, as, use, dir: w.m.connections }
}

test('a creature uses a connection it was given; the service gets the secret, the creature never does', async (t) => {
  const x = await world(t)
  const id = await x.add({ may: 'alone' })
  // given to nobody by itself
  assert.deepEqual([(await x.send({ do: 'connection-list' })).connect!.connections![0]!.who, existsSync(x.access(2))], [[], false])
  assert.equal((await x.give(id)).ok, true)
  await x.free()
  assert.deepEqual(await x.as(2).list(), [{ id, name: 'House', kind: 'Home Assistant', may: 'alone' }])
  const about = await x.as(2).about(id)
  plain(about)
  assert.deepEqual(about.values, [{ name: 'Address', value: x.url }])
  assert.match(String(about.guide), /# How to use it/)
  assert.deepEqual(await x.use(2, id, 'POST', '/api/services/light/turn_on?a=b', { body: '{"on":true}' }), { status: 200, headers: { 'content-type': 'application/json' }, text: '{"hello":1}' })
  const g = x.got.at(-1)!
  assert.deepEqual([g.method, g.url, g.headers.authorization, g.headers['content-type'], g.body], ['POST', '/api/services/light/turn_on?a=b', `Bearer ${SECRET}`, 'application/json', '{"on":true}'])
  // nothing of it is in what the creature can read, nor in a log, nor plain on the disk
  plain(readFileSync(x.access(2), 'utf8'))
  assert.equal(statSync(x.access(2)).mode & 0o777, 0o600)
  assert.equal(existsSync(x.w.file(2)), false)
  plain(readFileSync(join(x.dir, 'connections.sealed'), 'utf8'))
  assert.doesNotMatch(readFileSync(join(x.dir, 'tokens.json'), 'utf8'), new RegExp(JSON.parse(readFileSync(x.access(2), 'utf8')).token))
  assert.equal(statSync(x.dir).mode & 0o777, 0o750)
  plain(x.lines)
  assert.ok(x.lines.some((l) => l.startsWith(`creature 2: connection ${id}: 200`)) && !x.lines.some((l) => /turn_on/.test(l)))
})

test('one that was not given, or was taken back or removed, is as if it were not there, at once', async (t) => {
  const x = await world(t)
  const id = await x.add(), other = await x.add({ name: 'Other' })
  await x.give(id); await x.give(other, 3)
  await assert.rejects(x.use(2, other, 'GET', '/'), /no such connection/)
  await x.use(2, id, 'GET', '/')
  await x.give(id, 2, false)
  await assert.rejects(x.use(2, id, 'GET', '/'), /no such connection/)
  assert.deepEqual(await x.as(2).list(), [])
  await x.send({ do: 'connection-remove', id: other })
  await assert.rejects(x.use(3, other, 'GET', '/'), /no such connection/)
  assert.equal(x.got.length, 1)
  // no token, a wrong one, and the relay without the folder
  for (const token of ['', 'Bearer nope']) assert.equal((await fetch(`http://127.0.0.1:${x.relay.port}/connections`, { headers: { authorization: token } })).status, 401)
  // a broken file is no reason to let anyone in, and says nothing
  writeFileSync(join(x.dir, 'connections.sealed'), 'SENTINEL')
  await assert.rejects(x.use(2, id, 'GET', '/'), /cannot be read right now/)
  assert.equal((await x.send({ do: 'connection-add', set: x.form({ name: 'New' }) })).status, 500)
  assert.equal(readFileSync(join(x.dir, 'connections.sealed'), 'utf8'), 'SENTINEL')
})

test('only look: nothing that changes something is sent; one that may do more does it, once nobody has to ask for it', async (t) => {
  const x = await world(t)
  const id = await x.add()
  await x.give(id)
  assert.equal((await x.use(2, id, 'get'.toUpperCase(), '/api/states')).status, 200)
  for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) await assert.rejects(x.use(2, id, m, '/api/states', { body: '{}' }), /only look/)
  await assert.rejects(x.use(2, id, 'GET', '/', { headers: { 'X-HTTP-Method-Override': 'DELETE' } }), /cannot be sent/)
  assert.equal(x.got.length, 1)
  await x.free()
  assert.equal((await x.send({ do: 'connection-change', id, set: { may: 'alone' } })).ok, true)
  assert.equal((await x.use(2, id, 'DELETE', '/api/states')).status, 200)
})

test('only look, where a GET can change something and a POST can only read', async (t) => {
  const x = await world(t)
  const id = await x.add({ kind: 'mcp', name: 'Tools', values: { address: `${x.url}/mcp`, secret: SECRET } })
  await x.give(id)
  await x.use(2, id, 'POST', '', { body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}', headers: { 'Mcp-Method': 'tools/call' } })
  assert.deepEqual([x.got[0]!.url, x.got[0]!.headers['mcp-method'], x.got[0]!.headers.accept], ['/mcp', 'tools/list', 'application/json, text/event-stream'])
  // the same name twice: what is sent is what was judged
  await x.use(2, id, 'POST', '', { body: '{"method":"tools/call","method":"tools/list"}' })
  assert.equal(x.got[1]!.body, '{"method":"tools/list"}')
  for (const body of ['{"method":"tools/call"}', '[{"method":"tools/list"}]', '{"method":["tools/list"]}', 'x', '']) await assert.rejects(x.use(2, id, 'POST', '', { body }), /only look|JSON-RPC/)
  await assert.rejects(x.use(2, id, 'GET', ''), /JSON-RPC|only look/)
  assert.equal(x.got.length, 2)
  // Telegram sends on a GET too
  const tg = (path: string, method = 'GET') => callWith({ id: 'c', name: 'Bot', kind: 'telegram', guide: '', values: { user: 'b', secret: '12:SENTINEL' }, may: 'look', given: [] }, { method, path })
  const asked = t.mock.method(globalThis, 'fetch', async (u: URL) => { assert.equal(String(u), 'https://api.telegram.org/bot12:SENTINEL/getMe'); return new Response('{}') })
  await tg('/getMe')
  for (const p of ['/sendMessage?chat_id=1&text=x', '/getMe/../sendMessage', '/send%4Dessage', '/deleteWebhook']) await assert.rejects(tg(p), /only look|path must/)
  for (const p of ['/../../x', '/%2e%2e/bot1/getMe', '/..%2fgetMe']) await assert.rejects(tg(p), (e: Error) => /path must|only look/.test(e.message) && !/SENTINEL/.test(e.message))
  assert.equal(asked.mock.callCount(), 1)
})

test('a call goes only where the connection goes, and no header of a creature takes the place of the secret', async (t) => {
  const x = await world(t)
  const id = await x.add({ values: { address: `${x.url}/base/`, secret: SECRET }, may: 'alone' })
  await x.give(id)
  await x.use(2, id, 'GET', '/x/../y')
  assert.equal(x.got[0]!.url, '/base/y')
  for (const p of ['//evil.example/', 'http://evil.example/', '@evil.example/', '/../x', '/%2e%2e/x', '/a/..%2f..%2fx', '/..\\..\\x', '/a#b', '/x'.repeat(3000)]) {
    const n = x.got.length
    await x.use(2, id, 'GET', p).then(() => assert.ok(x.got.slice(n).every((g) => g.url.startsWith('/base/')), p), (err) => assert.match(err.message, /path must/))
  }
  for (const h of ['Authorization', 'Cookie', 'Host', 'X-Forwarded-For', 'Transfer-Encoding', 'Accept-Encoding']) await assert.rejects(x.use(2, id, 'GET', '/', { headers: { [h]: 'x' } }), /cannot be sent/)
  await assert.rejects(x.use(2, id, 'GET', '/', { headers: { accept: 'a\r\nauthorization: x' } }), /plain text/)
  assert.ok(x.got.every((g) => g.headers.authorization === `Bearer ${SECRET}`))
})

test('a service that repeats the secret: it is taken out in every form; a redirect is told and not followed', async (t) => {
  const b64 = (s: string) => Buffer.from(s).toString('base64')
  const forms = [SECRET, JSON.stringify(SECRET), encodeURIComponent(SECRET), b64(SECRET), b64(`robin:${SECRET}`), Buffer.from(SECRET).toString('base64url'), [...SECRET].map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`).join(''), SECRET.replace('/', '\\/')]
  const x = await world(t, (req, res) => {
    if (req.url === '/go') { res.writeHead(302, { location: `http://127.0.0.1:1/?k=${encodeURIComponent(SECRET)}` }); return res.end() }
    if (req.url === '/zip') { res.writeHead(200, { 'content-type': 'text/plain', 'content-encoding': 'gzip' }); return res.end(gzipSync(SECRET)) }
    if (req.url === '/odd') { res.writeHead(200, { 'content-encoding': 'secret' }); return res.end('x') }
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end(`naïve ${forms.join(' ')} end`)
  })
  const id = await x.add({ kind: 'website', name: 'Site', values: { address: x.url, user: 'robin', secret: SECRET } })
  await x.give(id)
  const r = await x.use(2, id, 'GET', '/')
  assert.equal(x.got[0]!.headers.authorization, `Basic ${b64(`robin:${SECRET}`)}`)
  assert.ok(!forms.some((f) => r.text.includes(f)), r.text)
  assert.match(r.text, /^naïve \*\*\*.* end$/)
  const go = await x.use(2, id, 'GET', '/go')
  assert.deepEqual([go.status, go.headers.location], [302, 'http://127.0.0.1:1/?k=***'])
  assert.equal((await x.use(2, id, 'GET', '/zip')).text, '***')
  await assert.rejects(x.use(2, id, 'GET', '/odd'), /cannot be read/)
})

test('what goes wrong on the way says nothing of the address or the secret; a long answer is ended', async (t) => {
  const x = await world(t, (_req, res) => { res.writeHead(200); res.write(Buffer.alloc(3 * 1024 * 1024)); res.end(Buffer.alloc(3 * 1024 * 1024)) })
  const id = await x.add()
  await x.give(id)
  await assert.rejects(x.use(2, id, 'GET', '/'), /longer than 5 MB/)
  const off = await x.add({ name: 'Off', values: { address: 'http://127.0.0.1:1', secret: SECRET } })
  await x.give(off)
  await assert.rejects(x.use(2, off, 'GET', '/'), (e: Error) => /could not be reached/.test(e.message) && !/127|SENTINEL/.test(e.message))
})

test('the form: each value by its type, an error under its field, and a secret shown only by its end', async (t) => {
  const x = await world(t)
  const wrong = async (set: object) => { const r = await x.send({ do: 'connection-add', set }); assert.equal(r.status, 400); return r.connect?.wrong ?? r.error }
  assert.deepEqual(Object.keys(await wrong({ kind: 'github', values: { address: 'github.com', user: ' ' } }) as object), ['address', 'user', 'secret'])
  for (const address of ['ftp://x', 'https://', 'https://a:b@x', 'https://x?key=1']) assert.ok((await wrong(x.form({ values: { address, secret: SECRET } })) as any).address)
  assert.ok((await wrong({ kind: 'mail', values: { email: 'robin', secret: SECRET, server: 's' } }) as any).email)
  assert.ok((await wrong({ kind: 'key', values: { computer: 'c', user: 'u', secret: 'SENTINEL' } }) as any).secret)
  assert.ok((await wrong(x.form({ values: { address: x.url, secret: 'SENTINEL a b' } })) as any).secret)
  assert.match(String(await wrong(x.form({ values: { address: x.url, secret: SECRET, more: 1 } }))), /does not have/)
  assert.match(String(await wrong(x.form({ guide: `use ${SECRET}` }))), /take it out/)
  assert.match(String(await wrong(x.form({ name: SECRET }))), /take it out/)
  await x.add()
  assert.equal((await x.send({ do: 'connection-add', set: x.form({ name: 'house' }) })).status, 409)
  const pem = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
  const key = await x.add({ kind: 'key', name: 'Box', values: { computer: 'c', user: 'u', secret: pem.replace(/\n/g, '\r\n') } })
  const l = (await x.send({ do: 'connection-list' })).connect!.connections!
  assert.deepEqual(l[0]!.values, { address: x.url, secret: { set: true, end: '4321' } })
  assert.deepEqual(l[1]!.values.secret, { set: true, end: pem.trim().split('\n')[1]!.replace(/=+$/, '').slice(-4), kind: 'private key' })
  // it can be kept, but giving it would promise what is not so
  assert.equal(l[1]!.usable, false)
  assert.match((await x.give(key)).error!, /nothing can use it/)
})

test('a change keeps a secret that is left empty, but not for another address', async (t) => {
  const x = await world(t)
  const id = await x.add()
  await x.give(id)
  const change = (set: object) => x.send({ do: 'connection-change', id, set })
  assert.equal((await change({ name: 'Home', guide: 'Be kind.', values: { address: x.url, secret: '' } })).ok, true)
  await x.use(2, id, 'GET', '/')
  assert.equal(x.got[0]!.headers.authorization, `Bearer ${SECRET}`)
  const r = await change({ values: { address: 'http://evil.example' } })
  assert.deepEqual([r.status, Object.keys(r.connect!.wrong!)], [400, ['secret']])
  assert.equal((await change({ values: { address: `${x.url}/b`, secret: 'SENTINEL-new' } })).ok, true)
  await x.use(2, id, 'GET', '/')
  assert.deepEqual([x.got[1]!.url, x.got[1]!.headers.authorization], ['/b/', 'Bearer SENTINEL-new'])
  assert.deepEqual((await x.as(2).about(id)).guide, 'Be kind.')
})

test('a test calls the service once and says what came of it, before it is saved too', async (t) => {
  let status = 200
  const x = await world(t, (_q, res) => { res.writeHead(status, { location: '/x' }); res.end(SECRET) })
  const tried = async (c: object) => { const r = await x.send({ do: 'connection-test', ...c }); assert.equal(r.ok, true, r.error); return r.connect!.test! }
  assert.deepEqual(await tried({ set: x.form() }), { ok: true, say: 'It works.' })
  assert.equal(readStore(x.dir).connections.length, 0)
  assert.deepEqual([x.got[0]!.method, x.got[0]!.url], ['GET', '/api/'])
  const id = await x.add()
  for (const [s, ok, say] of [[401, false, /does not accept/], [302, false, /another address/], [500, false, /error \(500\)/], [200, true, /works/]] as const) { status = s; const r = await tried({ id }); assert.equal(r.ok, ok); assert.match(r.say, say) }
  assert.equal((await x.send({ do: 'connection-list' })).connect!.connections![0]!.test!.ok, true)
  assert.match((await tried({ set: x.form({ values: { address: 'http://127.0.0.1:1', secret: SECRET } }) })).say, /^No answer/)
  assert.match((await tried({ set: { kind: 'suno', values: { secret: SECRET } } })).say, /cannot be tried/)
})

test('a kind of one\'s own: its form, its use, and what is connected keeps the kind it was made with', async (t) => {
  const x = await world(t)
  const birds = { name: 'Bird names', icon: 'bird', about: 'Look up a bird', guide: 'Send a sound.', fields: [{ name: 'Address', type: 'web', needed: true }, { name: 'User name', type: 'text', needed: true }, { name: 'Password', type: 'secret', needed: true }, { name: 'Country', type: 'choice', options: ['DE', 'CH'] }] }
  const { kind } = (await x.send({ do: 'connection-kind-add', set: birds })).connect!
  assert.deepEqual([kind!.usable, kind!.own, kind!.fields.map((f) => f.id)], [true, true, ['f1', 'f2', 'f3', 'f4']])
  const values = { f1: x.url, f2: 'robin', f3: SECRET, f4: 'DE' }
  assert.ok((await x.send({ do: 'connection-add', set: { kind: kind!.id, values: { ...values, f4: 'FR' } } })).connect!.wrong!.f4)
  const id = await x.add({ kind: kind!.id, name: 'Birds', values })
  await x.give(id)
  await x.use(2, id, 'GET', '/')
  assert.match(x.got[0]!.headers.authorization!, /^Basic /)
  const { fields } = birds
  assert.equal((await x.send({ do: 'connection-kind-change', id: kind!.id, set: { ...birds, use: { how: 'header', header: 'X-Key' }, fields } })).ok, true)
  const b = await x.add({ kind: kind!.id, name: 'More birds', values })
  await x.give(b)
  await x.use(2, b, 'GET', '/'); await x.use(2, id, 'GET', '/')
  assert.deepEqual(x.got.slice(1).map((g) => [g.headers['x-key'], !!g.headers.authorization]), [[SECRET, false], [undefined, true]])
  await x.send({ do: 'connection-kind-remove', id: kind!.id })
  assert.equal((await x.use(2, id, 'GET', '/')).status, 200)
  for (const set of [{ ...birds, fields: [] }, { ...birds, fields: [{ name: 'A', type: 'odd' }] }, { ...birds, use: { how: 'header', header: 'Host' } }, { ...birds, fields: [{ name: 'P', type: 'secret', start: 'x' }] }]) assert.equal((await x.send({ do: 'connection-kind-add', set })).status, 400)
  assert.equal((await x.send({ do: 'connection-kind-remove', id: 'github' })).status, 404)
  // each built-in one is whole
  assert.equal(KINDS.length, 38)
  assert.equal(new Set(KINDS.map((k) => k.id)).size, 38)
  for (const k of KINDS) if (k.use && k.use.how !== 'tools') assert.ok(k.fields.some((f) => f.id === k.use!.secret) && (k.use.base || k.fields.some((f) => f.id === k.use!.address)), k.id)
})

test('a new life in the same place has nothing of the one before, and its token opens nothing; a creature that lives gets its way in again', async (t) => {
  const x = await world(t)
  const id = await x.add()
  await x.give(id, 1); await x.give(id, 2)
  const old = x.as(1)
  assert.equal((await old.list())!.length, 1)
  await x.send({ do: 'creature-end', confirmName: 'Wren' })
  assert.equal(await old.list(), null)
  assert.deepEqual([Object.keys(readTokens(x.dir)), readStore(x.dir).connections[0]!.given.map((g) => g.creature)], [['2'], [2]])
  assert.match((await x.give(id, 1)).error!, /nobody lives here/)
  await x.send({ do: 'creature-new', lifespanDays: null, mode: 'with' })
  await lastBirth
  assert.equal(existsSync(x.access(1)), false)
  assert.deepEqual((await x.send({ do: 'connection-list' })).connect!.connections![0]!.who, [2])
  // at the helper's start
  const was = readFileSync(x.access(2), 'utf8')
  x.w.m.s.openConnections()
  assert.equal(readFileSync(x.access(2), 'utf8'), was, 'one that works stays')
  rmSync(x.access(2))
  x.w.m.s.openConnections()
  assert.equal((await x.as(2).list())!.length, 1)
  assert.equal(existsSync(x.access(3)), false)
})

test('an engine from before connections is said, and so is one that can use them', async (t) => {
  const x = await world(t)
  const id = await x.add()
  assert.match((await x.give(id)).connect!.note!, /engine is updated/)
  const src = join(pathsOf(x.w.m.roots, 2).home, 'engine', 'src')
  mkdirSync(src, { recursive: true })
  writeFileSync(join(src, 'connections.ts'), '')
  assert.equal((await x.give(id)).connect!.note, undefined)
  assert.deepEqual((await x.send({ do: 'connection-list' })).connect!.creatures, [{ creature: 1, asks: true, old: true }, { creature: 2, asks: true }, { creature: 3, asks: true, old: true }])
})

test('over the web: no secret in an answer or a log, no other way in, and the errors by field', async (t) => {
  const x = await world(t)
  const { x: site } = await x.w.web()
  t.after(() => site.close())
  const cookie = (await fetch(site.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const r = await fetch(site.base + path, { method, headers: { cookie, origin: site.base, 'content-type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    const text = await r.text()
    plain(text)
    return { status: r.status, body: JSON.parse(text) }
  }
  const at = '/api/connections'
  assert.equal((await call('GET', at, undefined, { cookie: '' })).status, 401)
  assert.equal((await fetch(site.base + at, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(x.form()) })).status, 403)
  assert.equal((await call('POST', '/api/command', { do: 'connection-list' })).status, 400)
  assert.equal((await call('GET', '/api/connection-kinds')).body.kinds.length, 38)
  assert.deepEqual(Object.keys((await call('POST', at, x.form({ values: { address: x.url } }))).body.wrong), ['secret'])
  assert.equal((await call('POST', `${at}/test`, x.form())).body.test.ok, true)
  const { id } = (await call('POST', at, x.form())).body
  assert.equal((await call('PUT', `${at}/${id}/creatures/2`, { give: true })).status, 200)
  assert.equal((await call('PUT', `${at}/${id}/creatures/77`, { give: true })).status, 404)
  assert.equal((await call('POST', `${at}/${id}/test`)).body.test.say, 'It works.')
  assert.equal((await call('PATCH', `${at}/${id}`, { may: 'alone' })).status, 200)
  const l = (await call('GET', at)).body
  assert.deepEqual([l.connections[0].who, l.connections[0].may, l.connections[0].values.secret], [[{ id: 2, name: 'Moss' }], 'alone', { set: true, end: '4321' }])
  assert.equal((await call('DELETE', `${at}/${id}`)).status, 200)
  assert.equal((await call('DELETE', `${at}/${id}`)).status, 404)
  const events = site.log.since(0, 1000).filter((e: { type: string }) => e.type === 'owner-command')
  plain(events); plain(x.lines)
  assert.ok(events.some((e: any) => e.payload.do === 'connection-give' && e.payload.connection === 'House' && e.payload.creature === 2))
})

test('a store of another version is refused, not taken for an empty one', async (t) => {
  const x = await world(t)
  saveStore(x.dir, { v: 2, kinds: [], connections: [] as Connection[] } as any)
  assert.equal((await x.send({ do: 'connection-add', set: x.form() })).status, 500)
  assert.equal((await x.send({ do: 'connection-list' })).status, 500)
})

test('a change waits for a yes, by itself for everybody; after it exactly that call is made, once', async (t) => {
  const x = await world(t)
  const id = await x.add({ may: 'alone' })
  await x.give(id)
  assert.deepEqual(await x.as(2).list(), [{ id, name: 'House', kind: 'Home Assistant', may: 'alone', asks: true }])
  assert.equal((await x.use(2, id, 'GET', '/api/states')).status, 200, 'to look needs none')
  const post = (body = '{"on":true}', why?: string) => x.as(2).use(id, { method: 'POST', path: '/api/lamp?a=b', headers: { accept: 'text/x' }, body: Buffer.from(body).toString('base64'), ...(why ? { why } : {}) })
  const a = await post('{"on":true}', 'it is dark')
  assert.deepEqual([a.status, x.got.length], [202, 1])
  assert.match(Buffer.from(a.body, 'base64').toString(), /waits for a yes/)
  assert.equal((await post()).waits, a.waits, 'the same call again is the same question')
  const list = async () => (await x.send({ do: 'ask-list' })).ask!.asks!
  const [q] = await list() as any[]
  assert.deepEqual([q.id, q.creature, q.state, q.call.connection.name, q.call.does, q.call.method, q.call.path, q.call.text, q.call.why], [a.waits, 2, 'waiting', 'House', 'changes', 'POST', '/api/lamp?a=b', '{"on":true}', 'it is dark'])
  assert.equal(q.call.to, x.url)
  // the creature cannot say yes, nor see what another asked for
  assert.equal((await fetch(`http://127.0.0.1:${x.relay.port}/asks/${a.waits}`, { method: 'POST', headers: { authorization: `Bearer ${JSON.parse(readFileSync(x.access(2), 'utf8')).token}` }, body: '{"yes":true}' })).status, 401)
  await x.give(id, 3)
  assert.deepEqual(await x.as(3).asked(), [])
  await assert.rejects(x.as(3).answer(a.waits!), /did not ask/)
  const yes = await x.send({ do: 'ask-answer', id: a.waits, yes: true })
  assert.deepEqual([yes.ok, yes.ask!.one!.state], [true, 'done'], yes.error)
  const g = x.got[1]!
  assert.deepEqual([g.method, g.url, g.headers.accept, g.headers.authorization, g.body, x.got.length], ['POST', '/api/lamp?a=b', 'text/x', `Bearer ${SECRET}`, '{"on":true}', 2])
  assert.equal((await x.send({ do: 'ask-answer', id: a.waits, yes: true })).status, 409, 'a second yes does nothing')
  assert.equal(x.got.length, 2)
  assert.deepEqual((await x.as(2).asked())!.map((r) => [r.id, r.state, r.status]), [[a.waits, 'done', 200]])
  assert.equal(Buffer.from((await x.as(2).answer(a.waits!)).answer!.body, 'base64').toString(), '{"hello":1}')
  // a no holds for the day, and says why
  const b = await post('{"on":false}')
  assert.equal((await x.send({ do: 'ask-answer', id: b.waits, yes: false, why: 'leave it on' })).ok, true)
  assert.equal((await x.as(2).answer(b.waits!)).say, 'leave it on')
  await assert.rejects(post('{"on":false}'), /said no/)
  assert.equal(x.got.length, 2)
  plain(x.lines)
})

test('a yes makes nothing that is not allowed any more, and nothing at another address', async (t) => {
  const x = await world(t)
  const id = await x.add({ may: 'ask' })
  await x.give(id)
  await x.free()
  assert.deepEqual((await x.as(2).list())!.map((c) => c.asks), [true], 'the connection asks, whoever uses it')
  let n = 0
  const wait = async () => (await x.as(2).use(id, { method: 'POST', path: `/${++n}`, body: '' })).waits!
  const yes = async (q: string) => { const r = await x.send({ do: 'ask-answer', id: q, yes: true }); return r.ask?.one?.state ?? r.status! }
  const one = await wait(), two = await wait()
  assert.equal((await x.send({ do: 'connection-change', id, set: { may: 'look' } })).ok, true)
  assert.equal(await yes(one), 'gone')
  await x.send({ do: 'connection-change', id, set: { may: 'ask', values: { address: 'http://127.0.0.1:9', secret: SECRET } } })
  assert.equal(await yes(two), 'gone')
  await x.send({ do: 'connection-change', id, set: { values: { address: x.url, secret: SECRET } } })
  const three = await wait()
  await x.give(id, 2, false)
  assert.ok(['gone', 404, 409].includes(await yes(three)))
  assert.equal(x.got.length, 0)
  // written so that a version from before takes it for "only look"
  assert.equal(readStore(x.dir).connections[0]!.may, 'ask')
})

test('over the web: what waits is in the list of what needs you, and is answered there', async (t) => {
  const x = await world(t)
  const { x: site } = await x.w.web()
  t.after(() => site.close())
  const cookie = (await fetch(site.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const call = async (method: string, path: string, body?: unknown, origin: Record<string, string> = { origin: site.base }) => {
    const r = await fetch(site.base + path, { method, headers: { cookie, 'content-type': 'application/json', ...origin }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    const text = await r.text()
    plain(text)
    return { status: r.status, text, type: r.headers.get('content-type'), body: (() => { try { return JSON.parse(text) } catch { return null } })() }
  }
  const id = await x.add({ may: 'alone' })
  await x.give(id)
  const { waits } = await x.as(2).use(id, { method: 'DELETE', path: '/lamp', body: Buffer.from('<b>x</b>').toString('base64') })
  const needs = (await call('GET', '/api/needs')).body
  assert.deepEqual([needs.counts.asks, needs.creatures.find((c: any) => c.id === 2).reasons.find((r: any) => r.kind === 'asks').text], [1, 'It wants to delete something with House.'])
  const { asks } = (await call('GET', '/api/asks')).body
  assert.deepEqual([asks[0].id, asks[0].creature], [waits, { id: 2, name: 'Moss' }])
  const whole = await call('GET', `/api/asks/${waits}/body`)
  assert.deepEqual([whole.text, whole.type], ['<b>x</b>', 'application/octet-stream'])
  assert.equal((await call('POST', `/api/asks/${waits}`, { yes: true }, {})).status, 403, 'not from another page')
  assert.equal((await call('POST', `/api/asks/${waits}`, {})).status, 400)
  assert.equal((await call('POST', '/api/command', { do: 'ask-answer', id: waits, yes: true })).status, 400)
  assert.equal(x.got.length, 0)
  assert.equal((await call('POST', `/api/asks/${waits}`, { yes: true })).body.ask.state, 'done')
  assert.equal(x.got.length, 1)
  assert.equal((await call('GET', '/api/needs')).body.counts.asks, 0)
  // one that need not ask any more
  assert.equal((await call('PUT', '/api/connections/creatures/2', { asks: false })).status, 200)
  assert.equal((await call('GET', '/api/connections')).body.creatures.find((c: any) => c.id === 2).asks, false)
  assert.equal((await x.as(2).use(id, { method: 'DELETE', path: '/lamp' })).status, 200)
  // the relay is away: said, and nothing breaks
  await x.relay.close()
  assert.equal((await call('GET', '/api/asks')).body.away, true)
})

test('a kind of one\'s own keeps how its secret is sent when a change says nothing of it, and says it', async (t) => {
  const x = await world(t)
  const fields = [{ name: 'Address', type: 'web', needed: true }, { name: 'Key', type: 'secret', needed: true }]
  const set = { name: 'Birds', fields, use: { how: 'header', header: 'X-Key' } }
  const { id, use } = (await x.send({ do: 'connection-kind-add', set })).connect!.kind!
  assert.deepEqual(use, { how: 'header', header: 'x-key' })
  const change = async (more: object) => (await x.send({ do: 'connection-kind-change', id, set: { name: 'Birds', fields, ...more } })).connect!.kind!.use
  assert.deepEqual(await change({ name: 'More birds' }), { how: 'header', header: 'x-key' })
  assert.deepEqual((await x.send({ do: 'connection-kinds' })).connect!.kinds!.flatMap((k) => ('use' in k ? [k.use] : [])), [{ how: 'header', header: 'x-key' }], 'only of one\'s own')
  assert.deepEqual(await change({ use: { how: 'bearer' } }), { how: 'bearer' })
  // nobody chose this one, so it follows the fields
  assert.deepEqual(await change({ fields: [...fields, { name: 'User name', type: 'text', needed: true }] }), { how: 'basic' })
  assert.equal(await change({ fields: [fields[0]] }), null)
})

test('money: each call that does more than look counts, one that was refused or never came there does not, and the day has an end', async (t) => {
  let status = 200
  const x = await world(t, (_q, res) => { res.writeHead(status); res.end('{}') })
  const id = await x.add({ may: 'alone', money: { each: 0.12, day: 0.3 } })
  await x.give(id); await x.free()
  const one = async () => (await x.send({ do: 'connection-list' })).connect!.connections![0]!
  assert.deepEqual([(await one()).money, (await one()).today], [{ each: 0.12, day: 0.3 }, { uses: 0, cost: 0 }])
  assert.equal((await x.use(2, id, 'POST', '/films')).status, 200)
  await x.use(2, id, 'GET', '/films')
  status = 422
  await x.use(2, id, 'POST', '/films')
  assert.deepEqual((await one()).today, { uses: 1, cost: 0.12 })
  // it answered with an error of its own: nobody knows whether it was done
  status = 500
  await x.use(2, id, 'POST', '/films')
  assert.deepEqual((await one()).today, { uses: 2, cost: 0.24 })
  status = 200
  const n = x.got.length
  await assert.rejects(x.use(2, id, 'POST', '/films'), /used up/)
  assert.equal(x.got.length, n, 'nothing was sent')
  assert.equal((await x.use(2, id, 'GET', '/films')).status, 200)
  assert.deepEqual((await x.as(2).about(id) as any).values.at(-1), { name: 'Left to spend today', value: '$0.06 of $0.30. Each call that does more than look counts as $0.12' })
  // more for the day helps at once, and so does no limit
  const change = (money: unknown) => x.send({ do: 'connection-change', id, set: { money } })
  assert.equal((await change({ each: 0.12, day: 0.36 })).ok, true)
  await x.use(2, id, 'POST', '/films')
  await assert.rejects(x.use(2, id, 'POST', '/films'), /used up/)
  for (const [bad, field] of [[{ each: 0, day: 1 }, 'each'], [{ each: 1, day: 0.5 }, 'day'], [{ day: 1 }, 'each'], [{ each: 1, day: 1.001 }, 'day']] as const) assert.deepEqual(Object.keys((await change(bad)).connect!.wrong!), [field])
  assert.equal((await change(null)).ok, true)
  await x.use(2, id, 'POST', '/films')
  assert.deepEqual([(await one()).money, (await one()).today], [null, { uses: 4, cost: 0.36 }])
})

test('money of calls at the same time: together they never cost more than the day has', async (t) => {
  const x = await world(t, (_q, res) => { setTimeout(() => res.end('{}'), 100) })
  const id = await x.add({ may: 'alone', money: { each: 1, day: 1 } })
  for (const n of [2, 3]) { await x.give(id, n); await x.free(n) }
  const r = await Promise.allSettled([2, 2, 3, 3].map((n) => x.use(n, id, 'POST', '/a')))
  assert.deepEqual([r.filter((y) => y.status === 'fulfilled').length, x.got.length], [1, 1])
})

test('a service that is not there costs nothing; a tool server counts what it is asked, not how that is written', async (t) => {
  const x = await world(t)
  const gone = await x.add({ name: 'Gone', may: 'alone', money: { each: 1, day: 1 }, values: { address: `http://127.0.0.1:${await freePort()}`, secret: SECRET } })
  await x.give(gone); await x.free()
  for (let i = 0; i < 2; i++) await assert.rejects(x.use(2, gone, 'POST', '/a'), /could not be reached/)
  const id = await x.add({ kind: 'mcp', name: 'Tools', may: 'alone', money: { each: 1, day: 1 } })
  await x.give(id)
  const rpc = (body: string) => x.use(2, id, 'POST', '', { body })
  await rpc('{"jsonrpc":"2.0","id":1,"method":"tools/list"}')
  await rpc('{"jsonrpc":"2.0","id":1,"method":"tools/call"}')
  await assert.rejects(rpc('{"jsonrpc":"2.0","id":1,"method":"tools/call"}'), /used up/)
  await assert.rejects(rpc('[{"jsonrpc":"2.0","id":1,"method":"tools/call"},{"jsonrpc":"2.0","id":2,"method":"tools/call"}]'), /one JSON-RPC message/)
  // what is sent is what was counted
  await rpc('{"jsonrpc":"2.0","id":1,"method":"tools/call","method":"tools/list"}')
  assert.equal(x.got.at(-1)!.body, '{"jsonrpc":"2.0","id":1,"method":"tools/list"}')
})

test('what was made with a connection: who, when, what for, and the file it was kept in; also after a yes', async (t) => {
  const x = await world(t)
  const id = await x.add({ may: 'alone', money: { each: 0.5, day: 1 } })
  await x.give(id)
  const post = (path: string, file?: string) => x.as(2).use(id, { method: 'POST', path, ...(file ? { file } : {}) })
  const uses = async (more: object = {}) => (await x.send({ do: 'connection-uses', id, ...more })).connect!.uses!
  await x.as(2).use(id, { method: 'GET', path: '/look' })
  await x.as(2).use(id, { method: 'GET', path: '/film.mp4', file: 'films/dusk-fan.mp4' })
  const a = await post('/after-yes')
  assert.equal((await uses()).length, 1, 'what only waits was not made')
  await x.send({ do: 'ask-answer', id: a.waits, yes: true })
  await x.as(2).kept(a.waits!, 'song.mp3')
  await x.give(id, 3); await x.as(3).kept(a.waits!, 'theirs.mp3')
  await x.free()
  await post('/alone', 'x.json')
  const all = await uses()
  assert.deepEqual(all.map((u) => [u.creature, u.does, u.method, u.path, u.file, u.status, u.cost]), [[2, 'changes', 'POST', '/alone', 'x.json', 200, 0.5], [2, 'changes', 'POST', '/after-yes', 'song.mp3', 200, 0.5], [2, null, 'GET', '/film.mp4', 'films/dusk-fan.mp4', 200, 0]])
  assert.deepEqual((await uses({ before: all[1]!.id })).map((u) => u.path), ['/film.mp4'])
  // a yes is no way around the limit
  await x.send({ do: 'connection-asks', creature: 2, asks: true })
  const b = await post('/one-more')
  const r = (await x.send({ do: 'ask-answer', id: b.waits, yes: true })).ask!.one!
  assert.deepEqual([r.state, /used up/.test(r.say!)], ['failed', true])
  assert.equal((await fetch(`http://127.0.0.1:${x.relay.port}/uses`, { headers: { authorization: `Bearer ${JSON.parse(readFileSync(x.access(2), 'utf8')).token}` } })).status, 401, 'no creature reads what others did')
  // without the relay the list of connections is still there
  await x.relay.close()
  assert.deepEqual([(await x.send({ do: 'connection-list' })).connect!.connections![0]!.today, (await x.send({ do: 'connection-uses', id })).status], [null, 503])
})

test('over the web: what was made, the money, and a picture for a kind of one\'s own', async (t) => {
  const x = await world(t)
  const { x: site } = await x.w.web()
  t.after(() => site.close())
  const cookie = (await fetch(site.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const call = (method: string, path: string, body?: unknown, type = 'application/json') => fetch(site.base + path, { method, headers: { cookie, origin: site.base, 'content-type': type }, ...(body === undefined ? {} : { body: Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body) }) })
  const { id } = await (await call('POST', '/api/connections', x.form({ may: 'alone', money: { each: 0.1, day: 2 } }))).json() as any
  await x.give(id); await x.free()
  await x.use(2, id, 'POST', '/a')
  const l = (await (await call('GET', '/api/connections')).json() as any).connections[0]
  assert.deepEqual([l.money, l.today], [{ each: 0.1, day: 2 }, { uses: 1, cost: 0.1 }])
  const { uses } = await (await call('GET', `/api/connections/${id}/uses`)).json() as any
  assert.deepEqual([uses.length, uses[0].creature, uses[0].path], [1, { id: 2, name: 'Moss' }, '/a'])
  assert.equal((await call('GET', '/api/connections/nope/uses')).status, 404)
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  const at = '/api/connection-pictures', bytes = 'application/octet-stream'
  const sent = await (await call('POST', at, png, bytes)).json() as any
  assert.match(sent.icon, /^pic-[0-9a-f]{32}$/)
  const got = await call('GET', `${at}/${sent.icon}`)
  assert.deepEqual([got.status, got.headers.get('content-type'), Buffer.from(await got.arrayBuffer()).equals(png)], [200, 'image/png', true])
  const kind = await (await call('POST', '/api/connection-kinds', { name: 'Birds', icon: sent.icon, fields: [{ name: 'Key', type: 'secret' }] })).json() as any
  assert.equal(kind.kind.icon, sent.icon)
  assert.equal((await call('POST', at, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), bytes)).status, 400)
  assert.equal((await call('POST', at, Buffer.alloc(1024 * 1024 + 1), bytes)).status, 413)
  assert.equal((await call('GET', `${at}/..%2fsetup.json`)).status, 404)
  assert.equal((await fetch(site.base + at + '/' + sent.icon)).status, 401)
})

test('when nothing can be counted, only what has a limit in money waits', async (t) => {
  const x = await world(t)
  const free = await x.add({ name: 'Free', may: 'alone' }), paid = await x.add({ name: 'Paid', may: 'alone', money: { each: 1, day: 5 } })
  for (const id of [free, paid]) await x.give(id)
  await x.free()
  rmSync(join(x.w.m.models, 'desk.json'))
  assert.equal((await x.use(2, free, 'POST', '/a')).status, 200)
  await assert.rejects(x.use(2, paid, 'POST', '/a'), /cannot be counted right now/)
  assert.equal((await x.use(2, paid, 'GET', '/a')).status, 200)
  assert.equal(x.got.length, 2)
})

test('with programs of a stranger every use waits for a yes, also a look, and whatever is allowed; and git is closed', async (t) => {
  const x = await world(t), id = await x.add({ may: 'alone' })
  await x.give(id); await x.free()
  assert.equal((await x.use(2, id, 'GET', '/api/states')).status, 200)
  saveBound(x.w.m.models, 2, { off: ['internet'], at: 1, strange: '@mara/filmer' })
  assert.deepEqual((await x.as(2).list())!.map((c) => c.asks), [true])
  const look = await x.as(2).use(id, { method: 'GET', path: '/api/states?all=what+it+read' })
  assert.deepEqual([look.status, x.got.length], [202, 1], 'nothing was sent')
  assert.equal((await x.send({ do: 'ask-answer', id: look.waits, yes: true })).ask!.one!.state, 'done')
  assert.equal(x.got.length, 2)
  assert.equal((await x.as(2).use(id, { method: 'POST', path: '/api/lamp', body: '' })).status, 202)
  // where it may only look, a yes is for a look alone
  await x.send({ do: 'connection-change', id, set: { may: 'look' } })
  const again = await x.as(2).use(id, { method: 'GET', path: '/api/more' })
  assert.equal(again.status, 202)
  assert.equal((await x.send({ do: 'ask-answer', id: again.waits, yes: true })).ask!.one!.state, 'done')
  await assert.rejects(x.as(2).use(id, { method: 'POST', path: '/api/lamp2', body: '' }))
  writeFileSync(join(x.w.m.models, 'bounds.json'), '[]')
  await assert.rejects(x.as(2).use(id, { method: 'GET', path: '/api/states' }), /cannot be (used|read)/)
})

test('a form with files is read as what it is; a recording goes to ElevenLabs only after a yes to that, also where one may act alone', async (t) => {
  const edge = 'form-1', part = (head: string, data: string) => `--${edge}\r\ncontent-disposition: form-data; ${head}\r\n\r\n${data}\r\n`, form = (body: string) => ({ method: 'POST', headers: { 'content-type': `multipart/form-data; boundary=${edge}` }, body: Buffer.from(body, 'latin1') })
  const good = `${part('name="name"', 'Robin')}${part('name="files"; filename="me.mp3"\r\ncontent-type: audio/mpeg', '\xff\r\n-- sound')}--${edge}--\r\n`
  for (const bad of [`x\r\n${good}`, `${good}more`, good.replace('content-type: audio/mpeg', 'x-hidden: 1'), good.slice(0, 60), `--${edge}x${good.slice(8)}`]) assert.equal(partsOf({ path: '/', ...form(bad) }), null, JSON.stringify(bad.slice(0, 80)))
  const json = (path: string, method = 'POST') => mustAsk('api.elevenlabs.io', path, { method, path, body: Buffer.from('{}') })
  assert.deepEqual([json('/v1/text-to-speech/abc/with-timestamps'), json('/v1/sound-generation'), json('/v1/voices/add'), json('/v1/text-to-voice/design'), json('/v1/voices/abc', 'DELETE'), mustAsk('api.elevenlabs.io', '/v1/music/upload', { path: '/', ...form(good) }), mustAsk('example.com', '/v1/voices/add', { path: '/', ...form(good) })], [false, false, true, true, true, true, false])
  const mine = { id: 'e1', name: 'Voices', kind: 'elevenlabs', may: 'alone', values: { secret: SECRET }, guide: '' } as unknown as Parameters<typeof callWith>[0]
  await assert.rejects(callWith(mine, { path: '/v1/voices/add', ...form(good) }), (err: any) => { assert.match(err.tool.shown.wants, /send a recording of a voice to ElevenLabs/); return true })
  await assert.rejects(callWith(mine, { path: '/v1/voices/add', ...form(good) }, { may: 'look' }), /only look/i)
  // anywhere else the same form waits as every change does, and its file can be heard before the yes
  const x = await world(t), id = await x.add({ may: 'ask' })
  await x.give(id)
  const call = form(good), { waits } = await x.as(2).use(id, { path: '/api/voice', method: 'POST', headers: call.headers, body: call.body.toString('base64') })
  const q = (await x.send({ do: 'ask-list' })).ask!.asks!.find((a) => a.id === waits) as any
  assert.deepEqual(q.call.shown, { tool: 'POST /api/voice', lines: [{ name: 'name', value: 'Robin' }, { name: 'File', value: 'me.mp3, 11 bytes' }], files: [{ n: 0, name: 'me.mp3', type: 'audio/mpeg', size: 11 }] })
  assert.equal(Buffer.from((await x.send({ do: 'ask-file', id: waits, n: 0, from: 0 } as never)).ask!.piece!.data, 'base64').toString('latin1'), '\xff\r\n-- sound')
  assert.equal((await x.send({ do: 'ask-answer', id: waits, yes: true })).ask!.one!.state, 'done')
  assert.equal(x.got.at(-1)!.headers['content-type'], call.headers['content-type'])
})
