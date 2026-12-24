import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer, type IncomingMessage } from 'node:http'
import { readFileSync, writeFileSync } from 'node:fs'
import { connect, type AddressInfo } from 'node:net'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { startFakeProvider, type Reply } from '../../engine/test/fixtures/fake-providers.mjs'
import { assign, BASE, keyReader, saveModel, setLab, sizesOf, tempToken, readDesk, readModels, nanoLimit, putGiven } from '../src/models.ts'
import { setLabLimit } from '../src/lab.ts'
import { cost, FLOOR, most, sizes, usd } from '../src/money.ts'
import { THEIRS } from '../src/formats.ts'
import { LAST_WAKE_MS, PAID, startRelay } from '../src/relay.ts'
import { openSpend } from '../src/spend.ts'
import { plainNo } from '../src/till.ts'
import { FORBIDDEN, KEY, NOON, PRICE, tillWorld, until } from './fixtures/till.ts'

const MINUTE = 60_000, HOUR = 60 * MINUTE
/** What is held for a last wake with this price and 64,000 tokens of memory. */
const HOLD = usd(sizes(PRICE, 64_000).hold)
const usage = (prompt: number, output: number, more: object = {}) => ({ prompt_tokens: prompt, completion_tokens: output, total_tokens: prompt + output, ...more })
const hi = (u: object | null = usage(1000, 100)): Reply => ({ text: 'Hi', usage: u })
const paid = (prompt: number, output: number) => cost(PRICE, { prompt, cached: 0, write: 0, output })
/** What a first call sets aside. */
const whole = (bytes: number, cap = 16_000) => most(PRICE, bytes + 2000, cap)
/** Up to n, the same on every run. */
let seed = 7
const upTo = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % (n + 1) }

/** The tokens of a body as an honest provider counts them: 1 for each 1 to 5 bytes, the same text always the same, and some of its own. */
function honest(body: any): number {
  const of = (v: unknown) => { const s = JSON.stringify(v), n = Buffer.byteLength(s); let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.ceil(n * (0.2 + (Math.abs(h) % 80) / 100)) + 3 }
  return 700 + of([body.tools, body.response_format]) + body.messages.reduce((n: number, m: unknown) => n + of(m), 0)
}
for (const [how, breaks] of [['every answer comes', false], ['a third of the answers break in some way', true]] as const)
  test(`8 creatures with 40 calls each at once, each in a talk that grows, and ${how}: what the fake billed never passes the day, and the relay counts at least that`, async (t) => {
    const sizes: number[] = []
    const reply = (r: { bytes: number; body: any }): Reply => {
      const p = honest(r.body), o = upTo(1) ? r.body.max_tokens : upTo(r.body.max_tokens)
      sizes.push(r.bytes)
      const bill = { prompt: p, cached: 0, write: upTo(p), output: o }
      const good: Reply = { text: 'Hi', bill, usage: usage(p, o, { prompt_tokens_details: { cache_write_tokens: bill.write } }), hangMs: upTo(8) }
      const bad: Reply[] = [{ ...good, usage: null }, { ...good, cutAfter: 1 }, { ...good, end: 'error' }, { status: 500, bill }, { status: 408, bill }]
      return breaks && upTo(2) === 0 ? bad[upTo(bad.length - 1)]! : good
    }
    const w = await tillWorld(t, Array(320).fill(reply), { money: { day: 5, week: 6 } })
    const words = Array.from({ length: 8 }, (_, i) => w.give(i + 2))
    const seen = new Map<string, number>()
    const tools = () => [{ type: 'function', function: { name: 'f', description: 'd', parameters: { type: 'object', properties: { cache_control: { type: 'string', description: 'c'.repeat(upTo(1) * upTo(60_000)) } } } } }]
    const talk = (n: number) => ({ role: 'user', content: 'q'.repeat(upTo(n)) })
    const call = async (word: string, body: object) => {
      const r = await w.call(body, word).catch(() => null)
      const k = r === null ? 'broken off' : r.says ?? String(r.status)
      seen.set(k, (seen.get(k) ?? 0) + 1)
      if (k === PAID.broken) w.time.mono += 10 * MINUTE
    }
    await Promise.all(words.map(async (word) => {
      const messages: object[] = [{ role: 'system', content: 's'.repeat(upTo(9000)) }]
      for (let i = 0; i < 5; i++) {
        messages.push(talk(6000))
        await call(word, { messages, tools: tools() })
        messages.push({ role: 'assistant', content: 'Hi', reasoning_details: [{ type: 'reasoning.text', text: 't'.repeat(upTo(3000)) }] })
        // seven that go on from there, some of them with other tools
        await Promise.all(Array.from({ length: 7 }, () => call(word, { messages: [...messages, talk(3000)], tools: tools() })))
      }
    }))
    await until(() => w.openNow() === 0)
    assert.ok(w.fake.billed() <= 5, `billed ${w.fake.billed()}`)
    assert.ok(usd(w.day()) >= w.fake.billed() - 1e-9 && w.day() <= nanoLimit(5), `counted ${usd(w.day())} of ${w.fake.billed()}`)
    assert.doesNotMatch(w.lines.join('\n'), /more than was set aside/)
    assert.ok(w.fake.billed() > (breaks ? 1 : 3.5), `the money was used: ${w.fake.billed()}`)
    assert.ok(seen.get(PAID.day)! > 0 && seen.get('200')! > 10, JSON.stringify([...seen]))
    assert.ok(Math.max(...sizes) > 3 * Math.min(...sizes), 'they grew')
  })

test('calls made with curl and the creature\'s own word, around its engine, are counted', async (t) => {
  const w = await tillWorld(t, [hi(), hi()])
  await promisify(execFile)('curl', ['-s', '-H', `authorization: Bearer ${w.token}`, '-d', '{"model":"z/plain","messages":[{"role":"user","content":"hi"}]}', `http://127.0.0.1:${w.relay.port}/v1/chat/completions`])
  assert.equal(w.day(2), paid(1000, 100), 'also in one piece')
  await w.call()
  assert.equal(w.day(2), 2 * paid(1000, 100))
  assert.equal(w.calls()[0]!.headers.authorization, `Bearer ${KEY}`)
})

test('the creature asks for 200,000 tokens of answer: the provider is asked for 16,000; near the end for less, never under 2,000', async (t) => {
  const w = await tillWorld(t, Array(40).fill(hi(usage(1000, 1000))), { money: { day: 0.2, week: 1 } })
  assert.equal((await w.call({ max_tokens: 200_000 })).status, 200)
  assert.equal(w.calls()[0]!.body.max_tokens, 16_000)
  let last
  for (let i = 0; i < 39 && last?.status !== 402; i++) last = await w.call({ max_tokens: 200_000, seed: i })
  assert.deepEqual([last!.status, last!.says], [402, PAID.day])
  const caps = w.calls().map((c) => c.body.max_tokens)
  assert.ok(caps.some((c) => c < 16_000) && caps.every((c) => c >= FLOOR && c <= 16_000), String(caps))
  assert.ok(w.day() <= nanoLimit(0.2))
})

test('no usage, a broken stream, a 500, an error inside a 200: the whole reserve counts. A 400 and a refused connection: nothing', async (t) => {
  for (const [name, reply, kept] of [
    ['no usage', hi(null), true], ['broken stream', { ...hi(), cutAfter: 1 }, true], ['500', { status: 500 }, true], ['408', { status: 408 }, true], ['503', { status: 503 }, true], ['error inside', { ...hi(), end: 'error' }, true],
    ['a redirect', { status: 302 }, true], ['400', { status: 400 }, false], ['401', { status: 401 }, false], ['429', { status: 429 }, false],
  ] as [string, Reply, boolean][]) {
    const w = await tillWorld(t, [reply])
    await w.call().catch(() => {})
    await until(() => w.openNow() === 0)
    assert.equal(w.day(), kept ? whole(w.calls()[0]!.bytes) : 0, name)
    assert.equal(w.spend.totals('m1').broken, w.day(), name)
  }
  const w = await tillWorld(t, [hi()])
  await w.call()
  const before = w.day()
  await w.fake.close()
  assert.equal((await w.call()).status, 502)
  assert.equal(w.day(), before, 'nothing was sent')
})

test('a server that took the call and says nothing may have done the work: the reserve counts', async (t) => {
  const w = await tillWorld(t, [])
  let bytes = 0
  const s = createServer((req, res) => {
    if (req.method === 'HEAD') return res.end()
    req.on('data', (c: Buffer) => { bytes += c.length }).on('end', () => res.destroy())
  })
  await once(s.listen(0, '127.0.0.1'), 'listening')
  t.after(() => { s.closeAllConnections(); s.close() })
  w.save({}, { provider: 'local', baseUrl: `http://127.0.0.1:${(s.address() as AddressInfo).port}/v1` })
  assert.equal((await w.call()).status, 502)
  assert.deepEqual([w.openNow(), w.day()], [0, whole(bytes)])
})

