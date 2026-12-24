import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, mkdirSync, appendFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { EventLog, canonical, hashV2, REMOVED, TRIM_AFTER_MS } from '../src/log.ts'
import { CUT, wordsOf } from '../src/words.ts'
import { tailJournal } from '../src/tail.ts'
import { shotInterval, captureScreen } from '../src/sensors.ts'

function tmp(): string { return mkdtempSync(join(tmpdir(), 'keeper-')) }
const ev = (type: string, n = 0) => ({ at: n, wakeId: null, source: 'keeper' as const, type, payload: { n } })
const line = (type: string, at: number, wakeId: number | null = 1) => JSON.stringify({ at, wakeId, type, payload: { x: at } }) + '\n'

test('editing or deleting a stored event makes verify report its position', () => {
  const dir = tmp()
  const p = join(dir, 'events.db')
  const log = new EventLog(p)
  for (let i = 0; i < 4; i++) log.append(ev('t', i))
  assert.equal(log.verify().ok, true)
  log.close()
  const raw = new DatabaseSync(p)
  raw.prepare("UPDATE events SET payload = '{\"n\":99}' WHERE seq = 2").run()
  assert.deepEqual(new EventLog(p).verify(), { ok: false, seq: 2 })
  raw.prepare("UPDATE events SET payload = '{\"n\":1}' WHERE seq = 2").run()
  raw.prepare('DELETE FROM events WHERE seq = 3').run()
  assert.deepEqual(new EventLog(p).verify(), { ok: false, seq: 3 })
})

test('append chains hashes, since/byWake/subscribe work', () => {
  const log = new EventLog(join(tmp(), 'events.db'))
  const seen: number[] = []
  const off = log.subscribe((e) => seen.push(e.seq))
  const a = log.append({ at: 1, wakeId: 7, source: 'creature', type: 'a', payload: { b: 1, a: 2 } })
  const b = log.append({ at: 2, wakeId: null, source: 'host', type: 'b', payload: null })
  off()
  log.append(ev('c'))
  assert.equal(a.prev, '0'.repeat(64))
  assert.equal(b.prev, a.hash)
  assert.deepEqual(seen, [1, 2])
  assert.deepEqual(log.since(1, 10).map((e) => e.type), ['b', 'c'])
  assert.deepEqual(log.byWake(7).map((e) => e.type), ['a'])
})

test('restart neither repeats nor loses journal lines', () => {
  const dir = tmp(); const j = join(dir, 'journal'); mkdirSync(j)
  const db = join(dir, 'events.db')
  appendFileSync(join(j, '2026-01-01.jsonl'), line('wake-start', 1) + line('prompt', 2))
  let log = new EventLog(db)
  tailJournal(j, log).poll()
  log.close()
  appendFileSync(join(j, '2026-01-01.jsonl'), line('decision', 3))
  log = new EventLog(db)
  const t = tailJournal(j, log)
  t.poll(); t.poll()
  const all = log.since(0, 100)
  assert.deepEqual(all.map((e) => e.type), ['wake-start', 'prompt', 'decision'])
  assert.deepEqual(all.map((e) => e.at), [1, 2, 3])
  assert.equal(all[0].source, 'creature')
  assert.equal(all[0].wakeId, 1)
  assert.equal(log.verify().ok, true)
})

test('a half-written line is recorded once, after it completes', () => {
  const dir = tmp(); const j = join(dir, 'journal'); mkdirSync(j)
  const f = join(j, '2026-01-01.jsonl')
  const log = new EventLog(join(dir, 'events.db'))
  const t = tailJournal(j, log)
  const full = line('prompt', 5)
  appendFileSync(f, full.slice(0, 10))
  t.poll()
  assert.equal(log.since(0, 10).length, 0)
  appendFileSync(f, full.slice(10))
  t.poll(); t.poll()
  assert.equal(log.since(0, 10).length, 1)
})

