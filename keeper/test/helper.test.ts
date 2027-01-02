import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { closeSync, openSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, statSync, symlinkSync, utimesSync, renameSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connect } from 'node:net'
import { rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { giveZone, handle, listBackups, startHelper, type HelperEnv } from '../src/helper.ts'
import { readAs, readPlain, resolveOwner, writeAs } from '../src/creature-fs.ts'
import { pauser } from './fixtures/brain.ts'

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'helper-'))
  const dataDir = join(root, 'data')
  const backupDir = join(root, 'backups')
  mkdirSync(dataDir)
  const calls: string[] = []
  let t = Date.UTC(2026, 11, 20, 10, 0, 0)
  const creatureHome = join(root, 'home')
  mkdirSync(creatureHome)
  const env: HelperEnv = { dataDir, backupDir, creatureHome, service: (a) => { calls.push(a) }, isEnabled: () => true, clock: () => (t += 1000) }
  return { root, dataDir, backupDir, creatureHome, calls, env }
}
function makeBrain(path: string, value: string): void {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS t (v TEXT); DELETE FROM t')
  db.prepare('INSERT INTO t VALUES (?)').run(value)
  db.close()
}
const readBrain = (path: string): string => {
  const db = new DatabaseSync(path, { readOnly: true })
  const v = (db.prepare('SELECT v FROM t').get() as { v: string }).v
  db.close()
  return v
}

test('unknown commands, extra fields and limits outside 0..1 are rejected', async () => {
  const { env, dataDir } = setup()
  const bad: unknown[] = [
    null, 'pause', {}, { do: 'explode' }, { do: 'pause', extra: 1 }, { do: 'message' }, { do: 'message', text: '' },
    { do: 'message', text: 5 }, { do: 'message', text: 'x'.repeat(4001) }, { do: 'message', text: 'hi', extra: 1 },
    { do: 'limits', weeklyShare: 1.5 }, { do: 'limits', weeklyShare: -0.1 }, { do: 'limits', fiveHourReserve: NaN },
    { do: 'limits', weeklyReserve: '0.5' }, { do: 'limits', other: 0.5 }, { do: 'restore' }, { do: 'restore', name: 3 },
  ]
  for (const b of bad) {
    const r = await handle(b, env)
    assert.equal(r.ok, false, JSON.stringify(b))
    assert.equal(typeof r.error, 'string')
  }
  assert.equal(existsSync(join(dataDir, 'control')), false)
  assert.equal((await handle({ do: 'message', text: 'x'.repeat(4000) }, env)).ok, true)
})

test('pause, resume, wake-now, message and limits write the control files', async () => {
  const { env, dataDir } = setup()
  const c = join(dataDir, 'control')
  assert.deepEqual(await handle({ do: 'pause' }, env), { ok: true })
  assert.equal(existsSync(join(c, 'pause')), true)
  assert.deepEqual(await handle({ do: 'resume' }, env), { ok: true })
  assert.equal(existsSync(join(c, 'pause')), false)
  assert.equal((await handle({ do: 'resume' }, env)).ok, true)
  await handle({ do: 'wake-now' }, env)
  assert.equal(existsSync(join(c, 'wake-now')), true)
  await handle({ do: 'message', text: 'hello' }, env)
  await handle({ do: 'message', text: 'again' }, env)
  const inbox = readdirSync(join(c, 'inbox'))
  assert.equal(inbox.length, 2)
  assert.ok(inbox.every((f) => /\.json$/.test(f)))
  assert.deepEqual(inbox.map((f) => JSON.parse(readFileSync(join(c, 'inbox', f), 'utf8')).text).sort(), ['again', 'hello'])
  await handle({ do: 'limits', weeklyShare: 0.3 }, env)
  await handle({ do: 'limits', fiveHourReserve: 0.6 }, env)
  assert.deepEqual(JSON.parse(readFileSync(join(c, 'limits.json'), 'utf8')), { weeklyShare: 0.3, fiveHourReserve: 0.6 })
})

test('control files are written whole', async () => {
  const { env, dataDir } = setup()
  const c = join(dataDir, 'control')
  await handle({ do: 'limits', weeklyShare: 0.3 }, env)
  const before = statSync(join(c, 'limits.json')).ino
  await handle({ do: 'limits', weeklyShare: 0.4 }, env)
  // a temp file renamed over the target is a new inode; an in-place write would keep the old one
  assert.notEqual(statSync(join(c, 'limits.json')).ino, before)
  await handle({ do: 'message', text: 'hi' }, env)
  await handle({ do: 'wake-now' }, env)
  const left = [...readdirSync(c), ...readdirSync(join(c, 'inbox'))].filter((f) => f.endsWith('.tmp'))
  assert.deepEqual(left, [])
})

