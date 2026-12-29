import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { addCreature, pathsOf, readRegistry, updateEntry, type Roots } from '../src/creatures.ts'
import { runArgs } from '../src/container.ts'
import { containerWorld } from './fixtures/container.ts'

const world = containerWorld

test('a container creature runs as its own uid, limited, with its home and data, its secret file and its own network', () => {
  const { roots } = world()
  const e = { id: 4, runtime: 'container' as const, uid: 60004, createdAt: 0, enabled: true, containerId: null }
  const a = runArgs(pathsOf(roots, 4), e, { image: 'localhost/creature', kind: 'podman', memoryLimit: true })
  const s = a.join(' ')
  for (const part of [
    'run -d --name creature-4 --hostname creature-4 --init --restart=no --user 60004:60004',
    '--cpus 2', '--cpu-shares 204', '--memory 2g', '--pids-limit 512', '--network creature-4', '--cap-drop=ALL', '--security-opt no-new-privileges',
    '--security-opt mask=/sys/class/drm', `-v ${roots.creaturesDir}/4/home:/home/creature`, `-v ${roots.creaturesDir}/4/data:/var/lib/creature`,
    `--env-file ${roots.envDir}/4.env`, '-e HOME=/home/creature', '-e CREATURE_DATA=/var/lib/creature', 'localhost/creature node /home/creature/engine/src/main.ts',
  ]) assert.ok(s.includes(part), part)
  assert.ok(runArgs(pathsOf(roots, 4), e, { image: 'x', kind: 'podman', memoryLimit: true, memoryGb: 4 }).join(' ').includes('--memory 4g'), 'one whose person gave it a larger room')
  const d = runArgs(pathsOf(roots, 4), e, { image: 'x', kind: 'docker', memoryLimit: false, memoryGb: 4 }).join(' ')
  assert.ok(!d.includes('mask=') && !d.includes('--memory'), d)
})

test('starting creates its network once and a fresh container, and records it; stopping holds it; disabling removes the container but not its folders', () => {
  const { roots, host, calls, state } = world()
  const e = addCreature(roots.keeperData, 1)
  const ops = host.ops(e.id)
  ops.creatureDir(pathsOf(roots, e.id).home)
  ops.enableStart()
  assert.ok(calls.some((c) => c.args.join(' ') === 'network create --subnet 10.90.2.0/24 --gateway 10.90.2.1 creature-2'))
  ops.enableStart()
  assert.equal(calls.filter((c) => c.args[0] === 'network' && c.args[1] === 'create').length, 1, 'the network is made once')
  assert.deepEqual(readRegistry(roots.keeperData).map((c) => [c.enabled, c.containerId]), [[true, 'c0ffee']])
  assert.equal(ops.active(), true)
  ops.stop()
  assert.equal(ops.active(), false)
  host.supervise()
  assert.equal(ops.active(), false, 'a stopped creature is held until it is started')
  const before = calls.length
  host.service(e.id, 'start')
  assert.equal(ops.active(), true)
  // a start makes the container anew, so it takes its env file (a Claude login) as it is now
  assert.deepEqual(calls.slice(before).map((c) => c.args.slice(0, 2).join(' ')).filter((a) => a !== 'inspect --format' && a !== 'network inspect'), ['rm -f', 'run -d'])
  ops.disable()
  assert.equal(state.exists.has('creature-2'), false)
  assert.deepEqual(readRegistry(roots.keeperData).map((c) => [c.enabled, c.containerId]), [[false, null]])
  assert.ok(existsSync(pathsOf(roots, e.id).home))
})

test('the supervisor restarts an enabled creature that stopped, after its guard; a disabled one stays down', () => {
  const { roots, host, state, guards } = world()
  const e = addCreature(roots.keeperData, 1)
  host.ops(e.id).enableStart()
  state.running.delete('creature-2')
  host.supervise()
  assert.deepEqual(guards, ['2'])
  assert.equal(state.running.has('creature-2'), true)
  host.supervise()
  assert.deepEqual(guards, ['2'], 'a running creature is left alone')
  host.ops(e.id).disable()
  host.supervise()
  assert.equal(state.running.has('creature-2'), false)
})