test('the provider\'s own cost counts, the maker\'s when it is higher; another server cannot say that it was free', async (t) => {
  const w = await tillWorld(t, [hi(usage(1000, 100, { cost: 0.0123 })), hi(usage(1000, 100, { cost: 0.01, cost_details: { upstream_inference_cost: 0.02 } })), hi(usage(1000, 100, { cost: '' }))])
  await w.call()
  assert.equal(w.day(), 12_300_000)
  await w.call()
  assert.equal(w.day(), 32_300_000)
  await w.call()
  assert.equal(w.day(), 32_300_000 + paid(1000, 100), 'what is no number is no cost')
  const half = await tillWorld(t, [{ ...hi(), end: 'error' }, hi({ cost: 0 })])
  await half.call()
  await half.call()
  assert.equal(half.day(), half.calls().reduce((n, c) => n + whole(c.bytes), 0), 'a cost without the count it is for is not believed')
  const free = await tillWorld(t, [])
  const other = await startFakeProvider('chat', [hi(usage(1000, 100, { cost: 0 }))])
  t.after(() => other.close())
  free.save({}, { provider: 'local', baseUrl: `${other.url}/v1` })
  assert.equal((await free.call()).status, 200)
  assert.equal(free.day(), paid(1000, 100), 'an own server with a price is counted as well')
  assert.equal(other.requests.find((r) => r.method === 'POST')!.body.provider, undefined)
})

test('the model for deep thinking is counted at its own price', async (t) => {
  const deep = { input: 4, cached: 0.2, write: 5, output: 20 }
  const w = await tillWorld(t, [hi()], { money: { deepPrice: deep }, entry: { deepId: 'z/deep' } })
  assert.equal((await w.call({ model: 'z/deep' })).status, 200)
  assert.equal(w.day(), cost(deep, { prompt: 1000, cached: 0, write: 0, output: 100 }))
  assert.deepEqual(w.calls()[0]!.body.provider.max_price, { prompt: 4, completion: 20, request: 0 })
})

test('the creature leaves early: the answer is read to its end, and its real cost counts', async (t) => {
  const w = await tillWorld(t, [{ ...hi(), hangMs: 300 }, { ...hi(), hangMs: 300 }])
  const a = w.start()
  await once(a.req, 'response')
  a.leave()
  await sleep(50)
  assert.equal(w.day(), whole(w.calls()[0]!.bytes), 'it still runs')
  await until(() => w.openNow() === 0)
  assert.equal(w.day(), paid(1000, 100))
  const b = w.start()
  await until(() => w.calls().length === 2)
  b.leave()
  await until(() => w.openNow() === 0)
  assert.equal(w.day(), 2 * paid(1000, 100), 'also when it left before a word came')
})

test('the log says that a call broke off only when it did, not when its client had all and left first', async (t) => {
  const w = await tillWorld(t, [])
  const piece = (v: object | string) => `data: ${typeof v === 'string' ? v : JSON.stringify(v)}\n\n`
  const word = piece({ choices: [{ delta: { content: 'Hi' } }] }), end = piece({ choices: [{ delta: {}, finish_reason: 'stop' }] }) + piece({ choices: [], usage: usage(1000, 100) }) + piece('[DONE]')
  let parts = [word + end, '']
  const s = createServer((req, res) => {
    if (req.method === 'HEAD') return res.end()
    req.resume().on('end', () => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(parts[0]); setTimeout(() => (parts[1] === 'break' ? res.destroy() : res.end(parts[1])), 200) })
  })
  await once(s.listen(0, '127.0.0.1'), 'listening')
  t.after(() => { s.closeAllConnections(); s.close() })
  w.save({}, { provider: 'local', baseUrl: `http://127.0.0.1:${(s.address() as AddressInfo).port}/v1` })
  const leave = async () => {
    const before = w.lines.length, c = w.start()
    const [res] = await once(c.req, 'response') as [IncomingMessage]
    res.on('error', () => {})
    await once(res, 'data')
    c.leave()
    await until(() => w.openNow() === 0 && w.lines.length > before)
    return w.lines.slice(before).join()
  }
  assert.match(await leave(), /^creature 2: 200 in \d+ ms$/)
  assert.equal(w.day(), paid(1000, 100))
  parts = [word, end]
  assert.match(await leave(), /^creature 2: broken off in \d+ ms$/, 'it left before the end, though the cost is known')
  assert.equal(w.day(), 2 * paid(1000, 100))
  parts = [word, 'break']
  assert.match(await leave(), /^creature 2: broken off in \d+ ms$/)
})

test('an answer that does not end is cut off two minutes after the creature left, and its reserve stays; until then it keeps its place', async (t) => {
  const w = await tillWorld(t, Array(8).fill({ ...hi(), hangMs: 1e8 }), { money: { day: 100, week: 100 } })
  mock.timers.enable({ apis: ['setTimeout'] })
  t.after(() => mock.timers.reset())
  const turn = async (what: () => boolean) => { for (const end = performance.now() + 5000; !what();) { if (performance.now() > end) throw new Error('waited too long'); await new Promise((r) => setImmediate(r)) } }
  const all = Array.from({ length: 8 }, () => w.start())
  await turn(() => w.calls().length === 8)
  for (const a of all) a.leave()
  for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r))
  assert.equal((await w.call()).status, 429)
  mock.timers.tick(119_000)
  for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r))
  assert.ok(w.openNow() > 0)
  mock.timers.tick(2_000)
  await turn(() => w.openNow() === 0)
  assert.equal(w.day(), w.calls().reduce((n, c) => n + whole(c.bytes), 0))
})

/** Lets things happen without a timer; under mocked ones too. */
const spin = async (what: () => boolean, ms = 5000) => { for (const end = performance.now() + ms; !what();) { if (performance.now() > end) return false; await new Promise((r) => setImmediate(r)) } return true }

test('a client that does not read its answer counts as gone after two minutes, also one that waits behind another on its connection: the answer is read to its end and settled', async (t) => {
  const long = { text: 'y'.repeat(6_000_000), usage: usage(1000, 100) }
  const w = await tillWorld(t, [...Array(9).fill(long), hi()], { money: { day: 1.4, week: 10 } })
  const text = JSON.stringify({ model: 'z/plain', stream: true, messages: [{ role: 'user', content: 'x' }] })
  const http = `POST /v1/chat/completions HTTP/1.1\r\nhost: x\r\nauthorization: Bearer ${w.token}\r\ncontent-length: ${text.length}\r\n\r\n${text}`
  mock.timers.enable({ apis: ['setTimeout'] })
  t.after(() => mock.timers.reset())
  // four that never read, and one connection with four calls on it
  const stalled = Array.from({ length: 5 }, () => { const c = connect(w.relay.port, '127.0.0.1'); c.on('error', () => {}); c.pause(); return c })
  for (const [i, c] of stalled.entries()) c.write(i === 4 ? http.repeat(4) : http)
  assert.ok(await spin(() => w.calls().length === 8))
  await spin(() => false, 700)
  assert.ok(w.openNow() > 0, 'they hold their money')
  mock.timers.tick(119_000)
  await spin(() => false, 100)
  assert.ok(w.openNow() > 0, 'it is not two minutes yet')
  mock.timers.tick(2_000)
  assert.ok(await spin(() => w.openNow() === 0), `settled: ${usd(w.openNow())} ${w.lines.join('|')}`)
  assert.equal(w.day(), 8 * paid(1000, 100), 'at what they cost')
  assert.equal(w.spend.totals('m1').broken, 0)
  mock.timers.reset()
  assert.equal((await w.call({}, w.give(3))).status, 200)
  for (const c of stalled) c.destroy()
})

test('an answer that nobody takes, as it waits behind one that does not come, is settled too', async (t) => {
  const w = await tillWorld(t, [{ ...hi(), hangMs: 1e8 }, { text: 'y'.repeat(300_000), usage: usage(1000, 100) }])
  const text = JSON.stringify({ model: 'z/plain', stream: true, messages: [] })
  mock.timers.enable({ apis: ['setTimeout'] })
  t.after(() => mock.timers.reset())
  const c = connect(w.relay.port, '127.0.0.1')
  c.on('error', () => {}).write(`POST /v1/chat/completions HTTP/1.1\r\nhost: x\r\nauthorization: Bearer ${w.token}\r\ncontent-length: ${text.length}\r\n\r\n${text}`.repeat(2))
  assert.ok(await spin(() => w.calls().length === 2))
  await spin(() => false, 300)
  const both = w.openNow()
  mock.timers.tick(121_000)
  assert.ok(await spin(() => w.openNow() < both), 'the second one')
  assert.equal(w.day() - w.openNow(), paid(1000, 100))
})

test('a client that reads slowly gets its whole answer', async (t) => {
  const w = await tillWorld(t, [{ text: 'y'.repeat(3_000_000), usage: usage(1000, 100) }])
  const a = w.start()
  const [res] = await once(a.req, 'response')
  let size = 0
  for await (const c of res) { size += c.length; if (size < 500_000) await sleep(5) }
  assert.ok(size > 3_000_000)
  assert.equal(w.day(), paid(1000, 100))
})

