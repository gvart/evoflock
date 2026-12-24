import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, request, type IncomingMessage } from 'node:http'
import { mkdtempSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { saveBound } from '../src/bounds.ts'
import { callerAt, checkClaude, checkOther } from '../src/claude-way.ts'
import { assign, normalUrl, saveModel } from '../src/models.ts'
import { startRelay } from '../src/relay.ts'
import { untouched } from './fixtures/spend.ts'

const body = (o: object = {}) => ({ model: 'claude-x', max_tokens: 10, messages: [{ role: 'user', content: 'hi' }], ...o })
const refusedBy = (o: object) => { try { checkClaude(Buffer.from(JSON.stringify(o))); return null } catch (err) { return (err as { status: number }).status } }

/** A stand-in for Anthropic, and the relay before it, on this computer: whoever calls from here is creature 1. */
async function world(t: TestContext) {
  const got: { url: string; headers: IncomingMessage['headers']; body: string }[] = []
  const server = createServer((req, res) => {
    let b = ''
    req.on('data', (c) => { b += c }).on('end', () => {
      got.push({ url: req.url!, headers: req.headers, body: b })
      res.writeHead(200, { 'content-type': 'text/event-stream', 'anthropic-ratelimit-unified-5h-utilization': '0.4', 'set-cookie': 'a=b', 'request-id': 'r1' })
      res.end('event: message_stop\n\n')
    })
  })
  await once(server.listen(0, '127.0.0.1'), 'listening')
  const at = `127.0.0.1:${(server.address() as AddressInfo).port}`, dir = mkdtempSync(join(tmpdir(), 'way-'))
  const log = t.mock.method(console, 'log', () => {})
  const relay = await startRelay({ dir, port: 0, host: '127.0.0.1', spend: untouched, keyOf: () => null, reach: (u) => (u === 'https://api.anthropic.com' ? `http://${at}` : u) })
  t.after(async () => { await relay.close(); server.closeAllConnections(); server.close() })
  const call = async (path: string, b: string | object, headers: Record<string, string> = { authorization: 'Bearer sk-ant-oat01-x' }) => {
    const req = request({ port: relay.port, host: '127.0.0.1', agent: false, method: 'POST', path, headers: { 'content-type': 'application/json', ...headers } })
    req.end(typeof b === 'string' ? b : JSON.stringify(b))
    const [res] = await once(req, 'response') as [IncomingMessage]
    let text = ''
    for await (const c of res) text += c
    return { status: res.statusCode!, headers: res.headers, text }
  }
  return { got, dir, call, log, at }
}

test('a call to Claude goes on with its login to the one address, and comes back with what it says of the plan', async (t) => {
  const w = await world(t)
  saveBound(w.dir, 1, { off: ['internet'], at: 1 })
  const r = await w.call('/claude/v1/messages?beta=true', body({ stream: true }), { authorization: 'Bearer sk-ant-oat01-x', 'anthropic-beta': 'oauth-2025-04-20', cookie: 'x=y', 'x-other': '1' })
  assert.deepEqual([r.status, r.text], [200, 'event: message_stop\n\n'])
  assert.equal(r.headers['anthropic-ratelimit-unified-5h-utilization'], '0.4')
  assert.equal(r.headers['set-cookie'], undefined)
  const [g] = w.got
  assert.deepEqual([g!.url, g!.headers.authorization, g!.headers['anthropic-beta'], g!.headers.cookie, g!.headers['x-other']], ['/v1/messages?beta=true', 'Bearer sk-ant-oat01-x', 'oauth-2025-04-20', undefined, undefined])
  assert.deepEqual(JSON.parse(g!.body), body({ stream: true }))
})

test('this way is only for whoever has no internet, and only leads to these calls', async (t) => {
  const w = await world(t)
  assert.equal((await w.call('/claude/v1/messages', body())).status, 403)
  saveBound(w.dir, 1, { off: ['commands'], at: 1, engine: '0123456789abcdef' })
  assert.equal((await w.call('/claude/v1/messages', body())).status, 403)
  saveBound(w.dir, 1, { off: ['internet'], at: 1 })
  for (const p of ['/claude/v1/files', '/claude/v1/messages/batches', '/claude/v1/messages/../files', '/claude//v1/messages', '/claude/v1/messages?x=1']) assert.equal((await w.call(p, body())).status, 404, p)
  assert.equal((await w.call('/claude/v1/messages', body(), {})).status, 401)
  assert.equal((await w.call('/claude/v1/messages', body({ tools: [{ type: 'web_search_20250305', name: 'web_search' }] }))).status, 403)
  assert.equal(w.got.length, 0)
  assert.ok(w.log.mock.calls.every((c) => !JSON.stringify(c.arguments).includes('hi')))
})

test('nothing goes on that Anthropic would fetch or run elsewhere; what the creature runs itself does', () => {
  for (const ok of [body(), body({ tools: [{ name: 'Read', input_schema: {} }, { type: 'custom', name: 'x', input_schema: {} }, { type: 'bash_20250124', name: 'bash' }] }),
    body({ messages: [{ role: 'assistant', content: [{ type: 'tool_use', id: '1', name: 'x', input: { source: { type: 'url', url: 'https://a.b' } } }] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: '1', content: 'https://a.b' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: '' } }] }] })]) assert.equal(refusedBy(ok), null, JSON.stringify(ok))
  for (const bad of [
    ...['web_search_20250305', 'web_fetch_20250910', 'code_execution_20250522', 'mcp_toolset', 'something_new'].map((type) => body({ tools: [{ type, name: 'x' }] })),
    body({ mcp_servers: [] }), body({ container: 'x' }), body({ a_new_field: 1 }),
    body({ messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'url', url: 'https://a.b/?secret' } }] }] }),
    body({ messages: [{ role: 'user', content: [{ type: 'tool_result', tool_use_id: '1', content: [{ type: 'document', source: { type: 'url', url: 'https://a.b' } }] }] }] }),
    body({ system: [{ type: 'document', source: { type: 'file', file_id: 'f' } }] }),
  ]) assert.equal(refusedBy(bad), 403, JSON.stringify(bad))
  // two fields with one name: which of them would count?
  assert.throws(() => checkClaude(Buffer.from('{"tools":[{"type":"web_search_20250305"}],"tools":[]}')), /each field once/)
})

