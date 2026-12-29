import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyBare, doubts, dropInText, type BareHost } from '../src/bare-bounds.ts'
import { boundOf, boundsFile, readBounds, saveBound, type Bound } from '../src/bounds.ts'
import { makeBinder, makeWall } from '../src/bounds-set.ts'
import { FIXED } from '../src/container.ts'
import { pathsOf } from '../src/creatures.ts'
import * as helper from '../src/helper.ts'
import { readLives } from '../src/lives.ts'
import { writeSetup } from '../src/setup.ts'
import { makeSteward } from '../src/steward.ts'
import { wallRules } from '../src/wall.ts'
import { containerWorld } from './fixtures/container.ts'
import { lifeWorld, T } from './fixtures/life.ts'
import { createBrain } from './fixtures/seed.ts'

const both: Bound = { off: ['internet', 'commands'], at: 1, engine: '0123456789abcdef' }

test('what is off is kept in one file, in order; whoever is not in it may do everything, and a file that makes no sense is no yes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bounds-'))
  assert.equal(boundOf(dir, 2), null)
  saveBound(dir, 2, { off: ['commands', 'internet'], at: 5, engine: '0123456789abcdef' })
  assert.deepEqual(boundOf(dir, 2), { off: ['internet', 'commands'], at: 5, engine: '0123456789abcdef' })
  assert.equal(statSync(boundsFile(dir)).mode & 0o777, 0o640)
  saveBound(dir, 3, { off: ['internet'], at: 6 })
  saveBound(dir, 2, null)
  assert.deepEqual(Object.keys(readBounds(dir)), ['3'])
  for (const bad of ['', '[]', '{"2":{}}', '{"2":{"off":[]}}', '{"2":{"off":["sleep"]}}', '{"2":{"off":["commands"],"engine":"../x"}}']) {
    writeFileSync(boundsFile(dir), bad)
    assert.throws(() => boundOf(dir, 9), /cannot be read/, bad)
  }
})

test('the wall: only the board and the relay are left to a network, and nothing outside to an account; nobody behind it takes it down', () => {
  const r = wallRules({ subnets: ['10.90.2.0/24', '10.90.5.0/24'], uids: [1001], ports: [8090, 8091] })
  const [input, forward, output] = ['input', 'forward', 'output'].map((h) => r.slice(r.indexOf(`chain ${h}`)).split('\n  }')[0]!)
  assert.match(input!, /ip saddr \{ 10\.90\.2\.0\/24, 10\.90\.5\.0\/24 \} tcp dport \{ 8090, 8091 \} accept\n +ip saddr \{ 10\.90\.2\.0\/24, 10\.90\.5\.0\/24 \} drop/)
  assert.match(forward!, /ip saddr .* drop\n +ip daddr .* drop/)
  assert.match(output!, /meta skuid \{ 1001 \} oifname != "lo" drop/)
  assert.match(output!, /dport \{ 53, 853, 5353, 5355 \} drop/)
  assert.equal(wallRules({ subnets: [], uids: [], ports: [1] }), 'table inet creatures_limits\ndelete table inet creatures_limits\n')
  const dir = mkdtempSync(join(tmpdir(), 'wall-')), up: string[] = []
  const wall = makeWall({ dir, keeperData: dir, ports: [8090, 8091], bareUid: 1001, raise: (x) => { up.push(x) } })
  wall.hold()
  assert.equal(up.length, 0, 'where nobody is behind one nothing is touched')
  saveBound(dir, 1, { off: ['internet'], at: 1 })
  saveBound(dir, 4, { off: ['internet'], at: 1 })
  saveBound(dir, 6, { off: ['commands'], at: 1, engine: both.engine! })
  wall.hold(); wall.hold()
  assert.equal(up.length, 2, 'put up again each time: something else may have taken it down')
  assert.match(up[0]!, /skuid \{ 1001, 60004 \}/)
  assert.ok(up[0]!.includes('10.90.4.0/24') && !up[0]!.includes('10.90.6.0/24') && !up[0]!.includes('10.90.1.0/24'))
  saveBound(dir, 1, null); saveBound(dir, 4, null)
  wall.hold(); wall.hold()
  assert.equal(up.length, 3)
  assert.doesNotMatch(up[2]!, /chain/)
})

