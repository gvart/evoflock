import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { KeyRefused, listed, look, LookError } from '../src/look.ts'
import { INSTALLED, OPENROUTER, TERRA } from './fixtures/prices.ts'

const KEY = 'sk-SENTINEL-key-9876'
const dir = mkdtempSync(join(tmpdir(), 'lists-'))
for (const [f, v] of Object.entries(INSTALLED)) writeFileSync(join(dir, f), JSON.stringify(v))
async function server(fn: RequestListener) {
  const asked: { url?: string; headers: Record<string, unknown> }[] = []
  const s = createServer((req, res) => { asked.push({ url: req.url, headers: req.headers }); fn(req, res) })
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  return { at: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, asked, close: () => { s.closeAllConnections(); return new Promise((r) => s.close(r)) } }
}

test('look at OpenRouter gives windows and prices, also from a list of several megabytes', async () => {
  const s = await server((_q, r) => r.end(JSON.stringify({ ...OPENROUTER, more: 'x'.repeat(3 * 1024 * 1024) })))
  try {
    const all = await look(s.at, KEY, 5000, 'openrouter', dir)
    assert.deepEqual(all[0], { id: 'z/plain', contextWindow: 262_144, thinks: true, price: { input: 0.28, cached: 0.028, write: 0.28, output: 0.42 } })
    assert.deepEqual(s.asked.map((a) => [a.url, a.headers.authorization]), [['/models', `Bearer ${KEY}`]])
    assert.deepEqual((await listed('openrouter', ['z/free', 'z/gone'], null, { base: s.at })).map((m) => m.id), ['z/free'])
    assert.equal(s.asked[1]!.headers.authorization, undefined, 'without a key, the public list')
  } finally { await s.close() }
})

test('look at Gemini reads its own list, with its own header; prices come from the installed list', async () => {
  const s = await server((_q, r) => r.end(JSON.stringify({ models: [
    { name: 'models/gemini-3.8-flash', inputTokenLimit: 1_000_000, thinking: true, supportedGenerationMethods: ['generateContent', 'countTokens'] },
    { name: 'models/gemini-new', inputTokenLimit: 5000, supportedGenerationMethods: ['generateContent'] },
    { name: 'models/embedding-1', inputTokenLimit: 5000, supportedGenerationMethods: ['embedContent'] }, { name: 5 }, null] })))
  try {
    assert.deepEqual(await look(s.at, KEY, 5000, 'gemini', dir), [
      { id: 'gemini-3.8-flash', contextWindow: 1_000_000, thinks: true, price: { input: 1.5, cached: 0.15, write: 1.5, output: 7.5 } },
      { id: 'gemini-new', contextWindow: 5000, price: null }])
    assert.deepEqual([s.asked.length, s.asked[0]!.url, s.asked[0]!.headers['x-goog-api-key'], s.asked[0]!.headers.authorization], [1, '/models?pageSize=1000', KEY, undefined])
  } finally { await s.close() }
})

test('Google says that a key is wrong with the status of a bad call', async () => {
  const say = (reason: string) => server((_q, r) => { r.statusCode = 400; r.end(JSON.stringify({ error: { code: 400, status: 'INVALID_ARGUMENT', message: 'x', details: [{ reason }] } })) })
  const bad = await say('API_KEY_INVALID'), other = await say('OTHER')
  try {
    await assert.rejects(look(bad.at, KEY, 5000, 'gemini', dir), KeyRefused)
    await assert.rejects(look(other.at, KEY, 5000, 'gemini', dir), (e) => e instanceof LookError && !(e instanceof KeyRefused))
  } finally { await bad.close(); await other.close() }
})

