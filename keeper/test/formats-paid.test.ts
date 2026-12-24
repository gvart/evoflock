import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FORMATS, inputBound, Refused } from '../src/formats.ts'
import type { Format } from '../src/models.ts'

const PRICE = { input: 2, cached: 0.1, write: 2.5, output: 10 }
const PNG = 'iVBORw0KGgo='
const check = (f: Format, body: object | string) => FORMATS[f].check(Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)), () => ({ money: true, provider: 'openai', price: PRICE }))
const sent = (f: Format, body: object, cap = 16_000) => JSON.parse(check(f, body).send(cap).toString())
const refused = (f: Format, body: object | string, what = /./, status = f === 'messages' ? 403 : 400) => assert.throws(() => check(f, body), (e) => e instanceof Refused && e.status === status && what.test(e.message), typeof body === 'string' ? body : JSON.stringify(body))

// ---- OpenAI
const ask = (over: object = {}) => ({ model: 'm', input: [{ role: 'user', content: 'hi' }], ...over })

test('responses: only what is known goes on; nothing is stored, runs in the background or faster for more money', () => {
  const b = sent('responses', ask({ instructions: 'i', tools: [{ type: 'function', name: 'f', parameters: {}, defer_loading: true }], tool_choice: { type: 'function', name: 'f', x: 1 }, text: { verbosity: 'low', x: 1 }, reasoning: { effort: 'high', summary: 'auto', x: 1 }, prompt_cache_key: 'k',
    include: ['reasoning.encrypted_content', 'file_search_call.results'], stream: true, store: true, service_tier: 'priority', background: true, previous_response_id: 'r', conversation: 'c', prompt: { id: 'p' }, prompt_cache_retention: '24h', max_output_tokens: 90_000, max_tool_calls: 3 }), 1234)
  assert.deepEqual(b, { model: 'm', instructions: 'i', prompt_cache_key: 'k', tools: [{ type: 'function', name: 'f', parameters: {} }], tool_choice: { type: 'function', name: 'f' }, text: { verbosity: 'low' }, reasoning: { effort: 'high', summary: 'auto' },
    include: ['reasoning.encrypted_content'], stream: true, store: false, service_tier: 'default', input: [{ role: 'user', content: 'hi' }], max_output_tokens: 1234 })
  assert.deepEqual(sent('responses', { model: 'm', input: 'hi' }).input, [{ role: 'user', content: 'hi' }])
  assert.equal(sent('responses', ask({ max_output_tokens: 5 }), 5).max_output_tokens, 16, 'it refuses a shorter one')
  for (const n of [0, 1.5, '9']) refused('responses', ask({ max_output_tokens: n }), /max_output_tokens/)
})

test('responses: what a wake sends back goes on as it was, thoughts too', () => {
  const input = [
    { role: 'developer', content: 's' }, { role: 'user', content: [{ type: 'input_text', text: 'go' }] },
    { type: 'reasoning', id: 'rs_1', summary: [{ type: 'summary_text', text: 't' }], encrypted_content: 'gAAA+/=' }, { type: 'reasoning', id: 'rs_2', summary: [], content: [{ type: 'reasoning_text', text: 'x' }], encrypted_content: null },
    { type: 'message', role: 'assistant', id: 'msg_1', status: 'completed', phase: 'commentary', content: [{ type: 'output_text', text: 'a', annotations: [] }, { type: 'refusal', refusal: 'no' }] },
    { type: 'function_call', id: 'fc_1', call_id: 'c', name: 'f', arguments: '{"a":1}' }, { type: 'function_call_output', call_id: 'c', output: 'ok' }, { type: 'function_call_output', call_id: 'c', output: [{ type: 'input_text', text: 'ok' }] },
    { type: 'custom_tool_call', id: 'ct_1', call_id: 'd', name: 'g', input: 'x' }, { type: 'custom_tool_call_output', call_id: 'd', output: 'y' },
  ]
  assert.deepEqual(sent('responses', ask({ input })).input, input)
})

