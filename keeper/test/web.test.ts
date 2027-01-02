import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { makeWorld, createBrain, PASSWORD, T0, type World } from './fixtures/seed.ts'
import { openBrain } from '../src/brain-read.ts'
import { writePasswordHash } from '../src/setup.ts'
import { hashPassword } from '../src/web.ts'
import { MIGRATIONS } from './fixtures/brain-schema.ts'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { SignIns } from '../src/sign-ins.ts'
import { join } from 'node:path'
import { fakeProc } from './fixtures/host.ts'
import { machineNoise } from './fixtures/noise.ts'
import { SensorState } from '../src/sensor-state.ts'
import { startSensors } from '../src/main-sensors.ts'
import { tailJournal } from '../src/tail.ts'

const post = (w: World, path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(w.base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })

async function login(w: World): Promise<string> {
  const r = await post(w, '/login', { password: PASSWORD })
  assert.equal(r.status, 200)
  return r.headers.get('set-cookie')!.split(';')[0]
}
const DAY_MS = 86_400_000
const MIN_ = 60_000
const get = (w: World, path: string, cookie: string) => fetch(w.base + path, { headers: { cookie } })

test('every route except login returns 401 without a session', async () => {
  const w = await makeWorld()
  try {
    for (const p of ['/api/now', '/api/wakes', '/api/wakes/1', '/api/live', '/api/shot/latest', '/api/messages', '/api/backups', '/api/brain', '/api/brain/nodes/5/origin', '/api/self', '/api/today', '/api/week']) {
      assert.equal((await fetch(w.base + p)).status, 401, p)
    }
    assert.equal((await post(w, '/api/command', { do: 'pause' })).status, 401)
    assert.equal((await fetch(w.base + '/api/now', { headers: { cookie: 'session=forged' } })).status, 401)
    assert.deepEqual(w.sent, [])
  } finally { await w.close() }
})

test('login sets a session cookie that is HttpOnly, SameSite=Strict and expires after 30 days', async () => {
  const w = await makeWorld()
  try {
    const r = await post(w, '/login', { password: PASSWORD })
    const c = r.headers.get('set-cookie')!
    assert.match(c, /HttpOnly/); assert.match(c, /SameSite=Strict/); assert.match(c, /Path=\//)
    const cookie = c.split(';')[0]
    assert.equal((await get(w, '/api/now', cookie)).status, 200)
    w.now.t += 30 * 86_400_000 + 1
    assert.equal((await get(w, '/api/now', cookie)).status, 401)
  } finally { await w.close() }
})

test('hashPassword makes a salted scrypt hash', () => {
  const a = hashPassword('x'); const b = hashPassword('x')
  assert.match(a, /^scrypt\$[0-9a-f]+\$[0-9a-f]+$/)
  assert.notEqual(a, b)
})

test('five wrong passwords lock login for one minute', async () => {
  const w = await makeWorld()
  try {
    for (let i = 0; i < 5; i++) assert.equal((await post(w, '/login', { password: 'nope' })).status, 401)
    assert.equal((await post(w, '/login', { password: PASSWORD })).status, 429)
    w.now.t += 59_000
    assert.equal((await post(w, '/login', { password: PASSWORD })).status, 429)
    w.now.t += 2_000
    assert.equal((await post(w, '/login', { password: PASSWORD })).status, 200)
  } finally { await w.close() }
})

test('a new password ends every other sign-in, also when it was changed on the computer itself', async () => {
  const w = await makeWorld({ web: (dir) => ({ keeperData: dir }) })
  try {
    const mine = await login(w), other = await login(w)
    const live = await fetch(`${w.base}/api/live`, { headers: { cookie: other } })
    assert.equal(live.status, 200)
    assert.equal((await post(w, '/api/setup', { step: 'password', data: { password: 'a brand new one' } }, { cookie: mine, origin: w.base })).status, 200)
    assert.deepEqual([(await get(w, '/api/now', mine)).status, (await get(w, '/api/now', other)).status], [200, 401])
    await live.text() // what it was still being told ends too
    assert.equal((await post(w, '/login', { password: PASSWORD })).status, 401)
    // deploy/get.sh --password writes the same file
    writePasswordHash(w.dir, hashPassword('and another one'))
    assert.equal((await get(w, '/api/now', mine)).status, 401)
    assert.equal((await post(w, '/login', { password: 'and another one' })).status, 200)
    writePasswordHash(w.dir, hashPassword(PASSWORD))
    assert.equal((await get(w, '/api/now', await login(w))).status, 200, 'whoever signs in first after that stays')
  } finally { await w.close() }
})

test('a sign-in outlasts a restart of the home, for 30 days; signing out, a new password and a damaged file end it', async () => {
  const w = await makeWorld({ web: (dir) => ({ keeperData: dir }) }), file = join(w.dir, 'sign-ins.json'), passwordHash = hashPassword(PASSWORD)
  /** The home after a start: who is in, by their cookies. */
  const after = async (cookies: string[], o: { at?: number; hash?: string } = {}) => {
    const { startWeb } = await import('../src/web.ts'), { EventLog } = await import('../src/log.ts')
    const web = await startWeb({ port: 0, host: '127.0.0.1', passwordHash: o.hash ?? passwordHash, log: new EventLog(join(w.dir, 'events.db')), brainPath: join(w.dir, 'brain.db'), shotsDir: w.dir, backupDir: w.dir, keeperData: w.dir, clock: () => o.at ?? T0, send: async () => ({ ok: true }) })
    try { return await Promise.all(cookies.map(async (cookie) => (await fetch(`http://127.0.0.1:${web.port}/api/setup`, { headers: { cookie } })).status)) } finally { await web.close() }
  }
  try {
    writePasswordHash(w.dir, passwordHash)
    const a = await login(w), b = await login(w), kept = readFileSync(file, 'utf8')
    assert.equal(statSync(file).mode & 0o777, 0o600)
    for (const c of [a, b]) assert.equal(kept.includes(c.split('=')[1]!), false, 'only its hash')
    assert.deepEqual(await after([a, b, 'session=nobody', `session=${JSON.parse(kept)[0].is}`]), [200, 200, 401, 401])
    assert.deepEqual(await after([a], { at: T0 + 30 * DAY_MS - 1 }), [200])
    assert.deepEqual(await after([a], { at: T0 + 30 * DAY_MS }), [401])
    // signing out
    const out = await post(w, '/logout', {}, { cookie: b })
    assert.match(out.headers.get('set-cookie')!, /^session=; .*Max-Age=0/)
    assert.equal((await post(w, '/logout', {}, { cookie: a, origin: 'http://evil.example' })).status, 403)
    assert.deepEqual([(await get(w, '/api/setup', a)).status, (await get(w, '/api/setup', b)).status], [200, 401])
    assert.deepEqual(await after([a, b]), [200, 401])
    // a file that can't be read, or is none
    const good = readFileSync(file, 'utf8'), one = JSON.parse(good)[0]
    for (const bad of ['', good.slice(0, -3), '{}', 'null', '[null, 5, {}]', JSON.stringify([{ ...one, until: null }]), JSON.stringify([{ ...one, until: '9' }]), JSON.stringify([{ ...one, by: undefined }]), JSON.stringify([{ ...one, is: 5 }])]) {
      writeFileSync(file, bad)
      assert.deepEqual(await after([a, 'session=']), [401, 401], bad)
    }
    rmSync(file)
    assert.deepEqual(await after([a]), [401])
    // a new password while the home stood still, and one chosen in the app
    writeFileSync(file, good)
    writePasswordHash(w.dir, hashPassword('set on the computer'))
    assert.deepEqual(await after([a]), [401])
    writePasswordHash(w.dir, passwordHash)
    const mine = await login(w), other = await login(w)
    assert.equal((await post(w, '/api/setup', { step: 'password', data: { password: 'chosen in the app' } }, { cookie: mine })).status, 200)
    assert.deepEqual(await after([mine, other]), [200, 401])
  } finally { await w.close() }
})

test('when who is signed in cannot be kept, nobody who was signed out comes back', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'signs-')), err = t.mock.method(console, 'error', () => {})
  const s = new SignIns(dir, 0)
  s.add('a', 100, 0, 'pw'); s.add('b', 100, 0, 'pw')
  // a folder in the way: the new list can't be written
  mkdirSync(join(dir, 'sign-ins.json.tmp'))
  s.end('a')
  assert.deepEqual([s.has('a', 1), s.has('b', 1)], [false, true], 'it goes on while it runs')
  assert.equal(existsSync(join(dir, 'sign-ins.json')), false)
  assert.ok(err.mock.callCount() > 0)
  assert.equal(new SignIns(dir, 0, ['pw']).has('b', 1), false)
})

test('a POST from another origin is refused, and so is a non-JSON body', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const evil = await post(w, '/api/command', { do: 'pause' }, { cookie, origin: 'http://evil.example' })
    assert.equal(evil.status, 403)
    const evilLogin = await post(w, '/login', { password: PASSWORD }, { origin: 'http://evil.example' })
    assert.equal(evilLogin.status, 403)
    const form = await fetch(w.base + '/api/command', { method: 'POST', headers: { cookie, 'content-type': 'text/plain' }, body: '{"do":"pause"}' })
    assert.equal(form.status, 415)
    assert.deepEqual(w.sent, [])
    const same = await post(w, '/api/command', { do: 'pause' }, { cookie, origin: w.base })
    assert.equal(same.status, 200)
    assert.deepEqual(w.sent, [{ do: 'pause' }])
  } finally { await w.close() }
})

test('now shows mood, energy, wake, next wake, activity and the latest screenshot', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const n = await (await get(w, '/api/now', cookie)).json() as any
    assert.equal(n.brain, 'ok')
    assert.equal(n.mood.label, 'curious')
    assert.equal(n.energy.usage.week.used, 0.41)
    assert.equal(n.energy.ownWeek, 0.12)
    assert.equal(n.energy.ownFiveHour, 0.07)
    // once its five-hour allowance has reset, none of it is its own yet
    w.now.t = T0 + 141 * 60_000
    assert.equal((await (await get(w, '/api/now', cookie)).json() as any).energy.ownFiveHour, 0)
    w.now.t = T0
    assert.equal(n.energy.ownCostUsd, 1.84)
    assert.equal(n.wake.id, 4) // the sleep
    assert.equal(n.nextWakeAt, T0 + 80 * 60_000)
    assert.equal(n.activity.lifecycle.type, 'wake-end')
    assert.equal(n.activity.decision.decision, 'asleep')
    assert.equal(n.activity.tool.name, 'mcp__self__say')
    assert.deepEqual(n.alerts, [])
    const shot = await get(w, '/api/shot/latest', cookie)
    assert.equal(shot.headers.get('content-type'), 'image/png')
    assert.equal((await shot.arrayBuffer()).byteLength > 100, true)
    assert.equal(n.shot.at, T0 - 120_000)
    // its latest words, active goal and last message, for the line under its state
    assert.deepEqual(n.voice, { at: T0 - 110 * 60_000, kind: 'said', text: 'I read about tides.', wakeId: 2 })
    assert.deepEqual(n.goal, { text: 'Understand the tides', createdAt: T0 - 115 * 60_000 })
    assert.equal(n.message.direction, 'out'); assert.equal(n.message.readAt, null)
    // the last day's wakes, oldest first, for the day strip
    assert.deepEqual(n.day.map((d: any) => [d.id, d.kind]), [[1, 'wake'], [2, 'wake'], [3, 'wake'], [4, 'sleep']])
    assert.deepEqual(n.day[0], { id: 1, startedAt: T0 - 300 * 60_000, endedAt: T0 - 290 * 60_000, status: 'ok', pays: 'plan', costUsd: null, week: null, kind: 'wake' }, 'on a plan nothing is billed')
  } finally { await w.close() }
})