test('backup keeps a verified copy, and the 15th backup removes the oldest', async () => {
  const { env, dataDir, backupDir } = setup()
  makeBrain(join(dataDir, 'brain.db'), 'alive')
  assert.deepEqual(await handle({ do: 'backup' }, env), { ok: true })
  const [first] = listBackups(backupDir)
  assert.match(first, /^brain-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.db$/)
  assert.equal(readBrain(join(backupDir, first)), 'alive')
  for (let i = 0; i < 14; i++) assert.equal((await handle({ do: 'backup' }, env)).ok, true)
  const names = listBackups(backupDir)
  assert.equal(names.length, 14)
  assert.equal(names.includes(first), false)
  assert.deepEqual(names, [...names].sort())
})

test('restore rejects names with a slash or dot-dot and names not in the list', async () => {
  const { env, dataDir, backupDir, calls } = setup()
  makeBrain(join(dataDir, 'brain.db'), 'now')
  await handle({ do: 'backup' }, env)
  for (const name of ['../brain.db', 'a/b.db', '..', 'brain-2020-01-01T00-00-00.db', 'before-restore-x.db', '']) {
    assert.equal((await handle({ do: 'restore', name }, env)).ok, false, name)
  }
  assert.deepEqual(calls, [])
  assert.equal(readBrain(join(dataDir, 'brain.db')), 'now')
  assert.equal(listBackups(backupDir).length, 1)
})

test('restore stops the engine, keeps a copy of the current brain, swaps, removes old -wal and -shm files, and starts', async () => {
  const { env, dataDir, backupDir, calls } = setup()
  makeBrain(join(dataDir, 'brain.db'), 'old')
  await handle({ do: 'backup' }, env)
  const [name] = listBackups(backupDir)
  makeBrain(join(dataDir, 'brain.db'), 'current')
  writeFileSync(join(dataDir, 'brain.db-wal'), 'stale')
  writeFileSync(join(dataDir, 'brain.db-shm'), 'stale')
  const order: string[] = []
  const env2: HelperEnv = { ...env, service: (a) => { order.push(a); calls.push(a); order.push(existsSync(join(dataDir, 'brain.db-wal')) ? 'wal' : 'nowal') } }
  assert.deepEqual(await handle({ do: 'restore', name }, env2), { ok: true })
  assert.deepEqual(order, ['stop', 'wal', 'start', 'nowal'])
  assert.equal(readBrain(join(dataDir, 'brain.db')), 'old')
  assert.equal(existsSync(join(dataDir, 'brain.db-wal')), false)
  assert.equal(existsSync(join(dataDir, 'brain.db-shm')), false)
  const kept = readdirSync(backupDir).filter((f) => f.startsWith('before-restore-'))
  assert.equal(kept.length, 1)
  assert.equal(readBrain(join(backupDir, kept[0])), 'current')
  assert.equal(listBackups(backupDir).length, 1)
})

test('a corrupt backup fails its integrity check and the current brain stays', async () => {
  const { env, dataDir, backupDir, calls } = setup()
  makeBrain(join(dataDir, 'brain.db'), 'current')
  mkdirSync(backupDir)
  writeFileSync(join(backupDir, 'brain-2026-01-01T00-00-00.db'), 'this is not a database'.repeat(100))
  const r = await handle({ do: 'restore', name: 'brain-2026-01-01T00-00-00.db' }, env)
  assert.equal(r.ok, false)
  assert.deepEqual(calls, [])
  assert.equal(readBrain(join(dataDir, 'brain.db')), 'current')
  assert.deepEqual(readdirSync(backupDir).filter((f) => f.startsWith('before-restore-')), [])
})

test('restore while creature.service is not enabled swaps the brain but does not start it, and says so', async () => {
  const { dataDir, backupDir, calls, env } = setup()
  makeBrain(join(dataDir, 'brain.db'), 'old')
  assert.equal((await handle({ do: 'backup' }, env)).ok, true)
  const name = listBackups(backupDir)[0]!
  makeBrain(join(dataDir, 'brain.db'), 'new')
  calls.length = 0
  const r = await handle({ do: 'restore', name }, { ...env, isEnabled: () => false })
  assert.equal(r.ok, true)
  assert.match(r.note ?? '', /not enabled/)
  assert.deepEqual(calls, ['stop'])
  assert.equal(readBrain(join(dataDir, 'brain.db')), 'old')
})