test('responses: a picture, a file, a stored item and a tool that runs at the provider are refused', () => {
  const image = { type: 'input_image', image_url: `data:image/png;base64,${PNG}` }
  for (const input of [[{ role: 'user', content: [image] }], [{ role: 'user', content: [{ type: 'input_file', file_id: 'f' }] }], [{ type: 'function_call_output', call_id: 'c', output: [image] }], [{ type: 'custom_tool_call_output', call_id: 'c', output: [image] }],
    [{ type: 'item_reference', id: 'msg_1' }], [{ type: 'computer_call_output' }], [{ type: 'web_search_call' }], [{ type: 'reasoning', id: 'r', summary: [image] }], [null], ['x'], 5]) refused('responses', ask({ input }))
  for (const type of ['web_search', 'file_search', 'code_interpreter', 'image_generation', 'mcp', 'computer', 'shell', 'namespace', undefined]) refused('responses', ask({ tools: [{ type, name: 'x' }] }), /functions/)
  refused('responses', ask({ tool_choice: { type: 'web_search' } }), /function/)
})

test('responses: the second call of a wake is bound by what the first one was billed', () => {
  const first = check('responses', ask()), next = check('responses', ask({ input: [{ role: 'user', content: 'hi' }, { type: 'function_call_output', call_id: 'c', output: 'x'.repeat(100) }] }))
  const last = { rest: first.rest, items: first.items.map((i) => i.hash), bytes: first.bytes, prompt: 10, output: 5 }
  assert.ok(inputBound(next, last) < next.bytes)
  assert.equal(inputBound(check('responses', ask({ instructions: 'other' })), last), check('responses', ask({ instructions: 'other' })).bytes + 2000)
})

// ---- Google
const turn = (parts: unknown[], more: object = {}) => ({ contents: [{ role: 'user', parts }], ...more })

test('gemini: the model is in the address, and only one of a stream is an address', () => {
  const { path } = FORMATS.gemini
  assert.deepEqual(path('/v1/models/gemini-3.8-flash:streamGenerateContent?alt=sse'), { model: 'gemini-3.8-flash', to: '/models/gemini-3.8-flash:streamGenerateContent?alt=sse' })
  assert.deepEqual(path('/v1/models/a%2F..%2Fb:streamGenerateContent?alt=sse'), { model: 'a/../b', to: '/models/a%2F..%2Fb:streamGenerateContent?alt=sse' })
  for (const url of ['/v1/models/a:generateContent', '/v1/models/a:streamGenerateContent', '/v1/models/a:streamGenerateContent?alt=sse&key=x', '/v1/models/a/b:streamGenerateContent?alt=sse', '/v1/models/a:countTokens?alt=sse', '/v1/models/%E0:streamGenerateContent?alt=sse', '/v1/cachedContents']) assert.equal(path(url), null, url)
})

test('gemini: only what is known goes on; signatures as they were', () => {
  const contents = [
    { role: 'user', parts: [{ text: 'go' }] }, { role: 'model', parts: [{ text: 'hm', thought: true }, { functionCall: { id: 'c', name: 'f', args: { a: 1 } }, thoughtSignature: 'c2ln' }] },
    { role: 'user', parts: [{ functionResponse: { id: 'c', name: 'f', response: { output: 'ok' } } }] },
  ]
  const b = sent('gemini', { contents, systemInstruction: { parts: [{ text: 's' }] }, tools: [{ functionDeclarations: [{ name: 'f', parametersJsonSchema: {} }] }], toolConfig: { functionCallingConfig: { mode: 'AUTO', x: 1 }, retrievalConfig: {} },
    generationConfig: { temperature: 1, candidateCount: 8, maxOutputTokens: 90_000, thinkingConfig: { includeThoughts: true, thinkingLevel: 'HIGH' }, responseModalities: ['IMAGE'], speechConfig: {} }, cachedContent: 'x', safetySettings: [], serviceTier: 'priority', model: 'other' }, 1234)
  assert.deepEqual(b, { systemInstruction: { parts: [{ text: 's' }] }, tools: [{ functionDeclarations: [{ name: 'f', parametersJsonSchema: {} }] }], toolConfig: { functionCallingConfig: { mode: 'AUTO' } }, contents,
    generationConfig: { temperature: 1, thinkingConfig: { includeThoughts: true, thinkingLevel: 'HIGH' }, candidateCount: 1, maxOutputTokens: 1234 } })
})

