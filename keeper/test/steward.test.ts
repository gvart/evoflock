import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { containerWorld } from './fixtures/container.ts'
import { badBrain, pauser } from './fixtures/brain.ts'
import { lifeWorld, T } from './fixtures/life.ts'
import { MAX_CREATURES, pathsOf, readRegistry, writeRegistry } from '../src/creatures.ts'
import { createServer } from 'node:http'
import { forgetAgent, pairAgent } from '../src/agent.ts'
import { Hosts } from '../src/pairing.ts'
import { makeSteward } from '../src/steward.ts'
import { writeSetup } from '../src/setup.ts'
import { readLives } from '../src/lives.ts'
import { ClaudeConnect } from '../src/claude-auth.ts'
import * as helper from '../src/helper.ts'

function world() {
  const c = containerWorld()
  const { e } = lifeWorld()
  writeSetup(c.roots.keeperData, { setupDone: true, passwordChanged: true, choices: {} })
  const one: helper.HelperEnv = { dataDir: e.dataDir, backupDir: e.backupDir, creatureHome: e.creatureHome, service: () => {}, isEnabled: () => true, clock: e.clock, owner: e.owner, life: { keeperData: e.keeperData, livesDir: e.livesDir, ops: e.ops } }
  const now = { t: T }
  const s = makeSteward({ roots: c.roots, host: c.host, one, clock: () => now.t, owner: () => e.owner })
  return { ...c, s, one, e, now }
}

/** Joins this world's computer to a house elsewhere, as install.sh --host-agent does. */
async function pairedHere(keeperData: string) {
  const hosts = new Hosts(mkdtempSync(join(tmpdir(), 'house-')), () => 1, { boardPort: 8443 })
  const door = createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => res.end(JSON.stringify(hosts.accept(JSON.parse(b))))) })
  await new Promise<void>((r) => door.listen(0, '127.0.0.1', r))
  try { await pairAgent(join(keeperData, 'agent'), { observatory: `http://127.0.0.1:${(door.address() as { port: number }).port}`, code: hosts.newCode().code, url: 'https://127.0.0.1:8444', name: 'attic' }) } finally { door.close() }
}

test('a command goes to the creature it names; without one, to creature 1; an unknown creature is refused', async () => {
  const w = world()
  const r = await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: 3, mode: 'with' })
  assert.deepEqual(r, { ok: true, lifeId: 1, creatureId: 2 })
  await helper.lastBirth
  const p = pathsOf(w.roots, 2)
  assert.equal((await w.s.handle({ do: 'pause', creature: 2 })).ok, true)
  assert.ok(existsSync(join(p.data, 'control', 'pause')))
  assert.ok(!existsSync(join(w.one.dataDir, 'control', 'pause')))
  assert.equal((await w.s.handle({ do: 'pause' })).ok, true)
  assert.ok(existsSync(join(w.one.dataDir, 'control', 'pause')))
  assert.deepEqual(await w.s.handle({ do: 'pause', creature: 9 }), { ok: false, error: 'no such creature' })
  assert.equal((await w.s.handle({ do: 'pause', creature: 'two' })).ok, false)
})

test('a container birth makes a new creature with its life, and starts it; a second one gets the next id', async () => {
  const w = world()
  await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'alone', firstMessage: 'Hello.' })
  await helper.lastBirth
  const p = pathsOf(w.roots, 2)
  const life = JSON.parse(readFileSync(join(p.data, 'life.json'), 'utf8'))
  assert.deepEqual([life.lifeId, life.mode], [1, 'alone'])
  assert.deepEqual(readLives(p.keeper).map((l) => l.lifeId), [1])
  assert.equal(readRegistry(w.roots.keeperData)[0]!.enabled, true)
  assert.ok(w.state.running.has('creature-2'))
  assert.ok(readdirSync(join(p.data, 'control', 'inbox')).some((f) => f.endsWith('-first.json')))
  const r = await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' })
  assert.equal(r.creatureId, 3)
  await helper.lastBirth
  assert.deepEqual(await w.s.handle({ do: 'creature-new', runtime: 'vm', lifespanDays: null, mode: 'with' }), { ok: false, error: 'runtime must be bare or container' })
})