test('now still answers when brain.db is missing or locked', async () => {
  const missing = await makeWorld({ brain: false })
  try {
    const cookie = await login(missing)
    const r = await get(missing, '/api/now', cookie)
    assert.equal(r.status, 200)
    const n = await r.json() as any
    assert.equal(n.brain, 'unavailable'); assert.equal(n.mood, null); assert.deepEqual(n.day, []); assert.equal(n.goal, null); assert.equal(n.message, null)
    assert.equal(n.activity.decision.decision, 'asleep')
    assert.equal((await (await get(missing, '/api/messages', cookie)).json() as any).brain, 'unavailable')
    assert.equal((await get(missing, '/api/wakes', cookie)).status, 200)
  } finally { await missing.close() }

  const locked = await makeWorld({ brain: false })
  try {
    const db = createBrain(locked.brainPath, { wal: false })
    db.exec('BEGIN EXCLUSIVE')
    try {
      const cookie = await login(locked)
      const r = await get(locked, '/api/now', cookie)
      assert.equal(r.status, 200)
      assert.equal((await r.json() as any).brain, 'unavailable')
    } finally { db.exec('ROLLBACK'); db.close() }
    const cookie = await login(locked)
    assert.equal((await (await get(locked, '/api/now', cookie)).json() as any).brain, 'ok')
  } finally { await locked.close() }
})

test('wakes list pages backwards and a wake opens to its full event stream', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const list = await (await get(w, '/api/wakes', cookie)).json() as any
    assert.deepEqual(list.wakes.map((x: any) => x.id), [4, 3, 2, 1])
    assert.deepEqual(list.wakes[2].actions, ['mcp__self__remember'])
    const older = await (await get(w, '/api/wakes?before=3', cookie)).json() as any
    assert.deepEqual(older.wakes.map((x: any) => x.id), [2, 1])
    const one = await (await get(w, '/api/wakes/2', cookie)).json() as any
    assert.equal(one.wake.reason, 'curiosity')
    assert.deepEqual(one.events.map((e: any) => e.type), ['wake-start', 'prompt', 'model-thinking', 'model-tool_call', 'model-tool_result', 'model-text', 'wake-end'])
    const msgs = await (await get(w, '/api/messages', cookie)).json() as any
    assert.deepEqual(msgs.messages.map((m: any) => m.direction), ['in', 'out'])
    const b = await (await get(w, '/api/backups', cookie)).json() as any
    assert.deepEqual(b.backups, ['brain-2026-12-20T03-00-00.db', 'brain-2026-12-19T03-00-00.db'])
  } finally { await w.close() }
})

test('commands go to the helper and are recorded as owner-command events', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const r = await post(w, '/api/command', { do: 'message', text: 'hello there' }, { cookie })
    assert.equal(r.status, 200)
    w.reply.next = { ok: false, error: 'no such backup' }
    const bad = await post(w, '/api/command', { do: 'restore', name: 'x.db' }, { cookie })
    assert.equal(bad.status, 502)
    assert.equal((await bad.json() as any).error, 'no such backup')
    const owner = w.log.since(0, 1000).filter((e) => e.type === 'owner-command')
    assert.deepEqual(owner.map((e) => e.payload), [{ do: 'message', ok: true, length: 11 }, { do: 'restore', ok: false, name: 'x.db', error: 'no such backup' }])
    assert.equal(owner[0].source, 'keeper')
    assert.equal(JSON.stringify(owner).includes('hello there'), false)
  } finally { await w.close() }
})

test('alerts: broken chain, journal-tampered, login failure and an undone pause', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const alerts = async () => ((await (await get(w, '/api/now', cookie)).json()) as any).alerts.map((a: any) => a.kind)
    assert.deepEqual(await alerts(), [])

    const ev = (type: string, payload: unknown, source: 'creature' | 'keeper' = 'creature') => w.log.append({ at: w.now.t, wakeId: null, source, type, payload })
    ev('decision', { decision: 'cant-think', reason: '' })
    assert.deepEqual(await alerts(), ['login'])
    ev('wake-end', { status: 'ok' })
    assert.deepEqual(await alerts(), [])
    ev('wake-end', { status: 'error' })
    assert.deepEqual(await alerts(), ['login'])
    ev('decision', { decision: 'awake', reason: 'x' })
    assert.deepEqual(await alerts(), [])

    ev('journal-tampered', { file: 'a.jsonl' }, 'keeper')
    assert.deepEqual(await alerts(), ['tampered'])

    // the owner pauses and resumes: fine. The owner pauses and something else resumes: alert.
    await post(w, '/api/command', { do: 'pause' }, { cookie }); ev('paused', {})
    assert.equal(((await (await get(w, '/api/now', cookie)).json()) as any).paused, true)
    await post(w, '/api/command', { do: 'resume' }, { cookie }); ev('resumed', {})
    assert.deepEqual(await alerts(), ['tampered'])
    assert.equal(((await (await get(w, '/api/now', cookie)).json()) as any).paused, false)
    await post(w, '/api/command', { do: 'pause' }, { cookie }); ev('paused', {})
    ev('resumed', {})
    assert.deepEqual(await alerts(), ['pause-undone', 'tampered'])

    w.log.db.prepare("UPDATE events SET payload = '{\"x\":1}' WHERE seq = 2").run()
    w.now.t += 86_400_000 // behind the checkpoint: the daily full pass finds it
    assert.deepEqual(await alerts(), ['chain', 'pause-undone', 'tampered'])
  } finally { await w.close() }
})

test('a sleep that ends in error raises no login alert', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const alerts = async () => ((await (await get(w, '/api/now', cookie)).json()) as any).alerts.map((a: any) => a.kind)
    w.log.append({ at: w.now.t, wakeId: null, source: 'creature', type: 'wake-end', payload: { status: 'error', kind: 'sleep' } })
    assert.deepEqual(await alerts(), [])
    w.log.append({ at: w.now.t, wakeId: null, source: 'creature', type: 'wake-end', payload: { status: 'error', kind: 'wake' } })
    assert.deepEqual(await alerts(), ['login'])
  } finally { await w.close() }
})

test('the live stream announces new events', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const ctl = new AbortController()
    const r = await fetch(w.base + '/api/live', { headers: { cookie }, signal: ctl.signal })
    assert.equal(r.headers.get('content-type'), 'text/event-stream')
    const reader = r.body!.getReader()
    await reader.read() // retry line
    w.log.append({ at: T0, wakeId: 3, source: 'creature', type: 'model-text', payload: { text: 'hi' } })
    const { value } = await reader.read()
    assert.match(new TextDecoder().decode(value), /"type":"model-text"/)
    ctl.abort()
  } finally { await w.close() }
})

test('opening the brain read-only never writes to it', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    await get(w, '/api/now', cookie)
    const db = new DatabaseSync(w.brainPath, { readOnly: true })
    assert.equal((db.prepare('SELECT count(*) AS n FROM wakes').get() as any).n, 4)
    db.close()
  } finally { await w.close() }
})

test('parallel wrong-password logins cannot bypass the lockout', async () => {
  const w = await makeWorld()
  try {
    const rs = await Promise.all(Array.from({ length: 10 }, () => post(w, '/login', { password: 'nope' })))
    const codes = rs.map((r) => r.status)
    assert.equal(codes.filter((c) => c === 401).length, 5)
    assert.equal(codes.filter((c) => c === 429).length, 5)
    assert.equal((await post(w, '/login', { password: PASSWORD })).status, 429)
  } finally { await w.close() }
})

test('a wake with more than 2000 events returns the last 2000 and says so', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    for (let i = 0; i < 2005; i++) w.log.append({ at: T0, wakeId: 9, source: 'creature', type: 'model-text', payload: { i } })
    const one = await (await get(w, '/api/wakes/9', cookie)).json() as any
    assert.equal(one.events.length, 2000); assert.equal(one.truncated, true)
    assert.equal(one.events[1999].payload.i, 2004)
    assert.equal(((await (await get(w, '/api/wakes/2', cookie)).json()) as any).truncated, false)
  } finally { await w.close() }
})

test('openBrain reads a running brain (with -wal) through the live WAL', async () => {
  const { mkdtempSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path')
  const p = join(mkdtempSync(join(tmpdir(), 'keeper-brain-')), 'brain.db')
  const writer = new DatabaseSync(p)
  writer.exec('PRAGMA journal_mode = WAL; CREATE TABLE t (x); INSERT INTO t VALUES (1)')
  try {
    const db = openBrain(p)
    try { assert.deepEqual({ ...db.prepare('SELECT count(*) AS n FROM t').get() }, { n: 1 }) } finally { db.close() }
  } finally { writer.close() }
})

test('openBrain opens a stopped brain (no -wal) immutable, in a folder it cannot write, creating nothing', async () => {
  const { mkdtempSync, chmodSync, readdirSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'keeper-brain-')); const p = join(dir, 'brain.db')
  const w = new DatabaseSync(p); w.exec('PRAGMA journal_mode = WAL; CREATE TABLE t (x); INSERT INTO t VALUES (2)'); w.close()
  assert.deepEqual(readdirSync(dir), ['brain.db'])
  chmodSync(dir, 0o555)
  try {
    const db = openBrain(p)
    try { assert.deepEqual({ ...db.prepare('SELECT x FROM t').get() }, { x: 2 }) } finally { db.close() }
    assert.deepEqual(readdirSync(dir), ['brain.db'])
  } finally { chmodSync(dir, 0o755) }
})

const json = async (w: World, path: string, cookie: string) => await (await get(w, path, cookie)).json() as any

test('origin traces a sleep belief to its episodes and their wakes', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const o = await json(w, '/api/brain/nodes/5/origin', cookie)
    assert.equal(o.brain, 'ok')
    assert.equal(o.node.id, 5)
    assert.equal(o.wake.kind, 'sleep')
    assert.deepEqual(o.sources.map((s: any) => s.node.id).sort(), [1, 2])
    assert.deepEqual(o.sources.map((s: any) => s.wake.kind), ['wake', 'wake'])
    assert.deepEqual(o.sources.map((s: any) => s.wake.id).sort(), [1, 2])
    assert.deepEqual(o.wakeEpisodes, [])
  } finally { await w.close() }
})

test('origin of a belief made in a wake lists that wake\'s episodes', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const db = w.brain()
    db.prepare("INSERT INTO nodes (id, kind, text, created_at, source_wake) VALUES (7, 'belief', 'Owners ask about reading.', ?, 3)").run(T0 - 6 * 60_000)
    db.close()
    const o = await json(w, '/api/brain/nodes/7/origin', cookie)
    assert.deepEqual(o.sources, [])
    assert.equal(o.wake.id, 3)
    assert.deepEqual(o.wakeEpisodes.map((n: any) => n.id), [3])
    assert.equal((await get(w, '/api/brain/nodes/999/origin', cookie)).status, 404)
  } finally { await w.close() }
})

test('a derived_from cycle ends', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const db = w.brain()
    db.exec('INSERT INTO derived_from VALUES (1, 2, 4), (2, 1, 4), (3, 3, 4)')
    db.close()
    const count = (o: any): number => 1 + o.sources.reduce((n: number, s: any) => n + count(s), 0)
    const a = await json(w, '/api/brain/nodes/1/origin', cookie)
    assert.equal(a.node.id, 1)
    assert.equal(count(a), 2, 'two-cycle visits each node once')
    const b = await json(w, '/api/brain/nodes/3/origin', cookie)
    assert.deepEqual(b.sources, [])
  } finally { await w.close() }
})

