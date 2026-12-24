import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fromInstalled, fromOpenRouter, higher } from '../src/prices.ts'
import { BAD_LISTS, INSTALLED, OPENROUTER, TERRA } from './fixtures/prices.ts'

const one = (id: string) => fromOpenRouter(OPENROUTER).find((m) => m.id === id)!
const folder = (files: Record<string, unknown>) => {
  const d = mkdtempSync(join(tmpdir(), 'prices-'))
  for (const [f, v] of Object.entries(files)) writeFileSync(join(d, f), typeof v === 'string' ? v : JSON.stringify(v))
  return d
}

test('an OpenRouter price in dollars per token becomes dollars per million, with the dearest override', () => {
  assert.deepEqual(one('z/plain'), { id: 'z/plain', contextWindow: 262_144, thinks: true, price: { input: 0.28, cached: 0.028, write: 0.28, output: 0.42 } })
  // half price by night, and dearer when long; the second leaves the cache out, so the base's counts
  assert.deepEqual(one('z/night').price, { input: 5, cached: 0.25, write: 6.25, output: 20 })
  assert.deepEqual(one('z/thinker').price, { input: 1, cached: 1, write: 1, output: 9, call: 0.01 }, 'the dearer of writing and thinking, and a price for each call')
  assert.deepEqual(one('z/free').price, { input: 0, cached: 0, write: 0, output: 0 })
})

test('whether a model understands pictures is said by both lists, and left out where they do not say', () => {
  const pictures = (more: object) => fromOpenRouter({ data: [{ id: 'g', ...more }] })[0]!.pictures
  assert.deepEqual([pictures({ architecture: { input_modalities: ['text', 'image'] } }), pictures({ architecture: { input_modalities: ['text'] } }), pictures({})], [true, false, undefined])
  const dir = folder({ 'openai.json': { a: { 'chat:x': { type: 'chat', id: 'x', input: ['text', 'image'] }, 'chat:y': { type: 'chat', id: 'y', input: ['text'] } } } })
  assert.deepEqual(fromInstalled('openai', dir).map((m) => m.pictures), [true, false])
})

test('an OpenRouter model with no fixed price, or one that is not a price, has none', () => {
  for (const id of ['z/auto', 'z/auto-at-night', 'z/odd', 'z/none', 'z/odd-override']) assert.equal(one(id).price, null, id)
  assert.deepEqual(['z/auto', 'z/auto-at-night', 'z/odd', 'z/none', 'z/plain'].map((id) => one(id).varies), [true, true, undefined, undefined, undefined], 'and it says which of them have none on purpose')
  for (const v of BAD_LISTS) assert.deepEqual(fromOpenRouter(v), [])
})

test('a price for storing below the one for reading comes on top of it: Google\'s, by its real numbers', () => {
  const price = (pricing: object) => fromOpenRouter({ data: [{ id: 'g', pricing }] })[0]!
  const flash = { prompt: '0.000000825', completion: '0.000004125', input_cache_read: '0.0000000825', input_cache_write: '0.000000041667' }
  assert.deepEqual(price(flash).price, { input: 0.825, cached: 0.0825, write: 0.866667, output: 4.125 })
  assert.equal(price({ ...flash, overrides: [{ min_prompt_tokens: 200000, prompt: '0.00000165' }] }).price!.write, 1.691667)
  assert.equal(price({ ...flash, input_cache_write: '0.000001' }).price!.write, 1, 'one above it stands alone')
  assert.equal(price({ ...flash, input_cache_write: '0.000000825' }).price!.write, 0.825)
})

test('a part that is -1 means no fixed price, one that cannot be read no usable price', () => {
  const read = (part: object) => { const { price, varies } = fromOpenRouter({ data: [{ id: 'g', pricing: { prompt: '0.000001', completion: '0.000002', ...part } }] })[0]!; return [price, varies] }
  for (const k of ['prompt', 'completion', 'internal_reasoning', 'input_cache_read', 'input_cache_write', 'request']) {
    assert.deepEqual(read({ [k]: '-1' }), [null, true], k)
    assert.deepEqual(read({ [k]: 'x' }), [null, undefined], k)
    assert.deepEqual(read({ overrides: [{ [k]: '-1' }] }), [null, true], k)
    assert.deepEqual(read({ overrides: [{ [k]: 'x' }] }), [null, undefined], k)
  }
})