test('a container creature is ended by name and archived into its own lives folder; its container is gone and stays gone', async () => {
  const w = world()
  await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' })
  await helper.lastBirth
  const p = pathsOf(w.roots, 2)
  mkdirSync(join(p.home, 'home'), { recursive: true })
  assert.deepEqual(await w.s.handle({ do: 'creature-end', confirmName: 'life 1', creature: 2 }), { ok: true, lifeId: 1 })
  assert.ok(existsSync(join(p.lives, readdirSync(p.lives)[0]!, 'life.json')))
  assert.equal(w.state.exists.has('creature-2'), false)
  assert.equal(readRegistry(w.roots.keeperData)[0]!.enabled, false)
  w.host.supervise()
  assert.equal(w.state.exists.has('creature-2'), false)
  assert.deepEqual(await w.s.handle({ do: 'creature-new', runtime: 'bare', lifespanDays: null, mode: 'with', creature: 2 }), { ok: false, error: 'creature 2 lives in a container' })
  // a new life in the same place
  assert.deepEqual(await w.s.handle({ do: 'creature-new', lifespanDays: null, mode: 'alone', creature: 2 }), { ok: true, lifeId: 2, creatureId: 2 })
  await helper.lastBirth
  assert.equal(w.state.running.has('creature-2'), true)
  assert.deepEqual(readLives(p.keeper).map((l) => [l.lifeId, l.diedAt === null]), [[1, false], [2, true]])
})

test('life checks run for every creature', async () => {
  const w = world()
  await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: 1, mode: 'with' })
  await helper.lastBirth
  w.now.t = T + 2 * 86_400_000
  const notes = await w.s.lifeCheckAll()
  assert.deepEqual(notes.map((n) => n.creature), [1, 2])
  assert.equal(notes[1]!.note, 'died')
})