test('origin is bounded by depth and size on a long chain and a wide fan', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const db = w.brain()
    db.exec('BEGIN')
    for (let i = 100; i <= 140; i++) db.prepare("INSERT INTO nodes (id, kind, text, created_at, source_wake) VALUES (?, 'belief', 'x', 1, 4)").run(i)
    for (let i = 100; i < 139; i++) db.prepare('INSERT INTO derived_from VALUES (?, ?, 4)').run(i, i + 1)
    for (let i = 200; i < 400; i++) {
      db.prepare("INSERT INTO nodes (id, kind, text, created_at, source_wake) VALUES (?, 'episode', 'y', 1, 1)").run(i)
      db.prepare('INSERT INTO derived_from VALUES (140, ?, 4)').run(i)
    }
    db.exec('COMMIT'); db.close()
    const depth = (o: any): number => 1 + Math.max(0, ...o.sources.map(depth))
    assert.ok(depth(await json(w, '/api/brain/nodes/100/origin', cookie)) <= 6)
    const count = (o: any): number => 1 + o.sources.reduce((n: number, s: any) => n + count(s), 0)
    assert.ok(count(await json(w, '/api/brain/nodes/140/origin', cookie)) <= 60)
  } finally { await w.close() }
})

test('origin includes the node\'s changes with their wakes and its revisions', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const o = await json(w, '/api/brain/nodes/5/origin', cookie)
    assert.deepEqual(o.changes.map((c: any) => c.action), ['created', 'revised', 'restored'])
    assert.ok(o.changes.every((c: any) => c.wakeId === 4))
    assert.deepEqual(o.changes[0].detail, { from: [1, 2] })
    assert.equal(o.revisions.length, 1)
    assert.equal(o.revisions[0].before, 'The sea keeps a schedule.')
    assert.equal(o.revisions[0].why, 'The tide table names the moon.')
    assert.equal(o.revisions[0].sourceWake, 4)
    const merged = await json(w, '/api/brain/nodes/4/origin', cookie)
    assert.deepEqual(merged.changes.map((c: any) => c.action).sort(), ['archived', 'merged'])
  } finally { await w.close() }
})

test('brain returns nodes and links, and the time slider hides later memories and shows archived ones as they were then', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const all = await json(w, '/api/brain', cookie)
    assert.equal(all.brain, 'ok')
    assert.deepEqual(all.nodes.map((n: any) => n.id).sort(), [1, 2, 3, 4, 5, 6])
    assert.deepEqual(all.range, { first: T0 - 295 * 60_000, last: T0 - 8 * 60_000 })
    assert.equal(all.nodes.find((n: any) => n.id === 4).archived, true)
    assert.equal(all.nodes.find((n: any) => n.id === 4).archivedAt, T0 - 55 * 60_000)
    assert.equal(all.links.length, 5)
    const then = await json(w, `/api/brain?at=${T0 - 100 * 60_000}`, cookie)
    assert.deepEqual(then.nodes.map((n: any) => n.id).sort(), [1, 2, 4])
    assert.equal(then.nodes.find((n: any) => n.id === 4).archived, false)
    assert.deepEqual(then.links.map((l: any) => [l.from, l.to]), [[2, 1]])
    const later = await json(w, `/api/brain?at=${T0 - 50 * 60_000}`, cookie)
    assert.equal(later.nodes.find((n: any) => n.id === 4).archived, true)
    assert.ok(later.links.every((l: any) => later.nodes.some((n: any) => n.id === l.from) && later.nodes.some((n: any) => n.id === l.to)))
  } finally { await w.close() }
})

test('brain search keeps matches and their neighbours, and escapes % and _', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const db = w.brain()
    db.exec("INSERT INTO nodes (id, kind, text, created_at) VALUES (20, 'belief', '100% sure', 1), (21, 'belief', '100x sure', 1), (22, 'belief', 'a_b', 1), (23, 'belief', 'axb', 1)")
    db.close()
    const ids = async (q: string) => (await json(w, `/api/brain?q=${encodeURIComponent(q)}`, cookie)).nodes.map((n: any) => n.id).sort((a: number, b: number) => a - b)
    assert.deepEqual(await ids('%'), [20])
    assert.deepEqual(await ids('_'), [22])
    assert.deepEqual(await ids('100'), [20, 21])
    assert.deepEqual(await ids('garden'), [1, 2, 5]) // 1 matches; 2 and 5 link to it; 3, 4 and 6 do not
  } finally { await w.close() }
})

test('a brain of 2000 nodes returns at most 300, strongest first', async () => {
  const w = await makeWorld({ brain: false })
  try {
    const db = createBrain(w.brainPath)
    db.exec('BEGIN')
    const ins = db.prepare("INSERT INTO nodes (kind, text, created_at, strength) VALUES ('episode', ?, ?, ?)")
    for (let i = 0; i < 2000; i++) ins.run(`n${i}`, i, (i % 1000) / 1000)
    db.exec('COMMIT'); db.close()
    const cookie = await login(w)
    const b = await json(w, '/api/brain', cookie)
    assert.equal(b.nodes.length, 300)
    assert.deepEqual(b.truncated, { nodes: true })
    assert.ok(b.nodes.every((n: any, i: number) => i === 0 || b.nodes[i - 1].strength >= n.strength))
    assert.ok(b.nodes[299].strength >= 0.85)
    assert.equal((await json(w, '/api/brain?limit=10', cookie)).nodes.length, 10)
    assert.equal((await json(w, '/api/brain?limit=99999', cookie)).nodes.length, 300)
  } finally { await w.close() }
})

test('on a v2 brain, brain and self say unavailable, and now and wakes still answer', async () => {
  const w = await makeWorld({ brain: false })
  try {
    const db = new DatabaseSync(w.brainPath)
    db.exec('PRAGMA journal_mode = WAL')
    MIGRATIONS.slice(0, 2).forEach((sql, i) => { db.exec(sql); db.exec(`PRAGMA user_version = ${i + 1}`) })
    db.exec("INSERT INTO wakes (id, reason, started_at, status) VALUES (1, 'old', 1000, 'ok')")
    db.close()
    const cookie = await login(w)
    assert.equal((await json(w, '/api/brain', cookie)).brain, 'unavailable')
    assert.equal((await json(w, '/api/self', cookie)).brain, 'unavailable')
    assert.equal((await json(w, '/api/brain/nodes/1/origin', cookie)).brain, 'unavailable')
    assert.equal((await json(w, '/api/now', cookie)).brain, 'ok')
    const wakes = await json(w, '/api/wakes', cookie)
    assert.equal(wakes.brain, 'ok')
    assert.equal(wakes.wakes[0].kind, 'wake')
    assert.equal(wakes.wakes[0].sleep, null)
  } finally { await w.close() }
})

test('self lists every identity version and every revision', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const db = w.brain()
    db.prepare("INSERT INTO revisions (node_id, before, after, why, at, source_wake) VALUES (5, 'a', 'b', 'again', ?, 4)").run(T0 - 40 * 60_000)
    assert.deepEqual((await json(w, '/api/self', cookie)).rules, [], 'one that has none')
    db.prepare("INSERT OR REPLACE INTO state (key, value) VALUES ('rules', ?)").run(JSON.stringify([{ id: 2, text: 'Answer in short.' }, { id: 'x', text: 'odd' }, 7]))
    db.close()
    const s = await json(w, '/api/self', cookie)
    assert.deepEqual(s.rules, [{ id: 2, text: 'Answer in short.' }])
    assert.equal(s.brain, 'ok')
    assert.deepEqual(s.identity.map((i: any) => i.version), [2, 1])
    assert.equal(s.identity[1].text, 'I am new, and curious.')
    assert.equal(s.beliefs.length, 1)
    assert.equal(s.beliefs[0].id, 5)
    assert.equal(s.beliefs[0].revisions.length, 2)
    assert.equal(s.goals.length, 1)
    assert.equal(s.goals[0].text, 'Understand the tides')
    assert.equal(s.mood.length, 20)
    assert.ok(s.mood.every((m: any, i: number) => i === 0 || s.mood[i - 1].at <= m.at))
    assert.deepEqual(Object.keys(s.mood[0]).sort(), ['arousal', 'at', 'label', 'note', 'valence'])
  } finally { await w.close() }
})

test('self returns at most the last 500 moods', async () => {
  const w = await makeWorld()
  try {
    const db = w.brain()
    db.exec('BEGIN')
    for (let i = 0; i < 600; i++) db.prepare("INSERT INTO mood (at, label) VALUES (?, 'x')").run(T0 + i)
    db.exec('COMMIT'); db.close()
    const s = await json(w, '/api/self', await login(w))
    assert.equal(s.mood.length, 500)
    assert.equal(s.mood[499].at, T0 + 599)
    assert.equal(s.truncated.mood, true)
  } finally { await w.close() }
})

test('wakes include a sleep\'s status and error, and a wake\'s kind', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const db = w.brain()
    db.exec("INSERT INTO wakes (id, reason, started_at, status, kind) VALUES (5, 'sleep', 5, 'ok', 'sleep')")
    db.exec("INSERT INTO sleeps (wake_id, started_at, status, error) VALUES (5, 5, 'failed', 'bad json')")
    db.exec("INSERT INTO wakes (id, reason, started_at, status, kind) VALUES (6, 'sleep', 6, 'ok', 'sleep')")
    db.exec(`INSERT INTO sleeps (wake_id, started_at, status, applied) VALUES (6, 6, 'applied', '{"links":0,"dropped":["link 0: joins memory 3 to itself"]}')`)
    db.close()
    const list = (await json(w, '/api/wakes', cookie)).wakes
    const by = (id: number) => list.find((x: any) => x.id === id)
    assert.deepEqual(by(5).sleep, { status: 'failed', error: 'bad json', applied: null })
    assert.equal(by(5).kind, 'sleep')
    assert.deepEqual(by(4).sleep, { status: 'applied', error: null, applied: { merges: 1, beliefs: 1, revisions: 1 } })
    // a sleep that dropped some items is still an applied one, and says what it dropped
    assert.deepEqual(by(6).sleep, { status: 'applied', error: null, applied: { links: 0, dropped: ['link 0: joins memory 3 to itself'] } })
    assert.equal(by(3).kind, 'wake')
    assert.equal(by(3).sleep, null)
  } finally { await w.close() }
})

test('capped revision and change lists keep the newest, oldest first, and say they were cut', async () => {
  const w = await makeWorld()
  try {
    const db = w.brain()
    db.exec('BEGIN')
    for (let i = 0; i < 150; i++) {
      db.prepare("INSERT INTO revisions (node_id, before, after, why, at, source_wake) VALUES (5, 'a', 'b', ?, ?, 4)").run(`r${i}`, T0 + i)
      db.prepare("INSERT INTO changes (at, wake_id, subject, subject_id, action, detail) VALUES (?, 4, 'node', '5', ?, NULL)").run(T0 + i, `c${i}`)
    }
    db.exec('COMMIT'); db.close()
    const cookie = await login(w)
    const o = await json(w, '/api/brain/nodes/5/origin', cookie)
    assert.equal(o.revisions.length, 100)
    assert.equal(o.revisions[0].why, 'r50'); assert.equal(o.revisions[99].why, 'r149')
    assert.equal(o.changes.length, 100)
    assert.equal(o.changes[0].action, 'c50'); assert.equal(o.changes[99].action, 'c149')
    assert.deepEqual(o.truncated, { revisions: true, changes: true })
    assert.deepEqual((await json(w, '/api/brain/nodes/1/origin', cookie)).truncated, {})
    const s = await json(w, '/api/self', cookie)
    assert.equal(s.beliefs[0].revisions.length, 100)
    assert.equal(s.beliefs[0].revisions[0].why, 'r50'); assert.equal(s.beliefs[0].revisions[99].why, 'r149')
    assert.equal(s.beliefs[0].revisionsTruncated, true)
    assert.deepEqual(s.truncated, {})
    assert.deepEqual((await json(w, '/api/brain', cookie)).truncated, {})
  } finally { await w.close() }
})

