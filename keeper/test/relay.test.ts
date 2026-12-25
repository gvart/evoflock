import { mock, test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { channel } from 'node:diagnostics_channel'
import { once } from 'node:events'
import { Agent, createServer, request, type ClientRequest, type IncomingMessage, type OutgoingHttpHeaders, type ServerResponse } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { connect, type AddressInfo, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { assign, givenTo, keyReader, normalUrl, putGiven, saveModel, tempToken, type ModelEntry } from '../src/models.ts'
import { SAYS, startRelay } from '../src/relay.ts'
import { untouched } from './fixtures/spend.ts'
import { whyEnded } from '../src/thread.ts'
import { addModel, changeModel } from '../src/minds.ts'

const KEY = 'sk-very-secret-key-9876'
const FORBIDDEN = /owner|keeper|observ|monitor|watch|recorder|sensor|mirror|seen/i
type Got = { method: string; url: string; headers: IncomingMessage['headers']; body: string }
type Answer = (req: IncomingMessage, res: ServerResponse, body: string) => void

/** A model server, a relay in front of it, and creature 2 with the model `a` on it. */
async function world(t: TestContext, answer: Answer = (_q, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}') }, over: Partial<ModelEntry> = {}) {
  const got: Got[] = []
  const server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c)).on('error', () => {})
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString()
      got.push({ method: req.method!, url: req.url!, headers: req.headers, body })
      answer(req, res, body)
    })
  })
  await once(server.listen(0, '127.0.0.1'), 'listening')
  const at = `127.0.0.1:${(server.address() as AddressInfo).port}`
  const k = mkdtempSync(join(tmpdir(), 'relay-'))
  const model = (id: string, o: Partial<ModelEntry> = {}) => saveModel(k, {
    id, name: id, provider: 'local', modelId: `${id}:8b`, deepId: null, baseUrl: normalUrl(at), keyEnd: null, contextWindow: null, test: null, ...o,
  })
  model('a', over)
  const { token } = assign(k, 2, 'a')
  const keys: Record<string, string> = { a: KEY }
  const lines: string[] = []
  const log = mock.method(console, 'log', (...a: unknown[]) => { lines.push(a.join(' ')) })
  const err = mock.method(console, 'error', (...a: unknown[]) => { lines.push(a.join(' ')) })
  const relay = await startRelay({ dir: k, port: 0, spend: untouched, host: '127.0.0.1', keyOf: (id) => keys[id] ?? null })
  t.after(async () => { await relay.close(); server.closeAllConnections(); server.close(); log.mock.restore(); err.mock.restore() })
  const open = (o: { method?: string; path?: string; token?: string | null; headers?: OutgoingHttpHeaders } = {}) => request({
    port: relay.port, host: '127.0.0.1', agent: false, method: o.method ?? 'POST', path: o.path ?? '/v1/chat/completions',
    headers: { 'content-type': 'application/json', ...(o.token === null ? {} : { authorization: `Bearer ${o.token ?? token}` }), ...o.headers },
  })
  const call = async (o: Parameters<typeof open>[0] & { body?: string | Buffer } = {}) => {
    const req = open(o)
    req.end(o.method && o.method !== 'POST' ? undefined : o.body ?? JSON.stringify({ model: 'a:8b', messages: [] }))
    const [res] = await once(req, 'response') as [IncomingMessage]
    const chunks: Buffer[] = []
    for await (const c of res) chunks.push(c as Buffer)
    return { status: res.statusCode!, headers: res.headers, text: Buffer.concat(chunks).toString() }
  }
  return { k, at, got, lines, keys, token, relay, server, model, open, call }
}
const until = async (what: () => boolean) => { for (let i = 0; i < 300 && !what(); i++) await sleep(10); assert.ok(what(), 'waited too long') }

