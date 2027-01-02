import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { createReadStream, existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { HALVES } from './version-list.ts'
import { groupId } from './models.ts'
import type { Owner } from './creature-fs.ts'
import type { Roots } from './creatures.ts'

/** Where a house is on this computer: all that its file holds, and where that goes again. */
export type Places = {
  roots: Roots
  /** creature 1, which lives on the computer itself. `can`: whether one could live here */
  one: { can: boolean; home: string; data: string; env: string }
  models: string; accounts: string; connections: string
  /** the keys to the last two */
  keys: string
  /** what the relay has counted */
  relay: string
}

/** The folder of the files that are made, brought and on their way. It is in none of them. */
export const movingDir = (p: Places) => join(p.roots.keeperData, 'moving')
export const MADE = 'house.evoflock', COMING = 'coming.evoflock', ARRIVED = 'arrived.json', FAILED = 'failed.json', SETTLING = 'settling', FOLLOW = 'follow-engine'
/** What waits to be unpacked, with the key of its file: only root gets into that folder. */
export const markerFile = (p: Places) => join(p.roots.envDir, 'moving-in.json')
export type Marker = { key: string; /** when it was saved */ at: number; tries: number; passwordChanged: boolean; /** whose homes and minds are in it */ creatures: Guest[] }

/** Somebody in the file, as the page shows them before they move in. `awake`: not paused by its person when it was saved. */
export type Guest = { id: number; name: string | null; uid: number | null; bornAt: number; awake: boolean; colours?: string[] }
export type Manifest = { kind: 'house'; v: 1; at: number; moving: boolean; creatures: Guest[]; /** how many lives are over */ gone: number
  /** the version of the program that made it: minds from a later one cannot be opened by an earlier */
  version: string | null }

/** The version this is; null when nobody says. */
export const versionHere = (): string | null => { try { const v = (JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as { version?: unknown }).version; return typeof v === 'string' ? v : null } catch { return null } }
export const isLater = (a: string, b: string): boolean => a.localeCompare(b, 'en', { numeric: true }) > 0

/** Who a folder belongs to. */
export type Of = 'keeper' | 'lives' | 'models' | 'accounts' | 'connections' | 'keys' | 'env' | 'relay' | 'data' | 'home' | 'one-env'

const PATH = '/usr/local/bin:/usr/bin:/bin'
const STILL_MS = 10 * 60_000
/** As its own user where there is a choice: only root has one. */
const as = (who?: Owner | null) => (who && process.getuid?.() === 0 ? { uid: who.uid, gid: who.gid } : {})
/** How it ended, with the last of what it said. It is ended when nothing moves for long: a creature can hold a program of its own user. */
function ended(p: ChildProcess, fine: number[], what: string): { over: Promise<void>; moved(): void } {
  let said = '', last = Date.now()
  p.stderr!.on('data', (b: Buffer) => { said = (said + b.toString()).slice(-4000) })
  const watch = setInterval(() => { if (Date.now() - last > STILL_MS) p.kill('SIGKILL') }, 5_000)
  const over = new Promise<void>((resolve, reject) => {
    p.on('error', reject)
    p.on('close', (code) => { clearInterval(watch); if (code !== null && fine.includes(code)) resolve(); else reject(new Error(`${what}: ${said.trim().split('\n').slice(-3).join('; ') || `ended with ${code}`}`)) })
  })
  over.catch(() => { /* whoever asks hears of it */ })
  return { over, moved: () => { last = Date.now() } }
}

export type TarOptions = { who?: Owner | null; /** only these names in it */ names?: string[]; /** these files and folders are left out */ without?: string[]; /** and all that are called so, wherever they are */ never?: string[] }

/** All that is in a folder, as a tar. Files may change or go while it is read: a creature may be awake. */
export async function* pack(dir: string, o: TarOptions = {}): AsyncGenerator<Buffer> {
  // in one order and without the times of reading: what did not change is the same bytes the next time
  const p = spawn('tar', ['-c', '-S', '--format=posix', '--sort=name', '--pax-option=exthdr.name=%d/PaxHeaders/%f,delete=atime,delete=ctime', '--one-file-system', '--ignore-failed-read', '-C', dir,
    '--anchored', '--no-wildcards', ...(o.without ?? []).map((f) => `--exclude=./${f}`),
    '--no-anchored', '--wildcards', ...(o.never ?? []).map((f) => `--exclude=${f}`),
    ...(o.names ? o.names.map((n) => `./${n}`) : ['.'])], { ...as(o.who), cwd: '/', env: { PATH, LC_ALL: 'C' }, stdio: ['ignore', 'pipe', 'pipe'] })
  // 1: something changed while it was read
  const { over, moved } = ended(p, [0, 1], 'the files could not be read')
  try {
    for await (const b of p.stdout as AsyncIterable<Buffer>) { yield b; moved() }
    await over
  } finally { p.kill('SIGKILL') }
}

/** The other way round. The folder must be there. */
/** `without`: names at the top that are not taken from the file, whatever it has. */
export async function unpack(dir: string, data: AsyncIterable<Buffer>, who?: Owner | null, without: string[] = []): Promise<void> {
  const p = spawn('tar', ['-x', '-p', '-S', '-C', dir, '--anchored', '--no-wildcards', ...without.flatMap((f) => [`--exclude=./${f}`, `--exclude=${f}`])], { ...as(who), cwd: '/', env: { PATH, LC_ALL: 'C' }, stdio: ['pipe', 'ignore', 'pipe'] })
  const { over, moved } = ended(p, [0], 'the files could not be written')
  try {
    await pipeline(async function* () { for await (const b of data) { yield b; moved() } }, p.stdin!)
  } catch (err) {
    // it ended first: it says why, or had all it needs, as the last bytes of a tar are only filling
    if (!['EPIPE', 'ERR_STREAM_PREMATURE_CLOSE'].includes((err as NodeJS.ErrnoException).code ?? '')) { p.kill('SIGKILL'); throw err }
  }
  await over
}

// VACUUM INTO: one whole file as of one moment, without what was deleted from it, while others go on writing
const COPY = `const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync(process.argv[1], { readOnly: true });
db.exec('PRAGMA busy_timeout = 30000'); db.prepare('VACUUM INTO ?').run(process.argv[2]); db.close()`
export async function copyDb(file: string, to: string): Promise<void> {
  rmSync(to, { force: true })
  await new Promise<void>((resolve, reject) => {
    execFile(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', COPY, file, to], { env: { PATH }, timeout: 30 * 60_000, maxBuffer: 1024 * 1024 }, (err, _out, said) => (err ? reject(new Error(/^Error: (.*)$/m.exec(said)?.[1] ?? 'it could not be read')) : resolve()))
  })
}
export const readFileParts = (file: string): AsyncIterable<Buffer> => createReadStream(file, { highWaterMark: 256 * 1024 })

/** The databases in the keeper's folder that are written to all the time; those in the backups are not. */
export function liveDbs(keeperData: string): string[] {
  const dbs = (sub: string) => (existsSync(join(keeperData, sub)) ? readdirSync(join(keeperData, sub), { withFileTypes: true }).filter((f) => f.isFile() && f.name.endsWith('.db')).map((f) => join(sub, f.name)) : [])
  const each = existsSync(join(keeperData, 'creatures')) ? readdirSync(join(keeperData, 'creatures')).filter((n) => /^\d+$/.test(n)) : []
  return [...dbs(''), ...dbs('board'), ...each.flatMap((n) => dbs(join('creatures', n)))]
}
/** What of the keeper's folder stays where it is: the password of this house and who is signed in, what it is paired with as somebody else's, what
 *  is made for a moment, and the free model, which is fetched again. */
export const KEEPER_STAYS = ['moving', 'password.json', 'sign-ins.json', 'mirror', 'agent', 'nightly.json', 'kept']
/** Where this home saves itself every night, in the folders of the accounts and of the keys. */
export const NIGHTLY_STAYS = ['nightly.enc', 'nightly.key']
export const KEEPER_NEVER = ['*.db-wal', '*.db-shm', '*.db-journal', '*.gguf*', '*.tmp', ...HALVES]
/** What is fetched again rather than carried: it may be made for another kind of processor. */
export const HOME_WITHOUT = ['engine/node_modules', '.npm/_cacache']
/** The program of creature 1 comes with the computer. */
export const ONE_WITHOUT = ['.local/share/claude', '.local/bin/claude']

/** The numbers this system has for whom the files belong to; null where nobody here can give files away. */
export function accounts(): { keeper: Owner; relay: Owner; root: Owner } | null {
  if (process.getuid?.() !== 0) return null
  const [users, groups] = ['/etc/passwd', '/etc/group'].map((f) => readFileSync(f, 'utf8')) as [string, string]
  const of = (name: string): Owner => { const uid = groupId(users, name), gid = groupId(groups, name); if (uid === null || gid === null) throw new Error(`there is no ${name} on this computer`); return { uid, gid } }
  return { keeper: of('keeper'), relay: of('keeper-relay'), root: { uid: 0, gid: of('keeper').gid } }
}
