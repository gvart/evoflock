import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { abandonBirth, adoptExisting, birth, checkDeath, endNow, engineGit, checkNewLife, currentLife, readBirth, setMode, startBirth, talkRefusal, DEATH_GRACE, type LifeEnv } from '../src/lifecycle.ts'
import { readLives } from '../src/lives.ts'
import { readSetup } from '../src/setup.ts'
import { Invalid } from '../src/settings.ts'
import { badBrain, holdOpen } from './fixtures/brain.ts'
import { lifeWorld, T } from './fixtures/life.ts'

const DAY = 86_400_000
const quietly = async (fn: (said: string[]) => unknown) => {
  const said: string[] = []
  const log = mock.method(console, 'error', (...a: unknown[]) => { said.push(a.join(' ')) })
  try { await fn(said) } finally { log.mock.restore() }
}

// what the engine leaves behind while it lives
function livedIn(e: LifeEnv, name = 'Moss') {
  const db = new DatabaseSync(join(e.dataDir, 'brain.db'))
  db.exec("CREATE TABLE state (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
  db.prepare("INSERT INTO state VALUES ('name', ?)").run(name)
  db.close()
  mkdirSync(join(e.dataDir, 'journal'), { recursive: true })
  writeFileSync(join(e.dataDir, 'journal', 'day.jsonl'), '{}\n')
  writeFileSync(join(e.creatureHome, 'home', 'poem.txt'), 'a poem')
  mkdirSync(join(e.creatureHome, 'face'), { recursive: true })
  writeFileSync(join(e.creatureHome, 'face', 'index.html'), '<p>me</p>')
  writeFileSync(join(e.backupDir, 'brain-2026-12-22T03-00-00.db'), 'backup')
}

test('a new life is checked: lifespan, mode, message and the note to pass on', async () => {
  assert.deepEqual(checkNewLife({ lifespanDays: 30, mode: 'with' }), { lifespanDays: 30, mode: 'with' })
  assert.deepEqual(checkNewLife({ lifespanDays: null, mode: 'alone', firstMessage: 'hi', lastNoteFrom: 1 }), { lifespanDays: null, mode: 'alone', firstMessage: 'hi', lastNoteFrom: 1 })
  for (const bad of [{ lifespanDays: 0, mode: 'with' }, { lifespanDays: 1.5, mode: 'with' }, { lifespanDays: 30, mode: 'x' }, { lifespanDays: 30, mode: 'with', firstMessage: 'x'.repeat(4001) }, { lifespanDays: 30, mode: 'with', extra: 1 }]) {
    assert.throws(() => checkNewLife(bad), /lifespanDays|mode|firstMessage|unexpected/)
  }
})

test('a birth is refused before setup, while one lives, while one is woken, and over an unregistered brain', async () => {
  const a = lifeWorld({ setupDone: false })
  await assert.rejects(startBirth(a.e, { lifespanDays: 1, mode: 'with' }), /setting up/)
  const b = lifeWorld()
  writeFileSync(join(b.e.dataDir, 'brain.db'), 'a living brain')
  await assert.rejects(startBirth(b.e, { lifespanDays: 1, mode: 'with' }), /not registered/)
  assert.equal(readFileSync(join(b.e.dataDir, 'brain.db'), 'utf8'), 'a living brain')
  const c = lifeWorld()
  const id = await startBirth(c.e, { lifespanDays: 1, mode: 'with' })
  assert.equal(id, 1)
  assert.deepEqual(readBirth(c.e.keeperData), { state: 'preparing', lifeId: 1 })
  await assert.rejects(startBirth(c.e, { lifespanDays: 1, mode: 'with' }), /already being woken/)
  await birth(c.e, { lifespanDays: 1, mode: 'with' }, id)
  await assert.rejects(startBirth(c.e, { lifespanDays: 1, mode: 'with' }), /alive/)
})

test('a clean birth: fresh brain, home, face and engine; login, given accounts and limits kept; life and first message written; started', async () => {
  const { e, calls } = lifeWorld()
  writeFileSync(join(e.dataDir, 'stray.json'), 'x')
  writeFileSync(join(e.creatureHome, 'home', 'old.txt'), 'old')
  mkdirSync(join(e.creatureHome, 'face'))
  writeFileSync(join(e.creatureHome, 'accounts.json'), JSON.stringify([{ service: 'mail', username: 'w', secret: 'given', by: 'maker' }, { service: 'forum', username: 'w', secret: 'its own', by: 'self' }]))
  mkdirSync(join(e.creatureHome, '.pi', 'agent', 'sessions', '--home--'), { recursive: true })
  for (const f of ['sessions/--home--/1.jsonl', 'auth.json', 'pi-debug.log']) writeFileSync(join(e.creatureHome, '.pi', 'agent', f), 'another\'s talk')
  // how often the engine before it did not start
  writeFileSync(join(e.keeperData, 'guard-state.json'), '{"failedStarts":2}')
  const id = await startBirth(e, { lifespanDays: 30, mode: 'alone', firstMessage: 'Hello.' })
  await birth(e, { lifespanDays: 30, mode: 'alone', firstMessage: 'Hello.' }, id)
  assert.equal(readBirth(e.keeperData), null)
  assert.deepEqual(readdirSync(e.dataDir).sort(), ['config.json', 'control', 'life.json'])
  assert.equal(readFileSync(join(e.dataDir, 'control', 'limits.json'), 'utf8'), '{"weeklyShare":0.4}')
  assert.deepEqual(JSON.parse(readFileSync(join(e.dataDir, 'life.json'), 'utf8')), { lifeId: 1, bornAt: T, lifespanDays: 30, diesAt: T + 30 * DAY, mode: 'alone', inheritedNote: null })
  const inbox = readdirSync(join(e.dataDir, 'control', 'inbox'))
  assert.equal(inbox.length, 1)
  assert.equal(JSON.parse(readFileSync(join(e.dataDir, 'control', 'inbox', inbox[0]!), 'utf8')).text, 'Hello.')
  assert.deepEqual(readdirSync(join(e.creatureHome, 'home')), [])
  assert.equal(existsSync(join(e.creatureHome, 'face')), false)
  assert.equal(readFileSync(join(e.creatureHome, '.claude', '.credentials.json'), 'utf8'), 'login')
  assert.equal(existsSync(join(e.creatureHome, '.claude', 'projects')), false)
  assert.equal(existsSync(join(e.creatureHome, '.pi')), false)
  assert.deepEqual(JSON.parse(readFileSync(join(e.creatureHome, 'accounts.json'), 'utf8')).map((a: any) => a.service), ['mail'])
  assert.ok(existsSync(join(e.creatureHome, 'engine', 'src', 'main.ts')))
  assert.equal(existsSync(join(e.keeperData, 'guard-state.json')), false)
  assert.deepEqual(calls, ['stop', 'fresh-engine', 'forget-journal', 'enable-start'])
  assert.deepEqual(readLives(e.keeperData).map((l) => [l.lifeId, l.diedAt, l.mode]), [[1, null, 'alone']])
})

test('an accounts file too big to be read does not hold up the next birth', async () => {
  const { e } = lifeWorld()
  writeFileSync(join(e.creatureHome, 'accounts.json'), 'x'.repeat(1024 * 1024 + 1))
  await birth(e, { lifespanDays: 1, mode: 'with' }, await startBirth(e, { lifespanDays: 1, mode: 'with' }))
  assert.equal(readBirth(e.keeperData), null)
  assert.equal(readFileSync(join(e.creatureHome, 'accounts.json'), 'utf8'), '[]\n')
})

test('what an earlier life left in place of its accounts file does not hold up a birth, and nothing behind a link is touched', async () => {
  for (const what of ['folder', 'link', 'dangling link', 'pipe']) {
    const { e, root } = lifeWorld()
    const acc = join(e.creatureHome, 'accounts.json'), other = join(root, 'other')
    mkdirSync(other); writeFileSync(join(other, 'x'), 'kept')
    if (what === 'folder') { mkdirSync(acc); writeFileSync(join(acc, 'x'), 'x'); symlinkSync(other, join(acc, 'to')) }
    else if (what === 'pipe') execFileSync('mkfifo', [acc])
    else symlinkSync(what === 'link' ? other : join(root, 'nowhere'), acc)
    await birth(e, { lifespanDays: 1, mode: 'with' }, await startBirth(e, { lifespanDays: 1, mode: 'with' }))
    assert.equal(readBirth(e.keeperData), null, what)
    assert.equal(readFileSync(acc, 'utf8'), '[]\n', what)
    assert.equal(readFileSync(join(other, 'x'), 'utf8'), 'kept', what)
  }
})

test('the engine of a new creature: the newest version, and that is also the one it falls back to', () => {
  const dir = mkdtempSync(join(tmpdir(), 'born-'))
  const git = (...a: string[]) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: '/usr/bin:/bin', HOME: '/nonexistent', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } })
  const maker = (...a: string[]) => git('-C', join(dir, 'export'), '-c', 'user.name=m', '-c', 'user.email=m@localhost', ...a)
  git('init', '-q', '-b', 'main', join(dir, 'export'))
  maker('commit', '-q', '--allow-empty', '-m', 'one')
  maker('tag', 'last-good') // as export-engine does with its very first version
  maker('commit', '-q', '--allow-empty', '-m', 'two')
  maker('bundle', 'create', '-q', join(dir, 'b.bundle'), '--all')
  const engine = join(dir, 'engine')
  for (const a of engineGit(join(dir, 'b.bundle'), engine)) git(...a)
  assert.equal(git('-C', engine, 'log', '-1', '--format=%s', 'refs/tags/last-good').trim(), 'two')
  assert.equal(git('-C', engine, 'rev-parse', 'HEAD', 'refs/tags/last-good').trim().split('\n').every((x, _, all) => x === all[0]), true)
  assert.equal(git('-C', engine, 'remote').trim(), '')
})