test('forwards a stream unchanged, with the key added and the creature token removed', async (t) => {
  let go = () => {}
  const w = await world(t, (_q, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'set-cookie': 'a=b', 'x-server': 'box', server: 'llama' })
    res.write('data: {"n":1}\n\n')
    go = () => res.end('data: naïve 🐦\n\ndata: [DONE]\n\n')
  })
  const req = w.open({ headers: { accept: 'text/event-stream', cookie: 'c=d', 'x-forwarded-for': '10.90.2.7', forwarded: 'for=x', 'content-type': 'application/json; charset=utf-7', 'user-agent': 'pi', 'x-api-key': 'mine' } })
  req.end(JSON.stringify({ model: 'a:8b', stream: true, messages: [{ role: 'user', content: 'naïve 🐦' }] }))
  const [res] = await once(req, 'response') as [IncomingMessage]
  const [first] = await once(res, 'data') as [Buffer]
  assert.equal(first.toString(), 'data: {"n":1}\n\n', 'the first part arrives while the server still thinks')
  go()
  let rest = ''
  for await (const c of res) rest += (c as Buffer).toString()
  assert.equal(rest, 'data: naïve 🐦\n\ndata: [DONE]\n\n')
  assert.equal(res.statusCode, 200)
  assert.deepEqual(Object.keys(res.headers).sort(), ['connection', 'content-type', 'date', 'transfer-encoding'])
  assert.equal(res.headers['content-type'], 'text/event-stream')
  const g = w.got[0]!
  assert.equal(`${g.method} ${g.url}`, 'POST /v1/chat/completions')
  assert.deepEqual(JSON.parse(g.body), { model: 'a:8b', stream: true, messages: [{ role: 'user', content: 'naïve 🐦' }] })
  const { 'content-length': _n, ...sent } = g.headers
  assert.deepEqual(sent, { host: w.at, connection: 'close', 'content-type': 'application/json', accept: 'text/event-stream', 'accept-encoding': 'identity', authorization: `Bearer ${KEY}` })
  assert.ok(!JSON.stringify(g).includes(w.token))
})

test('a server without a key gets none, and not the token either', async (t) => {
  const w = await world(t)
  delete w.keys.a
  assert.equal((await w.call()).status, 200)
  assert.equal(w.got[0]!.headers.authorization, undefined)
})

test('no token or a wrong one: 401', async (t) => {
  const w = await world(t)
  for (const token of [null, 'nope', `${w.token}x`]) assert.equal((await w.call({ token })).status, 401)
  assert.equal((await w.call({ token: null, headers: { authorization: `Basic ${w.token}` } })).status, 401)
  const { token, end } = tempToken(w.k, 'a')
  assert.equal((await w.call({ token })).status, 200)
  end()
  assert.equal((await w.call({ token })).status, 401)
  assert.equal(w.got.length, 1)
})

test('a model the creature was not given: 403; its deep model is allowed', async (t) => {
  const w = await world(t, undefined, { deepId: 'a:70b' })
  w.model('b')
  const ask = async (body: string) => (await w.call({ body })).status
  assert.equal(await ask('{"model":"a:70b"}'), 200)
  for (const m of ['"b:8b"', '"A:8b"', '["a:8b"]', 'null']) assert.equal(await ask(`{"model":${m}}`), 403, m)
  assert.equal(await ask('{}'), 403)
  assert.equal(w.got.length, 1)
  // servers differ in which of two names they take, and some do not tell capitals apart: only one goes out
  assert.equal(await ask('{"model":"b:8b","Model":"b:8b","MODEL":"b:8b","model":"a:8b"}'), 200)
  assert.equal(w.got[1]!.body, '{"model":"a:8b"}')
  for (const b of ['', '{', '[]', '"a:8b"', 'null']) assert.equal(await ask(b), 400, b)
  assert.equal(w.got.length, 2)
})

test('a creature on Claude has nothing here: 403', async (t) => {
  const w = await world(t)
  w.model('c', { provider: 'claude', baseUrl: null, modelId: 'opus' })
  assign(w.k, 2, 'c')
  assert.equal((await w.call({ body: '{"model":"opus"}' })).status, 403)
})

test('only POST /v1/chat/completions exists; anything else is 404', async (t) => {
  const w = await world(t)
  for (const [method, path] of [['GET', '/v1/chat/completions'], ['PUT', '/v1/chat/completions'], ['GET', '/v1/models'], ['POST', '/v1/embeddings'], ['POST', '/'], ['POST', '/v1/chat/completions/'],
    ['POST', '/v1/chat/completions/../../api/delete'], ['POST', '//v1/chat/completions'], ['DELETE', '/api/delete']] as const) assert.equal((await w.call({ method, path })).status, 404, `${method} ${path}`)
  assert.equal(w.got.length, 0)
})

