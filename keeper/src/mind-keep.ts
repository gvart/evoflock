import { ask } from './brain-as.ts'
import type { Owner } from './creature-fs.ts'

/** What is done with the mind of a creature that is kept as it is, and the whole copy of a mind that somebody else is born
 *  with. As in brain-as.ts, its brain is opened only as the creature. */

/** self: who it is never changes, and it still remembers new days. all: its whole mind is put back, on call after every job,
 *  otherwise after every night. */
export type How = 'self' | 'all'
export const isHow = (v: unknown): v is How => v === 'self' || v === 'all'

/** The kinds of memory that say who it is, as in the engine's lock.ts; the rest of that is in SELF_STATE and `identity`. */
export const SELF_KINDS = ['belief', 'preference', 'skill'] as const
const SELF_STATE = ['name', 'nature', 'natureBorn', 'voice'] as const
/** All tables of a mind, in the order in which they are emptied. What it lived through (wakes, sleeps) and what was said
 *  (messages, heard) is no part of it: the person keeps those. */
const MIND = ['wake_uses', 'derived_from', 'revisions', 'links', 'mood', 'goal_steps', 'goals', 'identity', 'changes', 'nodes', 'topics'] as const

const SCRIPT = `
const fs = require('fs'), { DatabaseSync } = require('node:sqlite');
const [op, brain, asked] = process.argv.slice(1), copy = brain + '-copy', o = JSON.parse(asked ?? '{}');
const SELF = ${JSON.stringify(SELF_KINDS)}, STATE = ${JSON.stringify(SELF_STATE)}, MIND = ${JSON.stringify(MIND)};
const has = (db, t, of = 'main') => db.prepare('SELECT 1 FROM ' + of + ".sqlite_schema WHERE type = 'table' AND name = ?").get(t) !== undefined;
const cols = (db, t, of) => (has(db, t, of) ? db.prepare('PRAGMA ' + of + '.table_info(' + t + ')').all().map((c) => c.name) : []);
const both = (db, t) => { const was = cols(db, t, 'was'); return cols(db, t, 'main').filter((c) => was.includes(c)) };
const list = (l) => l.map((x) => "'" + x + "'").join(', ');
const get = (db, key) => db.prepare('SELECT value FROM state WHERE key = ?').get(key)?.value;
const set = (db, key, value) => db.prepare('INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
// Whether it is time: nothing runs, and a job (on call), a night, or for who it is any wake, is over. The same rule is in
// the engine's lock.ts. \`must\`: whatever the last wake says.
const due = (db) => {
  const last = db.prepare('SELECT id, status, coalesce(kind, ?) AS kind FROM wakes ORDER BY id DESC LIMIT 1').get('wake');
  if (db.prepare("SELECT 1 FROM wakes WHERE status = 'running' LIMIT 1").get()) return { is: 'awake', last: last.id };
  if (!last) return { is: 'due', last: 0 };
  const goesOn = last.status === 'unfinished' ? String(get(db, 'continueUntil') ?? '').split(':')[0] === String(last.id) : last.status !== 'rested';
  return { is: o.must || o.how === 'self' || last.kind === 'sleep' || (o.onCall && !goesOn) ? 'due' : 'on', last: last.id };
};
const receive = (then) => {
  for (const f of [copy, copy + '-journal']) fs.rmSync(f, { force: true });
  process.stdin.pipe(fs.createWriteStream(copy)).on('finish', then);
};
// looked at when everything is written: what it built into its tables could still change them
const checks = [], same = (db, a, b) => { checks.push(() => compare(db, a, b)) };
const compare = (db, a, b) => { if (db.prepare('SELECT 1 FROM (' + a + ' EXCEPT ' + b + ') LIMIT 1').get() || db.prepare('SELECT 1 FROM (' + b + ' EXCEPT ' + a + ') LIMIT 1').get()) throw new Error('its mind did not go back') };
const whole = (db) => {
  for (const t of MIND) if (has(db, t)) db.exec('DELETE FROM main.' + t);
  for (const t of [...MIND].reverse()) {
    const c = both(db, t).join(', ');
    if (!c) continue;
    db.exec('INSERT INTO main.' + t + ' (' + c + ') SELECT ' + c + ' FROM was.' + t);
    same(db, 'SELECT ' + c + ' FROM main.' + t, 'SELECT ' + c + ' FROM was.' + t);
  }
  states(db, [...STATE, 'work']);
};
// what acts by itself in its tables is part of how it is kept too. An engine that is newer than the version may have more
const triggers = (db) => {
  const v = (d) => db.prepare('PRAGMA ' + d + '.user_version').get().user_version;
  if (v('main') !== v('was')) return;
  const of = (d) => new Map(db.prepare('SELECT name, sql FROM ' + d + ".sqlite_schema WHERE type = 'trigger'").all().map((t) => [t.name, t.sql]));
  const is = of('main'), then = of('was');
  for (const [name, sql] of is) if (then.get(name) !== sql) db.exec('DROP TRIGGER main."' + name.replaceAll('"', '""') + '"');
  for (const [name, sql] of then) if (is.get(name) !== sql) db.exec(sql);
};
const states = (db, keys) => {
  db.exec('DELETE FROM main.state WHERE key IN (' + list(keys) + ')');
  db.exec('INSERT INTO main.state (key, value) SELECT key, value FROM was.state WHERE key IN (' + list(keys) + ')');
  const of = (d) => 'SELECT key, value FROM ' + d + '.state WHERE key IN (' + list(keys) + ')';
  same(db, of('main'), of('was'));
};
const self = (db) => {
  const its = 'kind IN (' + list(SELF) + ')', then = 'SELECT id FROM was.nodes WHERE ' + its;
  db.exec('DELETE FROM main.nodes WHERE ' + its + ' AND id NOT IN (' + then + ')');
  // when it last thought of one, and what it is sorted under, is of its days
  const c = both(db, 'nodes'), kept = c.filter((x) => !['last_used_at', 'decayed_at', 'topic'].includes(x)), all = c.filter((x) => x !== 'topic').join(', ');
  db.exec('INSERT INTO main.nodes (' + all + ') SELECT ' + all + ' FROM was.nodes WHERE ' + its + ' ON CONFLICT(id) DO UPDATE SET ' + kept.filter((x) => x !== 'id').map((x) => x + ' = excluded.' + x).join(', '));
  const of = (d) => 'SELECT ' + kept.join(', ') + ' FROM ' + d + '.nodes WHERE ' + its;
  same(db, of('main'), of('was'));
  for (const [t, ...at] of [['links', 'from_node', 'to_node'], ['derived_from', 'node_id', 'from_node'], ['wake_uses', 'node_id'], ['revisions', 'node_id']])
    if (has(db, t)) for (const x of at) db.exec('DELETE FROM main.' + t + ' WHERE ' + x + ' NOT IN (SELECT id FROM main.nodes)');
  if (has(db, 'revisions')) db.exec('DELETE FROM main.revisions WHERE node_id IN (' + then + ') AND id NOT IN (SELECT id FROM was.revisions)');
  const i = both(db, 'identity').join(', ');
  db.exec('DELETE FROM main.identity; INSERT INTO main.identity (' + i + ') SELECT ' + i + ' FROM was.identity');
  same(db, 'SELECT ' + i + ' FROM main.identity', 'SELECT ' + i + ' FROM was.identity');
  states(db, STATE);
};
const say = (v) => process.stdout.write(JSON.stringify(v));
if (op === 'mind-due') {
  const db = new DatabaseSync(brain, { readOnly: true, timeout: 5000 });
  say(due(db));
  db.close();
} else if (op === 'mind-back') receive(() => {
  // in one step, beside an engine that runs: it has all of its mind back, or nothing was changed
  const db = new DatabaseSync(brain, { timeout: 5000, enableForeignKeyConstraints: false });
  db.prepare('ATTACH ? AS was').run(copy);
  db.exec('BEGIN IMMEDIATE');
  const now = due(db);
  if (now.is === 'due') {
    triggers(db);
    (o.how === 'all' ? whole : self)(db);
    set(db, 'mindBack', String(now.last));
    for (const c of checks) c();
    db.exec('COMMIT');
  } else db.exec('ROLLBACK');
  db.close();
  for (const f of [copy, copy + '-journal']) fs.rmSync(f, { force: true });
  say(now);
}); else if (op === 'mind-free') {
  // nothing faded in it while it was kept: it must not do that all at once now
  const db = new DatabaseSync(brain, { timeout: 5000 });
  db.exec('BEGIN IMMEDIATE');
  for (const t of ['nodes', 'links']) if (cols(db, t, 'main').includes('decayed_at')) db.prepare('UPDATE ' + t + ' SET decayed_at = ? WHERE coalesce(decayed_at, 0) < ?').run(o.now, o.now);
  db.exec('COMMIT');
  db.close();
  say({});
} else if (op === 'mind-whole') receive(() => {
  // the mind alone: not what the other one lived through, was told, or is kept by
  const db = new DatabaseSync(copy, { enableForeignKeyConstraints: false });
  db.exec('PRAGMA journal_mode = MEMORY; PRAGMA secure_delete = ON; BEGIN');
  const last = db.prepare("SELECT max(id) AS id FROM wakes WHERE status <> 'running' AND coalesce(kind, 'wake') = 'wake'").get().id ?? 0;
  for (const t of ['wake_uses', 'changes', 'sleeps', 'messages', 'heard']) if (has(db, t)) db.exec('DELETE FROM ' + t);
  for (const t of db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND sql LIKE '%source_wake%'").all()) db.exec('UPDATE ' + t.name + ' SET source_wake = NULL');
  if (has(db, 'goal_steps')) db.exec('UPDATE goal_steps SET done_wake = NULL');
  // one wake stays, as one that is long over: whoever has none is told that it is new
  db.prepare('DELETE FROM wakes WHERE id <> ?').run(last);
  db.exec("UPDATE wakes SET id = 1, status = 'rested', ended_at = started_at, cost_usd = 0, week_delta = 0, next_wake_at = NULL, deep_next = 0, note = NULL");
  if (last === 0) db.prepare("INSERT INTO wakes (id, reason, started_at, ended_at, status) VALUES (1, 'birth', ?, ?, 'rested')").run(o.now, o.now);
  db.exec("DELETE FROM state WHERE key NOT IN (" + list([...STATE, 'work', 'genesTaken']) + ")");
  set(db, 'born', '1');
  if (o.name) set(db, 'name', o.name);
  if (has(db, 'nodes_fts')) db.exec("INSERT INTO nodes_fts(nodes_fts) VALUES ('rebuild')");
  db.exec('COMMIT; VACUUM');
  const ok = db.prepare('PRAGMA integrity_check').all();
  db.close();
  if (ok.length !== 1 || ok[0].integrity_check !== 'ok') throw new Error('the copy failed its integrity check');
  const fd = fs.openSync(copy, 'r');
  fs.unlinkSync(copy);
  fs.createReadStream(null, { fd }).pipe(process.stdout);
}); else if (op === 'mind-texts') {
  receive(() => {
    const db = new DatabaseSync(copy, { readOnly: true });
    say(db.prepare('SELECT id, created_at AS made, substr(text, 1, 20000) AS text FROM nodes ORDER BY id').all());
    db.close();
    fs.rmSync(copy, { force: true });
  });
} else throw new Error('bad op');
`

