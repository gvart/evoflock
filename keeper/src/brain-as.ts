import { spawn } from 'node:child_process'
import { createWriteStream, fstatSync, lstatSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { Owner } from './creature-fs.ts'
import { Invalid } from './settings.ts'
import type { Nature } from './genes.ts'
import type { Memory } from './version-list.ts'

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
const [op, brain, asked] = process.argv.slice(1), copy = brain + '-copy';
const checked = () => {
  const db = new DatabaseSync(copy, { readOnly: true });
  const rows = db.prepare('PRAGMA integrity_check').all();
  db.close();
  if (rows.length !== 1 || rows[0].integrity_check !== 'ok') throw new Error('${NOT_WHOLE}');
};
const has = (db, t) => db.prepare('SELECT 1 FROM sqlite_schema WHERE name = ?').get(t) !== undefined;
// Takes memories out of the brain in \`file\`, with all that repeats them or points to them; false when it has none of them.
const forget = (file, list) => {
  const db = new DatabaseSync(file, { timeout: 5000, enableForeignKeyConstraints: false });
  const find = db.prepare('SELECT text FROM nodes WHERE id = ? AND created_at = ?');
  if (!list.some((m) => find.get(m.id, m.made))) { db.close(); return false }
  db.exec('PRAGMA journal_mode = MEMORY; PRAGMA secure_delete = ON; BEGIN');
  for (const { id, made } of list) {
    const n = find.get(id, made);
    if (!n) continue;
    const texts = new Set([n.text]);
    if (has(db, 'revisions')) {
      for (const r of db.prepare('SELECT before, after FROM revisions WHERE node_id = ?').all(id)) texts.add(r.before).add(r.after);
      db.prepare('DELETE FROM revisions WHERE node_id = ?').run(id);
    }
    for (const [t, ...cols] of [['links', 'from_node', 'to_node'], ['derived_from', 'node_id', 'from_node'], ['wake_uses', 'node_id']])
      if (has(db, t)) for (const c of cols) db.prepare('DELETE FROM ' + t + ' WHERE ' + c + ' = ?').run(id);
    // the next memory may get this number: nothing may say of it what was true of this one
    if (has(db, 'changes')) {
      db.prepare("DELETE FROM changes WHERE subject = 'node' AND subject_id = ?").run(String(id));
      db.prepare("DELETE FROM changes WHERE subject = 'link' AND (subject_id LIKE ? OR subject_id LIKE ?)").run(id + '-%', '%-' + id);
      for (const c of db.prepare('SELECT id, detail FROM changes WHERE detail IS NOT NULL').all()) {
        let d; try { d = JSON.parse(c.detail) } catch { continue }
        if (!d || typeof d !== 'object') continue;
        const was = JSON.stringify(d);
        if (d.into === id) delete d.into;
        if (Array.isArray(d.from)) d.from = d.from.filter((x) => x !== id);
        if (JSON.stringify(d) !== was) db.prepare('UPDATE changes SET detail = ? WHERE id = ?').run(JSON.stringify(d), c.id);
      }
    }
    // the note at the end of a wake is what the memory of that wake is made from, word for word
    for (const t of texts) if (String(t).trim() !== '') {
      db.prepare('UPDATE wakes SET note = NULL WHERE trim(note, char(32, 9, 10, 13)) = trim(?, char(32, 9, 10, 13))').run(t);
      if (has(db, 'sleeps')) db.prepare('UPDATE sleeps SET output = replace(output, ?, ?) WHERE output IS NOT NULL').run(JSON.stringify(t), '""');
    }
    // a feeling may give it as its reason, word for word
    if (has(db, 'mood')) for (const t of texts) if (String(t).trim() !== '') db.prepare("UPDATE mood SET note = '' WHERE trim(note, char(32, 9, 10, 13)) = trim(?, char(32, 9, 10, 13))").run(t);
    const topic = has(db, 'topics') ? db.prepare('SELECT t.id, t.name FROM topics t JOIN nodes n ON n.topic = t.id WHERE n.id = ?').get(id) : undefined;
    db.prepare('DELETE FROM nodes WHERE id = ?').run(id);
    // so may the name of its topic: one that no other memory in it speaks of is taken away, and they are sorted anew
    if (topic) {
      const words = (s) => new Set(String(s).normalize('NFKC').toLowerCase().match(/[\\p{L}\\p{N}]+/gu) ?? []);
      const its = words([...texts].join(' ')), rest = db.prepare('SELECT text FROM nodes WHERE topic = ?').all(topic.id), others = words(rest.map((r) => r.text).join(' '));
      if (rest.length === 0 || [...words(topic.name)].some((w) => its.has(w) && !others.has(w))) {
        db.prepare('UPDATE nodes SET topic = NULL WHERE topic = ?').run(topic.id);
        db.prepare('DELETE FROM topics WHERE id = ?').run(topic.id);
        if (has(db, 'sleeps')) db.prepare('UPDATE sleeps SET output = replace(output, ?, ?) WHERE output IS NOT NULL').run(JSON.stringify(topic.name), '""');
      }
    }
  }
  // deleting leaves the words in the search table's older parts: it is made anew
  if (has(db, 'nodes_fts')) db.exec("INSERT INTO nodes_fts(nodes_fts) VALUES ('rebuild')");
  db.exec('COMMIT; VACUUM');
  if (list.some((m) => find.get(m.id, m.made))) throw new Error('the memory is still there');
  db.close();
  return true;
};
// all that its genes are read from; what an older brain does not have is left out
const genes = (db) => {
  const all = (t, sql) => (has(db, t) ? db.prepare(sql).all() : []);
  const state = Object.fromEntries(all('state', "SELECT key, value FROM state WHERE key IN ('name', 'nature', 'natureBorn', 'voice')").map((r) => [r.key, r.value]));
  const reason = has(db, 'goals') && db.prepare('PRAGMA table_info(goals)').all().some((c) => c.name === 'reason') ? 'substr(reason, 1, 20000)' : "''";
  return JSON.stringify({
    name: state.name, nature: state.nature, born: state.natureBorn, voice: state.voice,
    self: all('identity', 'SELECT substr(text, 1, 20000) AS text FROM identity ORDER BY version DESC LIMIT 1')[0]?.text,
    top: all('nodes', 'SELECT coalesce(max(id), 0) AS n FROM nodes')[0]?.n,
    nodes: all('nodes', 'SELECT id, created_at AS made, kind, substr(text, 1, 20000) AS text, strength, valence FROM nodes WHERE archived = 0 ORDER BY strength DESC, id LIMIT 5000'),
    goals: all('goals', "SELECT id, created_at AS made, substr(text, 1, 20000) AS text, " + reason + " AS reason FROM goals WHERE status = 'active' ORDER BY id LIMIT 1000"),
  });
};
// Mixes something into the brain in that file. What is not to be there any more fades, as it does by itself: nothing is deleted.
const join = (file, j) => {
  const db = new DatabaseSync(file, { timeout: 5000, enableForeignKeyConstraints: false });
  const cols = (t) => new Set(db.prepare('PRAGMA table_info(' + t + ')').all().map((c) => c.name));
  db.exec('PRAGMA journal_mode = MEMORY; BEGIN');
  const fade = db.prepare('UPDATE nodes SET archived = 1' + (cols('nodes').has('archived_at') ? ', archived_at = ' + Number(j.now) : '') + ' WHERE id = ? AND created_at = ?');
  for (const m of j.fade) fade.run(m.id, m.made);
  const node = db.prepare('INSERT INTO nodes (id, kind, text, created_at, strength, valence) VALUES (?, ?, ?, ?, ?, ?)');
  j.nodes.forEach((n, i) => node.run(j.first + i, n.kind, n.text, j.now, n.strength, n.valence));
  const drop = db.prepare("UPDATE goals SET status = 'dropped', updated_at = ? WHERE id = ? AND created_at = ?");
  for (const m of j.drop) drop.run(j.now, m.id, m.made);
  const reason = cols('goals').has('reason');
  for (const g of j.goals) db.prepare('INSERT INTO goals (text, status, created_at' + (reason ? ', reason' : '') + ") VALUES (?, 'active', ?" + (reason ? ', ?' : '') + ')').run(g.text, j.now, ...(reason ? [g.reason] : []));
  if (j.self !== undefined) db.prepare('INSERT INTO identity (version, text, created_at) VALUES ((SELECT coalesce(max(version), 0) + 1 FROM identity), ?, ?)').run(j.self, j.now);
  const set = db.prepare('INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  if (j.nature) {
    // where it began, once it has moved away from it
    db.prepare("INSERT OR IGNORE INTO state (key, value) VALUES ('natureBorn', ?)").run(JSON.stringify(j.was));
    set.run('nature', JSON.stringify(j.nature));
  }
  if (j.voice) set.run('voice', JSON.stringify(j.voice));
  db.exec('COMMIT');
  db.close();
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
} else if (op === 'has') {
  const { id, made } = JSON.parse(asked), db = new DatabaseSync(brain, { readOnly: true, timeout: 1000 });
  const ids = (sql) => (has(db, 'derived_from') ? db.prepare(sql).all(id).map((r) => r.id) : []);
  const here = db.prepare('SELECT 1 FROM nodes WHERE id = ? AND created_at = ?').get(id, made) !== undefined;
  // every wording it had: by them it is found where it went along
  const said = here ? [db.prepare('SELECT text FROM nodes WHERE id = ?').get(id).text, ...(has(db, 'revisions') ? db.prepare('SELECT before, after FROM revisions WHERE node_id = ? ORDER BY id DESC LIMIT 500').all(id).flatMap((r) => [r.before, r.after]) : [])] : [];
  const whys = here && has(db, 'revisions') ? db.prepare('SELECT DISTINCT why FROM revisions WHERE node_id = ? AND why IS NOT NULL ORDER BY id DESC LIMIT 500').all(id).map((r) => r.why) : [];
  process.stdout.write(JSON.stringify({ here, texts: [...new Set(said)], whys, grew: here ? ids('SELECT node_id AS id FROM derived_from WHERE from_node = ? ORDER BY id LIMIT 20') : [], from: here ? ids('SELECT from_node AS id FROM derived_from WHERE node_id = ? ORDER BY id LIMIT 20') : [] }));
} else if (op === 'genes') {
  const db = new DatabaseSync(fs.existsSync(brain + '-wal') ? brain : pathToFileURL(brain).href + '?immutable=1', { readOnly: true, timeout: 1000 });
  process.stdout.write(genes(db));
  db.close();
} else if (op === 'genes-of') {
  for (const f of [copy, copy + '-journal']) fs.rmSync(f, { force: true });
  process.stdin.pipe(fs.createWriteStream(copy)).on('finish', () => {
    const db = new DatabaseSync(pathToFileURL(copy).href + '?immutable=1', { readOnly: true });
    const said = genes(db);
    db.close();
    fs.unlinkSync(copy);
    process.stdout.write(said);
  });
} else if (op === 'board-names') {
  const db = new DatabaseSync(fs.existsSync(brain + '-wal') ? brain : pathToFileURL(brain).href + '?immutable=1', { readOnly: true, timeout: 1000 });
  const names = ['names', 'masks', 'posts'].flatMap((t) => (has(db, t) ? db.prepare('SELECT DISTINCT name FROM ' + t + ' WHERE name IS NOT NULL').all().map((r) => r.name) : []));
  process.stdout.write(JSON.stringify([...new Set(names)]));
  db.close();
} else if (op === 'forget') {
  for (const f of [copy, copy + '-journal']) fs.rmSync(f, { force: true });
  process.stdin.pipe(fs.createWriteStream(copy)).on('finish', () => {
    const changed = forget(copy, JSON.parse(asked));
    if (changed) checked();
    const fd = fs.openSync(copy, 'r');
    fs.unlinkSync(copy);
    // nothing is sent when nothing changed
    if (changed) fs.createReadStream(null, { fd }).pipe(process.stdout);
  });
} else if (op === 'join') {
  for (const f of [copy, copy + '-journal']) fs.rmSync(f, { force: true });
  const said = [];
  // too long for an argument
  Promise.all([
    new Promise((done, no) => fs.createReadStream(null, { fd: 3 }).on('data', (b) => said.push(b)).on('end', done).on('error', no)),
    new Promise((done, no) => process.stdin.pipe(fs.createWriteStream(copy)).on('finish', done).on('error', no)),
  ]).then(() => {
    join(copy, JSON.parse(Buffer.concat(said).toString()));
    checked();
    const fd = fs.openSync(copy, 'r');
    fs.unlinkSync(copy);
    fs.createReadStream(null, { fd }).pipe(process.stdout);
  });
} else if (op === 'forget-old') {
  const dir = require('path').join(require('path').dirname(brain), 'backups');
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (/^pre-migration-\\d+\\.db$/.test(f)) {
    fs.copyFileSync(dir + '/' + f, copy);
    if (forget(copy, JSON.parse(asked))) { checked(); fs.renameSync(copy, dir + '/' + f) } else fs.unlinkSync(copy);
  }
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

/** What an op may answer with, in bytes, when it is more than a word. */
const SAYS: Record<string, number> = { has: 4 * 1024 * 1024, genes: 32 * 1024 * 1024, 'genes-of': 32 * 1024 * 1024, 'board-names': 4 * 1024 * 1024, 'mind-texts': 256 * 1024 * 1024 }
type Op = 'name' | 'copy' | 'check' | 'close' | 'has' | 'forget' | 'forget-old' | 'genes' | 'genes-of' | 'board-names' | 'join' | 'mind-due' | 'mind-back' | 'mind-free' | 'mind-whole' | 'mind-texts'

/** Runs one op as the creature. What it writes is returned, or saved in the file `to`; `from` is an open file it reads. */
export async function ask(owner: Owner, brain: string, op: Op, ms: number, o: { from?: number; to?: string; list?: unknown; /** what is too long for an argument */ data?: string; /** what knows the op, when it is not the one here */ script?: string } = {}): Promise<string> {
  if (op !== 'check' && op !== 'forget' && op !== 'genes-of' && op !== 'join' && !(o.from !== undefined && (op === 'mind-whole' || op === 'mind-texts')) && brainState(brain) === 'missing') throw new Invalid('brain.db does not exist')
  // what it takes on the disk: the size of a file can be any number
  const size = o.from === undefined ? [brain, `${brain}-wal`].reduce((n, f) => n + (lstatSync(f, { throwIfNoEntry: false })?.blocks ?? 0) * 512, 0) : fstatSync(o.from).size
  const end = op === 'name' || op === 'close' || op === 'has' || op === 'board-names' ? null : endSignal(brain)
  end?.throwIfAborted()
  const late = AbortSignal.timeout(op === 'name' ? ms : timeFor(size, ms, op === 'close' ? CLOSE_MS : undefined))
  const signal = end ? AbortSignal.any([late, end]) : late
  // only SIGKILL ends a process that the creature has paused
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', o.script ?? SCRIPT, op, brain, ...(o.list ? [JSON.stringify(o.list)] : [])], {
    uid: owner.uid, gid: owner.gid, cwd: '/', env: { PATH: '/usr/local/bin:/usr/bin:/bin' }, stdio: [o.from ?? 'ignore', 'pipe', 'pipe', ...(o.data === undefined ? [] : ['pipe' as const])], signal, killSignal: 'SIGKILL',
  })
  // it may end before it has read all of it: how it ended says why
  if (o.data !== undefined) (p.stdio[3] as Writable).on('error', () => {}).end(o.data)
  // a whole copy is never much larger than the brain; one whose pages lead in circles would fill the disk
  const out = p.stdout!, max = o.to === undefined ? SAYS[op] ?? 1024 : size * 2 + 16 * 1024 * 1024 + 4 * (o.data?.length ?? 0)
  const said: Buffer[] = []
  let trouble = '', large = false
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
      ? pipeline(out, limited, async (src: AsyncIterable<Buffer>) => { for await (const b of src) said.push(b) }, { signal })
      : pipeline(out, limited, createWriteStream(o.to, { flush: true }), { signal })])
    return Buffer.concat(said).toString()
  } catch (err) {
    p.kill('SIGKILL')
    if (op !== 'name' && op !== 'has' && op !== 'genes' && op !== 'board-names') for (const f of ['-copy', '-copy-journal']) try { rmSync(brain + f, { force: true }) } catch { /* not a file: not ours */ }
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
/** What its genes are read from, as JSON (genes.ts makes sense of it): from its brain as it is now, or from the open file
 *  `from`, a copy of a brain, which is laid beside `brain` for that. */
export const readGenes = async (owner: Owner, brain: string, from?: number, ms = 20_000): Promise<string> => ask(owner, brain, from === undefined ? 'genes' : 'genes-of', ms, from === undefined ? {} : { from })
/** Every name a creature has had on the boards of this host, read as whoever keeps them. */
export const boardNames = async (owner: Owner, board: string, ms = 10_000): Promise<string[]> => JSON.parse(await ask(owner, board, 'board-names', ms))
/** Whether the brain has this memory, in which words it had it (`texts`), why those changed (`whys`), and which others came from it (`grew`) or it came from (`from`): they may say the same. */
export const hasMemory = async (owner: Owner, brain: string, m: Memory, ms = 10_000): Promise<{ here: boolean; texts: string[]; whys: string[]; grew: number[]; from: number[] }> => JSON.parse(await ask(owner, brain, 'has', ms, { list: m }))
/** Saves the open file `from`, a copy of a brain, without these memories at `to`, whole and checked. `to` is empty when it had
 *  none of them. It is done beside `brain`, which is not touched. */
export const forgetIn = async (owner: Owner, brain: string, from: number, to: string, list: Memory[], ms = 60_000): Promise<void> => { await ask(owner, brain, 'forget', ms, { from, to, list }) }
/** What a mix changes in a brain. `first`: the number of the first new memory. `was`: its nature until now. */
export type Join = { now: number; first: number; fade: Memory[]; nodes: { kind: string; text: string; strength: number; valence: number }[]; drop: Memory[]; goals: { text: string; reason: string }[]; self?: string; nature?: Nature; was: Nature; voice?: string[] }
/** Saves the open file `from`, a copy of a brain, with that done at `to`, whole and checked. `brain` is not touched. */
export const joinIn = async (owner: Owner, brain: string, from: number, to: string, j: Join, ms = 60_000): Promise<void> => { await ask(owner, brain, 'join', ms, { from, to, data: JSON.stringify(j) }) }
/** Takes them out of the copies that the engine made beside its brain before its tables changed. */
export const forgetInOld = async (owner: Owner, brain: string, list: Memory[], ms = 60_000): Promise<void> => { await ask(owner, brain, 'forget-old', ms, { list }) }
/** Makes the brain one file that reads without a write-ahead log beside it. Throws unless all that Lives reads of it answers,
 *  and a StillOpen when somebody has had it open for 10 seconds. */
export const closeBrain = async (owner: Owner, brain: string, ms = 20_000): Promise<void> => { await ask(owner, brain, 'close', ms) }
