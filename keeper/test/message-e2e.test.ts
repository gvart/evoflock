// A message with a link, from the page to the prompt: the real web API, the real steward and helper (the container
// runtime faked) and the real engine with a fake model, for creature 1 and for one in a container.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { pathsOf } from '../src/creatures.ts'
import * as helper from '../src/helper.ts'
import { localWeb } from '../src/local-web.ts'
import { writeSetup } from '../src/setup.ts'
import { makeSteward } from '../src/steward.ts'
import { hashPassword, startWeb } from '../src/web.ts'
import { containerWorld } from './fixtures/container.ts'
import { lifeWorld } from './fixtures/life.ts'

// the engine is its own package: loaded by path, so its types stay its own
const engine = (f: string) => import(join(import.meta.dirname, '..', '..', 'engine', 'src', f))
const TEXT = 'Watch this, it is about the sea:\nhttps://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL_a-b&t=42s#at=1 and https://youtu.be/dQw4w9WgXcQ?si=x%20y “tell me” 🌊'

/** Wakes whoever lives in `dataDir` until it has taken what is in its inbox; returns what it was told, wake by wake. */
async function wake(dataDir: string, homeDir: string, at: number): Promise<string[]> {
  const inbox = join(dataDir, 'control', 'inbox')
  // the engine takes a message once its file has settled, by the clock of this test
  for (const f of readdirSync(inbox)) utimesSync(join(inbox, f), new Date(at - 5000), new Date(at - 5000))
  const [{ fakeClock }, { loadConfig }, { openBrainDb }, { openJournal }, { Brain }, { fakeAdapter }, { Life }] =
    await Promise.all(['clock.ts', 'config.ts', 'db.ts', 'journal.ts', 'brain.ts', 'adapter/fake.ts', 'life.ts'].map(engine))
  const clock = fakeClock(at), journal = openJournal(dataDir, clock), db = openBrainDb(dataDir, clock)
  const brain = new Brain(db, clock, journal)
  const prompts: string[] = []
  const step = (req: any) => {
    prompts.push(req.prompt)
    brain.rest(req.wakeId, { note: 'rested', nextWakeAt: clock.now() + 3_600_000, deepNext: false })
    return [{ type: 'text', text: 'ok' }]
  }
  const life = new Life({ brain, adapter: fakeAdapter([step, step, step]), config: () => ({ ...loadConfig(dataDir, {}), homeDir, timeZone: 'UTC' }), clock, journal, body: { memoryMb: 4096, diskFreeMb: 20_000, cpus: 4, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null }, onState: () => {} })
  await life.tick(); await life.settled()
  db.close()
  return prompts
}

test('a message with a video link comes whole from the page to the prompt, for creature 1 and for one in a container', async () => {
  const c = containerWorld()
  const { e, now } = lifeWorld()
  const { keeperData } = c.roots
  writeSetup(keeperData, { setupDone: true, passwordChanged: true, choices: {} })
  const one: helper.HelperEnv = { dataDir: e.dataDir, backupDir: e.backupDir, creatureHome: e.creatureHome, service: () => {}, isEnabled: () => true, clock: e.clock, owner: e.owner, life: { keeperData, livesDir: e.livesDir, ops: e.ops } }
  const steward = makeSteward({ roots: c.roots, host: c.host, one, clock: e.clock, owner: () => e.owner })
  const web = await startWeb({ port: 0, host: '127.0.0.1', passwordHash: hashPassword('pw'), clock: e.clock,
    ...localWeb({ keeperData, creatureData: e.dataDir, socketPath: '/nonexistent', creatureUid: e.owner.uid, roots: c.roots, send: (cmd, creature) => steward.handle(creature === undefined ? cmd : { ...cmd, creature }) }) })
  try {
    const post = async (path: string, body: unknown, cookie = '') => fetch(`http://127.0.0.1:${web.port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) })
    const cookie = (await post('/login', { password: 'pw' })).headers.get('set-cookie')!.split(';')[0]!
    for (const runtime of ['bare', 'container']) {
      assert.equal((await steward.handle({ do: 'creature-new', runtime, lifespanDays: null, mode: 'with' })).ok, true)
      await helper.lastBirth
    }
    const p = pathsOf(c.roots, 2)
    for (const [api, dataDir, home] of [['/api/command', e.dataDir, e.creatureHome], ['/api/c/2/command', p.data, p.home]] as const) {
      // at its birth, and asleep in its later life: two ways to build a prompt
      for (const said of [TEXT, `Once more: ${TEXT}`]) {
        now.t += 60_000
        const r = await post(api, { do: 'message', text: said }, cookie)
        assert.equal(r.status, 200, await r.text())
        const prompts = await wake(dataDir, join(home, 'home'), now.t)
        assert.equal(prompts.length, 1)
        assert.ok(prompts[0]!.includes(said), `${api}: ${prompts[0]}`)
        assert.deepEqual(readdirSync(join(dataDir, 'control', 'inbox')), [], 'taken')
      }
      const shown = await (await fetch(`http://127.0.0.1:${web.port}${api.replace('command', 'messages')}`, { headers: { cookie } })).json() as { messages: { text: string; readAt: number | null }[] }
      assert.deepEqual(shown.messages.map((m) => [m.text, m.readAt !== null]), [[TEXT, true], [`Once more: ${TEXT}`, true]])
    }
  } finally { await web.close() }
})

