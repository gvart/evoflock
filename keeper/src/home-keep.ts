import { spawn } from 'node:child_process'
import { closeSync, openSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Owner } from './creature-fs.ts'
import { WORK } from './home-files.ts'
import { Refused } from './minds.ts'

/** The home folder of one that is kept as it is, kept too: packed when its person asks for that, and put back whenever its
 *  mind is, so that every job finds the same files. The pack lies beside its versions, where the creature cannot write.
 *  All that touches its files runs as the creature: nothing here can write where it could not.
 *  Only its home folder (~/home) is kept. What it writes elsewhere under its own user stays. */

const PATH = '/usr/local/bin:/usr/bin:/bin'
/** A home larger than this is not kept: it would be copied after every job. */
export const MAX_HOME = 200 * 1024 * 1024
/** The creature can pause a process of its own user: none is waited for longer than this. */
const WAIT_MS = 120_000
export const homePack = (backupDir: string, version: string): string => join(backupDir, `home-${version.replace(/\.db$/, '')}.tar`)
export const TOO_BIG = `its home folder is over ${MAX_HOME / 1024 / 1024} MB, too much to put back after every job`

function wait(p: ReturnType<typeof spawn>, signal: AbortSignal, what: string): Promise<void> {
  let trouble = ''
  p.stderr?.on('data', (b: Buffer) => { trouble = (trouble + b.toString()).slice(-2000) })
  return new Promise<void>((resolve, reject) => {
    p.on('error', (err) => { if (!signal.aborted) reject(err) })
    // when it was ended, `close` still comes: only then nothing of it writes any more
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(signal.aborted ? `${what} took too long` : `${what} failed: ${trouble.trim().split('\n').pop() || `tar ended with ${code}`}`))))
  })
}
const as = (o: Owner) => ({ uid: o.uid, gid: o.gid, env: { PATH }, killSignal: 'SIGKILL' as const })

/** What does not go along to another agent: what looks like a sign-in, and what is made again from the rest. */
export const STAYS = ['.env', '.env.*', '*.env', '*.pem', '*.key', '*.token', 'id_rsa*', 'id_ed25519*', '.ssh', '.netrc', '.npmrc', 'accounts.json', 'secrets*', 'credentials*', 'passwords*', 'token.*', 'tokens.*', 'node_modules', '.venv', 'venv', '.cache']

/** Packs its home folder as it is now. The creature reads its own files; what it gives is written here, by us, and no more of
 *  it than `most`. */
export async function packHome(owner: Owner, creatureHome: string, file: string, most = MAX_HOME, stays: string[] = []): Promise<void> {
  const home = join(creatureHome, WORK), tmp = `${file}.tmp`
  if (!statSync(home, { throwIfNoEntry: false })?.isDirectory()) throw new Refused(409, 'it has no home folder yet')
  const stop = new AbortController(), late = AbortSignal.timeout(WAIT_MS), signal = AbortSignal.any([late, stop.signal])
  const fd = openSync(tmp, 'w', 0o640)
  let big = false
  try {
    // the limit is the file's own: a tar that goes on writing is ended by the system
    const p = spawn('sh', ['-c', `ulimit -f ${Math.ceil(most / 512)}; h="$1"; shift; exec tar -C "$h" "$@" -cf - .`, 'sh', home, ...stays.map((s) => `--exclude=${s}`)], { ...as(owner), stdio: ['ignore', fd, 'pipe'], signal })
    await wait(p, signal, 'packing its home folder').catch((err) => { big = statSync(tmp).size >= most - 512 * 20; throw err })
  } catch (err) {
    rmSync(tmp, { force: true })
    throw big ? new Refused(409, TOO_BIG) : err
  } finally { closeSync(fd) }
  renameSync(tmp, file)
}

const EMPTY = `const fs = require('fs'), path = require('path'), home = process.argv[1];
const st = fs.lstatSync(home);
if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('its home is not a plain folder');
for (const f of fs.readdirSync(home)) fs.rmSync(path.join(home, f), { recursive: true, force: true });`

/** Puts its home folder back as it was packed: what is there now goes, what was there comes. As the creature, which can
 *  write nowhere else. */
export async function unpackHome(owner: Owner, creatureHome: string, file: string, /** what was put away is read-only; whoever gets it back may write in it */ write = false): Promise<void> {
  const home = join(creatureHome, WORK)
  const fd = openSync(file, 'r')
  try {
    const signal = AbortSignal.timeout(WAIT_MS)
    await wait(spawn(process.execPath, ['-e', EMPTY, home], { ...as(owner), stdio: ['ignore', 'ignore', 'pipe'], signal }), signal, 'emptying its home folder')
    // names that lead out of the folder are refused by tar itself; links are put back as links, and nothing is followed
    await wait(spawn('tar', ['-C', home, '-xpf', '-', '--no-same-owner'], { ...as(owner), stdio: [fd, 'ignore', 'pipe'], signal }), signal, 'putting its home folder back')
    if (write) await wait(spawn('chmod', ['-R', 'u+rwX', home], { ...as(owner), stdio: ['ignore', 'ignore', 'pipe'], signal }), signal, 'giving its files back')
  } finally { closeSync(fd) }
}
