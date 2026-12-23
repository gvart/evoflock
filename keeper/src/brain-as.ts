import { spawn } from 'node:child_process'
import { createWriteStream, fstatSync, lstatSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { Owner } from './creature-fs.ts'
import { Invalid } from './settings.ts'

/** A creature can write its own brain.db, and put there what never answers. So it is opened only as the creature, in a
 *  process of its own beside the helper, for a time that fits its size. */
/** Somebody has it open, so it could not be made one file. */
export class StillOpen extends Invalid {}
/** An end came, and what else was done with the brain gave way to it. */
export class GaveWay extends Invalid {}
const ends = new Map<string, { waiting: number; stop: AbortController }>()
const endsOf = (brain: string) => { let e = ends.get(brain); if (!e) ends.set(brain, e = { waiting: 0, stop: new AbortController() }); return e }
/** Aborted while an end of this brain's life waits or runs. */
export const endSignal = (brain: string): AbortSignal => endsOf(brain).stop.signal
/** Runs an end. The copy or check of this brain that runs is stopped, and until the end is over no other one begins. */
export async function ending<T>(brain: string, end: () => Promise<T>): Promise<T> {
  const e = endsOf(brain)
  e.waiting++
  e.stop.abort(new GaveWay('its life is being ended'))
  try { return await end() } finally { if (--e.waiting === 0) ends.delete(brain) }
}
const NOT_WHOLE = 'the copy failed its integrity check', TOO_LARGE = 'what came of brain.db is too large'
/** `ms`, and as long as a slow disk needs for a file of this size (4 MB a second), at most 2 hours or `most`. */
export const timeFor = (size: number, ms: number, most = 2 * 3_600_000): number => Math.min(ms + Math.ceil(size / 4000), most)
const CLOSE_MS = 5 * 60_000 // an end waits for this one

// The copy lies beside the brain, where the creature may write; it is unlinked before it is sent.
const SCRIPT = `
const fs = require('fs'), { pathToFileURL } = require('url'), { DatabaseSync } = require('node:sqlite');
const [op, brain] = process.argv.slice(1), copy = brain + '-copy';
const checked = () => {
  const db = new DatabaseSync(copy, { readOnly: true });
  const rows = db.prepare('PRAGMA integrity_check').all();
  db.close();
  if (rows.length !== 1 || rows[0].integrity_check !== 'ok') throw new Error('${NOT_WHOLE}');
};
if (op === 'name') {
  const row = new DatabaseSync(brain, { readOnly: true, timeout: 1000 }).prepare("SELECT value FROM state WHERE key = 'name'").get();
  process.stdout.write(String(row?.value ?? ''));
} else if (op === 'copy') {
  for (const f of [copy, copy + '-journal']) fs.rmSync(f, { force: true });
  // reading a WAL database creates -wal and -shm files when none exist. With no -wal there is nothing
  // uncheckpointed to miss, so it is opened immutable and nothing is created.
  const db = new DatabaseSync(fs.existsSync(brain + '-wal') ? brain : pathToFileURL(brain).href + '?immutable=1', { readOnly: true, timeout: 1000 });
  db.prepare('VACUUM INTO ?').run(copy);
  db.close();
  checked();
  const fd = fs.openSync(copy, 'r');
  fs.unlinkSync(copy);
  fs.createReadStream(null, { fd }).pipe(process.stdout);
} else if (op === 'check') {
  for (const f of [copy, copy + '-journal']) fs.rmSync(f, { force: true });
  process.stdin.pipe(fs.createWriteStream(copy)).on('finish', () => { checked(); fs.unlinkSync(copy) });
} else if (op === 'close') {
  const db = new DatabaseSync(brain, { timeout: 5000 });
  // this fails at once while anyone has it open
  for (const until = Date.now() + 10000;;) try { db.exec('PRAGMA journal_mode = DELETE'); break } catch (e) {
    if ((e.errcode & 255) !== 5 || Date.now() > until) throw e;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  }
  const there = new Set(db.prepare('SELECT name FROM sqlite_schema').all().map((r) => r.name));
  for (const t of ['state', 'wakes', 'mood', 'goals', 'nodes', 'revisions', 'messages']) if (there.has(t)) {
    const rows = db.prepare('SELECT * FROM ' + t);
    rows.setReadBigInts(true); // a whole number over 2^53 is no reason to call it unreadable
    for (const _ of rows.iterate());
  }
  db.close();
} else throw new Error('bad op');
`

/** The brain must be a plain file (or missing). Never follow a symlink. */
export function brainState(brain: string): 'file' | 'missing' {
  const st = lstatSync(brain, { throwIfNoEntry: false })
  if (!st) return 'missing'
  if (!st.isFile()) throw new Invalid('brain.db is not a regular file')
  return 'file'
}

/** Runs one op as the creature. What it writes is returned, or saved in the file `to`; `from` is an open file it reads. */
async function ask(owner: Owner, brain: string, op: 'name' | 'copy' | 'check' | 'close', ms: number, o: { from?: number; to?: string } = {}): Promise<string> {
  if (op !== 'check' && brainState(brain) === 'missing') throw new Invalid('brain.db does not exist')
  // what it takes on the disk: the size of a file can be any number
  const size = o.from === undefined ? [brain, `${brain}-wal`].reduce((n, f) => n + (lstatSync(f, { throwIfNoEntry: false })?.blocks ?? 0) * 512, 0) : fstatSync(o.from).size
  const end = op === 'copy' || op === 'check' ? endSignal(brain) : null
  end?.throwIfAborted()
  const late = AbortSignal.timeout(op === 'name' ? ms : timeFor(size, ms, op === 'close' ? CLOSE_MS : undefined))
  const signal = end ? AbortSignal.any([late, end]) : late
  // only SIGKILL ends a process that the creature has paused
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', SCRIPT, op, brain], {
    uid: owner.uid, gid: owner.gid, cwd: '/', env: { PATH: '/usr/local/bin:/usr/bin:/bin' }, stdio: [o.from ?? 'ignore', 'pipe', 'pipe'], signal, killSignal: 'SIGKILL',
  })
  // a whole copy is never much larger than the brain; one whose pages lead in circles would fill the disk
  const out = p.stdout!, max = o.to === undefined ? 1024 : size * 2 + 16 * 1024 * 1024
  let said = '', trouble = '', large = false
  const watch = setInterval(() => { if (op === 'copy' && (lstatSync(`${brain}-copy`, { throwIfNoEntry: false })?.size ?? 0) > max) { large = true; p.kill('SIGKILL') } }, 200)
  p.stderr!.on('data', (b: Buffer) => { trouble = (trouble + b.toString()).slice(-4000) })
  const over = new Promise<void>((resolve, reject) => {
    p.on('error', reject)
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(/^(?:\w*Error: )(.*)$/m.exec(trouble)?.[1] ?? 'its brain could not be read'))))
  })
  async function* limited(src: AsyncIterable<Buffer>) {
    let n = 0
    for await (const b of src) { if ((n += b.length) > max) throw new Invalid(TOO_LARGE); yield b }
  }
  try {
    await Promise.all([over, o.to === undefined
      ? pipeline(out, limited, async (src: AsyncIterable<Buffer>) => { for await (const b of src) said += b.toString() }, { signal })
      : pipeline(out, limited, createWriteStream(o.to, { flush: true }), { signal })])
    return said
  } catch (err) {
    p.kill('SIGKILL')
    if (op !== 'name') for (const f of ['-copy', '-copy-journal']) try { rmSync(brain + f, { force: true }) } catch { /* not a file: not ours */ }
    if (o.to !== undefined) rmSync(o.to, { force: true })
    end?.throwIfAborted()
    if (large) throw new Invalid(TOO_LARGE)
    if (signal.aborted) throw new Invalid('its brain did not answer in time')
    if (/database is locked/.test((err as Error).message)) throw new StillOpen('its brain is still open somewhere')
    throw (err as Error).message === NOT_WHOLE ? new Invalid(NOT_WHOLE) : err
  } finally { clearInterval(watch) }
}

