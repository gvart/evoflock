import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Proc } from '../../src/proc.ts'

/** The fake "now" the fixture ages processes against. */
export const T0 = 2_000_000_000_000
const DEFAULT_BTIME = T0 / 1000 - 1_000_000

type Spec = Partial<Proc & { ageS: number; flags: number; state: string; startTicks: number }>

/** Writes a fake /proc and passwd under `dir` (rebuilt each call): returns the root to hand to readProcs. */
export function fakeProc(dir: string, procs: Spec[], opts: { bootId?: string; btime?: number } = {}): { proc: string; passwd: string } {
  const proc = join(dir, 'proc')
  const btime = opts.btime ?? DEFAULT_BTIME
  rmSync(proc, { recursive: true, force: true })
  mkdirSync(join(proc, 'sys/kernel/random'), { recursive: true })
  writeFileSync(join(proc, 'sys/kernel/random/boot_id'), (opts.bootId ?? 'boot-1') + '\n')
  writeFileSync(join(proc, 'stat'), `cpu  1 2 3\nbtime ${btime}\nprocesses 99\n`)
  const users = new Map<number, string>([[0, 'root'], [100, 'messagebus'], [1000, 'creature']])
  let next = 100
  for (const p of procs) {
    const pid = p.pid ?? next++
    const uid = p.uid ?? 1000
    const user = p.user ?? users.get(uid) ?? `u${uid}`
    users.set(uid, user)
    const comm = p.comm ?? 'sleep'
    const startedAt = p.startedAt ?? T0 - (p.ageS ?? 3600) * 1000
    const ticks = p.startTicks ?? Math.round((startedAt - btime * 1000) / 10)
    const d = join(proc, String(pid))
    mkdirSync(d)
    const rest = Array.from({ length: 50 }, () => '0')
    rest[0] = p.state ?? 'S'; rest[1] = String(p.ppid ?? 1); rest[6] = String(p.flags ?? 0); rest[19] = String(ticks)
    writeFileSync(join(d, 'stat'), `${pid} (${comm}) ${rest.join(' ')}\n`)
    writeFileSync(join(d, 'status'), `Name:\t${comm}\nUid:\t${uid}\t${uid}\t${uid}\t${uid}\n`)
    const argv = p.argv ?? [comm]
    writeFileSync(join(d, 'cmdline'), argv.map((a) => a + '\0').join(''))
    writeFileSync(join(d, 'cgroup'), p.unit === undefined || p.unit === null ? '0::/\n'
      : `0::/${p.unit.endsWith('.scope') ? 'user.slice/user-1000.slice' : 'system.slice'}/${p.unit}\n`)
  }
  const passwd = join(dir, 'passwd')
  writeFileSync(passwd, [...users].map(([uid, name]) => `${name}:x:${uid}:${uid}::/home/${name}:/bin/sh`).join('\n') + '\n')
  return { proc, passwd }
}
