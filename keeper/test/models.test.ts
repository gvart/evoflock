import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assign, assignmentOf, byToken, givenTo, groupId, keyReader, normalUrl, putGiven, readModels, removeModel, saveKey, saveModel, tempToken, unassign, type ModelEntry } from '../src/models.ts'

const dir = () => mkdtempSync(join(tmpdir(), 'models-'))
const entry = (id: string, over: Partial<ModelEntry> = {}): ModelEntry => ({
  id, name: `The ${id}`, provider: 'local', modelId: `${id}:8b`, deepId: null, baseUrl: 'http://10.0.0.5:11434/v1', keyEnd: null, contextWindow: null, test: null, ...over,
})

test('a saved model is kept whole, replaced by its id, and nothing beside its own fields is written', () => {
  const k = dir()
  assert.deepEqual(readModels(k), [])
  const a = entry('a', { deepId: 'a:70b', keyEnd: '1234', contextWindow: 32768, test: { at: 5, answered: true, tools: false, error: null } })
  saveModel(k, { ...a, key: 'sk-secret' } as ModelEntry)
  saveModel(k, entry('b'))
  assert.deepEqual(readModels(k), [a, entry('b')])
  saveModel(k, entry('a', { name: 'New' }))
  assert.deepEqual(readModels(k).map((m) => m.name), ['New', 'The b'])
  assert.doesNotMatch(readFileSync(join(k, 'models.json'), 'utf8'), /sk-secret/)
  assert.throws(() => saveModel(k, entry('b', { modelId: '' })), /needs/)
  assert.equal(readModels(k).length, 2)
  assert.equal(statSync(join(k, 'models.json')).mode & 0o777, 0o640)
  assert.deepEqual(readdirSync(k), ['models.json'], 'no temporary file is left')
})

test('a creature keeps its token when it is given another model', () => {
  const k = dir()
  saveModel(k, entry('a')); saveModel(k, entry('b'))
  assert.equal(assignmentOf(k, 2), null)
  const { token } = assign(k, 2, 'a')
  assert.match(token, /^[0-9a-f]{64}$/)
  assert.equal(assignmentOf(k, 2), 'a')
  assert.deepEqual(byToken(k, token), { creature: 2, model: entry('a') })
  assert.equal(assign(k, 2, 'b').token, token)
  assert.equal(byToken(k, token)!.model.id, 'b')
  assert.notEqual(assign(k, 3, 'b').token, token)
  for (const t of ['', 'nope', token.slice(1), `${token}0`, token.replace(/.$/, (c) => (c === '0' ? '1' : '0')), '__proto__', 'é'.repeat(64)]) assert.equal(byToken(k, t), null, t)
  assert.throws(() => assign(k, 2, 'gone'), /no such model/)
  assert.throws(() => assign(k, 0, 'a'), /no such creature/)
  assert.equal(statSync(join(k, 'minds.json')).mode & 0o777, 0o640)
})

test('removeModel refuses while a creature uses it', () => {
  const k = dir()
  saveModel(k, entry('a')); saveModel(k, entry('b'))
  assign(k, 2, 'a')
  assert.throws(() => removeModel(k, 'a'), /in use/)
  assert.equal(readModels(k).length, 2)
  assign(k, 2, 'b')
  assert.throws(() => removeModel(k, 'a'), /in use/, 'the wake that has it may still run')
  putGiven(k, 2, { ...givenTo(k, 2)!, before: undefined })
  removeModel(k, 'a')
  assert.deepEqual(readModels(k).map((m) => m.id), ['b'])
})

test('unassign takes the model and the token away, and the model can then be removed', () => {
  const k = dir()
  saveModel(k, entry('a'))
  const { token } = assign(k, 2, 'a')
  const other = assign(k, 3, 'a').token
  unassign(k, 2); unassign(k, 2)
  assert.equal(assignmentOf(k, 2), null)
  assert.equal(byToken(k, token), null)
  assert.equal(byToken(k, other)?.creature, 3)
  assert.throws(() => removeModel(k, 'a'), /in use/)
  unassign(k, 3)
  removeModel(k, 'a')
  assert.deepEqual(readModels(k), [])
  assert.notEqual((saveModel(k, entry('a')), assign(k, 2, 'a').token), token, 'a new life gets a new token')
})

test('what an earlier write left behind does not stop the next', () => {
  const k = dir()
  mkdirSync(join(k, 'models.json.tmp'))
  saveModel(k, entry('a'))
  assert.equal(readModels(k).length, 1)
})

test('a test token works for its model in another process, until it is ended', () => {
  const k = dir()
  saveModel(k, entry('a'))
  const elsewhere = (token: string) => execFileSync(process.execPath, ['--input-type=module', '-e',
    `import { byToken } from ${JSON.stringify(join(import.meta.dirname, '..', 'src', 'models.ts'))}; console.log(byToken(process.argv[1], process.argv[2])?.model.id ?? null)`, k, token], { encoding: 'utf8' }).trim()
  const one = tempToken(k, 'a'), two = tempToken(k, 'a')
  assert.equal(elsewhere(one.token), 'a')
  one.end(); one.end()
  assert.equal(elsewhere(one.token), 'null')
  assert.equal(byToken(k, two.token)?.model.id, 'a', 'another test goes on')
  removeModel(k, 'a')
  assert.equal(byToken(k, two.token), null)
  assert.throws(() => tempToken(k, 'a'), /no such model/)
})

