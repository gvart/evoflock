import type { DatabaseSync } from 'node:sqlite'
import { nameRe, type Chat, type People } from './chat.ts'

/** How the creatures of this machine get on, for the owner's page alone: what each said it feels towards another (its
 *  brain), and who wrote to whom and who was left without an answer (the chat). Only pairs that met by name are here.
 *  Nothing is taken from boards: who is behind a name there is not for this to tell. */
const MIN = 60_000
const DAY = 24 * 60 * MIN
const BACK = 14 * DAY
const TALKING = 10 * MIN
const NO_ANSWER = 60 * MIN
const HALF_LIFE = 5 * DAY // as in engine/src/brain.ts
const CLEAR = 0.15 // weaker than this it says nothing

export type Felt = { word: string; cause: string; valence: number; arousal: number; at: number }
/** From its brain: how it feels, and the last it felt towards each name it gave. */
export type Feelings = { mood: Felt | null; towards: (Felt & { name: string })[] }
type Side = { /** what it feels towards the other one, weaker with time */ feels: Felt | null; /** when it last wrote to the other one */ wroteAt: number | null; /** it read what the other one wrote to it then, and has not answered */ silentSince: number | null }
export type Tie = { a: number; b: number; metAt: number; line: 'well' | 'angry' | 'silent' | null; talking: boolean; ofA: Side; ofB: Side }

type Word = { id: number; room: number; creature: number; life: number; text: string; at: number; to: number | null }

export function tiesOf(ch: Chat, people: People, feelings: (id: number) => Feelings | null, now: number): { creatures: { id: number; name: string | null; mood: Felt | null }[]; ties: Tie[] } {
  const here = people.ids().filter((id) => people.life(id))
  const felt = new Map(here.map((id) => [id, feelings(id)]))
  const pairs = ch.known()
  const metAt = new Map(pairs.flatMap((p) => [[`${p.a}>${p.b}`, p.at], [`${p.b}>${p.a}`, p.at]]))
  const wrote = writing(ch.db, people, now)
  const names = new Map(here.map((id) => [id, namesOf(ch.db, people, id)]))

  /** The newest feeling of x that is about y: said since they met, with a name that only y had of those x knows. */
  const feels = (x: number, y: number): Felt | null => {
    for (const f of [...(felt.get(x)?.towards ?? [])].sort((p, q) => q.at - p.at)) {
      if (f.at > now || f.at <= now - BACK) continue
      const who = here.filter((id) => (metAt.get(`${x}>${id}`) ?? Infinity) <= f.at && names.get(id)!.has(f.name))
      const called = who.filter((id) => people.name(id) === f.name)
      if ((called.length === 1 ? called : who).join() !== String(y)) continue
      const { name: _, ...rest } = f
      return { ...rest, valence: f.valence * 0.5 ** ((now - f.at) / HALF_LIFE) }
    }
    return null
  }
  const side = (x: number, y: number): Side => {
    const mine = wrote.get(`${x}>${y}`), theirs = wrote.get(`${y}>${x}`)
    return { feels: feels(x, y), wroteAt: mine?.at ?? null, silentSince: theirs?.waits != null && theirs.waits <= now - NO_ANSWER ? theirs.waits : null }
  }
  return {
    creatures: here.map((id) => ({ id, name: people.name(id), mood: felt.get(id)?.mood ?? null })),
    ties: pairs.map(({ a, b, at }) => {
      const ofA = side(a, b), ofB = side(b, a), both = [ofA, ofB]
      const recent = (s: Side) => s.wroteAt !== null && s.wroteAt > now - TALKING
      return {
        a, b, metAt: at, talking: both.every(recent),
        line: both.some((s) => s.feels && s.feels.valence <= -CLEAR && s.feels.arousal >= 0.5) ? 'angry'
          : both.some((s) => s.silentSince !== null) ? 'silent'
          : both.some((s) => s.feels && s.feels.valence >= CLEAR) && !both.some((s) => s.feels && s.feels.valence <= -CLEAR) ? 'well' : null,
        ofA, ofB,
      }
    }),
  }
}

/** Every name the creature had in this life, as the others in its rooms were told it. */
function namesOf(db: DatabaseSync, people: People, id: number): Set<string> {
  const life = people.life(id)!.id
  const rows = db.prepare('SELECT name FROM words WHERE creature = ? AND life = ? AND name IS NOT NULL UNION SELECT name FROM members WHERE creature = ? AND life = ? AND name IS NOT NULL').all(id, life, id, life) as { name: string }[]
  const now = people.name(id)
  return new Set([...rows.map((r) => r.name), ...(now === null ? [] : [now])])
}

/** For "x>y": when x last wrote to y, and since when y has read something of x and not answered. To one of many in a room
 *  is what answers its words or names it; to the only other one there is everything. */
function writing(db: DatabaseSync, people: People, now: number): Map<string, { at: number; waits: number | null }> {
  const lives = new Map(people.ids().map((id) => [id, people.life(id)?.id]))
  const words = db.prepare(`SELECT w.id, w.room_id AS room, w.creature, w.life, w.text, w.at, a.creature AS "to" FROM words w JOIN rooms r ON r.id = w.room_id LEFT JOIN words a ON a.id = w.answers
    WHERE r.kind = 'room' AND w.kind = 'said' AND w.creature <> 0 AND w.only_to IS NULL AND w.gone_at IS NULL AND w.at > ? ORDER BY w.id`).all(now - BACK) as Word[]
  const given = db.prepare(`SELECT f.creature AS id, f.life, coalesce(h.read_n >= f.n, 0) AS read, EXISTS (SELECT 1 FROM faces c WHERE c.word_id = f.word_id AND c.creature = f.creature) AS faced
    FROM feed f LEFT JOIN heard h ON h.creature = f.creature AND h.life = f.life WHERE f.word_id = ? AND f.kind = 'said' AND f.creature <> ?`)
  const rooms = new Map<number, Map<string, { at: number; waits: number | null }>>()
  for (const w of words) {
    if (lives.get(w.creature) !== w.life) continue
    let room = rooms.get(w.room)
    if (!room) rooms.set(w.room, room = new Map())
    // whatever it says in a room is an answer to those who waited for one there
    for (const [key, o] of room) if (key.endsWith(`>${w.creature}`)) o.waits = null
    const heard = (given.all(w.id, w.creature) as { id: number; life: number; read: number; faced: number }[]).filter((g) => lives.get(g.id) === g.life)
    const to = w.to ? heard.filter((g) => g.id === w.to) : heard.length === 1 ? heard : heard.filter((g) => { const n = people.name(g.id); return n !== null && nameRe(n).test(w.text) })
    for (const g of to) {
      const key = `${w.creature}>${g.id}`
      room.set(key, { at: w.at, waits: g.faced ? null : room.get(key)?.waits ?? (g.read ? w.at : null) })
    }
  }
  const out = new Map<string, { at: number; waits: number | null }>()
  for (const room of rooms.values()) for (const [key, o] of room) {
    const was = out.get(key), waits = [was?.waits, o.waits].filter((x): x is number => x != null)
    out.set(key, { at: Math.max(was?.at ?? 0, o.at), waits: waits.length ? Math.min(...waits) : null })
  }
  return out
}