test('only fields that cannot choose another model or keep the call go on', async (t) => {
  const w = await world(t)
  const kept = { model: 'a:8b', messages: [{ role: 'user', content: 'é' }], tools: [], tool_choice: 'auto', parallel_tool_calls: true, stream: true, stream_options: { include_usage: true }, max_tokens: 1, max_completion_tokens: 2,
    temperature: 0, top_p: 1, top_k: 1, min_p: 0, presence_penalty: 0, frequency_penalty: 0, repetition_penalty: 1, seed: 1, stop: ['x'], response_format: { type: 'text' }, reasoning: {}, reasoning_effort: 'low', chat_template_kwargs: {}, user: 'u' }
  const dropped = { models: ['b'], fallbacks: ['b'], route: 'fallback', provider: {}, preset: 'p', plugins: [], Model: 'b', extra_body: { model: 'b' }, 'constructor': 1 }
  assert.equal((await w.call({ body: JSON.stringify({ ...dropped, ...kept, n: 5, store: true }) })).status, 200)
  assert.deepEqual(JSON.parse(w.got[0]!.body), { ...kept, n: 1, store: false })
  await w.call({ body: '{"model":"a:8b"}' })
  assert.equal(w.got[1]!.body, '{"model":"a:8b"}', 'neither is added when it was not there')
})

test('the server reads JSON, whatever the creature called it', async (t) => {
  const w = await world(t)
  await w.call({ headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: '{"model":"a:8b","user":"&model=b&"}' })
  assert.equal(w.got[0]!.headers['content-type'], 'application/json')
})

test('a creature has at most 8 calls open; others are not held up', async (t) => {
  const waiting: ServerResponse[] = []
  const w = await world(t, (_q, res) => { waiting.push(res) })
  const open = Array.from({ length: 8 }, () => { const r = w.open(); r.on('error', () => {}); r.end('{"model":"a:8b"}'); return r })
  await until(() => waiting.length === 8)
  const ninth = await w.call()
  assert.equal(ninth.status, 429)
  assert.match(ninth.text, /up to 8/)
  assert.doesNotMatch(ninth.text, FORBIDDEN)
  const other = w.call({ token: assign(w.k, 3, 'a').token })
  await until(() => waiting.length === 9)
  waiting[8]!.end('{}')
  assert.equal((await other).status, 200)
  open[0]!.destroy()
  await until(() => waiting[0]!.destroyed)
  const next = w.call()
  await until(() => waiting.length === 10)
  waiting[9]!.end('{}')
  assert.equal((await next).status, 200, 'one that ended makes room')
})

test('calls sent in one go on one connection all end when the client leaves', async (t) => {
  const waiting: ServerResponse[] = []
  let hold = true
  const w = await world(t, (_q, res) => { if (hold) waiting.push(res); else res.end('{}') })
  // a creature of its own: calls an earlier test left open may still be logged now
  const { token } = assign(w.k, 7, 'a')
  const ended = () => w.lines.filter((l) => l.startsWith('creature 7:')).length
  const body = '{"model":"a:8b"}'
  const s = connect(w.relay.port, '127.0.0.1')
  s.write(`POST /v1/chat/completions HTTP/1.1\r\nhost: x\r\nauthorization: Bearer ${token}\r\ncontent-length: ${body.length}\r\n\r\n${body}`.repeat(8))
  await until(() => waiting.length === 8)
  s.destroy()
  await until(() => waiting.every((r) => r.destroyed))
  await until(() => ended() === 5) // more than five a minute are only counted
  hold = false
  assert.deepEqual((await Promise.all(Array.from({ length: 8 }, () => w.call({ token })))).map((r) => r.status), Array(8).fill(200))
  await until(() => ended() === 13)
  await sleep(20)
  assert.equal(ended(), 13, 'each call ends once')
})