test('a birth clears what an earlier life left of its other agent without following its links', async () => {
  for (const at of ['.pi', '.pi/agent', '.pi/agent/sessions']) {
    const { e } = lifeWorld()
    const outside = mkdtempSync(join(tmpdir(), 'outside-'))
    mkdirSync(join(outside, 'agent', 'sessions'), { recursive: true })
    for (const f of ['keep', 'agent/keep', 'agent/sessions/keep']) writeFileSync(join(outside, f), 'x')
    mkdirSync(join(e.creatureHome, at, '..'), { recursive: true })
    symlinkSync(outside, join(e.creatureHome, at))
    await birth(e, { lifespanDays: 1, mode: 'with' }, await startBirth(e, { lifespanDays: 1, mode: 'with' }))
    assert.equal(readBirth(e.keeperData), null)
    assert.equal(existsSync(join(e.creatureHome, '.pi')), false, at)
    for (const f of ['keep', 'agent/keep', 'agent/sessions/keep']) assert.ok(existsSync(join(outside, f)), `${at}: ${f}`)
  }
})

test('a birth that fails says why and starts nothing', async () => {
  const { e, calls } = lifeWorld()
  e.ops.freshEngine = () => { throw new Invalid('the engine bundle is missing') }
  const id = await startBirth(e, { lifespanDays: 1, mode: 'with' })
  await birth(e, { lifespanDays: 1, mode: 'with' }, id)
  assert.deepEqual(readBirth(e.keeperData), { state: 'failed', lifeId: 1, error: 'the engine bundle is missing' })
  assert.ok(!calls.includes('enable-start'))
  assert.equal(currentLife(e), null)
})

