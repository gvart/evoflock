import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { makeWorld, createBrain, PASSWORD, T0, type World } from './fixtures/seed.ts'
import { hashPassword, openBrain } from '../src/web.ts'

const post = (w: World, path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(w.base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })

async function login(w: World): Promise<string> {
  const r = await post(w, '/login', { password: PASSWORD })
  assert.equal(r.status, 200)
  return r.headers.get('set-cookie')!.split(';')[0]
}
const get = (w: World, path: string, cookie: string) => fetch(w.base + path, { headers: { cookie } })

test('every route except login returns 401 without a session', async () => {
  const w = await makeWorld()
  try {
    for (const p of ['/api/now', '/api/wakes', '/api/wakes/1', '/api/live', '/api/shot/latest', '/api/messages', '/api/backups']) {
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
    assert.equal(n.energy.ownCostUsd, 1.84)
    assert.equal(n.wake.id, 3)
    assert.equal(n.nextWakeAt, T0 + 80 * 60_000)
    assert.equal(n.activity.lifecycle.type, 'wake-end')
    assert.equal(n.activity.decision.decision, 'asleep')
    assert.equal(n.activity.tool.name, 'mcp__self__say')
    assert.deepEqual(n.alerts, [])
    const shot = await get(w, '/api/shot/latest', cookie)
    assert.equal(shot.headers.get('content-type'), 'image/png')
    assert.equal((await shot.arrayBuffer()).byteLength > 100, true)
    assert.equal(n.shot.at, T0 - 120_000)
  } finally { await w.close() }
})

test('now still answers when brain.db is missing or locked', async () => {
  const missing = await makeWorld({ brain: false })
  try {
    const cookie = await login(missing)
    const r = await get(missing, '/api/now', cookie)
    assert.equal(r.status, 200)
    const n = await r.json() as any
    assert.equal(n.brain, 'unavailable'); assert.equal(n.mood, null)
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
    assert.deepEqual(list.wakes.map((x: any) => x.id), [3, 2, 1])
    assert.deepEqual(list.wakes[1].actions, ['mcp__self__remember'])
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
    w.now.t += 31_000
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
    assert.equal((db.prepare('SELECT count(*) AS n FROM wakes').get() as any).n, 3)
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
