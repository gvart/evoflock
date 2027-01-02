// The creatures' side of jobs and projects in a demo house: what an engine would send, sent by a test.
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Chat, type Life } from '../../src/chat.ts'
import { peopleHere } from '../../src/chat-serve.ts'
import { Jobs } from '../../src/jobs.ts'
import { Projects } from '../../src/projects.ts'
import type { Demo } from './demo.ts'

/** Needs a house of two or more. `job` and `step` do as the creature with that number; `file` is one it made. */
export function workIn(house: Demo) {
  const root = dirname(dirname(dirname(house.dataOf(2)))), keeperData = join(root, 'keeper'), board = (f: string) => join(keeperData, 'board', f)
  const people = peopleHere({ keeperData, creaturesDir: join(root, 'creatures'), envDir: join(root, 'etc'), livesDir: join(root, 'lives') }, house.dataOf(1), true, Date.now)
  const chat = new Chat(board('chat.db'), Date.now, people), jobs = new Jobs(board('jobs.db'), Date.now, people, () => chat), projects = new Projects(board('projects.db'), Date.now, people, () => chat)
  chat.lent = (id, by) => jobs.lends(id, by) || projects.lends(id, by)
  const me = (id: number): Life => ({ creature: id, life: people.life(id)!.id })
  return {
    jobs, projects,
    job: (id: number, what: string, x: object = {}) => jobs.act(me(id), { do: what, ...x }, null),
    step: (id: number, what: string, x: object = {}) => projects.act(me(id), { do: what, ...x }, null),
    /** What it makes of a big request by itself, with the card in its talk, as the keeper does. */
    alone(id: number, v: Record<string, unknown>): { id: number; room: number; project: number } {
      const room = chat.roomWith(id)
      chat.say(room, { text: 'Build a website for our garden club, and put it online.' })
      const r = projects.startOwn(me(id), v, null)
      chat.keepCommand(room, r.name as string, { project: r.id })
      return { id: r.id as number, room, project: r.project as number }
    },
    /** What it says to the person, with files of its own. */
    says(id: number, text: string, files: { name: string; text: string }[] = []): number {
      const l = files.map((f) => { const at = chat.newFileId(); writeFileSync(chat.fileAt(at), f.text); return chat.keep(at, me(id), f.name, Buffer.byteLength(f.text)) })
      const db = new DatabaseSync(join(house.dataOf(id), 'brain.db'))
      try { db.prepare("INSERT INTO messages (direction, text, at, files) VALUES ('out', ?, ?, ?)").run(text, Date.now(), JSON.stringify(l)) } finally { db.close() }
      return chat.roomWith(id)
    },
    /** What the last piece of work on a job has cost; `counted` false: a part of it has no price. */
    cost(job: number, usd: number, counted: boolean, week = 0) { const db = new DatabaseSync(board('jobs.db')); try { db.prepare('UPDATE works SET usd = ?, counted = ?, week = ?, settled = 1 WHERE run = (SELECT max(id) FROM runs WHERE job = ?)').run(usd, counted ? 1 : 0, week, job) } finally { db.close() } },
    /** As after one of its team ended: who it lost, by the names they had. */
    lost(id: number, lead: string | null, checker: string | null) { const db = new DatabaseSync(board('projects.db')); try { db.prepare('UPDATE projects SET lost = ? WHERE id = ?').run(JSON.stringify({ lead, checker, at: Date.now() }), id) } finally { db.close() } },
    /** Its person last looked so long ago. */
    /** A step that was done long ago and put away from the board. */
    putAway(step: number) { const db = new DatabaseSync(board('projects.db')); try { db.prepare("UPDATE steps SET state = 'done', result = 'Done long ago.', since = ?, away = ? WHERE id = ?").run(Date.now() - 60 * 86_400_000, Date.now() - 15 * 86_400_000, step) } finally { db.close() } },
    lookedAgo(id: number, ms: number) { const db = new DatabaseSync(board('projects.db')); try { db.prepare('UPDATE projects SET looked_at = ? WHERE id = ?').run(Date.now() - ms, id) } finally { db.close() } },
    /** The week of a project without an end is over: its report is due. */
    weekOver(id: number) { const db = new DatabaseSync(board('projects.db')); try { db.prepare('UPDATE projects SET report_at = ?, week_from = ? WHERE id = ?').run(Date.now() - 1000, Date.now() - 7 * 86_400_000, id) } finally { db.close() } projects.turns() },
    file(by: number | null, name: string, text = 'x') { const id = chat.newFileId(); writeFileSync(chat.fileAt(id), text); return chat.keep(id, by === null ? null : me(by), name, text.length).id },
  }
}
