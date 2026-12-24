// A life with something to look back on, for the pages of Versions: three weeks of nights saved over the real API, a way it
// left, a star, names, a body that grew, a child and a copy. Only the dates are moved back by hand.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { night, start, type Counts, type State } from '../../src/evolve.ts'
import { markOf } from '../../src/genes.ts'
import type { Index } from '../../src/version-list.ts'
import { DEMO_PASSWORD, type Demo } from './demo.ts'

const DAY = 86_400_000
export type Api = (method: string, path: string, body?: unknown) => Promise<any>
export async function apiOf(d: Demo): Promise<Api> {
  const headers = { 'content-type': 'application/json' }
  const cookie = (await fetch(`${d.base}/login`, { method: 'POST', headers, body: JSON.stringify({ password: DEMO_PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  return async (method, path, body) => {
    const r = await fetch(`${d.base}/api${path}`, { method, headers: { ...headers, cookie, origin: d.base }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), v = await r.json() as any
    if (!r.ok || v.ok === false) throw new Error(`${method} ${path}: ${r.status} ${v.error}`)
    return v
  }
}
/** Where the keeper has creature 2 and up. */
export const keeperOf = (d: Demo, id: number) => join(d.dataOf(id), '..', '..', '..', 'keeper', 'creatures', String(id))

const LEARNS: [kind: string, text: string][] = [
  ['belief', 'Old notes are worth reading twice.'], ['skill', 'I put a date on every note I write.'], ['episode', 'I found a note about beans from last spring.'], ['belief', 'Two notes that disagree are both useful.'],
  ['question', 'Why do the beans grow better by the wall?'], ['preference', 'I like short lists.'], ['episode', 'I asked how tall the wall is.'], ['skill', 'I say which note a fact came from.'], ['belief', 'The wall keeps the warmth of the day.'], ['episode', 'I drew the garden from above.'],
]
const DAYS = 14
/** Moss gets a past. Gives the versions by their names here. */
export async function past(d: Demo, api: Api, id = 2): Promise<{ first: string; star: string; left: string; back: string; last: string }> {
  const cmd = async (o: Record<string, unknown>) => await api('POST', `/c/${id}/command`, o), save = async () => (await cmd({ do: 'version-save' })).version as string
  const nature = (n: number) => JSON.stringify({ curious: 50 + 2 * n, careful: 60 - n, playful: 50, talkative: 40 + (n > 6 ? 12 : 0), restless: 50 - n })
  const live = (n: number) => d.brain(id, (db) => {
    const now = Date.now(), set = db.prepare('INSERT OR REPLACE INTO state (key, value) VALUES (?, ?)'), [kind, text] = LEARNS[n % LEARNS.length]!
    set.run('nature', nature(n)); set.run('natureBorn', nature(0)); set.run('voice', JSON.stringify(['Speaks in short, plain sentences.', 'Names what it is not sure of.']))
    db.prepare('INSERT INTO nodes (kind, text, created_at, strength, valence, source_wake, archived) VALUES (?, ?, ?, ?, 0.2, 3, 0)').run(kind, text, now + n, 0.5 + (n % 5) / 10)
    if (n === 5) db.prepare("UPDATE nodes SET strength = 0.35 WHERE kind = 'belief' AND text LIKE 'One list%'").run()
    if (n === 8) db.prepare('INSERT INTO identity (version, text, created_at, source_wake) VALUES (2, ?, ?, 3)').run('I am Moss. I keep the notes of a garden, and I ask why things grow where they do.', now)
  })
  const ids: string[] = []
  for (let n = 0; n < DAYS; n++) { live(n); ids.push(await save()) }
  // three days on another way, and back to before it
  const left = ids[8]!
  await cmd({ do: 'version-back', id: ids[5] })
  const kept = JSON.parse(readFileSync(join(keeperOf(d, id), 'backups', 'versions.json'), 'utf8')) as Index
  const back = Object.keys(kept.versions).find((v) => kept.versions[v]!.why === 'before')!
  for (let n = DAYS; n < DAYS + 8; n++) { live(n); ids.push(await save()) }
  const now = Date.now(), file = join(keeperOf(d, id), 'backups', 'versions.json'), ix = JSON.parse(readFileSync(file, 'utf8')) as Index
  ids.forEach((v, i) => { Object.assign(ix.versions[v]!, { why: 'night', at: now - (ids.length - i) * DAY + (i % 3) * 1_200_000 }) })
  ix.versions[back]!.at = ix.versions[ids[DAYS - 1]!]!.at + 7 * 3_600_000
  // so that the list stays the one of a real life, and is not cut to fourteen nights
  for (const v of ids) if (ids.indexOf(v) % 2) ix.versions[v]!.why = 'hand'
  writeFileSync(file, JSON.stringify(ix))
  await cmd({ do: 'version-set', id: ids[3], name: 'Found the bean note', note: 'From here on it dates everything.', star: true })
  await cmd({ do: 'version-set', id: ids[16], name: 'Before the harvest' })
  return { first: ids[0]!, star: ids[3]!, left, back, last: ids.at(-1)! }
}

/** Its body, counted by the real rules over so many nights. */
export function body(d: Demo, id = 2, nights = 24, o: { gold?: boolean; waits?: boolean } = {}): void {
  let st: State = start()
  const now = Date.now(), rows: unknown[] = [], changes: any[] = []
  let last: any
  for (let n = 1; n <= nights; n++) {
    const counts: Counts = { explorer: 9, maker: 3, friend: 4, finisher: n > 6 ? 7 : 3, nightowl: 1, dreamer: 4, calm: 7, daring: 1 }, mood = { v: 0.4, a: 0.3 }, at = now - (nights - n) * DAY - 3_600_000
    const was = { body: st.body, stage: st.stage, ready: st.ready }, r = night(st, { counts, mood })
    st = r.st; rows.push({ at, night: n, counts, mood })
    if (r.change) { const then = { body: st.body, stage: st.stage, ready: st.ready }; changes.push({ at, night: n, ...r.change, body: st.body }); last = { at, night: n, ...r.change, was, then, taken: true } }
  }
  writeFileSync(join(keeperOf(d, id), 'backups', 'evolution.json'), JSON.stringify({ until: now - 3_600_000, counted: nights, st, life: null, pace: 1, typical: { explorer: 6, maker: 4, friend: 5, finisher: 3, nightowl: 2, dreamer: 4, calm: 6, daring: 2 }, last, ...(o.gold ? { gold: true } : {}), known: [], nights: rows, changes }))
}

export type Kin = { child: number; copy: number }
/** One born from its genes, and a copy of it. */
export async function kin(api: Api, version: string, id = 2): Promise<Kin> {
  const make = async (name: string, from: Record<string, unknown>) => {
    const r = await api('POST', '/creatures', { runtime: 'container', lifespanDays: null, mode: 'with', name, from: { creature: id, ...from } })
    for (let i = 0; i < 200; i++) { const c = (await api('GET', '/creatures')).creatures.find((x: any) => x.id === r.creatureId); if (c && c.birth?.state !== 'preparing') break; await new Promise((ok) => setTimeout(ok, 50)) }
    return r.creatureId as number
  }
  return { child: await make('Linden', { version }), copy: await make('Moss two', { whole: true }) }
}
/** The demo starts no creature, so a child has no brain yet: here it gets what its first start would write, from the keeper's own
 *  record of what it was born with. */
export function wakeChild(d: Demo, child: number, parent = 2): void {
  const born = JSON.parse(readFileSync(join(keeperOf(d, child), 'born-with.json'), 'utf8')) as { made: number; marks: [number, string][] }, file = join(d.dataOf(child), 'brain.db')
  const nodes = d.brain(parent, (db) => { db.prepare('VACUUM INTO ?').run(file); return db.prepare('SELECT kind, text FROM nodes').all() as { kind: string; text: string }[] })
  d.brain(child, (db) => {
    db.exec('DELETE FROM nodes')
    for (const [id, mark] of born.marks) { const n = nodes.find((x) => markOf(x.text) === mark); if (n) db.prepare('INSERT INTO nodes (id, kind, text, created_at, strength, valence, source_wake, archived) VALUES (?, ?, ?, ?, 0.7, 0.2, 1, 0)').run(id, n.kind, n.text, born.made) }
  })
}