test('restore still starts the engine when something fails after the stop', async () => {
  const { env, dataDir, backupDir, calls } = setup()
  makeBrain(join(dataDir, 'brain.db'), 'x')
  await handle({ do: 'backup' }, env)
  const [name] = listBackups(backupDir)
  // a directory where the wal file should be makes the cleanup fail
  mkdirSync(join(dataDir, 'brain.db-wal'))
  writeFileSync(join(dataDir, 'brain.db-wal', 'f'), 'x')
  const r = await handle({ do: 'restore', name }, env)
  assert.equal(r.ok, false)
  assert.deepEqual(calls, ['stop', 'start'])
})

test('the socket answers one JSON line per connection and refuses requests over 16 KB', async () => {
  const { env, dataDir, root } = setup()
  const socketPath = join(root, 'h.sock')
  const server = await startHelper({ socketPath, env })
  const ask = (payload: string) => new Promise<string>((resolve, reject) => {
    const s = connect(socketPath)
    let out = ''
    s.on('data', (d) => { out += d })
    s.on('close', () => resolve(out))
    s.on('error', reject)
    s.write(payload)
  })
  try {
    assert.equal((statSync(socketPath).mode & 0o777).toString(8), '660')
    assert.deepEqual(JSON.parse(await ask('{"do":"pause"}\n')), { ok: true })
    assert.equal(existsSync(join(dataDir, 'control', 'pause')), true)
    assert.equal(JSON.parse(await ask('not json\n')).ok, false)
    const big = JSON.parse(await ask(JSON.stringify({ do: 'message', text: 'x'.repeat(20_000) }) + '\n'))
    assert.equal(big.ok, false)
    assert.equal(existsSync(join(dataDir, 'control', 'inbox')), false)
  } finally {
    server.close()
  }
})

test('a symlinked control or inbox folder is refused', async () => {
  const { env, dataDir, root } = setup()
  const elsewhere = join(root, 'elsewhere')
  mkdirSync(elsewhere)
  symlinkSync(elsewhere, join(dataDir, 'control'))
  for (const cmd of [{ do: 'pause' }, { do: 'message', text: 'hi' }, { do: 'limits', weeklyShare: 0.5 }]) {
    assert.equal((await handle(cmd, env)).ok, false)
  }
  assert.deepEqual(readdirSync(elsewhere), [])
  rmSync(join(dataDir, 'control'))
  mkdirSync(join(dataDir, 'control'))
  symlinkSync(elsewhere, join(dataDir, 'control', 'inbox'))
  assert.equal((await handle({ do: 'message', text: 'hi' }, env)).ok, false)
  assert.deepEqual(readdirSync(elsewhere), [])
})

test('a symlinked brain.db is refused for backup and restore', async () => {
  const { env, dataDir, backupDir, root, calls } = setup()
  makeBrain(join(root, 'real.db'), 'real')
  symlinkSync(join(root, 'real.db'), join(dataDir, 'brain.db'))
  assert.equal((await handle({ do: 'backup' }, env)).ok, false)
  assert.deepEqual(listBackups(backupDir), [])
  mkdirSync(backupDir)
  makeBrain(join(backupDir, 'brain-2026-01-01T00-00-00.db'), 'old')
  assert.equal((await handle({ do: 'restore', name: 'brain-2026-01-01T00-00-00.db' }, env)).ok, false)
  assert.deepEqual(calls, [])
  assert.equal(readBrain(join(root, 'real.db')), 'real')
})

test('backup opens the brain read-only and leaves no new -wal or -shm files', async () => {
  const { env, dataDir } = setup()
  makeBrain(join(dataDir, 'brain.db'), 'x')
  const before = readdirSync(dataDir).sort()
  assert.deepEqual(await handle({ do: 'backup' }, env), { ok: true })
  assert.deepEqual(readdirSync(dataDir).sort(), before)
})

test('a brain that cannot be copied is kept as it is by a restore', async () => {
  const { env, dataDir, backupDir } = setup()
  const brain = join(dataDir, 'brain.db')
  makeBrain(brain, 'good')
  await handle({ do: 'backup' }, env)
  const [name] = listBackups(backupDir)
  rmSync(brain); writeFileSync(brain, 'not a brain')
  assert.deepEqual(await handle({ do: 'restore', name }, env), { ok: true })
  assert.equal(readBrain(brain), 'good')
  const [kept] = readdirSync(backupDir).filter((f) => f.startsWith('before-restore-'))
  assert.equal(readFileSync(join(backupDir, kept!), 'utf8'), 'not a brain')
})