test('the installed list gives gpt-6.1-terra with its long rate; a missing or broken file gives an empty list', () => {
  const dir = folder(INSTALLED)
  assert.deepEqual(fromInstalled('openai', dir), [{ id: 'gpt-6.1-terra', contextWindow: 272_000, thinks: true, price: TERRA, plainTools: true }])
  assert.deepEqual(fromInstalled('gemini', dir), [
    { id: 'gemini-3.8-flash', contextWindow: 1_048_576, thinks: true, price: { input: 1.5, cached: 0.15, write: 1.5, output: 7.5 } },
    { id: 'gemma-4-31b-it', contextWindow: 262_144, thinks: false, price: null },
  ], 'no price for storing is the price for reading; nothing at all is not known')
  assert.deepEqual(fromInstalled('anthropic', dir), [])
  for (const text of ['', '{', 'null', '[]', '7', '{"openai-responses":[1,null,"x"]}', '{"openai-responses":null}']) assert.deepEqual(fromInstalled('openai', folder({ 'openai.json': text })), [], text)
  const odd = (cost: unknown) => fromInstalled('openai', folder({ 'openai.json': { x: { 'chat:a': { type: 'chat', id: 'a', cost } } } }))[0]!.price
  for (const c of [undefined, {}, { input: '1', output: 2 }, { input: 1, output: -2 }, { input: 1, output: 2, tiers: [{ input: 2, output: 3 }] }, { input: 1, output: 2, tiers: {} }]) assert.equal(odd(c), null, JSON.stringify(c))
})

test('a long price that begins at no whole number of tokens above 0 makes the whole price unusable', () => {
  const tier = (inputTokensAbove: unknown) => fromInstalled('openai', folder({ 'openai.json': { x: { 'chat:a': { type: 'chat', id: 'a', cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0, tiers: [{ inputTokensAbove, input: 2, output: 3 }] } } } } }))[0]!.price
  assert.equal(tier(200_000)!.over!.above, 200_000)
  for (const n of [200_000.5, 0, -1, '200000', null, undefined]) assert.equal(tier(n), null, String(n))
})

test('of two prices the higher counts, field by field; one that is not known changes nothing', () => {
  const a = { input: 1, cached: 0.5, write: 2, output: 5 }, b = { input: 2, cached: 0.1, write: 1, output: 6, call: 0.01 }
  assert.deepEqual(higher(a, b), { input: 2, cached: 0.5, write: 2, output: 6, call: 0.01 })
  assert.deepEqual([higher(a, null), higher(null, b), higher(null, null)], [a, b, null])
  assert.deepEqual(higher(TERRA, TERRA), TERRA)
  assert.deepEqual(higher(a, { ...a, over: { above: 100, input: 9, cached: 0.1, write: 1, output: 1 } })!.over, { above: 100, input: 9, cached: 0.5, write: 2, output: 5 })
  assert.equal(higher({ ...a, over: { above: 100, ...a } }, { ...a, over: { above: 50, ...a } })!.over!.above, 50)
})

test('what Gemini 4 stores is never cheaper than a quarter more than reading, whatever the installed list says', () => {
  const chat = (id: string, cost: object) => ({ [`chat:${id}`]: { type: 'chat', id, contextWindow: 1_000_000, cost } })
  const dir = folder({ 'google.json': { a: { ...chat('gemini-4-pro', { input: 2, output: 12, cacheRead: 0.2, cacheWrite: 0, tiers: [{ inputTokensAbove: 200_000, input: 4, output: 18, cacheRead: 0.4, cacheWrite: 0 }] }), ...chat('gemini-3.8-flash', { input: 1, output: 3, cacheRead: 0.1, cacheWrite: 0 }) } } })
  const [pro, flash] = fromInstalled('gemini', dir)
  assert.deepEqual([pro!.price!.write, pro!.price!.over!.write, flash!.price!.write], [2.5, 5, 1])
})
