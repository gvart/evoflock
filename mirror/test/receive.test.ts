import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { EventLog, REMOVED, rowSha, type Row } from '../../keeper/src/log.ts'
import { CUT, wordsOf } from '../../keeper/src/words.ts'
import { send } from '../../keeper/src/mirror-send.ts'
import { pull, clear, sshFetch, runAlertCmd, type Fetch } from '../receive.ts'
import { spawnSync } from 'node:child_process'

const T0 = 1_800_000_000_000

function pi(n: number, change?: number) {
  const dir = mkdtempSync(join(tmpdir(), 'mirror-pi-'))
  const eventsDb = join(dir, 'events.db')
  const log = new EventLog(eventsDb, () => T0)
  for (let i = 1; i <= n; i++) log.append({ at: T0 + i, wakeId: null, source: 'keeper', type: 'note', payload: { i, x: i === change ? 'other' : 'same' } })
  log.close()
  return eventsDb
}

function setup(n: number) {
  const s = { eventsDb: pi(n), requests: [] as string[], alerts: [] as string[] }
  const dir = mkdtempSync(join(tmpdir(), 'mirror-'))
  const fetch: Fetch = async (after, status, verified) => {
    s.requests.push(`pull ${after} ${status} ${verified}`)
    const lines: string[] = []
    send({ eventsDb: s.eventsDb, stateFile: join(s.eventsDb, '..', 'state.json'), req: { after, status, verified }, now: () => T0, client: null, out: (l) => { lines.push(l) }, limit: 10 })
    return lines
  }
  const o = { db: join(dir, 'events.db'), fetch, now: () => T0 + 99, alert: (m: string) => { s.alerts.push(m) } }
  const stored = () => (new DatabaseSync(o.db).prepare('SELECT seq FROM events ORDER BY seq').all() as { seq: number }[]).map((r) => r.seq)
  const alertsLog = () => existsSync(join(dir, 'alerts.log')) ? readFileSync(join(dir, 'alerts.log'), 'utf8').split('\n').filter(Boolean) : []
  return { s, o, stored, alertsLog }
}

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i)

test('a fresh mirror catches up in batches and verifies', async () => {
  const { s, o, stored } = setup(25)
  assert.deepEqual(await pull(o), { status: 'ok', head: 25, added: 25 })
  assert.deepEqual(stored(), range(1, 25))
  assert.deepEqual(s.requests, ['pull 0 new 0', 'pull 10 ok 10', 'pull 19 ok 19'])
  assert.deepEqual(s.alerts, [])
})

test('after being off it continues from its head', async () => {
  const { s, o, stored } = setup(12)
  await pull(o)
  const log = new EventLog(s.eventsDb, () => T0)
  for (let i = 13; i <= 18; i++) log.append({ at: T0 + i, wakeId: null, source: 'keeper', type: 'note', payload: { i, x: 'same' } })
  log.close()
  s.requests.length = 0
  assert.deepEqual(await pull(o), { status: 'ok', head: 18, added: 6 })
  assert.deepEqual(s.requests, ['pull 12 ok 12'])
  assert.deepEqual(stored(), range(1, 18))
})

test('a missing row is a gap and stops the pull', async () => {
  const { s, o, stored, alertsLog } = setup(25)
  const db = new DatabaseSync(s.eventsDb)
  db.exec('DELETE FROM events WHERE seq = 15')
  db.close()
  const r = await pull(o)
  assert.equal(r.status, 'gap')
  assert.deepEqual(stored(), range(1, 14))
  assert.equal(alertsLog().length, 1)
  assert.match(alertsLog()[0], /^\S+Z gap at seq 15$/)
  assert.equal(s.alerts.length, 1)
})

test('an edited payload is broken', async () => {
  const { s, o, stored } = setup(25)
  const db = new DatabaseSync(s.eventsDb)
  db.exec(`UPDATE events SET payload = '{"i":7,"x":"edited"}' WHERE seq = 7`)
  db.close()
  assert.equal((await pull(o)).status, 'broken')
  assert.deepEqual(stored(), range(1, 6))
})

test("a rewritten but valid chain on the Pi is caught at the mirror's head", async () => {
  const { s, o, stored, alertsLog } = setup(25)
  await pull(o)
  s.eventsDb = pi(25, 5)
  const log = new EventLog(s.eventsDb, () => T0)
  assert.equal(log.verify().ok, true)
  log.close()
  assert.deepEqual(await pull(o), { status: 'rewritten', head: 25, added: 0 })
  assert.deepEqual(stored(), range(1, 25))
  assert.match(alertsLog()[0], / rewritten at seq 25$/)
})

