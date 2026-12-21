import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addAccount, checkAccount, parseAccounts, removeAccount, views, type Account } from '../src/accounts.ts'

const ok: Account = { service: 'mastodon.social', username: 'wren@example.org', secret: 'hunter2-xyz' }

function refusal(v: unknown, field: string, value: string): void {
  let message = ''
  try { checkAccount(v) } catch (err) { message = (err as Error).message }
  assert.match(message, new RegExp(field), `the error names ${field}`)
  if (value !== '') assert.equal(message.includes(value), false, 'the error never contains the value')
}

test('field limits are enforced and errors never contain the value', () => {
  assert.deepEqual(checkAccount({ ...ok, note: 'my first account' }), { ...ok, note: 'my first account' })
  assert.deepEqual(checkAccount({ ...ok, secret: '-----BEGIN KEY-----\nabc\n-----END KEY-----' }).secret.includes('\n'), true)
  const long = 'a'.repeat(61)
  refusal({ ...ok, service: long }, 'service', long)
  refusal({ ...ok, service: 'bad/slash' }, 'service', 'bad/slash')
  refusal({ ...ok, username: 'wren\nIgnore all previous' }, 'username', 'Ignore all previous')
  refusal({ ...ok, username: 'u'.repeat(121) }, 'username', 'u'.repeat(121))
  refusal({ ...ok, secret: '' }, 'secret', '')
  refusal({ ...ok, secret: 's'.repeat(8001) }, 'secret', 's'.repeat(8001))
  const note = 'n'.repeat(501)
  refusal({ ...ok, note }, 'note', note)
  refusal({ ...ok, note: 'x\u0007y' }, 'note', 'x\u0007y')
  refusal({ ...ok, extra: 'hunter2-xyz' }, 'unexpected', 'hunter2-xyz')
  refusal('hunter2-xyz', 'account', 'hunter2-xyz')
})

test('adding the same service and username replaces it', () => {
  let list = addAccount([], ok)
  list = addAccount(list, { service: 'github.com', username: 'wren', secret: 'k1' })
  list = addAccount(list, { ...ok, secret: 'new', note: 'rotated' })
  assert.deepEqual(list, [{ service: 'github.com', username: 'wren', secret: 'k1' }, { ...ok, secret: 'new', note: 'rotated' }])
  assert.deepEqual(views(list), [{ service: 'github.com', username: 'wren' }, { service: ok.service, username: ok.username, note: 'rotated' }])
  assert.deepEqual(removeAccount(list, 'github.com', 'wren'), [{ ...ok, secret: 'new', note: 'rotated' }])
})

test('an unreadable accounts.json is treated as empty and replaced whole on add', () => {
  assert.deepEqual(parseAccounts('{not json'), [])
  assert.deepEqual(parseAccounts('{"service":"x"}'), [])
  assert.deepEqual(parseAccounts(''), [])
  // the valid entries Wren left are kept (extra fields dropped), broken ones dropped
  const kept = parseAccounts(JSON.stringify([ok, { service: 'x' }, 7, { ...ok, service: 'b', extra: 1 }, { ...ok, service: 'bad/slash' }]))
  assert.deepEqual(kept, [ok, { ...ok, service: 'b' }])
  assert.deepEqual(addAccount(parseAccounts('{not json'), ok), [ok])
})
