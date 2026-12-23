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
  const messages = [{ role: 'assistant', content: null, reasoning_details: [{ type: 'reasoning.text', text: 'a', signature: 's', format: 'anthropic-claude-v1', index: 0 }, { type: 'reasoning.encrypted', data: 'x', id: 'rs_1', format: 'openai-responses-v1', index: 1 }, { type: 'reasoning.summary', summary: 'b', id: null }], reasoning: 'r', reasoning_content: 'c', reasoning_text: 't', reasoning_opaque: 'o', refusal: null,
    tool_calls: [{ id: 'c', type: 'function', function: { name: 'f', arguments: '{}' } }] }, { role: 'tool', tool_call_id: 'c', name: 'f', content: 'done' }]
  assert.deepEqual(sent({ model: 'a', messages }).messages, messages)
})

test('chat: openrouter gets the saved price as a maximum, another server gets nothing of it', () => {
  assert.deepEqual(sent({ model: 'a', messages: text() }).provider, { max_price: { prompt: 2, completion: 10, request: 0, image: 0 }, require_parameters: true })
  assert.equal(sent({ model: 'a', messages: text() }, 1, { provider: 'local' }).provider, undefined)
  const each = chat.check(Buffer.from('{"model":"a","messages":[]}'), () => ({ money: true, provider: 'openrouter', price: { ...PRICE, call: 0.03 } }))
  assert.equal(JSON.parse(each.send(1).toString()).provider.max_price.request, 0.03, 'a price for each call too')
})

const HOUR = { type: 'ephemeral', ttl: '1h' }
test('chat: a message is made anew: no key of its own goes on, and what must be text is text', () => {
  const only = (m: object) => sent({ model: 'a', messages: [{ role: 'assistant', content: null, ...m }] }).messages[0]
  const call = { id: '1', type: 'function', function: { name: 'f', arguments: '{}' } }
  assert.deepEqual(only({ cache_control: HOUR, tool_calls: [{ ...call, cache_control: HOUR, image_url: 1, function: { ...call.function, more: 1 } }] }), { role: 'assistant', content: null, tool_calls: [call] })
  const detail = { type: 'reasoning.text', text: 'x' }
  assert.deepEqual(only({ reasoning_details: [{ ...detail, cache_control: HOUR, more: 1 }, { type: 'image_url', image_url: { url: 'data:' } }] }).reasoning_details, [detail])
  const image = [{ type: 'image_url', image_url: { url: 'http://x' } }]
  for (const k of ['role', 'name', 'tool_call_id', 'refusal', 'reasoning', 'reasoning_content', 'reasoning_text', 'reasoning_opaque']) refused({ model: 'a', messages: [{ role: 'assistant', content: 'x', [k]: image }] }, /only takes text/)
  for (const tool_calls of [image, [null], {}, [{ ...call, id: image }], [{ ...call, function: { name: 'f', arguments: image } }], [{ ...call, function: null }]]) refused({ model: 'a', messages: [{ role: 'assistant', content: 'x', tool_calls }] }, /tool calls/)
  for (const d of [{ ...detail, text: image }, { ...detail, index: image }]) refused({ model: 'a', messages: [{ role: 'assistant', content: 'x', reasoning_details: [d] }] }, /only takes text/)
  refused({ model: 'a', messages: [{ role: 'assistant', content: 'x', reasoning_details: image[0] }] }, /only takes text/)
})

test('chat: no cache is asked to keep anything for an hour, wherever that is written', () => {
  const f = { name: 'f', description: 'd', strict: true, parameters: { type: 'object', cache_control: HOUR, properties: { cache_control: { type: 'string', description: 'one of the tool\'s own' } } } }
  const b = sent({ model: 'a', cache_control: HOUR, tools: [{ type: 'function', function: { ...f, cache_control: HOUR }, cache_control: HOUR }], tool_choice: { type: 'function', function: { name: 'f' }, cache_control: HOUR },
    messages: [{ role: 'user', content: [{ type: 'text', text: 'x', cache_control: HOUR }], cache_control: HOUR }], response_format: { type: 'json_schema', json_schema: { name: 'x', schema: { cache_control: HOUR } } } })
  assert.doesNotMatch(JSON.stringify(b), /ttl|1h/)
  assert.deepEqual(b.tools[0].function.parameters.properties, f.parameters.properties)
  assert.deepEqual([b.tools[0].function.description, b.tools[0].function.strict, 'cache_control' in b.tools[0].function], ['d', true, false])
  for (const tool_choice of [[{ type: 'web_search' }], 5]) refused({ model: 'a', messages: text(), tool_choice }, /tool/)
})

