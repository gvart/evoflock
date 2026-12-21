import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { addCreature, pathsOf, readRegistry, updateEntry, type Roots } from '../src/creatures.ts'
import { containerHost, runArgs, type Runner } from '../src/container.ts'

function world(kind: 'podman' | 'docker' = 'podman') {
  const root = mkdtempSync(join(tmpdir(), 'ctr-'))
  const roots: Roots = { keeperData: join(root, 'keeper'), creaturesDir: join(root, 'creatures'), envDir: join(root, 'etc'), livesDir: join(root, 'lives') }
  mkdirSync(roots.keeperData, { recursive: true })
  const calls: { args: string[]; env?: Record<string, string> }[] = []
  const state = { running: new Set<string>(), exists: new Set<string>(), failRun: false }
  const answer = (args: string[]): string => {
    const [verb, ...rest] = args
    const name = rest.at(-1)!
    if (verb === 'inspect') {
      const n = rest[rest.length - 1]!
      if (!state.exists.has(n)) throw new Error('no such container')
      return state.running.has(n) ? 'true 4242' : 'false 0'
    }
    if (verb === 'run' && rest.includes('-d')) {
      const n = rest[rest.indexOf('--name') + 1]!
      state.exists.add(n); state.running.add(n)
      return 'c0ffee\n'
    }
    if (verb === 'start') { state.running.add(name); return '' }
    if (verb === 'stop') { state.running.delete(name); return '' }
    if (verb === 'rm') { state.exists.delete(name); state.running.delete(name); return '' }
    if (verb === 'network' && rest[0] === 'inspect' && !state.exists.has(`net:${name}`)) throw new Error('missing')
    if (verb === 'network' && rest[0] === 'create') state.exists.add(`net:${name}`)
    return ''
  }
  const runner: Runner = {
    kind,
    run: (args, o) => { calls.push({ args, env: o?.env }); return answer(args) },
    runAsync: async (args, o) => { calls.push({ args, env: o?.env }); if (state.failRun) throw new Error('failed'); return answer(args) },
  }
  const bundle = join(root, 'engine.bundle')
  writeFileSync(bundle, 'bundle')
  const guards: string[] = []
  const host = containerHost({ roots, runner, image: 'localhost/creature', bundle, keeperGid: 990, memoryLimit: true, timeZone: 'Europe/Berlin', config: { utilizationScale: 100 }, guard: (id) => { guards.push(String(id)) } })
  return { root, roots, calls, state, runner, host, guards }
}

test('a container creature runs as its own uid, limited, with its home and data, its secret file and its own network', () => {
  const { roots } = world()
  const e = { id: 4, runtime: 'container' as const, uid: 60004, createdAt: 0, enabled: true, containerId: null }
  const a = runArgs(pathsOf(roots, 4), e, { image: 'localhost/creature', kind: 'podman', memoryLimit: true })
  const s = a.join(' ')
  for (const part of [
    'run -d --name creature-4 --hostname creature-4 --init --restart=no --user 60004:60004',
    '--cpus 2', '--memory 2g', '--pids-limit 512', '--network creature-4', '--cap-drop=ALL', '--security-opt no-new-privileges',
    '--security-opt mask=/sys/class/drm', `-v ${roots.creaturesDir}/4/home:/home/creature`, `-v ${roots.creaturesDir}/4/data:/var/lib/creature`,
    `--env-file ${roots.envDir}/4.env`, '-e HOME=/home/creature', '-e CREATURE_DATA=/var/lib/creature', 'localhost/creature node /home/creature/engine/src/main.ts',
  ]) assert.ok(s.includes(part), part)
  const d = runArgs(pathsOf(roots, 4), e, { image: 'x', kind: 'docker', memoryLimit: false }).join(' ')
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
  host.service(e.id, 'start')
  assert.equal(ops.active(), true)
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
  assert.ok(c.includes(`:/tmp/engine.bundle:ro`), c)
  assert.ok(c.includes('git clone -q -b main /tmp/engine.bundle /home/creature/engine'), c)
  assert.ok(c.includes('npm ci --omit=dev'), c)
})

test('its folders are made for it, its env file is root-only, and its config and limits are seeded once', () => {
  const { roots, host } = world()
  const e = addCreature(roots.keeperData, 1)
  host.prepare(e.id)
  const p = pathsOf(roots, e.id)
  for (const d of [p.home, p.data, join(p.data, 'control'), p.keeper]) assert.ok(existsSync(d), d)
  assert.equal(statSync(p.envFile).mode & 0o777, 0o600)
  const cfg = JSON.parse(readFileSync(join(p.data, 'config.json'), 'utf8'))
  assert.deepEqual(cfg, { homeDir: '/home/creature/home', timeZone: 'Europe/Berlin', utilizationScale: 100 })
  writeFileSync(join(p.data, 'config.json'), '{"homeDir":"/x"}')
  host.prepare(e.id)
  assert.equal(readFileSync(join(p.data, 'config.json'), 'utf8'), '{"homeDir":"/x"}')
  updateEntry(roots.keeperData, e.id, { enabled: true })
})