/** The name it chose; null when it has none, or its brain does not tell. */
export async function chosenName(owner: Owner, dataDir: string): Promise<string | null> {
  try { return cleanName(await ask(owner, join(dataDir, 'brain.db'), 'name', 3000)) } catch { return null }
}
/** What can be a name, by the rule of the engine's choose_name: it can be shown, and typed back. */
export const cleanName = (v: unknown): string | null => {
  const name = typeof v === 'string' ? v.trim() : ''
  return name !== '' && name.length <= 40 && !/[\p{Cc}\u2028\u2029]/u.test(name) ? name : null
}

/** One whole, checked file of all that is in the brain, saved at `to`; nothing is left there when it fails. */
export const copyBrain = async (owner: Owner, brain: string, to: string, ms = 45_000): Promise<void> => { await ask(owner, brain, 'copy', ms, { to }) }
/** Throws unless the open file `from`, a copy of a brain, is whole. It is checked beside `brain`, which is not touched. */
export const checkCopy = async (owner: Owner, brain: string, from: number, ms = 45_000): Promise<void> => { await ask(owner, brain, 'check', ms, { from }) }
/** Makes the brain one file that reads without a write-ahead log beside it. Throws unless all that Lives reads of it answers,
 *  and a StillOpen when somebody has had it open for 10 seconds. */
export const closeBrain = async (owner: Owner, brain: string, ms = 20_000): Promise<void> => { await ask(owner, brain, 'close', ms) }
