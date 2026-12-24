// What is switched off for a creature, tried for real: Docker, this computer's firewall, and an engine that wakes (with the
// fake model). Needs root and nft on Linux, and changes a firewall table of its own, which it takes away again.
//   sudo npm run test:bounds
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join, resolve } from 'node:path'
import { boundOf } from '../src/bounds.ts'
import { makeBinder, makeWall } from '../src/bounds-set.ts'
import { containerHost, FIXED, type Runner } from '../src/container.ts'
import { pathsOf, type Roots } from '../src/creatures.ts'
import * as helper from '../src/helper.ts'
import { writeSetup } from '../src/setup.ts'
import { makeSteward } from '../src/steward.ts'
import { canRaise, raise, wallRules } from '../src/wall.ts'

const repo = resolve(import.meta.dirname, '../..')
const IMAGE = process.env.CREATURE_IMAGE ?? 'localhost/creature-test'
const why = process.platform !== 'linux' || process.getuid!() !== 0 ? 'needs root on Linux' : (() => { try { execFileSync('docker', ['info'], { stdio: 'ignore', timeout: 20_000 }); return false } catch { return 'no docker' } })()

test('no internet and no commands, for real', { skip: why, timeout: 900_000 }, async () => {
  if (!process.env.CREATURE_IMAGE) execFileSync('docker', ['build', '-q', '-t', IMAGE, '-f', join(repo, 'deploy/container/Containerfile'), join(repo, 'deploy/container')], { stdio: 'inherit', timeout: 900_000 })
  const root = mkdtempSync('/var/tmp/bounds-it-')
  chmodSync(root, 0o755)
  execFileSync('bash', [join(repo, 'deploy/export-engine.sh'), join(root, 'export')], { stdio: 'ignore' })
  const roots: Roots = { keeperData: join(root, 'keeper'), creaturesDir: join(root, 'creatures'), envDir: join(root, 'etc'), livesDir: join(root, 'lives') }
  const models = join(root, 'models')
  for (const d of [roots.keeperData, roots.creaturesDir, roots.envDir, models]) mkdirSync(d, { recursive: true })
  writeSetup(roots.keeperData, { setupDone: true, passwordChanged: true, choices: {} })
  const runner: Runner = {
    kind: 'docker',
    run: (args, o) => execFileSync('docker', args, { encoding: 'utf8', timeout: o?.timeout ?? 120_000, stdio: ['ignore', 'pipe', 'pipe'] }),
    runAsync: (args, o) => new Promise((res, rej) => execFile('docker', args, { encoding: 'utf8', timeout: o?.timeout ?? 120_000 }, (e, out, err) => (e ? rej(new Error(err || e.message)) : res(out)))),
  }
  // what stands where the relay does, and another service of this computer
  const [relay, other] = await Promise.all([0, 0].map(() => new Promise<ReturnType<typeof createServer>>((r) => { const s = createServer((_q, x) => x.end('here')); s.listen(0, '0.0.0.0', () => r(s)) })))
  const [port, closed] = [relay, other].map((s) => (s!.address() as AddressInfo).port) as [number, number]
  const file = join(roots.envDir, 'limits.nft'), bundle = join(root, 'export.bundle'), uid = 61_234
  const wall = makeWall({ dir: models, keeperData: roots.keeperData, ports: [port], bareUid: uid, raise: (r) => raise(file, r) })
  const host = containerHost({ roots, runner, image: IMAGE, bundle, keeperGid: 0, memoryLimit: false, timeZone: 'UTC', config: { utilizationScale: 100 }, guard: () => {}, lockDown: () => {}, relayPort: port, bound: (id) => boundOf(models, id), wall: wall.hold })
  const binder = makeBinder({ dir: models, keeperData: roots.keeperData, host, bundle, wall, canWall: () => canRaise(file), clock: Date.now })
  const one: helper.HelperEnv = { dataDir: join(root, 'one'), backupDir: join(root, 'one-b'), creatureHome: join(root, 'one-h'), service: () => {}, isEnabled: () => false, clock: Date.now, owner: { uid: 0, gid: 0 } }
  const steward = makeSteward({ roots, host, one, clock: Date.now, binder })
  const cleanup = () => {
    for (const a of [['rm', '-f', 'creature-2'], ['rm', '-f', 'creature-3'], ['network', 'rm', 'creature-2'], ['network', 'rm', 'creature-3']]) try { runner.run(a) } catch { /* gone */ }
    try { raise(file, wallRules({ subnets: [], uids: [], ports: [port] })) } catch { /* nothing there */ }
  }
  const js = (id: number, code: string) => runner.run(['exec', `creature-${id}`, 'node', '-e', code]).trim()
  const opens = (id: number, to: string, p: number) => js(id, `const s=require('net').connect({host:'${to}',port:${p},timeout:4000});const say=(x)=>{console.log(x);process.exit()};s.on('connect',()=>say('open')).on('timeout',()=>say('shut')).on('error',()=>say('shut'))`)
  const looks = (id: number) => js(id, `require('dns').lookup('registry.npmjs.org',(e)=>console.log(e?'no':'yes'))`)
  const writes = (id: number, f: string) => js(id, `try{require('fs').writeFileSync('${f}','x');console.log('yes')}catch(e){console.log('no')}`)
  const set = async (x: object) => { const r = await steward.handle({ do: 'bounds-set', creature: 2, ...x }); assert.equal(r.ok, true, r.error); return r.bounds! }
  const started = () => { const f = join(pathsOf(roots, 2).data, 'brain.db'); return existsSync(f) }
  cleanup()
  try {
    for (const id of [2, 3]) {
      const r = await steward.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', firstMessage: 'Hello.' })
      assert.deepEqual([r.ok, r.creatureId], [true, id], r.error)
      await helper.lastBirth
      const p = pathsOf(roots, id), birth = join(p.keeper, 'birth.json')
      assert.ok(!existsSync(birth), existsSync(birth) ? readFileSync(birth, 'utf8') : '')
      writeFileSync(p.envFile, 'CREATURE_FAKE=1\n', { mode: 0o600 })
      host.service(id, 'stop'); host.service(id, 'start')
    }
    const p = pathsOf(roots, 2)
    assert.deepEqual([opens(2, '1.1.1.1', 443), looks(2), writes(2, '/home/creature/engine/x')], ['open', 'yes', 'yes'], 'as every creature could before')

    await set({ internet: false })
    assert.deepEqual([opens(2, '1.1.1.1', 443), looks(2)], ['shut', 'no'])
    assert.deepEqual([opens(2, p.gateway, port), opens(2, p.gateway, closed)], ['open', 'shut'], 'only the relay')
    assert.equal(opens(2, '10.90.3.2', 80), 'shut')
    assert.equal(opens(3, '1.1.1.1', 443), 'open', 'the others go on')
    // when something else took it down it is put up again
    execFileSync('nft', ['delete', 'table', 'inet', 'creatures_limits'])
    binder.hold()
    assert.equal(opens(2, '1.1.1.1', 443), 'shut')

    const b = await set({ commands: false })
    assert.deepEqual([b.internet, b.commands, b.waits], [false, false, undefined])
    assert.match(runner.run(['exec', 'creature-2', 'sh', '-c', 'tr "\\0" " " < /proc/1/cmdline; cat /proc/[0-9]*/cmdline | tr "\\0" " "']), new RegExp(`node ${FIXED}/src/main.ts`))
    for (const f of [`${FIXED}/src/main.ts`, `${FIXED}/x`, '/home/creature/engine/x', '/opt/x']) assert.equal(writes(2, f), 'no', f)
    assert.equal(writes(2, '/home/creature/home/x'), 'yes', 'its own files stay its own')
    assert.throws(() => runner.run(['exec', 'creature-2', 'git', '--version']))
    // and it lives: a wake with the fake model goes through
    for (let i = 0; i < 60 && !started(); i++) await new Promise((r) => setTimeout(r, 1000))
    const wakes = () => Number(js(2, `const {DatabaseSync}=require('node:sqlite');console.log(new DatabaseSync('/var/lib/creature/brain.db',{readOnly:true}).prepare('SELECT count(*) n FROM wakes WHERE ended_at IS NOT NULL').get().n)`))
    const before = wakes()
    await steward.handle({ do: 'wake-now', creature: 2 })
    for (let i = 0; i < 90 && wakes() <= before; i++) await new Promise((r) => setTimeout(r, 1000))
    assert.ok(wakes() > before, runner.run(['logs', '--tail', '30', 'creature-2']))

    const back = await set({ internet: true, commands: true })
    assert.deepEqual([back.internet, back.commands], [true, true])
    assert.deepEqual([opens(2, '1.1.1.1', 443), looks(2), writes(2, '/home/creature/engine/x')], ['open', 'yes', 'yes'])

    // an account of this computer, as creature 1 has one
    const here = (to: string, at: number) => execFileSync('setpriv', [`--reuid=${uid}`, `--regid=${uid}`, '--clear-groups', process.execPath, '-e', `const s=require('net').connect({host:'${to}',port:${at},timeout:3000});const say=(x)=>{console.log(x);process.exit()};s.on('connect',()=>say('open')).on('timeout',()=>say('shut')).on('error',()=>say('shut'))`], { encoding: 'utf8', env: {} }).trim()
    assert.equal(here('1.1.1.1', 443), 'open')
    raise(file, wallRules({ subnets: [], uids: [uid], ports: [port] }))
    assert.deepEqual([here('1.1.1.1', 443), here('127.0.0.1', port)], ['shut', 'open'])
  } finally {
    cleanup()
    relay!.close(); other!.close()
    execFileSync('rm', ['-rf', root])
  }
})
