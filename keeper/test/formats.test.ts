import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FORMATS, inputBound, Refused, type Last } from '../src/formats.ts'

const chat = FORMATS.chat!
const PRICE = { input: 2, cached: 0.1, write: 2.5, output: 10 }
const text = (content: unknown = 'hi') => [{ role: 'user', content }]
const check = (body: object, o: { money?: boolean; provider?: 'openrouter' | 'local' } = {}) =>
  chat.check(Buffer.from(JSON.stringify(body)), () => ({ money: o.money ?? true, provider: o.provider ?? 'openrouter', price: PRICE }))
const sent = (body: object, cap = 16_000, o = {}) => JSON.parse(check(body, o).send(cap).toString())
const refused = (body: object, what: RegExp) => assert.throws(() => check(body), (e) => e instanceof Refused && e.status === 400 && what.test(e.message), JSON.stringify(body))

test('chat: without money the body is as it was, whatever cap is named', () => {
  const body = { model: 'a', messages: text([{ type: 'image_url', image_url: { url: 'data:' } }]), max_tokens: 99_999, max_completion_tokens: 5, stream_options: { x: 1 }, tools: [{ type: 'odd', cache_control: { ttl: '1h' } }] }
  assert.deepEqual(sent(body, 7, { money: false, provider: 'local' }), body)
})

test('chat: one cap goes out, the one the relay names, and the usage is always asked for', () => {
  const b = sent({ model: 'a', messages: text(), max_tokens: 200_000, max_completion_tokens: 100_000, stream: true, stream_options: { include_usage: false, continuous_usage_stats: true } }, 1234)
  assert.deepEqual([b.max_tokens, 'max_completion_tokens' in b, b.stream_options], [1234, false, { include_usage: true }])
  const whole = sent({ model: 'a', messages: text(), stream_options: { include_usage: false } })
  assert.deepEqual([whole.stream, 'stream_options' in whole], [false, false])
  assert.equal(sent({ model: 'a', messages: text(), stream: 'true' }).stream, false, 'what a server might take for a stream is none')
  const asked = (o: object) => check({ model: 'a', messages: text(), ...o }).asked
  assert.deepEqual([asked({}), asked({ max_tokens: null }), asked({ max_tokens: 900 }), asked({ max_tokens: 900, max_completion_tokens: 700 })], [null, null, 900, 700])
  for (const n of [0, -1, 1.5, '900', {}]) refused({ model: 'a', messages: text(), max_tokens: n }, /max_tokens/)
})

test('chat: only text and functions, and nothing that costs more than the price says', () => {
  for (const part of [{ type: 'image_url', image_url: { url: 'data:' } }, { type: 'file', file: {} }, { type: 'input_audio', input_audio: {} }, { type: 'text', text: 5 }, 'x', null]) refused({ model: 'a', messages: text([part]) }, /only takes text/)
  for (const content of [5, { type: 'text', text: 'x' }]) refused({ model: 'a', messages: text(content) }, /only takes text/)
  for (const messages of [undefined, 'x', [null], ['x'], [[]]]) refused({ model: 'a', messages }, /messages/)
  for (const tools of [[{ type: 'web_search' }], [{ type: 'openrouter:web_search' }], [{ function: { name: 'x' } }], [null], {}]) refused({ model: 'a', messages: text(), tools }, /tools/)
  refused({ model: 'a', messages: text(), tool_choice: { type: 'web_search' } }, /tool/)
  const b = sent({
    model: 'a', messages: [{ role: 'user', content: [{ type: 'text', text: 'x', cache_control: { type: 'ephemeral', ttl: '1h' }, image: 'y' }], images: [1], audio: { id: 'z' } }],
    tools: [{ type: 'function', function: { name: 'f' }, cache_control: { type: 'ephemeral', ttl: '1h' }, more: 1 }],
    reasoning: { effort: 'low', max_tokens: 90_000 }, service_tier: 'priority', plugins: [{ id: 'web' }], models: ['b'], web_search_options: {}, provider: { order: ['x'] }, n: 4,
  })
  assert.deepEqual(b.messages, [{ role: 'user', content: [{ type: 'text', text: 'x', cache_control: { type: 'ephemeral' } }] }])
  assert.deepEqual(b.tools, [{ type: 'function', function: { name: 'f' }, cache_control: { type: 'ephemeral' } }])
  assert.deepEqual(b.reasoning, { effort: 'low' }, 'some providers do not count thinking against the cap')
  assert.deepEqual(Object.keys(b).sort(), ['max_tokens', 'messages', 'model', 'n', 'provider', 'reasoning', 'stream', 'tools'])
  assert.equal(b.n, 1)
})

