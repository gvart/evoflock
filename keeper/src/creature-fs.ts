import { execFileSync, spawn } from 'node:child_process'
import { closeSync, constants, fstatSync, openSync, readSync, statSync } from 'node:fs'
import { Invalid } from './settings.ts'

/** The creature's OS user. Everything inside its data and engine folders runs as this user. */
export type Owner = { uid: number; gid: number }

export function resolveOwner(dataDir: string, env: Record<string, string | undefined> = process.env): Owner {
  if (env.CREATURE_UID !== undefined && env.CREATURE_GID !== undefined) return { uid: Number(env.CREATURE_UID), gid: Number(env.CREATURE_GID) }
  const st = statSync(dataDir)
  return { uid: st.uid, gid: st.gid }
}

/** The creature can pause a process of its own user: none is waited for longer than this. */
const WAIT_MS = 10_000
/** Its files did not answer in time: each try holds the helper up as long. */
export class NoAnswer extends Invalid {}
const PATH = '/usr/local/bin:/usr/bin:/bin'

// Runs as the creature. Refuses symlinked or non-directory folders on the way down and a symlinked or
// special target. Writes go to an exclusively created random temp file, then a rename.
const SCRIPT = `
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const [op, target, root, mode] = process.argv.slice(1);
function lst(p) { try { return fs.lstatSync(p) } catch (e) { if (e.code === 'ENOENT') return null; throw e } }
function dirs(create) {
  const rel = path.relative(root, path.dirname(target));
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('path is outside the data folder');
  let cur = root;
  for (const part of rel.split(path.sep).filter(Boolean)) {
    cur = path.join(cur, part);
    const st = lst(cur);
    if (!st) { if (!create) return false; fs.mkdirSync(cur); continue }
    if (st.isSymbolicLink() || !st.isDirectory()) throw new Error(part + ' is not a plain folder');
  }
  return true;
}
if (op === 'write') {
  dirs(true);
  const st = lst(target);
  if (st && (st.isSymbolicLink() || !st.isFile())) throw new Error(path.basename(target) + ' is not a regular file');
  // one that was ended in the middle left its half
  const half = path.basename(target) + '.';
  for (const f of fs.readdirSync(path.dirname(target))) if (f.startsWith(half) && /^[0-9a-f]{12}\\.tmp$/.test(f.slice(half.length))) try { fs.unlinkSync(path.join(path.dirname(target), f)) } catch {}
  const tmp = target + '.' + crypto.randomBytes(6).toString('hex') + '.tmp';
  const fd = fs.openSync(tmp, 'wx', Number(mode));
  try {
    const buf = Buffer.alloc(65536);
    for (;;) {
      let n;
      try { n = fs.readSync(0, buf, 0, buf.length, null) } catch (e) { if (e.code === 'EOF') break; if (e.code === 'EAGAIN') continue; throw e }
      if (n === 0) break;
      fs.writeSync(fd, buf, 0, n);
    }
    fs.fsyncSync(fd); fs.closeSync(fd);
    fs.renameSync(tmp, target);
  } catch (e) { try { fs.closeSync(fd) } catch {} try { fs.unlinkSync(tmp) } catch {} throw e }
} else if (op === 'rm') {
  if (dirs(false)) { try { fs.unlinkSync(target) } catch (e) { if (e.code !== 'ENOENT') throw e } }
} else if (op === 'read') {
  if (dirs(false)) {
    const st = lst(target);
    if (st) {
      if (st.isSymbolicLink() || !st.isFile()) throw new Error(path.basename(target) + ' is not a regular file');
      if (st.size > 1048576) throw new Error(path.basename(target) + ' is over 1 MB');
      const fd = fs.openSync(target, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
      try { if (!fs.fstatSync(fd).isFile()) throw new Error(path.basename(target) + ' is not a regular file'); const data = fs.readFileSync(fd); if (data.length > 1048576) throw new Error(path.basename(target) + ' is over 1 MB'); process.stdout.write(data) } finally { fs.closeSync(fd) }
    }
  }
} else throw new Error('bad op');
`