test('a birth that fails on the system says so plainly; what the system said is in the log', async () => {
  const { e } = lifeWorld()
  const said: string[] = []
  const log = mock.method(console, 'error', (...a: unknown[]) => { said.push(a.join(' ')) })
  // life.json cannot be written: writeAs passes on what the system said, without its code
  e.ops.forgetJournal = () => { chmodSync(e.dataDir, 0o500) }
  try { await birth(e, { lifespanDays: 1, mode: 'with' }, await startBirth(e, { lifespanDays: 1, mode: 'with' })) } finally { chmodSync(e.dataDir, 0o700); log.mock.restore() }
  assert.equal(readBirth(e.keeperData)!.error, 'something failed on its machine; the log there has the details')
  assert.match(said.join('\n'), /EACCES/)
})

test('death waits for the last wake, then archives everything read-only and stops it for good; nothing is deleted', async () => {
  const { e, now, calls } = lifeWorld()
  await birth(e, { lifespanDays: 1, mode: 'with' }, await startBirth(e, { lifespanDays: 1, mode: 'with' }))
  livedIn(e)
  now.t = T + DAY - 1
  assert.equal(await checkDeath(e), 'alive')
  now.t = T + DAY + 10 * 60_000
  assert.equal(await checkDeath(e), 'alive', 'its last wake is still going')
  writeFileSync(join(e.dataDir, 'ended.json'), JSON.stringify({ at: T + DAY + 9 * 60_000, wakeId: 7, lastWords: 'Thank you for the light.' }))
  calls.length = 0
  assert.equal(await checkDeath(e), 'died')
  assert.deepEqual(calls.slice(0, 2), ['stop', 'disable'])
  const dest = join(e.livesDir, '1-moss')
  assert.ok(calls.includes(`lock ${dest}`))
  for (const f of ['brain.db', 'journal/day.jsonl', 'ended.json', 'life.json', 'home/poem.txt', 'face/index.html', 'engine/src/main.ts', 'backups/brain-2026-12-22T03-00-00.db', 'life-entry.json']) assert.ok(existsSync(join(dest, f)), f)
  assert.equal(statSync(join(dest, 'home', 'poem.txt')).mode & 0o777, 0o440)
  assert.equal(statSync(join(dest, 'home')).mode & 0o777, 0o550)
  assert.deepEqual(readdirSync(e.backupDir), [])
  assert.deepEqual(readdirSync(join(e.creatureHome, 'home')), [])
  assert.equal(existsSync(join(e.dataDir, 'brain.db')), false)
  const [l] = readLives(e.keeperData)
  assert.deepEqual(l, { lifeId: 1, name: 'Moss', bornAt: T, lifespanDays: 1, diesAt: T + DAY, mode: 'with', diedAt: T + DAY + 9 * 60_000, lastWords: 'Thank you for the light.', archivePath: dest })
  assert.equal(await checkDeath(e), 'none')
})