test('a model of another provider does not fetch for it either', () => {
  const no = (format: Parameters<typeof checkOther>[0], v: object) => { try { checkOther(format, Buffer.from(JSON.stringify(v))); return false } catch { return true } }
  for (const [f, v] of [
    ['chat', { plugins: [{ id: 'web' }] }], ['chat', { model: 'a/b:online' }], ['chat', { web_search_options: {} }], ['chat', { tools: [{ type: 'openrouter:web_search' }] }],
    ['chat', { messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://a.b/x.png' } }] }] }],
    ['responses', { tools: [{ type: 'web_search' }] }], ['responses', { input: [{ role: 'user', content: [{ type: 'input_image', image_url: 'https://a.b' }] }] }],
    ['gemini', { tools: [{ googleSearch: {} }] }], ['gemini', { tools: [{ functionDeclarations: [], urlContext: {} }] }], ['gemini', { contents: [{ parts: [{ fileData: { fileUri: 'https://a.b' } }] }] }],
    ['messages', { tools: [{ type: 'web_fetch_20250910', name: 'x' }] }],
  ] as const) assert.ok(no(f, v), JSON.stringify(v))
  for (const [f, v] of [
    ['chat', { tools: [{ type: 'function', function: { name: 'x' } }], messages: [{ role: 'user', content: 'see https://a.b' }, { role: 'assistant', content: null, tool_calls: [{ id: '1', type: 'function', function: { name: 'x', arguments: '{"url":"https://a.b"}' } }] }, { role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } }] }] }],
    ['responses', { tools: [{ type: 'function', name: 'x' }], input: [{ type: 'function_call', arguments: '{"url":"https://a.b"}' }] }],
    ['gemini', { tools: [{ functionDeclarations: [{ name: 'x' }] }], contents: [{ parts: [{ functionCall: { name: 'x', args: { url: 'https://a.b' } } }, { functionResponse: { name: 'x', response: { url: 'https://a.b' } } }] }] }],
    ['messages', { tools: [{ name: 'x', input_schema: {} }], messages: [{ role: 'assistant', content: [{ type: 'tool_use', input: { url: 'https://a.b' } }] }] }],
  ] as const) assert.ok(!no(f, v), JSON.stringify(v))
})

test('the relay asks that of the calls to a model it was given, once the internet is off', async (t) => {
  const w = await world(t)
  saveModel(w.dir, { id: 'a', name: 'a', provider: 'local', modelId: 'a:8b', deepId: null, baseUrl: normalUrl(w.at), keyEnd: null, contextWindow: null, test: null })
  const { token } = assign(w.dir, 2, 'a'), call = { model: 'a:8b', messages: [], plugins: [{ id: 'web' }] }, auth = { authorization: `Bearer ${token}` }
  assert.equal((await w.call('/v1/chat/completions', call, auth)).status, 200)
  saveBound(w.dir, 2, { off: ['internet'], at: 1 })
  assert.equal((await w.call('/v1/chat/completions', call, auth)).status, 403)
  assert.equal((await w.call('/v1/chat/completions', { model: 'a:8b', messages: [] }, auth)).status, 200)
})

test('who calls is known by the network it calls from', () => {
  assert.deepEqual(['10.90.7.2', '::ffff:10.90.12.3', '127.0.0.1', '::1', '192.168.1.4', '10.91.7.2', undefined].map(callerAt), [7, 12, 1, 1, null, null, null])
})
