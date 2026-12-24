// The real steward, and the web app over it, with three creatures that live and a list of accounts for all of them.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { mindWorld } from './minds.ts'
import { createBrain, makeWorld } from './seed.ts'
import { addCreature, pathsOf } from '../../src/creatures.ts'
import { EventLog } from '../../src/log.ts'
import { keyFor, readSealed } from '../../src/seal.ts'

export const SECRET = 'SENTINEL-pass-1'
export const mail = { service: 'Mail', username: 'robin@example.org', secret: SECRET, note: 'IMAP imap.example.org' }
export const forum = { service: 'Forum', username: 'robin', secret: 'SENTINEL-forum' }
const life = (name: string | null) => JSON.stringify([{ lifeId: 1, name, bornAt: 1, lifespanDays: null, diesAt: null, mode: 'with', diedAt: null, lastWords: null, archivePath: null }])

/** 1 lives bare, 2 and 3 in containers. */
export function accountsWorld(o: Parameters<typeof mindWorld>[0] = {}) {
  const m = mindWorld(o)
  const homes = new Map([[1, m.e.creatureHome]])
  for (const id of [2, 3]) {
    addCreature(m.roots.keeperData, 1)
    const p = pathsOf(m.roots, id)
    for (const d of [p.home, p.data, p.keeper]) mkdirSync(d, { recursive: true })
    writeFileSync(join(p.keeper, 'lives.json'), life(null))
    homes.set(id, p.home)
  }
  const file = (id: number) => join(homes.get(id)!, 'accounts.json')
  const read = (id: number) => (existsSync(file(id)) ? JSON.parse(readFileSync(file(id), 'utf8')) : [])
  const write = (id: number, v: unknown) => writeFileSync(file(id), typeof v === 'string' ? v : JSON.stringify(v))
  const saved = () => readSealed({ file: join(m.accounts, 'accounts.sealed'), key: keyFor(m.accounts, 'accounts'), what: 'accounts' }) as any[]
  const add = async (a: object = mail) => { const r = await m.s.handle({ do: 'account-add', account: a }); assert.equal(r.ok, true, r.error); return r.account!.id }
  const give = (id: string, creature: number, on = true) => m.s.handle({ do: 'account-give', id, creature, give: on })
  const list = async () => (await m.s.handle({ do: 'account-list' })).shared!
  /** The web app over it, with creature 2, Moss, and its own log. */
  const web = async () => {
    const p = pathsOf(m.roots, 2)
    const two = new EventLog(join(p.keeper, 'events.db'))
    const brain = createBrain(join(p.data, 'brain.db'))
    brain.prepare("INSERT INTO state (key, value) VALUES ('name', 'Moss')").run()
    brain.close()
    writeFileSync(join(p.data, 'life.json'), JSON.stringify({ lifeId: 1, bornAt: 1, lifespanDays: null, diesAt: null, mode: 'with' }))
    const x = await makeWorld({ web: (dir) => ({ keeperData: dir, creatureData: dir, send: (c) => m.s.handle(c), creatures: {
      list: () => [{ id: 1, runtime: 'bare' }, { id: 2, runtime: 'container' }],
      options: (id) => (id === 2 ? { log: two, brainPath: join(p.data, 'brain.db'), shotsDir: dir, keeperData: p.keeper, creatureData: p.data, send: (c) => m.s.handle({ ...c, creature: 2 }) } : null),
    } }) })
    writeFileSync(join(x.dir, 'setup.json'), JSON.stringify({ setupDone: true, passwordChanged: true, choices: {} }))
    writeFileSync(join(x.dir, 'lives.json'), life('Wren'))
    return { x, two }
  }
  return { m, homes, web, file, read, write, saved, add, give, list }
}