function run(owner: Owner, args: string[], stdin: string | number, ms = WAIT_MS): string {
  try {
    return execFileSync(process.execPath, ['-e', SCRIPT, ...args], {
      uid: owner.uid, gid: owner.gid, env: { PATH }, encoding: 'utf8', timeout: ms,
      // a paused one ends only by this
      killSignal: 'SIGKILL',
      ...(typeof stdin === 'number' ? { stdio: [stdin, 'pipe', 'pipe'] as const } : { input: stdin, stdio: ['pipe', 'pipe', 'pipe'] as const }),
    })
  } catch (err) {
    const e = err as { stderr?: unknown; message: string; code?: string }
    if (e.code === 'ETIMEDOUT') throw noAnswer(ms)
    throw whatWentWrong(e.stderr, e.message)
  }
}
const noAnswer = (ms: number) => new NoAnswer(`its computer is very busy and did not answer within ${ms / 1000} seconds. Try again in a minute`)
function whatWentWrong(stderr: unknown, otherwise: string): Error {
  const last = String(stderr ?? '').trim().split('\n').filter((l) => l.startsWith('Error:')).pop()
  return new Error(last ? last.replace(/^Error: /, '') : otherwise)
}

/** Writes a whole file as the creature: random temp name (O_EXCL, created with `mode`), then rename. `data` is a string or an open fd to copy from; a large one needs more time than `ms` has by itself. */
export const writeAs = (o: Owner, root: string, path: string, data: string | number, mode = 0o644, ms?: number): void => { run(o, ['write', path, root, String(mode)], data, ms) }
/** The same from an open file, for one that takes long: everybody else is answered meanwhile. `stop` ends it, with its reason. */
export async function writeLongAs(o: Owner, root: string, path: string, fd: number, ms: number, stop: AbortSignal, mode = 0o644): Promise<void> {
  stop.throwIfAborted()
  await writeMeanwhile(o, root, path, fd, ms, stop, mode)
}
/** A short text, the same way: a computer that is busy holds up nobody else. */
export const writeTextLongAs = (o: Owner, root: string, path: string, text: string, ms: number): Promise<void> => writeMeanwhile(o, root, path, text, ms)
async function writeMeanwhile(o: Owner, root: string, path: string, data: number | string, ms: number, stop?: AbortSignal, mode = 0o644): Promise<void> {
  const late = AbortSignal.timeout(ms), signal = stop ? AbortSignal.any([late, stop]) : late
  const p = spawn(process.execPath, ['-e', SCRIPT, 'write', path, root, String(mode)], { uid: o.uid, gid: o.gid, env: { PATH }, stdio: [typeof data === 'number' ? data : 'pipe', 'ignore', 'pipe'], signal, killSignal: 'SIGKILL' })
  // it may end before it has read all: what went wrong is in its own words then
  if (typeof data === 'string') { p.stdin!.on('error', () => {}); p.stdin!.end(data) }
  let trouble = ''
  p.stderr!.on('data', (b: Buffer) => { trouble = (trouble + b.toString()).slice(-4000) })
  // when it was ended, `close` still comes: only then nothing of it writes any more
  const code = await new Promise<number | null>((resolve, reject) => { p.on('error', (err) => { if (!signal.aborted) reject(err) }); p.on('close', resolve) })
  if (code === 0) return
  stop?.throwIfAborted()
  throw late.aborted ? noAnswer(ms) : whatWentWrong(trouble, 'the file could not be written')
}
export const removeAs = (o: Owner, root: string, path: string): void => { run(o, ['rm', path, root], '') }
/** Reads a regular file (not a symlink, at most 1 MB) as the creature; '' when missing. */
export const readAs = (o: Owner, root: string, path: string): string => run(o, ['read', path, root], '')

/** A regular file of at most 1 MB in the creature's own folder, read as root: never through a link, and never waiting on a pipe. */
export function readPlain(path: string): string {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const max = 1024 * 1024
    const st = fstatSync(fd)
    if (!st.isFile()) throw new Error('not a regular file')
    // one byte more than it has: it may grow while it is read
    let buf = Buffer.alloc(Math.min(st.size, max) + 1)
    let n = 0
    for (;;) {
      if (n === buf.length) buf = Buffer.concat([buf], Math.min(n * 2, max + 1))
      const got = readSync(fd, buf, n, buf.length - n, null)
      n += got
      if (n > max) throw new Error('over 1 MB')
      if (got === 0) break
    }
    return buf.toString('utf8', 0, n)
  } finally { closeSync(fd) }
}

export type Git = (args: string[]) => string
/** git as the creature, with a minimal environment and no system config. */
export function gitAs(o: Owner, ms = 30_000): Git {
  return (args) => execFileSync('git', args, {
    uid: o.uid, gid: o.gid, encoding: 'utf8', timeout: ms, stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH, HOME: '/nonexistent', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0' },
  })
}