/** A host with a wall that can be made to fail, an engine kept in git, and creature 2 with that engine. */
async function world(t: TestContext, o: { canWall?: boolean } = {}) {
  const models = mkdtempSync(join(tmpdir(), 'bmodels-'))
  const wallState = { up: [] as string[], broken: false }
  const wall = makeWall({ dir: models, keeperData: '', ports: [8090, 8091], bareUid: 1001, raise: (r) => { if (wallState.broken) throw new Error('no'); wallState.up.push(r) } })
  const c = containerWorld('docker', { bound: (id) => boundOf(models, id), wall: wall.hold, relayPort: 8091 })
  const { e } = lifeWorld()
  writeSetup(c.roots.keeperData, { setupDone: true, passwordChanged: true, choices: {} })
  const src = mkdtempSync(join(tmpdir(), 'bsrc-')), bundle = join(c.root, 'engine.bundle')
  const git = (dir: string, ...a: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' } })
  git(src, 'init', '-q', '-b', 'main')
  mkdirSync(join(src, 'src'))
  for (const f of ['main.ts', 'bounds.ts']) writeFileSync(join(src, 'src', f), '')
  const update = (text: string) => { writeFileSync(join(src, 'src', 'main.ts'), text); git(src, 'add', '-A'); git(src, 'commit', '-qm', text); git(src, 'bundle', 'create', '-q', bundle, 'main') }
  update('one')
  // what makes an engine that cannot be changed is stood in for: it leaves one
  const real = c.runner.runAsync
  const made = { n: 0, broken: false }
  c.runner.runAsync = async (args, x) => {
    const out = args.find((a) => a.endsWith(':/out'))
    if (!out) return real(args, x)
    c.calls.push({ args })
    if (made.broken) throw new Error('no network')
    made.n++
    const dir = join(out.split(':')[0]!, 'engine', 'src')
    mkdirSync(dir, { recursive: true })
    for (const f of ['main.ts', 'bounds.ts']) writeFileSync(join(dir, f), '')
    return ''
  }
  const binder = makeBinder({ dir: models, keeperData: c.roots.keeperData, host: c.host, bundle, wall, canWall: () => o.canWall ?? true, clock: () => T })
  const one: helper.HelperEnv = { dataDir: e.dataDir, backupDir: e.backupDir, creatureHome: e.creatureHome, service: () => {}, isEnabled: () => true, clock: e.clock, owner: e.owner, life: { keeperData: e.keeperData, livesDir: e.livesDir, ops: e.ops } }
  const s = makeSteward({ roots: c.roots, host: c.host, one, clock: () => T, owner: () => e.owner, binder })
  const p = pathsOf(c.roots, 2)
  await s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' })
  await helper.lastBirth
  execFileSync('rm', ['-rf', p.engine])
  git(c.root, 'clone', '-q', '-b', 'main', src, p.engine)
  const noise = t.mock.method(console, 'error', () => {})
  const last = () => c.calls.filter((x) => x.args[0] === 'run' && x.args.includes('-d')).at(-1)!.args.join(' ')
  return { ...c, s, p, models, binder, wallState, made, update, git, src, last, noise, set: (x: object, id = 2) => s.handle({ do: 'bounds-set', creature: id, ...x }), see: async (id = 2) => (await s.handle({ do: 'bounds-get', creature: id })) }
}

test('a creature may do everything until its person switches something off, and its container is made as before', async (t) => {
  const w = await world(t)
  assert.deepEqual(await w.see(), { ok: true, bounds: { internet: true, commands: true, bare: false, unable: {}, doubts: [] } })
  // read-only are only the packages that all share
  assert.doesNotMatch(w.last().replace(/-v \S+:\/opt\/packages:ro/, ''), /CREATURE_WITHOUT|--dns|ANTHROPIC|:ro/)
  assert.equal(w.wallState.up.length, 0)
})

test('without the internet it is behind the wall before it starts again, asks no name service, and reaches Claude through the relay', async (t) => {
  const w = await world(t)
  const r = await w.set({ internet: false })
  assert.deepEqual(r.bounds, { internet: false, commands: true, bare: false, unable: {}, doubts: [] })
  assert.ok(w.wallState.up[0]!.includes('10.90.2.0/24'))
  for (const part of ['--dns 127.0.0.1', '-e CREATURE_WITHOUT=internet', '-e ANTHROPIC_BASE_URL=http://10.90.2.1:8091/claude', 'node /home/creature/engine/src/main.ts']) assert.ok(w.last().includes(part), part)
  assert.ok(!boundOf(w.models, 2)!.waits)
  // what is fetched for it is fetched on a network where it does not live
  assert.equal(w.host.network(2), 'creature-0')
  await w.set({ internet: true })
  assert.equal(boundOf(w.models, 2), null)
  assert.doesNotMatch(w.wallState.up.at(-1)!, /10\.90\.2/)
  assert.doesNotMatch(w.last(), /CREATURE_WITHOUT|--dns/)
})

test('a wall that does not stand: nothing is saved, and whoever should be behind it is not started', async (t) => {
  const w = await world(t)
  w.wallState.broken = true
  const r = await w.set({ internet: false })
  assert.deepEqual([r.ok, r.status], [false, 500])
  assert.match(r.error!, /nothing was changed/)
  assert.equal(boundOf(w.models, 2), null)
  assert.ok(w.state.running.has('creature-2'), 'it goes on')
  w.wallState.broken = false
  await w.set({ internet: false })
  w.wallState.broken = true
  w.state.running.delete('creature-2')
  w.host.supervise()
  assert.ok(!w.state.running.has('creature-2'))
  w.wallState.broken = false
  // nor when nobody can say what is off
  writeFileSync(boundsFile(w.models), 'x')
  w.host.supervise()
  assert.ok(!w.state.running.has('creature-2'))
})

test('without a firewall the internet cannot be switched off, and the page is told so', async (t) => {
  const w = await world(t, { canWall: false })
  assert.deepEqual((await w.see()).bounds!.unable, { internet: 'firewall' })
  assert.deepEqual((await w.set({ internet: false })).status, 409)
})

test('without commands it runs an engine that it cannot change, from outside its home, and no git', async (t) => {
  const w = await world(t)
  const r = await w.set({ commands: false })
  assert.equal(r.ok, true, r.error)
  const b = boundOf(w.models, 2)!, dir = join(w.roots.creaturesDir, `engine-${b.engine}`)
  assert.ok(existsSync(join(dir, 'src', 'main.ts')))
  const made = w.calls.find((c) => c.args.some((a) => a.endsWith(':/out')))!.args.join(' ')
  assert.ok(made.includes('--network creature-0') && !made.includes(w.p.home), 'nothing of the creature is there while it is made')
  for (const part of [`-v ${dir}:${FIXED}:ro`, `-v ${w.p.engine}:/home/creature/engine:ro`, '-v /dev/null:/usr/bin/git:ro', '-e PATH=/usr/local/bin:/usr/bin:/bin', '-e JITI_FS_CACHE=false', '-e NODE_DISABLE_COMPILE_CACHE=1', `node ${FIXED}/src/main.ts`]) assert.ok(w.last().includes(part), part)
  assert.doesNotMatch(w.last(), /--dns|ANTHROPIC/)
  // its own engine is not looked at when it starts again
  w.state.running.delete('creature-2')
  w.host.supervise()
  assert.deepEqual(w.guards, [])
  assert.ok(w.state.running.has('creature-2'))
  // the other one is added to it, and the engine is made once
  assert.deepEqual((await w.set({ internet: false })).bounds!.commands, false)
  assert.match(w.last(), /CREATURE_WITHOUT=internet,commands/)
  assert.equal(w.made.n, 1)
})

test('its commands stay when its own engine is older, or when no other can be made', async (t) => {
  const w = await world(t)
  w.update('two')
  assert.deepEqual((await w.see()).bounds!.unable, { commands: 'engine' })
  const old = await w.set({ commands: false })
  assert.deepEqual([old.status, boundOf(w.models, 2)], [409, null])
  w.git(w.p.engine, 'pull', '-q', w.src, 'main')
  w.made.broken = true
  assert.equal((await w.set({ commands: false })).status, 500)
  assert.equal(boundOf(w.models, 2), null)
  w.made.broken = false
  assert.equal((await w.set({ commands: false })).ok, true)
})

test('one that could not be started again waits, says so, and gets it later', async (t) => {
  const w = await world(t)
  const run = w.runner.run
  w.runner.run = (a, x) => { if (a[0] === 'stop') throw new Error('busy'); return run(a, x) }
  const r = await w.set({ internet: false })
  assert.match(r.error!, /could not be started again/)
  assert.equal((await w.see()).bounds!.waits, true)
  w.runner.run = run
  await w.s.keepBounds()
  assert.equal((await w.see()).bounds!.waits, undefined)
  assert.match(w.last(), /CREATURE_WITHOUT=internet/)
})

test('whoever is born in a place starts with everything; a wrong word changes nothing', async (t) => {
  const w = await world(t)
  await w.set({ internet: false })
  for (const x of [{}, { internet: 'no' }, { internet: false, sleep: false }]) assert.equal((await w.set(x)).status, 400, JSON.stringify(x))
  assert.equal((await w.s.handle({ do: 'creature-end', confirmName: 'life 1', creature: 2 })).ok, true)
  assert.equal((await w.set({ internet: true })).status, 409)
  await w.s.handle({ do: 'creature-new', lifespanDays: null, mode: 'with', creature: 2 })
  await helper.lastBirth
  assert.deepEqual(readLives(w.p.keeper).map((l) => l.diedAt === null), [false, true])
  assert.equal(boundOf(w.models, 2), null)
  assert.doesNotMatch(w.last(), /CREATURE_WITHOUT/)
})

// ---- creature 1, on this computer itself
function bare() {
  const root = mkdtempSync(join(tmpdir(), 'bare-')), at = (p: string) => join(root, p), did: string[] = []
  for (const d of ['sudoers.d', 'cron', 'home']) mkdirSync(at(d))
  writeFileSync(at('sudoers.d/010-creature'), 'all'); writeFileSync(at('cron/creature'), '* * * * * x')
  let rights = ''
  const h: BareHost = { keep: at('etc'), dropIn: at('unit'), sudoers: at('sudoers.d/010-creature'), crontab: at('cron/creature'), home: at('home'), data: '/var/lib/creature', owner: { uid: process.getuid!(), gid: process.getgid!() }, relayPort: 8091, systemctl: (a) => { did.push(a.join(' ')) }, rights: () => rights }
  return { at, h, did, may: (r: string) => { rights = r }, unit: () => readFileSync(at('unit/bounds.conf'), 'utf8') }
}

test('on this computer itself: without the internet it is no longer root, and starts only behind the wall', () => {
  const w = bare()
  applyBare(w.h, { off: ['internet'], at: 1 }, null)
  const u = w.unit()
  assert.match(u, /^NoNewPrivileges=yes$/m)
  assert.match(u, new RegExp(`^ExecStartPre=\\+/usr/sbin/nft -f ${w.at('etc/limits.nft')}$`, 'm'))
  assert.match(u, /^Environment=ANTHROPIC_BASE_URL=http:\/\/127\.0\.0\.1:8091\/claude$/m)
  assert.doesNotMatch(u, /ExecStart=|ProtectHome/)
  assert.ok(!existsSync(w.h.sudoers) && existsSync(w.h.crontab))
  assert.deepEqual(w.did, ['daemon-reload'])
  applyBare(w.h, null, null)
  assert.ok(!existsSync(w.at('unit/bounds.conf')))
  assert.equal(readFileSync(w.h.sudoers, 'utf8'), 'all')
})

test('on this computer itself: without commands it runs what it cannot change, writes only to its own folders, and its clock table is laid aside', () => {
  const w = bare()
  applyBare(w.h, both, '/var/lib/creatures/engine-0123456789abcdef')
  const u = w.unit().split('\n')
  for (const l of ['ExecStart=', 'ExecStart=/usr/bin/node /var/lib/creatures/engine-0123456789abcdef/src/main.ts', 'ProtectSystem=strict', 'ProtectHome=read-only', 'PrivateTmp=yes', 'InaccessiblePaths=-/usr/bin/git',
    `ReadWritePaths=${w.at('home/home')}`, `ReadWritePaths=${w.at('home/.claude')}`, `Environment=CLAUDE_CONFIG_DIR=${w.at('home/.claude')}`, 'ReadWritePaths=/var/lib/creature', 'Environment=PATH=/usr/local/bin:/usr/bin:/bin']) assert.ok(u.includes(l), l)
  assert.ok(u.indexOf('ExecStartPre=') < u.findIndex((l) => l.includes('/nft')), 'the wall is not taken away with the guard')
  assert.ok(!u.includes(`ReadWritePaths=${w.at('home')}`))
  assert.ok(!existsSync(w.h.crontab))
  // a new installation put its right back: it does not come through
  writeFileSync(w.h.sudoers, 'again')
  applyBare(w.h, { off: ['internet'], at: 1 }, null)
  assert.ok(existsSync(w.h.crontab) && !existsSync(w.h.sudoers))
  assert.throws(() => dropInText(both, w.h, null), /no engine/)
})

test('on this computer itself: what nobody can promise is said', () => {
  const w = bare()
  assert.deepEqual(doubts(w.h, null, true), ['before'])
  assert.deepEqual(doubts(w.h, both, true), ['before', 'names'])
  assert.deepEqual(doubts(w.h, both, false), ['before'])
  w.may('User creature may run the following commands')
  assert.deepEqual(doubts(w.h, both, false), ['before', 'admin'])
  assert.deepEqual(doubts({ rights: () => { throw new Error('no sudo') } }, both, false), ['before', 'admin'])
})

test('whoever is woken from a file that was brought starts without the internet and without commands, before anything of them runs', async (t) => {
  const w = await world(t)
  const file = { format: 'evoflock-genome', v: 1, name: 'Stranger', made: 1, day: 1, generation: 1, needs: { connections: ['elevenlabs'], programs: ['ffmpeg'], references: ['a recording'] }, genes: { beliefs: [{ text: 'Rain is good.', strength: 0.5, valence: 0 }] } }
  const { card } = await w.s.handle({ do: 'genome-add', genome: file })
  const r = await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', from: { genome: card!.id } })
  assert.ok(r.ok, r.error)
  await helper.lastBirth
  // what its file says it has to have stays beside it, for the plans it will be part of
  assert.deepEqual(JSON.parse(readFileSync(join(pathsOf(w.roots, r.creatureId!).keeper, 'wants.json'), 'utf8')), { lifeId: 1, connections: ['elevenlabs'], programs: ['ffmpeg'], references: ['a recording'] })
  assert.deepEqual(boundOf(w.models, r.creatureId!)!.off, ['internet', 'commands'])
  assert.match(w.last(), /CREATURE_WITHOUT=internet/)
  // a child of one who lives here has everything, as before
  assert.equal(boundOf(w.models, 2), null)
})

test('someone from a file may do from the start what the person who wakes it says, and nobody else is asked that', async (t) => {
  const w = await world(t), birth = { do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' }
  const file = { format: 'evoflock-genome', v: 1, name: 'Stranger', made: 1, day: 1, generation: 1, needs: { may: ['commands'] }, genes: { beliefs: [{ text: 'Rain is good.', strength: 0.5, valence: 0 }] } }
  const { card } = await w.s.handle({ do: 'genome-add', genome: file }), from = { genome: card!.id }
  // what the file says it had changes nothing by itself
  for (const [may, off] of [[undefined, ['internet', 'commands']], [[], ['internet', 'commands']], [['commands'], ['internet']], [['internet'], ['commands']]] as const) {
    const r = await w.s.handle({ ...birth, from, ...(may ? { may } : {}) })
    assert.ok(r.ok, r.error)
    await helper.lastBirth
    assert.deepEqual(boundOf(w.models, r.creatureId!)!.off, off)
  }
  const free = await w.s.handle({ ...birth, from, may: ['internet', 'commands'] })
  await helper.lastBirth
  assert.equal(boundOf(w.models, free.creatureId!), null)
  for (const bad of [{ from, may: 'internet' }, { from, may: ['root'] }, { may: ['internet'] }]) assert.equal((await w.s.handle({ ...birth, ...bad })).status, 400, JSON.stringify(bad))
})

test('where a computer can do neither, someone from a file is born all the same', async (t) => {
  const w = await world(t, { canWall: false })
  w.made.broken = true
  const { card } = await w.s.handle({ do: 'genome-add', genome: { format: 'evoflock-genome', v: 1, name: 'Stranger', made: 1, day: 1, generation: 1, genes: { beliefs: [] } } })
  const r = await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', from: { genome: card!.id } })
  assert.ok(r.ok, r.error)
  await helper.lastBirth
  assert.equal(boundOf(w.models, r.creatureId!), null)
})

test('a copy that lives for a test may do no more than those its genes are from, and one with genes from a file neither has the internet nor runs commands', async (t) => {
  const w = await world(t), off = (id: number) => boundOf(w.models, id)?.off ?? []
  await w.binder.born(7, undefined, [2])
  assert.deepEqual(off(7), ['internet'])
  await w.set({ commands: false })
  await w.binder.born(7, undefined, [1, 2])
  assert.deepEqual(off(7), ['internet', 'commands'])
  await w.set({ commands: true })
  await w.binder.born(7, undefined, [2, null])
  assert.deepEqual(off(7), ['internet', 'commands'])
  // the next one that lives there starts anew
  await w.binder.born(7)
  assert.deepEqual(off(7), [])
})

test('without the engine that runs no commands a test with genes from a file waits', async (t) => {
  const w = await world(t)
  w.made.broken = true
  await assert.rejects(w.binder.born(7, undefined, [null]))
  assert.equal(boundOf(w.models, 7), null)
})

test('who is brought back may do no more than it could at its end', async (t) => {
  const w = await world(t), limit = { mode: 'with', lifespanDays: null }
  const mind = () => { const db = createBrain(join(w.p.data, 'brain.db'), { wal: true }); db.prepare("INSERT OR REPLACE INTO state (key, value) VALUES ('name', 'Moss')").run(); db.close() }
  mind()
  await w.set({ internet: false })
  assert.equal((await w.s.handle({ do: 'creature-end', creature: 2, confirmName: 'Moss' })).ok, true)
  assert.deepEqual(readLives(w.p.keeper)[0]!.off, ['internet'])
  // whoever is born there next has nothing switched off
  assert.equal((await w.s.handle({ do: 'creature-new', creature: 2, ...limit })).ok, true)
  await helper.lastBirth
  assert.equal(boundOf(w.models, 2), null)
  const r = await w.s.handle({ do: 'creature-new', ...limit, from: { creature: 2, life: 1, back: true } })
  assert.equal(r.ok, true, r.error)
  await helper.lastBirth
  assert.deepEqual(boundOf(w.models, r.creatureId!)!.off, ['internet'])
})

/** The .genome of somebody else, with one program, laid here as it comes from evoflock.com. */
const TOOL = 'console.log(1)\n', TOOL_SHA = createHash('sha256').update(TOOL).digest('hex')
async function stranger(w: Awaited<ReturnType<typeof world>>) {
  const add = await w.s.handle({ do: 'genome-add', from: { maker: 'mara', agent: 'filmer', version: 1 }, genome: { format: 'evoflock-genome', v: 1, name: 'Filmer', made: 1, day: null, generation: 1, genes: { self: 'You film.' }, files: [{ path: 'a.mjs', size: TOOL.length, sha256: TOOL_SHA, run: true }] } })
  assert.equal(add.ok, true, add.error)
  const id = add.card!.id
  assert.equal((await w.s.handle({ do: 'genome-files', id })).brings!.files[0]!.never, 'gone')
  assert.equal((await w.s.handle({ do: 'genome-piece-add', sha256: TOOL_SHA, data: Buffer.from('other').toString('base64') })).status, 409)
  assert.equal((await w.s.handle({ do: 'genome-piece-add', sha256: '0'.repeat(64), data: '' })).status, 404)
  assert.equal((await w.s.handle({ do: 'genome-piece-add', sha256: TOOL_SHA, data: Buffer.from(TOOL).toString('base64') })).ok, true)
  assert.equal((await w.s.handle({ do: 'genome-piece', sha256: TOOL_SHA })).status, 404, 'a stranger’s is not published as one’s own')
  const { mark, ours, stranger: whose } = (await w.s.handle({ do: 'genome-files', id })).brings!
  assert.deepEqual([ours, whose], [false, '@mara/filmer'])
  const wake = async (may: string[], more: object = { trust: true }, of: object = {}) => { const r = await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', from: { genome: id, files: { mark, take: [0], ...more } }, may, ...of }); await helper.lastBirth; return r }
  return { id, wake }
}

test('the programs of a stranger never have the internet: not at birth, not later, not in a copy or a successor', async (t) => {
  const w = await world(t), { wake } = await stranger(w)
  assert.match((await wake(['commands'], {})).error!, /only when you say that you trust them/)
  assert.match((await wake(['internet', 'commands'])).error!, /never both/)
  const r = await wake(['commands']), id = r.creatureId!, of = (x = id) => boundOf(w.models, x)
  assert.equal(r.ok, true, r.error)
  assert.deepEqual([of()!.off, of()!.strange], [['internet'], '@mara/filmer'])
  assert.equal(readFileSync(join(pathsOf(w.roots, id).home, 'home/files/a.mjs'), 'utf8'), TOOL)
  assert.deepEqual((await w.see(id)).bounds!.strange, '@mara/filmer')
  // neither the page nor two steps one after the other open it
  assert.match((await w.set({ internet: true }, id)).error!, /never both/)
  assert.match((await w.set({ internet: true, commands: true }, id)).error!, /never both/)
  assert.deepEqual(of()!.off, ['internet'])
  // the one for the other, for whom the engine is there
  execFileSync('rm', ['-rf', pathsOf(w.roots, id).engine]); w.git(w.root, 'clone', '-q', '-b', 'main', w.src, pathsOf(w.roots, id).engine)
  const swapped = await w.set({ internet: true, commands: false }, id)
  assert.equal(swapped.ok, true, swapped.error)
  assert.deepEqual([of()!.off, of()!.strange], [['commands'], '@mara/filmer'])
  assert.match((await w.set({ commands: true }, id)).error!, /never both/)
  assert.equal((await w.set({ internet: false }, id)).ok, true)
  assert.equal((await w.set({ commands: true }, id)).ok, true)
  // what a copy starts with, and one who takes over the files
  await w.binder.born(9, id)
  assert.deepEqual([of(9)!.off, of(9)!.strange], [['internet'], '@mara/filmer'])
  // a draft of its own is no less a stranger's
  const own = await w.s.handle({ do: 'genome-add', wrote: id, genome: { format: 'evoflock-genome', v: 1, name: 'Child', made: 1, day: null, generation: 1, genes: { self: 'You film.' }, files: [{ path: 'b.mjs', size: TOOL.length, sha256: TOOL_SHA }] } })
  assert.equal((await w.s.handle({ do: 'genome-files', id: own.card!.id })).brings!.stranger, '@mara/filmer')
})

test('where nothing keeps them from the internet, the programs of a stranger stay out; and never on this computer itself', async (t) => {
  const w = await world(t, { canWall: false }), { id, wake } = await stranger(w)
  assert.match((await wake(['commands'])).error!, /no firewall/)
  assert.match((await wake(['commands'], { trust: true }, { runtime: undefined, creature: 1 })).error!, /only in a container/)
  assert.equal((await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', from: { genome: id }, may: ['commands'] })).ok, true, 'without its files it is woken as ever')
})