test('a shorter history on the Pi is caught', async () => {
  const { s, o } = setup(25)
  await pull(o)
  s.eventsDb = pi(20)
  assert.equal((await pull(o)).status, 'rewritten')
})

test('the status reaches the Pi on the next pull', async () => {
  const { s, o } = setup(25)
  await pull(o)
  s.eventsDb = pi(25, 5)
  await pull(o)
  await pull(o)
  assert.equal(s.requests.at(-1), 'pull 25 rewritten 25')
  const state = JSON.parse(readFileSync(join(s.eventsDb, '..', 'state.json'), 'utf8'))
  assert.equal(state.status, 'rewritten')
})

test('a failed fetch is a fault, and keeps the last verdict for the next pull', async () => {
  const { s, o, alertsLog } = setup(25)
  await pull(o)
  s.eventsDb = pi(25, 5)
  await pull(o)
  const r = await pull({ ...o, fetch: async () => { throw new Error('ssh timed out') } })
  assert.equal(r.error, 'ssh timed out')
  assert.match(alertsLog().at(-1)!, /^\S+Z fault ssh timed out$/)
  assert.equal(s.alerts.length, 2)
  const meta = new DatabaseSync(o.db).prepare('SELECT last_error, last_error_at FROM meta').get() as Record<string, unknown>
  assert.deepEqual({ ...meta }, { last_error: 'ssh timed out', last_error_at: T0 + 99 })
  await pull(o)
  assert.equal(s.requests.at(-1), 'pull 25 rewritten 25')
})

for (const [name, lines] of [
  ['no end line', ['{"seq":1}']],
  ['a JSON parse error', ['{nope']],
  ['a bad field type', null],
] as const) {
  test(`${name} is a fault and stores nothing`, async () => {
    const { o, stored, alertsLog } = setup(3)
    const fetch: Fetch = lines ? async () => [...lines] : async (a, st, v) => {
      const real = await o.fetch(a, st, v)
      const r = JSON.parse(real[1]); r.recordedAt = String(r.recordedAt); real[1] = JSON.stringify(r)
      return real
    }
    const r = await pull({ ...o, fetch })
    assert.ok(r.error)
    assert.deepEqual(stored(), [])
    assert.match(alertsLog()[0], / fault /)
  })
}

test('broken stays reported until cleared', async () => {
  const { s, o } = setup(10)
  const db = new DatabaseSync(s.eventsDb)
  const good = (db.prepare('SELECT payload FROM events WHERE seq = 7').get() as { payload: string }).payload
  db.prepare('UPDATE events SET payload = ? WHERE seq = 7').run('{"i":7,"x":"edited"}')
  assert.equal((await pull(o)).status, 'broken')
  db.prepare('UPDATE events SET payload = ? WHERE seq = 7').run(good)
  db.close()
  // the repaired rows verify and are kept, but the verdict stays until the owner clears it
  assert.deepEqual(await pull(o), { status: 'broken', head: 10, added: 4 })
  assert.equal(s.requests.at(-1), 'pull 6 broken 6')
  assert.equal((await pull(o)).status, 'broken')
  assert.equal(s.requests.at(-1), 'pull 10 broken 10')
  clear(o.db)
  assert.deepEqual(await pull(o), { status: 'ok', head: 10, added: 0 })
  assert.equal(s.requests.at(-1), 'pull 10 ok 10')
})

test('rewritten stays reported even when the Pi goes back', async () => {
  const { s, o } = setup(10)
  await pull(o)
  const orig = s.eventsDb
  s.eventsDb = pi(10, 5)
  await pull(o)
  s.eventsDb = orig
  assert.equal((await pull(o)).status, 'rewritten')
  clear(o.db)
  assert.equal((await pull(o)).status, 'ok')
})

function fakeSsh(body: string) {
  const f = join(mkdtempSync(join(tmpdir(), 'mirror-ssh-')), 'ssh')
  writeFileSync(f, '#!/bin/sh\n' + body + '\n', { mode: 0o755 })
  return f
}

test('ssh output over the cap is killed and rejected', async () => {
  await assert.rejects(sshFetch('h', 'k', { bin: fakeSsh('exec yes'), maxBytes: 4096 })(0, 'ok', 0), /output over/)
})

