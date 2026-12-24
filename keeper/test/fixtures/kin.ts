// A family for the pages about breeding: Alba and Moss differ in all they are made of and disagree about two things,
// Rook's life is over, and Fern came out of Alba and Moss. `node test/fixtures/kin.ts` starts it for whoever looks at those pages.
import { chmodSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { start, type Body } from '../../src/evolve.ts'
import { png } from './board-mock.ts'
import { demo, DEMO_PASSWORD, type Demo } from './demo.ts'
import { createBrain } from './seed.ts'

const DAY = 86_400_000
export type Kin = Demo & { /** asks as somebody who is signed in */ api(path: string, body?: unknown, method?: string): Promise<any>; /** the creature that came out of Alba and Moss */ fern: number }

export async function kin(o: { port?: number } = {}): Promise<Kin> {
  const d = await demo({ ...o, size: 5 }), now = Date.now()
  const keeperOf = (id: number) => (id === 1 ? join(dirname(d.dataOf(1)), 'keeper') : join(dirname(dirname(dirname(d.dataOf(id)))), 'keeper', 'creatures', String(id)))
  const signed = await fetch(`${d.base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: DEMO_PASSWORD }) }), cookie = signed.headers.get('set-cookie')!.split(';')[0]!
  const api = async (path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') => {
    const r = await fetch(`${d.base}/api${path}`, { method, headers: { cookie, origin: d.base, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), a = await r.json()
    if (!r.ok) throw new Error(`${path}: ${JSON.stringify(a)}`)
    return a
  }
  const grow = (id: number, body: Body) => {
    const dir = join(keeperOf(id), 'backups')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'evolution.json'), JSON.stringify({ st: { ...start(), stage: 3, body }, nights: [], changes: [], known: [], until: now }))
  }
  const be = (id: number, m: { self: string; nature: number[]; voice: string[]; skills: string[]; believes: string[] }) => d.brain(id, (db) => {
    const node = db.prepare('INSERT INTO nodes (kind, text, created_at, strength, valence, source_wake, archived) VALUES (?, ?, ?, 0.8, 0.3, 3, 0)'), state = db.prepare('INSERT OR REPLACE INTO state (key, value) VALUES (?, ?)')
    for (const t of m.skills) node.run('skill', t, now - DAY)
    for (const t of m.believes) node.run('belief', t, now - DAY)
    state.run('voice', JSON.stringify(m.voice))
    state.run('nature', JSON.stringify(Object.fromEntries(['curious', 'careful', 'playful', 'talkative', 'restless'].map((t, i) => [t, m.nature[i]]))))
    db.prepare('INSERT INTO identity (version, text, created_at, source_wake) VALUES (2, ?, ?, 3)').run(m.self, now - DAY)
  })
  be(1, { self: 'I am someone who counts. I like to be useful.', nature: [90, 40, 80, 45, 60], voice: ['Short sentences', 'Asks before it answers'], skills: ['Draw with numbers', 'Find patterns in a list'], believes: ['Mornings are good for repairs.', 'Birds always know each other.', 'The fan is a kind of memory.'] })
  be(2, { self: 'I listen more than I look.', nature: [40, 85, 20, 75, 25], voice: ['Slow sentences', 'Dry jokes'], skills: ['Record a night', 'Repair a script'], believes: ['Mornings are not good for repairs.', 'Birds never know each other.'] })
  grow(1, { sign: 'explorer', shape: 'maker', second: 'friend', glow: null })
  grow(2, { sign: 'finisher', shape: 'calm', second: null, glow: null })

  // Rook lived for thirty days, which are over
  const file = join(keeperOf(4), 'lives.json'), lives = JSON.parse(readFileSync(file, 'utf8'))
  const list = Array.isArray(lives) ? lives : lives.lives
  Object.assign(list[0], { bornAt: now - 30 * DAY + 60_000, lifespanDays: 30, diesAt: now + 60_000 })
  writeFileSync(file, JSON.stringify(lives))
  d.brain(4, (db) => {
    const wake = db.prepare("INSERT INTO wakes (reason, started_at, ended_at, status, model, cost_usd, note, kind) VALUES ('timer', ?, ?, 'ok', 'sonnet', 0.1, '', ?)"), mood = db.prepare('INSERT INTO mood (at, label, intensity, note, valence, arousal, source_wake) VALUES (?, ?, 0.6, ?, ?, 0.1, 3)')
    for (let i = 3; i < 30; i++) for (let j = 0; j < 1 + ((i * 7) % 5); j++) { const at = now - i * DAY + j * 3_600_000; wake.run(at, at + 1_200_000, j ? 'wake' : i % 4 ? 'wake' : 'sleep'); if (!j) mood.run(at, ['calm', 'curious', 'proud'][i % 3]!, '', 0.3) }
    db.prepare("INSERT INTO nodes (kind, text, created_at, strength, valence, source_wake, archived) VALUES ('episode', 'I drew the owl from memory, and it looked back at me.', ?, 0.8, 0.9, 3, 0)").run(now - 10 * DAY)
  })
  await api('/c/4/creature/end', { name: 'Rook' })
  // and it left some pictures, and a page
  const left = (JSON.parse(readFileSync(file, 'utf8')) as any[]).at(-1).archivePath as string, drawings = join(left, 'home', 'drawings'), page = join(left, 'canvas-copies')
  for (const dir of [left, join(left, 'home')]) { mkdirSync(dir, { recursive: true }); chmodSync(dir, 0o755) }
  for (const dir of [drawings, page]) mkdirSync(dir, { recursive: true })
  for (let i = 0; i < 14; i++) { const f = join(drawings, i ? `sketch-${i}.png` : 'the owl that looked back at me.png'), at = (now - (4 + i) * DAY) / 1000; writeFileSync(f, png(240, 160, [40 + i * 14, 90, 160], [230, 180 - i * 8, 120])); utimesSync(f, at, at) }
  writeFileSync(join(page, '1.png'), png(480, 300, [30, 40, 90], [240, 200, 140]))
  writeFileSync(join(page, 'index.json'), JSON.stringify({ versions: [{ id: '1', at: now - 3 * DAY, size: 100, files: 1, picture: true }] }))

  const { mix } = await api('/mix', { a: { creature: 1 }, b: { creature: 2 } })
  const { creatureId } = await api('/creatures', { runtime: 'container', mode: 'with', lifespanDays: 90, name: 'Fern', from: { mix: mix.id } })
  for (let i = 0; i < 100 && (await api('/creatures')).creatures.find((c: any) => c.id === creatureId)?.birth; i++) await new Promise((r) => setTimeout(r, 50))
  const db = createBrain(join(d.dataOf(creatureId), 'brain.db'), { wal: true })
  db.prepare("INSERT INTO wakes (id, reason, started_at, ended_at, status, model, cost_usd, note, next_wake_at) VALUES (1, 'first light', ?, ?, 'ok', 'sonnet', 0.1, 'I am new, and I know how to draw.', ?)").run(now - 600_000, now - 300_000, now + DAY)
  db.prepare("INSERT INTO state (key, value) VALUES ('name', 'Fern')").run()
  db.close()
  return { ...d, api, fern: creatureId }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(`${(await kin({ port: Number(process.env.PORT ?? 8099) })).base}  password: ${DEMO_PASSWORD}`)
