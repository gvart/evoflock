import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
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
  // its files are there, the rest still comes; a later one came in another way
  assert.equal(readUpgrade(d, T0 + 1000, '0.12.0')?.state, 'running')
  assert.equal(readUpgrade(d, T0 + 1000, '0.12.1'), null)
  // one that never said how it ended has failed, and can be tried again
  assert.equal(readUpgrade(d, T0 + TOO_LONG_MS + 1, '0.11.0')?.state, 'failed')
  writeUpgrade(d, { to: '0.12.0', state: 'failed', at: T0, error: 'GitHub could not be reached from that computer.' })
  assert.deepEqual(readUpgrade(d, T0, '0.11.0'), { to: '0.12.0', state: 'failed', at: T0, error: 'GitHub could not be reached from that computer.' })
  assert.equal(start('0.12.0').state, 'running')
})

test('an installer that can not be started leaves the reason behind', () => {
  const d = dir()
  assert.throws(() => startUpgrade({ version: '0.12.0', dir: d, now: T0, here: '0.11.0', can: true, run: () => { throw new Error('systemd-run: not found') } }), /systemd-run: not found/)
  const { boot: _, ...left } = JSON.parse(readFileSync(join(d, 'upgrade.json'), 'utf8'))
  assert.deepEqual(left, { to: '0.12.0', state: 'failed', at: T0, error: 'systemd-run: not found' })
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

test('an upgrade that the computer was started anew in is over, and can be tried again at once', () => {
  const d = dir()
  writeUpgrade(d, { to: '0.12.0', state: 'running', at: T0 }, 'first')
  assert.equal(readUpgrade(d, T0 + 1000, '0.11.0', 'first')?.state, 'running')
  const after = readUpgrade(d, T0 + 1000, '0.11.0', 'second')
  assert.equal(after?.state, 'failed'); assert.match(after!.error!, /started anew/)
  // cut off when the version was there and not all of it: it is said, and the same version can be asked for again
  const half = readUpgrade(d, T0 + 1000, '0.12.0', 'second')
  assert.equal(half?.state, 'failed'); assert.match(half!.error!, /near its end/)
  writeUpgrade(d, half!)
  const again = (version: string) => startUpgrade({ version, dir: d, now: T0 + 2000, here: '0.12.0', can: true, run: () => {} })
  assert.throws(() => again('0.11.0'), /runs 0\.12\.0 already/)
  assert.equal(again('0.12.0').state, 'running')
  // and when all of it is there, the installer takes the file away
  assert.match(readFileSync(join(import.meta.dirname, '../../deploy/update-keeper.sh'), 'utf8'), /systemctl restart "\$\{units\[@\]\}"[^]*rm -f \/var\/lib\/keeper\/upgrade\.json/)
  // written by a version that did not note it, or a system that does not say: it may still run
  writeUpgrade(d, { to: '0.12.0', state: 'running', at: T0 }, null)
  assert.equal(readUpgrade(d, T0 + 1000, '0.11.0', 'second')?.state, 'running')
  writeUpgrade(d, { to: '0.12.0', state: 'running', at: T0 }, 'first')
  assert.equal(readUpgrade(d, T0 + 1000, '0.11.0', null)?.state, 'running')
})

// the program itself, with a stand-in for GitHub; it runs the installer with bash, so not on Windows
test('an upgrade that fails says why in words, and blames GitHub only for what GitHub did', { skip: process.platform === 'win32' }, async () => {
  const run = async (answer: string, more: { full?: boolean } = {}) => {
    const d = dir(), fake = join(d, 'github.mjs')
    writeFileSync(fake, `globalThis.fetch = async () => { ${answer} }`)
    writeUpgrade(d, { to: '9.9.9', state: 'running', at: T0 })
    // no room for a second file beside it
    if (more.full) mkdirSync(join(d, 'upgrade.json.tmp', 'x'), { recursive: true })
    await new Promise<void>((done) => { execFile(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', pathToFileURL(fake).href, join(import.meta.dirname, '../src/main-upgrade.ts'), '9.9.9'], { env: { ...process.env, KEEPER_DATA: d, UPGRADE_AT: String(T0) } }, () => done()) })
    return readUpgrade(d, T0 + 1000, '0.11.0')
  }
  const script = (body: string) => `return new Response(${JSON.stringify(`#!/bin/bash\n${body}\n`)})`
  const [away, none, page, lock, quiet, colour, full, good] = await Promise.all([
    run("throw new TypeError('fetch failed')"), run("return new Response('', { status: 404 })"), run("return new Response('<html>Sign in</html>')"),
    run(script('echo Installing; echo "Could not get the lock, timeout. Aborted." >&2; echo "That did not work. The lines above say why. You can run the same command again." >&2; exit 1')), run(script('exit 3')), run(script("printf '\\033[31mDocker does not answer\\033[0m\\n' >&2; exit 1")),
    run(script('echo "No space left on device" >&2; exit 1'), { full: true }), run(script('exit 0'))])
  assert.equal(away?.error, 'GitHub could not be reached from that computer.')
  assert.equal(none?.error, 'There is no Evoflock 9.9.9 at GitHub.')
  assert.match(page!.error!, /not the installer/)
  assert.equal(lock?.error, 'Installing Could not get the lock, timeout. Aborted.')
  assert.equal(quiet?.error, 'The installer stopped and did not say why.')
  assert.equal(colour?.error, 'Docker does not answer')
  assert.deepEqual(full, { to: '9.9.9', state: 'failed', at: T0, error: 'No space left on device' })
  assert.equal(good, null)
})
