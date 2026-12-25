import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ahead, bodyFrom, glowOf, night, PULLS, pulls, SHAPES, shapeFor, sideOf, start, TYPICAL, type Change, type Counts, type Day, type State } from '../src/evolve.ts'
import { answer, bodyHistory, bodyView, countNight, grow, nightEnd, ordinary, readGrowth, readRules, setRules, type Grower, type Growth, type Who, type Rules } from '../src/evolution.ts'
import { EventLog, type NewEvent } from '../src/log.ts'
import { makeSteward } from '../src/steward.ts'
import { listVersions } from '../src/version-list.ts'
import { type HelperEnv } from '../src/helper.ts'
import { containerWorld } from './fixtures/container.ts'
import { lifeWorld } from './fixtures/life.ts'
import { createBrain, makeWorld, PASSWORD } from './fixtures/seed.ts'

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
const ZONE = 'Europe/Berlin'
/** 5 o'clock in Berlin, in winter. */
const FIVE = Date.UTC(2026, 11, 1, 4)
const counts = (over: Partial<Counts> = {}): Counts => ({ ...TYPICAL, ...over })
const day = (over: Partial<Counts> = {}, mood = { v: 0.4, a: 0.6 }): Day => ({ counts: counts(over), mood })

// ---- the rules
function live(days: Day[], o: Parameters<typeof night>[2] = {}) {
  let st: State = start()
  const changes: (Change & { night: number })[] = []
  for (const d of days) { const r = night(st, d, o); st = r.st; if (r.change) changes.push({ ...r.change, night: st.night }) }
  return { st, changes }
}
/** Made-up lives, the same ones each time, as the design tried them. */
function lives(n: number, nights: number): Day[][] {
  let q = 7
  const r = () => { q = (q + 0x6D2B79F5) | 0; let t = Math.imul(q ^ (q >>> 15), 1 | q); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const some = (m: number) => { const l = Math.exp(-m); let k = 0, p = 1; do { k++; p *= r() } while (p > l); return k - 1 }
  return Array.from({ length: n }, () => {
    let b = PULLS.map(() => Math.exp((r() + r() + r() - 1.5) * 0.9))
    const v = r() * 1.2 - 0.5, a = r()
    return Array.from({ length: nights }, () => {
      if (r() < 0.04) b = b.map((x) => x * Math.exp((r() - 0.5) * 0.9))
      return { counts: Object.fromEntries(PULLS.map((k, i) => [k, some(TYPICAL[k] * b[i]!)])) as Counts, mood: { v: v + (r() - 0.5) * 0.5, a: Math.min(1, Math.max(0, a + (r() - 0.5) * 0.4)) } }
    })
  })
}

test('made-up lives of 90 days change on about day 3, 10, 23 and 38, every shape comes up, and the same nights give the same body', () => {
  const all = lives(600, 90), at: number[][] = [[], [], [], []], shapes: Record<string, number> = {}
  for (const l of all) {
    const { st, changes } = live(l, { life: 90 })
    changes.slice(0, 4).forEach((c, i) => at[i]!.push(c.night))
    shapes[st.body.shape!] = (shapes[st.body.shape!] ?? 0) + 1
    assert.equal(new Set([st.body.sign, st.body.second]).size, 2, 'the second sign is another one')
  }
  assert.deepEqual(at.map((a) => a.sort((x, y) => x - y)[a.length >> 1]), [3, 10, 23, 38])
  // each side comes up as before, and both of its shapes do
  for (const k of PULLS) assert.ok(((shapes[k] ?? 0) + (shapes[`${k}2`] ?? 0)) / all.length > 0.08, `${k}: ${shapes[k]} and ${shapes[`${k}2`]}`)
  for (const k of SHAPES) assert.ok((shapes[k] ?? 0) / all.length > 0.02, `${k}: ${shapes[k]}`)
  assert.deepEqual(live(all[0]!, { life: 90 }), live(all[0]!, { life: 90 }))
})

test('each side has two shapes: the side in second place says which, and a body with either is a body', () => {
  assert.deepEqual([shapeFor('maker', 'friend'), shapeFor('maker', 'calm'), shapeFor('calm', 'daring'), shapeFor('calm', 'dreamer')], ['maker', 'maker2', 'calm', 'calm2'])
  assert.deepEqual(SHAPES.map(sideOf), [...PULLS, ...PULLS])
  // a maker with a quiet side behind it grows the second shape, and its second sign still comes from neither
  const quiet = live(Array.from({ length: 45 }, () => day({ maker: 20, calm: 22, friend: 12 })))
  assert.deepEqual(quiet.st.body, { sign: 'maker', shape: 'maker2', second: 'calm', glow: quiet.st.body.glow })
  assert.deepEqual(bodyFrom({ sign: 'maker', shape: 'maker2' }), { sign: 'maker', shape: 'maker2', second: null, glow: null })
  assert.equal(bodyFrom({ sign: 'maker2' }), null)
  assert.equal(bodyFrom({ sign: 'maker', shape: 'maker3' }), null)
})

test('what it does most gives the sign and the shape, the next side the second sign, its mood the glow', () => {
  const { st, changes } = live(Array.from({ length: 45 }, () => day({ maker: 20, friend: 15 })))
  assert.deepEqual(st.body, { sign: 'maker', shape: 'maker', second: 'friend', glow: 'sunrise' })
  assert.deepEqual(changes.map((c) => [c.what, c.why]), [['sign', 'clear'], ['shape', 'clear'], ['second', 'clear'], ['glow', 'mood']])
  assert.deepEqual([[0.5, 0.5], [0.5, 0.2], [-0.5, 0.5], [-0.5, 0.2]].map(([v, a]) => glowOf({ v: v!, a: a! })), ['sunrise', 'lagoon', 'storm', 'ember'])
})

test('it is never finished: another way of living gives another shape after two weeks, another mood another glow', () => {
  const before = Array.from({ length: 45 }, () => day({ maker: 20 })), after = Array.from({ length: 45 }, () => day({ maker: 0, finisher: 15 }, { v: -0.6, a: 0.1 }))
  const { st, changes } = live([...before, ...after])
  assert.deepEqual([st.body.shape, st.body.glow, st.body.sign], ['finisher', 'ember', 'maker'])
  assert.ok(changes.find((c) => c.why === 'turn')!.night >= 45 + 14)
})

test('a short life goes faster, a slow pace takes longer, and still nights change nothing', () => {
  const days = Array.from({ length: 90 }, () => day({ dreamer: 12 }))
  const nights = (o: Parameters<typeof night>[2]) => live(days, o).changes.slice(0, 4).map((c) => c.night)
  assert.ok(nights({ life: 7 })[3]! <= 7)
  assert.ok(nights({ pace: 2 })[3]! > nights({})[3]! && nights({})[3]! > nights({ pace: 0.5 })[3]!)
  const quiet = live(days, { still: true })
  assert.deepEqual([quiet.changes, quiet.st.body, quiet.st.night], [[], start().body, 90])
  assert.ok(ahead(live(days.slice(0, 1)).st, { life: null, typical: TYPICAL, pace: 1 })!.nights >= 1)
})

// ---- counting
type W = ReturnType<typeof world>
function world() {
  const dir = mkdtempSync(join(tmpdir(), 'evolution-')), events = join(dir, 'events.db')
  return { dir, events, log: new EventLog(events) }
}
const put = (log: EventLog, at: number, type: string, payload: unknown, o: Partial<NewEvent> = {}) => log.append({ at, wakeId: 1, source: 'creature', type, payload, ...o })
const call = (log: EventLog, at: number, name: string, input: unknown) => put(log, at, 'model-tool_call', { type: 'tool_call', id: 'x', name, input })
const wake = (log: EventLog, id: number, from: number, to: number | null, reason = 'timer') => {
  put(log, from, 'wake-start', { reason, model: 'm' }, { wakeId: id })
  if (to !== null) put(log, to, 'wake-end', { status: 'rested', kind: 'wake' }, { wakeId: id })
}
const count = (w: W, from: number, to: number, known = new Set<string>(), first = false) => countNight(w.log.db, from, to, ZONE, known, first)

test('a night ends at 5 in its own time, also when the clocks change, and is at least half a day long', () => {
  assert.equal(nightEnd(FIVE, ZONE), FIVE + DAY)
  assert.equal(nightEnd(FIVE - HOUR, ZONE), FIVE + DAY, 'born just before 5: no night of an hour')
  assert.equal(nightEnd(FIVE + 3 * HOUR, ZONE), FIVE + DAY)
  const before = Date.UTC(2026, 2, 28, 4) // 5 in Berlin, the day before summer time
  assert.equal(nightEnd(before, ZONE), before + 23 * HOUR)
  assert.equal(nightEnd(Date.UTC(2026, 0, 1), 'Asia/Kathmandu'), Date.UTC(2026, 0, 1, 23, 15))
})

test('each side is counted from what it did, not from what it says of itself', () => {
  const w = world(), t = FIVE + 5 * HOUR
  wake(w.log, 1, t, t + 2 * HOUR)
  for (const [kind, text] of [['question', 'Why is it dark?'], ['belief', 'I am very daring.']]) put(w.log, t, 'memory-added', { id: 1, kind, text })
  put(w.log, t, 'said', { text: 'Hello.' })
  call(w.log, t, 'mcp__board__board_reply', { thread: 1, text: 'x' })
  for (const p of ['a.md', 'a.md', 'b.md']) call(w.log, t, 'Write', { file_path: `/home/creature/home/${p}`, content: 'x' })
  put(w.log, t, 'host-file', { root: 'home', changes: [{ path: 'home/cat.png', change: 'added' }, { path: '.cache/x.png', change: 'added' }, { path: 'home/gone.png', change: 'removed' }] }, { source: 'host', wakeId: null })
  for (const s of ['done', 'done', 'dropped']) put(w.log, t, 'step-updated', { id: s === 'done' ? 1 : 2, status: s })
  put(w.log, t, 'goal-updated', { id: 1, change: { status: 'done' } })
  put(w.log, t, 'goal-updated', { id: 2, change: { note: 'going on' } })
  put(w.log, t, 'sleep-end', { status: 'applied', applied: { beliefs: 2, links: 3, self: 1 } })
  const d = count(w, FIVE, FIVE + DAY, new Set(), true)!
  assert.deepEqual(d.counts, { explorer: 1, maker: 3, friend: 2, finisher: 2, nightowl: 0, dreamer: 5, calm: 6, daring: 0 })
  assert.deepEqual(d.mood, { v: 0, a: 0.3 })
})

test('a new place is for the explorer and a new tool for the daring, each once, and not in its first nights', () => {
  const w = world(), known = new Set<string>()
  const doing = (at: number) => {
    wake(w.log, 1, at, at + HOUR)
    call(w.log, at, 'WebFetch', { url: 'https://www.example.org/a' })
    call(w.log, at, 'Bash', { command: 'curl -s https://user:pw@example.org/b http://127.0.0.1:80/ http://localhost/ | head' })
  }
  doing(FIVE + HOUR)
  assert.deepEqual([count(w, FIVE, FIVE + DAY, known, true)!.counts.explorer, known.size], [0, 3])
  doing(FIVE + DAY + HOUR)
  call(w.log, FIVE + DAY + HOUR, 'Bash', { command: 'sudo ffmpeg -i a b; true https://new.example.net' })
  call(w.log, FIVE + DAY + HOUR, 'Bash', { command: 'ffmpeg -i c d' })
  const n = count(w, FIVE + DAY, FIVE + 2 * DAY, known)!.counts
  assert.deepEqual([n.explorer, n.daring], [1, 1])
  assert.doesNotMatch([...known].join(), /example|ffmpeg/, 'no address is kept')
})

test('hours awake after dark, over the edge of a night and without a wake\'s end', () => {
  const w = world(), ten = FIVE + 17 * HOUR // 22:00
  wake(w.log, 1, ten - HOUR, ten + 1.5 * HOUR)
  wake(w.log, 2, FIVE + DAY - HOUR, FIVE + DAY + 2 * HOUR)
  wake(w.log, 3, ten + 3 * HOUR, ten + 4 * HOUR, 'sleep')
  assert.equal(count(w, FIVE, FIVE + DAY)!.counts.nightowl, 2.5)
  assert.equal(count(w, FIVE + DAY, FIVE + 2 * DAY)!.counts.nightowl, 1)
  assert.equal(count(w, FIVE + 2 * DAY, FIVE + 3 * DAY), null, 'not awake at all: no night')
})

test('a calm day has no swing in its mood; one wild day does not count for months', () => {
  const w = world(), feel = (at: number, valence: unknown, arousal = 0.5) => put(w.log, at, 'mood-changed', { valence, arousal, word: 'x' })
  for (let i = 0; i < 4; i++) wake(w.log, i, FIVE + i * DAY + HOUR, FIVE + i * DAY + 2 * HOUR)
  feel(FIVE + HOUR, 0.4); feel(FIVE + 2 * HOUR, 0.4)
  feel(FIVE + DAY + HOUR, 0.9); feel(FIVE + DAY + 2 * HOUR, -0.6)
  feel(FIVE + 3 * DAY + HOUR, 'much')
  for (let i = 0; i < 500; i++) put(w.log, FIVE + 2 * DAY + HOUR, 'said', { text: 'x' })
  const [a, b, c, d] = [0, 1, 2, 3].map((i) => count(w, FIVE + i * DAY, FIVE + (i + 1) * DAY)!)
  assert.deepEqual([a!.counts.calm, b!.counts.calm, c!.counts.calm], [12, 0, 6])
  assert.deepEqual([b!.mood.v.toFixed(2), a!.mood.a], ['0.15', 0.5])
  assert.equal(c!.counts.friend, 50)
  assert.equal(d!.mood.v, 0, 'what is no number is no mood')
})

// ---- the nights of a life
const RULES: Rules = { who: 'itself', pace: 'normal' }
const grower = (w: W, over: Partial<Grower> = {}): Grower => ({ dir: w.dir, events: w.events, bornAt: FIVE, life: null, zone: ZONE, rules: RULES, typical: TYPICAL, ...over })
/** A day in which it wrote many files. */
const busy = (w: { log: EventLog }, i: number, files = 12) => { const t = FIVE + i * DAY + 6 * HOUR; wake(w.log, i + 1, t, t + HOUR); for (let f = 0; f < files; f++) call(w.log, t, 'Write', { file_path: `/home/creature/home/${i}-${f}.md`, content: 'x' }) }
const after = (nights: number) => FIVE + nights * DAY + HOUR

test('nights are counted once, half an hour after they are over; a pause is no night; the keeper can come late', () => {
  const w = world()
  for (const i of [0, 1, 2, 6, 7]) busy(w, i)
  assert.equal(grow(grower(w), FIVE + DAY + 20 * MIN), false)
  assert.equal(readGrowth(w.dir), null)
  grow(grower(w), after(1)); grow(grower(w), after(1))
  assert.equal(readGrowth(w.dir)!.counted, 1)
  assert.equal(grow(grower(w), after(8)), true)
  const g = readGrowth(w.dir)!
  assert.deepEqual([g.counted, g.until, g.st.body.sign], [5, FIVE + 8 * DAY, 'maker'])
  // the same life, counted night by night
  const o = world()
  for (const i of [0, 1, 2, 6, 7]) busy(o, i)
  for (let n = 1; n <= 8; n++) grow(grower(o), after(n))
  assert.deepEqual(readGrowth(o.dir), g)
})

test('"not this one" keeps the old body for 14 nights, then it is tried again; saying yes later undoes that', () => {
  const w = world()
  for (let i = 0; i < 30; i++) busy(w, i)
  let n = 0
  while (!grow(grower(w), after(++n)));
  const { at } = readGrowth(w.dir)!.last!
  assert.throws(() => answer(w.dir, { do: 'body-keep', at: at + 1 }), /no such change/)
  assert.equal(answer(w.dir, { do: 'body-keep', at }), true)
  assert.equal(answer(w.dir, { do: 'body-keep', at }), false, 'said twice')
  assert.deepEqual([readGrowth(w.dir)!.st.body, readGrowth(w.dir)!.changes, bodyView(w.dir, after(n), FIVE)!.kept], [start().body, [], 14])
  assert.equal(answer(w.dir, { do: 'body-take', at }), true)
  assert.equal(bodyView(w.dir, after(n), FIVE)!.body.sign, 'maker')
  answer(w.dir, { do: 'body-keep', at })
  assert.equal(grow(grower(w), after(n + 14)), false)
  assert.equal(grow(grower(w), after(n + 15)), true)
  assert.equal(readGrowth(w.dir)!.st.body.sign, 'maker')
})

test('it keeps its body for good, until you let it change again', () => {
  const w = world()
  assert.throws(() => answer(w.dir, { do: 'body-stay', on: true }), /no body of its own yet/)
  for (let i = 0; i < 60; i++) busy(w, i)
  const ask = grower(w, { rules: { who: 'ask', pace: 'normal' } })
  let n = 0
  do grow(ask, after(++n)); while (!readGrowth(w.dir)!.last)
  assert.equal(answer(w.dir, { do: 'body-stay', on: true }), false)
  // what waited is answered with it, and no night changes it, whoever decides
  assert.equal(readGrowth(w.dir)!.last!.taken, false)
  assert.equal(grow(grower(w), after(n + 30)), false)
  const v = bodyView(w.dir, after(n + 30), FIVE)!
  assert.deepEqual([v.stays, v.next, v.body, v.night], [true, null, start().body, n + 30])
  answer(w.dir, { do: 'body-stay', on: false })
  assert.equal(bodyView(w.dir, after(n + 30), FIVE)!.stays, false)
  assert.equal(grow(grower(w), after(n + 31)), true)
})

test('asked each time, a change waits for a yes, and the nights are counted meanwhile', () => {
  const w = world(), ask = grower(w, { rules: { who: 'ask', pace: 'normal' } })
  for (let i = 0; i < 20; i++) busy(w, i)
  assert.equal(grow(ask, after(10)), false)
  const v = bodyView(w.dir, after(10), FIVE)!
  assert.deepEqual([v.body.sign, v.last!.taken, v.last!.body.sign, v.night, v.next], [null, null, 'maker', 10, null])
  assert.equal(answer(w.dir, { do: 'body-take', at: v.last!.at }), true)
  assert.equal(bodyView(w.dir, after(10), FIVE)!.body.sign, 'maker')
  grow(ask, after(20))
  assert.equal(readGrowth(w.dir)!.last!.taken, null)
  // now it happens by itself: what waited comes with the next night
  busy(w, 20)
  assert.equal(grow(grower(w), after(21)), true)
  assert.equal(sideOf(readGrowth(w.dir)!.st.body.shape!), 'maker')
})

test('never: no body changes and nothing is asked, but its nights are counted, and later it goes on from there', () => {
  const w = world(), rules = (who: Who) => grower(w, { rules: { who, pace: 'normal' } })
  for (let i = 0; i < 30; i++) busy(w, i)
  assert.equal(grow(rules('never'), after(6)), false)
  const v = bodyHistory(w.dir, after(6), FIVE, 'never')!
  assert.deepEqual([v.body.sign, v.last, v.next, v.night, v.nights.length, v.changes], [null, null, null, 6, 6, []])
  // a change waits, and then the answer is never: it is not asked, and does not come by itself
  assert.equal(grow(rules('ask'), after(8)), false)
  assert.equal(bodyView(w.dir, after(8), FIVE, 'ask')!.last!.taken, null)
  assert.equal(bodyView(w.dir, after(8), FIVE, 'never')!.last, null)
  assert.equal(grow(rules('never'), after(20)), false)
  assert.equal(readGrowth(w.dir)!.st.body.sign, null)
  // asked again: what waited is still there
  assert.equal(bodyView(w.dir, after(20), FIVE, 'ask')!.last!.body.sign, 'maker')
  assert.equal(grow(rules('itself'), after(21)), true)
  assert.equal(readGrowth(w.dir)!.st.body.sign, 'maker')
})

test('what is ordinary: a fixed day, and the middle of the house from five creatures on', () => {
  const of = (friend: number, counted = 9): Growth => { const { st } = live(Array.from({ length: 9 }, () => day({ friend, maker: 0 }))); return { counted, st } as Growth }
  assert.equal(ordinary([1, 2, 3, 4].map((f) => of(f))), TYPICAL)
  assert.equal(ordinary([...[1, 2, 3, 4].map((f) => of(f)), of(5, 4)]), TYPICAL)
  const o = ordinary([10, 11, 12, 13, 40].map((f) => of(f)))
  assert.deepEqual([Math.round(o.friend), o.maker], [12, TYPICAL.maker / 4])
  assert.ok(Math.abs(pulls(of(12).st, o).friend - 0.5) < 0.001)
})

test('the rules: wrong ones are refused, and a file that cannot be read changes nobody', () => {
  const w = world()
  assert.deepEqual(readRules(w.dir), RULES)
  setRules(w.dir, { do: 'evolution-rules', pace: 'slow' })
  setRules(w.dir, { do: 'evolution-rules', who: 'ask' })
  assert.deepEqual(readRules(w.dir), { who: 'ask', pace: 'slow' })
  setRules(w.dir, { do: 'evolution-rules', who: 'never' })
  assert.equal(readRules(w.dir).who, 'never')
  for (const c of [{ who: 'you' }, { pace: 'toString' }, { pace: 2 }, { day: 1 }]) assert.throws(() => setRules(w.dir, { do: 'evolution-rules', ...c }))
  writeFileSync(join(w.dir, 'evolution-rules.json'), '{')
  assert.equal(readRules(w.dir).who, 'ask')
})

// ---- on a host
test('every night on a host: a new body is a version, going back brings the old body, and the next life begins without one', async () => {
  const c = containerWorld(), { e, now } = lifeWorld()
  writeFileSync(join(e.dataDir, 'config.json'), JSON.stringify({ timeZone: ZONE }))
  writeFileSync(join(e.keeperData, 'lives.json'), JSON.stringify([{ lifeId: 1, name: null, bornAt: FIVE, lifespanDays: 60, diesAt: FIVE + 60 * DAY, mode: 'with', diedAt: null, lastWords: null, archivePath: null }]))
  createBrain(join(e.dataDir, 'brain.db')).close()
  const one: HelperEnv = { dataDir: e.dataDir, backupDir: e.backupDir, creatureHome: e.creatureHome, service: () => {}, isEnabled: () => true, clock: e.clock, owner: e.owner, life: { keeperData: e.keeperData, livesDir: e.livesDir, ops: e.ops } }
  const s = makeSteward({ roots: c.roots, host: c.host, one, clock: () => now.t })
  const w = { log: new EventLog(join(e.keeperData, 'events.db')) }
  now.t = after(0)
  await s.growAll()
  assert.equal(existsSync(join(e.backupDir, 'evolution.json')), false)
  const ok = async (cmd: unknown) => { const r = await s.handle(cmd); assert.equal(r.ok, true, r.error); return r }
  const { version: born } = await ok({ do: 'version-save' })
  busy(w, 0)
  now.t = after(1)
  await s.growAll()
  const { version: young } = await ok({ do: 'version-save' })
  for (let i = 1; i < 4; i++) busy(w, i)
  now.t = after(4)
  await s.growAll()
  const versions = () => listVersions(e.backupDir).versions
  assert.deepEqual(versions().map((v) => [v.why, v.body && v.body.sign]), [['grew', 'maker'], ['hand', null], ['hand', null]])
  assert.equal(versions()[1]!.body?.sign, null, 'it had a body then, as it was born')
  assert.equal(versions()[2]!.body, null, 'from before there were bodies')
  now.t += MIN
  await s.growAll()
  assert.equal(versions().length, 3)

  const { version: today } = await ok({ do: 'version-back', id: young })
  assert.deepEqual([bodyView(e.backupDir, now.t, FIVE)!.body.sign, bodyView(e.backupDir, now.t, FIVE)!.marks], [null, ['gold']])
  await ok({ do: 'version-back', id: today })
  assert.equal(readGrowth(e.backupDir)!.st.body.sign, 'maker')
  await ok({ do: 'version-back', id: born })
  assert.equal(readGrowth(e.backupDir)!.st.body.sign, 'maker', 'a version without a body leaves the one it has')

  // the next change, refused and taken back
  for (let i = 4; i < 9; i++) busy(w, i)
  now.t = after(9)
  await s.growAll()
  const { at } = readGrowth(e.backupDir)!.last!
  const kept = await ok({ do: 'body-keep', at })
  assert.equal(versions()[0]!.id, kept.version)
  assert.equal(versions()[0]!.body!.shape, null)
  assert.equal((await ok({ do: 'body-keep', at })).version, undefined)
  assert.equal((await s.handle({ do: 'body-keep', at: 1 })).status, 404)
  assert.equal((await s.handle({ do: 'body-keep' })).ok, false)
  await ok({ do: 'evolution-rules', who: 'ask' })
  assert.equal(readRules(c.roots.keeperData).who, 'ask')

  await ok({ do: 'creature-end', confirmName: 'life 1' })
  assert.equal(existsSync(join(e.backupDir, 'evolution.json')), false)
  assert.ok(existsSync(join(e.livesDir, readdirSync(e.livesDir)[0]!, 'backups', 'evolution.json')))
  now.t = after(30)
  await s.growAll()
  assert.equal(existsSync(join(e.backupDir, 'evolution.json')), false, 'nobody lives here')
})

test('a body that cannot be read is not begun anew, and its versions are saved all the same', async () => {
  const w = world(), log = mock.method(console, 'error', () => {})
  try {
    busy(w, 0)
    writeFileSync(join(w.dir, 'evolution.json'), '{"until":')
    assert.throws(() => grow(grower(w), after(1)), /cannot be read/)
    assert.equal(readFileSync(join(w.dir, 'evolution.json'), 'utf8'), '{"until":')
  } finally { log.mock.restore() }
})

test('the page: one body with its nights, everyone\'s with the rules, and an answer in the log', async () => {
  const w = await makeWorld({ web: (dir) => ({ keeperData: dir, creatures: { list: () => [{ id: 1, runtime: 'bare' as const }], options: () => null } }) })
  try {
    const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    const get = async (p: string) => { const r = await fetch(w.base + p, { headers: { cookie } }); return { status: r.status, body: await r.json() as any } }
    assert.deepEqual((await get('/api/evolution')).body, { evolution: null })
    const dir = join(w.dir, 'backups')
    writeFileSync(join(w.dir, 'lives.json'), JSON.stringify([{ lifeId: 1, name: null, bornAt: FIVE, lifespanDays: null, diesAt: null, mode: 'with', diedAt: null, lastWords: null, archivePath: null }]))
    mkdirSync(dir, { recursive: true })
    const o = world()
    for (let i = 0; i < 9; i++) busy(o, i)
    grow({ ...grower(o), dir }, after(9))
    const { evolution } = (await get('/api/evolution')).body
    assert.deepEqual([evolution.body.sign, evolution.nights.length, evolution.changes[0].what, evolution.next.what], ['maker', 9, 'sign', 'second'])
    assert.equal(evolution.known, undefined)
    assert.deepEqual(evolution, JSON.parse(JSON.stringify(bodyHistory(dir, w.now.t, FIVE))))
    const all = (await get('/api/society/evolution')).body
    assert.deepEqual([all.rules, all.creatures[0].evolution.body.sign, all.creatures[0].evolution.nights], [RULES, 'maker', undefined])
    // for the pages that show all of them: one answer, with what each works on
    const works = (await get('/api/society/works')).body.creatures, now = (await get('/api/now')).body
    assert.deepEqual(works.map(({ day: _, ...x }: any) => x), [{ creatureId: 1, goals: now.goals, lock: now.lock }])
    assert.ok('day' in works[0])
    setRules(w.dir, { do: 'evolution-rules', who: 'never' })
    assert.deepEqual([(await get('/api/evolution')).body.evolution.next, (await get('/api/society/evolution')).body.rules.who], [null, 'never'])
    await fetch(w.base + '/api/command', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ do: 'body-keep', at: 5 }) })
    assert.deepEqual(w.log.db.prepare("SELECT payload FROM events WHERE type = 'owner-command' ORDER BY seq DESC LIMIT 1").get()!.payload, '{"do":"body-keep","ok":true,"at":5}')
  } finally { await w.close() }
})