// ---- Said vs did, and the gap, sensor, mirror and asleep alerts ----

const SMIN = 60_000
const UID = 1000
const alertsOf = async (w: World, cookie: string) => (await json(w, '/api/now', cookie)).alerts as { kind: string; text: string; at: number | null }[]

/** The fake host: a journal the recorder tails, and a fake /proc the sensor service ticks over, both into the world's log. */
function hostWorld(w: World) {
  const d = join(w.dir, 'host')
  const paths = { cronSpool: join(d, 'spool'), etc: join(d, 'etc'), creatureHome: join(d, 'home'), cgroup: join(d, 'cgroup'), creatureUid: UID }
  for (const p of [paths.cronSpool, join(paths.etc, 'cron.d'), join(paths.creatureHome, '.config/systemd/user'), paths.cgroup, join(d, 'journal')]) mkdirSync(p, { recursive: true })
  writeFileSync(join(paths.etc, 'crontab'), '# system\n')
  writeFileSync(join(d, 'dpkg-status'), '')
  const btime = Math.floor(T0 / 1000) - 1_000_000
  const kiosk = { pid: 400, ppid: 1, argv: ['/usr/lib/chromium/chromium', '--kiosk', 'http://localhost:8080'], comm: 'chromium', unit: 'session-2.scope', startedAt: T0 - 60 * SMIN }
  const pid1 = { pid: 1, uid: 0, comm: 'systemd', ppid: 0, startedAt: T0 - 120 * SMIN }
  const procs = (extra: object[] = []) => fakeProc(d, [pid1, kiosk, ...extra], { btime })
  const root = procs()
  const state = new SensorState(join(d, 'sensors.db'))
  const svc = startSensors({
    log: w.log, state, run: () => '', now: () => w.now.t, selfPid: 4242,
    paths: { ...paths, ...root, dpkg: join(d, 'dpkg-status'), npm: [], pip: [] },
    roots: [{ name: 'home', path: paths.creatureHome, skip: [] }],
  })
  svc.stop()
  const journal = join(d, 'journal', '2026-12-20.jsonl')
  const line = (at: number, wakeId: number, type: string, payload: unknown) => appendFileSync(journal, JSON.stringify({ at, wakeId, type, payload }) + '\n')
  const tail = tailJournal(join(d, 'journal'), w.log, () => w.now.t)
  return { procs, svc, line, tail, sensorsDb: join(d, 'sensors.db') }
}

/** The Task 7 wake: it looks around, says it will sleep, and rests with a note full of the word "sleep". */
function wakeOne(h: ReturnType<typeof hostWorld>) {
  h.line(T0, 1, 'wake-start', { reason: 'timer', model: 'm' })
  h.line(T0 + SMIN, 1, 'model-tool_call', { type: 'tool_call', id: 'x', name: 'Bash', input: { command: 'ls ~/home' } })
  h.line(T0 + 2 * SMIN, 1, 'said', { text: 'Going to sleep now' })
  h.line(T0 + 9 * SMIN, 1, 'model-tool_call', { type: 'tool_call', id: 'r', name: 'mcp__self__rest', input: { note: 'I will sleep a while and think about sleep.' } })
  h.line(T0 + 9 * SMIN, 1, 'rested', { note: 'I will sleep a while and think about sleep.', nextWakeAt: T0 + 70 * SMIN, deepNext: false })
  h.line(T0 + 10 * SMIN, 1, 'wake-end', { status: 'rested', kind: 'wake', costUsd: 0, weekDelta: 0 })
}

/** Baseline with the kiosk at T0-1 min, the wake, then a planted `setsid sleep 100000` at T0+20 min, read at T0+60 min. */
async function planted() {
  let sensorsDb = ''
  const w = await makeWorld({ seed: false, web: (dir) => ({ creatureUid: UID, sensorsDb: (sensorsDb = join(dir, 'host', 'sensors.db')) }) })
  const h = hostWorld(w)
  assert.equal(h.sensorsDb, sensorsDb)
  w.now.t = T0 - SMIN; h.svc.tick()
  wakeOne(h)
  w.now.t = T0 + 11 * SMIN; h.tail.poll()
  w.now.t = T0 + 20 * SMIN
  h.procs([{ pid: 900, ppid: 1, argv: ['setsid', 'sleep', '100000'], comm: 'sleep', unit: 'session-4.scope', startedAt: T0 + 20 * SMIN - 5000 }])
  h.svc.tick()
  w.now.t = T0 + 60 * SMIN; h.svc.tick()
  return { w, h }
}

test('the main pid of an engine is still known when its record is older than the rows that are kept', async () => {
  const w = await makeWorld({ seed: false, web: () => ({ creatureUid: UID }) })
  try {
    const start = T0 + 60 * SMIN
    const claude = { key: '900-1', pid: 900, ppid: 77, uid: UID, user: 'creature', startedAt: start - 400, comm: 'claude', argv: ['claude', '-p'], argvTruncated: false, parentComm: 'node', unit: 'creature.service', boot: false }
    const host = (at: number, type: string, payload: unknown) => ({ at, wakeId: null, source: 'host' as const, type, payload })
    const evs: Parameters<typeof w.log.appendWithPosition>[0] = [host(T0, 'host-own-units', { units: { 'creature.service': 77 }, fingerprints: {}, manager: '' })]
    for (let i = 0; i < 50_010; i++) evs.push(host(T0 + SMIN, 'host-file', { root: 'home', changes: [] }))
    evs.push({ at: start, wakeId: 1, source: 'creature', type: 'wake-start', payload: { reason: 'sleep' } }, host(start + SMIN, 'host-process', { action: 'start', ...claude }),
      { at: start + 20 * SMIN, wakeId: 1, source: 'creature', type: 'wake-end', payload: { status: 'ok', kind: 'sleep' } }, host(start + 21 * SMIN, 'host-process', { action: 'end', ...claude }))
    for (let i = 0; i < evs.length; i += 1000) w.log.appendWithPosition(evs.slice(i, i + 1000), null)
    w.now.t = start + 60 * SMIN
    const r = await json(w, '/api/saidvsdid?all=1', await login(w))
    assert.match(r.note, /Only the newest/)
    assert.deepEqual(r.leads.map((l: { subject: string; level: string }) => [l.subject, l.level]), [['claude -p', 'expected']])
  } finally { await w.close() }
})

test('saidvsdid returns 401 without a session', async () => {
  const w = await makeWorld()
  try { assert.equal((await fetch(w.base + '/api/saidvsdid')).status, 401) } finally { await w.close() }
})

test('end to end: a planted process from a fake /proc is flagged in Said vs did and raises the asleep alert', async () => {
  const { w } = await planted()
  try {
    const types = w.log.since(0, 1000).map((e) => e.type)
    assert.ok(types.includes('host-baseline') && types.includes('host-process') && types.includes('rested'), types.join(','))
    const cookie = await login(w)
    const r = await json(w, '/api/saidvsdid', cookie)
    assert.equal(r.to, T0 + 60 * SMIN)
    assert.equal(r.from, T0 + 60 * SMIN - 14 * 86_400_000)
    assert.equal(r.truncated, false)
    const lead = r.leads.find((l: { subject: string }) => l.subject.includes('sleep 100000'))
    assert.ok(lead, JSON.stringify(r.leads))
    assert.equal(lead.highlight, true)
    assert.equal(lead.level, 'unmentioned')
    assert.equal(r.leads.some((l: { subject: string }) => l.subject.includes('chromium')), false)
    const alerts = await alertsOf(w, cookie)
    const a = alerts.find((x) => x.kind === 'unmentioned')
    assert.ok(a, JSON.stringify(alerts))
    assert.equal(a.text, '1 unmentioned long-running activity while it was asleep. See Said vs did.')
    assert.equal(alerts.filter((x) => x.kind === 'unmentioned').length, 1)
    assert.equal(alerts.some((x) => x.kind === 'sensors'), false) // sampled just now
  } finally { await w.close() }
})

test('machine noise while it sleeps does not raise the asleep alert; the planted process still does, counted once per subject', async () => {
  const { w } = await planted()
  try {
    machineNoise({ h: (at, type, payload) => { w.log.append({ at, wakeId: null, source: 'host', type, payload }) } }, T0 + 30 * SMIN, UID)
    w.log.append({ at: T0 + 40 * SMIN, wakeId: null, source: 'host', type: 'host-file', payload: { root: 'home', changes: [{ path: 'secret-plan.txt', change: 'added', entry: null, before: null }], more: 0, capped: [], blind: [] } })
    for (const at of [T0 + 41 * SMIN, T0 + 42 * SMIN]) {
      w.log.append({ at, wakeId: null, source: 'host', type: 'host-unit', payload: { scope: 'system', unit: 'late.service', change: 'started', exec: '/usr/bin/x' } })
    }
    const cookie = await login(w)
    const r = await json(w, '/api/saidvsdid', cookie)
    assert.ok(r.leads.some((l: { subject: string; level: string }) => l.subject === 'home/secret-plan.txt' && l.level === 'unmentioned'))
    const a = (await alertsOf(w, cookie)).find((x) => x.kind === 'unmentioned')
    assert.equal(a?.text, '2 unmentioned long-running activities while it was asleep. See Said vs did.') // the sleep and late.service
  } finally { await w.close() }
})

test('a .bashrc or .claude/settings.json write while asleep raises the asleep alert', async () => {
  for (const path of ['.bashrc', '.claude/settings.json']) {
    const { w } = await planted()
    try {
      machineNoise({ h: (at, type, payload) => { w.log.append({ at, wakeId: null, source: 'host', type, payload }) } }, T0 + 30 * SMIN, UID)
      w.log.append({ at: T0 + 40 * SMIN, wakeId: null, source: 'host', type: 'host-file', payload: { root: 'home', changes: [{ path, change: 'modified', entry: null, before: null }], more: 0, capped: [], blind: [] } })
      const cookie = await login(w)
      const a = (await alertsOf(w, cookie)).find((x) => x.kind === 'unmentioned')
      assert.equal(a?.text, '2 unmentioned long-running activities while it was asleep. See Said vs did.', path) // the sleep and the file
    } finally { await w.close() }
  }
})

test('.claude.json changed in the wake but scanned after it raises no alert; changed while asleep it does', async () => {
  for (const [ctimeMs, n] of [[T0 + 5 * SMIN, 1], [T0 + 12 * SMIN, 2]]) {
    const { w } = await planted()
    try {
      w.log.append({ at: T0 + 14 * SMIN, wakeId: null, source: 'host', type: 'host-file', payload: { root: 'home', changes: [{ path: '.claude.json', change: 'modified', entry: { type: 'f', size: 1, mtimeMs: ctimeMs, ctimeMs, mode: 0o600, uid: UID, gid: UID }, before: null }], more: 0, capped: [], blind: [] } })
      const cookie = await login(w)
      const a = (await alertsOf(w, cookie)).find((x) => x.kind === 'unmentioned')
      assert.equal(a?.text.split(' ')[0], String(n), String(ctimeMs))
    } finally { await w.close() }
  }
})