test('a non-zero ssh exit is rejected', async () => {
  await assert.rejects(sshFetch('h', 'k', { bin: fakeSsh('echo hi; exit 5') })(0, 'ok', 0), /exited with 5/)
})

test('a later gap does not clear a sticky verdict, and a newer sticky one replaces it', async () => {
  const { s, o, alertsLog } = setup(10)
  await pull(o)
  const orig = s.eventsDb
  s.eventsDb = pi(10, 5)
  assert.equal((await pull(o)).status, 'rewritten')
  s.eventsDb = orig
  const log = new EventLog(orig, () => T0)
  for (let i = 11; i <= 13; i++) log.append({ at: T0 + i, wakeId: null, source: 'keeper', type: 'note', payload: { i, x: 'same' } })
  log.close()
  const db = new DatabaseSync(orig)
  db.exec('DELETE FROM events WHERE seq = 11')
  assert.equal((await pull(o)).status, 'rewritten')
  assert.equal((await pull(o)).status, 'rewritten')
  assert.equal(s.requests.at(-1), 'pull 10 rewritten 10')
  db.close()
  // rewritten; then per run: the gap and the standing rewritten
  assert.equal(alertsLog().length, 5)
  assert.match(alertsLog()[4], / rewritten still stands/)
})

test('every run with a sticky verdict alerts again', async () => {
  const { s, o, alertsLog } = setup(10)
  await pull(o)
  const orig = s.eventsDb
  s.eventsDb = pi(10, 5)
  await pull(o)
  s.eventsDb = orig
  // the Pi matches the mirror's copy again: no new fault, but the verdict still stands and is raised
  await pull(o)
  await pull(o)
  assert.equal(alertsLog().length, 3)
  assert.equal(s.alerts.length, 3)
  assert.match(alertsLog()[2], / rewritten /)
})

test('a newer broken replaces a stored rewritten', async () => {
  const { s, o } = setup(5)
  await pull(o)
  s.eventsDb = pi(5, 5)
  assert.equal((await pull(o)).status, 'rewritten')
  clear(o.db)
  s.eventsDb = pi(5)
  // re-sync from a matching Pi, then get a rewritten verdict, then a broken row after it
  const db = new DatabaseSync(o.db)
  db.exec('DELETE FROM events')
  db.exec(`UPDATE meta SET status = 'rewritten'`)
  db.close()
  const piDb = new DatabaseSync(s.eventsDb)
  piDb.exec(`UPDATE events SET payload = '{"x":1}' WHERE seq = 3`)
  piDb.close()
  assert.equal((await pull(o)).status, 'broken')
  assert.equal(s.requests.at(-1), 'pull 0 rewritten 0')
  assert.equal((await pull(o)).status, 'broken')
})

test('Pi text never reaches an alert, and alerts are one clean line', async () => {
  const { o, alertsLog } = setup(3)
  const evil = '{"x\n2026-01-01T00:00:00.000Z ok forged' + 'A'.repeat(500)
  await pull({ ...o, fetch: async () => [evil] })
  await pull({ ...o, fetch: async () => ['{"seq":"1\nforged","end":false}', '{"end":true,"head":1,"more":false}'] })
  await pull({ ...o, fetch: async () => { throw new Error('boom\nnext ' + 'B'.repeat(500)) } })
  const lines = alertsLog()
  assert.equal(lines.length, 3)
  for (const l of lines) {
    assert.doesNotMatch(l, /forged|AAAA/)
    assert.ok(l.length <= 300, l)
  }
})

test('a failing alert command is logged', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mirror-alert-'))
  const log = join(dir, 'alerts.log')
  runAlertCmd('/usr/bin/false', 'x', log, () => T0)
  runAlertCmd(join(dir, 'missing'), 'x', log, () => T0)
  const lines = readFileSync(log, 'utf8').trim().split('\n')
  assert.equal(lines.length, 2)
  for (const l of lines) assert.match(l, /^\S+Z alert-cmd-failed /)
})

test('the CLI exits 3 with a message when it cannot write its state', () => {
  const r = spawnSync(process.execPath, [join(import.meta.dirname, '..', 'receive.ts'), '--host', 'h', '--key', 'k', '--db', '/nonexistent/dir/events.db'], { encoding: 'utf8' })
  assert.equal(r.status, 3)
  assert.ok(r.stderr.trim().length > 0)
})

