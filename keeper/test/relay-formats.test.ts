// The limit in money, for each way of asking a model but chat, which relay-money.test.ts has in full.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Reply } from '../../engine/test/fixtures/fake-providers.mjs'
import { nanoLimit } from '../src/models.ts'
import { cost, most, usd, type Used } from '../src/money.ts'
import { PAID } from '../src/relay.ts'
import { FORBIDDEN, KEY, PRICE, tillWorld, until } from './fixtures/till.ts'

const MINUTE = 60_000
let seed = 7
const upTo = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % (n + 1) }

type Way = {
  kind: 'responses' | 'gemini' | 'messages'
  talk(texts: string[]): object
  cap(n: number): object
  capOf(body: any): number
  usage(u: Used): object
  /** the header with the key, and the one a program may bring the creature's word in */
  key: string
  no(status: number, message: string): [number, object]
  /** what is set aside for a body of so many bytes */
  aside(bytes: number, cap?: number): number
}
const WAYS: Way[] = [
  {
    kind: 'responses', key: 'authorization', talk: (ts) => ({ input: ts.map((content) => ({ role: 'user', content })) }), cap: (n) => ({ max_output_tokens: n }), capOf: (b) => b.max_output_tokens,
    usage: (u) => ({ input_tokens: u.prompt, input_tokens_details: { cached_tokens: u.cached, cache_write_tokens: u.write }, output_tokens: u.output, output_tokens_details: { reasoning_tokens: u.output }, total_tokens: u.prompt + u.output }),
    no: (status, message) => [status, { error: { message } }], aside: (bytes, cap = 16_000) => most(PRICE, bytes + 2000, cap),
  },
  {
    kind: 'gemini', key: 'x-goog-api-key', talk: (ts) => ({ contents: ts.map((text) => ({ role: 'user', parts: [{ text }] })) }), cap: (n) => ({ generationConfig: { maxOutputTokens: n } }), capOf: (b) => b.generationConfig.maxOutputTokens,
    // it does not say what was stored: all but the cached part may have been
    usage: (u) => ({ promptTokenCount: u.prompt, cachedContentTokenCount: u.cached, candidatesTokenCount: 0, thoughtsTokenCount: u.output, totalTokenCount: u.prompt + u.output }),
    no: (status, message) => [status, { error: { code: status, message, status: ({ 402: 'RESOURCE_EXHAUSTED', 403: 'PERMISSION_DENIED' } as Record<number, string>)[status] } }], aside: (bytes, cap = 16_000) => most(PRICE, bytes + 2000, cap),
  },
  {
    kind: 'messages', key: 'x-api-key', talk: (ts) => ({ messages: ts.map((content) => ({ role: 'user', content })) }), cap: (n) => ({ max_tokens: n }), capOf: (b) => b.max_tokens,
    usage: (u) => ({ input_tokens: u.prompt - u.cached - u.write, cache_read_input_tokens: u.cached, cache_creation_input_tokens: u.write, cache_creation: { ephemeral_5m_input_tokens: u.write, ephemeral_1h_input_tokens: 0 }, output_tokens: u.output, service_tier: 'standard' }),
    no: (status, message) => (status === 402 ? [429, { type: 'error', error: { type: 'rate_limit_error', message } }] : [status, { type: 'error', error: { type: 'permission_error', message } }]),
    aside: (bytes, cap = 16_000) => Math.ceil(most(PRICE, bytes + 2000, cap) * 1.1),
  },
]
const used = (prompt: number, output: number, cached = 0, write = 0): Used => ({ prompt, output, cached, write })