test('a kept connection gathers no listeners, and is probed so a client that vanished is found out', async (t) => {
  const sockets = new Set<Socket>()
  let probed = 0
  const w = await world(t)
  const spy = (m: unknown) => {
    const { socket, server } = m as { socket: Socket; server: { keepAlive?: boolean; address(): AddressInfo } }
    if (server.address().port === w.relay.port) { sockets.add(socket); if (server.keepAlive) probed++ }
  }
  channel('http.server.request.start').subscribe(spy)
  t.after(() => channel('http.server.request.start').unsubscribe(spy))
  const agent = new Agent({ keepAlive: true, maxSockets: 1 })
  t.after(() => agent.destroy())
  const counts: number[] = []
  for (let i = 0; i < 20; i++) {
    const req = request({ port: w.relay.port, host: '127.0.0.1', agent, method: 'POST', path: '/v1/chat/completions', headers: { authorization: `Bearer ${w.token}` } })
    req.end('{"model":"a:8b"}')
    const [res] = await once(req, 'response') as [IncomingMessage]
    assert.equal(res.statusCode, 200)
    await once(res.resume(), 'end')
    await sleep(2)
    counts.push([...sockets][0]!.listenerCount('close'))
  }
  assert.equal(sockets.size, 1)
  assert.equal(counts.at(-1), counts[0])
  assert.equal(probed, 20)
})

test('a creature that sends slowly holds up only itself, and leaving frees its turn', async (t) => {
  const w = await world(t)
  const slow = w.open({ headers: { 'content-length': 1000 } })
  slow.on('error', () => {})
  slow.write('{"model":')
  await sleep(30)
  let mine = false
  const second = w.call().then((r) => { mine = true; return r })
  assert.equal((await w.call({ token: assign(w.k, 3, 'a').token })).status, 200)
  await sleep(50)
  assert.equal(mine, false, 'its own next one waits its turn')
  slow.destroy()
  assert.equal((await second).status, 200)
})

test('a body that would grow or fall apart into too much is refused', async (t) => {
  const w = await world(t)
  const list = (item: string, n: number) => `{"model":"a:8b","messages":[${Array(n).fill(item).join(',')}]}`
  assert.equal((await w.call({ body: list('1e20', 1_600_000) })).status, 413)
  assert.equal((await w.call({ body: `{"model":"a:8b",${Array.from({ length: 700_000 }, (_, i) => `"${i}":1`).join(',')}}` })).status, 413)
  assert.equal((await w.call({ body: `{"model":"a:8b","messages":${'['.repeat(8_000_000)}` })).status, 413)
  // few values, but each bad byte becomes three
  assert.equal((await w.call({ body: Buffer.concat([Buffer.from('{"model":"a:8b","user":"'), Buffer.alloc(4_000_000, 0xff), Buffer.from('"}')]) })).status, 413)
  assert.equal(w.got.length, 0)
  // what looks like many values inside a text is one
  assert.equal((await w.call({ body: JSON.stringify({ model: 'a:8b', messages: [{ role: 'user', content: '[{,"\\'.repeat(300_000) }] }) })).status, 200)
})

test('more than 8 MB is refused, and just under it goes through', async (t) => {
  const w = await world(t)
  const body = (n: number) => { const head = '{"model":"a:8b","user":"'; return Buffer.concat([Buffer.from(head), Buffer.alloc(n - head.length - 2, 120), Buffer.from('"}')]) }
  assert.equal((await w.call({ body: body(8 * 1024 * 1024) })).status, 200)
  assert.equal((await w.call({ body: body(8 * 1024 * 1024 + 1) })).status, 413)
  assert.equal(w.got.length, 1)
})

test('a redirect from the server is not followed', async (t) => {
  const w = await world(t, (_q, res) => { res.writeHead(307, { location: `http://${w.at}/elsewhere` }); res.end(`moved to http://${w.at}/elsewhere`) })
  const r = await w.call()
  assert.equal(r.status, 502)
  assert.equal(r.headers.location, undefined)
  assert.ok(!r.text.includes(w.at))
  assert.equal(w.got.length, 1)
})

test('a server silent for five minutes is not cut off', async (t) => {
  let answer = () => {}
  const w = await world(t, (_q, res) => { answer = () => res.end('at last') })
  // the call to the server, as node makes it: a timeout inside node does not go through the timers mocked here
  const outgoing: ClientRequest[] = []
  const spy = (m: unknown) => { outgoing.push((m as { request: ClientRequest }).request) }
  channel('http.client.request.start').subscribe(spy)
  t.after(() => channel('http.client.request.start').unsubscribe(spy))
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() })
  t.after(() => mock.timers.reset())
  const reply = w.call()
  while (!w.got.length) await new Promise((r) => setImmediate(r))
  mock.timers.tick(6 * 60_000)
  const call = outgoing.find((r) => r.getHeader('authorization') === `Bearer ${KEY}`)
  assert.ok(call, 'the call to the server was looked at')
  assert.ok(!(call as { timeout?: number }).timeout && !call.socket!.timeout, 'node has no timeout on it')
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r))
  answer()
  const r = await reply
  assert.deepEqual([r.status, r.text], [200, 'at last'])
})