test('a malformed line is stored as unparsed and the next line still arrives', () => {
  const dir = tmp(); const j = join(dir, 'journal'); mkdirSync(j)
  appendFileSync(join(j, '2026-01-01.jsonl'), 'not json\n' + line('prompt', 5))
  const log = new EventLog(join(dir, 'events.db'))
  tailJournal(j, log, () => 42).poll()
  const [a, b] = log.since(0, 10)
  assert.equal(a.type, 'unparsed')
  assert.deepEqual(a.payload, { line: 'not json' })
  assert.equal(b.type, 'prompt')
})

test('a journal file that shrinks or vanishes is recorded as journal-tampered', () => {
  const dir = tmp(); const j = join(dir, 'journal'); mkdirSync(j)
  const a = join(j, '2026-01-01.jsonl'); const b = join(j, '2026-01-02.jsonl')
  appendFileSync(a, line('prompt', 1) + line('prompt', 2))
  appendFileSync(b, line('prompt', 3))
  const log = new EventLog(join(dir, 'events.db'))
  const t = tailJournal(j, log)
  t.poll()
  writeFileSync(a, line('prompt', 1))
  rmSync(b)
  t.poll(); t.poll()
  const tampered = log.since(0, 100).filter((e) => e.type === 'journal-tampered')
  assert.equal(tampered.length, 2)
  assert.ok(tampered.every((e) => e.source === 'keeper'))
  assert.deepEqual(tampered.map((e) => (e.payload as { file: string }).file).sort(), ['2026-01-01.jsonl', '2026-01-02.jsonl'])
})

test('screenshot interval is 1 min, or 5 min under 10 GB free', () => {
  assert.equal(shotInterval(50e9), 60_000)
  assert.equal(shotInterval(5e9), 300_000)
})

test('captureScreen runs grim and deletes shots older than 14 days', () => {
  const dir = tmp()
  const day = 86_400_000
  const now = 100 * day
  for (const n of [now - 15 * day, now - 13 * day]) writeFileSync(join(dir, `${n}.png`), '')
  const calls: string[][] = []
  const path = captureScreen((cmd, args) => { calls.push([cmd, ...args]); return '' }, dir, now)
  assert.equal(path, join(dir, `${now}.png`))
  assert.deepEqual(calls, [['grim', path]])
  assert.deepEqual(readdirSync(dir).sort(), [`${now - 13 * day}.png`])
})

test('captureScreen with a drop dir runs grim as the creature via sudo, then moves the shot in', () => {
  const dir = tmp(); const drop = join(dir, 'drop'); const shots = join(dir, 'shots'); mkdirSync(drop)
  const now = 5_000
  const calls: string[][] = []
  const path = captureScreen((cmd, args) => { calls.push([cmd, ...args]); writeFileSync(args.at(-1)!, 'png'); return '' }, shots, now, drop)
  assert.deepEqual(calls, [['sudo', '-n', '-u', 'creature', '/usr/bin/grim', join(drop, `${now}.png`)]])
  assert.equal(path, join(shots, `${now}.png`))
  assert.deepEqual(readdirSync(drop), [])
  assert.deepEqual(readdirSync(shots), [`${now}.png`])
})

test('one unreadable file does not block others; its error is recorded once', () => {
  const dir = tmp(); const j = join(dir, 'journal'); mkdirSync(j)
  const bad = join(j, '2026-01-01.jsonl')
  writeFileSync(bad, line('prompt', 1)); chmodSync(bad, 0)
  appendFileSync(join(j, '2026-01-02.jsonl'), line('prompt', 2))
  const log = new EventLog(join(dir, 'events.db'))
  const t = tailJournal(j, log)
  for (let i = 0; i < 5; i++) t.poll()
  chmodSync(bad, 0o600)
  const types = log.since(0, 100).map((e) => e.type)
  assert.deepEqual(types.filter((x) => x === 'prompt'), ['prompt'])
  assert.deepEqual(types.filter((x) => x === 'recorder-error'), ['recorder-error'])
})