test('chat: what a wake sends back of its last answer goes on as it was', () => {
  const messages = [{ role: 'assistant', content: null, reasoning_details: [{ type: 'reasoning.encrypted', data: 'x' }], reasoning: 'r', reasoning_content: 'c', reasoning_text: 't', reasoning_opaque: 'o', refusal: null,
    tool_calls: [{ id: 'c', type: 'function', function: { name: 'f', arguments: '{}' }, extra_content: { google: { thought_signature: 's' } } }] }, { role: 'tool', tool_call_id: 'c', name: 'f', content: 'done' }]
  assert.deepEqual(sent({ model: 'a', messages }).messages, messages)
})

test('chat: openrouter gets the saved price as a maximum, another server gets nothing of it', () => {
  assert.deepEqual(sent({ model: 'a', messages: text() }).provider, { max_price: { prompt: 2, completion: 10 }, require_parameters: true })
  assert.equal(sent({ model: 'a', messages: text() }, 1, { provider: 'local' }).provider, undefined)
})

test('the bytes are those that go out, and the bound is 2,000 over them for a first call', () => {
  const c = check({ model: 'a', messages: text('é"\n🐦') })
  assert.equal(c.bytes, c.send(16_000).length)
  assert.ok(c.send(9).length <= c.bytes)
  assert.equal(inputBound(c, null), c.bytes + 2000)
})

test('the second call of a wake is bound by what the first one was billed; anything else changed, and it is the bytes', () => {
  const tools = [{ type: 'function', function: { name: 'f' } }]
  const long = 'word '.repeat(4000)
  const mark = { cache_control: { type: 'ephemeral' } }
  const first = check({ model: 'a', tools, messages: [{ role: 'system', content: long }, { role: 'user', content: [{ type: 'text', text: 'go', ...mark }] }] })
  const last: Last = { rest: first.rest, items: first.items.map((i) => i.hash), prompt: 5000, output: 100 }
  const more = [{ role: 'assistant', content: 'yes' }, { role: 'user', content: [{ type: 'text', text: 'on', ...mark }] }]
  const second = (o: object = {}, start: object[] = [{ role: 'system', content: long }, { role: 'user', content: 'go' }]) => check({ model: 'a', tools, messages: [...start, ...more], max_tokens: 50, ...o })
  const c = second()
  assert.equal(inputBound(c, last), 5250 + Math.max(100, c.items[2]!.bytes + c.items[3]!.bytes) + 32, 'the mark for the cache moved on, which changes no text')
  assert.equal(inputBound(c, { ...last, output: 9000 }), 5250 + 9000 + 32, 'what it thought may stay with the provider')
  for (const [what, x] of [['tools', second({ tools: [...tools, ...tools] })], ['a setting', second({ reasoning_effort: 'high' })], ['an old message', second({}, [{ role: 'system', content: `${long}!` }, { role: 'user', content: 'go' }])], ['one less', second({}, [{ role: 'system', content: long }])]] as const)
    assert.equal(inputBound(x, last), x.bytes + 2000, what)
  assert.equal(inputBound(c, { ...last, prompt: 1e6 }), c.bytes + 2000, 'never above the bytes')
})