test('a server that cannot be reached: 502 with a plain message', async (t) => {
  const w = await world(t)
  w.server.close()
  const r = await w.call()
  assert.equal(r.status, 502)
  assert.equal(JSON.parse(r.text).error.message, 'your model cannot be reached right now')
})

test('a server that breaks off in the middle is not passed on as a whole answer', async (t) => {
  const w = await world(t, (_q, res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('data: half'); setTimeout(() => res.destroy(), 50) })
  await assert.rejects(w.call(), /aborted|ECONNRESET/)
  assert.equal((await w.call({ path: '/x' })).status, 404, 'and the relay goes on')
})

test('an answer that makes no sense, or an error broken off, still gets the creature an answer', async (t) => {
  let raw = ''
  const w = await world(t, (_q, res) => { res.socket!.end(raw) })
  for (const [line, status] of [['HTTP/1.1 101 Switching Protocols\r\nupgrade: x\r\nconnection: upgrade\r\n\r\n', 502], ['HTTP/1.1 099 Odd\r\ncontent-length: 0\r\n\r\n', 502], ['SSH-2.0-OpenSSH\r\n', 502],
    ['HTTP/1.1 500 No\r\ncontent-length: 900\r\n\r\nout of memory', 500]] as const) {
    raw = line
    const r = await w.call()
    assert.equal(r.status, status, line)
    if (status === 500) assert.equal(r.text, 'out of memory')
  }
})

test('the client leaving cancels the call to the server', async (t) => {
  for (const when of ['before an answer', 'in the middle'] as const) {
    let gone = false
    const w = await world(t, (_q, res) => {
      res.on('close', () => { gone = true })
      if (when === 'in the middle') { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('data: 1\n\n') }
    })
    const req = w.open()
    req.on('error', () => {})
    req.end('{"model":"a:8b"}')
    if (when === 'in the middle') await once((await once(req, 'response') as [IncomingMessage])[0].on('error', () => {}), 'data')
    else await until(() => w.got.length === 1)
    assert.equal(gone, false)
    req.destroy()
    await until(() => gone)
  }
})

test('the server\'s own error is passed on, cut, without the key or its address', async (t) => {
  let body = '', status = 429
  const w = await world(t, (_q, res) => { res.writeHead(status, { 'content-type': 'application/json', 'retry-after': '7', 'x-box': 'y' }); res.end(body) })
  const port = w.at.split(':')[1]
  body = JSON.stringify({ error: { message: `slow down: ${KEY} at http://${w.at}/v1 (dial tcp ${w.at}), 127.0.0.1, http:\\/\\/${w.at}` } })
  const r = await w.call()
  assert.equal(r.status, 429)
  assert.equal(r.headers['retry-after'], '7')
  assert.equal(r.headers['content-type'], 'application/json')
  assert.equal(r.headers['x-box'], undefined)
  assert.match(JSON.parse(r.text).error.message, /^slow down: /)
  for (const s of [KEY, '127.0.0.1', port!]) assert.ok(!r.text.includes(s), `${s} in ${r.text}`)
  // the key lies across the place where it is cut
  status = 500; body = 'x'.repeat(1990) + KEY + 'y'.repeat(200_000)
  const long = await w.call()
  assert.equal(long.status, 500)
  assert.equal(long.text.length, 2000)
  assert.ok(!long.text.includes('sk-'))
})

test('a server that refuses the key is not quoted', async (t) => {
  let status = 401
  const w = await world(t, (_q, res) => { res.writeHead(status, { 'content-type': 'text/html' }); res.end('Incorrect key: sk-very***9876, account Smith') })
  for (status of [401, 403]) {
    const r = await w.call()
    assert.equal(r.status, status)
    assert.equal(JSON.parse(r.text).error.message, 'your model did not accept this call')
  }
})

test('a key with marks in it is found however the server writes it', async (t) => {
  let body = ''
  const w = await world(t, (_q, res) => { res.writeHead(500); res.end(body) })
  w.keys.a = 'k&"/\\<9'
  body = ['k&"/\\<9', JSON.stringify('k&"/\\<9'), 'k\\u0026\\"\\/\\\\\\u003C9', 'k\\u0026\\"/\\\\\\u003c9'].join(' | ')
  assert.equal((await w.call()).text, '… | "…" | … | …')
})