test('a refused container birth leaves no creature behind', async () => {
  const w = world()
  writeSetup(w.roots.keeperData, { setupDone: false, passwordChanged: true, choices: {} })
  const r = await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' })
  assert.deepEqual(r, { ok: false, error: 'finish setting up first' })
  assert.deepEqual(readRegistry(w.roots.keeperData), [])
  assert.deepEqual(w.s.ids(), [1])
  // a computer that joined a house elsewhere was never set up by itself: that house did it
  await pairedHere(w.roots.keeperData)
  assert.deepEqual(await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' }), { ok: true, lifeId: 1, creatureId: 2 })
  await helper.lastBirth
  forgetAgent(join(w.roots.keeperData, 'agent'))
  assert.equal((await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' })).ok, false)
})

test("a container creature's birth cut off by a restart of the helper is marked failed, as creature 1's is", async () => {
  const w = world()
  await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' })
  await helper.lastBirth
  const p = pathsOf(w.roots, 2)
  writeFileSync(join(p.keeper, 'birth.json'), JSON.stringify({ state: 'preparing', lifeId: 2 }))
  w.s.abandonBirths()
  assert.equal(JSON.parse(readFileSync(join(p.keeper, 'birth.json'), 'utf8')).state, 'failed')
  // somebody lives there: only the failed birth is put aside
  assert.deepEqual(await w.s.handle({ do: 'birth-drop', creature: 2 }), { ok: true })
  assert.equal(existsSync(join(p.keeper, 'birth.json')), false); assert.deepEqual(readRegistry(w.roots.keeperData).map((c) => c.id), [2])
  assert.equal((await w.s.handle({ do: 'birth-drop', creature: 2 })).status, 409)
  // nobody ever did: its place goes too, and the next one may have it
  writeFileSync(join(p.keeper, 'lives.json'), '[]'); rmSync(join(p.data, 'life.json'), { force: true }); rmSync(join(p.data, 'brain.db'), { force: true })
  writeFileSync(join(p.keeper, 'birth.json'), JSON.stringify({ state: 'failed', lifeId: 1, error: 'x' }))
  assert.deepEqual(await w.s.handle({ do: 'birth-drop', creature: 2 }), { ok: true })
  assert.equal(existsSync(join(p.keeper, 'birth.json')), false); assert.equal(existsSync(p.engine), false)
  assert.equal((await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' })).creatureId, 3)
  await helper.lastBirth
})

const GENERAL = 'something failed on its machine; the log there has the details'
const quietly = async (fn: (said: string[]) => unknown) => {
  const said: string[] = []
  const log = mock.method(console, 'error', (...a: unknown[]) => { said.push(a.join(' ')) })
  try { await fn(said) } finally { log.mock.restore() }
}

test('a birth whose place cannot be made says so without a path; the log has it', () => quietly(async (said) => {
  const w = world()
  const born = { do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' }
  writeFileSync(w.roots.creaturesDir, 'a file in its place')
  assert.deepEqual(await w.s.handle(born), { ok: false, error: GENERAL })
  assert.match(said.join(), /ENOTDIR|EEXIST/)
  rmSync(w.roots.creaturesDir)
  writeRegistry(w.roots.keeperData, [{ id: MAX_CREATURES, runtime: 'container', uid: 5, createdAt: 1, enabled: false, containerId: null }])
  assert.equal((await w.s.handle(born)).error, 'no room for another creature', 'our own reason comes through')
}))

test('at a start, only a creature whose newest backup is a day old gets one, whoever the others are', async () => {
  const w = world(), DAY = 86_400_000
  await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' })
  await helper.lastBirth
  const p = pathsOf(w.roots, 2)
  const db = new DatabaseSync(join(p.data, 'brain.db')); db.exec('CREATE TABLE state (key TEXT)'); db.close()
  const all = () => readdirSync(join(p.keeper, 'backups')).filter((f) => f.startsWith('brain-'))
  // nobody lives in creature 1's place, as in a container: it has no backup, and that says nothing about creature 2
  await w.s.backupAll(DAY)
  assert.equal(all().length, 1)
  w.now.t += DAY
  await w.s.backupAll(DAY)
  assert.equal(all().length, 1)
  // one saved by hand is no night
  assert.equal((await w.s.handle({ do: 'version-save', creature: 2 })).ok, true)
  w.now.t += 60_000
  await w.s.backupAll(DAY)
  assert.equal(all().length, 3)
})

test('the daily backup: every creature with a brain; one nobody was born as is passed over in silence, a living one without a brain is named', async () => {
  const w = world()
  const said: string[] = []
  const log = mock.method(console, 'error', (...a: unknown[]) => { said.push(a.join(' ')) })
  try {
    await w.s.backupAll()
    assert.deepEqual(said, [])
    await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' })
    await helper.lastBirth
    await w.s.backupAll()
    assert.deepEqual(said, ['creature 2 has no brain: nothing to back up'])
    // who lives there is the keeper's to know: the creature can write its own life.json
    rmSync(join(pathsOf(w.roots, 2).data, 'life.json'))
    await w.s.backupAll()
    assert.equal(said.length, 2)
    said.length = 1
    const db = new DatabaseSync(join(pathsOf(w.roots, 2).data, 'brain.db'))
    db.exec('CREATE TABLE state (key TEXT)'); db.close()
    await w.s.backupAll()
    assert.equal(said.length, 1)
    assert.equal(readdirSync(join(pathsOf(w.roots, 2).keeper, 'backups')).filter((f) => f.startsWith('brain-')).length, 1)
    // a brain that is there and cannot be saved is still a failure
    rmSync(join(pathsOf(w.roots, 2).data, 'brain.db')); writeFileSync(join(pathsOf(w.roots, 2).data, 'brain.db'), 'not a brain')
    await w.s.backupAll()
    assert.match(said.at(-1)!, /^backup of creature 2 failed: /)
  } finally { log.mock.restore() }
  // asked for by hand, it still says why there is none
  assert.equal((await w.s.handle({ do: 'backup' })).ok, false)
})

test('a creature whose brain does not answer holds up only itself: a backup of it waits, and everyone else is served', () => quietly(async (said) => {
  const w = world()
  await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' })
  await helper.lastBirth
  const p = pathsOf(w.roots, 2)
  badBrain(p.data, 'a long brain'); badBrain(w.one.dataDir, 'a brain')
  const done = pauser('copy', join(p.data, 'brain.db'))
  try {
    let over = false
    const slow = w.s.handle({ do: 'backup', creature: 2 }).then((r) => { over = true; return r })
    const after = w.s.handle({ do: 'life-check', creature: 2 })
    assert.deepEqual(await w.s.handle({ do: 'backup' }), { ok: true })
    assert.deepEqual(await w.s.handle({ do: 'pause', creature: 2 }), { ok: true }, 'it can be paused meanwhile')
    assert.equal(over, false)
    assert.deepEqual(await slow, { ok: false, error: 'its brain did not answer in time' })
    assert.deepEqual(await after, { ok: true, note: 'alive' }, 'in its turn')
    assert.deepEqual(readdirSync(join(p.keeper, 'backups')), [])
  } finally { done() }
  assert.equal(said.length, 0, said.join())
}))

test('the name a creature chose last stays with its life, in a container or not: shown in Lives while it lives, and there after its end', () => quietly(async () => {
  const w = world()
  await w.s.handle({ do: 'creature-new', lifespanDays: null, mode: 'with' })
  await helper.lastBirth
  await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' })
  await helper.lastBirth
  const p = pathsOf(w.roots, 2)
  for (const [id, data, keeper] of [[1, w.one.dataDir, w.one.life!.keeperData], [2, p.data, p.keeper]] as const) {
    const brain = join(data, 'brain.db')
    const names = () => readLives(keeper).map((l) => l.name)
    const choose = (name: string) => { const db = new DatabaseSync(brain); db.prepare("INSERT OR REPLACE INTO state VALUES ('name', ?)").run(name); db.close() }
    await w.s.lifeCheckAll()
    assert.deepEqual(names(), [null], 'none chosen yet')
    badBrain(data, 'a brain')
    await w.s.lifeCheckAll()
    assert.deepEqual(names(), ['Moss'])
    choose('Fern')
    await w.s.lifeCheckAll()
    assert.deepEqual(names(), ['Fern'])
    if (id === 1) {
      // chosen after the last check, and its end is cut short once its brain is in the archive
      choose('Ivy')
      const lock = w.one.life!.ops.lockDown
      w.one.life!.ops.lockDown = () => { throw new Error('chown failed') }
      assert.equal((await w.s.handle({ do: 'creature-end', confirmName: 'Ivy' })).ok, false)
      w.one.life!.ops.lockDown = lock
      assert.equal((await w.s.handle({ do: 'life-check' })).note, 'died')
      assert.deepEqual(names(), ['Ivy'])
    } else {
      // a brain that no longer tells it
      rmSync(brain)
      await w.s.lifeCheckAll()
      assert.equal((await w.s.handle({ do: 'creature-end', creature: 2, confirmName: 'Fern' })).ok, true)
      assert.deepEqual(names(), ['Fern'])
    }
  }
}))

for (const how of ['by hand', 'by itself'] as const) test(`an end ${how} does not wait for a backup that never ends, nor for those behind it`, () => quietly(async () => {
  const w = world()
  await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: how === 'by hand' ? null : 1, mode: 'with' })
  await helper.lastBirth
  const p = pathsOf(w.roots, 2)
  badBrain(p.data, 'a long brain')
  const done = pauser('copy', join(p.data, 'brain.db'))
  try {
    const slow = [w.s.handle({ do: 'backup', creature: 2 }), w.s.handle({ do: 'backup', creature: 2 })]
    // the one that runs is paused by now
    await new Promise((r) => setTimeout(r, 1500))
    if (how === 'by itself') w.now.t += 2 * 86_400_000
    const from = Date.now()
    const end = how === 'by hand' ? w.s.handle({ do: 'creature-end', creature: 2, confirmName: 'Moss' }) : w.s.lifeCheckAll().then((all) => all.find((r) => r.creature === 2)!)
    slow.push(w.s.handle({ do: 'backup', creature: 2 }))
    assert.equal((await end).ok, true)
    assert.ok(Date.now() - from < 15_000, `${Date.now() - from} ms`)
    assert.notEqual(readLives(p.keeper)[0]!.diedAt, null)
    assert.equal(readLives(p.keeper)[0]!.lost, undefined)
    for (const r of await Promise.all(slow)) { assert.equal(r.ok, false); assert.match(r.error!, /its life is/) }
  } finally { done() }
}))

test('a brain that is written back for a long time holds up nobody else, and an end stops it', () => quietly(async () => {
  const w = world()
  for (const runtime of ['bare', 'container']) { await w.s.handle({ do: 'creature-new', runtime, lifespanDays: null, mode: 'with' }); await helper.lastBirth }
  badBrain(w.one.dataDir, 'a long brain')
  const brain = join(w.one.dataDir, 'brain.db')
  assert.equal((await w.s.handle({ do: 'backup' })).ok, true)
  const done = pauser('write', brain)
  try {
    const slow = w.s.handle({ do: 'restore', name: helper.listBackups(w.one.backupDir)[0]! })
    let longest = 0
    for (const from = Date.now(); Date.now() - from < 5000;) { const b = Date.now(); await new Promise((r) => setTimeout(r, 50)); longest = Math.max(longest, Date.now() - b) }
    assert.ok(longest < 2000, `${longest} ms`)
    assert.equal((await w.s.handle({ do: 'creature-end', confirmName: 'Moss' })).ok, true)
    assert.equal((await slow).ok, false)
    assert.equal(readLives(w.one.life!.keeperData)[0]!.lost, undefined, 'its brain is where it was')
  } finally { done() }
}))

test('while an end waits, nothing is told to it, saved of it or given back to it', () => quietly(async () => {
  const w = world()
  await w.s.handle({ do: 'creature-new', lifespanDays: null, mode: 'with' })
  await helper.lastBirth
  badBrain(w.one.dataDir, 'a brain')
  assert.equal((await w.s.handle({ do: 'backup' })).ok, true)
  writeFileSync(join(w.one.life!.keeperData, 'ending.json'), JSON.stringify({ lifeId: 1, at: T }))
  for (const cmd of [{ do: 'message', text: 'hi' }, { do: 'restore', name: helper.listBackups(w.one.backupDir)[0]! }, { do: 'backup' }]) {
    const r = await w.s.handle(cmd)
    assert.equal(r.ok, false, cmd.do); assert.match(r.error!, /its life is over/)
  }
  assert.equal(existsSync(join(w.one.dataDir, 'control', 'inbox')), false)
}))

test('a Claude login made before anybody was there goes to the next one who thinks with Claude, and to all after it', async () => {
  const w = world()
  const TOKEN = 'CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-SENTINELtokenAAAAAAAAAAAAAAAAAAAA\n'
  let first = `OTHER=1\n${TOKEN}`
  const dir = join(w.roots.keeperData, 'models')
  mkdirSync(dir, { recursive: true })
  const mind = { dir, creature: 1, url: 'http://127.0.0.1:1/v1', readEnv: () => first, writeEnv: (v: string) => { first = v }, ready: () => true }
  const s = makeSteward({ roots: w.roots, host: w.host, one: { ...w.one, mind }, clock: () => T, owner: () => w.e.owner, models: { dir, relayPort: 1, lists: async () => [] } })
  const env = (id: number) => readFileSync(pathsOf(w.roots, id).envFile, 'utf8')
  // refused before it began: the login still waits
  assert.equal((await s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: -1, mode: 'with' })).ok, false)
  assert.ok(first.includes(TOKEN))
  const r = await s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: 3, mode: 'with' })
  await helper.lastBirth
  assert.deepEqual([r.ok, r.signedIn], [true, true])
  assert.ok(env(r.creatureId!).includes(TOKEN.trim()))
  assert.equal(first, 'OTHER=1\n')
  const next = await s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: 3, mode: 'with' })
  await helper.lastBirth
  assert.deepEqual([next.ok, next.signedIn, env(next.creatureId!).includes(TOKEN.trim())], [true, true, true])
})