test('killed while a call runs, and started again: that reserve still counts', async (t) => {
  const w = await tillWorld(t, [{ ...hi(), hangMs: 60_000 }])
  const file = join(w.dir, 'other.db')
  const src = join(import.meta.dirname, '..', 'src')
  const script = join(w.dir, 'relay.mjs')
  writeFileSync(script, `import { startRelay } from ${JSON.stringify(join(src, 'relay.ts'))}
import { openSpend } from ${JSON.stringify(join(src, 'spend.ts'))}
const s = await startRelay({ dir: ${JSON.stringify(w.dir)}, port: 0, host: '127.0.0.1', keyOf: () => null, spend: openSpend(${JSON.stringify(file)}, { zone: () => ${JSON.stringify(NOON)} }), reach: () => ${JSON.stringify(`${w.fake.url}/v1`)} })
console.log(s.port)`)
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', script], { stdio: ['ignore', 'pipe', 'inherit'] })
  t.after(() => { child.kill('SIGKILL') })
  const port = Number(String((await once(child.stdout, 'data'))[0]))
  fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${w.token}` }, body: '{"model":"z/plain","messages":[]}' }).then((r) => r.text()).catch(() => {})
  await until(() => w.calls().length === 1)
  child.kill('SIGKILL')
  await once(child, 'exit')
  const again = openSpend(file, { zone: () => NOON })
  assert.equal(again.totals('m1').day, whole(w.calls()[0]!.bytes))
  again.close()
})

test('second call of a wake: the bound is near the first one\'s billed prompt; with another tool list it is the bytes', async (t) => {
  const w = await tillWorld(t, [hi(usage(5000, 100)), { ...hi(usage(5000, 100)), hangMs: 100 }, { ...hi(usage(5000, 100)), hangMs: 100 }])
  const long = { role: 'system', content: 'word '.repeat(6000) }
  const more = [{ role: 'assistant', content: 'yes' }, { role: 'user', content: 'on' }]
  await w.call({ messages: [long] })
  const before = w.day()
  const reserve = async (over: object) => { const n = w.calls().length; const c = w.call(over); await until(() => w.calls().length > n); const r = w.openNow(); await c; return r }
  const second = await reserve({ messages: [long, ...more] })
  assert.equal(second, most(PRICE, 5250 + 100 + 32, 16_000))
  assert.equal(await reserve({ messages: [long, ...more], tools: [{ type: 'function', function: { name: 'f' } }] }), whole(w.calls()[2]!.bytes + 54), '54: the same tool with an indent')
  assert.ok(before > 0)
})

test('8 calls at once that are 2 MB longer than the last one, by a name the comparison could skip, never pass the limit', async (t) => {
  const honest = (r: { bytes: number }): Reply => ({ ...hi(usage(Math.ceil(r.bytes / 4), 10)), hangMs: 100 })
  const big = 'word '.repeat(400_000)
  const tool = (o: object) => ({ tools: [{ type: 'function', function: { name: 'f', parameters: { type: 'object', properties: o } } }] })
  const shape = (o: object) => ({ response_format: { type: 'json_schema', json_schema: { name: 'x', schema: o } } })
  const said = (o: object) => ({ messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b', ...o }] })
  const call = { id: '1', type: 'function', function: { name: 'f', arguments: '{}' } }, thought = { type: 'reasoning.text', text: 'x' }
  for (const [what, small, large] of [
    ['a tool', tool({}), tool({ cache_control: { type: 'string', description: big } })], ['the shape of the answer', shape({}), shape({ cache_control: big })],
    ['a tool call', said({ tool_calls: [call] }), said({ tool_calls: [{ ...call, cache_control: big }] })], ['a thought', said({ reasoning_details: [thought] }), said({ reasoning_details: [{ ...thought, cache_control: big }] })],
  ] as const) {
    const w = await tillWorld(t, Array(9).fill(honest))
    assert.equal((await w.call(small)).status, 200)
    await Promise.all(Array.from({ length: 8 }, () => w.call(large)))
    assert.ok(w.fake.billed() <= 2 && w.day() <= nanoLimit(2), `${what}: billed ${w.fake.billed()}`)
  }
})

test('tools that cost many times their bytes, as the model is shown them with an indent, never pass the limit', async (t) => {
  // 4 spaces a level; 64 spaces are a token, and so are 4 bytes of anything else
  const spaced = (v: unknown) => (JSON.stringify(v, null, 4).match(/ +|[^ ]+/g) ?? []).reduce((n, x) => n + Math.ceil(x.length / (x[0] === ' ' ? 64 : 4)), 0)
  const w = await tillWorld(t, Array(16).fill((r: { body: any }) => ({ ...hi(usage(spaced(r.body.tools) + 100, 10)), hangMs: 100 })), { money: { day: 1.5 } })
  const tools = (deep: number, many: number) => { let v: unknown = Array(many).fill(1); for (let i = 0; i < deep; i++) v = [v]; return { tools: [{ type: 'function', function: { name: 'f', parameters: { enum: v } } }] } }
  const deep = await Promise.all(Array.from({ length: 8 }, () => w.call(tools(900, 1100))))
  assert.deepEqual([...new Set(deep.map((r) => `${r.status} ${r.says}`))], ['400 the tools, the tool calls or the response_format are nested too deep: up to 64 levels'])
  await Promise.all(Array.from({ length: 8 }, () => w.call(tools(55, 13_500))))
  assert.ok(w.fake.billed() <= 1.5, `billed ${w.fake.billed()}`)
  assert.doesNotMatch(w.lines.join('\n'), /more than was set aside/)
})

/** A model of which one host leaves out what the model thought, and bills for the rest, and every other one reads it. */
const thinker = (bodies: { body: any }[] = []) => (r: { body: any }): Reply => {
  bodies.push(r)
  const seen = bodies.length === 1 ? { ...r.body, messages: r.body.messages.map(({ reasoning_content: _, ...m }: any) => m) } : r.body
  return { ...hi(usage(Math.ceil(JSON.stringify(seen).length / 4), 10)), hangMs: 300 }
}

test('one host left out a part of the text and billed too little: of 8 calls at once only one trusts that', async (t) => {
  const w = await tillWorld(t, Array(9).fill(thinker()))
  const talk = [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b', reasoning_content: 'word '.repeat(130_000) }]
  await w.call({ messages: talk })
  await Promise.all(Array.from({ length: 8 }, () => w.call({ messages: [...talk, { role: 'user', content: 'c' }] })))
  assert.ok(w.fake.billed() <= 2, `billed ${w.fake.billed()}`)
  assert.ok(w.lines.filter((l) => l.includes('more than was set aside')).length <= 1, w.lines.join('\n'))
})

test('one open call of a creature is bound by its last one, others beside it by their bytes', async (t) => {
  const slow = { ...hi(usage(1000, 100)), hangMs: 1e8 }
  const w = await tillWorld(t, [hi(usage(1000, 100)), slow, slow, slow, { status: 400 }, slow, hi(usage(1000, 100)), slow])
  const messages = [{ role: 'user', content: 'x'.repeat(20_000) }]
  const low = most(PRICE, 1050 + 100, 16_000)
  /** What this call sets aside. */
  const reserve = async (go: () => unknown) => { const n = w.calls().length, was = w.openNow(); go(); await until(() => w.calls().length > n); return w.openNow() - was }
  const held: { leave(): void }[] = []
  const hold = (word?: string) => reserve(() => held.push(w.start({ messages }, word)))
  await w.call({ messages })
  assert.equal(await hold(), low)
  const bytes = whole(w.calls()[1]!.bytes)
  assert.equal(await hold(), bytes, 'beside it')
  assert.equal(await hold(w.give(3)), bytes, 'another creature has no last one')
  assert.equal((await w.call({ messages })).status, 400)
  assert.equal(await hold(), bytes, 'one beside it ended, not that one')
})

test('a refusal, and an answer, let the next call be bound by the last one; after an answer that broke off, whose cost nobody knows, it is the bytes for a day', async (t) => {
  const again = { ...hi(usage(1000, 100)), hangMs: 100 }
  const w = await tillWorld(t, [hi(usage(1000, 100)), { ...again, status: 400 }, again, again, { text: 'H', usage: null, hangMs: 100 }, again, again, again, again, again, again, { text: 'H', usage: null, hangMs: 100 }, again, again])
  const other = w.give(3), third = w.give(4)
  const messages = [{ role: 'user', content: 'x'.repeat(20_000) }]
  const reserve = async (word?: string) => { const n = w.calls().length; const c = w.call({ messages }, word); await until(() => w.calls().length > n); const r = w.openNow(); await c; await until(() => w.openNow() === 0); return r }
  await w.call({ messages })
  const low = most(PRICE, 1050 + 100, 16_000), bytes = whole(w.calls()[0]!.bytes)
  const got: number[] = []
  for (let i = 0; i < 3; i++) got.push(await reserve())
  const before = w.day()
  got.push(await reserve())
  assert.equal(w.day() - before, bytes, 'the one that broke off counts with its bytes too')
  got.push(await reserve(), await reserve())
  assert.deepEqual(got, [low, low, low, low, bytes, bytes])
  assert.deepEqual([await reserve(other), await reserve(other)], [bytes, low], 'another creature is not touched')
  w.time.mono += 23 * HOUR
  assert.equal(await reserve(), bytes)
  w.time.mono += HOUR
  assert.equal(await reserve(), low)
  assert.deepEqual([await reserve(third), await reserve(third), await reserve(third)], [bytes, bytes, low], 'a break of a call that was bound by its bytes changes nothing')
})

test('a bill that is too low and an answer that breaks off, in turn all day: what the fake billed never passes the limit', async (t) => {
  let n = 0
  const w = await tillWorld(t, Array(200).fill((r: { bytes: number; body: any }): Reply => {
    const all = Math.ceil(r.bytes / 4)
    return n++ % 2 ? { text: 'x', bill: { prompt: all, cached: 0, write: 0, output: r.body.max_tokens }, usage: usage(all, 10), cutAfter: 1 } : hi(usage(200, 10))
  }), { money: { day: 5 } })
  const messages = [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b', reasoning_content: 'word '.repeat(60_000) }]
  for (let i = 0; i < 120; i++) {
    const r = await w.call({ messages }).catch(() => null)
    await until(() => w.openNow() === 0)
    if (r?.status === 402) break
  }
  assert.ok(w.calls().length > 4)
  assert.ok(w.fake.billed() <= 5 && usd(w.day()) >= w.fake.billed(), `billed ${w.fake.billed()}, counted ${usd(w.day())}`)
})

test('after an answer that was cut off two minutes after the creature left, the next call is bound by its bytes', async (t) => {
  const w = await tillWorld(t, [hi(usage(1000, 100)), { ...hi(), hangMs: 1e8 }, { ...hi(), hangMs: 1e8 }])
  const messages = [{ role: 'user', content: 'x'.repeat(20_000) }]
  await w.call({ messages })
  mock.timers.enable({ apis: ['setTimeout'] })
  t.after(() => mock.timers.reset())
  const turn = async (what: () => boolean) => { for (const end = performance.now() + 5000; !what();) { if (performance.now() > end) throw new Error('waited too long'); await new Promise((r) => setImmediate(r)) } }
  const c = w.start({ messages })
  await turn(() => w.calls().length === 2)
  assert.equal(w.openNow(), most(PRICE, 1050 + 100, 16_000))
  c.leave()
  for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r))
  mock.timers.tick(121_000)
  await turn(() => w.openNow() === 0)
  w.start({ messages })
  await turn(() => w.calls().length === 3)
  assert.equal(w.openNow(), whole(w.calls()[2]!.bytes))
})

test('a call that would fit but for the one beside it waits for that one, and is not told that the money is used up', async (t) => {
  const w = await tillWorld(t, [hi(usage(1000, 100)), { ...hi(usage(1000, 100)), hangMs: 300 }, hi(usage(1000, 100))])
  const messages = [{ role: 'user', content: 'x'.repeat(100_000) }]
  await w.call({ messages })
  w.save({ day: 0.2 }) // by its bytes this call alone is more than that
  const first = w.call({ messages })
  await until(() => w.calls().length === 2)
  const second = await w.call({ messages })
  assert.deepEqual([(await first).status, second.status, second.says], [200, 200, undefined])
})

test('a provider that bills 700 tokens more than the text it was sent stays inside the reserve, also for a tiny first call', async (t) => {
  const w = await tillWorld(t, [(r) => hi(usage(r.bytes + 700, r.body.max_tokens))])
  await w.call({ messages: [{ role: 'user', content: 'a' }] })
  const r = w.calls()[0]!
  assert.equal(w.day(), paid(r.bytes + 700, 16_000))
  assert.ok(w.day() <= whole(r.bytes))
  assert.doesNotMatch(w.lines.join('\n'), /more than was set aside/)
})

test('a cost above its reserve is counted, logged without any text, and turns the bound back to bytes', async (t) => {
  const w = await tillWorld(t, [hi(usage(100, 10)), (r) => hi(usage(100, 30_000)), { ...hi(), hangMs: 100 }])
  const messages = [{ role: 'user', content: 'SENTINEL '.repeat(3000) }]
  await w.call({ messages })
  await w.call({ messages: [...messages, ...messages] })
  assert.equal(w.day(), paid(100, 10) + paid(100, 30_000))
  assert.deepEqual(w.lines.filter((l) => l.includes('set aside')), [`m1: a call cost $${usd(paid(100, 30_000))}, more than was set aside for it`])
  const c = w.call({ messages: [...messages, ...messages, ...messages] })
  await until(() => w.calls().length === 3)
  assert.equal(w.openNow(), whole(w.calls()[2]!.bytes))
  await c
  assert.doesNotMatch(w.lines.join('\n'), /SENTINEL/)
})

test('a model that once cost more than was set aside for it is still bound by its bytes after the relay started again', async (t) => {
  const w = await tillWorld(t, [hi(usage(100, 10)), hi(usage(100, 30_000)), hi(usage(100, 10)), { ...hi(), hangMs: 200 }, hi()])
  const messages = [{ role: 'user', content: 'x'.repeat(20_000) }]
  await w.call({ messages })
  await w.call({ messages: [...messages, ...messages] })
  const again = await startRelay({ dir: w.dir, port: 0, host: '127.0.0.1', keyOf: keyReader(w.dir), spend: w.spend, reach: () => `${w.fake.url}/v1` })
  t.after(() => again.close())
  const ask = (n: number) => fetch(`http://127.0.0.1:${again.port}/v1/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${w.token}` }, body: JSON.stringify({ model: 'z/plain', stream: true, messages: Array(n).fill(messages[0]) }) })
  await (await ask(3)).text()
  const c = ask(4).then((r) => r.text())
  await until(() => w.calls().length === 4)
  assert.equal(w.openNow(), whole(w.calls()[3]!.bytes), 'not by what the call before was billed')
  await c
  // which ones they are cannot be read: no paid call, until it can
  let bad = true
  const blind = await startRelay({ dir: w.dir, port: 0, host: '127.0.0.1', keyOf: keyReader(w.dir), spend: { ...w.spend, overran: () => { if (bad) throw new Error('disk'); return w.spend.overran() } }, reach: () => `${w.fake.url}/v1` })
  t.after(() => blind.close())
  const go = () => fetch(`http://127.0.0.1:${blind.port}/v1/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${w.token}` }, body: JSON.stringify({ model: 'z/plain', messages: [] }) }).then((r) => r.status)
  assert.deepEqual([await go(), w.calls().length], [503, 4])
  bad = false
  assert.equal(await go(), 200)
})