test('an address given by name is replaced by name and by number', async (t) => {
  const w = await world(t, (_q, res) => { res.writeHead(500); res.end(`LocalHost:${w.at.split(':')[1]} refused, 127.0.0.1 too; localhostage is a word`) })
  w.model('a', { baseUrl: normalUrl(w.at.replace('127.0.0.1', 'localhost')) })
  const r = await w.call()
  assert.equal(r.text, 'the model server refused, the model server too; localhostage is a word')
})

test('no reply of ours holds a forbidden word, an address or a key', async (t) => {
  const w = await world(t, (_q, res, body) => {
    if (body.includes('redirect')) { res.writeHead(302, { location: `http://${w.at}/x` }); return res.end() }
    res.destroy()
  })
  const all = [
    await w.call({ token: null }), await w.call({ path: '/x' }), await w.call({ body: '{"model":"b"}' }), await w.call({ body: '{' }),
    await w.call({ body: Buffer.alloc(9 * 1024 * 1024, 32) }), await w.call({ body: '{"model":"a:8b","user":"redirect"}' }), await w.call(),
  ]
  w.keys.a = `${KEY}\nx-bad: 1` // node refuses such a header
  all.push(await w.call())
  assert.deepEqual(all.map((r) => r.status), [401, 404, 403, 400, 413, 502, 502, 502])
  for (const r of all) {
    const text = JSON.stringify([r.headers, r.text])
    assert.doesNotMatch(text, FORBIDDEN)
    for (const s of [KEY, w.at, '127.0.0.1', w.token]) assert.ok(!text.includes(s), text)
    assert.equal(typeof JSON.parse(r.text).error.message, 'string', 'in the shape a client of such a server reads')
  }
})

test('the log holds the creature, the status and how long it took, and nothing else', async (t) => {
  const w = await world(t)
  await w.call(); await w.call({ body: '{"model":"other"}' })
  const { token } = tempToken(w.k, 'a')
  await w.call({ token })
  w.server.close(); w.server.closeAllConnections()
  await w.call()
  await until(() => w.lines.length >= 4)
  assert.deepEqual(w.lines.map((l) => l.replace(/\d+ ms$/, 'N ms')), ['creature 2: 200 in N ms', 'creature 2: 403 in N ms', 'test: 200 in N ms', 'creature 2: 502 in N ms'])
})

test('a changed assignment applies to the next call without a restart', async (t) => {
  const w = await world(t)
  w.model('b')
  w.keys.b = 'sk-b'
  assert.equal((await w.call()).status, 200)
  assign(w.k, 2, 'b')
  putGiven(w.k, 2, { ...givenTo(w.k, 2)!, before: undefined }) // its wake with the earlier one is over
  assert.equal((await w.call()).status, 403)
  assert.equal((await w.call({ body: '{"model":"b:8b"}' })).status, 200)
  assert.equal(w.got[1]!.headers.authorization, 'Bearer sk-b')
})