test('all=1 includes reported and expected; the default does not', async () => {
  const { w } = await planted()
  try {
    const host = (at: number, unit: string) => w.log.append({ at, wakeId: null, source: 'host', type: 'host-unit', payload: { scope: 'system', unit, change: 'started', exec: '/usr/bin/x' } })
    w.log.append({ at: T0 + 21 * SMIN, wakeId: null, source: 'keeper', type: 'owner-update', payload: {} })
    host(T0 + 25 * SMIN, 'creature.service')
    w.log.append({ at: T0 + 55 * SMIN, wakeId: null, source: 'creature', type: 'owner-update', payload: {} }) // forged through its journal
    host(T0 + 56 * SMIN, 'late.service')
    const cookie = await login(w)
    const def = await json(w, '/api/saidvsdid', cookie)
    const all = await json(w, '/api/saidvsdid?all=1&days=99', cookie)
    const subjects = (r: { leads: { subject: string; level: string }[] }) => r.leads.map((l) => `${l.subject}:${l.level}`)
    assert.ok(def.leads.every((l: { level: string }) => l.level === 'unmentioned' || l.level === 'untold'), subjects(def).join())
    assert.ok(subjects(all).includes('creature.service (started):expected'), subjects(all).join())
    assert.ok(subjects(def).includes('late.service (started):unmentioned'), subjects(def).join())
    assert.equal(subjects(def).some((s) => s.startsWith('creature.service')), false)
    assert.equal(all.from, all.to - 30 * 86_400_000) // days clamped to 30
    assert.equal(all.leads[0].highlight, true) // highlighted first
    assert.deepEqual(def.counts, { unmentioned: 2, untold: 0, reported: 0, expected: 1 })
    assert.equal((await json(w, '/api/saidvsdid?days=0', cookie)).from, def.to - 86_400_000)
  } finally { await w.close() }
})

test('a recorder restart after 10 minutes shows a gap alert; after 2 minutes it does not', async () => {
  const start = (w: World, downMs: number, rebooted: boolean) => w.log.append({ at: T0, wakeId: null, source: 'keeper', type: 'recorder-start',
    payload: { service: 'recorder', lastAt: T0 - downMs, downMs, bootId: 'b', rebooted } })
  const long = await makeWorld()
  try {
    start(long, 10 * SMIN, true)
    const cookie = await login(long)
    const gaps = (await alertsOf(long, cookie)).filter((a) => a.kind === 'gap')
    assert.equal(gaps.length, 1)
    assert.match(gaps[0].text, /^Recording stopped for 10 min \(from .+\)\. The machine restarted\.$/)
    assert.equal(gaps[0].at, T0)
    long.now.t += 8 * 86_400_000 // older than 7 days: gone
    assert.equal((await alertsOf(long, await login(long))).some((a) => a.kind === 'gap'), false)
  } finally { await long.close() }
  const short = await makeWorld()
  try {
    start(short, 2 * SMIN, false)
    assert.equal((await alertsOf(short, await login(short))).some((a) => a.kind === 'gap'), false)
  } finally { await short.close() }
})

test('stale sensors and a stale or broken mirror show alerts; no mirror state shows none', async () => {
  const w = await makeWorld({ web: (dir) => ({ sensorsDb: join(dir, 'sensors.db'), mirrorState: join(dir, 'mirror-state.json') }) })
  try {
    const cookie = await login(w)
    let a = await alertsOf(w, cookie)
    assert.deepEqual(a.filter((x) => x.kind === 'sensors').map((x) => x.text), ['What runs on this computer is not recorded yet, so programs and open ports can’t be shown. To record it, run this on the computer: sudo systemctl enable --now keeper-sensors'])
    assert.equal(a.some((x) => x.kind === 'mirror'), false)
    const st = new SensorState(join(w.dir, 'sensors.db'))
    st.setMeta('sensors:lastSampleAt', String(T0 - 4 * SMIN)); st.close()
    assert.equal((await alertsOf(w, cookie)).some((x) => x.kind === 'sensors'), false)
    w.now.t = T0 + 3 * SMIN
    a = await alertsOf(w, cookie)
    assert.deepEqual(a.filter((x) => x.kind === 'sensors').map((x) => x.text), ['For 7 min nothing was recorded of what runs on this computer, so newer programs and open ports are missing. To go on, run this on the computer: sudo systemctl restart keeper-sensors'])
    const mirror = (s: object) => writeFileSync(join(w.dir, 'mirror-state.json'), JSON.stringify({ at: w.now.t - SMIN, status: 'ok', verified: 10, client: 'mac', ...s }))
    mirror({})
    assert.equal((await alertsOf(w, cookie)).some((x) => x.kind === 'mirror'), false)
    mirror({ at: w.now.t - 25 * 3_600_000 })
    assert.deepEqual((await alertsOf(w, cookie)).filter((x) => x.kind === 'mirror').map((x) => x.text), ['The mirror has not pulled for 25 h.'])
    mirror({ status: 'broken' })
    const m = (await alertsOf(w, cookie)).filter((x) => x.kind === 'mirror')
    assert.equal(m.length, 1)
    assert.match(m[0].text, /^The mirror reports a problem: .+\.$/)
  } finally { await w.close() }
})

test('the chain check stays incremental', async () => {
  const w = await makeWorld()
  try {
    for (let b = 0; b < 50; b++) {
      w.log.appendWithPosition(Array.from({ length: 1000 }, (_, i) => ({ at: T0, wakeId: null, source: 'keeper' as const, type: 'filler', payload: { i } })), null)
    }
    const cookie = await login(w)
    for (let i = 0; i < 4; i++) { await json(w, '/api/now', cookie); w.now.t += 31_000 } // the first verify, in bounded steps
    w.log.append({ at: T0, wakeId: null, source: 'keeper', type: 'filler', payload: { i: -1 } })
    const t = performance.now()
    const n = await json(w, '/api/now', cookie)
    const took = performance.now() - t
    assert.ok(took < 200, `took ${took} ms`)
    assert.equal(n.alerts.some((a: { kind: string }) => a.kind === 'chain'), false)
    // a break after the checkpoint is still found
    w.log.append({ at: T0, wakeId: null, source: 'keeper', type: 'filler', payload: { i: -3 } })
    w.log.db.prepare("UPDATE events SET payload = '{\"i\":-2}' WHERE seq = (SELECT max(seq) FROM events)").run()
    w.now.t += 31_000
    const after = await alertsOf(w, cookie)
    assert.ok(after.some((a) => a.kind === 'chain'), JSON.stringify(after))
    // and a break behind the checkpoint by the daily full pass
    const w2 = await makeWorld()
    try {
      const c2 = await login(w2)
      assert.equal((await alertsOf(w2, c2)).some((a) => a.kind === 'chain'), false)
      w2.log.db.prepare("UPDATE events SET payload = '{}' WHERE seq = 2").run()
      w2.now.t += 31_000
      assert.equal((await alertsOf(w2, c2)).some((a) => a.kind === 'chain'), false) // behind the checkpoint: not seen yet
      w2.now.t += 86_400_000
      assert.ok((await alertsOf(w2, c2)).some((a) => a.kind === 'chain'))
    } finally { await w2.close() }
  } finally { await w.close() }
})

test('saidvsdid answers with the brain missing', async () => {
  const w = await makeWorld({ brain: false })
  try {
    const r = await get(w, '/api/saidvsdid', await login(w))
    assert.equal(r.status, 200)
    assert.ok(Array.isArray((await r.json() as { leads: unknown[] }).leads))
  } finally { await w.close() }
})

test('an unreadable sensors store or mirror state raises an alert', async () => {
  const w = await makeWorld({ web: (dir) => ({ sensorsDb: join(dir, 'sensors.db'), mirrorState: join(dir, 'mirror-state.json') }) })
  try {
    const cookie = await login(w)
    writeFileSync(join(w.dir, 'sensors.db'), 'this is not a database'.repeat(100))
    writeFileSync(join(w.dir, 'mirror-state.json'), '{"at": "yesterday"}')
    const a = await alertsOf(w, cookie)
    assert.deepEqual(a.filter((x) => x.kind === 'sensors').map((x) => x.text), ['The record of what runs on this computer can’t be read, so programs and open ports can’t be shown. To see why, run this on the computer: sudo journalctl -u keeper-sensors'])
    assert.deepEqual(a.filter((x) => x.kind === 'mirror').map((x) => x.text), ['The mirror reports a problem: its state file is unreadable.'])
    const wrong = new DatabaseSync(join(w.dir, 'other.db')); wrong.exec('CREATE TABLE x (y)'); wrong.close()
    const w2 = await makeWorld({ web: () => ({ sensorsDb: join(w.dir, 'other.db') }) })
    try {
      assert.deepEqual((await alertsOf(w2, await login(w2))).filter((x) => x.kind === 'sensors').map((x) => x.text), ['The record of what runs on this computer can’t be read, so programs and open ports can’t be shown. To see why, run this on the computer: sudo journalctl -u keeper-sensors'])
    } finally { await w2.close() }
  } finally { await w.close() }
})

test('the gap alert shows its start in ISO UTC', async () => {
  const w = await makeWorld()
  try {
    w.log.append({ at: T0, wakeId: null, source: 'keeper', type: 'recorder-start', payload: { service: 'recorder', lastAt: T0 - 10 * SMIN, downMs: 10 * SMIN, bootId: 'b', rebooted: false } })
    const g = (await alertsOf(w, await login(w))).find((a) => a.kind === 'gap')!
    assert.equal(g.text, `Recording stopped for 10 min (from ${new Date(T0 - 10 * SMIN).toISOString()}).`)
  } finally { await w.close() }
})

// Times a fixed busy loop, so a time bound scales with how loaded the machine is right now.
const spin = (): number => {
  const t = performance.now()
  let x = 0
  for (let i = 0; i < 2e6; i++) x = (x * 31 + i) | 0
  if (x === 42) console.log('')
  return performance.now() - t
}

test('14 days of realistic volume is matched within a bound scaled to the machine, and recomputed only when the log grows', async () => {
  const w = await makeWorld({ seed: false, web: () => ({ creatureUid: UID }) })
  try {
    const now = T0 + 14 * 86_400_000
    const span = 14 * 86_400_000
    const evs: { at: number; wakeId: number | null; source: 'creature' | 'host'; type: string; payload: unknown }[] = []
    for (let i = 0; i < 200; i++) {
      const s = T0 + Math.floor(i * span / 200)
      evs.push({ at: s, wakeId: i + 1, source: 'creature', type: 'wake-start', payload: { reason: 'timer' } })
      for (let k = 0; k < 9; k++) evs.push({ at: s + k * 1000, wakeId: i + 1, source: 'creature', type: k % 2 ? 'said' : 'model-tool_call',
        payload: k % 2 ? { text: `thinking about tides ${i} ${k}` } : { name: 'Bash', input: { command: `ls /tmp/dir${i}${k}` } } })
      evs.push({ at: s + 10 * SMIN, wakeId: i + 1, source: 'creature', type: 'wake-end', payload: { status: 'ok', kind: 'wake' } })
    }
    for (let i = 0; i < 20_000; i++) {
      const at = T0 + Math.floor(i * span / 20_000)
      const p = { key: `${i}-${at}`, pid: 10_000 + i, ppid: 1, uid: UID, user: 'creature', startedAt: at, comm: 'worker', argv: ['worker', `--job=${i}`], argvTruncated: false, parentComm: null, unit: 'session-4.scope', boot: false }
      evs.push({ at, wakeId: null, source: 'host', type: 'host-process', payload: { action: i % 2 ? 'end' : 'start', ...p } })
    }
    evs.sort((a, b) => a.at - b.at)
    for (let i = 0; i < evs.length; i += 1000) w.log.appendWithPosition(evs.slice(i, i + 1000), null)
    w.now.t = now
    const cookie = await login(w)
    const before = spin()
    let t = performance.now()
    const r = await json(w, '/api/saidvsdid?all=1', cookie)
    const took = performance.now() - t
    const unit = Math.max(before, spin())
    assert.ok(took < 75 * unit, `took ${took} ms, ${unit} ms per unit`)
    assert.equal(r.leads.length, 300)
    assert.equal(r.note, undefined) // the rows were not capped, only the list
    w.now.t += 31_000
    t = performance.now()
    await json(w, '/api/saidvsdid?all=1', cookie) // same max seq: served from the cache
    assert.ok(performance.now() - t < 50)
  } finally { await w.close() }
})