test('a shrunk journal resumes at the last newline without duplicating events', () => {
  const dir = tmp(); const j = join(dir, 'journal'); mkdirSync(j)
  const f = join(j, '2026-01-01.jsonl')
  const l1 = line('prompt', 1), l2 = line('prompt', 2)
  appendFileSync(f, l1 + l2)
  const log = new EventLog(join(dir, 'events.db'))
  const t = tailJournal(j, log)
  t.poll()
  writeFileSync(f, l1 + l2.slice(0, 8))
  t.poll()
  appendFileSync(f, line('decision', 3))
  t.poll(); t.poll()
  const all = log.since(0, 100)
  const tamper = all.filter((e) => e.type === 'journal-tampered')
  assert.equal(tamper.length, 1)
  assert.deepEqual(tamper[0].payload, { file: '2026-01-01.jsonl', reason: 'shrunk', storedOffset: l1.length + l2.length, size: l1.length + 8 })
  assert.equal(all.filter((e) => e.source === 'creature' && e.type === 'prompt').length, 2)
})

test('rewriting earlier content with a longer file is one tamper event and no unparsed lines', () => {
  const dir = tmp(); const j = join(dir, 'journal'); mkdirSync(j)
  const f = join(j, '2026-01-01.jsonl')
  appendFileSync(f, line('prompt', 1) + line('prompt', 2))
  const log = new EventLog(join(dir, 'events.db'))
  const t = tailJournal(j, log)
  t.poll()
  writeFileSync(f, line('forged', 10) + line('forged', 11) + line('forged', 12) + line('forged', 13))
  t.poll(); t.poll()
  const all = log.since(0, 100)
  const tamper = all.filter((e) => e.type === 'journal-tampered')
  assert.equal(tamper.length, 1)
  assert.equal((tamper[0].payload as { reason: string }).reason, 'rewritten')
  assert.equal(all.filter((e) => e.type === 'unparsed').length, 0)
})

test('deleting the newest event is detected through the stored head', () => {
  const dir = tmp(); const p = join(dir, 'events.db')
  const log = new EventLog(p)
  for (let i = 0; i < 3; i++) log.append(ev('t', i))
  log.close()
  new DatabaseSync(p).prepare('DELETE FROM events WHERE seq = 3').run()
  assert.deepEqual(new EventLog(p).verify(), { ok: false, seq: 3 })
})

const DAY = 86_400_000
const big = (n: number) => ({ blob: 'x'.repeat(n) })

test('a stage-2 events.db gains the v2 columns and keeps verifying', () => {
  const dir = tmp(); const p = join(dir, 'events.db')
  const raw = new DatabaseSync(p)
  raw.exec(`
    CREATE TABLE events (
      seq INTEGER PRIMARY KEY, at INTEGER NOT NULL, wake_id INTEGER, source TEXT NOT NULL,
      type TEXT NOT NULL, payload TEXT NOT NULL, prev TEXT NOT NULL, hash TEXT NOT NULL);
    CREATE INDEX events_wake ON events (wake_id);
    CREATE TABLE positions (
      file TEXT PRIMARY KEY, offset INTEGER NOT NULL, size INTEGER NOT NULL,
      tail_len INTEGER NOT NULL DEFAULT 0, check_hash TEXT NOT NULL DEFAULT '');
    CREATE TABLE meta (id INTEGER PRIMARY KEY CHECK (id = 1), seq INTEGER NOT NULL, hash TEXT NOT NULL);`)
  // v1 rows written the way Stage 2 did: sha256(prev + canonical({at, wakeId, source, type, payload}))
  let prev = '0'.repeat(64)
  for (let i = 1; i <= 3; i++) {
    const payload = { n: i }
    const body = canonical({ at: i, wakeId: null, source: 'keeper', type: 't', payload })
    const hash = createHash('sha256').update(prev + body).digest('hex')
    raw.prepare('INSERT INTO events (at, wake_id, source, type, payload, prev, hash) VALUES (?, NULL, ?, ?, ?, ?, ?)').run(i, 'keeper', 't', JSON.stringify(payload), prev, hash)
    raw.prepare('INSERT OR REPLACE INTO meta (id, seq, hash) VALUES (1, ?, ?)').run(i, hash)
    prev = hash
  }
  raw.close()
  const log = new EventLog(p)
  log.append(ev('t', 4)); log.append(ev('t', 5))
  const v = log.verify()
  assert.equal(v.ok, true)
  assert.equal(v.ok && v.seq, 5)
  assert.equal(v.ok && v.done, true)
  const row = log.db.prepare('SELECT payload_sha, trimmed FROM events WHERE seq = ?')
  assert.equal(typeof (row.get(4) as { payload_sha: string }).payload_sha, 'string')
  assert.equal((row.get(1) as { payload_sha: string | null }).payload_sha, null)
  assert.equal((row.get(4) as { trimmed: number }).trimmed, 0)
})