test('chat: settings of a paid model that the relay cannot read do not go on', () => {
  const b = sent({ model: 'a', messages: text(), chat_template_kwargs: { thinking_budget: 99_999 }, reasoning: [{ max_tokens: 99_999 }], reasoning_effort: { max_tokens: 9 } })
  assert.deepEqual(['chat_template_kwargs', 'reasoning', 'reasoning_effort'].filter((k) => k in b), [])
})

test('the bytes are those that go out, and the bound is 2,000 over them for a first call', () => {
  const c = check({ model: 'a', messages: text('é"\n🐦') })
  assert.equal(c.bytes, c.send(16_000).length)
  assert.ok(c.send(9).length <= c.bytes)
  assert.equal(inputBound(c, null), c.bytes + 2000)
})

/** What a value takes more when it is written with an indent of 4. */
const indented = (v: unknown) => JSON.stringify(v, null, 4).length - JSON.stringify(v).length
/** A list in a list, so many times. */
const nested = (deep: number, v: unknown = 1): unknown => { for (let i = 0; i < deep; i++) v = [v]; return v }

test('tools and the shape of the answer count as they are when a model is shown them with an indent', () => {
  const tools = [{ type: 'function', function: { name: 'f', description: 'a "b"\n', parameters: { type: 'object', properties: { a: { type: 'array', items: {} }, b: { enum: [1, null, 'x', []] } }, required: ['a'] } } }, { type: 'function', function: { name: 'g' } }]
  const response_format = { type: 'json_schema', json_schema: { name: 'x', schema: { enum: nested(50) } } }
  const c = check({ model: 'a', messages: text(), tools, response_format })
  assert.equal(c.bytes, c.send(16_000).length + indented(tools) + indented(response_format))
})

