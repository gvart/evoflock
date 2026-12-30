// What a service says of a key when it is tried.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { foundIn, tooLittle } from '../src/connection-found.ts'

const of = (kind: string, v: unknown) => foundIn(kind, JSON.stringify(v))

test('whose key it is and what is left is said, and nothing is made up', () => {
  assert.deepEqual(of('elevenlabs', { subscription: { character_count: 1500, character_limit: 10_000 } }), { say: 'It works. 8,500 of 10,000 credits are left this month.' })
  assert.equal(of('telegram', { ok: true, result: { username: 'moss_bot' } }).say, 'It works. The bot is @moss_bot.')
  assert.equal(of('replicate', { username: 'robin' }).say, 'It works. Signed in as robin.')
  for (const v of [{}, null, [], 'x', { subscription: null }, { username: 7 }]) for (const kind of ['elevenlabs', 'telegram', 'replicate', 'huggingface', 'homeassistant', 'constructor']) assert.deepEqual(of(kind, v), { say: 'It works.' })
  assert.equal(foundIn('replicate', '<html>').say, 'It works.')
})
test('what comes from the service is short and on one line', () => assert.equal(of('mastodon', { acct: `a\n\u202eb${'x'.repeat(200)}` }).say.length < 110, true))
test('a key that may change things is warned about, one that only reads is not', () => {
  const role = (r: string) => of('huggingface', { name: 'robin', auth: { accessToken: { role: r } } }).warn
  assert.match(role('write')!, /only reads/)
  assert.equal(role('read'), undefined)
})
test('a right key that may not read the account is told apart from a wrong one', () => {
  assert.match(tooLittle('elevenlabs', '{"detail":{"status":"missing_permissions"}}')!, /knows this key/)
  assert.equal(tooLittle('elevenlabs', '{"detail":{"status":"invalid_api_key"}}'), null)
})
