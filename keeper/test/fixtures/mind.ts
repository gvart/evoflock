// A mind with something in it, for the pages that show one: topics, beliefs that moved, memories that fade, a long sleep, and
// a version from a week ago to compare with.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createBrain } from './seed.ts'

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
const TOPICS: [string, number][] = [['Birds', 52], ['House', 22], ['You', 12], ['Sounds', 11], ['Weather', 9], ['Drawings', 6], ['Writing', 4]]
const BELIEFS: [text: string, topic: number, now: number, before: number][] = [
  ['The feeder is busiest after four.', 1, 0.86, 0.52], ['Mornings are for maintenance.', 7, 0.34, 0.71], ['Birds know each other.', 1, 0.92, 0.9], ['The fan is a kind of memory.', 4, 0.55, 0.52], ['You like short answers.', 3, 0.8, 0.79], ['Fog comes from the north.', 5, 0.42, 0.45], ['A project can be finished.', 7, 0.74, 0.72], ['I draw better at noon.', 6, 0.5, 0.48], ['Nobody reads a report.', 7, 0.3, 0.33],
]
/** Three that nobody would find by chance. The first is likely gone after tonight. */
export const FADING = 'A magpie came once, in the rain.', LONELY = 'The attic smells of apples.', BIRD = 'Three sparrows sat on the left perch.'

/** Fills the mind of a creature of the demo. `more`: that many memories besides. `old`: a version of a week ago. */
export function seedMind(brain: string, backups: string | null, o: { more?: number; now?: number } = {}): void {
  const now = o.now ?? Date.now(), slept = now - 10 * HOUR
  const fill = (db: DatabaseSync, week: boolean) => {
    db.exec("DELETE FROM nodes")
    const topic = db.prepare('INSERT INTO topics (id, name, place, created_at) VALUES (?, ?, ?, ?)')
    TOPICS.forEach(([name], i) => topic.run(i + 1, name, i, now - 30 * DAY))
    const node = db.prepare('INSERT INTO nodes (id, kind, text, created_at, last_used_at, decayed_at, strength, valence, source_wake, archived, topic) VALUES (?, ?, ?, ?, ?, ?, ?, 0.2, 1, 0, ?)')
    BELIEFS.forEach(([text, t, s, was], i) => node.run(i + 1, 'belief', week && i === 0 ? 'The feeder is busy in the afternoon.' : text, now - (20 - i) * DAY, now - DAY, slept, week ? was : s, t))
    if (week) return
    node.run(20, 'episode', FADING, now - 26 * DAY, now - 20 * DAY, slept, 0.101, 1)
    node.run(21, 'episode', LONELY, now - 20 * DAY, null, slept, 0.14, null)
    node.run(22, 'episode', BIRD, now - 3 * HOUR, null, null, 0.5, 1)
    node.run(23, 'person', 'My person asked if I mind the rain.', now - 2 * DAY, null, slept, 0.6, 3)
    let id = 100
    const say = ['came to the feeder', 'was louder than before', 'stood still for a while', 'was gone when I looked', 'looked different at dusk']
    TOPICS.forEach(([name, n], t) => { for (let i = 0; i < n; i++, id++) node.run(id, 'episode', `${name}, note ${i + 1}: it ${say[i % 5]}.`, now - ((i * 7) % 28) * DAY - HOUR, i % 3 ? now - (i % 9) * DAY : null, slept, i % 11 === 5 ? 0.13 : 0.3 + ((i * 13) % 60) / 100, t + 1) })
    for (let i = 0; i < (o.more ?? 0); i++, id++) node.run(id, 'episode', `Small thing number ${i + 1}.`, now - 9 * DAY, null, slept, 0.4 + (i % 50) / 100, (i % 7) + 1)
    const link = db.prepare('INSERT INTO links (from_node, to_node, kind, weight) VALUES (?, ?, ?, ?)')
    link.run(22, 100, 'associated', 0.8); link.run(22, 104, 'contradicts', 0.6); link.run(22, 1, 'supports', 0.7); link.run(23, 125, 'associated', 0.4)
    db.prepare('INSERT INTO derived_from (node_id, from_node, source_wake) VALUES (1, 22, 2), (1, 100, 2)').run()
    db.prepare('INSERT INTO revisions (node_id, before, after, why, at, source_wake) VALUES (1, ?, ?, ?, ?, 2)').run('The feeder is busy in the afternoon.', BELIEFS[0]![0], 'Three evenings in a row were the loudest.', now - 2 * DAY)
    db.prepare("INSERT OR REPLACE INTO sleeps (wake_id, started_at, ended_at, status, applied, archived_nodes) VALUES (2, ?, ?, 'applied', ?, 0)").run(slept, now - 7 * HOUR, JSON.stringify({ merges: 1, beliefs: 2, revisions: 1, links: 3, contradictions: 0, self: 0, topics: 12 }))
  }
  const db = new DatabaseSync(brain)
  try { fill(db, false) } finally { db.close() }
  if (!backups) return
  mkdirSync(backups, { recursive: true })
  const at = new Date(now - 8 * DAY).toISOString().slice(0, 19).replace(/:/g, '-'), old = createBrain(join(backups, `brain-${at}.db`), { wal: false })
  try { old.prepare("INSERT INTO wakes (id, reason, started_at, status, model) VALUES (1, 'first light', ?, 'ok', 'sonnet')").run(now - 30 * DAY); fill(old, true) } finally { old.close() }
}