test('restore keeps only the newest 14 before-restore copies', async () => {
  const { env, dataDir, backupDir } = setup()
  makeBrain(join(dataDir, 'brain.db'), 'x')
  await handle({ do: 'backup' }, env)
  const [name] = listBackups(backupDir)
  for (let i = 0; i < 16; i++) assert.equal((await handle({ do: 'restore', name }, env)).ok, true)
  assert.equal(readdirSync(backupDir).filter((f) => f.startsWith('before-restore-')).length, 14)
})

const SCHED = [{ start: '08:00', end: '20:00', share: 0.5 }, { start: '20:00', end: '08:00', share: 0 }]
const PARTS = [{ start: '08:00', end: '20:00', profile: 'p1' }, { start: '20:00', end: '08:00', profile: 'asleep' }]

test('settings merges into limits.json and keeps other keys', async () => {
  const { env, dataDir } = setup()
  const c = join(dataDir, 'control')
  mkdirSync(c)
  writeFileSync(join(c, 'limits.json'), JSON.stringify({ weeklyShare: 0.3, models: { routine: 'haiku' } }))
  const before = statSync(join(c, 'limits.json')).ino
  assert.deepEqual(await handle({ do: 'settings', set: { schedule: SCHED, models: { deep: 'sonnet' } } }, env), { ok: true })
  // the older schedule is saved in the newer form: parts naming profiles, and the quota
  assert.deepEqual(JSON.parse(readFileSync(join(c, 'limits.json'), 'utf8')), {
    models: { routine: 'haiku', deep: 'sonnet' }, quota: { fiveHour: 0.5, week: 0.3 },
    profiles: { p1: { maxWakeMinutes: 60, maxRestMinutes: 5 } }, schedule: PARTS,
  })
  const st = statSync(join(c, 'limits.json'))
  assert.notEqual(st.ino, before)
  assert.equal(st.uid, statSync(dataDir).uid)
})

test('a schedule with run time per wake is saved, and an old budget key in limits.json is kept', async () => {
  const { env, dataDir } = setup()
  const c = join(dataDir, 'control')
  mkdirSync(c)
  writeFileSync(join(c, 'limits.json'), JSON.stringify({ weeklyBudgetUsd: 20, weeklyShare: 0.3 }))
  const sched = [{ ...SCHED[0]!, maxWakeMinutes: 720 }, { ...SCHED[1]!, maxWakeMinutes: 0 }]
  assert.deepEqual(await handle({ do: 'settings', set: { schedule: sched } }, env), { ok: true })
  assert.deepEqual(JSON.parse(readFileSync(join(c, 'limits.json'), 'utf8')), {
    weeklyBudgetUsd: 20, quota: { fiveHour: 0.5, week: 0.3 }, profiles: { p1: { maxWakeMinutes: null, maxRestMinutes: 5 } }, schedule: PARTS,
  })
  const r = await handle({ do: 'settings', set: { schedule: [{ ...SCHED[0]!, maxWakeMinutes: 721 }, SCHED[1]] } }, env)
  assert.deepEqual(r, { ok: false, error: "run time per wake must be whole minutes from 0 to the window's length" })
})

test('a schedule with a gap is refused and limits.json is unchanged', async () => {
  const { env, dataDir } = setup()
  const c = join(dataDir, 'control')
  mkdirSync(c)
  writeFileSync(join(c, 'limits.json'), '{"weeklyShare":0.3}')
  const r = await handle({ do: 'settings', set: { schedule: [{ start: '00:00', end: '12:00', share: 1 }, { start: '13:00', end: '00:00', share: 1 }] } }, env)
  assert.deepEqual(r, { ok: false, error: 'windows must follow each other with no gap or overlap' })
  assert.equal(readFileSync(join(c, 'limits.json'), 'utf8'), '{"weeklyShare":0.3}')
})

test('models outside haiku, sonnet and opus, the removed budget and unknown keys are refused', async () => {
  const { env, dataDir } = setup()
  for (const b of [
    { do: 'settings', set: { models: { routine: 'gpt-5' } } }, { do: 'settings', set: { weeklyBudgetUsd: 20 } },
    { do: 'settings', set: { timeZone: 'UTC' } }, { do: 'settings', set: { weeklyShare: 0.2 }, extra: 1 }, { do: 'settings' },
    { do: 'settings-get', extra: 1 },
  ]) {
    const r = await handle(b, env)
    assert.equal(r.ok, false, JSON.stringify(b))
  }
  assert.equal(existsSync(join(dataDir, 'control')), false)
})

test('a symlink planted at limits.json is not followed', async () => {
  const { env, dataDir, root } = setup()
  const c = join(dataDir, 'control')
  mkdirSync(c)
  writeFileSync(join(root, 'victim'), 'keep')
  symlinkSync(join(root, 'victim'), join(c, 'limits.json'))
  assert.equal((await handle({ do: 'settings', set: { weeklyShare: 0.2 } }, env)).ok, false)
  assert.equal(readFileSync(join(root, 'victim'), 'utf8'), 'keep')
})