test('a new events.db opened by several programs at once: all of them can, and it is whole', async () => {
  const code = `const { EventLog } = await import(${JSON.stringify(new URL('../src/log.ts', import.meta.url).href)}); while (Date.now() < Number(process.argv[2])) {} ; for (const p of process.argv.slice(3)) new EventLog(p).db.close()`
  const dir = tmp()
  const paths = Array.from({ length: 40 }, (_, i) => join(dir, `${i}.db`))
  const at = String(Date.now() + 1500)
  const ends = await Promise.all([1, 2, 3, 4].map(() => new Promise<string>((done) => {
    execFile(process.execPath, ['--no-warnings', '--input-type=module', '-e', code, 'x', at, ...paths], (err, _out, said) => done(err ? said : ''))
  })))
  assert.deepEqual(ends, ['', '', '', ''])
  const log = new EventLog(paths[0]!)
  log.append(ev('t', 1))
  assert.equal(log.verify().ok, true)
})

function clocked() {
  const c = { t: 0 }
  const log = new EventLog(join(tmp(), 'events.db'), () => c.t)
  return { c, log }
}
const add = (log: EventLog, at: number, payload: unknown) => log.append({ at, wakeId: null, source: 'keeper', type: 't', payload })

function bigLog() {
  const { c, log } = clocked()
  for (let i = 0; i < 3; i++) { c.t = i * DAY; add(log, i * DAY, big(10_000)) }
  c.t = 100 * DAY
  add(log, 100 * DAY, { n: 1 })
  return { c, log }
}

test('trimming large old payloads keeps the chain valid', () => {
  const { log } = bigLog()
  assert.equal(log.trim(10 * DAY), 3)
  assert.equal(log.verify().ok, true)
  const e = log.since(0, 1)[0]
  const bytes = JSON.stringify(big(10_000)).length
  assert.deepEqual(e.payload, { trimmed: true, bytes })
  assert.equal(log.trim(10 * DAY), 0)
})

test("editing a trimmed row's payload_sha breaks the chain at that row", () => {
  const { log } = bigLog()
  log.trim(10 * DAY)
  log.db.prepare("UPDATE events SET payload_sha = 'ab' WHERE seq = 2").run()
  assert.deepEqual(log.verify(), { ok: false, seq: 2 })
})

test('a payload trimmed too early is a break', () => {
  const { c, log } = bigLog()
  c.t = 99 * DAY; add(log, 99 * DAY, big(10_000)); c.t = 100 * DAY
  // trim itself refuses young rows, so force one by raw SQL
  const n = (log.db.prepare('SELECT length(CAST(payload AS BLOB)) AS n FROM events WHERE seq = 5').get() as { n: number }).n
  log.db.prepare('UPDATE events SET trimmed = 1, payload = ? WHERE seq = 5').run(`{"trimmed":true,"bytes":${n}}`)
  assert.deepEqual(log.verify(), { ok: false, seq: 5 })
})

