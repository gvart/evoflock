import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Environments, nameHere, placeHere } from './environments.ts'
import { isLater, versionHere } from './house-parts.ts'

/** A version as releases are named, without the v: three numbers. */
export const isVersion = (v: unknown): v is string => typeof v === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v)

/** How an upgrade that was asked for stands. Nothing is kept of one that came to its end: update-keeper.sh takes the file away
 *  once all of it is in place and started anew. */
export type Upgrade = { to: string; state: 'running' | 'failed'; at: number; error?: string }
export type UpgradeCommand = { do: 'upgrade'; version: string }
/** Takes Evoflock off this computer for good, with everybody who lives here (deploy/remove.sh). */
export type EraseCommand = { do: 'erase'; name: string }
/** What a computer says of its version, beside what machine it is (GET /api/machine). */
export type Versioned = { version: string | null; upgrades: boolean; upgrade: Upgrade | null }

/** The unit that the helper starts an upgrade in, named after when that was. */
export const upgradeUnit = (at: number) => `evoflock-upgrade-${at}`
/** What the helper writes into the keeper's log before it starts one, so that "Said vs did" knows whose doing it is. */
export const upgradeNote = (version: string, at: number) => `upgrade to ${version} asked for, in ${upgradeUnit(at)}.service`
/** The unit that such a note names; null for any other note. */
export const unitOfNote = (text: unknown): string | null => (typeof text === 'string' ? /^upgrade to [\d.]+ asked for, in (evoflock-upgrade-\d+\.service)$/.exec(text)?.[1] ?? null : null)

/** Longer than this and an upgrade that never said how it ended has failed. */
export const TOO_LONG_MS = 45 * 60_000
const file = (dir: string) => join(dir, 'upgrade.json')
const HALF = 'It was cut off near its end, so a part of it may be older still. Do it once more.'

/** Names the time since this computer was last started; null where the system doesn't say. */
export function bootHere(path = '/proc/sys/kernel/random/boot_id'): string | null { try { return readFileSync(path, 'utf8').trim() || null } catch { return null } }

/** What is written down of the last upgrade asked for here; null when none is running and none failed. */
export function readUpgrade(dir: string, now: number, here: string | null = versionHere(), boot: string | null = bootHere()): Upgrade | null {
  let v: Record<string, unknown>
  try { v = JSON.parse(readFileSync(file(dir), 'utf8')) } catch { return null }
  if (!isVersion(v?.to) || typeof v.at !== 'number' || (v.state !== 'running' && v.state !== 'failed')) return null
  // a later one is here, which came in another way
  if (here && isLater(here, v.to)) return null
  // its files came early on, others after them: with the file still there, nobody knows whether all of it is in place
  const there = here === v.to
  const error = typeof v.error === 'string' ? v.error.slice(0, 600) : undefined
  // nothing that ran before the computer was started anew runs still
  if (v.state === 'running' && boot && typeof v.boot === 'string' && v.boot !== boot) return { to: v.to, state: 'failed', at: v.at, error: there ? HALF : 'That computer was started anew while it was being upgraded. Try again.' }
  if (v.state === 'running' && now - v.at > TOO_LONG_MS) return { to: v.to, state: 'failed', at: v.at, error: there ? HALF : 'It did not come to an end. Run the install command on that computer to see why.' }
  return { to: v.to, state: v.state, at: v.at, ...(error ? { error } : {}) }
}
export function writeUpgrade(dir: string, u: Upgrade, boot: string | null = bootHere()): void {
  mkdirSync(dir, { recursive: true })
  const tmp = `${file(dir)}.tmp`
  writeFileSync(tmp, JSON.stringify({ ...u, ...(boot ? { boot } : {}) }), { mode: 0o644 })
  chmodSync(tmp, 0o644)
  renameSync(tmp, file(dir))
}

/** Whether this computer can bring itself to a newer version when asked: one where Evoflock runs on the system itself,
 *  with systemd to run the installer beside the services it starts anew. A container is made anew by what made it. */
export function upgradesHere(env: NodeJS.ProcessEnv = process.env, root = '/'): boolean {
  if (env.EVOFLOCK_UPGRADES === '1') return true
  if (env.EVOFLOCK_UPGRADES === '0') return false
  return placeHere(env, root) === 'system' && existsSync(join(root, 'run/systemd/system')) && existsSync(join(root, 'opt/keeper/src/main-upgrade.ts'))
}