test('gemini: a picture is refused in each of its places, and so is a tool that runs at Google', () => {
  const data = { inlineData: { mimeType: 'image/png', data: PNG } }
  for (const parts of [[data], [{ fileData: { fileUri: 'x' } }], [{ functionResponse: { name: 'f', response: {}, parts: [data] } }], [{ executableCode: {} }], [{ text: 'a', videoMetadata: {} }], [{ text: 5 }], [null], 'x']) refused('gemini', turn(parts as unknown[]))
  refused('gemini', turn([{ text: 'x' }], { systemInstruction: { parts: [data] } }))
  for (const t of ['googleSearch', 'googleSearchRetrieval', 'codeExecution', 'urlContext', 'fileSearch', 'googleMaps', 'computerUse']) refused('gemini', turn([{ text: 'x' }], { tools: [{ functionDeclarations: [], [t]: {} }] }), /functions/)
})

// ---- Claude
const say = (over: object = {}) => ({ model: 'm', max_tokens: 1000, messages: [{ role: 'user', content: 'hi' }], ...over })
const part = (...content: unknown[]) => say({ messages: [{ role: 'user', content }] })

test('messages: the body is checked and never changed', () => {
  const s = JSON.stringify(say({ system: [{ type: 'text', text: 'ü' }], tools: [{ name: 'f', input_schema: {}, defer_loading: true }, { type: 'custom', name: 'g' }], context_management: { edits: [{ type: 'clear_thinking_20251015', keep: 'all' }] }, thinking: { type: 'adaptive', display: 'updates' }, output_config: { effort: 'low' }, metadata: {}, service_tier: 'standard_only' }))
  assert.equal(check('messages', s).send(0).toString(), s)
  assert.equal(check('messages', s).send(16_000).toString(), s)
  refused('messages', '{"model":"m","model":"n","max_tokens":5,"messages":[]}', /each field once/)
  refused('messages', '{"model":"m","max_tokens":5,"max_tokens":99000,"messages":[]}')
  refused('messages', JSON.stringify(say(), null, 1))
})

test('messages: what could cost more than its text and the saved price show is refused, always as 403', () => {
  for (const over of [{ speed: 'fast' }, { inference_geo: 'us' }, { service_tier: 'auto' }, { mcp_servers: [] }, { container: 'x' }, { fallbacks: [] }, { something: 1 }, { max_tokens: undefined }, { max_tokens: 16_001 }, { context_management: { edits: [{ type: 'compact_20260112' }] } }, { context_management: { x: 1 } },
    { cache_control: { type: 'ephemeral', ttl: '1h' } }, { system: [{ type: 'text', text: 'x', cache_control: { type: 'ephemeral', ttl: '1h' } }] }, { messages: 'x' }, { messages: [null] }, { system: 5 }]) refused('messages', say(over))
  refused('messages', say({ max_tokens: 0 }), /max_tokens/, 400)
  for (const t of [{ type: 'web_search_20250305', name: 'web_search' }, { type: 'code_execution_20250825', name: 'x' }, { type: 'mcp_toolset' }, { name: 'f', cache_control: { type: 'ephemeral', ttl: '1h' } }, {}, null]) refused('messages', say({ tools: [t] }))
  for (const p of [{ type: 'image', source: { type: 'url', url: 'https://x' } }, { type: 'image', source: { type: 'file', file_id: 'x' } }, { type: 'image' }, { type: 'document', source: { type: 'url', url: 'x' } }, { type: 'container_upload' }, { type: 'server_tool_use' }, { type: 'web_search_tool_result' },
    { type: 'text', text: 'x', cache_control: { type: 'ephemeral', ttl: '1h' } }, { type: 'tool_result', content: [{ type: 'image', source: { type: 'url', url: 'x' } }] }, { type: 'document', source: { type: 'content', content: [{ type: 'image', source: { type: 'url' } }] } }]) refused('messages', part(p))
})

test('messages: the bound is the count of the provider when there is one; a picture counts at its most, a document only by the count', () => {
  const c = check('messages', part({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG } })), plain = Buffer.byteLength(JSON.stringify(part({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG } })))
  assert.equal(inputBound(c, null), plain + 4784 + 2000)
  c.whole!.counted = 1234
  assert.equal(inputBound(c, null), 1234)
  assert.equal(inputBound(c, null, true), plain + 4784 + 2000)
  c.whole!.counted = 1e9
  assert.equal(inputBound(c, null), plain + 4784 + 2000)
  const d = check('messages', part({ type: 'tool_result', tool_use_id: 'a', content: [{ type: 'document', source: { type: 'base64', data: 'x' } }] }))
  assert.throws(() => inputBound(d, null), (e) => e instanceof Refused && e.status === 403)
  d.whole!.counted = 90_000
  assert.equal(inputBound(d, null), 90_000)
  assert.deepEqual(Object.keys(JSON.parse(d.whole!.ask.toString())), ['model', 'messages'])
})

