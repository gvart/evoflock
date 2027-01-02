import { createHash, randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import type { Answer, Call } from './connection-call.ts'
import { Refused } from './formats.ts'
import type { Back, Line } from './tool-kit.ts'

/** Calls that wait for a yes. The relay keeps the whole call as the creature sent it, and makes that very call when the
 *  person says yes: nothing can be changed in between. Each is made once at most. */
export type AskState = 'waiting' | 'running' | 'done' | 'failed' | 'no' | 'gone'
/** What a call does, as far as it can be told from outside: for the words on the page, never for a decision. */
export type Does = 'sends' | 'pays' | 'deletes' | 'changes'
/** A call of a tool as a person reads it: which one, and each of its inputs in words. */
export type AskShown = { tool?: string; /** what whoever asks wants to do, after "wants to" */ wants?: string; lines: Line[]; /** pictures and films among its files, which the page can show; n: which file */ files?: { n: number; name: string; type: string; size: number }[] }
export type NewAsk = { creature: number; life: number; /** of its token */ mark: string; connection: string; name: string; kind: string; does: Does; to: string; why: string | null; call: Call; shown?: AskShown | null; /** the service was asked already, and wants this answered first */ back?: Back | null; /** a post or an upload: nothing is lost by waiting, and making it again costs work, so it waits longer */ long?: boolean; /** when it is to go out, as it says itself */ due?: number | null; /** the project it was asked for */ project?: number | null }
export type AskRow = NewAsk & { id: string; at: number; state: AskState; answeredAt: number | null; status: number | null; say: string | null; /** what was found wrong with it after it went out */ trouble: string | null; /** the new day it got when nobody had said yes by the first one */ movedTo: number | null }
export type AskView = { id: string; creature: number; at: number; connection: { id: string; name: string; kind: string }; does: Does; method: string; to: string; path: string; headers: Record<string, string>
  /** what is sent: its size, and its beginning when it is text */ size: number; text: string | null; /** there is more than `text` shows */ more: boolean; /** what stands in the place of `text` for a tool */ shown: AskShown | null; /** what the service itself lets a person choose from, and how it calls a no */ choices?: { value: string; label: string }[]; no?: string
  why: string | null; state: AskState; answeredAt: number | null; /** what the service answered */ status: number | null; say: string | null; /** it waited until nobody was asked any more */ lapsed?: true; /** what was found wrong with it after it went out */ trouble?: string; /** the project it is for, where whoever asked said so */ project?: number }

const DAY = 86_400_000
/** how long a question waits, and how long it is kept after that */
export const WAITS_MS = 7 * DAY, WAITS_LONG_MS = 30 * DAY
/** When what went out is looked at again, counted from when everyone could see it: refused at once, by the next day, or within the week. */
const LOOKS_MS = [15 * 60_000, DAY, 7 * DAY], AGAIN_MS = 3 * 60 * 60_000, GIVE_UP_MS = 14 * DAY
const LAPSED = 'nobody answered for '
const MAX_WAITING = 20, MAX_BYTES = 20 * 1024 * 1024
const SHOWN = 4000, SHOWN_LINE = 10_000, MAX_LIST = 300
type Row = Record<string, unknown>

/** On one line, without signs that are not seen or turn a text around. */
export const oneLine = (v: unknown, max: number): string | null => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) || null : null)
/** Signs that are not seen, or turn a text around, stand there as what they are: the person reads what is sent. */
const visible = (s: string) => s.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, (c) => (c === '\t' || c === '\r' ? ' ' : `[U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}]`))
const textOf = (b: Uint8Array): string | null => { try { const s = new TextDecoder('utf-8', { fatal: true }).decode(b); return s.includes('\u0000') ? null : s } catch { return null } }
const same = (a: Pick<NewAsk, 'connection' | 'call'>) => createHash('sha256').update(JSON.stringify([a.connection, a.call.method, a.call.path, a.call.headers ?? {}])).update('\n').update(a.call.body ?? '').digest('hex')

/** What goes out with it and where to, whatever is said beside it: the same film for the same account is known again by these, also under another title. Without files it is the whole call. */
const goodsOf = (a: Pick<NewAsk, 'connection' | 'call'>): string => {
  try {
    const v = JSON.parse(a.call.body?.toString('utf8') ?? '') as { account?: unknown; $files?: { held?: string; data?: string }[] }
    if (a.call.path.startsWith('/tools/') && v.$files?.length) return createHash('sha256').update(JSON.stringify([a.connection, a.call.path, v.account ?? null, v.$files.map((f) => f.held ?? createHash('sha256').update(f.data ?? '').digest('hex')).sort()])).digest('hex')
  } catch { /* no tool with files */ }
  return same(a)
}
export type Before = { at: number; how: 'waits' | 'done' | 'maybe'; say: string | null }