test('a last wake that never comes is not waited for past the grace; it dies without last words', async () => {
  const { e, now } = lifeWorld()
  await birth(e, { lifespanDays: 1, mode: 'with' }, await startBirth(e, { lifespanDays: 1, mode: 'with' }))
  livedIn(e)
  now.t = T + DAY + DEATH_GRACE - 1
  assert.equal(await checkDeath(e), 'alive')
  now.t = T + DAY + DEATH_GRACE
  assert.equal(await checkDeath(e), 'died')
  assert.equal(readLives(e.keeperData)[0]!.lastWords, null)
})

test('a life with no set end never dies; the mode can change; Talk is closed on its own', async () => {
  const { e, now } = lifeWorld()
  await birth(e, { lifespanDays: null, mode: 'with' }, await startBirth(e, { lifespanDays: null, mode: 'with' }))
  now.t = T + 1000 * DAY
  assert.equal(await checkDeath(e), 'alive')
  assert.equal(talkRefusal(e), null)
  setMode(e, 'alone')
  assert.equal(currentLife(e)!.mode, 'alone')
  assert.equal(readLives(e.keeperData)[0]!.mode, 'alone')
  assert.equal(talkRefusal(e), 'it is living on its own; Talk is closed')
})

test('a new life after a death can be given the last words of the one before', async () => {
  const { e, now, setRunning } = lifeWorld()
  await birth(e, { lifespanDays: 1, mode: 'with' }, await startBirth(e, { lifespanDays: 1, mode: 'with' }))
  livedIn(e)
  writeFileSync(join(e.dataDir, 'ended.json'), JSON.stringify({ at: T + DAY, wakeId: 3, lastWords: 'Be brave.' }))
  now.t = T + 2 * DAY
  setRunning(true) // Restart=always kept it running until death stops it
  const id = await startBirth(e, { lifespanDays: 7, mode: 'with', lastNoteFrom: 1 }) // archives the ended life first
  assert.equal(id, 2)
  await birth(e, { lifespanDays: 7, mode: 'with', lastNoteFrom: 1 }, id)
  assert.equal(currentLife(e)!.lifeId, 2)
  assert.equal(JSON.parse(readFileSync(join(e.dataDir, 'life.json'), 'utf8')).inheritedNote, 'Be brave.')
  assert.deepEqual(readLives(e.keeperData).map((l) => [l.lifeId, l.diedAt !== null]), [[1, true], [2, false]])
})