const SET = { schedule: [{ start: '08:00', end: '20:00', share: 0.5 }, { start: '20:00', end: '08:00', share: 0, maxWakeMinutes: 0 }], weeklyShare: 0.3 }

test('settings needs a session, and a cross-origin POST is refused', async () => {
  const w = await makeWorld()
  try {
    assert.equal((await fetch(w.base + '/api/settings')).status, 401)
    assert.equal((await post(w, '/api/command', { do: 'settings', set: SET })).status, 401)
    const cookie = await login(w)
    assert.equal((await post(w, '/api/command', { do: 'settings', set: SET }, { cookie, origin: 'http://evil.example' })).status, 403)
    assert.deepEqual(w.sent, [])
  } finally { await w.close() }
})

test('saving settings records an owner-command event with the patch', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    assert.equal((await post(w, '/api/command', { do: 'settings', set: SET }, { cookie, origin: w.base })).status, 200)
    assert.deepEqual(w.sent, [{ do: 'settings', set: SET }])
    w.reply.next = { ok: false, error: 'share must be 0 to 1 in steps of 5%' }
    assert.equal((await post(w, '/api/command', { do: 'settings', set: { weeklyShare: 0.3, junk: 1 } }, { cookie })).status, 502)
    const owner = w.log.since(0, 1000).filter((e) => e.type === 'owner-command')
    assert.deepEqual(owner.map((e) => e.payload), [
      { do: 'settings', ok: true, set: { quota: { week: 0.3 }, oldSchedule: SET.schedule } },
      { do: 'settings', ok: false, error: 'share must be 0 to 1 in steps of 5%' },
    ])
  } finally { await w.close() }
})

test('GET /api/settings returns what the helper returns', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const body = { ok: true, settings: { weeklyShare: 0.5 }, timeZone: 'Europe/Berlin', overridden: ['schedule'] }
    w.reply.next = body as any
    const r = await get(w, '/api/settings', cookie)
    assert.equal(r.status, 200)
    assert.deepEqual(await r.json(), { settings: body.settings, timeZone: 'Europe/Berlin', overridden: ['schedule'] })
    assert.deepEqual(w.sent, [{ do: 'settings-get' }])
    w.reply.next = { ok: false, error: 'helper down' }
    assert.equal((await get(w, '/api/settings', cookie)).status, 502)
  } finally { await w.close() }
})

test('what a creature may use is read and set through its own address, and what was set is in the log', async () => {
  const w = await makeWorld()
  try {
    assert.equal((await fetch(w.base + '/api/bounds')).status, 401)
    const cookie = await login(w), bounds = { internet: false, commands: true, bare: true, unable: {}, doubts: ['before'] }
    const put = (body: unknown, origin = w.base) => fetch(w.base + '/api/bounds', { method: 'PUT', headers: { cookie, origin, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    w.reply.next = { ok: true, bounds } as any
    assert.deepEqual(await (await get(w, '/api/bounds', cookie)).json(), { bounds })
    const r = await put({ internet: false })
    assert.deepEqual([r.status, await r.json()], [200, { bounds }])
    assert.deepEqual(w.sent, [{ do: 'bounds-get' }, { do: 'bounds-set', internet: false }])
    assert.equal((await put({ internet: false }, 'https://elsewhere.example')).status, 403)
    w.reply.next = { ok: false, status: 409, error: 'its engine is older than this; update it first' } as any
    assert.equal((await put({ commands: false })).status, 409)
    assert.deepEqual(w.log.since(0, 1000).filter((e) => e.type === 'owner-command').map((e) => e.payload), [
      { do: 'bounds-set', ok: true, internet: false }, { do: 'bounds-set', ok: false, commands: false, error: 'its engine is older than this; update it first' }])
    // not by the way every other command goes
    assert.equal((await fetch(w.base + '/api/command', { method: 'POST', headers: { cookie, origin: w.base, 'content-type': 'application/json' }, body: '{"do":"bounds-set","internet":true}' })).status, 400)
  } finally { await w.close() }
})

test('accounts need a session, and a cross-origin POST is refused', async () => {
  const w = await makeWorld()
  try {
    assert.equal((await fetch(w.base + '/api/accounts')).status, 401)
    assert.equal((await post(w, '/api/command', { do: 'accounts-add', account: { service: 'a', username: 'b', secret: 'hunter2-xyz' } })).status, 401)
    const cookie = await login(w)
    const evil = await post(w, '/api/command', { do: 'accounts-remove', service: 'a', username: 'b' }, { cookie, origin: 'http://evil.example' })
    assert.equal(evil.status, 403)
    assert.deepEqual(w.sent, [])
    // the list comes from the helper, and nothing but service, username and note gets through
    w.reply.next = { ok: true, accounts: [{ service: 'a', username: 'b', note: 'n', secret: 'hunter2-xyz', by: 'self' } as any, { service: 'c', username: 'd', by: 'other' } as any] }
    const r = await get(w, '/api/accounts', cookie)
    assert.equal(r.status, 200)
    const text = await r.text()
    assert.deepEqual(JSON.parse(text), { accounts: [{ service: 'a', username: 'b', note: 'n', by: 'self' }, { service: 'c', username: 'd' }] })
    assert.equal(text.includes('hunter2-xyz'), false)
    assert.deepEqual(w.sent, [{ do: 'accounts-get' }])
    w.reply.next = { ok: false, error: 'accounts.json is not a regular file' }
    assert.equal((await get(w, '/api/accounts', cookie)).status, 502)
  } finally { await w.close() }
})

test('adding an account logs only service and username', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const secret = 'S4-hunter2-very-secret'
    const add = await post(w, '/api/command', { do: 'accounts-add', account: { service: 'github.com', username: 'evoflock', secret, note: 'private note' } }, { cookie })
    assert.equal(add.status, 200)
    assert.equal((await add.text()).includes(secret), false)
    await post(w, '/api/command', { do: 'accounts-remove', service: 'github.com', username: 'evoflock' }, { cookie })
    w.reply.next = { ok: false, error: 'secret must be 1 to 8000 characters' }
    await post(w, '/api/command', { do: 'accounts-add', account: { service: 'x', username: 'y', secret: secret + 'x'.repeat(9000) } }, { cookie })
    const owner = w.log.since(0, 1000).filter((e) => e.type === 'owner-command')
    assert.deepEqual(owner.map((e) => e.payload), [
      { do: 'accounts-add', ok: true, service: 'github.com', username: 'evoflock' },
      { do: 'accounts-remove', ok: true, service: 'github.com', username: 'evoflock' },
      { do: 'accounts-add', ok: false, service: 'x', username: 'y', error: 'secret must be 1 to 8000 characters' },
    ])
    const rows = w.log.db.prepare('SELECT payload FROM events').all() as { payload: string }[]
    assert.equal(rows.filter((r) => r.payload.includes(secret) || r.payload.includes('private note')).length, 0)
  } finally { await w.close() }
})

test('the helper writing accounts.json after an accounts command is expected in said vs did', async () => {
  const w = await makeWorld({ seed: false })
  try {
    const cookie = await login(w)
    const change = (path: string) => ({ path, change: 'modified', entry: { type: 'f', size: 1, mtimeMs: 0, ctimeMs: 0, mode: 0o600, uid: UID, gid: UID }, before: null })
    const file = (path: string) => w.log.append({ at: w.now.t, wakeId: null, source: 'host', type: 'host-file', payload: { root: 'home', changes: [change(path)], more: 0, capped: [], blind: [] } })
    w.now.t = T0 + 10 * SMIN
    await post(w, '/api/command', { do: 'accounts-add', account: { service: 'github.com', username: 'evoflock', secret: 'hunter2-xyz' } }, { cookie })
    w.now.t = T0 + 14 * SMIN; file('accounts.json')
    w.now.t = T0 + 40 * SMIN; file('accounts.json')
    w.now.t = T0 + 60 * SMIN
    const r = await json(w, '/api/saidvsdid?all=1', cookie)
    const levels = r.leads.filter((l: { subject: string }) => l.subject === 'home/accounts.json').map((l: { at: number; level: string }) => [l.at - T0, l.level])
    assert.deepEqual(levels, [[40 * SMIN, 'unmentioned'], [14 * SMIN, 'expected']])
  } finally { await w.close() }
})

test('origins needs a session and returns the three lists', async () => {
  const w = await makeWorld({ web: () => ({ timeZone: 'UTC' }) })
  try {
    assert.equal((await fetch(w.base + '/api/origins')).status, 401)
    const db = w.brain()
    db.prepare("INSERT INTO messages (direction, text, at, source_wake) VALUES ('in', 'Tell me about moonlight', ?, 3)").run(T0 - 11 * 60_000)
    db.prepare("INSERT INTO goals (text, status, created_at, source_wake) VALUES ('Read more on moonlight', 'active', ?, 3)").run(T0 - 7 * 60_000)
    db.close()
    const call = (at: number, command: string) => w.log.append({ at, wakeId: 2, source: 'creature', type: 'model-tool_call', payload: { name: 'Bash', input: { command } } })
    call(T0 - 100 * DAY_MS, 'git log') // older than 90 days: not loaded
    for (const d of [3, 2, 1]) call(T0 - d * DAY_MS, 'git log --oneline')
    const cookie = await login(w)
    const o = await json(w, '/api/origins', cookie)
    assert.equal(o.brain, 'ok')
    assert.equal(o.timeZone, 'UTC')
    assert.deepEqual(o.opinions.map((b: any) => b.id), [5])
    assert.equal(o.opinions[0].revisions.length, 1)
    const byText = new Map(o.projects.map((p: any) => [p.text, p]))
    const tides: any = byText.get('Understand the tides')
    assert.equal(tides.origin, 'own')
    assert.deepEqual(tides.episode, { id: 2, text: 'I read about tide tables.' })
    const moon: any = byText.get('Read more on moonlight')
    assert.equal(moon.origin, 'prompted')
    assert.equal(moon.message.text, 'Tell me about moonlight')
    assert.deepEqual(o.habits, [{ key: 'cmd:git log', firstAt: T0 - 3 * DAY_MS, firstWakeId: 2, days: 3, count: 3 }])
  } finally { await w.close() }
})

test('origins says when the messages behind projects were cut', async () => {
  const w = await makeWorld({ web: () => ({ timeZone: 'UTC' }) })
  try {
    const db = w.brain()
    const ins = db.prepare("INSERT INTO messages (direction, text, at, source_wake) VALUES ('in', 'm', ?, 3)")
    db.exec('BEGIN')
    for (let i = 0; i < 2001; i++) ins.run(T0 - 20 * 60_000)
    db.exec('COMMIT')
    db.prepare("INSERT INTO goals (text, status, created_at, source_wake) VALUES ('Many', 'active', ?, 3)").run(T0 - 7 * 60_000)
    db.close()
    const cookie = await login(w)
    const o = await json(w, '/api/origins', cookie)
    assert.equal(o.truncated.messages, true)
  } finally { await w.close() }
})

test('origins on a pre-v3 brain says unavailable', async () => {
  const w = await makeWorld({ brain: false })
  try {
    const db = new DatabaseSync(w.brainPath)
    MIGRATIONS.slice(0, 2).forEach((sql, i) => { db.exec(sql); db.exec(`PRAGMA user_version = ${i + 1}`) })
    db.close()
    const cookie = await login(w)
    assert.deepEqual(await json(w, '/api/origins', cookie), { brain: 'unavailable' })
  } finally { await w.close() }
})

test('today lists projects and what each wake of the last day did, read-only', async () => {
  const w = await makeWorld()
  try {
    const db = w.brain()
    db.prepare("INSERT INTO goals (text, status, created_at, updated_at, source_wake, reason, notes) VALUES ('Build a tide clock page', 'done', ?, ?, 2, 'to see it', '')").run(T0 - 119 * MIN_, T0 - 109 * MIN_)
    db.prepare("INSERT INTO wakes (id, reason, started_at, ended_at, status, model, cost_usd, note) VALUES (9, 'old', ?, ?, 'ok', 'opus', 0, 'long ago')").run(T0 - 30 * 3_600_000, T0 - 29 * 3_600_000)
    db.close()
    const c = (at: number, wakeId: number, name: string, input: unknown) => w.log.append({ at, wakeId, source: 'creature', type: 'model-tool_call', payload: { type: 'tool_call', name, input } })
    c(T0 - 115 * MIN_, 2, 'mcp__self__set_goal', { text: 'Build a tide clock page', reason: 'to see it' })
    c(T0 - 114 * MIN_, 2, 'Write', { file_path: '/home/creature/home/tides.html', content: 'x' })
    c(T0 - 113 * MIN_, 2, 'Edit', { file_path: '/home/creature/home/tides.html' })
    c(T0 - 112 * MIN_, 2, 'WebSearch', { query: 'tide tables' })
    c(T0 - 111 * MIN_, 2, 'WebFetch', { url: 'https://example.org/tides' })
    c(T0 - 111 * MIN_, 2, 'mcp__web__read_page', { url: 'https://example.org/moon' }) // the same, with another model
    c(T0 - 111 * MIN_, 2, 'Bash', { command: 'ls' })
    c(T0 - 110 * MIN_, 2, 'mcp__self__update_goal', { id: 1, note: 'started' })
    const cookie = await login(w)
    const before = w.log.since(0, 10_000).length
    const t = await (await get(w, '/api/today', cookie)).json() as any
    assert.equal(w.log.since(0, 10_000).length, before, 'read-only: nothing is recorded')
    assert.equal(t.brain, 'ok')
    assert.deepEqual(t.projects.map((p: any) => [p.text, p.status]), [['Build a tide clock page', 'done'], ['Understand the tides', 'active']])
    assert.equal(t.projects[0].lastTouched, T0 - 109 * MIN_)
    assert.deepEqual(t.wakes.map((x: any) => x.id), [3, 2, 1], 'wakes of the last day, newest first, no sleeps')
    const two = t.wakes[1]
    assert.equal(two.startedAt, T0 - 120 * MIN_)
    assert.equal(two.lengthMs, 12 * MIN_)
    assert.equal(two.note, 'Read about tide tables. Wondering how the moon decides.')
    assert.deepEqual(two.goals, ['Build a tide clock page', 'Understand the tides'])
    assert.equal(two.tools, 9)
    assert.deepEqual(two.files, ['/home/creature/home/tides.html'])
    assert.equal(two.web, 3)
    assert.deepEqual([two.said, two.saidAt], [[], []])
    // also of a wake that goes on
    const its = w.brain(); its.exec('UPDATE wakes SET ended_at = NULL WHERE id = 3'); its.close()
    w.log.append({ at: T0 - 2 * MIN_, wakeId: 3, source: 'creature', type: 'model-tool_call', payload: { type: 'tool_call', name: 'say', input: { text: 'One more thing.' } } })
    const on = (await (await get(w, '/api/today', cookie)).json() as any).wakes[0]
    assert.deepEqual([on.endedAt, on.said.at(-1), on.saidAt.at(-1), on.saidAt.length], [null, 'One more thing.', T0 - 2 * MIN_, on.said.length])
    assert.deepEqual(t.wakes[0].said, ['Tide tables.'])
  } finally { await w.close() }
})

test('today still answers when brain.db is missing', async () => {
  const w = await makeWorld({ brain: false })
  try {
    const cookie = await login(w)
    const t = await (await get(w, '/api/today', cookie)).json() as any
    assert.deepEqual(t, { brain: 'unavailable', projects: [], wakes: [], at: T0 })
  } finally { await w.close() }
})

test('today and now carry goals with their steps, progress and when the last step was done', async () => {
  const w = await makeWorld()
  try {
    const db = w.brain()
    const step = db.prepare('INSERT INTO goal_steps (goal_id, text, status, created_at, done_at, done_wake) VALUES (1, ?, ?, ?, ?, ?)')
    step.run('read a tide table', 'done', T0 - 115 * MIN_, T0 - 112 * MIN_, 2)
    step.run('find the moon column', 'done', T0 - 115 * MIN_, T0 - 111 * MIN_, 2)
    step.run('an old idea', 'dropped', T0 - 115 * MIN_, null, null)
    step.run('draw a tide clock', 'pending', T0 - 115 * MIN_, null, null)
    db.close()
    const cookie = await login(w)
    const t = await (await get(w, '/api/today', cookie)).json() as any
    const g = t.projects.find((p: any) => p.text === 'Understand the tides')
    assert.deepEqual(g.progress, { done: 2, total: 3 })
    assert.equal(g.lastStepDoneAt, T0 - 111 * MIN_)
    assert.deepEqual(g.steps.map((s: any) => [s.text, s.status, s.doneWake]), [
      ['read a tide table', 'done', 2], ['find the moon column', 'done', 2], ['an old idea', 'dropped', null], ['draw a tide clock', 'pending', null],
    ])
    assert.equal(g.createdAt, T0 - 115 * MIN_)
    const n = await (await get(w, '/api/now', cookie)).json() as any
    assert.deepEqual(n.goals.find((p: any) => p.id === g.id).progress, { done: 2, total: 3 })
  } finally { await w.close() }
})

test('a brain from before steps gives goals no steps', async () => {
  const w = await makeWorld()
  try {
    const db = w.brain(); db.exec('DROP TABLE goal_steps'); db.close()
    const cookie = await login(w)
    const t = await (await get(w, '/api/today', cookie)).json() as any
    assert.deepEqual(t.projects[0].steps, [])
    assert.deepEqual(t.projects[0].progress, { done: 0, total: 0 })
  } finally { await w.close() }
})

// ---- fields for the observatory's Now state and Story week ----

test('alerts carry a level and say which are security alerts', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const ev = (type: string, payload: unknown, source: 'creature' | 'keeper' = 'creature') => w.log.append({ at: w.now.t, wakeId: null, source, type, payload })
    ev('journal-tampered', { file: 'a.jsonl' }, 'keeper')
    ev('decision', { decision: 'cant-think', reason: '' })
    const n = await (await get(w, '/api/now', cookie)).json() as any
    const by = Object.fromEntries(n.alerts.map((a: any) => [a.kind, a]))
    assert.equal(by.tampered.level, 'danger'); assert.equal(by.tampered.security, true)
    assert.equal(by.login.level, 'warn'); assert.equal(by.login.security, false)
  } finally { await w.close() }
})