test('its engine is cloned and installed in a throwaway container as its own uid, from the bundle', async () => {
  const { roots, host, calls } = world()
  const e = addCreature(roots.keeperData, 1)
  const p = pathsOf(roots, e.id)
  await host.ops(e.id).freshEngine(p.engine)
  const c = calls.find((x) => x.args[0] === 'run' && x.args.includes('--rm'))!.args.join(' ')
  assert.ok(c.includes('--user 60002:60002'), c)
  // from its own copy: the kept bundle is readable by the keeper alone, and the copy is gone afterwards
  assert.ok(c.includes(`${join(p.home, '.engine.bundle')}:/tmp/engine.bundle:ro`), c)
  assert.equal(existsSync(join(p.home, '.engine.bundle')), false)
  assert.ok(c.includes('git clone -q -b main /tmp/engine.bundle /home/creature/engine'), c)
  assert.ok(c.includes('npm ci --omit=dev'), c)
  // the bundle brings the tag of its very first version along: a new creature can only fall back to the one it is born with
  assert.ok(c.includes('git -C /home/creature/engine tag -f last-good'), c)
  // on its own network and as bare as its living container: what its package.json runs reaches only the internet
  for (const part of ['--network creature-2', '--cap-drop=ALL', '--security-opt no-new-privileges', '--pids-limit 512']) assert.ok(c.includes(part), part)
  assert.ok(calls.findIndex((x) => x.args.join(' ').startsWith('network create')) < calls.findIndex((x) => x.args.includes('--rm')), 'its network is made first')
})

test('its folders are made for it, its env file is root-only, and its config and limits are seeded once', () => {
  const { roots, host } = world()
  const e = addCreature(roots.keeperData, 1)
  const umask = process.umask(0o007) // as keeper-helper.service
  try { host.prepare(e.id) } finally { process.umask(umask) }
  const p = pathsOf(roots, e.id)
  for (const d of [p.home, p.data, join(p.data, 'control'), p.keeper]) assert.ok(existsSync(d), d)
  assert.equal(statSync(p.envFile).mode & 0o777, 0o600)
  // the board, on its own network's gateway, with a token of its own
  assert.match(readFileSync(p.envFile, 'utf8'), /^BOARD_URL=http:\/\/10\.90\.2\.1:8090\nBOARD_TOKEN=[0-9a-f]{64}\n$/)
  // its data is read by the keeper's group, through a setgid folder; its home is its own
  assert.equal(statSync(p.data).mode & 0o7777, 0o2750)
  assert.equal(statSync(p.home).mode & 0o7777, 0o700)
  // its own folder is passed through, by it and by the keeper's group, whatever the helper's umask
  assert.equal(statSync(p.root).mode & 0o7777, 0o711)
  assert.equal(statSync(roots.creaturesDir).mode & 0o7777, 0o755)
  // its record is written by the keeper's services, through their group
  assert.equal(statSync(p.keeper).mode & 0o7777, 0o2770)
  const cfg = JSON.parse(readFileSync(join(p.data, 'config.json'), 'utf8'))
  assert.deepEqual(cfg, { homeDir: '/home/creature/home', timeZone: 'Europe/Berlin', utilizationScale: 100 })
  assert.equal(statSync(join(p.data, 'config.json')).mode & 0o777, 0o644, 'the web app reads its time zone there')
  writeFileSync(join(p.data, 'config.json'), '{"homeDir":"/x"}')
  host.prepare(e.id)
  assert.equal(readFileSync(join(p.data, 'config.json'), 'utf8'), '{"homeDir":"/x"}')
  updateEntry(roots.keeperData, e.id, { enabled: true })
})

test('a note made by the helper leaves its events writable by the keeper group', () => {
  const { roots, host } = world()
  const e = addCreature(roots.keeperData, 1)
  const p = pathsOf(roots, e.id)
  mkdirSync(p.keeper, { recursive: true })
  host.ops(e.id).note('born')
  assert.equal(statSync(join(p.keeper, 'events.db')).mode & 0o777, 0o660)
})

test('shared packages: every creature sees them read-only, and they are fetched where nobody lives, with nothing else of this computer', async () => {
  const { roots, host, calls } = world(), e = addCreature(roots.keeperData, 1)
  host.ops(e.id).creatureDir(pathsOf(roots, e.id).home); host.ops(e.id).enableStart()
  assert.ok(calls.some((c) => c.args[0] === 'run' && c.args.join(' ').includes(`-v ${host.packages}:/opt/packages:ro`)))
  assert.equal(statSync(host.packages).mode & 0o777, 0o755)
  await host.fetch('/tmp/new', 'npm ci')
  const run = calls.at(-1)!.args, mounts = run.flatMap((a, i) => (a === '-v' ? [run[i + 1]] : []))
  assert.deepEqual(mounts, ['/dev/null:/usr/bin/git:ro', '/tmp/new:/out']); assert.deepEqual(run.slice(-3), ['sh', '-c', 'npm ci'])
  for (const part of ['--rm', '--network creature-0', '--cap-drop=ALL', '--security-opt no-new-privileges', '--memory 2g']) assert.ok(run.join(' ').includes(part), part)
  assert.ok(!run.includes('--env-file'))
})
