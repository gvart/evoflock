import { readdirSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathsOf } from '../../src/creatures.ts'
import * as helper from '../../src/helper.ts'
import { readLives } from '../../src/lives.ts'
import { T } from './life.ts'
import { mindWorld } from './minds.ts'

const engine = (f: string) => import(join(import.meta.dirname, '..', '..', '..', 'engine', 'src', f))

/** Creature 1 with memories; children are born in containers, and the real engine takes their genes. */
export function house(o: Parameters<typeof mindWorld>[0] = {}) {
  const w = mindWorld(o)
  const dataOfAny = (id: number) => (id === 1 ? w.e.dataDir : w.dataOf(id))
  const sql = <T>(id: number, fn: (db: DatabaseSync) => T): T => { const db = new DatabaseSync(join(dataOfAny(id), 'brain.db')); try { return fn(db) } finally { db.close() } }
  const ok = async (c: Record<string, unknown>) => { const r = await w.s.handle(c); assert.equal(r.ok, true, r.error); return r }
  const remember = (id: number, n: number, kind: string, text: string, made = T + n) => sql(id, (db) => { db.prepare('INSERT INTO nodes (id, kind, text, created_at, strength) VALUES (?, ?, ?, ?, 0.8)').run(n, kind, text, made) })
  const texts = (id: number) => sql(id, (db) => (db.prepare('SELECT text FROM nodes ORDER BY id').all() as { text: string }[]).map((r) => r.text))
  /** its engine starts for the first time */
  const starts = async (id: number) => {
    const { takeGenes } = await engine('genes.ts'), { openBrainDb } = await engine('db.ts'), { openJournal } = await engine('journal.ts'), { fakeClock } = await engine('clock.ts')
    const dir = dataOfAny(id), clock = fakeClock(T), db: DatabaseSync = openBrainDb(dir, clock)
    takeGenes(db, dir, openJournal(dir, clock)); db.close()
  }
  const child = async (from: unknown, over: Record<string, unknown> = {}) => {
    const r = await ok({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', from, ...over })
    await helper.lastBirth
    await starts(r.creatureId!)
    return r.creatureId!
  }
  const keeperOf = (id: number) => (id === 1 ? w.e.keeperData : pathsOf(w.roots, id).keeper)
  const lifeOf = (id: number) => readLives(keeperOf(id)).at(-1)!
  /** every file of the house that has these words anywhere in its bytes */
  const holding = (words: string) => [w.root, w.l.root].flatMap((d) => readdirSync(d, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && readFileSync(join(f.parentPath, f.name)).includes(words)).map((f) => join(f.parentPath, f.name)))
  return { ...w, sql, ok, remember, texts, starts, child, keeperOf, lifeOf, holding }
}