test('a new key never goes to the old address, however long a creature takes to send its call', async (t) => {
  const w = await world(t)
  const old: (string | undefined)[] = []
  const other = createServer((req, res) => { old.push(req.headers.authorization); req.resume(); req.on('end', () => res.end('{}')) })
  await once(other.listen(0, '127.0.0.1'), 'listening')
  const relay = await startRelay({ dir: w.k, port: 0, spend: untouched, host: '127.0.0.1', keyOf: keyReader(w.k) })
  t.after(async () => { await relay.close(); other.closeAllConnections(); other.close() })
  const m = addModel(w.k, { name: 'M', provider: 'local', modelId: 'm:1', baseUrl: `127.0.0.1:${(other.address() as AddressInfo).port}`, key: 'the-first-key-1234' })
  const { token } = assign(w.k, 5, m.id)
  const req = request({ port: relay.port, host: '127.0.0.1', agent: false, method: 'POST', path: '/v1/chat/completions', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` } })
  const body = JSON.stringify({ model: 'm:1', messages: [] })
  req.write(body.slice(0, 10))
  await sleep(100)
  changeModel(w.k, m.id, { baseUrl: w.at, key: 'the-second-key-5678' })
  req.end(body.slice(10))
  const [res] = await once(req, 'response') as [IncomingMessage]
  res.resume()
  assert.equal(res.statusCode, 200)
  assert.deepEqual(old, [], 'the old server hears nothing')
  assert.equal(w.got.at(-1)!.headers.authorization, 'Bearer the-second-key-5678')
})

test('a token taken away while the call is still being sent is not good any more', async (t) => {
  const w = await world(t)
  const req = w.open()
  req.write('{"model":')
  await sleep(100)
  putGiven(w.k, 2, null)
  req.end('"a:8b"}')
  const [res] = await once(req, 'response') as [IncomingMessage]
  res.resume()
  assert.equal(res.statusCode, 401)
  assert.equal(w.got.length, 0)
})

test('the earlier models answer until they are cleared, also when the creature is on Claude now', async (t) => {
  const w = await world(t)
  w.model('b')
  const status = async (id: string) => (await w.call({ body: JSON.stringify({ model: `${id}:8b`, messages: [] }) })).status
  assign(w.k, 2, 'b')
  assert.deepEqual([await status('a'), await status('b')], [200, 200])
  assign(w.k, 2, 'claude')
  assert.deepEqual([await status('a'), await status('b')], [200, 200], 'its wake may have either')
  putGiven(w.k, 2, { ...givenTo(w.k, 2)!, before: undefined })
  assert.equal(await status('a'), 401)
})

for (const [who, mb] of [['a test', 4], ['a creature', 64]] as const) test(`an answer to ${who} ends at ${mb} MB, on both sides, and the log says so`, async (t) => {
  let sent = 0
  let left = false
  const piece = Buffer.alloc(1024 * 1024, 'x')
  const w = await world(t, (_q, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.on('close', () => { left = true })
    const more = () => { while (!res.destroyed) { sent += piece.length; if (!res.write(piece)) return void res.once('drain', more) } }
    more()
  })
  const test = tempToken(w.k, 'a').token
  const token = who === 'a test' ? test : w.token
  const req = w.open({ token })
  req.end(JSON.stringify({ model: 'a:8b', messages: [] }))
  const [res] = await once(req, 'response') as [IncomingMessage]
  let got = 0
  await assert.rejects(async () => { for await (const c of res) got += (c as Buffer).length }, /aborted|terminated|ECONNRESET/)
  await until(() => left)
  assert.ok(got <= mb * 1024 * 1024 && got > (mb - 2) * 1024 * 1024, String(got))
  assert.ok(sent < (mb + 24) * 1024 * 1024, String(sent))
  assert.match(w.lines.join('\n'), new RegExp(`^${who === 'a test' ? 'test' : 'creature 2'}: its answer was longer than ${mb} MB and was ended$`, 'm'))
  // a test that asks again hears why; a creature may just go on
  w.server.removeAllListeners('request')
  w.server.on('request', (q: IncomingMessage, r: ServerResponse) => { q.resume(); r.end('{}') })
  assert.equal((await w.call({ token })).status, who === 'a test' ? 413 : 200)
})

test('each thing the relay says of itself is known where a wake\'s end is told', () => {
  const why = ([says, status]: [keyof typeof SAYS, number]) => whyEnded({ reason: 'error', detail: `${status}: {"error":{"message":"${SAYS[says]}"}}` })
  const all = ([['away', 502], ['strange', 502], ['token', 401], ['other', 403], ['open', 429], ['plan', 503]] as [keyof typeof SAYS, number][]).map(why)
  assert.ok(all.every((x) => x !== null) && new Set(all).size === Object.keys(SAYS).length, String(all))
})

test('a model that is to answer with little chance: every call says so, whatever it said itself', async (t) => {
  const w = await world(t, (_q, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}') }, { calm: true })
  await w.call({ body: JSON.stringify({ model: 'a:8b', messages: [], temperature: 1.3, seed: 99, top_p: 0.9 }) })
  await w.call()
  assert.deepEqual(w.got.map((g) => { const b = JSON.parse(g.body); return [b.temperature, b.seed, b.top_p] }), [[0, 7, 0.9], [0, 7, undefined]])
  // one that is not: as it was
  w.model('a')
  await w.call({ body: JSON.stringify({ model: 'a:8b', messages: [], temperature: 1.3 }) })
  assert.deepEqual([JSON.parse(w.got[2]!.body).temperature, 'seed' in JSON.parse(w.got[2]!.body)], [1.3, false])
})
