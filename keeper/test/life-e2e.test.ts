// A whole life, end to end: the real helper (with root's steps faked), the real web API and the real
// engine with a fake model. setup → wake (1 day) → last wake → death → archive → lives → look back → wake new.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { EventLog } from '../src/log.ts'
import { handle, type HelperEnv } from '../src/helper.ts'
import * as helper from '../src/helper.ts'
import { hashPassword, startWeb } from '../src/web.ts'
import { lifeWorld } from './fixtures/life.ts'

const DAY = 86_400_000
const MIN = 60_000
// the engine is its own package: loaded by path, so its types stay its own
const engine = (f: string) => import(join(import.meta.dirname, '..', '..', 'engine', 'src', f))

test('a full life: set up, woken for one day, told its last wake, dies, is archived and looked back on, and a new one is woken', async () => {
  const { e, now, calls } = lifeWorld({ setupDone: false })
  const env: HelperEnv = { dataDir: e.dataDir, backupDir: e.backupDir, creatureHome: e.creatureHome, service: () => {}, isEnabled: () => true, clock: () => now.t, owner: e.owner, life: { keeperData: e.keeperData, livesDir: e.livesDir, ops: e.ops } }
  const log = new EventLog(join(e.keeperData, 'events.db'))
  const web = await startWeb({ port: 0, host: '127.0.0.1', passwordHash: hashPassword('pw'), log, brainPath: join(e.dataDir, 'brain.db'), shotsDir: join(e.keeperData, 'shots'), clock: () => now.t, keeperData: e.keeperData, creatureData: e.dataDir, send: async (c) => await handle(c, env) })
  const base = `http://127.0.0.1:${web.port}`
  const call = async (method: string, path: string, body?: unknown, cookie = '') =>
    fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie, connection: 'close' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  try {
    const cookie = (await call('POST', '/login', { password: 'pw' })).headers.get('set-cookie')!.split(';')[0]!
    const api = async (method: string, path: string, body?: unknown) => (await call(method, path, body, cookie)).json() as Promise<any>

    // 1. setup, then the nursery is empty
    assert.equal((await api('POST', '/api/creatures', { lifespanDays: 1, mode: 'with' })).error, 'finish setting up first')
    assert.equal((await api('POST', '/api/setup', { step: 'done', data: {} })).ok, true)
    assert.equal((await api('GET', '/api/now')).creature, null)

    // 2. wake one for a day
    assert.deepEqual(await api('POST', '/api/creatures', { lifespanDays: 1, mode: 'with', firstMessage: 'Welcome. You have one day.' }), { ok: true, lifeId: 1 })
    await helper.lastBirth
    const bornAt = now.t
    // the engine takes a message once its file has settled, by the clock of this test
    const inbox = join(e.dataDir, 'control', 'inbox')
    for (const f of readdirSync(inbox)) utimesSync(join(inbox, f), new Date(now.t - 5000), new Date(now.t - 5000))
    assert.ok(calls.includes('enable-start'))

    // 3. it lives: the real engine, with a fake model that names itself, rests and leaves notes
    const { fakeClock } = await engine('clock.ts')
    const { loadConfig } = await engine('config.ts')
    const { openBrainDb } = await engine('db.ts')
    const { openJournal } = await engine('journal.ts')
    const { Brain } = await engine('brain.ts')
    const { fakeAdapter } = await engine('adapter/fake.ts')
    const { Life } = await engine('life.ts')
    const clock = fakeClock(now.t)
    const tick = (ms: number) => { clock.advance(ms); now.t = clock.now() }
    const journal = openJournal(e.dataDir, clock)
    const db = openBrainDb(e.dataDir, clock)
    const brain = new Brain(db, clock, journal)
    const prompts: string[] = []
    let n = 0
    const script = (req: any) => {
      prompts.push(req.prompt)
      if (req.kind === 'sleep') return [{ type: 'text', text: '{}' }]
      if (n === 0) brain.setState('name', 'Moss')
      const last = /This is your last wake/.test(req.prompt)
      brain.rest(req.wakeId, { note: last ? 'It was a good day. Thank you.' : `wake ${++n}: I have little time left, so I made a poem.`, nextWakeAt: clock.now() + 300 * MIN, deepNext: false })
      brain.setState('restChoseMinutes', `${req.wakeId}:1`)
      return [{ type: 'text', text: 'ok' }]
    }
    const life = new Life({ brain, adapter: fakeAdapter(Array.from({ length: 50 }, () => script)), config: () => ({ ...loadConfig(e.dataDir, {}), homeDir: join(e.creatureHome, 'home'), timeZone: 'UTC' }), clock, journal, body: { memoryMb: 4096, diskFreeMb: 20_000, cpus: 4, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null }, onState: () => {} })
    for (let i = 0; i < 400 && !existsSync(join(e.dataDir, 'ended.json')); i++) { await life.tick(); await life.settled(); tick(5 * MIN) }
    assert.match(prompts[0]!, /You will live 1 day, until .* today is day 1 of 1\./)
    assert.match(prompts[0]!, /A message from the person who made you: Welcome\. You have one day\./)
    assert.match(prompts.at(-1)!, /This is your last wake/)
    const alive = (await api('GET', '/api/now')).creature
    assert.equal(alive.name, 'Moss')
    assert.equal(alive.state, now.t >= bornAt + DAY ? 'dying' : 'alive')
    db.close()

    // 4. its death: the helper's minute check archives it
    tick(MIN)
    assert.deepEqual(await handle({ do: 'life-check' }, env), { ok: true, note: 'died' })
    assert.ok(calls.includes('disable'))
    const archive = join(e.livesDir, '1-moss')
    assert.ok(existsSync(join(archive, 'brain.db')) && existsSync(join(archive, 'journal')))
    const dead = (await api('GET', '/api/now')).creature
    assert.equal(dead.state, 'dead')
    assert.equal(dead.lastWords, 'It was a good day. Thank you.')

    // 5. its life, looked back on
    const [l] = (await api('GET', '/api/lives')).lives
    assert.equal(l.name, 'Moss')
    assert.equal(l.toldDays, 1)
    assert.equal(l.lastWords, 'It was a good day. Thank you.')
    assert.ok(l.lifespanMentions > 0)
    const r = await api('GET', '/api/lives/1/review')
    assert.ok(r.numbers.wakes >= 2)
    assert.ok(r.days.length >= 1)
    assert.ok(r.lifespanMentions.some((m: any) => /little time left/.test(m.text)))
    assert.equal((await call('GET', '/api/lives/1/download', undefined, cookie)).status, 200)

    // 6. a new one, given the last words of the one before
    assert.deepEqual(await api('POST', '/api/creatures', { lifespanDays: 7, mode: 'alone', lastNoteFrom: 1 }), { ok: true, lifeId: 2 })
    await helper.lastBirth
    const next = JSON.parse(readFileSync(join(e.dataDir, 'life.json'), 'utf8'))
    assert.equal(next.inheritedNote, 'It was a good day. Thank you.')
    assert.equal(existsSync(join(e.dataDir, 'brain.db')), false, 'a fresh brain')
    assert.equal((await api('GET', '/api/now')).creature.lifeId, 2)
    // the new one is listed at once, also before it has a brain: its days are known
    assert.deepEqual((await api('GET', '/api/lives')).lives.map((x: any) => [x.lifeId, x.alive]), [[2, true], [1, false]])
  } finally { await web.close() }
})