test('look at OpenAI gives ids, with window and price from the installed list; at Claude the key has its own header', async () => {
  const s = await server((q, r) => r.end(JSON.stringify({ data: q.url!.startsWith('/v1/') ? [{ id: 'claude-x', max_input_tokens: 200_000 }] : [{ id: 'gpt-6.1-terra' }, { id: 'gpt-new' }] })))
  try {
    assert.deepEqual(await look(s.at, KEY, 5000, 'openai', dir), [{ id: 'gpt-6.1-terra', contextWindow: 272_000, thinks: true, price: TERRA }, { id: 'gpt-new', contextWindow: null, price: null }])
    assert.deepEqual(await look(s.at, KEY, 5000, 'anthropic', dir), [{ id: 'claude-x', contextWindow: 200_000, price: null }])
    const [o, a] = s.asked
    assert.deepEqual([o!.url, o!.headers.authorization], ['/models', `Bearer ${KEY}`])
    assert.deepEqual([a!.url, a!.headers['x-api-key'], a!.headers['anthropic-version'], a!.headers.authorization], ['/v1/models?limit=1000', KEY, '2023-06-01', undefined])
  } finally { await s.close() }
})

test('prices of the installed list need no network', async () => {
  assert.deepEqual((await listed('openai', ['gpt-6.1-terra', 'x'], KEY, { dir })).map((m) => m.price), [TERRA])
})

test('an empty list at OpenRouter is one that could not be read', async () => {
  for (const body of ['{"data":[]}', '{"data":[{"id":5}]}']) {
    const s = await server((_q, r) => r.end(body))
    try { await assert.rejects(listed('openrouter', ['z/plain'], null, { base: s.at }), /list of models/) } finally { await s.close() }
  }
})

/** A list with one model at this price for a token of input. */
const priced = (prompt: string) => JSON.stringify({ data: [{ ...OPENROUTER.data[0], pricing: { prompt, completion: '0.000001' } }] })
test('prices at OpenRouter are read with the key, and each key has its own', async () => {
  const s = await server((q, r) => r.end(priced(q.headers.authorization === `Bearer ${KEY}` ? '0.000000105' : q.headers.authorization ? '0.0000002' : '0.000000084')))
  try {
    const input = async (key: string | null) => (await listed('openrouter', ['z/plain'], key, { base: s.at }))[0]!.price!.input
    assert.deepEqual([await input(KEY), await input('sk-other'), await input(null), await input(KEY)], [0.105, 0.2, 0.084, 0.105])
    assert.deepEqual([...new Set(s.asked.map((a) => a.url))], ['/models'])
  } finally { await s.close() }
})

test('the public list is used only when what the key gets is no list, and the log says so without the key', async (t) => {
  const said: string[] = []
  t.mock.method(console, 'error', (...a: unknown[]) => { said.push(a.join(' ')) })
  for (const bad of ['{"data":[]}', '{"oops":1}', 'hm']) {
    const s = await server((q, r) => r.end(q.headers.authorization ? bad : priced('0.000000084')))
    try { const l = await listed('openrouter', ['z/plain'], KEY, { base: s.at }); assert.deepEqual([l[0]!.price!.input, l.open], [0.084, true], bad); assert.equal((await listed('openrouter', ['z/plain'], null, { base: s.at })).open, undefined) } finally { await s.close() }
  }
  assert.equal(said.length, 3)
  for (const l of said) assert.match(l, /^the price list of openrouter could not be read with a key/)
  for (const status of [401, 403, 404, 500, 302]) {
    const s = await server((_q, r) => { r.writeHead(status, { location: 'http://127.0.0.1:1/x' }); r.end(`no ${KEY}`) })
    try {
      const err = await listed('openrouter', ['z/plain'], KEY, { base: s.at }).then(() => null, (e: Error) => e)
      assert.deepEqual([err instanceof KeyRefused, s.asked.length], [status === 401 || status === 403, 1], String(status))
      assert.doesNotMatch(err!.message, /SENTINEL/)
    } finally { await s.close() }
  }
  const err = await listed('openrouter', ['z/plain'], `${KEY}\n\u2713`, { base: 'http://127.0.0.1:1' }).then(() => null, (e: Error) => e)
  assert.doesNotMatch(err!.message, /SENTINEL/, 'nor what the machine says of a key it cannot send')
  assert.doesNotMatch(said.join(), /SENTINEL/)
})

test('a provider that can’t be reached is about the internet here, not about its address', async () => {
  const s = await server(() => undefined), { at } = s
  await s.close()
  await assert.rejects(look(at, KEY, 5000, 'openai', dir), (e: Error) => e instanceof LookError && /check the internet/.test(e.message))
  await assert.rejects(look(at, null, 5000), /is the server running/)
})
