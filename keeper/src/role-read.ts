import { openBrain, type BrainDb } from './brain-read.ts'
import type { Board } from './board.ts'
import { talkIn, syncTalk } from './chat-serve.ts'
import { No, type Chat, type Life } from './chat.ts'
import type { AnyCommand } from './helper-client.ts'
import type { Result } from './helper.ts'
import { isText } from './home-files.ts'
import type { Read } from './roles.ts'

/** What a role may read of one it looks after, and which rooms and boards it reaches. Whether it may was decided before, by the
 *  helper; what goes out has no password in it, and no name of somebody the reader does not know. */
export type Reading = {
  chat: Chat
  /** its brain, and memories that are being deleted for good */
  mind(id: number): { brain: string; hidden: { id: number; made: number }[] }
  ask(c: AnyCommand): Promise<Result>
}
export type Wish = { project?: unknown; path?: unknown; find?: unknown }

const MAX_WAKES = 20, MAX_GOALS = 20, MAX_PROJECTS = 100, MAX_FILES = 500, MAX_THOUGHTS = 80, MAX_WORDS = 60
const MAX_TEXT = 1000, MAX_FILE_TEXT = 40_000
const iso = (t: unknown) => (typeof t === 'number' && Math.abs(t) < 8e15 ? new Date(t).toISOString() : null)

/** Every text in it put through `fn`, all at once; the keys are ours. */
async function through<T>(v: T, fn: (texts: string[]) => Promise<string[]>): Promise<T> {
  const texts: string[] = []
  const collect = (x: unknown): void => { if (typeof x === 'string') texts.push(x); else if (x && typeof x === 'object') Object.values(x).forEach(collect) }
  collect(v)
  const out = await fn(texts)
  if (out.length !== texts.length) throw new No('that cannot be read right now', 503)
  let i = 0
  const put = (x: unknown): unknown => (typeof x === 'string' ? out[i++]! : Array.isArray(x) ? x.map(put) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, put(y)])) : x)
  return put(v) as T
}