test('a trimmed row with forged content, or a small row marked trimmed, is a break', () => {
  const { c, log } = bigLog()
  log.trim(10 * DAY)
  log.db.prepare("UPDATE events SET payload = '{\"forged\":1}' WHERE seq = 1").run()
  assert.deepEqual(log.verify(), { ok: false, seq: 1 })
  const { c: c2, log: log2 } = clocked()
  add(log2, 0, { n: 1 }); c2.t = 200 * DAY; add(log2, 200 * DAY, { n: 2 })
  const n = (log2.db.prepare('SELECT length(payload) AS n FROM events WHERE seq = 1').get() as { n: number }).n
  log2.db.prepare('UPDATE events SET trimmed = 1, payload = ? WHERE seq = 1').run(`{"trimmed":true,"bytes":${n}}`)
  assert.deepEqual(log2.verify(), { ok: false, seq: 1 })
  void c
})

test('the creature-controlled at cannot move a row in or out of trimming', () => {
  const { c, log } = clocked()
  add(log, 10_000 * DAY, big(10_000))      // far-future at, recorded long ago
  c.t = 100 * DAY
  add(log, 0, big(10_000))                 // backdated at, recorded now
  assert.equal(log.trim(50 * DAY), 1)
  assert.equal(log.verify().ok, true)
  log.db.prepare('UPDATE events SET trimmed = 1 WHERE seq = 2').run()
  assert.deepEqual(log.verify(), { ok: false, seq: 2 })
})

test('verify rejects a limit below 1', () => {
  const { log } = clocked()
  assert.throws(() => log.verify({ limit: 0 }), RangeError)
})

test('verify from a checkpoint checks only newer rows', () => {
  const log = new EventLog(join(tmp(), 'events.db'))
  for (let i = 0; i < 5; i++) log.append(ev('t', i))
  const h3 = log.since(2, 1)[0].hash
  log.db.prepare("UPDATE events SET payload = '{\"n\":99}' WHERE seq = 2").run()
  const v = log.verify({ from: { seq: 3, hash: h3 } })
  assert.equal(v.ok, true)
  assert.equal(v.ok && v.seq, 5)
  assert.deepEqual(log.verify(), { ok: false, seq: 2 })
  log.db.prepare("UPDATE events SET payload = '{\"n\":1}' WHERE seq = 2").run()
  const part = log.verify({ limit: 2 })
  assert.equal(part.ok && part.seq, 2)
  assert.equal(part.ok && part.done, false)
  const rest = log.verify({ from: { seq: part.ok ? part.seq : 0, hash: part.ok ? part.hash : '' }, limit: 10 })
  assert.equal(rest.ok && rest.done, true)
  assert.equal(rest.ok && rest.seq, 5)
})

test('an edit early in a long journal file is reported as rewritten within a minute', () => {
  const dir = tmp(); const j = join(dir, 'journal'); mkdirSync(j)
  const f = join(j, '2026-01-01.jsonl')
  let text = ''
  for (let i = 0; i < 2000; i++) text += line('prompt', i)
  assert.ok(text.length > 100_000)
  writeFileSync(f, text)
  const log = new EventLog(join(dir, 'events.db'))
  let t = 1_000_000
  const tail = tailJournal(j, log, () => t)
  tail.poll()
  const b = Buffer.from(text)
  b[10] = b[10] === 0x41 ? 0x42 : 0x41
  writeFileSync(f, b)
  tail.poll()
  assert.equal(log.since(0, 5000).filter((e) => e.type === 'journal-tampered').length, 0)
  t += 61_000
  tail.poll(); tail.poll()
  const tamper = log.since(0, 5000).filter((e) => e.type === 'journal-tampered')
  assert.equal(tamper.length, 1)
  assert.equal((tamper[0].payload as { reason: string }).reason, 'rewritten')
})