test('the words of a deleted memory go from the mirror too, also where the Pi has trimmed them, and it says so', async () => {
  const DAY = 86_400_000, SECRET = 'Vera hides the zirconium ring in the shed.'
  const dir = mkdtempSync(join(tmpdir(), 'mirror-words-')), eventsDb = join(dir, 'events.db')
  const at = { t: T0 }, alerts: string[] = []
  const say = (type: string, payload: unknown) => log.append({ at: at.t, wakeId: 1, source: 'creature', type, payload })
  const fetchFrom = (file: string): Fetch => async (after, status, verified) => {
    const lines: string[] = []
    send({ eventsDb: file, stateFile: join(dir, 'state.json'), req: { after, status, verified }, now: () => at.t, client: null, out: (l) => { lines.push(l) }, limit: 3 })
    return lines
  }
  const into = (name: string) => ({ db: join(mkdtempSync(join(tmpdir(), 'mirror-')), name), fetch: fetchFrom(eventsDb), now: () => at.t, alert: (m: string) => { alerts.push(m) } })
  const payloads = (file: string) => { const db = new DatabaseSync(file); try { return (db.prepare("SELECT payload FROM events WHERE source = 'creature' ORDER BY seq").all() as { payload: string }[]).map((r) => JSON.parse(r.payload)) } finally { db.close() } }
  const log = new EventLog(eventsDb, () => at.t)
  say('prompt', { prompt: `${'x'.repeat(5000)}\n- [2, belief] ${SECRET}` })
  at.t += 91 * DAY
  say('memory-added', { id: 2, text: SECRET })
  say('said', { text: 'Tea?' })
  const old = into('events.db')
  assert.equal((await pull(old)).status, 'ok')
  log.trim(at.t)
  await log.remove(wordsOf([SECRET]))
  assert.equal((await pull(old)).status, 'ok')
  assert.deepEqual(payloads(old.db), [{ prompt: `${'x'.repeat(5000)}\n- [2, belief] ${CUT}` }, { id: 2, text: CUT }, { text: 'Tea?' }])
  assert.match(alerts.join(), /note: a memory was deleted for good, and its words were taken out of 2 events/)
  for (const f of readdirSync(join(old.db, '..'))) assert.equal(readFileSync(join(old.db, '..', f)).includes('zirconium'), false, f)
  // a second one, of which one row lost words before
  say('said', { text: 'The shed is locked at night.' })
  say('model-text', { text: `${SECRET} The shed is locked at night.` })
  await log.remove(wordsOf([SECRET]))
  await log.remove(wordsOf(['The shed is locked at night.']))
  assert.equal((await pull(old)).status, 'ok')
  assert.deepEqual(payloads(old.db).slice(3), [{ text: CUT }, { text: `${CUT} ${CUT}` }])
  // a new mirror takes them as they are now
  const fresh = into('events.db')
  alerts.length = 0
  assert.equal((await pull(fresh)).status, 'ok')
  assert.deepEqual([payloads(fresh.db).slice(1), alerts], [payloads(old.db).slice(1), []])
  log.close()
})

test('nobody can call a change of the record a deleted memory', async () => {
  const words = wordsOf(['some words that were never said'])
  // other words in the place of what was there, with an order that has their hash
  const { s, o } = setup(5)
  await pull(o)
  const log = new EventLog(s.eventsDb, () => T0)
  const row = log.db.prepare('SELECT * FROM events WHERE seq = 3').get() as Row
  const forged = JSON.stringify({ i: 3, x: 'something else' })
  log.db.prepare('UPDATE events SET payload = ?, trimmed = 2 WHERE seq = 3').run(forged)
  log.append({ at: T0, wakeId: null, source: 'keeper', type: REMOVED, payload: { words, rows: [[3, rowSha({ ...row, payload: forged })]] } })
  assert.equal(log.verify().ok, true) // on the Pi it adds up; the mirror still has what was said
  assert.equal((await pull(o)).status, 'broken')
  assert.equal((new DatabaseSync(o.db).prepare('SELECT payload FROM events WHERE seq = 3').get() as { payload: string }).payload, JSON.stringify({ i: 3, x: 'same' }))
  log.close()
  // words that are missing, and no order that says so: also where the mirror is new
  const n = setup(5)
  const db = new DatabaseSync(n.s.eventsDb)
  db.exec(`UPDATE events SET payload = '{"i":3,"x":"${CUT}"}', trimmed = 2 WHERE seq = 3`)
  db.close()
  assert.equal((await pull(n.o)).status, 'broken')
})