const meter = (...chunks: (string | Buffer)[]) => { const m = chat.meter(); for (const c of chunks) m.feed(Buffer.from(c)); return m.end() }
const data = (v: unknown) => `data: ${typeof v === 'string' ? v : JSON.stringify(v)}\n\n`
const USAGE = { prompt_tokens: 1200, completion_tokens: 40, total_tokens: 1250, prompt_tokens_details: { cached_tokens: 800, cache_write_tokens: 100 } }
const USED = { prompt: 1200, cached: 800, write: 100, output: 50 }

test('chat meter: a stream, however it is cut into pieces, and an answer in one piece', () => {
  const s = `: OPENROUTER PROCESSING\n\n${data({ choices: [{ delta: { content: 'naïve "usage" 🐦' } }] })}${data({ choices: [], usage: { ...USAGE, cost: 0.5 } })}${data('[DONE]')}`
  assert.deepEqual(meter(s), { used: USED, cost: 0.5 }, 'thinking that only the total shows is output')
  assert.deepEqual(meter(...[...Buffer.from(s)].map((b) => Buffer.from([b]))), { used: USED, cost: 0.5 })
  assert.deepEqual(meter(s.replaceAll('\n', '\r\n').replaceAll('data: ', 'data:')), { used: USED, cost: 0.5 })
  assert.deepEqual(meter(`\n  \n${JSON.stringify({ choices: [{}], usage: USAGE }, null, 2)}`), { used: USED, cost: null })
  assert.deepEqual(meter(data({ choices: [{ delta: {}, finish_reason: 'stop', usage: USAGE }] })).used, USED, 'some servers put it there')
  const cost = (o: object) => meter(data({ choices: [], usage: { ...USAGE, ...o } })).cost
  assert.equal(cost({ cost: 0.5, cost_details: { upstream_inference_cost: 0.7 } }), 0.7, 'the higher of the two')
  assert.equal(cost({ is_byok: true, cost: 0.05, cost_details: { upstream_inference_cost: 0.7 } }), 0.75, 'with a key of one\'s own at the maker both are paid')
})

test('chat meter: what is no final and whole usage is none', () => {
  const none = { used: null, cost: null }
  const running = data({ choices: [{ delta: { content: 'x' }, finish_reason: null }], usage: USAGE })
  assert.deepEqual(meter(running), none, 'a count on the way')
  assert.deepEqual(meter(running, data({ choices: [{ delta: { content: 'more' } }] })), none)
  assert.deepEqual(meter(running, data('[DONE]')).used, USED, 'the last one of a stream that came to its end')
  for (const u of [null, 5, {}, { ...USAGE, prompt_tokens: 0 }, { ...USAGE, prompt_tokens: '1200' }, { ...USAGE, completion_tokens: undefined, total_tokens: undefined }, { ...USAGE, prompt_tokens_details: { cached_tokens: 'x' } }, { ...USAGE, completion_tokens: -5 }])
    assert.deepEqual(meter(data({ choices: [], usage: u })), none, JSON.stringify(u))
  for (const cost of ['', '0.5', null, -1, true, {}]) assert.deepEqual(meter(data({ choices: [], usage: { ...USAGE, cost } })), { used: USED, cost: null }, JSON.stringify(cost))
  assert.deepEqual(meter('data: {"choices":[],"usage":{"prompt_tokens":12'), none)
  assert.deepEqual(meter('{"usage":{"prompt_tokens":12'), none)
  assert.deepEqual(meter(data({ error: { code: 502 }, choices: [{ finish_reason: 'error' }] })), none)
  assert.deepEqual(meter(), none)
})

test('chat meter: a line or an answer that is too long is not kept; the usage after such a line is found', () => {
  const big = Buffer.alloc(3 * 1024 * 1024, 'x')
  assert.deepEqual(meter('data: ', big, `\n${data({ choices: [], usage: USAGE })}`).used, USED)
  assert.equal(meter('{"a":"', big, `","usage":${JSON.stringify(USAGE)}}`).used, null)
})