test('what a template may write as JSON counts with every sign outside of ASCII, and < > & \' too, as \\uXXXX; plain text does not', () => {
  const python = (v: unknown) => JSON.stringify(v).replace(/[^ -~]|[<>&']/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
  const more = (v: unknown) => python(v).length - Buffer.byteLength(JSON.stringify(v))
  const words = 'Привіт, größer 🐦 ﷺ \u007f "x"\n<a href=\'x\'>&</a>'
  assert.ok(more('Ж') === 4 && more('ü') === 4 && more('🐦') === 8 && more('<') === 5)
  const tools = [{ type: 'function', function: { name: 'f', description: words, parameters: { type: 'object', properties: { [words]: { enum: [words] } } } } }]
  const response_format = { type: 'json_schema', json_schema: { name: 'x', schema: { description: words } } }
  const tool_calls = [{ id: '1', type: 'function', function: { name: 'f', arguments: JSON.stringify({ text: words.repeat(500) }) } }]
  const plain = [...text(words), { role: 'tool', tool_call_id: '1', content: words }]
  // the rest of the bound is the same with letters of ASCII in their place
  const over = (o: object) => { const c = check({ model: 'a', messages: plain, ...o }); return c.bytes - Math.max(c.send(16_000).length, c.send(16_000).toString().split(/(?<=\n)/).reduce((n, s) => n + Buffer.byteLength(s.normalize('NFKC')), 0)) }
  assert.equal(over({}), 0, 'plain text')
  assert.equal(over({ tools }), indented(tools) + more(tools))
  assert.equal(over({ response_format }), indented(response_format) + more(response_format))
  assert.equal(over({ messages: [...plain, { role: 'assistant', content: words, tool_calls }] }), more(tool_calls) + indented([{ ...tool_calls[0], function: { name: 'f', arguments: { text: 'x' } } }]))
})

test('arguments that are JSON count as they are when they are read and written again; others as they are', () => {
  /** What a call takes more than the same one with these arguments as plain words. */
  const more = (args: string) => {
    const bytes = (s: string) => check({ model: 'a', messages: [...text(), { role: 'assistant', content: null, tool_calls: [{ id: '1', type: 'function', function: { name: 'f', arguments: s } }] }] })
    const c = bytes(args), none = bytes('x')
    return (c.bytes - c.send(16_000).length) - (none.bytes - none.send(16_000).length)
  }
  // three levels are around them
  const inside = (v: unknown) => indented([[[v]]]) - indented([[[1]]])
  for (const v of [{ a: 1, b: [1, 2, { c: 'x, y: [z' }], d: 'a "b", c: \\' }, [1, 1, 1, [], {}], 'a, b: c', 5]) assert.equal(more(JSON.stringify(v)), inside(v), JSON.stringify(v))
  // up to 25 signs: -1.2345678901234567e-6 may become -0.0000012345678901234567
  assert.equal(more('[1e15,-2.5E-3,1E+2,12345678901234567890,1.5,"1e15"]'), inside([1, 1, 1, 1, 1, 1]) + 25 - 4 + 25 - 7 + 25 - 4)
  assert.equal(more('[NaN,-Infinity,1e15]'), inside([1, 1, 1]) + 21, 'Python reads these too')
  for (const s of ['', 'a, b: 1e15', '{"a":1', '[1,1,1', '{a:1}']) assert.equal(more(s), 0, s)
  const deep = (n: number) => check({ model: 'a', messages: [{ role: 'assistant', tool_calls: [{ id: '1', type: 'function', function: { name: 'f', arguments: JSON.stringify(nested(n)) } }] }] })
  assert.ok(deep(61).bytes > 0)
  assert.throws(() => deep(62), (e) => e instanceof Refused && e.status === 400 && /nested too deep/.test(e.message))
})

test('tools and the shape of the answer of a paid model are nested up to 64 levels', () => {
  const tool = (deep: number) => ({ model: 'a', messages: text(), tools: [{ type: 'function', function: { name: 'f', parameters: { enum: nested(deep) } } }] }) // four levels around it
  const shape = (deep: number) => ({ model: 'a', messages: text(), response_format: { x: nested(deep) } })
  for (const [ok, no] of [[tool(60), tool(61)], [shape(63), shape(64)], [shape(63), shape(3000)]] as const) {
    assert.ok(check(ok).bytes > 0)
    refused(no, /nested too deep/)
    assert.ok(check(no, { money: false }).bytes > 0, 'a model without money takes them')
  }
})

test('the second call of a wake is bound by what the first one was billed; anything else changed, and it is the bytes', () => {
  const tools = [{ type: 'function', function: { name: 'f' } }]
  const long = 'word '.repeat(4000)
  const mark = { cache_control: { type: 'ephemeral' } }
  const first = check({ model: 'a', tools, messages: [{ role: 'system', content: long }, { role: 'user', content: [{ type: 'text', text: 'go', ...mark }] }] })
  const last: Last = { rest: first.rest, items: first.items.map((i) => i.hash), bytes: first.bytes, prompt: 5000, output: 100 }
  const more = [{ role: 'assistant', content: 'yes' }, { role: 'user', content: [{ type: 'text', text: 'on', ...mark }] }]
  const second = (o: object = {}, start: object[] = [{ role: 'system', content: long }, { role: 'user', content: 'go' }]) => check({ model: 'a', tools, messages: [...start, ...more], max_tokens: 50, ...o })
  const c = second()
  const grown = Math.max(c.bytes - first.bytes, c.items[2]!.bytes + c.items[3]!.bytes)
  assert.equal(inputBound(c, last), 5250 + grown + 32, 'the mark for the cache moved on, which changes no text')
  assert.equal(inputBound(c, { ...last, output: 9000 }), 5250 + 9000 + 32, 'what it thought may stay with the provider')
  for (const [what, x] of [['tools', second({ tools: [...tools, ...tools] })], ['a setting', second({ reasoning_effort: 'high' })], ['an old message', second({}, [{ role: 'system', content: `${long}!` }, { role: 'user', content: 'go' }])], ['one less', second({}, [{ role: 'system', content: long }])]] as const)
    assert.equal(inputBound(x, last), x.bytes + 2000, what)
  assert.equal(inputBound(c, { ...last, prompt: 1e6 }), c.bytes + 2000, 'never above the bytes')
})

test('the bound takes in all that the body grew by since the last call, wherever it grew', () => {
  const big = 'word '.repeat(100_000)
  const tool = (o: object = {}, f: object = {}) => [{ type: 'function', function: { name: 'f', parameters: { type: 'object', properties: { ...o } }, ...f } }]
  const call = { id: '1', type: 'function', function: { name: 'f', arguments: '{}' } }
  const said = (o: object) => [...text('a'), { role: 'assistant', content: 'b', ...o }]
  const base = { model: 'a', messages: text('a') }
  const pairs: [string, object, object][] = [
    ['a property of a tool', { ...base, tools: tool() }, { ...base, tools: tool({ cache_control: { type: 'string', description: big } }) }],
    ['the shape of the answer', { ...base, response_format: { type: 'json_schema', json_schema: {} } }, { ...base, response_format: { type: 'json_schema', json_schema: { cache_control: big } } }],
    ['a tool call', { ...base, messages: said({ tool_calls: [call] }) }, { ...base, messages: said({ tool_calls: [{ ...call, cache_control: big }] }) }],
    ['a thought', { ...base, messages: said({ reasoning_details: [{ type: 'reasoning.text', text: 'x' }] }) }, { ...base, messages: said({ reasoning_details: [{ type: 'reasoning.text', text: 'x', cache_control: big }] }) }],
    ['a mark on a tool', { ...base, tools: tool() }, { ...base, tools: [{ ...tool()[0], cache_control: { type: 'ephemeral', more: big } }] }],
    ['a mark on a text', base, { ...base, messages: text([{ type: 'text', text: 'a', cache_control: { type: big } }]) }],
    ['the text of a tool', { ...base, tools: tool() }, { ...base, tools: tool({}, { description: big }) }],
  ]
  for (const [what, small, large] of pairs) {
    const a = check(small), b = check(large)
    if (what === 'a property of a tool' || what === 'the shape of the answer') assert.notEqual(a.rest, b.rest, `${what} is text, by whatever name`)
    const grew = b.send(9).length - a.send(9).length
    const bound = inputBound(b, { rest: a.rest, items: a.items.map((i) => i.hash), bytes: a.bytes, prompt: 50, output: 1 })
    assert.ok(bound >= grew, `${what}: ${bound} for ${grew} bytes more`)
  }
  // the same when the comparison finds nothing
  const a = check(base), b = check({ ...base, stop: big })
  assert.ok(inputBound(b, { rest: b.rest, items: b.items.map((i) => i.hash), bytes: a.bytes, prompt: 50, output: 1 }) > big.length)
})

test('a text that grows when it is written in its plain form counts as it is then', () => {
  const s = '\ufdfa'.repeat(50_000) // 3 bytes each, and 33
  const a = check({ model: 'a', messages: text() }), c = check({ model: 'a', messages: [...text(), ...text(s)] })
  assert.ok(c.bytes >= 33 * 50_000 && c.items[1]!.bytes >= 33 * 50_000, String(c.bytes))
  assert.ok(inputBound(c, { rest: a.rest, items: a.items.map((i) => i.hash), bytes: a.bytes, prompt: 50, output: 1 }) >= 33 * 50_000)
  const short = check({ model: 'a', messages: text('ﬀ'.repeat(10) + '𝐀'.repeat(20)) })
  assert.ok(short.bytes >= short.send(16_000).length, 'and never less than what goes out')
})

const through = (...chunks: (string | Buffer)[]) => { const m = chat.meter(PRICE); let text = ''; for (const c of chunks) text += m.feed(Buffer.from(c)); const { rest, ...count } = m.end(); return { text: text + rest, count } }
const meter = (...chunks: (string | Buffer)[]) => through(...chunks).count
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

test('chat meter: a line or an answer over 8 MB is not kept; the usage after such a line is found', () => {
  const big = Buffer.alloc(3 * 1024 * 1024, 'x')
  assert.deepEqual(meter('data: ', big, `\n${data({ choices: [], usage: USAGE })}`).used, USED)
  assert.deepEqual(meter('{"a":"', big, `","usage":${JSON.stringify(USAGE)}}`).used, USED)
  const over = Buffer.alloc(9 * 1024 * 1024, 'x')
  assert.equal(meter('{"a":"', over, `","usage":${JSON.stringify(USAGE)}}`).used, null)
  const { text, count } = through('data: ', over, `\n${data({ choices: [], usage: USAGE })}`)
  assert.deepEqual([count.used, text.length < 1000, /not an answer/.test(text)], [USED, true, true])
})

test('chat meter: usage that is told twice counts as the higher one; an error ends what was only counted on the way', () => {
  const low = { prompt_tokens: 1, completion_tokens: 0, cost: 0 }, end = (usage: object) => data({ choices: [], usage })
  const high = { ...USAGE, cost: 0.5 }
  for (const all of [[high, low], [low, high]]) assert.deepEqual(meter(...all.map(end), data('[DONE]')), { used: USED, cost: 0.5 })
  const cached = { ...USAGE, prompt_tokens_details: { cached_tokens: 1200 } }
  assert.deepEqual(meter(end(USAGE), end(cached)).used, USED, 'more from the cache is not more')
  const running = data({ choices: [{ delta: { content: 'x' } }], usage: { ...USAGE, cost: 0.0001 } }), error = data({ error: { message: 'x' } })
  assert.deepEqual(meter(running, error, data('[DONE]')), { used: null, cost: null })
  assert.deepEqual(meter(end(high), error), { used: USED, cost: 0.5 }, 'what was final stays')
  assert.deepEqual(meter(end(high), end({ cost: 0.1 })), { used: null, cost: null }, 'a last word that cannot be read is none')
})

test('chat meter: an answer goes on as it came; an error in it as our own words, however it is written', () => {
  const ok = `data: {"choices":[{"delta":{"content":"naïve \\"error\\" 🐦"}}]}\n\n${data({ choices: [], usage: USAGE })}data: [DONE]\n\n`
  assert.equal(through(...[...Buffer.from(ok)].map((b) => Buffer.from([b]))).text, ok)
  const whole = JSON.stringify({ id: 'x', choices: [{ message: { content: 'error' } }], usage: USAGE }, null, 1)
  assert.equal(through(`\n ${whole}\n`).text.trim(), whole)
  const E = (error: object, more = {}) => ({ error: { message: 'ask Anna of org-SENTINEL', ...error }, user_id: 'SENTINEL', ...more })
  const cases: [string, string, RegExp][] = [
    ['in a stream', data(E({ code: 502 })), /^data: .*The model answered with a server error/m],
    ['in a choice', data({ choices: [{ delta: {}, finish_reason: 'error', error: { message: 'SENTINEL' } }] }), /The model answered with a server error/],
    ['with a name that is written in another way', 'data: {"\\u0065rror":{"message":"SENTINEL"}}\n\n', /The model answered with a server error/],
    ['without a name', data({ object: 'error', message: 'SENTINEL' }), /The model answered with a server error/],
    ['too long', data(E({ code: 400, message: "This endpoint's maximum context length is 9 tokens. SENTINEL" })), /too long/],
    ['too many calls', data(E({ code: 429 })), /too many calls/],
    ['whole', JSON.stringify(E({ code: 502 })), /^\{"error":\{"message":"The model answered with a server error/],
    ['whole and no answer', '{"SENTINEL":1}', /not an answer/], ['whole and broken', '{"SENTINEL', /not an answer/],
    ['no JSON', 'data: SENTINEL\n\n', /not an answer/], ['a page', '<html>SENTINEL</html>', /not an answer/], ['nothing', '', /not an answer/], ['a list', '[{"SENTINEL":1}]', /not an answer/],
  ]
  for (const [what, sent, want] of cases) {
    const { text } = through(sent)
    assert.match(text, want, what)
    assert.doesNotMatch(text, /SENTINEL|Anna/, what)
  }
  const after = through(data({ choices: [{ delta: { content: 'a' } }] }), ': comment SENTINEL\n\nevent: SENTINEL\nid: SENTINEL\n', data('[DONE]')).text
  assert.match(after, /"a"/)
  assert.doesNotMatch(after, /SENTINEL/)
})