test('the creature already living is adopted once as life 1, with setup done', async () => {
  const { e } = lifeWorld({ setupDone: false })
  assert.equal(adoptExisting(e, { bornAt: Date.UTC(2026, 11, 21, 15, 37), name: 'Wren', mode: 'with' }), false, 'no brain: nothing to adopt')
  writeFileSync(join(e.dataDir, 'brain.db'), 'Wren')
  assert.equal(adoptExisting(e, { bornAt: Date.UTC(2026, 11, 21, 15, 37), name: 'Wren', mode: 'with' }), true)
  assert.deepEqual(currentLife(e), { lifeId: 1, bornAt: Date.UTC(2026, 11, 21, 15, 37), lifespanDays: null, diesAt: null, mode: 'with', inheritedNote: null })
  assert.equal(readLives(e.keeperData)[0]!.name, 'Wren')
  assert.equal(readSetup(e.keeperData).setupDone, true)
  assert.equal(adoptExisting(e, { bornAt: 0, name: 'X', mode: 'alone' }), false, 'once only')
  assert.equal(readFileSync(join(e.dataDir, 'brain.db'), 'utf8'), 'Wren')
})

test('through the helper: wake a creature, refuse Talk on its own, switch to with, check its death', async () => {
  const { handle } = await import('../src/helper.ts')
  const helper = await import('../src/helper.ts')
  const { e, now } = lifeWorld()
  const env = { dataDir: e.dataDir, backupDir: e.backupDir, creatureHome: e.creatureHome, service: () => {}, isEnabled: () => true, clock: e.clock, owner: e.owner, life: { keeperData: e.keeperData, livesDir: e.livesDir, ops: e.ops } }
  assert.equal((await handle({ do: 'creature-new', lifespanDays: 0, mode: 'alone' }, env)).ok, false)
  assert.deepEqual(await handle({ do: 'creature-new', lifespanDays: 1, mode: 'alone' }, env), { ok: true, lifeId: 1 })
  await helper.lastBirth
  assert.equal(currentLife(e)!.mode, 'alone')
  assert.deepEqual(await handle({ do: 'message', text: 'hi' }, env), { ok: false, error: 'it is living on its own; Talk is closed' })
  assert.deepEqual(await handle({ do: 'creature-mode', mode: 'with' }, env), { ok: true })
  assert.equal((await handle({ do: 'message', text: 'hi' }, env)).ok, true)
  assert.deepEqual(await handle({ do: 'life-check' }, env), { ok: true, note: 'alive' })
  now.t += 2 * DAY + DEATH_GRACE
  assert.deepEqual(await handle({ do: 'life-check' }, env), { ok: true, note: 'died' })
  assert.equal((await handle({ do: 'message', text: 'hi' }, env)).error, 'nobody lives here')
})