for (const way of WAYS) {
  const { kind, usage, talk } = way
  const hi = (u: Used | null = used(1000, 100), more: object = {}): Reply => ({ text: 'Hi', usage: u && usage(u), ...more })
  const billed = (u: Used) => cost(PRICE, kind === 'gemini' ? { ...u, write: u.prompt - u.cached } : u)

  test(`${kind}: a call is counted by what the answer says it used; the provider gets the key and never the creature's word, the creature never the key`, async (t) => {
    const w = await tillWorld(t, [hi(used(1000, 100, 600, 300)), hi()], { kind })
    const r = await w.call()
    assert.equal(r.status, 200)
    assert.match(r.text, kind === 'responses' ? /Hi/ : /"text":"H"/)
    assert.equal(w.day(2), billed(used(1000, 100, 600, 300)))
    // where the program puts its word: a header with the name the key has
    if (kind !== 'responses') {
      assert.equal((await w.call({}, '', undefined, { [way.key]: w.token })).status, 200)
    }
    for (const c of w.calls()) {
      assert.equal(c.headers[way.key], kind === 'responses' ? `Bearer ${KEY}` : KEY)
      assert.doesNotMatch(JSON.stringify([c.headers, c.body, c.path]), new RegExp(w.token))
    }
    assert.doesNotMatch(r.text + w.lines.join('\n'), /SENTINEL/)
  })

  test(`${kind}: no answer has more than 16,000 tokens`, async (t) => {
    const w = await tillWorld(t, [hi(), hi()], { kind })
    const r = await w.call(way.cap(200_000))
    if (kind === 'messages') {
      assert.equal(r.status, 403)
      assert.equal(w.calls().length, 0)
      assert.equal((await w.call(way.cap(16_000))).status, 200)
    } else {
      assert.equal(r.status, 200)
      assert.equal((await w.call()).status, 200, 'and one that names none')
    }
    for (const c of w.calls()) assert.equal(way.capOf(c.body), 16_000)
  })

  test(`${kind}: no usage, a broken stream, a 500, an error inside a 200: the whole reserve counts. A refusal: nothing`, async (t) => {
    for (const [name, reply, kept] of [
      ['no usage', hi(null), true], ['broken stream', { ...hi(), cutAfter: 1 }, true], ['500', { status: 500 }, true], ['error inside', { ...hi(), end: 'error' }, true],
      ['400', { status: 400 }, false], ['401', { status: 401 }, false], ['429', { status: 429 }, false],
    ] as [string, Reply, boolean][]) {
      const w = await tillWorld(t, [reply], { kind })
      await w.call().catch(() => {})
      await until(() => w.openNow() === 0)
      assert.equal(w.day(), kept ? way.aside(w.calls()[0]!.bytes) : 0, name)
    }
  })

  test(`${kind}: a long prompt counts at its long price, and one in one piece as one that streams`, async (t) => {
    const long = { ...PRICE, over: { above: 1000, input: 4, cached: 0.2, write: 5, output: 15 } }
    const w = await tillWorld(t, [hi(used(1001, 100)), hi(used(1000, 100))], { kind, money: { price: long, day: 5 } })
    await w.call()
    const g = (u: Used) => cost(long, kind === 'gemini' ? { ...u, write: u.prompt } : u)
    assert.equal(w.day(), g(used(1001, 100)))
    if (kind === 'gemini') return
    await w.call({ stream: false })
    assert.equal(w.day(), g(used(1001, 100)) + g(used(1000, 100)))
  })

  test(`${kind}: 6 creatures with 30 calls each, some of which break: what the fake billed never passes the day, and the relay counts at least that`, async (t) => {
    const reply = (r: { bytes: number; body: any }): Reply => {
      const p = Math.ceil(r.bytes * (0.2 + upTo(70) / 100)) + 200, u = used(p, upTo(way.capOf(r.body)), 0, upTo(p))
      const good = hi(u, { bill: u, hangMs: upTo(5) })
      const bad: Reply[] = [{ ...good, usage: null }, { ...good, cutAfter: 1 }, { ...good, end: 'error' }, { status: 500, bill: u }]
      return upTo(3) === 0 ? bad[upTo(3)]! : good
    }
    const w = await tillWorld(t, Array(180).fill(reply), { kind, money: { day: 5, week: 6 } })
    // sometimes it does not say: then the bytes count
    if (kind === 'messages') w.fake.counts((r) => (upTo(4) ? Math.ceil(r.bytes * 0.95) + 200 : NaN))
    const seen = new Set<string>()
    await Promise.all(Array.from({ length: 6 }, (_, i) => w.give(i + 2)).map(async (word) => {
      const said = ['s'.repeat(upTo(9000))]
      for (let i = 0; i < 6; i++) {
        said.push('q'.repeat(upTo(5000)))
        await Promise.all(Array.from({ length: 5 }, async () => {
          const r = await w.call(talk([...said, 'z'.repeat(upTo(3000))]), word).catch(() => null)
          if (r) seen.add(r.says ?? String(r.status))
          if (r?.says === PAID.broken) w.time.mono += 10 * MINUTE
        }))
      }
    }))
    await until(() => w.openNow() === 0)
    assert.ok(w.fake.billed() <= 5, `billed ${w.fake.billed()}`)
    assert.ok(usd(w.day()) >= w.fake.billed() - 1e-9 && w.day() <= nanoLimit(5), `counted ${usd(w.day())} of ${w.fake.billed()}`)
    assert.ok(w.fake.billed() > 0.8, `the money was used: ${w.fake.billed()}`)
    assert.ok(seen.has(PAID.day) && seen.has('200'), [...seen].join())
    assert.doesNotMatch(w.lines.join('\n'), /more than was set aside/)
  })

  test(`${kind}: no money, another model or a pause is told as this provider would, and nothing goes out`, async (t) => {
    const w = await tillWorld(t, [hi(used(1000, 16_000)), { ...hi(), end: 'error' }, { ...hi(), end: 'error' }], { kind, money: { day: kind === 'messages' ? 0.19 : 0.17 } })
    assert.equal((await w.call()).status, 200)
    const no = await w.call()
    // chat would leave a code out where it is ours
    assert.deepEqual([no.status, no.json], way.no(402, PAID.day))
    assert.equal(w.calls().length, 1)
    const other = kind === 'gemini' ? await w.call({}, undefined, '/v1/models/z%2Fother:streamGenerateContent?alt=sse') : await w.call({ model: 'z/other' })
    assert.deepEqual([other.status, other.json], way.no(403, 'this is not the model you think with'))
    w.save({ day: 5 })
    for (let i = 0; i < 2; i++) await w.call()
    const paused = await w.call()
    assert.deepEqual([paused.status, paused.json], way.no(402, PAID.broken))
    assert.equal(w.calls().length, 3)
  })

  test(`${kind}: what the provider says of an error goes nowhere; ours has its form`, async (t) => {
    const says = (status: number, message: string, type = 'x'): Reply => ({ status, body: { type: 'error', error: { type, code: kind === 'gemini' ? status : type, message: `${message} SENTINEL` } } })
    const all: [Reply, number, RegExp][] = [
      [says(401, 'bad key'), kind === 'messages' ? 403 : 401, /did not accept/], [says(402, 'pay'), 402, /no credit/], [says(500, 'oh'), 500, /server error/], [says(503, 'oh'), 503, /server error/],
      [says(400, 'prompt is too long: 300000 tokens > 200000 maximum'), 400, /too long/], [says(404, 'no'), 404, /not offered/],
      ...(kind === 'responses' ? [[says(429, 'You exceeded your current quota', 'insufficient_quota'), 402, /no credit/]] : []) as [Reply, number, RegExp][],
      ...(kind === 'gemini' ? [[says(400, 'API key not valid. Please pass a valid API key.'), 403, /did not accept/]] : []) as [Reply, number, RegExp][],
      ...(kind === 'messages' ? [[says(400, 'You have reached your specified workspace API usage limits.'), 402, /no credit/], [says(429, 'enforced_spend_limit_reached'), 402, /no credit/]] : []) as [Reply, number, RegExp][],
      [{ ...hi(), end: 'error' }, 200, /error/],
    ]
    for (const [reply, status, what] of all) {
      const w = await tillWorld(t, [reply], { kind })
      const r = await w.call()
      assert.equal(r.status, status === 402 && kind === 'messages' ? 429 : status, String(what))
      assert.match(r.text, what)
      assert.doesNotMatch(r.text + w.lines.join('\n'), /SENTINEL|the answer broke off/)
      assert.doesNotMatch(r.text, FORBIDDEN)
    }
  })

  test(`${kind}: another tier than the one that was asked for keeps the reserve`, async (t) => {
    if (kind === 'responses') {
      const body = { object: 'response', status: 'completed', service_tier: 'priority', output: [], usage: usage(used(1000, 100)) }
      const w = await tillWorld(t, [{ body }], { kind })
      await w.call({ stream: false })
      assert.equal(w.day(), way.aside(w.calls()[0]!.bytes))
      return
    }
    const more = kind === 'gemini' ? { serviceTier: 'PRIORITY' } : { service_tier: 'priority' }
    const w = await tillWorld(t, [{ text: 'Hi', usage: { ...usage(used(1000, 100)), ...more } }], { kind })
    await w.call()
    assert.equal(w.day(), way.aside(w.calls()[0]!.bytes))
  })
}