test('an edit inside bytes appended between checks is still reported as rewritten', () => {
  const dir = tmp(); const j = join(dir, 'journal'); mkdirSync(j)
  const f = join(j, '2026-01-01.jsonl')
  let first = ''
  for (let i = 0; i < 1000; i++) first += line('prompt', i)
  writeFileSync(f, first)
  const log = new EventLog(join(dir, 'events.db'))
  let t = 1_000_000
  const tail = tailJournal(j, log, () => t)
  tail.poll()
  let second = ''
  for (let i = 1000; i < 2000; i++) second += line('prompt', i)
  t += 1000
  appendFileSync(f, second)
  tail.poll()
  const b = Buffer.from(first + second)
  const at = first.length + 20
  b[at] = b[at] === 0x41 ? 0x42 : 0x41
  writeFileSync(f, b)
  t += 60_000
  tail.poll()
  t += 61_000
  tail.poll()
  const tamper = log.since(0, 5000).filter((e) => e.type === 'journal-tampered')
  assert.equal(tamper.length, 1)
  assert.equal((tamper[0].payload as { reason: string }).reason, 'rewritten')
})

// ---- Task 6: retention ----
import { sweep } from '../src/main-sensors.ts'
import { existsSync } from 'node:fs'

test('sweep deletes screenshots older than 14 days even while asleep, and trims payloads older than 90 days', async () => {
  const { c, log } = clocked()
  add(log, 0, big(10_000))                       // day 0: trimmed at day 100
  c.t = 95 * DAY; add(log, 95 * DAY, big(10_000)) // 5 days old at day 100: kept
  c.t = 100 * DAY
  const shots = join(tmp(), 'screenshots'); mkdirSync(shots)
  const old = join(shots, `${c.t - 15 * DAY}.png`); const fresh = join(shots, `${c.t - 13 * DAY}.png`)
  writeFileSync(old, ''); writeFileSync(fresh, '')
  await sweep(log, shots, () => c.t)
  assert.equal(existsSync(old), false)
  assert.equal(existsSync(fresh), true)
  const [a, b] = log.since(0, 2)
  assert.deepEqual(Object.keys(a.payload as object), ['trimmed', 'bytes'])
  assert.notDeepEqual(Object.keys(b.payload as object), ['trimmed', 'bytes'])
  assert.equal(log.verify().ok, true)
})

test('sweep without a screenshots folder still trims, and a broken chain is reported', async () => {
  const { c, log } = clocked()
  add(log, 0, { n: 1 }); add(log, 0, { n: 2 })
  log.db.prepare("UPDATE events SET payload = '{\"n\":9}' WHERE seq = 1").run()
  c.t = 100 * DAY
  await sweep(log, join(tmp(), 'none'), () => c.t)
  const last = log.since(0, 10).at(-1)!
  assert.equal(last.type, 'recorder-error')
  assert.equal((last.payload as { name: string }).name, 'chain')
})

test('trim never trims rows younger than 90 days, whatever cutoff it is given', () => {
  const { c, log } = bigLog()
  c.t = 99 * DAY; add(log, 99 * DAY, big(10_000)); c.t = 100 * DAY
  assert.equal(log.trim(100 * DAY), 3)
  assert.equal(log.verify().ok, true)
})

test('the daily verify runs in chunks and yields between them', async () => {
  const { c, log } = clocked()
  for (let i = 0; i < 5; i++) add(log, 0, { n: i })
  c.t = DAY
  let yields = 0
  await sweep(log, join(tmp(), 'none'), () => c.t, { chunk: 2, defer: (fn) => { yields++; setImmediate(fn) } })
  assert.equal(yields, 2)
  assert.equal(log.since(0, 10).length, 5) // no chain error
  log.db.prepare("UPDATE events SET payload = '{\"n\":9}' WHERE seq = 5").run()
  await sweep(log, join(tmp(), 'none'), () => c.t, { chunk: 2, defer: setImmediate })
  assert.equal(log.since(0, 10).at(-1)!.type, 'recorder-error')
})

