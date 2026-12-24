// The creatures' side of jobs and projects in a demo house: what an engine would send, sent by a test.
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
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
    file(by: number, name: string, text = 'x') { const id = chat.newFileId(); writeFileSync(chat.fileAt(id), text); return chat.keep(id, me(by), name, text.length).id },
  }
}