/** Where the house can take itself off its computer: installed on the system itself, with the script for it beside the
 *  programs (install.sh and update-keeper.sh put it there). */
export const ERASER = 'opt/keeper/remove.sh'
export function erasesHere(env: NodeJS.ProcessEnv = process.env, root = '/'): boolean {
  if (env.EVOFLOCK_ERASES === '1') return true
  if (env.EVOFLOCK_ERASES === '0') return false
  return placeHere(env, root) === 'system' && existsSync(join(root, 'run/systemd/system')) && existsSync(join(root, ERASER))
}
/** Whether what was typed is the name this computer has on the page: yours for it, else its own. Asked again by the
 *  helper, so that no command without the name erases anything. */
export function isNameHere(name: unknown, dir: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const here = new Environments(dir).list({ kind: placeHere(env), machine: null, called: nameHere(env) }, [], new Map())[0]!
  return typeof name === 'string' && name.trim() !== '' && name.trim() === (here.name ?? here.called)
}

export const versioned = (dir: string, now: number): Versioned => ({ version: versionHere(), upgrades: upgradesHere(), upgrade: readUpgrade(dir, now) })
/** Reads what another computer said of its version; one from before it could say gives nulls. */
export function cleanVersioned(v: unknown): Versioned {
  const x = (v ?? {}) as Record<string, unknown>, u = (x.upgrade ?? null) as Record<string, unknown> | null
  const upgrade: Upgrade | null = u && isVersion(u.to) && (u.state === 'running' || u.state === 'failed') && typeof u.at === 'number'
    ? { to: u.to, state: u.state, at: u.at, ...(typeof u.error === 'string' ? { error: u.error.slice(0, 600) } : {}) } : null
  return { version: isVersion(x.version) ? x.version : null, upgrades: x.upgrades === true, upgrade }
}

export class NoUpgrade extends Error { readonly status: number; constructor(status: number, m: string) { super(m); this.status = status } }

/** Starts an upgrade of this computer, as root. `run` starts the installer beside this program and returns at once.
 *  Only to a later version than the one here, or to finish one that was cut off, and one at a time. */
export function startUpgrade(o: { version: unknown; dir: string; now: number; here?: string | null; can?: boolean; run: (version: string) => void }): Upgrade {
  const here = o.here === undefined ? versionHere() : o.here
  if (!isVersion(o.version)) throw new NoUpgrade(400, 'version must be one such as 0.12.0')
  if (!(o.can ?? upgradesHere())) throw new NoUpgrade(409, 'This computer cannot upgrade itself. Run the install command on it.')
  const was = readUpgrade(o.dir, o.now, here)
  // the same one again where it was cut off on its way
  if (here && !isLater(o.version, here) && !(was?.state === 'failed' && was.to === here && o.version === here)) throw new NoUpgrade(409, `It runs ${here} already.`)
  if (was?.state === 'running') throw new NoUpgrade(409, 'An upgrade is running there already.')
  const u: Upgrade = { to: o.version, state: 'running', at: o.now }
  writeUpgrade(o.dir, u)
  try { o.run(o.version) } catch (err) {
    const failed: Upgrade = { ...u, state: 'failed', error: (err as Error).message.slice(0, 600) }
    writeUpgrade(o.dir, failed)
    throw new NoUpgrade(500, failed.error!)
  }
  return u
}

const REPO = 'gvart/evoflock'
/** The newest release there is, as GitHub says; asked at most every six hours, and once an hour while it can't be reached.
 *  Never waited for: what was last heard is given, and null before the first answer. */
export class Newest {
  private version: string | null = null
  private at = -Infinity
  private asking = false
  private readonly o: { fetch: typeof fetch; now: () => number }
  constructor(o: { fetch?: typeof fetch; now?: () => number } = {}) { this.o = { fetch: o.fetch ?? fetch, now: o.now ?? Date.now } }
  get(): string | null {
    const now = this.o.now()
    if (!this.asking && now - this.at > (this.version ? 6 : 1) * 3600_000) { this.at = now; void this.ask() }
    return this.version
  }
  async ask(): Promise<void> {
    this.asking = true
    try {
      const r = await this.o.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'evoflock' }, signal: AbortSignal.timeout(15_000) })
      const tag = r.ok ? ((await r.json()) as { tag_name?: unknown }).tag_name : null
      const v = typeof tag === 'string' ? tag.replace(/^(evoflock-)?v/, '') : null
      if (isVersion(v)) this.version = v
    } catch { /* it keeps what it last heard */ } finally { this.asking = false }
  }
}