test('settings are read again when a file is another one, and a limit file that comes later counts', async () => {
  const { env, dataDir } = setup(), limits = join(dataDir, 'control', 'limits.json'), old = new Date(Date.now() - 60_000)
  const share = async () => ((await handle({ do: 'settings-get' }, env)) as any).settings.quota.week
  const first = await share()
  assert.equal(await share(), first)
  mkdirSync(join(dataDir, 'control'), { recursive: true })
  writeFileSync(limits, '{"weeklyShare":0.11}')
  assert.equal(await share(), 0.11)
  // as long as before, and with an old time on it
  writeFileSync(limits, '{"weeklyShare":0.12}'); utimesSync(limits, old, old)
  assert.equal(await share(), 0.12)
  await new Promise((r) => setTimeout(r, 2100))
  assert.equal(await share(), 0.12)
  writeFileSync(limits, '{"weeklyShare":0.13}'); utimesSync(limits, old, old)
  assert.equal(await share(), 0.13)
  rmSync(limits)
  assert.equal(await share(), first)
})

test('settings-get returns effective settings, the zone and which keys are overridden', async () => {
  const { env, dataDir } = setup()
  mkdirSync(join(dataDir, 'control'))
  writeFileSync(join(dataDir, 'config.json'), JSON.stringify({ weeklyBudgetUsd: 40, timeZone: 'Europe/Berlin' }))
  writeFileSync(join(dataDir, 'control', 'limits.json'), JSON.stringify({ schedule: SCHED, weeklyShare: 0.3, bogus: 1 }))
  const r = await handle({ do: 'settings-get' }, env) as any
  assert.equal(r.ok, true)
  assert.deepEqual(r.settings.schedule, PARTS)
  assert.deepEqual(r.settings.quota, { fiveHour: 0.5, week: 0.3 })
  assert.deepEqual(r.settings.profiles.map((p: any) => p.id), ['asleep', 'dozing', 'steady', 'restless', 'p1'])
  assert.equal('weeklyBudgetUsd' in r.settings, false, 'an old budget key is ignored')
  assert.equal(r.timeZone, 'Europe/Berlin')
  assert.deepEqual(r.overridden.sort(), ['profiles', 'quota', 'schedule'])
  giveZone(env, 'Asia/Tokyo')
  assert.equal((await handle({ do: 'settings-get' }, env) as any).timeZone, 'Asia/Tokyo', 'what its person set decides')
  assert.equal(JSON.parse(readFileSync(join(dataDir, 'control', 'limits.json'), 'utf8')).weeklyShare, 0.3, 'the rest stays')
  writeFileSync(join(dataDir, 'config.json'), '{"timeZone":null}')
  rmSync(join(dataDir, 'control', 'limits.json'))
  const d = await handle({ do: 'settings-get' }, env) as any
  assert.equal(d.timeZone, Intl.DateTimeFormat().resolvedOptions().timeZone)
  assert.deepEqual(d.overridden, [])
  assert.deepEqual(d.settings.quota, { fiveHour: 1, week: 0.5 })
})

const SECRET = 'hunter2-xyz-secret'
const acct = (service: string, username: string, secret = SECRET, note?: string) => ({ do: 'accounts-add', account: { service, username, secret, ...(note ? { note } : {}) } })

test('accounts-add writes accounts.json 0600 as the creature, inside creatureHome', async () => {
  const { creatureHome, dataDir, env } = setup()
  assert.deepEqual(await handle(acct('github.com', 'evoflock'), env), { ok: true })
  const file = join(creatureHome, 'accounts.json')
  const st = statSync(file)
  assert.equal(st.mode & 0o777, 0o600)
  assert.equal(st.uid, process.getuid!())
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), [{ service: 'github.com', username: 'evoflock', secret: SECRET, by: 'maker' }])
  assert.equal(readFileSync(file, 'utf8'), JSON.stringify([{ service: 'github.com', username: 'evoflock', secret: SECRET, by: 'maker' }], null, 2) + '\n')
  assert.equal(existsSync(join(dataDir, 'accounts.json')), false)
  // a bad account is refused without echoing what was sent
  const bad = await handle(acct('git hub/x', 'evoflock', SECRET), env)
  assert.equal(bad.ok, false)
  assert.equal(JSON.stringify(bad).includes(SECRET), false)
  assert.equal(JSON.stringify(bad).includes('git hub/x'), false)
  // an unreadable file is replaced whole
  writeFileSync(file, '{broken')
  assert.equal((await handle(acct('a', 'b'), env)).ok, true)
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), [{ service: 'a', username: 'b', secret: SECRET, by: 'maker' }])
  // a symlink planted at accounts.json is not followed
  const elsewhere = join(creatureHome, 'elsewhere')
  writeFileSync(elsewhere, 'keep')
  rmSync(file)
  symlinkSync(elsewhere, file)
  assert.equal((await handle(acct('c', 'd'), env)).ok, false)
  assert.equal(readFileSync(elsewhere, 'utf8'), 'keep')
})