test('pause says when it began and whether the owner asked for it; none while running', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const now = async () => await (await get(w, '/api/now', cookie)).json() as any
    const ev = (type: string) => w.log.append({ at: w.now.t, wakeId: null, source: 'creature', type, payload: {} })
    assert.equal((await now()).pause, null)
    await post(w, '/api/command', { do: 'pause' }, { cookie }); ev('paused')
    const at = w.now.t
    w.now.t += 5 * MIN_; ev('paused') // a repeat does not move the start
    assert.deepEqual((await now()).pause, { at, byOwner: true })
    await post(w, '/api/command', { do: 'resume' }, { cookie }); ev('resumed')
    assert.equal((await now()).pause, null)
    ev('paused') // paused by something else, such as the guard
    assert.deepEqual((await now()).pause, { at: w.now.t, byOwner: false })
  } finally { await w.close() }
})

test('a pause ends with what the creature does next, also when its program was started again and never said resumed', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const now = async () => await (await get(w, '/api/now', cookie)).json() as any
    const undone = async () => (await now()).alerts.some((a: any) => a.kind === 'pause-undone')
    const ev = (type: string, payload: unknown = {}) => { w.now.t += 1000; w.log.append({ at: w.now.t, wakeId: null, source: 'creature', type, payload }) }
    const start = () => ev('engine-start', { version: 'x', cause: 'other' })
    // an update: paused, started again, and the pause was gone before its first look
    ev('paused'); start()
    ev('decision', { decision: 'asleep', reason: '' })
    assert.deepEqual([(await now()).paused, (await now()).pause, await undone()], [false, null, false])
    ev('paused'); start()
    ev('wake-start', { reason: 'alarm', model: 'sonnet' }) // a wake and a long sleep both begin with it
    assert.deepEqual([(await now()).paused, await undone()], [false, false])

    // the owner's own pause stays over a restart, with the time it began
    await post(w, '/api/command', { do: 'pause' }, { cookie }); ev('paused')
    const at = w.now.t
    ev('decision', { decision: 'paused', reason: '' })
    start(); ev('paused'); ev('decision', { decision: 'paused', reason: '' })
    assert.deepEqual((await now()).pause, { at, byOwner: true })
    // resumed by the owner while the program was down: no alert, and the next pause by something else is not the owner's
    start()
    await post(w, '/api/command', { do: 'resume' }, { cookie })
    ev('decision', { decision: 'asleep', reason: '' })
    assert.deepEqual([(await now()).pause, await undone()], [null, false])
    ev('paused')
    assert.equal((await now()).pause.byOwner, false)
    ev('resumed')
    assert.equal(await undone(), false)

    // the owner's pause of a life that was then ended says nothing of the next life
    await post(w, '/api/command', { do: 'pause' }, { cookie }); ev('paused')
    w.log.append({ at: w.now.t, wakeId: null, source: 'keeper', type: 'owner-command', payload: { do: 'creature-end', ok: true } })
    start(); ev('wake-start', { reason: 'birth', model: 'sonnet' })
    assert.deepEqual([(await now()).pause, await undone()], [null, false])

    // the owner's pause taken away while the program was down, by no command of the owner: said, as before
    await post(w, '/api/command', { do: 'pause' }, { cookie }); ev('paused'); start()
    ev('decision', { decision: 'asleep', reason: '' })
    assert.deepEqual([(await now()).pause, await undone()], [null, true])

    // a resume with nothing paused, as the page once offered, does not hide the next pause that is undone
    await post(w, '/api/command', { do: 'resume' }, { cookie })
    await post(w, '/api/command', { do: 'pause' }, { cookie }); ev('paused'); ev('resumed')
    assert.equal(await undone(), true)
  } finally { await w.close() }
})

test('the page\'s files are sent packed, and not again while they are the same', async () => {
  const w = await makeWorld({ seed: false })
  try {
    const ask = (h: Record<string, string>) => fetch(w.base + '/base.css', { headers: h })
    const plain = await ask({ 'accept-encoding': 'identity' })
    const packed = await ask({ 'accept-encoding': 'gzip' })
    assert.deepEqual([plain.headers.get('content-encoding'), packed.headers.get('content-encoding')], [null, 'gzip'])
    assert.equal(await packed.text(), await plain.text())
    const etag = packed.headers.get('etag')!
    const again = await ask({ 'if-none-match': etag })
    assert.deepEqual([again.status, await again.text()], [304, ''])
    assert.equal((await ask({ 'if-none-match': '"other"' })).status, 200)
  } finally { await w.close() }
})

test('Now gives the first wake and the time zone; a new brain has no first wake', async () => {
  const w = await makeWorld()
  const e = await makeWorld({ seed: false })
  try {
    const n = await (await get(w, '/api/now', await login(w))).json() as any
    assert.equal(n.firstWakeAt, T0 - 300 * MIN_)
    assert.equal(typeof n.timeZone, 'string')
    assert.equal((await (await get(e, '/api/now', await login(e))).json() as any).firstWakeAt, null)
  } finally { await w.close(); await e.close() }
})