test('a refusal for money is given again for a second to every call that needs as much, without a look at the count; a yes never is', async (t) => {
  const w = await tillWorld(t, [hi(usage(1000, 100, { cost: 1.93 })), ...Array(9).fill(hi(usage(10, 1)))])
  let asked = 0
  for (const k of ['reserve', 'room', 'when'] as const) { const f = w.spend[k] as (a: any) => any; (w.spend as any)[k] = (a: any) => { asked++; return f(a) } }
  const other = w.give(3)
  await w.call()
  const big = { messages: [{ role: 'user', content: 'x'.repeat(30_000) }] }, bigger = { messages: [{ role: 'user', content: 'x'.repeat(40_000) }] }
  asked = 0
  assert.equal((await w.call(big)).says, PAID.day)
  const one = asked
  assert.ok(one > 0 && one <= 3, String(one))
  const all = await Promise.all(Array.from({ length: 8 }, (_, i) => w.call(i % 2 ? big : bigger)))
  assert.ok(all.every((r) => r.status === 402 && r.says === PAID.day))
  assert.equal(asked, one, 'nobody asked again')
  assert.equal((await w.call({ max_tokens: 100 })).status, 200, 'one that needs less is looked at')
  assert.ok(asked > one)
  const two = asked
  assert.equal((await w.call(big, other)).says, PAID.day)
  assert.ok(asked > two, 'another creature has an answer of its own')
  w.save({ day: 4 })
  w.time.mono += 1000
  assert.equal((await w.call(big)).status, 200, 'more money counts after that second')
  assert.ok(w.day() <= nanoLimit(4))
})

test('calls that each need a little less than the one before ask the count twice a second at most, and each gets a true answer', async (t) => {
  const w = await tillWorld(t, [hi(usage(1000, 100, { cost: 1.95 })), hi(usage(10, 1))])
  let asked = 0
  const room = w.spend.room
  w.spend.room = (a) => { asked++; return room(a) }
  await w.call()
  asked = 0
  const from = performance.now()
  const all = await Promise.all(Array.from({ length: 8 }, (_, i) => w.call({ messages: [{ role: 'user', content: 'x'.repeat(40_000 - 1000 * i) }] })))
  assert.ok(all.every((r) => r.says === PAID.day))
  assert.ok(asked > 0 && asked <= 2 * Math.ceil((performance.now() - from) / 1000) + 1, `${asked} in ${performance.now() - from} ms`)
  assert.equal((await w.call({ max_tokens: 100 })).status, 200, 'the small one waits its turn, and goes')
})

test('why there is no room is told from the room alone only where the count would say the same', async (t) => {
  const w = await tillWorld(t, [])
  let told = 0
  for (let i = 0; i < 400; i++) {
    const base = { model: `r${i}`, creature: 2, total: { day: upTo(300), week: upTo(300) }, share: upTo(1) ? { day: upTo(300), week: upTo(1) ? null : upTo(300) } : null, held: { day: upTo(40), week: upTo(40) } }
    for (let k = 0; k < 4; k++) {
      const r = w.spend.reserve({ ...base, creature: 2 + upTo(1), total: { day: 1e6, week: 1e6 }, share: null, held: { day: 0, week: 0 }, need: upTo(80) })
      if (r.ok && upTo(1)) w.spend.settle(r.id, upTo(80))
    }
    const need = 1 + upTo(200), no = plainNo(w.spend.room(base), need), r = w.spend.reserve({ ...base, need })
    if (no) { told++; assert.equal(r.ok ? 'ok' : r.why, no) }
  }
  assert.ok(told > 100, String(told))
})

