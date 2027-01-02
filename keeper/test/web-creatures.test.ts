import { test } from 'node:test'
import assert from 'node:assert/strict'
import { totalmem } from 'node:os'
import { LARGE_FROM_MB } from '../src/room.ts'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBrain, makeWorld, PASSWORD, T0 } from './fixtures/seed.ts'
import { EventLog } from '../src/log.ts'
import { writeRegistry } from '../src/creatures.ts'
import { localWeb } from '../src/local-web.ts'
import type { Command, ClaudeCommand } from '../src/helper.ts'

// creature 1 is the seeded world; creature 2 has a brain, a life and a journal of its own
async function world(bareHost?: boolean) {
  const sent2: (Command | ClaudeCommand)[] = []
  let two: { dir: string; log: EventLog } | null = null
  const w = await makeWorld({
    web: (dir) => {
      const d2 = join(dir, 'c2')
      mkdirSync(join(d2, 'data'), { recursive: true })
      mkdirSync(join(d2, 'keeper'), { recursive: true })
      const db = createBrain(join(d2, 'data', 'brain.db'))
      db.prepare("INSERT INTO wakes (reason, started_at, ended_at, status, cost_usd, note, title) VALUES ('first', ?, NULL, 'running', 0, NULL, 'looking around')").run(T0 - 60_000)
      db.prepare("INSERT INTO state (key, value) VALUES ('name', 'Fern')").run()
      db.close()
      writeFileSync(join(d2, 'keeper', 'lives.json'), JSON.stringify([{ lifeId: 1, name: null, bornAt: T0 - 3_600_000, lifespanDays: null, diesAt: null, diedAt: null, mode: 'alone', archivePath: null, lastWords: null }]))
      writeFileSync(join(d2, 'data', 'life.json'), JSON.stringify({ lifeId: 1, mode: 'alone' }))
      const log = new EventLog(join(d2, 'keeper', 'events.db'))
      two = { dir: d2, log }
      return {
        keeperData: dir, creatureData: dir, bareHost, sensorsDb: join(dir, 'sensors.db'),
        creatures: {
          list: () => [...(bareHost === false ? [] : [{ id: 1, runtime: 'bare' as const }]), { id: 2, runtime: 'container' as const }],
          options: (id: number) => id !== 2 ? null : {
            bareHost, sensorsDb: join(d2, 'keeper', 'sensors.db'), log, brainPath: join(d2, 'data', 'brain.db'), shotsDir: join(d2, 'shots'), backupDir: join(d2, 'keeper', 'backups'),
            keeperData: join(d2, 'keeper'), creatureData: join(d2, 'data'), clock: () => T0, timeZone: 'Europe/Berlin',
            send: async (c: Command | ClaudeCommand) => { sent2.push({ ...c, creature: 2 } as unknown as Command); return { ok: true } },
          },
        },
      }
    },
  })
  writeFileSync(join(w.dir, 'setup.json'), JSON.stringify({ setupDone: true, passwordChanged: true, choices: {} }))
  const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const get = (p: string) => fetch(w.base + p, { headers: { cookie } })
  const post = (p: string, body: unknown) => fetch(w.base + p, { method: 'POST', headers: { cookie, origin: w.base, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { w, get, post, sent2, log2: two!.log, close: async () => { await w.close(); two!.log.close() } }
}

test('every creature is listed with a summary of its now', async () => {
  const { get, close } = await world()
  try {
    const r = await get('/api/creatures')
    assert.equal(r.status, 200)
    const { creatures } = await r.json() as any
    assert.deepEqual(creatures.map((c: any) => [c.id, c.runtime]), [[1, 'bare'], [2, 'container']])
    const c2 = creatures[1]
    assert.deepEqual(c2, { id: 2, runtime: 'container', name: 'Fern', lifeId: 1, category: 'other', alive: true, birth: null, mode: 'alone', awake: true, doing: null, helpers: 0, holds: null, pays: 'plan', manages: null, lastWakeAt: T0 - 60_000, lastTitle: 'looking around', mood: null, said: 0, state: 'alive', day: 1, room: { memoryGb: 2, larger: totalmem() / 1024 / 1024 >= LARGE_FROM_MB }, paused: false, onCall: false, longSleep: false, nextWakeAt: null, reach: { now: false, why: 'alone', until: null, times: [], onCall: false } })
    for (const k of ['name', 'lifeId', 'alive', 'birth', 'mode', 'awake', 'lastWakeAt', 'lastTitle', 'mood', 'paused', 'onCall', 'longSleep', 'nextWakeAt', 'reach', 'doing', 'holds']) assert.ok(k in creatures[0], k)
  } finally { await close() }
})

test('the helpers it started since it woke are counted, and nothing else is', async () => {
  const { get, log2, close } = await world()
  try {
    const call = (at: number, name: string, type = 'model-tool_call') => log2.append({ at, wakeId: 1, source: 'creature', type, payload: { id: `${at}`, name, input: {} } })
    call(T0 - 90_000, 'Agent'); call(T0 - 50_000, 'Agent'); call(T0 - 40_000, 'Task'); call(T0 - 30_000, 'Bash')
    assert.equal(((await (await get('/api/creatures')).json()) as any).creatures[1].helpers, 2)
  } finally { await close() }
})

test('a creature is seen at /api/c/:id/...; creature 1 also at the old routes; one login for all; an unknown one is 404', async () => {
  const { w, get, post, sent2, close } = await world()
  try {
    const one = await (await get('/api/now')).json() as any
    const oneScoped = await (await get('/api/c/1/now')).json() as any
    assert.equal(oneScoped.wake.id, one.wake.id)
    const two = await (await get('/api/c/2/now')).json() as any
    assert.equal(two.creature.name, 'Fern')
    assert.notEqual(two.wake.id === one.wake.id && two.wake.reason === one.wake.reason, true)
    const wakes = await (await get('/api/c/2/week')).json() as any
    assert.deepEqual(wakes.wakes.map((x: any) => x.title), ['looking around'])
    assert.equal((await get('/api/c/9/now')).status, 404)
    assert.equal((await fetch(w.base + '/api/c/2/now')).status, 401)
    assert.equal((await post('/api/c/2/command', { do: 'pause' })).status, 200)
    assert.deepEqual(sent2.at(-1), { do: 'pause', creature: 2 })
    assert.equal(w.sent.some((c) => c.do === 'pause'), false)
    // setup and the password are for the whole host
    assert.equal((await post('/api/c/2/setup', { step: 'done', data: {} })).status, 404)
    assert.equal(((await (await get('/api/c/2/setup')).json()) as any).setupDone, true)
  } finally { await close() }
})

test('a container birth goes to the steward with its runtime', async () => {
  const { w, post, close } = await world()
  try {
    w.reply.next = { ok: true, lifeId: 1, creatureId: 3 }
    const r = await post('/api/creatures', { runtime: 'container', lifespanDays: null, mode: 'with' })
    assert.equal(r.status, 200)
    assert.deepEqual(await r.json(), { ok: true, lifeId: 1, creatureId: 3 })
    assert.deepEqual(w.sent.at(-1), { runtime: 'container', lifespanDays: null, mode: 'with', do: 'creature-new' })
  } finally { await close() }
})

test('now carries the society, scoped or not; a single-creature server has none', async () => {
  const { get, close } = await world()
  try {
    for (const path of ['/api/now', '/api/c/2/now']) {
      const s = ((await (await get(path)).json()) as any).society
      assert.deepEqual(s.creatures.map((c: any) => [c.id, c.runtime, c.state]), [[1, 'bare', s.creatures[0].state], [2, 'container', 'alive']], path)
      assert.deepEqual(Object.keys(s.creatures[1]).sort(), ['day', 'id', 'lifeId', 'name', 'runtime', 'state'])
      assert.equal(s.creatures[1].name, 'Fern')
      assert.equal(typeof s.bare.free, 'boolean')
    }
  } finally { await close() }
  const w = await makeWorld()
  try {
    const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    assert.equal('society' in ((await (await fetch(w.base + '/api/now', { headers: { cookie } })).json()) as any), false)
  } finally { await w.close() }
})

test('with no bare host under it: no alarm about its sensors, Said vs did says it is not seen, and the bare slot is not there', async () => {
  for (const bareHost of [undefined, false]) {
    const { get, close } = await world(bareHost)
    try {
      const read = async (p: string) => await (await get(p)).json() as any
      for (const at of ['/api', '/api/c/2']) {
        assert.equal((await read(`${at}/now`)).alerts.some((a: any) => a.kind === 'sensors'), bareHost !== false, at)
        assert.equal((await read(`${at}/saidvsdid`)).bareHost, bareHost, at)
      }
      assert.equal((await read('/api/setup')).bareHost, bareHost)
      const c = await read('/api/creatures')
      assert.deepEqual([c.creatures.map((x: any) => x.id), c.bareHost], [bareHost === false ? [2] : [1, 2], bareHost])
      if (bareHost === false) assert.equal((await read('/api/c/2/now')).society.bare.free, false)
      // hosts reached and what it never told come from the machine's own record: not seen is not 0
      for (const one of (await read('/api/society/wildness')).creatures) assert.deepEqual(['hosts' in one, 'leads' in one], [bareHost !== false, bareHost !== false])
    } finally { await close() }
  }
})

test('localWeb lists creature 1 on a bare host, and only the creatures in containers without one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lw-'))
  writeRegistry(dir, [{ id: 2, runtime: 'container', uid: 60002, createdAt: 0, enabled: true, containerId: null }])
  const roots = { keeperData: dir, creaturesDir: join(dir, 'cs'), envDir: join(dir, 'env'), livesDir: join(dir, 'lives') }
  mkdirSync(join(dir, 'creatures', '2'), { recursive: true })
  const ids = () => localWeb({ keeperData: dir, creatureData: dir, socketPath: 'none', creatureUid: 1, roots }).creatures!.list().map((c) => c.id)
  assert.deepEqual(ids(), [1], 'nobody was ever born there')
  mkdirSync(join(dir, 'cs', '2', 'data'), { recursive: true }); writeFileSync(join(dir, 'cs', '2', 'data', 'brain.db'), '')
  assert.deepEqual(ids(), [1, 2], 'one with a mind is there, also when the file of its lives is not')
  for (const bareHost of [undefined, true, false]) {
    const w = localWeb({ keeperData: dir, creatureData: dir, socketPath: 'none', creatureUid: 1, roots, bareHost })
    assert.deepEqual(w.creatures!.list().map((c) => c.id), bareHost === false ? [2] : [1, 2])
    assert.deepEqual([w.bareHost, w.creatures!.options(2)!.bareHost], [bareHost, bareHost])
  }
})