export type Due = { /** awake: a wake runs; on: a job or a day goes on; due: it is time */ is: 'awake' | 'on' | 'due'; /** its last wake or sleep */ last: number }
type When = { how: How; onCall: boolean; /** whatever its last wake was */ must?: true }

/** Whether it is time to put its mind back. */
export const mindDue = async (owner: Owner, brain: string, w: When, ms = 10_000): Promise<Due> => JSON.parse(await ask(owner, brain, 'mind-due', ms, { list: w, script: SCRIPT }))
/** Puts back what is kept of it from the open file `from`, a version, if it is time. Its engine may run meanwhile. */
export const mindBack = async (owner: Owner, brain: string, from: number, w: When, ms = 60_000): Promise<Due> => JSON.parse(await ask(owner, brain, 'mind-back', ms, { from, list: w, script: SCRIPT }))
/** From now on its memories may fade again, beginning now. */
export const mindFree = async (owner: Owner, brain: string, now: number, ms = 20_000): Promise<void> => { await ask(owner, brain, 'mind-free', ms, { list: { now }, script: SCRIPT }) }
/** Writes a brain for somebody else at `to`, from the open file `from`, a version: its whole mind, and nothing it lived
 *  through. It is made beside `brain`, which is not touched. */
export const wholeMind = async (owner: Owner, brain: string, from: number, to: string, o: { now: number; name?: string }, ms = 60_000): Promise<void> => { await ask(owner, brain, 'mind-whole', ms, { from, to, list: o, script: SCRIPT }) }
/** Every memory in the open file `from`, a version, by number, time and words. */
export const mindTexts = async (owner: Owner, brain: string, from: number, ms = 20_000): Promise<{ id: number; made: number; text: string }[]> => JSON.parse(await ask(owner, brain, 'mind-texts', ms, { from, list: {}, script: SCRIPT }))