test('an image, a hosted search tool, :online, service_tier, a second model or plugins never reach the provider', async (t) => {
  const w = await tillWorld(t, [hi()])
  const status = async (over: object) => (await w.call(over)).status
  assert.equal(await status({ messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:' } }] }] }), 400)
  assert.equal(await status({ tools: [{ type: 'openrouter:web_search' }] }), 400)
  assert.equal(await status({ model: 'z/plain:online' }), 403)
  assert.deepEqual([w.calls().length, w.day()], [0, 0])
  assert.equal(await status({ service_tier: 'priority', models: ['z/dear'], plugins: [{ id: 'web' }], web_search_options: {}, route: 'fallback' }), 200)
  assert.deepEqual(Object.keys(w.calls()[0]!.body).sort(), ['max_tokens', 'messages', 'model', 'provider', 'stream', 'stream_options'])
})

test('openrouter gets the saved price as a hard maximum', async (t) => {
  const w = await tillWorld(t, [hi()])
  await w.call({ provider: { max_price: { prompt: 99 } } })
  assert.deepEqual(w.calls()[0]!.body.provider, { max_price: { prompt: 2, completion: 10, request: 0 }, require_parameters: true })
})

test('two broken answers in a row: ten minutes of 402 with a true sentence, and then it is tried again', async (t) => {
  const w = await tillWorld(t, [{ status: 500 }, hi(), { ...hi(), cutAfter: 1 }, { status: 400 }, { ...hi(), end: 'error' }, hi(), hi()], { money: { day: 50, week: 50 } })
  for (let i = 0; i < 5; i++) await w.call().catch(() => {})
  await until(() => w.openNow() === 0)
  const r = await w.call()
  assert.deepEqual([r.status, r.says, w.calls().length], [402, PAID.broken, 5], 'a good one between them breaks the row, a refused one does not')
  assert.equal(PAID.broken, 'The model does not answer properly at the moment. Try again later.')
  w.time.mono += 9 * MINUTE
  assert.equal((await w.call()).says, PAID.broken)
  w.time.mono += MINUTE + 1000
  assert.equal((await w.call()).status, 200)
})

test('two broken answers pause the model for the creature that got them and nobody else; a call that the relay ended itself is not one of them', async (t) => {
  const w = await tillWorld(t, [{ status: 500 }, { status: 500 }, hi(), { ...hi(), hangMs: 1e8 }, { ...hi(), hangMs: 1e8 }, hi()], { money: { day: 50, week: 50 } })
  const other = w.give(3)
  await w.call()
  await w.call()
  assert.equal((await w.call()).says, PAID.broken)
  assert.equal((await w.call({}, other)).status, 200)
  mock.timers.enable({ apis: ['setTimeout'] })
  t.after(() => mock.timers.reset())
  const gone = [w.start({}, other), w.start({}, other)]
  assert.ok(await spin(() => w.calls().length === 5))
  await spin(() => false, 50)
  for (const g of gone) g.leave()
  await spin(() => false, 50)
  mock.timers.tick(121_000)
  assert.ok(await spin(() => w.openNow() === 0))
  assert.ok(w.spend.totals('m1').broken > 0, 'what they cost is not known')
  mock.timers.reset()
  assert.equal((await w.call({}, other)).status, 200)
})

test('a creature that asks for 900 tokens of answer gets 900, never 2,000, and is refused only when 900 does not fit', async (t) => {
  const w = await tillWorld(t, [hi(usage(100, 1)), hi(usage(100, 1))], { money: { day: 0.02, week: 1 } })
  assert.equal((await w.call({ max_tokens: 900 })).status, 200)
  assert.equal(w.calls()[0]!.body.max_tokens, 900)
  w.save({ day: 0.01 })
  assert.equal((await w.call({ max_tokens: 900, seed: 1 })).says, PAID.big)
  assert.equal((await w.call({ max_tokens: 100, seed: 1 })).status, 200, 'and 100 fits')
})

test('no credit at the provider arrives as 402, a rate limit as 429', async (t) => {
  const error = (error: object) => ({ status: 429, body: { error: { message: 'SENTINEL', ...error } }, headers: { 'retry-after': '7' } })
  const none = [{ code: 'credit_balance_exhausted' }, { code: 'insufficient_quota' }, { code: null, type: 'insufficient_quota' }, { code: 'project_spend_limit_exceeded' }, { code: 'organization_usage_limit_exceeded' }]
  const w = await tillWorld(t, [{ status: 402 }, ...none.map(error), error({ code: 'rate_limit_exceeded' }), error({ code: 429 })])
  for (let i = 0; i < 6; i++) { const r = await w.call(); assert.deepEqual([r.status, r.says], [402, PAID.credit], String(i)) }
  for (let i = 0; i < 2; i++) assert.equal((await w.call()).status, 429)
  assert.equal(w.day(), 0)
})

test('an error of a paid model is told in our own words, by its status and a few known kinds; what the provider wrote goes nowhere', async (t) => {
  const e = (status: number, message: string, more: object = {}): Reply => ({ status, body: { error: { message: `${message} SENTINEL anna@example.com org-1 $41.20 of $50`, ...more }, user_id: 'user_SENTINEL' }, headers: { 'retry-after': '7', 'content-type': 'text/SENTINEL' } })
  const list: [Reply, number, string][] = [
    [e(400, 'bad'), 400, THEIRS.bad], [e(422, 'bad'), 422, THEIRS.bad], [e(404, 'No endpoints'), 404, THEIRS.none], [e(429, 'Rate limit in organization'), 429, THEIRS.many], [e(429, 'Too many tokens, please wait'), 429, THEIRS.many],
    [e(403, 'org Smith'), 403, THEIRS.refused], [e(402, 'pay'), 402, PAID.credit], [e(408, 'late'), 408, THEIRS.slow], [e(500, 'the account owner'), 500, PAID.error],
    [e(400, "This endpoint's maximum context length is 9 tokens. However, you requested about 10"), 400, THEIRS.long], [e(400, 'x', { code: 'context_length_exceeded' }), 400, THEIRS.long], [e(413, 'x'), 413, THEIRS.long],
    [e(404, 'No endpoints found that support tool use'), 400, THEIRS.tools], [e(400, 'made-up is not a valid model ID'), 404, THEIRS.none], [e(400, 'budget exceeds the limit of 50'), 400, THEIRS.bad],
  ]
  const w = await tillWorld(t, [...list.map(([r]) => r), { ...hi(), body: { error: { code: 502, message: 'SENTINEL' }, user_id: 'SENTINEL' } }, { ...hi(), end: 'error' }], { money: { day: 100, week: 100 } })
  for (const [, status, says] of list) {
    const r = await w.call()
    assert.deepEqual([r.status, r.json], [status, { error: { message: says, code: status } }])
    if (status === 408 || status === 500) w.time.mono += 11 * MINUTE
  }
  assert.deepEqual((await w.call({ stream: false })).json, { error: { message: PAID.error, code: 502 } })
  const last = await w.call()
  assert.ok(last.text.includes(PAID.error) && !/broke off|OPENROUTER/.test(last.text), last.text)
  assert.doesNotMatch(w.lines.join('\n'), /SENTINEL|anna|org-1/)
  assert.ok(w.lines.some((l) => /creature 2: 400 in \d+ ms \(too long\)$/.test(l)), 'the journal has the kind')
})

test('what we say of an error is taken by the programs that read it for what it is', () => {
  // Pi 1.11.0: utils/overflow.js, for a text that is too long; and a word of its list for what is only a limit of calls
  const long = /exceeds the context window/i, limit = /rate limit|too many requests/i
  assert.match(THEIRS.long, long)
  for (const [k, s] of [...Object.entries(THEIRS), ...Object.entries(PAID)]) { if (k !== 'long') assert.doesNotMatch(s, long); assert.doesNotMatch(s, limit) }
  // model-probe.ts
  assert.match(THEIRS.tools, /not support.*tool/i)
})

test('the clock is a day behind, a day ahead, or jumps while it runs: no paid call leaves until it agrees with the provider, and a local model works on', async (t) => {
  const w = await tillWorld(t, Array(9).fill(hi()))
  const other = await startFakeProvider('chat', Array(9).fill(hi()))
  t.after(() => other.close())
  saveModel(w.dir, { id: 'free', name: 'Home', provider: 'local', modelId: 'home', deepId: null, baseUrl: `${other.url}/v1`, keyEnd: null, contextWindow: null, test: null })
  const home = w.give(3, { kind: 'time', minutesPerDay: 60 }, 'free')
  const DAY = 24 * HOUR
  for (const off of [-DAY, DAY, -6 * MINUTE, 6 * MINUTE]) {
    w.time.now = off
    const n = w.calls().length
    const r = await w.call()
    assert.deepEqual([r.status, r.says, w.calls().length], [503, PAID.clock, n], `${off / MINUTE} minutes`)
    assert.equal((await w.call({ model: 'home' }, home)).status, 200)
  }
  w.time.now = -4 * MINUTE
  assert.equal((await w.call()).status, 200)
  w.time.now = 0
  assert.equal((await w.call()).status, 200, 'put right, it is compared again')
  const asked = () => w.fake.requests.filter((r) => r.method === 'HEAD').length
  const n = asked()
  await w.call()
  assert.equal(asked(), n, 'and not at every call')
  w.time.now = -DAY
  assert.equal((await w.call()).says, PAID.clock, 'while it runs')
  assert.equal(w.spend.totals('m1').broken, 0)
  for (const r of w.fake.requests.filter((r) => r.method === 'HEAD')) assert.doesNotMatch(JSON.stringify(r), /SENTINEL|authorization/i, 'asked without a key')
})

test('an answer whose Date is far from the time here: the next call waits until the two were compared', async (t) => {
  const w = await tillWorld(t, [{ ...hi(), headers: { date: new Date(Date.now() - HOUR).toUTCString() } }, hi()])
  await w.call()
  const n = w.fake.requests.length
  assert.equal((await w.call()).status, 200)
  assert.deepEqual(w.fake.requests.slice(n).map((r) => r.method), ['HEAD', 'POST'])
})

test('no Date and no answer from the provider: no paid call leaves', async (t) => {
  const w = await tillWorld(t, [hi()])
  w.fake.noDate()
  const no = await w.call()
  assert.deepEqual([no.status, no.says, w.calls().length], [503, "The model's server does not tell the time, so its cost cannot be counted.", 0])
  await w.fake.close()
  const r = await w.call()
  assert.deepEqual([r.status, r.says, w.day()], [503, PAID.clock, 0])
})

test('a call larger than the whole limit is told so, and not to wait for midnight', async (t) => {
  const w = await tillWorld(t, [hi()], { limit: { kind: 'money', day: 0.05, week: null } })
  const r = await w.call({ messages: [{ role: 'user', content: 'x'.repeat(30_000) }] })
  assert.deepEqual([r.status, r.says], [402, 'One answer from this model costs more than its limit allows.'])
  assert.equal(w.calls().length, 0)
})

test('the count cannot be written: 503, and nothing is forwarded', async (t) => {
  const w = await tillWorld(t, [hi(), hi()])
  await w.call()
  for (const k of ['reserve', 'room', 'when', 'totals'] as const) w.broken.add(k)
  const r = await w.call()
  assert.deepEqual([r.status, r.says, w.calls().length], [503, PAID.away, 1])
  assert.deepEqual([(await w.get('/v1/left')).status, (await w.get('/spend', 'the-word')).status], [503, 503])
})

test('a cost that cannot be written is tried again, and its reserve counts until then', async (t) => {
  const w = await tillWorld(t, [hi(), hi()])
  await w.call()
  mock.timers.enable({ apis: ['setTimeout'] })
  t.after(() => mock.timers.reset())
  w.broken.add('settle')
  assert.equal((await w.call()).status, 200)
  assert.ok(w.openNow() > 0)
  mock.timers.tick(5000)
  assert.ok(w.openNow() > 0)
  w.broken.clear()
  mock.timers.tick(5000)
  assert.deepEqual([w.openNow(), w.day()], [0, 2 * paid(1000, 100)])
})

test('only calls that run are in the way: it waits for them, with its whole answer, and is told after two minutes', async (t) => {
  const w = await tillWorld(t, [{ ...hi(), hangMs: 300 }, hi(), { ...hi(), hangMs: 1e8 }], { money: { day: 0.2, week: 5 } })
  const first = w.call()
  await until(() => w.calls().length === 1)
  const second = w.call({}, w.give(3))
  await sleep(100)
  assert.equal(w.calls().length, 1)
  assert.deepEqual([(await first).status, (await second).status], [200, 200])
  assert.equal(w.calls()[1]!.body.max_tokens, 16_000)
  const third = w.start()
  await until(() => w.calls().length === 3)
  mock.timers.enable({ apis: ['setTimeout'] })
  t.after(() => mock.timers.reset())
  const fourth = w.call()
  for (let i = 0; i < 200; i++) await new Promise((r) => setImmediate(r))
  await new Promise<void>((r) => { const at = performance.now(); const go = () => (performance.now() - at > 100 ? r() : setImmediate(go)); go() })
  mock.timers.tick(121_000)
  const r = await fourth
  assert.deepEqual([r.status, r.says], [503, PAID.busy])
  mock.timers.reset() // the fake's own clock is a real one
  third.leave()
})

test('held money is refused to the others and to the creature itself, and opens 15 minutes before its end', async (t) => {
  // $0.418 of the $2 are held
  const w = await tillWorld(t, [hi(usage(1000, 100, { cost: 1.565 })), hi(usage(1000, 100, { cost: 0.01 }))])
  const other = w.give(3)
  w.dies(2, w.now() + HOUR)
  assert.equal((await w.call()).status, 200)
  const long = { max_tokens: 200_000 }
  for (const word of [w.token, other]) assert.deepEqual([(await w.call(long, word)).says, w.calls().length], [PAID.day, 1])
  w.dies(2, w.now() + LAST_WAKE_MS + 5000)
  assert.equal((await w.call(long)).says, PAID.day, 'not yet')
  w.dies(2, w.now() + LAST_WAKE_MS - 1000)
  assert.equal((await w.call(long, other)).says, PAID.day, 'to that creature alone')
  assert.equal((await w.call(long)).status, 200)
  const { held } = (await w.get('/spend', 'the-word')).json.m1
  assert.deepEqual(held, { day: HOLD, week: HOLD })
})

test('held money opens also above the creature\'s own share, by what is held and no more', async (t) => {
  const w = await tillWorld(t, [hi(usage(1000, 100, { cost: 0.5 })), hi(usage(1000, 100, { cost: 0.45 }))], { limit: { kind: 'money', day: 0.5, week: null } })
  await w.call()
  assert.equal((await w.call()).says, PAID.day)
  w.dies(2, w.now() + 10 * MINUTE)
  assert.equal((await w.call()).status, 200)
  const r = await w.call({ messages: [{ role: 'user', content: 'x'.repeat(20_000) }] })
  assert.equal(r.says, PAID.day)
  assert.ok(w.day() < nanoLimit(1))
})

test('held for the week that has the end in it, for the day only on that day; two creatures are two times that', async (t) => {
  const w = await tillWorld(t, [])
  w.give(3)
  const monday = (() => { let d = w.now(); while (new Intl.DateTimeFormat('en', { timeZone: NOON, weekday: 'short' }).format(d) !== 'Mon') d += 24 * HOUR; return d })()
  const held = async () => (await w.get('/spend', 'the-word')).json.m1.held
  assert.deepEqual(await held(), { day: 0, week: 0 })
  w.dies(2, monday + (monday === w.now() ? 7 : 0) * 24 * HOUR)
  assert.deepEqual(await held(), { day: 0, week: 0 }, 'next week')
  w.dies(2, w.now() + HOUR)
  assert.deepEqual(await held(), { day: HOLD, week: HOLD })
  w.dies(3, w.now() + HOUR)
  assert.deepEqual(await held(), { day: 2 * HOLD, week: 2 * HOLD })
  w.save({ day: 1.2 })
  assert.deepEqual(await held(), { day: 0.6, week: 0.6 }, 'at most a quarter of the day for each')
  w.save()
  w.dies(3, w.now() - 1)
  assert.deepEqual(await held(), { day: HOLD, week: HOLD }, 'it is over')
})

test('a share stops one creature and not the other; one that is larger than the model\'s limit does not lift that', async (t) => {
  const dear = hi(usage(1000, 100, { cost: 0.99 }))
  const w = await tillWorld(t, Array(5).fill(dear), { limit: { kind: 'money', day: 1, week: 1 } })
  assert.equal((await w.call()).status, 200)
  assert.equal((await w.call()).says, PAID.week)
  const rich = w.give(3, { kind: 'money', day: 500, week: 500 })
  assert.equal((await w.call({}, rich)).status, 200)
  assert.deepEqual([(await w.call({}, rich)).says, w.day()], [PAID.day, 1_980_000_000])
  assert.ok((await w.get('/v1/left', rich)).json.share <= 0.01)
})

test('a creature whose model is changed during its wake keeps the limit it had with the one it still calls', async (t) => {
  const w = await tillWorld(t, Array(5).fill(hi(usage(1000, 100, { cost: 0.49 }))), { limit: { kind: 'money', day: 0.5, week: 5 } })
  assert.equal((await w.call()).status, 200)
  assign(w.dir, 2, 'claude', { kind: 'usage' })
  assert.deepEqual([(await w.call()).says, (await w.get('/v1/left')).json.share], [PAID.day, 0.02])
  // another model with a limit of its own, which is not the one of the first
  saveModel(w.dir, { ...readModels(w.dir)[0]!, id: 'm2', modelId: 'z/other' })
  assign(w.dir, 2, 'm2', { kind: 'money', day: null, week: null })
  assert.equal((await w.call()).says, PAID.day)
  assign(w.dir, 2, 'm1', { kind: 'money', day: 1.5, week: 5 })
  assert.equal((await w.call()).status, 200, 'given again with another limit, that one counts')
})

test('/left never says a higher share than the room; /spend with a creature\'s word is 401', async (t) => {
  const w = await tillWorld(t, [hi(usage(1000, 100, { cost: 0.5 })), { ...hi(), hangMs: 1500 }], { limit: { kind: 'money', day: 1, week: 10 } })
  assert.deepEqual((await w.get('/v1/left')).json, { share: 1, opens: true, ending: false, more: null, say: null, spent: 0 })
  const from = w.now()
  await w.call()
  assert.deepEqual((await w.get(`/v1/left?since=${from}`)).json, { share: 0.5, opens: true, ending: true, more: null, say: null, spent: 0.5 })
  assert.equal((await w.get(`/v1/left?since=${w.now() + 1000}`)).json.spent, 0)
  assert.equal((await w.get('/v1/left', w.give(3))).json.share, 0.75, 'the other one has the whole model before it')
  const c = w.call()
  await until(() => w.openNow() > 0)
  // read before the question: the call may be over once that is answered
  const open = w.openNow()
  assert.equal((await w.get('/v1/left')).json.share, (nanoLimit(0.5) - open) / nanoLimit(1), 'what is set aside is not left')
  await c
  assert.equal((await w.get('/v1/left')).json.share, usd(nanoLimit(0.5) - paid(1000, 100)), 'and what it did not cost is there again')
  assert.equal((await w.get('/v1/left?since=x')).status, 400)
  for (const word of [w.token, 'nope']) assert.equal((await w.get('/spend', word)).status, 401)
  assert.equal((await w.get('/v1/left', 'the-word')).status, 401)
  assert.doesNotMatch(w.lines.join('\n'), /creature 2: 200 .*\n(creature 2: 200 .*\n){3}/, 'the questions leave no line')
})

test('/left: 20 connections that ask without a pause are answered from one count a second, and one question waits at most', async (t) => {
  const w = await tillWorld(t, [hi(), hi()])
  await w.call()
  let sums = 0
  const room = w.spend.room
  w.spend.room = (a) => { sums++; return room(a) }
  let from = performance.now()
  /** The seconds that have begun since then: one count is allowed in each. */
  const seconds = () => 1 + Math.ceil((performance.now() - from) / 1000)
  const asks = await Promise.all(Array.from({ length: 200 }, () => w.get('/v1/left')))
  assert.ok(asks.every((r) => r.status === 200 && r.json.share === asks[0]!.json.share))
  assert.ok(sums <= seconds(), `${sums} counts`)
  // with another time in each question none is the same
  sums = 0
  from = performance.now()
  const other = await Promise.all(Array.from({ length: 50 }, (_, i) => w.get(`/v1/left?since=${i}`)))
  const windows = seconds(), answered = other.filter((r) => r.status === 200).length
  assert.ok(sums <= windows, `${sums} counts`)
  assert.ok(answered >= 1 && answered <= windows, `${answered} answers in ${windows} seconds`)
  assert.equal(other.filter((r) => r.status === 429).length, 50 - answered)
  await w.call()
  assert.equal((await w.get('/v1/left')).json.share, 1 - 2 * usd(paid(1000, 100)) / 2, 'after a call of its own it is counted anew')
  w.save({ day: 4 })
  w.time.mono += 1000
  assert.equal((await w.get('/v1/left')).json.share, 1 - 2 * usd(paid(1000, 100)) / 4, 'and after a second')
})

test('/left: a new wake hears nothing of an end before its first call, whatever the last one was like; the time it names changes only what it hears', async (t) => {
  const cost = (n: number): Reply => ({ ...hi(usage(30_000, 100, { cost: n })), headers: { date: new Date(w.now()).toUTCString() } })
  // a last wake on held money: $0.418 of the $2 are held, the rest is used
  const w: Awaited<ReturnType<typeof tillWorld>> = await tillWorld(t, [() => cost(1.4), () => cost(0.15), () => cost(0.01)])
  w.dies(2, w.now() + HOUR)
  assert.equal((await w.call({ messages: [{ role: 'user', content: 'x'.repeat(30_000) }] })).status, 200)
  w.time.now += 45 * MINUTE + 1000
  w.time.mono += 45 * MINUTE + 1000
  const since = w.now()
  const at = async (q: string) => { w.time.mono += 1000; w.time.now += 1000; return (await w.get(`/v1/left${q}`)).json }
  assert.equal((await at('')).ending, true, 'by the size of the wake before')
  const { ending, opens } = await at(`?since=${since}`)
  assert.deepEqual([ending, opens], [false, true])
  // no time changes anything but this answer
  const before = [w.openNow(), w.day(), w.spend.room({ model: 'm1', creature: 2, total: { day: nanoLimit(2), week: nanoLimit(10) }, share: null, held: { day: 0, week: 0 } })]
  for (const s of [0, since, w.now() + 1e9, 999_999_999_999_999]) await at(`?since=${s}`)
  assert.deepEqual([w.openNow(), w.day(), w.spend.room({ model: 'm1', creature: 2, total: { day: nanoLimit(2), week: nanoLimit(10) }, share: null, held: { day: 0, week: 0 } })], before)
  // its first call is a large one: from here on its real size counts, and the goodbye still fits
  const first = [{ role: 'user', content: 'y'.repeat(30_000) }]
  assert.equal((await w.call({ messages: first })).status, 200)
  assert.equal((await at(`?since=${since}`)).ending, true)
  assert.equal((await w.call({ messages: [...first, { role: 'user', content: 'Say goodbye.' }] })).status, 200)
  assert.ok(w.day() <= nanoLimit(2))
})

test('/left with nothing left: why, and when there is more; with a call in the way: neither', async (t) => {
  const w = await tillWorld(t, [hi(usage(1000, 100, { cost: 1.7 })), { ...hi(), hangMs: 1e8 }], { money: { week: 10 } })
  await w.call()
  const r = (await w.get('/v1/left')).json
  const ask = { model: 'm1', creature: 2, need: sizesOf(readModels(w.dir)[0]!).opening, total: { day: nanoLimit(2), week: nanoLimit(10) }, share: null, held: { day: 0, week: 0 } }
  assert.deepEqual([r.opens, r.more, r.say], [false, w.spend.when(ask), PAID.day])
  for (const since of [0, w.now() + HOUR]) { w.time.mono += 1000; assert.equal((await w.get(`/v1/left?since=${since}`)).json.opens, false, 'whatever time it names') }
  assert.ok(r.more > w.now() && r.more <= w.now() + 14 * HOUR)
  w.save({ week: 2 })
  assert.equal((await w.get('/v1/left')).json.say, PAID.week)
  w.save({ day: 2.15, week: 10 })
  const s = w.start()
  await until(() => w.openNow() > 0)
  const busy = (await w.get('/v1/left')).json
  assert.deepEqual([busy.opens, busy.more, busy.say], [false, null, PAID.busy])
  s.leave()
  w.save({ day: 0.3, week: 10 })
  const big = (await w.get('/v1/left')).json
  assert.deepEqual([big.opens, big.more, big.say], [false, null, PAID.big])
})

test('/left says that it is ending while a goodbye and the next call still fit', async (t) => {
  const w = await tillWorld(t, Array(60).fill(hi(usage(20_000, 500))))
  for (let i = 0; i < 60; i++) {
    const { ending } = (await w.get('/v1/left')).json
    const r = await w.call({ messages: [{ role: 'user', content: 'x'.repeat(20_000) }], seed: i })
    assert.equal(r.status, 200, 'it was told before it was refused')
    if (ending) return
  }
  assert.fail('it was never told')
})

test('/spend: what each creature spent adds up to the model\'s, also of one that has another model now, and of tests', async (t) => {
  const w = await tillWorld(t, [hi(), hi(), hi(), { ...hi(null) }])
  const third = w.give(3)
  await w.call()
  await w.call({}, third)
  await w.call({}, tempToken(w.dir, 'm1').token)
  assert.equal(w.calls()[2]!.body.max_tokens, 1000)
  assign(w.dir, 3, 'claude', { kind: 'usage' })
  putGiven(w.dir, 3, null)
  await w.call({ seed: 1 })
  const v = (await w.get('/spend', 'the-word')).json
  assert.deepEqual(Object.keys(v), ['m1'])
  const { m1 } = v
  assert.deepEqual(Object.keys(m1), ['day', 'week', 'held', 'open', 'broken', 'creatures'])
  assert.deepEqual(Object.keys(m1.creatures), ['0', '2', '3'])
  assert.equal(m1.creatures[3].day, usd(paid(1000, 100)))
  for (const k of ['day', 'week']) assert.ok(Math.abs(Object.values(m1.creatures as Record<string, any>).reduce((n, c) => n + c[k], 0) - m1[k]) < 1e-9)
  assert.equal(m1.broken, usd(whole(w.calls()[3]!.bytes)))
})

test('large bodies that are open at once are limited, for each creature and for all; a small call of another one goes through', async (t) => {
  const cheap = { money: { price: { input: 0.05, cached: 0.01, write: 0.05, output: 0.2 }, day: 50, week: 50 } }
  const large = { messages: [{ role: 'user', content: 'x'.repeat(7_800_000) }] }
  const w = await tillWorld(t, Array(24).fill({ ...hi(), hangMs: 1e8 }), cheap)
  const no: number[] = []
  const words = [w.token, w.give(3), w.give(4), w.give(5), w.give(6)]
  const all = words.flatMap((word) => Array.from({ length: 4 }, () => w.start(large, word)))
  for (const c of all) c.req.on('response', (r) => { if (r.statusCode !== 200) no.push(r.statusCode!) })
  await until(() => no.length === 12)
  assert.deepEqual([w.calls().length, [...new Set(no)]], [8, [503]], '64 MB of them')
  // one creature alone does not fill it, and the room comes back
  let letGo = () => {}
  const hold = new Promise<void>((resolve) => { letGo = resolve })
  const v = await tillWorld(t, [...Array(2).fill({ ...hi(), hold }), hi(), hi()], cheap)
  const said: unknown[] = []
  const mine = Array.from({ length: 8 }, () => v.call(large).then((r) => { if (r.status !== 200) said.push(r.says) }))
  await until(() => v.calls().length === 2)
  assert.equal((await v.call({ messages: [{ role: 'user', content: 'x'.repeat(1_000_000) }] }, v.give(3))).status, 200)
  // the two stay open until the others were refused, however slow this machine is
  await until(() => said.length === 6)
  letGo()
  await Promise.all(mine)
  assert.deepEqual(said, Array(6).fill('too much is being sent at once; try again in a minute'))
  assert.equal((await v.call(large)).status, 200)
  for (const c of all) c.leave()
})

test('one creature that is refused again and again fills no journal', async (t) => {
  const w = await tillWorld(t, [])
  const other = w.give(3)
  const count = (who: string) => w.lines.filter((l) => l.startsWith(`${who}: 403`)).length // a call that an earlier test left may end now
  for (let i = 0; i < 100; i++) await w.call({ model: 'x' })
  assert.ok(count('creature 2') <= 5, w.lines.join('|'))
  await w.call({ model: 'x' }, other)
  assert.equal(count('creature 3'), 1)
  w.time.mono += MINUTE
  await w.call({ model: 'x' })
  assert.ok(w.lines.includes('creature 2: 95 more like these in a minute'), w.lines.join('\n'))
  // the same for what is wrong on our side
  const n = w.lines.length
  w.fake.noDate()
  for (let i = 0; i < 30; i++) await w.call()
  assert.ok(w.lines.length - n <= 10, w.lines.slice(n).join('\n'))
})

test('a model without a fixed price is not called', async (t) => {
  const w = await tillWorld(t, [hi()], { money: { varies: true } })
  const r = await w.call()
  assert.deepEqual([r.status, r.says], [403, PAID.price])
  assert.deepEqual([(await w.get('/v1/left')).json.opens, w.calls().length], [false, 0])
})

test('an entry whose money cannot be read is no model at all: nothing is sent uncounted', async (t) => {
  const w = await tillWorld(t, [hi()])
  const file = join(w.dir, 'models.json')
  const list = JSON.parse(readFileSync(file, 'utf8'))
  list[0].money.price.input = 'x'
  writeFileSync(file, JSON.stringify(list))
  assert.equal((await w.call()).status, 401)
  assert.equal(w.fake.requests.length, 0)
})

test('every sentence the relay can say is free of the forbidden words', async () => {
  for (const s of [...Object.values(PAID), ...Object.values(THEIRS)]) assert.doesNotMatch(s, FORBIDDEN)
  const said = ['relay', 'till', 'formats', 'format-common', 'format-responses', 'format-gemini', 'format-messages'].flatMap((f) => [...readFileSync(join(import.meta.dirname, '..', 'src', `${f}.ts`), 'utf8').matchAll(/(?:Refused\(\d+, |refuse\(res, rules, \d+, |\bno\(|ONLY_TEXT = |TOO_BIG = |TOOLS = |TALK = )['`]([^'`]+)/g)].map((m) => m[1]!))
  assert.ok(said.length > 10)
  for (const s of said) assert.doesNotMatch(s, FORBIDDEN)
  assert.equal(PAID.day, 'The money for today is used up. More comes at midnight.')
  assert.equal(PAID.week, 'The money for this week is used up. More comes on Monday.')
})

test('a local model works as before, and writes no row; so does a paid provider without a price', async (t) => {
  const w = await tillWorld(t, [hi(), hi()])
  const got: string[] = []
  const s = createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c }); req.on('end', () => { got.push(`${req.method} ${b}`); res.end('{}') }) })
  await once(s.listen(0, '127.0.0.1'), 'listening')
  t.after(() => { s.closeAllConnections(); s.close() })
  saveModel(w.dir, { id: 'free', name: 'Home', provider: 'local', modelId: 'home', deepId: null, baseUrl: `http://127.0.0.1:${(s.address() as AddressInfo).port}/v1`, keyEnd: null, contextWindow: null, test: null })
  const home = w.give(3, { kind: 'time', minutesPerDay: 60 }, 'free')
  await w.call({ model: 'home', max_tokens: 99_999, messages: [{ role: 'user', content: [{ type: 'image_url' }] }] }, home)
  assert.deepEqual(got, ['POST {"model":"home","messages":[{"role":"user","content":[{"type":"image_url"}]}],"stream":true,"max_tokens":99999}'])
  assert.equal((await w.get('/v1/left', home)).status, 404)
  w.save({}, { money: undefined })
  assert.equal((await w.call({ max_tokens: 99_999 })).status, 200)
  assert.deepEqual([w.fake.requests.length, w.calls()[0]!.body.max_tokens, w.calls()[0]!.body.provider], [1, 99_999, undefined])
  assert.deepEqual(w.spend.creatures('m1').concat(w.spend.creatures('free')), [])
  assert.equal(BASE.openrouter, 'https://openrouter.ai/api/v1')
})

test("a copy that the lab made is held to the lab's day beside its own limits, and hears of no lab", async (t) => {
  const w = await tillWorld(t, Array(90).fill(hi(usage(1000, 1000))), { money: { day: 20, week: 20 } })
  setLab(w.dir, 2, true)
  setLabLimit(w.dir, 0.1)
  const other = w.give(3)
  const own = await w.get('/v1/left')
  assert.deepEqual([own.json.opens, own.json.share], [false, 1], 'one wake can cost more than the lab has')
  assert.doesNotMatch(own.json.say, /lab/)
  setLabLimit(w.dir, 0.4)
  let last
  for (let i = 0; i < 60 && last?.status !== 402; i++) last = await w.call({ seed: i })
  assert.equal(last!.status, 402)
  await w.call({}, other)
  const said = async () => (await w.get('/spend/lab', 'the-word')).json
  assert.deepEqual([(await said()).alone, usd(w.day(2)) === (await said()).day, w.day(3) > 0], [0, true, true])
  setLabLimit(w.dir, 0.1)
  const no = await w.call()
  assert.equal(no.status, 402)
  assert.doesNotMatch(no.says!, /lab/)
  assert.equal((await w.call({}, other)).status, 200, 'nobody else is held up')
  // made one of its own
  setLab(w.dir, 2, false)
  assert.equal((await w.call()).status, 200)
  assert.equal((await w.get('/v1/left')).json.opens, true)
})

test('what one creature spent in a stretch of time: only the helper is told', async (t) => {
  const w = await tillWorld(t, [hi(), hi(), hi()])
  const word = readDesk(w.dir).ask, one = paid(1000, 100), from = w.now()
  w.fake.dates(w.now)
  assert.equal((await w.call()).status, 200)
  await until(() => w.openNow() === 0)
  w.time.now += HOUR; w.time.mono += HOUR
  const middle = w.now()
  assert.equal((await w.call()).status, 200)
  assert.equal((await w.call({}, w.give(3))).status, 200)
  await until(() => w.openNow() === 0)
  const of = async (q: string) => (await w.get(`/spend/of?${q}`, word)).json?.usd
  assert.deepEqual([await of(`creature=2&from=${from}`), await of(`creature=2&from=${from}&to=${middle}`), await of(`creature=2&from=${middle}`), await of(`creature=9&from=${from}`)], [usd(2 * one), usd(one), usd(one), 0])
  assert.equal((await w.get(`/spend/of?creature=2&from=${from}`)).status, 401, 'not a creature')
  for (const q of ['', 'creature=2', 'creature=x&from=1', 'creature=2&from=-1', 'creature=2&from=1&to=x']) assert.equal((await w.get(`/spend/of?${q}`, word)).status, 400, q)
})

test('what the last days cost: only the helper is told, in dollars', async (t) => {
  const w = await tillWorld(t, [hi()])
  const word = readDesk(w.dir).ask
  w.fake.dates(w.now)
  assert.equal((await w.call()).status, 200)
  await until(() => w.openNow() === 0)
  const { days } = (await w.get('/spend/days?n=7', word)).json as { days: { of: { creature: number; lab: boolean; usd: number }[] }[] }
  assert.deepEqual([days.length, days.slice(0, 6).every((d) => !d.of.length), days[6]!.of.map((x) => [x.creature, x.lab, x.usd])], [7, true, [[2, false, usd(paid(1000, 100))]]])
  assert.equal((await w.get('/spend/days?n=7')).status, 401, 'not a creature')
  for (const n of ['', '0', '57', 'x', '1.5']) assert.equal((await w.get(`/spend/days?n=${n}`, word)).status, 400, n)
})