test('a computer that is too busy to take a message: it is taken here at once, and brought in order, also after a restart', async () => {
  const c = containerWorld()
  const { e } = lifeWorld()
  const { keeperData } = c.roots
  writeSetup(keeperData, { setupDone: true, passwordChanged: true, choices: {} })
  const one: helper.HelperEnv = { dataDir: e.dataDir, backupDir: e.backupDir, creatureHome: e.creatureHome, service: () => {}, isEnabled: () => true, clock: e.clock, owner: e.owner, life: { keeperData, livesDir: e.livesDir, ops: e.ops } }
  const steward = makeSteward({ roots: c.roots, host: c.host, one, clock: e.clock, owner: () => e.owner })
  assert.equal((await steward.handle({ do: 'creature-new', runtime: 'bare', lifespanDays: null, mode: 'with' })).ok, true)
  await helper.lastBirth
  let how: 'busy' | 'silent' | 'no' | 'ok' = 'busy'
  const got: string[] = []
  const open = () => startWeb({ port: 0, host: '127.0.0.1', passwordHash: hashPassword('pw'), clock: e.clock,
    ...localWeb({ keeperData, creatureData: e.dataDir, socketPath: '/nonexistent', creatureUid: e.owner.uid, roots: c.roots, send: async (cmd: any, creature) => {
      if (cmd.do === 'message') {
        if (how === 'busy') return { ok: false, error: 'its computer is very busy', later: true }
        if (how === 'silent') return new Promise(() => {})
        if (how === 'no') return { ok: false, error: 'Talk is closed while it lives on its own' }
        got.push(cmd.text)
      }
      return steward.handle(creature === undefined ? cmd : { ...cmd, creature })
    } }) })
  let web = await open(), cookie = ''
  const call = async (path: string, body?: unknown) => { const r = await fetch(`http://127.0.0.1:${web.port}${path}`, { headers: { 'content-type': 'application/json', cookie }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) }); if (path === '/login') cookie = r.headers.get('set-cookie')!.split(';')[0]!; return { status: r.status, ...(await r.json().catch(() => ({})) as any) } }
  const words = async () => (await call(`/api/chat/rooms/${room}/messages`)).messages.map((m: any) => [m.text, m.sending ?? null])
  const until = async (fn: () => Promise<boolean>) => { for (let i = 0; i < 100 && !await fn(); i++) await new Promise((r) => setTimeout(r, 100)) }
  let room = 0
  try {
    await call('/login', { password: 'pw' })
    room = (await call('/api/chat')).rooms.find((r: any) => r.creature === 1).id
    const say = (text: string) => call(`/api/chat/rooms/${room}/messages`, { text })
    assert.equal((await say('first')).status, 200)
    how = 'silent'
    const from = Date.now()
    assert.equal((await say('second')).status, 200)
    assert.ok(Date.now() - from < 5000, 'the page does not wait for it')
    assert.deepEqual(await words(), [['first', 'waits'], ['second', 'waits']])
    await web.close()
    how = 'ok'; web = await open(); await call('/login', { password: 'pw' })
    await until(async () => (await words()).every((w: any) => w[1] === null))
    assert.deepEqual(got, ['first', 'second'])
    assert.deepEqual(await words(), [['first', null], ['second', null]])
    how = 'no'
    assert.equal((await say('third')).status, 409)
    assert.equal((await words()).length, 2, 'what is refused was not said')
  } finally { await web.close() }
})