/** The large files a call names. In a text of its own the quotes would be escaped. */
export const heldIn = (body: Buffer | undefined): string[] => [...(body?.toString('latin1') ?? '').matchAll(/"held":"(f[0-9a-f]{24})"/g)].map((m) => m[1]!)

export function openAsks(file: string, now: () => number) {
  const db = new DatabaseSync(file)
  db.exec(`PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS asks (id TEXT PRIMARY KEY, creature INTEGER NOT NULL, life INTEGER NOT NULL, mark TEXT NOT NULL, connection TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, does TEXT NOT NULL,
      dest TEXT NOT NULL, why TEXT, method TEXT NOT NULL, path TEXT NOT NULL, headers TEXT NOT NULL, body BLOB, same TEXT NOT NULL, at INTEGER NOT NULL, state TEXT NOT NULL, answered_at INTEGER, status INTEGER, say TEXT, got_headers TEXT, got BLOB);
    CREATE INDEX IF NOT EXISTS asks_creature ON asks(creature, state)`)
  // one that was made before there were tools
  if (!(db.prepare('PRAGMA table_info(asks)').all() as Row[]).some((c) => c.name === 'shown')) db.exec('ALTER TABLE asks ADD COLUMN shown TEXT')
  // and before a service could ask something back
  if (!(db.prepare('PRAGMA table_info(asks)').all() as Row[]).some((c) => c.name === 'back')) db.exec('ALTER TABLE asks ADD COLUMN back TEXT')
  // and before the same was known again
  if (!(db.prepare('PRAGMA table_info(asks)').all() as Row[]).some((c) => c.name === 'goods')) db.exec('ALTER TABLE asks ADD COLUMN goods TEXT')
  // and before it was looked at again once it was out, and posts waited longer
  for (const [c, type] of [['waits_until', 'INTEGER'], ['out_at', 'INTEGER'], ['look_at', 'INTEGER'], ['looked_at', 'INTEGER'], ['trouble', 'TEXT'], ['due_at', 'INTEGER'], ['moved_to', 'INTEGER'], ['project', 'INTEGER']]) if (!(db.prepare('PRAGMA table_info(asks)').all() as Row[]).some((x) => x.name === c)) db.exec(`ALTER TABLE asks ADD COLUMN ${c} ${type}`)
  // whether it reached the service cannot be told, so it is not made again
  db.prepare("UPDATE asks SET state = 'failed', answered_at = ?, say = 'the relay stopped in the middle of it: it may have been done, or not: look before you do it again', body = NULL WHERE state = 'running'").run(now())
  const all = (sql: string, ...a: (string | number)[]) => db.prepare(sql).all(...a) as Row[]
  const rowOf = (r: Row): AskRow => ({ id: r.id as string, creature: r.creature as number, life: r.life as number, mark: r.mark as string, connection: r.connection as string, name: r.name as string, kind: r.kind as string, does: r.does as Does, to: r.dest as string, why: r.why as string | null,
    call: { method: r.method as string, path: r.path as string, headers: JSON.parse(r.headers as string) as Record<string, string>, ...(r.body ? { body: Buffer.from(r.body as Uint8Array) } : {}) },
    at: r.at as number, state: r.state as AskState, answeredAt: r.answered_at as number | null, status: r.status as number | null, say: r.say as string | null, shown: r.shown ? JSON.parse(r.shown as string) as AskShown : null, back: r.back ? JSON.parse(r.back as string) as Back : null, long: r.waits_until !== null, trouble: r.trouble as string | null, due: r.due_at as number | null, movedTo: r.moved_to as number | null, project: r.project as number | null })
  const viewOf = (r: AskRow): AskView => {
    const text = r.call.body ? textOf(r.call.body) : null, lines = r.shown?.lines.map((l) => ({ name: visible(l.name), value: visible(l.value), ...(l.rich ? { rich: true as const } : {}) })), cut = lines?.map((l) => ({ ...l, value: l.value.slice(0, SHOWN_LINE) }))
    return { id: r.id, creature: r.creature, at: r.at, connection: { id: r.connection, name: r.name, kind: r.kind }, does: r.does, method: r.call.method, to: r.to, path: r.call.path, headers: r.call.headers ?? {},
      size: r.call.body?.length ?? 0, text: text === null ? null : text.slice(0, SHOWN), more: cut ? cut.some((l, i) => l.value.length < lines![i]!.value.length) : r.call.body !== undefined && (text === null || text.length > SHOWN), shown: cut ? { ...r.shown, lines: cut } : null, ...(r.back ? { choices: r.back.choices.map((c) => ({ value: c.value, label: visible(c.label) })), ...(r.back.no ? { no: visible(r.back.no) } : {}) } : {}), why: r.why, state: r.state, answeredAt: r.answeredAt, status: r.status, say: r.say, ...(r.state === 'gone' && r.say?.startsWith(LAPSED) ? { lapsed: true as const } : {}), ...(r.trouble ? { trouble: r.trouble } : {}), ...(r.project ? { project: r.project } : {}) }
  }
  const end = (id: string, state: AskState, say: string | null, status: number | null = null) => db.prepare('UPDATE asks SET state = ?, answered_at = ?, say = ?, status = ?, back = NULL WHERE id = ?').run(state, now(), say, status, id)
  function sweep(): void {
    db.prepare("UPDATE asks SET state = 'gone', answered_at = ?, say = ? || cast((coalesce(waits_until, at + ?) - at) / ? AS INTEGER) || ' days' WHERE state = 'waiting' AND coalesce(waits_until, at + ?) < ?").run(now(), LAPSED, WAITS_MS, DAY, WAITS_MS, now())
    db.prepare("DELETE FROM asks WHERE state NOT IN ('waiting', 'running') AND look_at IS NULL AND max(answered_at, coalesce(looked_at, 0)) < ?").run(now() - WAITS_MS)
  }
  const get = (id: string): AskRow | null => { const r = db.prepare('SELECT * FROM asks WHERE id = ?').get(id) as Row | undefined; return r ? rowOf(r) : null }

  return {
    /** The last time the same went out after a yes, or may have, or waits: whoever asks can have forgotten it when its wake was cut off. */
    before(a: Pick<NewAsk, 'connection' | 'call'>): Before | null {
      const r = all("SELECT at, answered_at, state, say FROM asks WHERE goods = ? AND (state IN ('waiting', 'running', 'done') OR (state = 'failed' AND say LIKE '%may have been done%')) ORDER BY at DESC, rowid DESC LIMIT 1", goodsOf(a))[0]
      if (!r) return null
      const how = r.state === 'done' ? 'done' : r.state === 'failed' ? 'maybe' : 'waits'
      return { at: (r.answered_at ?? r.at) as number, how, say: how === 'done' ? r.say as string | null : null }
    },
    /** Keeps a call until somebody answers; the id of the same one when that waits already. */
    put(a: NewAsk): string {
      sweep()
      const key = same(a)
      const old = all('SELECT id, state, answered_at FROM asks WHERE creature = ? AND mark = ? AND same = ? ORDER BY at DESC', a.creature, a.mark, key)
      const waits = old.find((r) => r.state === 'waiting' || r.state === 'running')
      if (waits) return waits.id as string
      if (old.some((r) => r.state === 'no' && (r.answered_at as number) > now() - DAY)) throw new Refused(403, 'your person said no to this very call. Do not ask for it again today')
      const { n, size } = db.prepare("SELECT count(*) AS n, coalesce(sum(length(body)), 0) AS size FROM asks WHERE creature = ? AND state = 'waiting'").get(a.creature) as { n: number; size: number }
      if (n >= MAX_WAITING || size + (a.call.body?.length ?? 0) > MAX_BYTES) throw new Refused(429, 'too much waits for a yes from your person already; ask again when they have answered')
      const id = `c${randomBytes(6).toString('hex')}`
      db.prepare("INSERT INTO asks (id, creature, life, mark, connection, name, kind, does, dest, why, method, path, headers, body, same, at, shown, back, goods, waits_until, due_at, project, state) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'waiting')")
        .run(id, a.creature, a.life, a.mark, a.connection, a.name, a.kind, a.does, a.to, oneLine(a.why, 500), a.call.method, a.call.path, JSON.stringify(a.call.headers ?? {}), a.call.body ?? null, key, now(), a.shown ? JSON.stringify(a.shown) : null, a.back ? JSON.stringify(a.back) : null, goodsOf(a), a.long ? now() + WAITS_LONG_MS : null, a.due ?? null, a.project ?? null)
      return id
    },
    /** All that wait and all that were answered lately, the newest first. `still`: whether one that waits can still be made. */
    list(still: (r: AskRow) => boolean, /** the name of its project, which the person reads first */ project: (r: AskRow) => string | null = () => null): AskView[] {
      sweep()
      return all('SELECT * FROM asks ORDER BY at DESC, rowid DESC LIMIT ?', MAX_LIST).map((x) => {
        const r = rowOf(x)
        if (r.state === 'waiting' && !still(r)) { end(r.id, 'gone', 'the connection was taken back, or it lives no more'); return viewOf(get(r.id)!) }
        const name = r.state === 'waiting' && r.shown ? project(r) : null
        return viewOf(name ? { ...r, shown: { ...r.shown!, lines: [{ name: 'Project', value: name }, ...r.shown!.lines] } } : r)
      })
    },
    get,
    /** What was asked for a project that is over waits no more. */
    endedBut(open: number[]): AskRow[] {
      const l = all("SELECT * FROM asks WHERE state = 'waiting' AND project IS NOT NULL").map(rowOf).filter((r) => !open.includes(r.project!))
      for (const r of l) end(r.id, 'gone', 'the project it was for has ended')
      return l
    },
    /** The large files that a call which waits, or is being made, needs. */
    held: (): Set<string> => new Set(all("SELECT body FROM asks WHERE state IN ('waiting', 'running') AND body IS NOT NULL").flatMap((r) => heldIn(Buffer.from(r.body as Uint8Array)))),
    /** True for one caller only: whoever gets it makes the call. */
    claim: (id: string): boolean => db.prepare("UPDATE asks SET state = 'running' WHERE id = ? AND state = 'waiting'").run(id).changes === 1,
    refuse: (id: string, why: string | null): boolean => db.prepare("UPDATE asks SET state = 'no', answered_at = ?, say = ?, back = NULL WHERE id = ? AND state = 'waiting'").run(now(), oneLine(why, 500), id).changes === 1,
    fail: (id: string, state: 'failed' | 'gone', say: string) => { end(id, state, say) },
    answered(id: string, a: Answer): void {
      end(id, a.status < 400 ? 'done' : 'failed', oneLine(a.say, 300), a.status)
      db.prepare('UPDATE asks SET got_headers = ?, got = ? WHERE id = ?').run(JSON.stringify(a.headers), a.body, id)
    },
    /** All that is to go out at a time and has no yes yet, and what has one and got a new day that is still to come. */
    planned: (): AskRow[] => all("SELECT * FROM asks WHERE due_at IS NOT NULL AND (state IN ('waiting', 'running') OR (state = 'done' AND coalesce(moved_to, due_at) > ?))", now()).map(rowOf),
    /** Another day for one that waits. `same` stays: whoever asks for the very same again is told that it waits. */
    move(id: string, at: number, body: Buffer, shown: AskShown | null): void { db.prepare("UPDATE asks SET moved_to = ?, body = ?, shown = ? WHERE id = ? AND state = 'waiting'").run(at, body, shown ? JSON.stringify(shown) : null, id) },
    /** It is out, or will be at that time: from then on it is looked at again a few times. */
    watch(id: string, at: number): void { db.prepare("UPDATE asks SET out_at = ?, look_at = ? WHERE id = ? AND state = 'done'").run(at, at + LOOKS_MS[0]!, id) },
    /** What went out and is to be looked at now. */
    toLook: (): AskRow[] => all("SELECT * FROM asks WHERE state = 'done' AND look_at <= ? ORDER BY look_at LIMIT 20", now()).map(rowOf),
    /** What was found: words when something is wrong, null when it is as it should be, undefined when nobody could say. */
    looked(id: string, trouble: string | null | undefined): void {
      const r = db.prepare('SELECT out_at FROM asks WHERE id = ?').get(id) as Row | undefined, out = r?.out_at as number | null
      if (!r || out === null) return
      const next = trouble ? null : trouble === null ? LOOKS_MS.map((ms) => out + ms).find((t) => t > now()) ?? null : now() + AGAIN_MS
      db.prepare('UPDATE asks SET look_at = ?, looked_at = ?, trouble = ? WHERE id = ?').run(next !== null && next < out + GIVE_UP_MS ? next : null, now(), oneLine(trouble, 400), id)
    },
    /** What the service answered to one of these; null when there is no answer. */
    got(id: string): Answer | null {
      const r = db.prepare('SELECT status, got_headers, got FROM asks WHERE id = ? AND got IS NOT NULL').get(id) as Row | undefined
      return r ? { status: r.status as number, headers: JSON.parse(r.got_headers as string) as Record<string, string>, body: Buffer.from(r.got as Uint8Array) } : null
    },
    /** Its own, by its token: another creature in the same place has another. */
    of: (creature: number, mark: string): AskRow[] => { sweep(); return all('SELECT * FROM asks WHERE creature = ? AND mark = ? ORDER BY at DESC, rowid DESC LIMIT 50', creature, mark).map(rowOf) },
    view: viewOf,
    close: () => db.close(),
  }
}
export type Asks = ReturnType<typeof openAsks>