test('accounts-get returns services, usernames and notes but no secret', async () => {
  const { env } = setup()
  assert.deepEqual(await handle({ do: 'accounts-get' }, env), { ok: true, accounts: [] })
  await handle(acct('github.com', 'evoflock', SECRET, 'for its code'), env)
  const result = await handle({ do: 'accounts-get' }, env)
  assert.deepEqual(result, { ok: true, accounts: [{ service: 'github.com', username: 'evoflock', note: 'for its code', by: 'maker' }] })
  assert.equal(JSON.stringify(result).includes(SECRET), false)
  assert.equal((await handle({ do: 'accounts-get', x: 1 }, env)).ok, false)
})

test('accounts-remove drops one and keeps the rest', async () => {
  const { creatureHome, env } = setup()
  await handle(acct('a', 'one'), env)
  await handle(acct('b', 'two'), env)
  assert.deepEqual(await handle({ do: 'accounts-remove', service: 'a', username: 'one' }, env), { ok: true })
  assert.deepEqual(JSON.parse(readFileSync(join(creatureHome, 'accounts.json'), 'utf8')).map((a: { service: string }) => a.service), ['b'])
  assert.equal((await handle({ do: 'accounts-remove', service: 'a' }, env)).ok, false)
})

test('writeAs keeps its 0644 default for other files', async () => {
  const { dataDir } = setup()
  const owner = { uid: process.getuid!(), gid: process.getgid!() }
  writeAs(owner, dataDir, join(dataDir, 'x.json'), '{}')
  assert.equal(statSync(join(dataDir, 'x.json')).mode & 0o777, 0o644)
})

test('a creature that pauses the process writing its file holds the helper up for 10 seconds, and the page is told', async () => {
  const { env, dataDir } = setup()
  const done = pauser('pause', dataDir)
  try {
    let r = await handle({ do: 'pause' }, env)
    const from = Date.now()
    // one that was over before it could be paused does not count
    while (r.ok && Date.now() - from < 20_000) r = await handle({ do: 'pause' }, env)
    assert.deepEqual(r, { ok: false, error: 'its computer is very busy and did not answer within 10 seconds. Try again in a minute' })
  } finally { done() }
  const started = Date.now()
  const fifo = join(dataDir, 'fifo')
  execFileSync('mkfifo', [fifo])
  const fd = openSync(fifo, 'r+')
  try { assert.throws(() => writeAs(resolveOwner(dataDir), dataDir, join(dataDir, 'x'), fd, 0o644, 1000), /within 1 seconds/) } finally { closeSync(fd) }
  assert.ok(Date.now() - started < 9000, 'a caller can set its own time')
})

test('an oversized or unreadable accounts.json is replaced whole on add', async () => {
  const { creatureHome, env } = setup()
  const file = join(creatureHome, 'accounts.json')
  writeFileSync(file, 'x'.repeat(1024 * 1024 + 10))
  assert.deepEqual(await handle({ do: 'accounts-get' }, env), { ok: true, accounts: [] })
  assert.equal((await handle(acct('a', 'b'), env)).ok, true)
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).map((a: { service: string }) => a.service), ['a'])
  writeFileSync(file, '{not json')
  assert.deepEqual(await handle({ do: 'accounts-get' }, env), { ok: true, accounts: [] })
})

test('an accounts.json that cannot be read fails the command and is kept', async () => {
  const { creatureHome, env } = setup()
  const file = join(creatureHome, 'accounts.json')
  assert.equal((await handle(acct('a', 'b'), env)).ok, true)
  chmodSync(file, 0o000) // EACCES: never treated as empty, or the next add would wipe it
  try {
    assert.equal((await handle({ do: 'accounts-get' }, env)).ok, false)
    assert.equal((await handle(acct('c', 'd'), env)).ok, false)
  } finally { chmodSync(file, 0o600) }
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).map((a: { service: string }) => a.service), ['a'])
  rmSync(file); mkdirSync(file) // a folder is not a file to replace
  assert.equal((await handle({ do: 'accounts-get' }, env)).ok, false)
})