test('both databases use WAL, and an existing rollback-journal events.db converts with its chain intact', () => {
  const path = join(tmp(), 'events.db')
  const old = new DatabaseSync(path); old.exec('PRAGMA journal_mode=DELETE'); old.close()
  const log = new EventLog(path); add(log, 0, { n: 1 }); log.db.close()
  const raw = new DatabaseSync(path); raw.exec('PRAGMA journal_mode=DELETE'); raw.close()
  const again = new EventLog(path)
  assert.equal((again.db.prepare('PRAGMA journal_mode').get() as { journal_mode: string }).journal_mode, 'wal')
  add(again, 0, { n: 2 })
  assert.equal(again.verify().ok, true)
})

test('rows of every age lose the words of a deleted memory, are trimmed later, and any other change is still a break', async () => {
  const p = join(tmp(), 'events.db'), sha = (s: string) => createHash('sha256').update(s).digest('hex'), said = 'The robin sleeps in the shed.'
  let now = 1_800_000_000_000
  new EventLog(p).close()
  // one of stage 2, and one of the first v2 build, as those wrote them
  const raw = new DatabaseSync(p), ZERO = '0'.repeat(64)
  const a = { at: 1, wakeId: 1, source: 'creature' as const, type: 'said', payload: { text: said } }, h1 = sha(ZERO + canonical(a)), ps = sha(canonical(a.payload)), h2 = hashV2(h1, a, ps)
  const put = raw.prepare("INSERT INTO events (at, wake_id, source, type, payload, prev, hash, payload_sha) VALUES (1, 1, 'creature', 'said', ?, ?, ?, ?)")
  put.run(JSON.stringify(a.payload), ZERO, h1, null)
  put.run(JSON.stringify(a.payload), h1, h2, ps)
  raw.prepare('INSERT OR REPLACE INTO meta (id, seq, hash) VALUES (1, 2, ?)').run(h2)
  const log = new EventLog(p, () => now)
  log.append({ ...a, payload: { prompt: `${'x'.repeat(5000)} ${said}` } })
  log.append(ev('other'))
  assert.equal(await log.remove(wordsOf([said]), { chunk: 2 }), 3)
  assert.deepEqual(log.since(0, 2).map((e) => e.payload), [{ text: CUT }, { text: CUT }])
  assert.equal(log.verify().ok, true)
  assert.equal(await log.remove(wordsOf([said])), 0) // said again, for the mirror, which may still have what was trimmed here
  assert.deepEqual(log.since(4, 9).map((e) => e.type), [REMOVED, REMOVED, REMOVED])
  const was = raw.prepare('SELECT payload FROM events WHERE seq = ?')
  for (const seq of [1, 2, 3]) {
    const { payload } = was.get(seq) as { payload: string }
    raw.prepare('UPDATE events SET payload = ? WHERE seq = ?').run(payload.replace(CUT, 'I never said it.'), seq)
    assert.deepEqual(log.verify(), { ok: false, seq })
    raw.prepare('UPDATE events SET payload = ? WHERE seq = ?').run(payload, seq)
  }
  raw.exec("UPDATE events SET payload = '{}', trimmed = 2 WHERE seq = 4")
  assert.deepEqual(log.verify(), { ok: false, seq: 4 }) // no order speaks of it
  raw.exec(`UPDATE events SET payload = '{"n":0}', trimmed = 0 WHERE seq = 4`)
  now += TRIM_AFTER_MS + 1
  assert.equal(log.trim(now), 1)
  assert.equal(log.verify().ok, true)
  raw.close()
  log.close()
})