const claude = (over: object = {}) => ({ kind: 'messages' as const, ...over })
const hello: Reply = { text: 'Hi', usage: WAYS[2]!.usage(used(1000, 100)) }

test('messages: the bytes that arrive at the provider are the bytes that were sent, with its two headers', async (t) => {
  const w = await tillWorld(t, [hello], claude())
  const body = { system: [{ type: 'text', text: 'ä  <b>', cache_control: { type: 'ephemeral' } }], messages: [{ role: 'user', content: 'go' }, { role: 'assistant', content: [{ type: 'thinking', thinking: 't', signature: 'c2ln' }, { type: 'tool_use', id: 'a', name: 'f', input: { z: 1, a: '\u2028' } }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a', content: [{ type: 'text', text: 'ok' }] }] }], tools: [{ name: 'f', input_schema: { type: 'object' } }], thinking: { type: 'adaptive' } }
  assert.equal((await w.call(body, undefined, undefined, { 'anthropic-version': '2023-06-01', 'anthropic-beta': 'a-1,b-2', 'x-other': 'no' })).status, 200)
  const [c] = w.calls()
  assert.equal(JSON.stringify(c!.body), JSON.stringify({ model: 'z/plain', max_tokens: 16_000, stream: true, messages: body.messages, system: body.system, tools: body.tools, thinking: body.thinking }))
  assert.deepEqual([c!.headers['anthropic-version'], c!.headers['anthropic-beta'], c!.headers['x-other'], c!.headers.authorization], ['2023-06-01', 'a-1,b-2', undefined, undefined])
  assert.equal(c!.path, '/v1/messages?beta=true')
})

test('messages: the provider\'s own count, and a tenth more, is what is set aside for the input; without it the bytes are', async (t) => {
  const w = await tillWorld(t, [{ ...hello, usage: null }, { ...hello, usage: null }], claude({ money: { day: 5 } }))
  w.fake.counts((r) => { assert.deepEqual([r.headers['x-api-key'], 'max_tokens' in r.body, 'stream' in r.body], [KEY, false, false]); return 1000 })
  await w.call({ messages: [{ role: 'user', content: 'q'.repeat(20_000) }] })
  assert.equal(w.day(), Math.ceil(most(PRICE, 1100, 16_000) * 1.1))
  const x = await tillWorld(t, [hello], claude({ money: { day: 5 } }))
  const page = { messages: [{ role: 'user', content: [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'JVBERi0=' } }] }] }
  assert.deepEqual([(await x.call(page)).status, x.calls().length], [403, 0], 'a page can cost more than its bytes')
  x.fake.counts(() => 3000)
  assert.equal((await x.call(page)).status, 200)
})

test('messages: a creature cannot ask for the count itself, nor for another address', async (t) => {
  const w = await tillWorld(t, [hello], claude())
  for (const path of ['/v1/messages/count_tokens', '/v1/messages/batches', '/v1/files', '/v1/complete']) assert.equal((await w.call({}, undefined, path)).status, 404, path)
  assert.equal(w.fake.requests.filter((r) => r.method === 'POST').length, 0)
})

test('messages: used up is told as too many calls, not to be tried again; and it is ending while two whole calls still fit', async (t) => {
  const w = await tillWorld(t, [hello, hello], claude({ money: { day: 0.7 } }))
  w.fake.counts(() => 1000)
  await w.call()
  assert.equal((await w.get('/v1/left')).json.ending, false)
  const next = 2 * usd(Math.ceil(most(PRICE, Math.ceil(1000 * 1.05) + 100 + 4000, 16_000) * 1.1))
  w.save({ day: Math.floor((usd(w.day()) + next) * 100) / 100 })
  await sleep(5)
  assert.equal((await w.get('/v1/left')).json.ending, true)
  w.save({ day: 0.1 })
  const r = await w.call()
  assert.deepEqual([r.status, r.says], [429, PAID.big])
})
