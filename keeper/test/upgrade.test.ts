import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Environments } from '../src/environments.ts'
import { cleanVersioned, ERASER, erasesHere, isNameHere, isVersion, Newest, NoUpgrade, readUpgrade, startUpgrade, TOO_LONG_MS, unitOfNote, upgradeNote, upgradesHere, writeUpgrade } from '../src/upgrade.ts'

const dir = () => mkdtempSync(join(tmpdir(), 'upgrade-'))
const T0 = 1_800_000_000_000

test('a version is three numbers, and nothing that could be more than a version', () => {
  assert.deepEqual(['0.12.0', '1.0.10', 'v0.12.0', '0.12', '0.12.0-rc1', '0.12.0; rm -rf /', '', null].map(isVersion), [true, true, false, false, false, false, false, false])
})

test('an upgrade starts once, only to a later version, and only where the computer can do it itself', () => {
  const d = dir(), ran: string[] = []
  const start = (version: unknown, more: { can?: boolean; here?: string } = {}) => startUpgrade({ version, dir: d, now: T0, here: more.here ?? '0.11.0', can: more.can ?? true, run: (v) => { ran.push(v) } })
  const no = (fn: () => unknown, status: number, words: RegExp) => assert.throws(fn, (err) => err instanceof NoUpgrade && err.status === status && words.test(err.message))
  no(() => start('0.12.0; reboot'), 400, /version must be/)
  no(() => start('0.12.0', { can: false }), 409, /cannot upgrade itself/)
  no(() => start('0.11.0'), 409, /runs 0\.11\.0 already/)
  no(() => start('0.9.1'), 409, /already/)
  assert.deepEqual(ran, [])
  assert.deepEqual(start('0.12.0'), { to: '0.12.0', state: 'running', at: T0 })
  assert.deepEqual(ran, ['0.12.0'])
  assert.deepEqual(readUpgrade(d, T0 + 1000, '0.11.0'), { to: '0.12.0', state: 'running', at: T0 })
  no(() => start('0.12.0'), 409, /running there already/)
  // it is that version now: nothing is left to say
  assert.equal(readUpgrade(d, T0 + 1000, '0.12.0'), null)
  // one that never said how it ended has failed, and can be tried again
  assert.equal(readUpgrade(d, T0 + TOO_LONG_MS + 1, '0.11.0')?.state, 'failed')
  writeUpgrade(d, { to: '0.12.0', state: 'failed', at: T0, error: 'GitHub could not be reached from that computer.' })
  assert.deepEqual(readUpgrade(d, T0, '0.11.0'), { to: '0.12.0', state: 'failed', at: T0, error: 'GitHub could not be reached from that computer.' })
  assert.equal(start('0.12.0').state, 'running')
})

test('an installer that can not be started leaves the reason behind', () => {
  const d = dir()
  assert.throws(() => startUpgrade({ version: '0.12.0', dir: d, now: T0, here: '0.11.0', can: true, run: () => { throw new Error('systemd-run: not found') } }), /systemd-run: not found/)
  assert.deepEqual(JSON.parse(readFileSync(join(d, 'upgrade.json'), 'utf8')), { to: '0.12.0', state: 'failed', at: T0, error: 'systemd-run: not found' })
})

test('only a computer with Evoflock on the system itself upgrades itself; a container is made anew by what made it', () => {
  assert.equal(upgradesHere({ EVOFLOCK_UPGRADES: '1' }), true)
  assert.equal(upgradesHere({ EVOFLOCK_UPGRADES: '0' }), false)
  assert.equal(upgradesHere({ EVOFLOCK_PLACE: 'docker' }, dir()), false)
  assert.equal(upgradesHere({ EVOFLOCK_PLACE: 'system' }, dir()), false) // no systemd there
})

test('a house takes itself off its computer only where it is on the system itself and the script for it is there', () => {
  assert.equal(erasesHere({ EVOFLOCK_ERASES: '1' }), true)
  assert.equal(erasesHere({ EVOFLOCK_ERASES: '0' }), false)
  assert.equal(erasesHere({ EVOFLOCK_PLACE: 'docker' }, dir()), false)
  const d = dir()
  assert.equal(erasesHere({ EVOFLOCK_PLACE: 'system' }, d), false)
  mkdirSync(join(d, 'run/systemd/system'), { recursive: true }); mkdirSync(join(d, 'opt/keeper'), { recursive: true })
  assert.equal(erasesHere({ EVOFLOCK_PLACE: 'system' }, d), false) // no script
  writeFileSync(join(d, ERASER), '')
  assert.equal(erasesHere({ EVOFLOCK_PLACE: 'system' }, d), true)
})

test('the helper erases only for the name the computer has on the page: its own, or yours for it', () => {
  const d = dir(), env = { EVOFLOCK_NAME: 'pi5' }
  for (const no of [undefined, '', ' ', 'pi', 'PI5', 5, { name: 'pi5' }]) assert.equal(isNameHere(no, d, env), false)
  assert.equal(isNameHere(' pi5 ', d, env), true)
  new Environments(d).change('here', { name: 'Desk' }, () => true)
  assert.equal(isNameHere('pi5', d, env), false)
  assert.equal(isNameHere('Desk', d, env), true)
})

test('what another computer says of its version is read with care', () => {
  assert.deepEqual(cleanVersioned({ version: '0.12.0', upgrades: true, upgrade: { to: '0.13.0', state: 'running', at: 5, more: 1 } }), { version: '0.12.0', upgrades: true, upgrade: { to: '0.13.0', state: 'running', at: 5 } })
  assert.deepEqual(cleanVersioned({ version: '<b>', upgrades: 'yes', upgrade: { to: 'x', state: 'running', at: 5 } }), { version: null, upgrades: false, upgrade: null })
  assert.deepEqual(cleanVersioned({ model: 'Raspberry Pi 5' }), { version: null, upgrades: false, upgrade: null })
})

test('the newest release is asked for now and then, never waited for, and kept when GitHub is away', async () => {
  let now = T0, calls = 0, answer: () => Response = () => Response.json({ tag_name: 'v0.12.0' })
  const n = new Newest({ now: () => now, fetch: (async () => { calls++; return answer() }) as typeof fetch })
  assert.equal(n.get(), null)
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(n.get(), '0.12.0')
  assert.equal(calls, 1)
  now += 7 * 3600_000
  answer = () => { throw new Error('offline') }
  assert.equal(n.get(), '0.12.0')
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(n.get(), '0.12.0')
  assert.equal(calls, 2)
})

test('the note of an upgrade names its unit, and no other note does', () => {
  assert.equal(unitOfNote(upgradeNote('0.19.0', T0)), `evoflock-upgrade-${T0}.service`)
  assert.deepEqual(['host upgrade', `see ${upgradeNote('0.19.0', T0)}`, null].map(unitOfNote), [null, null, null])
})