test('whoever is born later has the Claude login of creature 1 as well, and creature 1 keeps it', async () => {
  const w = world(), TOKEN = 'CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-SENTINELtokenAAAAAAAAAAAAAAAAAAAA\n'
  let first = TOKEN
  const dir = join(w.roots.keeperData, 'models')
  mkdirSync(dir, { recursive: true })
  const mind = { dir, creature: 1, url: 'http://127.0.0.1:1/v1', readEnv: () => first, writeEnv: (v: string) => { first = v }, ready: () => true }
  const s = makeSteward({ roots: w.roots, host: w.host, one: { ...w.one, mind }, clock: () => T, owner: () => w.e.owner, models: { dir, relayPort: 1, lists: async () => [] } })
  assert.equal((await s.handle({ do: 'creature-new', runtime: 'bare', lifespanDays: null, mode: 'with' })).ok, true)
  await helper.lastBirth
  const r = await s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: 3, mode: 'with' })
  await helper.lastBirth
  assert.deepEqual([r.ok, r.signedIn, first], [true, true, TOKEN])
  assert.ok(readFileSync(pathsOf(w.roots, r.creatureId!).envFile, 'utf8').includes(TOKEN.trim()))
})

/** A house with the sign-in of each container creature faked: every secret works. */
function claudeWorld() {
  const w = world(), dir = join(w.roots.keeperData, 'models')
  mkdirSync(dir, { recursive: true })
  const file = (id: number) => pathsOf(w.roots, id).envFile, env = (id: number) => (existsSync(file(id)) ? readFileSync(file(id), 'utf8') : '')
  const s = makeSteward({ roots: w.roots, host: w.host, one: w.one, clock: () => T, owner: () => w.e.owner, models: { dir, relayPort: 1, lists: async () => [] },
    claude: (id) => new ClaudeConnect({ readEnv: () => env(id), writeEnv: (v) => writeFileSync(file(id), v), test: async () => true, spawnLogin: () => { throw new Error('no') }, clock: () => T }) })
  const born = async (more = {}) => { const r = await s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: 3, mode: 'with', ...more }); await helper.lastBirth; assert.equal(r.ok, true, r.error); return r.creatureId! }
  const woken = (id: number) => existsSync(join(pathsOf(w.roots, id).data, 'control', 'wake-now'))
  const claude = async () => (await s.handle({ do: 'model-list' })).models!.find((m) => m.id === 'claude')!
  return { ...w, dir, s, env, born, woken, claude }
}
const oat = (c: string) => `sk-ant-oat01-SENTINEL${c.repeat(24)}`