test('a plain file is read with a buffer of its own size, and never past 1 MB', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'plain-')), at = (n: number) => { const p = join(dir, String(n)); writeFileSync(p, 'x'.repeat(n)); return p }
  const alloc = mock.method(Buffer, 'alloc')
  try {
    for (const n of [0, 300, 1024 * 1024]) assert.equal(readPlain(at(n)).length, n)
    assert.throws(() => readPlain(at(1024 * 1024 + 1)), /over 1 MB/)
    assert.deepEqual(alloc.mock.calls.map((c) => c.arguments[0]), [1, 301, 1024 * 1024 + 1, 1024 * 1024 + 1])
  } finally { alloc.mock.restore() }
})

test('readAs refuses a symlinked target', async () => {
  const { dataDir } = setup()
  const owner = { uid: process.getuid!(), gid: process.getgid!() }
  writeFileSync(join(dataDir, 'real'), 'secret')
  symlinkSync(join(dataDir, 'real'), join(dataDir, 'link'))
  assert.throws(() => readAs(owner, dataDir, join(dataDir, 'link')), /not a regular file/)
  assert.equal(readAs(owner, dataDir, join(dataDir, 'real')), 'secret')
})

test('a schedule with max rest between wakes is saved; out of range is refused', async () => {
  const { env, dataDir } = setup()
  const c = join(dataDir, 'control')
  mkdirSync(c)
  const sched = [{ ...SCHED[0]!, maxRestMinutes: 30 }, { ...SCHED[1]!, maxRestMinutes: 0 }]
  assert.deepEqual(await handle({ do: 'settings', set: { schedule: sched } }, env), { ok: true })
  const l = JSON.parse(readFileSync(join(c, 'limits.json'), 'utf8'))
  assert.deepEqual([l.schedule, l.profiles], [PARTS, { p1: { maxWakeMinutes: 60, maxRestMinutes: 30 } }])
  const r = await handle({ do: 'settings', set: { schedule: [{ ...SCHED[0]!, maxRestMinutes: 1441 }, SCHED[1]] } }, env)
  assert.deepEqual(r, { ok: false, error: 'rest between wakes must be whole minutes from 0 to 1440' })
})

test('a message returns its inbox id', async () => {
  const { env, dataDir } = setup()
  const r = await handle({ do: 'message', text: 'hello' }, env)
  assert.equal(r.ok, true)
  assert.match(r.id!, /^\d+-[0-9a-f]{8}$/)
  assert.deepEqual(readdirSync(join(dataDir, 'control', 'inbox')), [`${r.id}.json`])
})

test('accounts Wren saved itself keep their by: self through the helper, and say who added each', async () => {
  const { creatureHome, env } = setup()
  const file = join(creatureHome, 'accounts.json')
  writeFileSync(file, JSON.stringify([
    { service: 'forum', username: 'wren_', secret: 'its-own-1', by: 'self' },
    { service: 'old', username: 'o', secret: 'older-123' },
    { service: 'x', username: 'y', secret: 'z', by: 'someone' },
  ]), { mode: 0o600 })
  assert.equal((await handle(acct('github.com', 'evoflock'), env)).ok, true)
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).map((a: any) => [a.service, a.by]), [['forum', 'self'], ['old', undefined], ['x', undefined], ['github.com', 'maker']])
  assert.deepEqual((await handle({ do: 'accounts-get' }, env)).accounts!.map((a) => a.by), ['self', undefined, undefined, 'maker'])
  // the web cannot claim an account is Wren's
  assert.equal((await handle({ do: 'accounts-add', account: { service: 'a', username: 'b', secret: 'c', by: 'self' } }, env)).ok, false)
})

test("its own profiles' names are kept in its keeper data, not in limits.json where it reads", async () => {
  const { env, dataDir, root } = setup()
  mkdirSync(join(dataDir, 'control'))
  const keeperData = join(root, 'keeper')
  mkdirSync(keeperData)
  const e = { ...env, life: { keeperData } as HelperEnv['life'] }
  const set = {
    profiles: [{ id: 'new-a', name: 'Night owl', maxSessionMinutes: null, maxRestMinutes: null }],
    schedule: [{ start: '20:00', end: '08:00', profile: 'new-a' }, { start: '08:00', end: '20:00', profile: 'steady' }],
  }
  assert.deepEqual(await handle({ do: 'settings', set }, e), { ok: true })
  const limits = readFileSync(join(dataDir, 'control', 'limits.json'), 'utf8')
  assert.ok(!limits.includes('Night owl'))
  assert.deepEqual(JSON.parse(readFileSync(join(keeperData, 'profile-names.json'), 'utf8')), { p1: 'Night owl' })
  assert.equal(statSync(join(keeperData, 'profile-names.json')).mode & 0o777, 0o640)
  const r = await handle({ do: 'settings-get' }, e) as any
  assert.deepEqual(r.settings.profiles.at(-1), { id: 'p1', name: 'Night owl', builtin: false, maxSessionMinutes: null, maxRestMinutes: null })
  assert.deepEqual(r.settings.schedule, [{ start: '20:00', end: '08:00', profile: 'p1' }, { start: '08:00', end: '20:00', profile: 'steady' }])
  // a part naming a profile that does not exist is refused, and nothing changes
  const bad = await handle({ do: 'settings', set: { schedule: [{ start: '00:00', end: '00:00', profile: 'p7' }] } }, e)
  assert.deepEqual(bad, { ok: false, error: 'every part must name a known profile' })
  assert.equal(readFileSync(join(dataDir, 'control', 'limits.json'), 'utf8'), limits)
})