test('a test token that nobody ended stops after ten minutes, and is cleared away by the next one', () => {
  const k = dir()
  saveModel(k, entry('a'))
  mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
  try {
    const { token } = tempToken(k, 'a')
    mock.timers.tick(10 * 60_000 - 1)
    assert.ok(byToken(k, token))
    mock.timers.tick(1)
    assert.equal(byToken(k, token), null)
    tempToken(k, 'a').end()
    assert.ok(!readFileSync(join(k, 'minds.json'), 'utf8').includes(token))
  } finally { mock.timers.reset() }
})

test('a broken file keeps the last good content; a missing one is empty', () => {
  const k = dir()
  saveModel(k, entry('a'))
  const { token } = assign(k, 2, 'a')
  const keys = join(k, 'keys.json'), keyOf = keyReader(k)
  writeFileSync(keys, '{"a":{"key":"sk-1","url":"u"}}')
  assert.equal(keyOf('a', 'u'), 'sk-1')
  assert.equal(readModels(k).length, 1)
  assert.ok(byToken(k, token))
  for (const f of ['models.json', 'minds.json', 'keys.json']) writeFileSync(join(k, f), '{"half')
  assert.equal(byToken(k, token)?.model.id, 'a')
  assert.equal(keyOf('a', 'u'), 'sk-1')
  for (const f of ['models.json', 'minds.json', 'keys.json']) writeFileSync(join(k, f), 'null')
  assert.equal(byToken(k, token)?.model.id, 'a')
  assert.equal(keyOf('a', 'u'), 'sk-1')
  writeFileSync(keys, '{"a":{"key":"sk-2","url":"u"}}')
  assert.equal(keyOf('a', 'u'), 'sk-2')
  for (const id of ['b', 'toString', '__proto__']) assert.equal(keyOf(id, 'u'), null)
  for (const f of ['models.json', 'minds.json', 'keys.json']) rmSync(join(k, f))
  assert.equal(byToken(k, token), null)
  assert.equal(keyOf('a', 'u'), null)
})

test('a broken file that was never read whole is not written over', () => {
  const k = dir()
  writeFileSync(join(k, 'models.json'), '[{"id":"a"')
  assert.deepEqual(readModels(k), [])
  assert.throws(() => saveModel(k, entry('b')), /models\.json cannot be read/)
  assert.equal(readFileSync(join(k, 'models.json'), 'utf8'), '[{"id":"a"')
})

test('normalUrl: every way to write one address is the same address', () => {
  for (const u of ['http://host:11434', 'http://host:11434/', 'http://host:11434/v1', 'http://host:11434/v1/', ' host:11434 ', 'HTTP://Host:11434/v1//'])
    assert.equal(normalUrl(u), 'http://host:11434/v1', u)
  assert.equal(normalUrl('https://example.org/api'), 'https://example.org/api/v1')
  assert.equal(normalUrl('https://example.org/api/v1'), 'https://example.org/api/v1')
  assert.equal(normalUrl('[::1]:8000'), 'http://[::1]:8000/v1')
  for (const u of ['', '   ', 'ftp://host', 'file:///etc/passwd', 'http://', 'http://me:pw@host', 'http://host/v1?x=1', 'http://host/#y']) assert.throws(() => normalUrl(u), (e: Error) => !e.message.includes('pw'), u)
})

test('a key is given out only for the address it was saved with', () => {
  const k = dir()
  saveKey(k, 'a', 'sk-1', 'http://one/v1')
  const keyOf = keyReader(k)
  assert.deepEqual([keyOf('a', 'http://one/v1'), keyOf('a', 'http://two/v1')], ['sk-1', null])
  saveKey(k, 'a', null)
  assert.equal(keyOf('a', 'http://one/v1'), null)
})

test('the earlier model stays until it is cleared: the first of several changes, and none when changed back', () => {
  const k = dir()
  for (const id of ['a', 'b', 'c']) saveModel(k, entry(id))
  const { token } = assign(k, 2, 'a')
  assert.equal('before' in byToken(k, token)!, false)
  assign(k, 2, 'b'); assign(k, 2, 'c')
  assert.deepEqual([byToken(k, token)!.model.id, byToken(k, token)!.before!.id], ['c', 'a'])
  assign(k, 2, 'claude')
  assert.deepEqual([byToken(k, token)!.model.id, byToken(k, token)!.before], ['a', undefined], 'Claude is not reached with it, the earlier one still is')
  assign(k, 2, 'a')
  assert.equal(givenTo(k, 2)!.before, undefined)
})

test('a missing models folder is made 0750, for the group of those who read it', () => {
  const k = join(dir(), 'new')
  const old = process.umask(0o077)
  try { saveModel(k, entry('a')) } finally { process.umask(old) }
  assert.equal(statSync(k).mode & 0o777, 0o750)
  assert.equal(groupId('root:x:0:\nkeeper-relay:x:991:\n', 'keeper-relay'), 991)
  assert.equal(groupId('xkeeper-relay:x:5:\n', 'keeper-relay'), null)
})