const read = (f: Format, text: string) => { const m = FORMATS[f].meter(PRICE); const out = m.feed(Buffer.from(text)); const e = m.end(); return { ...e, out: out + e.rest } }
const event = (v: { type: string }) => `event: ${v.type}\ndata: ${JSON.stringify(v)}\n\n`

test('messages meter: the start has what went in, the end what came out; what has another price keeps the reserve', () => {
  const start = (usage: object) => event({ type: 'message_start', message: { usage } } as never), end = (usage: object) => event({ type: 'message_delta', delta: {}, usage } as never)
  const base = { input_tokens: 10, cache_read_input_tokens: 5, cache_creation_input_tokens: 3, output_tokens: 1 }
  assert.deepEqual(read('messages', start(base) + end({ output_tokens: 40 })).used, { prompt: 18, cached: 5, write: 3, output: 40 })
  assert.deepEqual(read('messages', start(base) + end({ output_tokens: 40, input_tokens: 20, cache_read_input_tokens: null })).used, { prompt: 28, cached: 5, write: 3, output: 40 })
  assert.equal(read('messages', start(base)).used, null)
  assert.equal(read('messages', end({ output_tokens: 40 })).used, null)
  for (const more of [{ cache_creation: { ephemeral_1h_input_tokens: 3 } }, { server_tool_use: { web_search_requests: 1 } }, { service_tier: 'priority' }, { speed: 'fast' }]) assert.equal(read('messages', start({ ...base, ...more }) + end({ output_tokens: 40 })).used, null, JSON.stringify(more))
  assert.deepEqual(read('messages', start({ ...base, inference_geo: 'us' }) + end({ output_tokens: 40 })).used, { prompt: 20, cached: 6, write: 4, output: 44 })
})

test('an error on the way is told in our words, as an event of that format', () => {
  const m = read('messages', event({ type: 'error', error: { type: 'overloaded_error', message: 'SENTINEL' } } as never))
  assert.match(m.out, /^event: error\ndata: \{"type":"error","error":\{"type":"api_error","message":"The model answered with a server error\."\}\}\n/)
  const r = read('responses', event({ type: 'response.failed', response: { error: { code: 'rate_limit_exceeded', message: 'SENTINEL' }, usage: { input_tokens: 5, output_tokens: 1 } } } as never))
  assert.match(r.out, /^event: error\ndata: \{"type":"error","code":"429","message":"The model gets too many calls/)
  const g = read('gemini', 'data: {"error":{"code":503,"message":"SENTINEL","status":"UNAVAILABLE"}}\n\n')
  assert.match(g.out, /"code":503.*"status":"UNAVAILABLE"/)
  assert.doesNotMatch(m.out + r.out + g.out, /SENTINEL/)
})

test('gemini meter: the last count that comes with an end; thinking and what a tool brought in are in it', () => {
  const piece = (usageMetadata: object, finishReason?: string) => `data: ${JSON.stringify({ candidates: [{ content: {}, ...(finishReason ? { finishReason } : {}) }], usageMetadata })}\n\n`
  assert.equal(read('gemini', piece({ promptTokenCount: 10, candidatesTokenCount: 4, totalTokenCount: 14 })).used, null)
  assert.deepEqual(read('gemini', piece({ promptTokenCount: 10, totalTokenCount: 12 }) + piece({ promptTokenCount: 10, cachedContentTokenCount: 4, candidatesTokenCount: 4, thoughtsTokenCount: 6, totalTokenCount: 20 }, 'STOP')).used, { prompt: 10, cached: 4, write: 6, output: 10 })
  assert.deepEqual(read('gemini', 'data: {"promptFeedback":{"blockReason":"SAFETY"},"usageMetadata":{"promptTokenCount":10,"totalTokenCount":10}}\n\n').used, { prompt: 10, cached: 0, write: 10, output: 0 })
})