test('one Claude sign-in counts for everyone: those here, those born later, a new one and a sign-out', async () => {
  const w = claudeWorld(), a = await w.born(), b = await w.born()
  assert.deepEqual([w.env(a).includes('sk-ant'), w.env(b).includes('sk-ant'), (await w.claude()).shared], [false, false, undefined])
  assert.equal((await w.s.handle({ do: 'claude-use', kind: 'subscription', secret: oat('A'), creature: a })).claude!.state, 'connected')
  assert.ok(w.env(b).includes(oat('A')), 'the other one has it at once')
  assert.ok(w.woken(b), 'and wakes, as its last wake may have failed')
  const c = await w.born()
  assert.ok(w.env(c).includes(oat('A')))
  const m = await w.claude()
  assert.deepEqual([m.shared, m.own, m.usedBy], [true, [], [a, b, c]])
  assert.ok(!JSON.stringify(m).includes('SENTINEL'))
  assert.equal(statSync(join(w.dir, 'claude.env')).mode & 0o777, 0o600)
  // signed in again, wherever: the old one is gone everywhere
  await w.s.handle({ do: 'claude-use', kind: 'subscription', secret: oat('B'), creature: c })
  for (const id of [a, b, c]) assert.deepEqual([w.env(id).includes(oat('A')), w.env(id).includes(oat('B'))], [false, true])
  // and signed out for all, also for who comes later
  await w.s.handle({ do: 'claude-disconnect', creature: b })
  await w.s.settleMinds()
  const d = await w.born()
  for (const id of [a, b, c, d]) assert.ok(!w.env(id).includes('sk-ant'), `creature ${id}`)
  assert.equal((await w.claude()).shared, undefined)
})

