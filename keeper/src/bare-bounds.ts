import { execFileSync } from 'node:child_process'
import { chmodSync, chownSync, existsSync, lstatSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isOff, type Bound } from './bounds.ts'
import { boundEnv } from './container.ts'

/** What is switched off for creature 1, which lives on this computer itself. Its service is told by a file of systemd's, and
 *  its right to become root is laid aside: whoever has that can undo everything else. */
export type BareHost = {
  /** where the rules of the wall are kept, and what is laid aside */
  keep: string
  /** the folder of the service's own additions */
  dropIn: string
  sudoers: string
  /** its table of programs that run by the clock */
  crontab: string
  home: string; data: string; owner: { uid: number; gid: number }
  relayPort: number
  /** runs systemctl */
  systemctl(args: string[]): void
  /** what it may do as root, in the words of sudo; '' for nothing */
  rights(): string
}

export const RULES = 'limits.nft'
/** Where its engine may write without commands; its home itself it can only read. */
export const WRITES = ['home', 'canvas', 'face', '.claude'] as const

export function dropInText(b: Bound, h: Pick<BareHost, 'keep' | 'home' | 'data' | 'relayPort'>, fixed: string | null): string {
  const out = ['# Written by the helper from what is switched off on the Safety page; it is made anew each time.', '[Service]', 'NoNewPrivileges=yes']
  for (const [k, v] of Object.entries(boundEnv(b, '127.0.0.1', h.relayPort))) out.push(`Environment=${k}=${v}`)
  const wall = isOff(b, 'internet') ? [`ExecStartPre=+/usr/sbin/nft -f ${join(h.keep, RULES)}`] : []
  if (isOff(b, 'commands')) {
    if (!fixed) throw new Error('there is no engine for a creature without commands')
    out.push(
      // the guard sets its own engine back, which does not run now
      'ExecStartPre=', ...wall, 'ExecStart=', `ExecStart=/usr/bin/node ${fixed}/src/main.ts`,
      'ProtectSystem=strict', 'ProtectHome=read-only', 'PrivateTmp=yes', 'InaccessiblePaths=-/usr/bin/git',
      `Environment=CLAUDE_CONFIG_DIR=${join(h.home, '.claude')}`,
      ...[...WRITES.map((d) => join(h.home, d)), h.data].map((d) => `ReadWritePaths=${d}`))
  } else out.push(...wall)
  return `${out.join('\n')}\n`
}

const there = (f: string) => lstatSync(f, { throwIfNoEntry: false }) !== undefined
/** Lays a file aside, or puts it back. */
function shift(from: string, to: string): void {
  if (!there(from)) return
  mkdirSync(dirname(to), { recursive: true })
  // what is aside is the first one: a second was put there by a new installation
  if (there(to)) return rmSync(from, { force: true })
  // within /etc both are on one disk; the table of the clock may not be
  try { renameSync(from, to) } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err
    execFileSync('cp', ['-a', from, to], { stdio: 'ignore', timeout: 10_000 })
    rmSync(from)
  }
}
export const asideOf = (keep: string) => ({ sudoers: join(keep, 'creature-sudoers'), crontab: join(keep, 'creature-crontab') })

/** Brings this computer in line with what is off. It holds from its next start on, which the caller sees to. */
export function applyBare(h: BareHost, b: Bound | null, fixed: string | null): void {
  const aside = asideOf(h.keep), file = join(h.dropIn, 'bounds.conf')
  const fixedOne = isOff(b, 'commands')
  // rather too little than too much, should this end half way
  if (b) shift(h.sudoers, aside.sudoers)
  if (fixedOne) shift(h.crontab, aside.crontab)
  if (b) {
    if (fixedOne) for (const d of WRITES) {
      const dir = join(h.home, d)
      if (there(dir)) continue
      mkdirSync(dir)
      chownSync(dir, h.owner.uid, h.owner.gid)
    }
    mkdirSync(h.dropIn, { recursive: true, mode: 0o755 })
    writeFileSync(`${file}.tmp`, dropInText(b, h, fixed))
    chmodSync(`${file}.tmp`, 0o644)
    renameSync(`${file}.tmp`, file)
  } else rmSync(file, { force: true })
  h.systemctl(['daemon-reload'])
  if (!fixedOne) shift(aside.crontab, h.crontab)
  if (!b) shift(aside.sudoers, h.sudoers)
}

/** What a page has to say, because it cannot be made sure of here. `before`: it could do everything on this computer until
 *  then, and what it set up can go on. `admin`: it may still do something as root. `names`: a service of this computer looks
 *  up addresses for everyone. */
export type Doubt = 'before' | 'admin' | 'names'
export function doubts(h: Pick<BareHost, 'rights'>, b: Bound | null, resolver = existsSync('/run/systemd/resolve/io.systemd.Resolve')): Doubt[] {
  if (!b) return ['before']
  let rights = 'unknown'
  try { rights = h.rights() } catch { /* nobody can say */ }
  return ['before', ...(rights ? ['admin' as const] : []), ...(isOff(b, 'internet') && resolver ? ['names' as const] : [])]
}
