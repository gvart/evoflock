import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Roots } from '../../src/creatures.ts'
import { engineAt } from './life.ts'
import { containerHost, type ContainerHostOptions, type Runner } from '../../src/container.ts'

export function containerWorld(kind: 'podman' | 'docker' = 'podman', over: Partial<ContainerHostOptions> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ctr-'))
  const roots: Roots = { keeperData: join(root, 'keeper'), creaturesDir: join(root, 'creatures'), envDir: join(root, 'etc'), livesDir: join(root, 'lives') }
  mkdirSync(roots.keeperData, { recursive: true })
  const calls: { args: string[]; env?: Record<string, string> }[] = []
  const state = { running: new Set<string>(), exists: new Set<string>(), failRun: false, oldImage: false }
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
    // an image made before the program was part of it
    if (verb === 'run' && rest.includes('test') && state.oldImage) throw Object.assign(new Error('exit 1'), { status: 1 })
    if (verb === 'run' && rest.some((a) => a.startsWith('git clone'))) { engineAt(rest.find((a) => a.endsWith(':/home/creature'))!.split(':')[0]!); return '' }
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
  const locked: string[] = []
  const host = containerHost({ roots, runner, image: 'localhost/creature', bundle, keeperGid: 990, memoryLimit: true, timeZone: 'Europe/Berlin', config: { utilizationScale: 100 }, guard: (id) => { guards.push(String(id)) }, boardPort: 8090, lockDown: (dir) => { locked.push(dir) }, ...over })
  return { root, roots, calls, state, runner, host, guards, locked }
}