test('what the system said stays in the log; our own reasons come through', async () => {
  const said: string[] = []
  const log = mock.method(console, 'error', (...a: unknown[]) => { said.push(a.join(' ')) })
  try {
    const root = mkdtempSync(join(tmpdir(), 'plain-'))
    const env: HelperEnv = { dataDir: join(root, 'data'), backupDir: join(root, 'b'), creatureHome: root, service: () => {}, isEnabled: () => true, clock: () => 1, owner: { uid: process.getuid!(), gid: process.getgid!() } }
    mkdirSync(env.dataDir)
    assert.equal((await handle({ do: 'backup' }, env)).error, 'brain.db does not exist')
    assert.equal((await handle({ do: 'restore', name: 'x' }, env)).error, 'no such backup')
    assert.equal(said.length, 0)
    writeFileSync(join(env.dataDir, 'control'), 'a file in its place')
    const general = 'something failed on its machine; the log there has the details'
    assert.deepEqual(await handle({ do: 'pause' }, env), { ok: false, error: general })
    writeFileSync(join(env.dataDir, 'brain.db'), 'not a database')
    assert.deepEqual(await handle({ do: 'backup' }, env), { ok: false, error: general })
    assert.match(said.join('\n'), /pause.*not a plain folder[^]*backup.*not a database/)
  } finally { log.mock.restore() }
})

test('a command that breaks in an unexpected way is answered in our own words', async () => {
  const log = mock.method(console, 'error', () => {})
  const socketPath = join(mkdtempSync(join(tmpdir(), 'sock-')), 'h.sock')
  const server = await startHelper({ socketPath, env: {} as HelperEnv, dispatch: async () => { throw new Error('EACCES /etc/x') } })
  try {
    const out = await new Promise<string>((resolve) => { const s = connect(socketPath); let o = ''; s.on('data', (x) => { o += x }).on('close', () => resolve(o)); s.write('{"do":"x"}\n') })
    assert.deepEqual(JSON.parse(out), { ok: false, error: 'something failed on its machine; the log there has the details' })
  } finally { server.close(); log.mock.restore() }
})

test('what a write that was ended left behind is gone after the next write of that file; a link is only unlinked', () => {
  const { dataDir } = setup()
  const left = (name: string, x = 'a1b2c3d4e5f6') => join(dataDir, `${name}.${x}.tmp`)
  for (const f of [left('x.json'), left('y.json'), join(dataDir, 'x.json.mine.tmp'), join(dataDir, 'other')]) writeFileSync(f, 'half')
  symlinkSync(join(dataDir, 'other'), left('x.json', '000000000000'))
  writeAs(resolveOwner(dataDir), dataDir, join(dataDir, 'x.json'), '{}')
  assert.deepEqual(readdirSync(dataDir).filter((f) => /tmp|other|x.json/.test(f)).sort(), ['other', 'x.json', 'x.json.mine.tmp', 'y.json.a1b2c3d4e5f6.tmp'])
})

test('a backup is waited for however long it takes; another command is not', async () => {
  const { env, dataDir } = setup()
  const server = await startHelper({ socketPath: join(dataDir, 's'), env, claudeWaitMs: 100, dispatch: async () => { await new Promise((r) => setTimeout(r, 600)); return { ok: true } } })
  const ask = (what: string) => new Promise<string>((resolve) => { let got = ''; const s = connect(join(dataDir, 's')); s.on('connect', () => s.write(JSON.stringify({ do: what }) + '\n')); s.on('data', (b) => { got += b }); s.on('error', () => {}); s.on('close', () => resolve(got.trim())) })
  try { assert.deepEqual([await ask('backup'), await ask('pause')], ['{"ok":true}', '']) } finally { server.close() }
})
