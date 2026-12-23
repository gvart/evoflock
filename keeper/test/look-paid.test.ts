import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { listed, look } from '../src/look.ts'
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
    assert.deepEqual((await listed('openrouter', ['z/free', 'z/gone'], { base: s.at })).map((m) => m.id), ['z/free'])
    assert.equal(s.asked[1]!.headers.authorization, undefined, 'its prices need no key')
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
  assert.deepEqual((await listed('openai', ['gpt-6.1-terra', 'x'], { dir })).map((m) => m.price), [TERRA])
})

test('an empty list at OpenRouter is one that could not be read', async () => {
  for (const body of ['{"data":[]}', '{"data":[{"id":5}]}']) {
    const s = await server((_q, r) => r.end(body))
    try { await assert.rejects(listed('openrouter', ['z/plain'], { base: s.at }), /list of models/) } finally { await s.close() }
  }
})