test('its end is the one kept in lives.json: a changed life.json does not move it', async () => {
  const { e, now } = lifeWorld()
  await birth(e, { lifespanDays: 1, mode: 'with' }, await startBirth(e, { lifespanDays: 1, mode: 'with' }))
  livedIn(e)
  writeFileSync(join(e.dataDir, 'life.json'), JSON.stringify({ ...currentLife(e), lifespanDays: 9999, diesAt: T + 9999 * DAY }))
  now.t = T + DAY + DEATH_GRACE
  assert.equal(await checkDeath(e), 'died')
})

test('an archived brain in WAL mode is turned into one file, and reads from a folder it cannot write', async () => {
  const { e, now } = lifeWorld()
  await birth(e, { lifespanDays: 1, mode: 'with' }, await startBirth(e, { lifespanDays: 1, mode: 'with' }))
  livedIn(e)
  const live = new DatabaseSync(join(e.dataDir, 'brain.db'))
  live.exec("PRAGMA journal_mode = WAL; INSERT INTO state VALUES ('mood', 'calm')")
  live.close()
  now.t = T + DAY + DEATH_GRACE
  assert.equal(await checkDeath(e), 'died')
  const dest = join(e.livesDir, '1-moss')
  assert.equal(existsSync(join(dest, 'brain.db-wal')), false)
  const db = new DatabaseSync(join(dest, 'brain.db'), { readOnly: true })
  assert.equal((db.prepare("SELECT value FROM state WHERE key = 'mood'").get() as { value: string }).value, 'calm')
  db.close()
})

test('a death cut short is finished by the next check', async () => {
  const { e, now } = lifeWorld()
  await birth(e, { lifespanDays: 1, mode: 'with' }, await startBirth(e, { lifespanDays: 1, mode: 'with' }))
  livedIn(e)
  writeFileSync(join(e.dataDir, 'ended.json'), JSON.stringify({ at: T + DAY, wakeId: 3, lastWords: 'Still here.' }))
  now.t = T + DAY + 60_000
  const lock = e.ops.lockDown
  e.ops.lockDown = () => { throw new Error('chown failed') }
  await assert.rejects(checkDeath(e), /chown failed/)
  assert.equal(readLives(e.keeperData)[0]!.diedAt, null, 'not yet recorded')
  e.ops.lockDown = lock
  assert.equal(await checkDeath(e), 'died')
  const [l] = readLives(e.keeperData)
  assert.equal(l!.lastWords, 'Still here.')
  assert.ok(existsSync(join(l!.archivePath!, 'brain.db')))
})

test('no birth without an engine bundle; a birth cut off by a restart is marked failed; births and deaths leave notes', async () => {
  const { e, now, notes } = lifeWorld()
  e.ops.engineReady = () => false
  await assert.rejects(startBirth(e, { lifespanDays: 1, mode: 'with' }), /no engine bundle/)
  e.ops.engineReady = () => true
  await startBirth(e, { lifespanDays: 1, mode: 'with' })
  abandonBirth(e)
  assert.equal(readBirth(e.keeperData)!.state, 'failed')
  await birth(e, { lifespanDays: 1, mode: 'with' }, await startBirth(e, { lifespanDays: 1, mode: 'with' }))
  now.t = T + DAY + DEATH_GRACE
  await checkDeath(e)
  assert.deepEqual(notes, ['a new creature is woken (life 1)', 'its life is over (life 1); it is archived'])
})

test('the helper answers Pause and status while a birth installs its engine', async () => {
  const helper = await import('../src/helper.ts')
  const { e } = lifeWorld()
  let finish!: () => void
  const installing = new Promise<void>((r) => { finish = r })
  const fresh = e.ops.freshEngine
  e.ops.freshEngine = async (dir) => { await installing; await fresh(dir) }
  const env = { dataDir: e.dataDir, backupDir: e.backupDir, creatureHome: e.creatureHome, service: () => {}, isEnabled: () => true, clock: e.clock, owner: e.owner, life: { keeperData: e.keeperData, livesDir: e.livesDir, ops: e.ops } }
  assert.equal((await helper.handle({ do: 'creature-new', lifespanDays: 1, mode: 'with' }, env)).ok, true)
  await new Promise((r) => setTimeout(r, 20))
  assert.deepEqual(await helper.handle({ do: 'pause' }, env), { ok: true }, 'answered mid-birth')
  assert.equal(readBirth(e.keeperData)?.state, 'preparing')
  finish()
  await helper.lastBirth
  assert.equal(readBirth(e.keeperData), null)
  assert.equal(currentLife(e)!.lifeId, 1)
})