export async function readFor(me: Life, target: number, what: Read, w: Wish, o: Reading): Promise<unknown> {
  const { brain, hidden } = o.mind(target)
  const inBrain = <T>(fn: (db: BrainDb) => T): T => {
    const db = openBrain(brain)
    try { return fn(db) } catch { throw new No('its mind cannot be read right now', 503) } finally { db.close() }
  }
  const home = async (c: AnyCommand): Promise<Result> => {
    const r = await o.ask({ ...c, creature: target } as AnyCommand)
    if (!r.ok) throw new No(r.error && !r.status ? r.error : 'its files cannot be read right now', r.status ?? 400)
    if (r.missing) throw new No('there is no such file or project', 404)
    return r
  }
  let v: unknown
  if (what === 'story' && w.path !== undefined) {
    const r = await home({ do: 'home-file', project: w.project as string, path: w.path as string })
    const data = r.data === undefined ? null : Buffer.from(r.data, 'base64')
    if (!data || !isText(data)) throw new No(data ? 'that file is no text' : 'that file is too large', 409)
    const text = data.toString('utf8')
    // cut after it was cleaned: half a password would not be found
    v = { project: w.project, path: w.path, text, bytes: data.length }
    if (data.length > 1024 * 1024) throw new No('that file is too large', 409)
  } else if (what === 'story' && w.project !== undefined) {
    const { entries = [] } = await home({ do: 'home-tree', project: w.project as string })
    v = { project: w.project, files: entries.filter((e) => e.type === 'f').slice(0, MAX_FILES).map((e) => ({ path: e.path, bytes: e.size })) }
  } else if (what === 'story') {
    const { wakes, goals } = inBrain((db) => ({
      wakes: db.prepare(`SELECT started_at AS from_, ended_at AS to_, status, substr(note, 1, ${MAX_TEXT}) AS note FROM wakes WHERE COALESCE(kind, 'wake') = 'wake' ORDER BY id DESC LIMIT ?`).all(MAX_WAKES).map((x) => ({ from: iso(x.from_), to: iso(x.to_), ended: x.status, note: x.note })),
      goals: db.prepare(`SELECT substr(text, 1, ${MAX_TEXT}) AS text, status FROM goals ORDER BY id DESC LIMIT ?`).all(MAX_GOALS),
    }))
    const { folders = [] } = await home({ do: 'home-folders' })
    const { projects = [] } = folders.length ? await home({ do: 'home-projects', projects: folders.slice(0, MAX_PROJECTS) }) : {}
    v = { wakes, goals, projects: projects.filter((p) => p.exists).map((p) => ({ project: p.id, title: p.title, about: p.about ?? null, files: p.files })) }
  } else if (what === 'thoughts') {
    const find = typeof w.find === 'string' ? w.find.trim().slice(0, 200) : ''
    v = inBrain((db) => ({
      self: db.prepare('SELECT substr(text, 1, 4000) AS text FROM identity ORDER BY version DESC LIMIT 1').get()?.text ?? null,
      thoughts: db.prepare(`SELECT id, created_at AS made, kind, substr(text, 1, ${MAX_TEXT}) AS text, strength FROM nodes WHERE archived = 0 AND instr(lower(text), lower(?)) > 0 ORDER BY strength DESC, id DESC LIMIT ?`).all(find, MAX_THOUGHTS + hidden.length)
        .filter((n) => !hidden.some((x) => x.id === n.id && x.made === n.made)).slice(0, MAX_THOUGHTS).map((n) => ({ kind: n.kind, text: n.text, sure: n.strength, since: iso(n.made) })),
    }))
  } else {
    // what they said last may be in its brain alone
    inBrain((db) => syncTalk(o.chat, target, (count, before) => talkIn(db, count, before)))
    v = { talks: o.chat.words(o.chat.roomWith(target), { limit: MAX_WORDS }).filter((x) => x.kind === 'said' && !x.gone).map((x) => ({ at: iso(x.at), by: x.creature === null ? 'your person' : 'it', text: x.text, files: x.files.map((f) => f.name) })) }
  }
  return through(v, async (texts) => {
    const r = await o.ask({ do: 'role-clean', target, texts })
    // without that nothing goes out
    if (!r.ok || !r.role?.texts) throw new No('that cannot be read right now', 503)
    return r.role.texts.map((t) => { const s = o.chat.readableFor(me, t); return s.length > MAX_FILE_TEXT ? `${s.slice(0, MAX_FILE_TEXT)}\n[cut here]` : s })
  })
}

// ---- rooms and boards
export type Place = { id: string; name: string }
/** Rooms where everyone is somebody it looks after, or itself: nobody else is to notice what a role does. */
export function roomsOf(chat: Chat, by: number, over: number[]): (Place & { with: number[] })[] {
  return chat.rooms().filter((r) => r.kind === 'room' && !r.closed && r.members.length > 0 && r.members.every((m) => m.creature === by || over.includes(m.creature)))
    .map((r) => ({ id: String(r.id), name: r.name ?? '', with: r.members.map((m) => m.creature) }))
}
/** The same for boards. A board that others came out of closes them too, so it has to reach those as well. */
export function boardsOf(board: Board, by: number, over: number[]): Place[] {
  const all = board.boards().filter((b) => !b.closed)
  const mine = (id: number) => board.membersOf(id).every((m) => m === by || over.includes(m))
  const from = (id: number): number[] => all.filter((b) => b.circle === id).flatMap((b) => [b.id, ...from(b.id)])
  return all.filter((b) => b.id !== 1 && board.membersOf(b.id).length > 0 && [b.id, ...from(b.id)].every(mine)).map((b) => ({ id: String(b.id), name: b.name }))
}
export function pickOf<T extends Place>(places: T[], v: unknown, what: string): T {
  const s = typeof v === 'string' || typeof v === 'number' ? String(v).trim().toLowerCase() : '', named = places.filter((p) => p.name.toLowerCase() === s)
  const x = named.length === 1 ? named[0] : places.find((p) => p.id === s)
  if (!x) throw new No(named.length > 1 ? `more than one ${what} has that name: say its id, ${named.map((p) => p.id).join(' or ')}` : `there is no ${what} like that for you`, named.length > 1 ? 409 : 404)
  return x
}