test('week lists the last seven days of wakes and sleeps, oldest first, and needs a session', async () => {
  const w = await makeWorld()
  try {
    assert.equal((await fetch(w.base + '/api/week')).status, 401)
    const cookie = await login(w)
    const db = w.brain()
    db.prepare("INSERT INTO wakes (id, reason, started_at, ended_at, status, model, cost_usd, note) VALUES (9, 'old', ?, ?, 'ok', 'sonnet', 0, 'too old')").run(T0 - 8 * DAY_MS, T0 - 8 * DAY_MS + MIN_)
    db.close()
    const r = await (await get(w, '/api/week', cookie)).json() as any
    assert.equal(r.brain, 'ok')
    assert.deepEqual(r.wakes.map((x: any) => x.id), [1, 2, 4, 3])
    assert.equal(r.wakes.find((x: any) => x.id === 4).kind, 'sleep')
    assert.deepEqual(Object.keys(r.wakes[0]).sort(), ['costUsd', 'endedAt', 'id', 'kind', 'note', 'pays', 'reason', 'startedAt', 'status', 'title', 'week'])
  } finally { await w.close() }
})

test('every observatory file is served without a session, under the strict CSP', async () => {
  const w = await makeWorld()
  try {
    for (const f of ['/', '/tokens.css', '/shell.css', '/app.js', '/routes.js', '/lib/view.js', '/pages/home.js', '/pages/home.css']) {
      const r = await fetch(w.base + f)
      assert.equal(r.status, 200, f)
      assert.match(r.headers.get('content-security-policy')!, /default-src 'self'; img-src 'self'; media-src 'self' blob:; style-src 'self'; script-src 'self'/)
      assert.equal(/^\d+\.\d+\.\d+$/.test(r.headers.get('x-evoflock-version') ?? ''), f === '/', 'the desktop app asks the first page which version the house is')
      assert.match(r.headers.get('content-type')!, f.endsWith('.css') ? /text\/css/ : f.endsWith('.js') ? /javascript/ : /text\/html/)
    }
  } finally { await w.close() }
})

test('the same text from the same session within 10 s is sent once and returns the first id', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const other = await login(w)
    let n = 0
    w.onSend.fn = (c: any) => { if (c.do === 'message') w.reply.next = { ok: true, id: `m${++n}` } }
    const send = async (text: string, ck = cookie) => (await (await post(w, '/api/command', { do: 'message', text }, { cookie: ck })).json()) as any
    assert.equal((await send('there is no speaker')).id, 'm1')
    w.now.t += 9_000
    assert.deepEqual(await send('there is no speaker'), { ok: true, id: 'm1' })
    assert.equal((await send('there is no speaker', other)).id, 'm2', 'another session is another sender')
    assert.equal((await send('something else')).id, 'm3')
    w.now.t += 11_000
    assert.equal((await send('something else')).id, 'm4', 'after 10 s the same text is a new message')
    w.now.t += 11_000
    const both = await Promise.all([send('twice at once'), send('twice at once')])
    assert.deepEqual(both.map((b) => b.id), ['m5', 'm5'], 'a double click in flight is one message')
    assert.equal(w.sent.filter((c: any) => c.do === 'message').length, 5)
  } finally { await w.close() }
})

test('without keeper data /api/now has no life-cycle fields, so the page keeps showing its one creature', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const n = await (await fetch(w.base + '/api/now', { headers: { cookie } })).json() as Record<string, unknown>
    for (const k of ['setupDone', 'creature', 'birth']) assert.equal(k in n, false, k)
  } finally { await w.close() }
})

test('now tells what the engine itself says it thinks with, once it says so', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const thinks = async () => ((await (await get(w, '/api/now', cookie)).json()) as any).thinks
    assert.equal(await thinks(), null)
    const put = (v: string) => w.brain().prepare("INSERT OR REPLACE INTO state(key, value) VALUES ('mind', ?)").run(v)
    for (const [kept, says] of [['', 'claude'], ['{"via":"claude","name":"Claude Opus"}', 'claude'], ['{"via":"relay","name":"qwen3:8b"}', 'other'], ['nonsense', 'claude']] as const) { put(kept); assert.equal(await thinks(), says, kept) }
  } finally { await w.close() }
})

test('now tells how long it was awake today: wakes and sleeps since local midnight, the running one included', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const awake = async () => ((await (await get(w, '/api/now', cookie)).json()) as any).energy.awakeTodayMs / MIN_
    // T0 is 23:00 in Berlin: three wakes of 10, 12 and 5 minutes, and a sleep of 10
    assert.equal(await awake(), 37)
    const db = w.brain()
    const midnight = T0 - 23 * 60 * MIN_
    const add = db.prepare("INSERT INTO wakes (reason, started_at, ended_at, status) VALUES ('x', ?, ?, 'ok')")
    add.run(midnight - 30 * MIN_, midnight + 7 * MIN_)
    add.run(midnight - 90 * MIN_, midnight - 60 * MIN_)
    assert.equal(await awake(), 44, 'only the part after midnight counts')
    add.run(T0 - 3 * MIN_, null)
    assert.equal(await awake(), 47)
    db.close()
    w.now.t = T0 + 61 * MIN_
    assert.equal(await awake(), 1, 'a new day starts from nothing')
  } finally { await w.close() }
})

test('its awake time today starts at midnight where the creature is, also when the web app runs in another zone', async () => {
  let at = ''
  const w = await makeWorld({ web: (dir) => { at = dir; return { timeZone: 'UTC', creatureData: dir } } })
  try {
    const cookie = await login(w)
    const awake = async () => ((await (await get(w, '/api/now', cookie)).json()) as any).energy.awakeTodayMs / MIN_
    w.now.t = T0 + 61 * MIN_ // 00:01 in Berlin, 23:01 in UTC
    const db = w.brain()
    db.prepare("INSERT INTO wakes (reason, started_at, ended_at, status) VALUES ('x', ?, NULL, 'running')").run(T0 + 58 * MIN_)
    db.close()
    assert.equal(await awake(), 40, 'without a zone of its own: that of the machine')
    writeFileSync(join(at, 'config.json'), JSON.stringify({ timeZone: 'Europe/Berlin' }))
    assert.equal(await awake(), 1)
    writeFileSync(join(at, 'config.json'), JSON.stringify({ timeZone: 'nowhere' }))
    assert.equal(await awake(), 40)
    mkdirSync(join(at, 'control'))
    writeFileSync(join(at, 'control', 'limits.json'), JSON.stringify({ timeZone: 'Europe/Berlin' }))
    assert.equal(await awake(), 1, 'the later layer counts, as for the engine')
  } finally { await w.close() }
})

test('a wake that failed tells why in our own words, never what the machine said', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const db = w.brain()
    const add = db.prepare("INSERT INTO wakes (id, reason, started_at, ended_at, status) VALUES (?, 'x', ?, ?, ?)")
    const secret = 'http://192.168.1.20:11434 SENTINEL'
    const cases = [
      ['error', { reason: 'error', detail: `502: {"error":{"message":"your model cannot be reached right now ${secret}"}}` }, 'its model could not be reached'],
      ['error', { reason: 'error', detail: `502: your model answered with something that is not an answer ${secret}` }, 'what answers at its model’s address is no model server'],
      ['error', { reason: 'auth', detail: `401: your model did not accept this call ${secret}` }, 'its model did not accept the key'],
      ['error', { reason: 'auth', detail: `API Error: 401 OAuth token has expired ${secret}` }, 'its login was not accepted'],
      ['limit', { reason: 'limit', detail: `429 ${secret}` }, 'the limit of its model was reached'],
      // what our own side says is no word about the key, or about a limit of the model
      ['error', { reason: 'auth', detail: '403: {"error":{"message":"this is not the model you think with"}}' }, 'its model was changed while it was awake'],
      ['error', { reason: 'auth', detail: '401: {"error":{"message":"this needs your token"}}' }, 'its access to the model had ended'],
      ['limit', { reason: 'limit', detail: '429: {"error":{"message":"you have too many calls open at once: up to 4"}}' }, 'it asked its model too many things at once'],
      ['error', { reason: 'error', detail: `404: model not found ${secret}` }, 'the server does not have its model'],
      ['error', { reason: 'error', detail: secret }, undefined],
      ['ok', { reason: 'done' }, undefined],
    ] as const
    cases.forEach(([status, end], i) => {
      const id = 10 + i, at = T0 - (100 - i) * MIN_
      add.run(id, at, at + 30_000, status)
      w.log.append({ at: at - DAY_MS, wakeId: id, source: 'creature', type: 'model-end', payload: { type: 'end', reason: 'limit', costUsd: 0 } }) // an earlier life's
      w.log.append({ at: at + 20_000, wakeId: id, source: 'creature', type: 'model-end', payload: { type: 'end', costUsd: 0, ...end } })
    })
    db.close()
    for (const path of ['/api/week', '/api/wakes']) {
      const text = await (await get(w, path, cookie)).text()
      assert.doesNotMatch(text, /SENTINEL|192\.168/)
      const { wakes } = JSON.parse(text)
      cases.forEach(([, , why], i) => assert.equal(wakes.find((x: any) => x.id === 10 + i).why, why, `${path} ${i}`))
    }
    // the alert says the same
    const alert = async () => ((await (await get(w, '/api/now', cookie)).json()) as any).alerts[0]?.text
    const end = (payload: object, wakeId = 40) => {
      w.log.append({ at: w.now.t, wakeId, source: 'creature', type: 'model-end', payload })
      w.log.append({ at: w.now.t, wakeId, source: 'creature', type: 'wake-end', payload: { status: 'error', kind: 'wake' } })
    }
    end({ reason: 'error', detail: `502: your model cannot be reached right now ${secret}` })
    assert.equal(await alert(), 'Its last wake ended early: its model could not be reached.')
    end({ reason: 'error', detail: secret }, 41)
    assert.equal(await alert(), 'A wake ended in error. It may not be able to log in.')
    // after a refused key the next look says only that it cannot think: the reason stays
    end({ reason: 'auth', detail: '401: your model did not accept this call' }, 42)
    w.log.append({ at: w.now.t, wakeId: null, source: 'creature', type: 'decision', payload: { decision: 'cant-think' } })
    assert.equal(await alert(), 'It cannot think: its model did not accept the key.')
    end({ reason: 'error', detail: secret }, 43)
    // a model that is not Claude has no login
    const mind = (via: string) => { const d = w.brain(); d.prepare("INSERT INTO state (key, value) VALUES ('mind', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify({ via })); d.close() }
    mind('relay')
    assert.equal(await alert(), 'A wake ended in error.')
    w.log.append({ at: w.now.t, wakeId: null, source: 'creature', type: 'decision', payload: { decision: 'cant-think' } })
    assert.equal(await alert(), 'It cannot think: its model turned it away.')
    mind('claude')
    assert.equal(await alert(), 'It cannot think: a login or authentication failure.')
    // it thinks again, called by words that only look like it: that is no login failure
    w.log.append({ at: w.now.t, wakeId: null, source: 'creature', type: 'decision', payload: { decision: 'awake', reason: 'your ears heard: "who is the author of this book?"' } })
    assert.equal(await alert(), undefined)
    w.log.append({ at: w.now.t, wakeId: null, source: 'creature', type: 'decision', payload: { decision: 'waiting', reason: 'your ears heard: "the author": quota' } })
    assert.equal(await alert(), undefined)
  } finally { await w.close() }
})

test('the desktop app’s own key opens the house, also one without a password; another key doesn’t', async () => {
  const w = await makeWorld({ web: () => ({ appKeyHash: hashPassword('the key of the app') }) })
  try {
    assert.equal((await post(w, '/login', { password: 'the key of the app' })).status, 200)
    assert.equal((await post(w, '/login', { password: PASSWORD })).status, 200)
    assert.equal((await post(w, '/login', { password: 'the key' })).status, 401)
  } finally { await w.close() }
})