test('ending a life by hand: the name must match; it is archived at once, with no last wake, and nothing is deleted', async () => {
  const { e, now, calls } = lifeWorld()
  await birth(e, { lifespanDays: null, mode: 'with' }, await startBirth(e, { lifespanDays: null, mode: 'with' }))
  livedIn(e)
  now.t = T + 3 * DAY
  await assert.rejects(endNow(e, 'moss'), /name/)
  await assert.rejects(endNow(e, ''), /name/)
  assert.equal(currentLife(e)!.lifeId, 1)
  calls.length = 0
  assert.equal(await endNow(e, '  Moss '), 1)
  assert.deepEqual(calls.slice(0, 2), ['stop', 'disable'])
  const dest = join(e.livesDir, '1-moss')
  for (const f of ['brain.db', 'journal/day.jsonl', 'life.json', 'home/poem.txt', 'face/index.html', 'backups/brain-2026-12-22T03-00-00.db']) assert.ok(existsSync(join(dest, f)), f)
  const [l] = readLives(e.keeperData)
  assert.deepEqual(l, { lifeId: 1, name: 'Moss', bornAt: T, lifespanDays: null, diesAt: null, mode: 'with', diedAt: T + 3 * DAY, lastWords: null, archivePath: dest, endReason: 'ended by you' })
  assert.equal(currentLife(e), null)
  assert.equal(await checkDeath(e), 'none')
  await assert.rejects(endNow(e, 'Moss'), /nobody lives here/)
})

test('a life with no name yet is ended by naming it "life <id>"; an end cut short is finished by the next check', async () => {
  const { e, now } = lifeWorld()
  await birth(e, { lifespanDays: 30, mode: 'alone' }, await startBirth(e, { lifespanDays: 30, mode: 'alone' }))
  livedIn(e)
  const db = new DatabaseSync(join(e.dataDir, 'brain.db'))
  db.exec("DELETE FROM state WHERE key = 'name'")
  db.close()
  await assert.rejects(endNow(e, 'Moss'), /type "life 1"/)
  now.t = T + DAY
  const lock = e.ops.lockDown
  e.ops.lockDown = () => { throw new Error('chown failed') }
  await assert.rejects(endNow(e, 'life 1'), /chown failed/)
  e.ops.lockDown = lock
  now.t = T + DAY + 60_000
  assert.equal(await checkDeath(e), 'died', 'finished although its lifespan is not over')
  const [l] = readLives(e.keeperData)
  assert.equal(l!.diedAt, T + DAY)
  assert.equal(l!.endReason, 'ended by you')
})

test('a life cannot be ended while a birth is running', async () => {
  const { e } = lifeWorld()
  await startBirth(e, { lifespanDays: 1, mode: 'with' })
  await assert.rejects(endNow(e, 'life 1'), /birth/)
})

for (const kind of ['a pipe', 'a link', 'a huge file']) test(`an ended.json that is ${kind} does not hold up a death`, async () => {
  const { e, now } = lifeWorld()
  await birth(e, { lifespanDays: 1, mode: 'with' }, await startBirth(e, { lifespanDays: 1, mode: 'with' }))
  const f = join(e.dataDir, 'ended.json')
  const words = JSON.stringify({ at: 5, lastWords: 'not mine' })
  if (kind === 'a pipe') execFileSync('mkfifo', [f])
  else if (kind === 'a link') { writeFileSync(join(e.keeperData, 'x'), words); symlinkSync(join(e.keeperData, 'x'), f) }
  else writeFileSync(f, words + ' '.repeat(1024 * 1024))
  now.t += 86_400_000 + 60_000
  assert.equal(await checkDeath(e), 'alive', 'no last wake is known')
  now.t += 4 * 3_600_000
  assert.equal(await checkDeath(e), 'died')
  assert.equal(readLives(e.keeperData)[0]!.lastWords, null)
})