test('a sign-in from before there was one for all becomes it, and a paused one is not woken with it', async () => {
  const w = claudeWorld(), a = await w.born(), b = await w.born(), c = await w.born()
  writeFileSync(pathsOf(w.roots, a).envFile, `${w.env(a)}CLAUDE_CODE_OAUTH_TOKEN=${oat('A')}\n`)
  writeFileSync(join(pathsOf(w.roots, c).data, 'control', 'pause'), '')
  await w.s.settleMinds(true)
  assert.ok(w.env(b).includes(oat('A')) && w.env(c).includes(oat('A')))
  assert.deepEqual([w.woken(a), w.woken(b), w.woken(c)], [false, true, false])
})

test('one with another model does not get the sign-in until it goes back to Claude', async () => {
  const w = claudeWorld(), a = await w.born()
  writeFileSync(join(w.dir, 'models.json'), JSON.stringify([{ id: 'm1', name: 'Own', provider: 'local', modelId: 'x', deepId: null, baseUrl: 'http://127.0.0.1:9/v1', keyEnd: null, contextWindow: null, test: null }]))
  const b = await w.born({ model: 'm1', limit: { kind: 'time', minutesPerDay: 60 } })
  await w.s.handle({ do: 'claude-use', kind: 'subscription', secret: oat('A'), creature: a })
  assert.ok(!w.env(b).includes('sk-ant'))
  const r = await w.s.handle({ do: 'creature-model', model: 'claude', limit: { kind: 'usage' }, creature: b })
  assert.equal(r.ok, true, r.error)
  assert.ok(w.env(b).includes(oat('A')))
  assert.deepEqual((await w.claude()).usedBy, [a, b])
})