test('an end goes through whatever is in place of a brain: the rest is archived, and the life says what could not be kept', () => quietly(async (said) => {
  const from = Date.now()
  await Promise.all(['a view', 'a pipe', 'a link', 'a huge file'].map(async (how) => {
    const { e } = lifeWorld()
    await birth(e, { lifespanDays: null, mode: 'with' }, await startBirth(e, { lifespanDays: null, mode: 'with' }))
    livedIn(e)
    rmSync(join(e.dataDir, 'brain.db'))
    badBrain(e.dataDir, how)
    if (how === 'a pipe') rmSync(join(e.dataDir, 'life.json'))
    assert.equal(await endNow(e, 'life 1'), 1, how)
    const [l] = readLives(e.keeperData)
    assert.equal(l!.endReason, 'ended by you')
    assert.equal(l!.lost, 'Its memories could not be read when it ended. They are kept as they were, in brain-unread.db.', how)
    const there = readdirSync(l!.archivePath!)
    assert.ok(there.includes('brain-unread.db') && !there.includes('brain.db'), 'nobody opens it by mistake')
    assert.equal(readFileSync(join(l!.archivePath!, 'home', 'poem.txt'), 'utf8'), 'a poem')
    if (how === 'a link') assert.equal(readFileSync(join(e.dataDir, '..', 'secret'), 'utf8'), 'not its own')
  }))
  assert.ok(Date.now() - from < 40_000)
  assert.match(said.join('\n'), /did not answer in time/)
}))

test('an end cut short after its brain was moved still knows whether it was read; without one, the life says so', () => quietly(async () => {
  for (const [how, lost] of [['a pipe', /could not be read/], ['a brain', undefined], ['nothing', /had no memories/]] as const) {
    const { e } = lifeWorld()
    await birth(e, { lifespanDays: null, mode: 'with' }, await startBirth(e, { lifespanDays: null, mode: 'with' }))
    if (how !== 'nothing') badBrain(e.dataDir, how)
    const lock = e.ops.lockDown
    e.ops.lockDown = () => { throw new Error('chown failed') }
    await assert.rejects(endNow(e, how === 'a brain' ? 'Moss' : 'life 1'), /chown failed/)
    e.ops.lockDown = lock
    assert.equal(await checkDeath(e), 'died')
    const [l] = readLives(e.keeperData)
    if (lost) assert.match(l!.lost!, lost)
    else assert.equal(l!.lost, undefined)
  }
}))

test('an end waits while somebody has the brain open, and is finished by a later check; after 10 minutes it waits no more', () => quietly(async () => {
  await Promise.all([true, false].map(async (lets) => {
    const { e, now, notes } = lifeWorld()
    await birth(e, { lifespanDays: null, mode: 'with' }, await startBirth(e, { lifespanDays: null, mode: 'with' }))
    badBrain(e.dataDir, 'a brain')
    const db = new DatabaseSync(join(e.dataDir, 'brain.db'))
    db.exec('PRAGMA journal_mode = WAL')
    const done = await holdOpen(join(e.dataDir, 'brain.db'))
    db.close()
    try {
      await assert.rejects(endNow(e, 'Moss'), /still has its memories open/)
      assert.equal(readLives(e.keeperData)[0]!.diedAt, null)
      assert.ok(existsSync(join(e.dataDir, 'brain.db')), 'it stays where it was')
      if (lets) done()
      now.t += lets ? 60_000 : 601_000
      assert.equal(await checkDeath(e), 'died')
      const [l] = readLives(e.keeperData)
      if (lets) assert.equal(l!.lost, undefined)
      else assert.match(l!.lost!, /could not be read/)
      assert.equal(l!.diedAt, T)
      assert.equal(notes.filter((n) => /ended by you/.test(n)).length, 1)
    } finally { done() }
  }))
}))
