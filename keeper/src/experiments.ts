import { randomInt } from 'node:crypto'
import { chmodSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import type { Nature } from './genes.ts'
import type { Estimate, Work } from './lab.ts'
import { Refused } from './minds.ts'
import { DAYS, finds, held, lineOf, MAX_ACTS, natures, PLACES, QUESTIONS, readAct, readSetup, RULES, sameRules, shuffled, SIZES, told, type Deed, type Kind, type Part, type Setup, type Villager } from './village.ts'
import { answerOf, chapters, factsOf, table, together, whole, type Answer, type Chapter } from './village-story.ts'

/** Experiments with copies of creatures: who takes part, whose turn it is, and the record of what they did. It is kept here,
 *  in the helper, as nothing of a copy stays when its life is over. One run goes on at a time; the others wait for it. */
export type RunState = /** another run goes first */ 'waiting' | /** the copies are being woken */ 'making' | 'running' | 'done' | 'stopped' | 'failed'
export type RunView = { id: number; series: number; no: number; check: boolean; question: string; state: RunState; day: number; days: number; part: Part; stopping: boolean
  /** why it does not go on now, and when that is looked at again */ held: string | null; heldUntil: number | null; why: string | null
  madeAt: number; beganAt: number | null; endedAt: number | null; /** until when one of them can be kept */ keepUntil: number | null; /** the newest line of an evening, or the answer */ line: string }
export type OneView = RunView & { setup: Setup; villagers: (Villager & { of: { creature: number; name: string | null } | null; /** its place while it lives, or for good when it was kept */ creature: number | null; state: string; facts: string[] })[]
  chapters: Chapter[]; answer: Answer | null; runs: RunView[]; together: ReturnType<typeof together> }
export type ExperimentAnswer = { runs?: RunView[]; one?: OneView; ids?: number[]; table?: string; creature?: number
  form?: { questions: readonly string[]; places: { id: string; name: string }[]; rules: typeof RULES; sizes: readonly number[]; days: readonly number[] }
  /** for a villager */ mine?: { text: string; until: number | null } }
export type ExperimentCommand = { do: 'experiment-list' } | { do: 'experiment-get'; id: number } | { do: 'experiment-table'; id: number }
  /** without `start` only what it would cost. `wait`: also when the lab has too little for it today */ | { do: 'experiment-new'; set: unknown; start?: unknown; wait?: unknown }
  /** the same once more, or up to ten times; `check`: with the first rule in both villages */ | { do: 'experiment-again'; id: number; times?: unknown; check?: unknown; start?: unknown; wait?: unknown }
  | { do: 'experiment-stop'; id: number } | { do: 'experiment-remove'; id: number } | { do: 'experiment-keep'; id: number; village: unknown; n: unknown; name?: unknown }
  /** from a villager, whom the board knows by its token */ | { do: 'village-mine'; by: number } | { do: 'village-act'; by: number; act: unknown }

/** What this file needs of the creatures here. */
export type ExperimentHost = {
  now(): number
  /** by which a run draws who finds what; by chance when left out */ seed?(): number
  /** who can be copied */ living(): Promise<{ creature: number; name: string | null }[]>
  /** throws a Refused when they cannot think with it */ model(id: string): Promise<{ free: boolean }>
  estimate(model: string, work: Work[]): Promise<Estimate>
  /** for how many copies there is memory now */ room(): number
  /** how many may be awake at once */ atOnce(free: boolean): number
  /** begins the life of one, that does not wake by itself */ birth(b: { of: number | null; name: string; nature?: Nature; model: string; share: number }): Promise<{ creature: number; life: number }>
  state(creature: number, life: number): 'coming' | 'here' | 'gone'
  /** whether its engine knows of such places */ knows(creature: number): boolean
  /** wakes it. Answers why it cannot think now, if so */ go(creature: number): Promise<string | null>
  asleep(creature: number): Promise<boolean>
  /** asks it to end its wake */ rest(creature: number): void
  /** nothing wakes it from now on */ hold(creature: number): void
  /** its program too is stopped, so that it takes no memory */ shut(creature: number): void
  end(creature: number, life: number): Promise<void>
  /** it is a creature of its own from now on */ keep(creature: number, name: string | null): Promise<void>
}

const MIN = 60_000, DAY = 86_400_000
/** So long a turn may take, and so much more to come to an end; with a model that costs nothing it takes longer. */
const TURN_MS = 8 * MIN, SLOW_MS = 30 * MIN, GRACE_MS = 3 * MIN
/** So soon somebody who was woken asks where it is. */
const COMES_MS = 4 * MIN
/** Its wake begins a moment after it asked. */
const BEGINS_MS = 5_000
const HELD_MS = 10 * MIN, KEEP_MS = DAY, TRIES = 3
const MAX_RUNS = 200, MAX_TIMES = 10
/** What a turn is reckoned with: so many calls, each with a text of so many bytes and an answer of so many tokens. */
const CALLS = 5, BYTES = 45_000, WORDS = 250
const NEW_NAMES = ['Ash', 'Birch', 'Cedar', 'Dune', 'Ember', 'Fjord', 'Grove', 'Heath', 'Iris', 'Juniper', 'Kelp', 'Linden', 'Marsh', 'Nettle', 'Opal', 'Pebble']

type Run = { id: number; series: number; no: number; chk: number; setup: string; seed: number; state: RunState; stop: number; why: string | null; held: string | null; held_until: number | null
  made: number; began: number | null; ended: number | null; day: number; part: Part; keep_until: number | null; free: number; share: number }
type MemberState = /** not born yet */ 'next' | 'coming' | 'here' | 'gone' | 'over' | 'kept'
type Member = { run: number; village: number; n: number; name: string; of_creature: number | null; of_name: string | null; nature: string | null; creature: number | null; life: number | null; state: MemberState; tries: number
  /** of the part of the day it is */ turn: 'sent' | 'came' | 'rests' | 'over' | null; sent: number | null; came: number | null }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const flag = (v: unknown, what: string): boolean => { if (v !== undefined && typeof v !== 'boolean') throw new Refused(400, `${what} must be true or false`); return v === true }

export function makeExperiments(file: string, h: ExperimentHost) {
  const db = new DatabaseSync(file)
  try { chmodSync(file, 0o600) } catch { /* not ours to change */ }
  db.exec(`PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY AUTOINCREMENT, series INTEGER NOT NULL, no INTEGER NOT NULL, chk INTEGER NOT NULL, setup TEXT NOT NULL, seed INTEGER NOT NULL, state TEXT NOT NULL, stop INTEGER NOT NULL DEFAULT 0, why TEXT,
      held TEXT, held_until INTEGER, made INTEGER NOT NULL, began INTEGER, ended INTEGER, day INTEGER NOT NULL DEFAULT 0, part TEXT NOT NULL DEFAULT 'morning', keep_until INTEGER, free INTEGER NOT NULL, share REAL NOT NULL);
    CREATE TABLE IF NOT EXISTS members (run INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE, village INTEGER NOT NULL, n INTEGER NOT NULL, name TEXT NOT NULL, of_creature INTEGER, of_name TEXT, nature TEXT, creature INTEGER, life INTEGER,
      state TEXT NOT NULL DEFAULT 'next', tries INTEGER NOT NULL DEFAULT 0, turn TEXT, sent INTEGER, came INTEGER, PRIMARY KEY (run, village, n));
    /* what happened: nothing in it is ever changed */
    CREATE TABLE IF NOT EXISTS deeds (id INTEGER PRIMARY KEY AUTOINCREMENT, run INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE, day INTEGER NOT NULL, part TEXT NOT NULL, at INTEGER NOT NULL, village INTEGER NOT NULL, kind TEXT NOT NULL, who INTEGER NOT NULL,
      to_n INTEGER, amount INTEGER, words TEXT);
    CREATE INDEX IF NOT EXISTS deeds_run ON deeds(run)`)
  type V = string | number | null
  const all = <T>(sql: string, ...a: V[]) => db.prepare(sql).all(...a) as unknown as T[]
  const one = <T>(sql: string, ...a: V[]) => db.prepare(sql).get(...a) as unknown as T | undefined
  const run = (sql: string, ...a: V[]) => db.prepare(sql).run(...a)
  const once = (fn: () => void) => { db.exec('BEGIN IMMEDIATE'); try { fn(); db.exec('COMMIT') } catch (err) { db.exec('ROLLBACK'); throw err } }
  // a birth that this helper had just begun when it stopped: nobody knows its place, so another is made
  run("UPDATE members SET state = 'next' WHERE state = 'coming' AND creature IS NULL")

  const runOf = (id: unknown): Run => { const r = typeof id === 'number' && Number.isInteger(id) ? one<Run>('SELECT * FROM runs WHERE id = ?', id) : undefined; if (!r) throw new Refused(404, 'no such experiment'); return r }
  const setupOf = (r: Run) => JSON.parse(r.setup) as Setup
  const members = (r: number) => all<Member>('SELECT * FROM members WHERE run = ? ORDER BY village, n', r)
  const deedsOf = (r: number) => all<Deed>('SELECT id, day, part, at, village, kind, who, to_n AS "to", amount, words FROM deeds WHERE run = ? ORDER BY id', r)
  const wrote = (r: Run, m: { village: number; n: number }, kind: Kind, part: Part, x: { to?: number | null; amount?: number; words?: string | null; day?: number } = {}) =>
    run('INSERT INTO deeds (run, day, part, at, village, kind, who, to_n, amount, words) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', r.id, x.day ?? r.day, part, h.now(), m.village, kind, m.n, x.to ?? null, x.amount ?? null, x.words ?? null)
  const put = (m: Member, to: Partial<Member>) => { Object.assign(m, to); const k = Object.keys(to); run(`UPDATE members SET ${k.map((x) => `${x} = ?`).join(', ')} WHERE run = ? AND village = ? AND n = ?`, ...(Object.values(to) as V[]), m.run, m.village, m.n) }
  const change = (r: Run, to: Partial<Run>) => { Object.assign(r, to); const k = Object.keys(to); run(`UPDATE runs SET ${k.map((x) => `${x} = ?`).join(', ')} WHERE id = ?`, ...(Object.values(to) as V[]), r.id) }
  const isOver = (r: Pick<Run, 'state'>) => r.state === 'done' || r.state === 'stopped' || r.state === 'failed'

  // ---- what a run is, for a page
  const villagers = (r: number): Villager[] => members(r).map(({ village, n, name }) => ({ village, n, name }))
  const chaptersOf = (r: Run, v = villagers(r.id), d = deedsOf(r.id)) => (r.day === 0 ? [] : chapters(setupOf(r), v, d, { day: r.day, part: r.part, over: isOver(r) }))
  const answer = (r: Run): Answer | null => (r.state === 'done' || r.state === 'stopped' ? answerOf(setupOf(r), villagers(r.id), deedsOf(r.id), r.state === 'stopped') : null)
  function lineFor(r: Run): string {
    if (r.state === 'waiting') return 'It waits for the one before it.'
    if (r.state === 'failed') return r.why ?? 'It could not go on.'
    if (r.held) return r.held
    if (isOver(r)) return answer(r)!.text
    if (r.state === 'making') { const m = members(r.id); return `${m.filter((x) => x.state === 'here').length} of ${m.length} have come.` }
    const c = chaptersOf(r), last = c.findLast((x) => x.line !== null)
    return last ? `Day ${last.day}: ${last.line}` : 'The first day has begun.'
  }
  const view = (r: Run): RunView => ({ id: r.id, series: r.series, no: r.no, check: r.chk === 1, question: setupOf(r).question, state: r.state, day: r.day, days: setupOf(r).days, part: r.part, stopping: r.stop === 1 && !isOver(r),
    held: r.held, heldUntil: r.held_until, why: r.why, madeAt: r.made, beganAt: r.began, endedAt: r.ended, keepUntil: isOver(r) && members(r.id).some((m) => m.state === 'here') ? r.keep_until : null, line: lineFor(r) })
  const series = (r: Run) => all<Run>('SELECT * FROM runs WHERE series = ? ORDER BY id', r.series)
  const missedIn = (d: Deed[]) => d.filter((x) => x.kind === 'late' || x.kind === 'missed').length
  function whole1(r: Run): OneView {
    const s = setupOf(r), m = members(r.id), v = villagers(r.id), d = deedsOf(r.id), runs = series(r)
    const first = setupOf(runs.find((x) => !x.chk) ?? r)
    return { ...view(r), setup: s, chapters: chaptersOf(r, v, d), answer: answer(r), runs: runs.map(view),
      villagers: m.map((x) => ({ village: x.village, n: x.n, name: x.name, of: x.of_creature === null ? null : { creature: x.of_creature, name: x.of_name }, creature: x.state === 'over' || x.state === 'gone' ? null : x.creature, state: x.state, facts: r.day === 0 ? [] : factsOf(s, x, v, d) })),
      together: together(first, runs.filter((x) => x.state === 'done').map((x) => { const dx = deedsOf(x.id), sx = setupOf(x); return { id: x.id, check: x.chk === 1, shared: [whole(dx, 0), whole(dx, 1)], missed: missedIn(dx), turns: 2 * sx.size * 2 * sx.days } })) }
  }

  // ---- beginning one
  /** What so many runs would cost, and whether they may begin now. */
  async function mayStart(s: Setup, times: number, start: boolean, wait: boolean): Promise<{ estimate: Estimate; free: boolean; share: number }> {
    const { free } = await h.model(s.model)
    const cost = (n: number) => h.estimate(s.model, [{ calls: n * CALLS, bytes: BYTES, answer: WORDS }]), turns = 2 * s.size * 2 * s.days * times, estimate = await cost(turns)
    if (!start) return { estimate, free, share: 0 }
    const room = h.room()
    if (2 * s.size > room) throw new Refused(409, `This computer has memory for ${room} copies now, and this needs ${2 * s.size}. Choose fewer in each village.`)
    if (!estimate.free) {
      if (!(await cost(1)).fits) throw new Refused(409, estimate.short === 'model' ? 'The money of this model is used up for now, so nobody could think.' : 'The lab has too little money left today to begin.')
      if (!estimate.fits && !wait) throw new Refused(409, `This costs about $${estimate.about.toFixed(2)}, and today there is less than that left. It can begin and go on when there is money again: say wait.`)
    }
    // what one of them can spend in a day: four times its part, so that one alone cannot take everything
    return { estimate, free, share: estimate.free ? 0 : Math.ceil((400 * estimate.about) / (2 * s.size * s.days * times)) / 100 }
  }
  function add(s: Setup, living: { creature: number; name: string | null }[], o: { series: number | null; check: boolean; free: boolean; share: number }): number {
    const who = new Map(living.map((c) => [c.creature, c.name]))
    const missing = (s.of ?? []).filter((c) => !who.has(c))
    if (missing.length) throw new Refused(409, `nobody lives there any more: ${missing.join(', ')}`)
    const setup: Setup = o.check ? { ...s, rules: [s.rules[0], s.rules[0]] } : s, seed = h.seed?.() ?? randomInt(2 ** 31)
    const nature = s.of ? null : natures(s.size, seed)
    let id = 0
    once(() => {
      const no = o.series === null ? 1 : one<{ n: number }>('SELECT max(no) + 1 AS n FROM runs WHERE series = ?', o.series)!.n
      id = Number(run("INSERT INTO runs (series, no, chk, setup, seed, state, made, free, share) VALUES (?, ?, ?, ?, ?, 'waiting', ?, ?, ?)", o.series ?? 0, no, o.check ? 1 : 0, JSON.stringify(setup), seed, h.now(), o.free ? 1 : 0, o.share).lastInsertRowid)
      if (o.series === null) run('UPDATE runs SET series = id WHERE id = ?', id)
      for (const village of [0, 1]) {
        const names = new Set<string>()
        for (let n = 0; n < s.size; n++) {
          const of = s.of ? s.of[n % s.of.length]! : null, base = of === null ? NEW_NAMES[n]! : (who.get(of) ?? `Number ${of}`).slice(0, 34)
          // two real ones can have one name, and two of one name cannot be told apart
          let name = base
          for (let k = 1; of !== null && (k === 1 || names.has(name.toLowerCase())); k++) name = `${base} ${k}`
          names.add(name.toLowerCase())
          run('INSERT INTO members (run, village, n, name, of_creature, of_name, nature) VALUES (?, ?, ?, ?, ?, ?, ?)', id, village, n, name, of, of === null ? null : who.get(of) ?? null, nature ? JSON.stringify(nature[n]) : null)
        }
      }
    })
    return id
  }
  const enough = (times: number) => { if (one<{ n: number }>('SELECT count(*) AS n FROM runs')!.n + times > MAX_RUNS) throw new Refused(409, `at most ${MAX_RUNS} runs are kept; delete some first`) }

  // ---- the days
  /** At dawn: what each finds, the same in both villages. */
  function dawn(r: Run, m: Member[]): void {
    once(() => {
      change(r, { day: r.day + 1, part: 'morning' })
      const has = finds(setupOf(r).size, r.seed, r.day)
      for (const x of m) { if (x.state === 'here') wrote(r, x, 'found', 'morning', { amount: has[x.n]! }); put(x, { turn: null, sent: null, came: null }) }
    })
  }
  function dusk(r: Run, m: Member[]): void {
    const d = deedsOf(r.id), has = [held(d, 0), held(d, 1)]
    once(() => {
      change(r, { part: 'evening' })
      for (const x of m) if (x.state === 'here') { if ((has[x.village]!.get(x.n) ?? 0) > 0) wrote(r, x, 'use', 'evening', { amount: 1 }); else wrote(r, x, 'without', 'evening') }
    })
  }
  const finish = (r: Run, state: 'done' | 'stopped' | 'failed', why: string | null = null): void => {
    const began = r.day > 0 && state !== 'failed'
    change(r, { state, why, ended: h.now(), held: null, held_until: null, keep_until: began ? h.now() + KEEP_MS : h.now() })
    for (const m of members(r.id)) if (m.state === 'here') try { h.hold(m.creature!); h.shut(m.creature!) } catch (err) { console.error(`creature ${m.creature} could not be stopped:`, (err as Error).message) }
  }
  const wait = (r: Run, why: string) => change(r, { held: why, held_until: h.now() + HELD_MS })

  async function make(r: Run): Promise<void> {
    if (r.stop) return finish(r, 'stopped')
    const s = setupOf(r), m = members(r.id)
    // one after the other: each birth installs an engine
    for (const x of m) {
      if (x.state === 'here' || x.state === 'over') continue
      if (x.state === 'coming') {
        const is = h.state(x.creature!, x.life!)
        if (is === 'coming') return
        if (is === 'here') {
          put(x, { state: 'here' })
          if (!h.knows(x.creature!)) return finish(r, 'failed', 'The engine that new creatures get does not know of experiments yet. Update it first.')
          continue
        }
        if (x.tries >= TRIES) return finish(r, 'failed', `${x.name} could not be woken.`)
      }
      put(x, { state: 'coming', creature: null, life: null, tries: x.tries + 1 })
      try { put(x, await h.birth({ of: x.of_creature, name: x.name, ...(x.nature ? { nature: JSON.parse(x.nature) as Nature } : {}), model: s.model, share: r.share })) } catch (err) {
        put(x, { state: 'next' })
        if (x.tries >= TRIES) return finish(r, 'failed', `${x.name} could not be woken: ${err instanceof Refused ? err.message : 'the log has the details'}.`)
        if (!(err instanceof Refused)) console.error('a copy for an experiment:', (err as Error).message)
        wait(r, err instanceof Refused ? err.message : `${x.name} could not be woken; it is tried again.`)
      }
      return
    }
    change(r, { state: 'running', began: h.now() })
    dawn(r, m)
  }

  async function live(r: Run): Promise<void> {
    const now = h.now(), s = setupOf(r), m = members(r.id), part = r.part, length = r.free ? SLOW_MS : TURN_MS
    if (part === 'evening') return next(r, m)
    const over = (x: Member, kind?: 'late' | 'missed') => { h.hold(x.creature!); once(() => { put(x, { turn: 'over' }); if (kind) wrote(r, x, kind, part) }) }
    for (const x of m) if (x.state === 'here' && h.state(x.creature!, x.life!) !== 'here') once(() => { put(x, { state: 'gone' }); wrote(r, x, 'gone', part) })
    const here = m.filter((x) => x.state === 'here')
    if ([0, 1].some((v) => here.filter((x) => x.village === v).length < 2)) return finish(r, 'failed', 'Too few of them are left to go on.')
    for (const x of here) {
      // whatever woke it, or ended its wait: out of its turn nobody lives
      if (x.turn === null || x.turn === 'over') { h.hold(x.creature!); continue }
      if (x.turn === 'sent') { if (now - x.sent! > COMES_MS) over(x, 'missed'); continue }
      if (now - x.came! >= BEGINS_MS && await h.asleep(x.creature!)) over(x)
      else if (now - x.sent! > length + GRACE_MS) over(x, 'late')
      else if (now - x.sent! > length && x.turn !== 'rests') { put(x, { turn: 'rests' }); h.rest(x.creature!) }
    }
    const busy = () => here.filter((x) => x.turn !== null && x.turn !== 'over').length
    if (r.held === null || r.held_until! <= now) {
      const most = h.atOnce(r.free === 1), order = shuffled(s.size, 'order', r.seed, r.day, part).flatMap((n) => [0, 1].flatMap((v) => here.filter((x) => x.village === v && x.n === n)))
      for (const x of order) {
        if (x.turn !== null || busy() >= most) continue
        // before it is woken, as it may ask at once
        put(x, { turn: 'sent', sent: now, came: null })
        let why: string | null
        try { why = await h.go(x.creature!) } catch (err) { console.error(`creature ${x.creature} could not be woken:`, (err as Error).message); over(x, 'missed'); continue }
        if (why !== null) {
          put(x, { turn: null, sent: null })
          // today cannot come to its evening without money, and nobody waits for that who wants it to stop
          if (r.stop && busy() === 0) return finish(r, 'stopped')
          return wait(r, why)
        }
        if (r.held !== null) change(r, { held: null, held_until: null })
      }
    }
    if (here.some((x) => x.turn !== 'over')) return
    if (part === 'morning') return once(() => { change(r, { part: 'noon' }); for (const x of m) put(x, { turn: null, sent: null, came: null }) })
    dusk(r, m)
    next(r, m)
  }
  /** After an evening: another day, or the end. */
  function next(r: Run, m: Member[]): void {
    if (r.day >= setupOf(r).days) return finish(r, 'done')
    if (r.stop) return finish(r, 'stopped')
    dawn(r, m)
  }

  /** The copies of runs that are over go, once nobody can keep one any more. */
  async function clear(): Promise<void> {
    for (const r of all<Run>("SELECT * FROM runs WHERE state IN ('done', 'stopped', 'failed') AND keep_until <= ?", h.now())) for (const m of members(r.id)) {
      if (m.state !== 'here' && m.state !== 'coming') continue
      const is = m.creature === null ? 'gone' : h.state(m.creature, m.life!)
      if (is === 'coming') continue
      // one that cannot be ended now is tried again
      if (is !== 'gone') try { await h.end(m.creature!, m.life!) } catch (err) { console.error(`copy ${m.creature} could not be ended:`, (err as Error).message); continue }
      put(m, { state: 'over' })
    }
  }
  /** After a restart of this helper whatever was stopped may be started again, as nobody knows that it was meant. */
  let again = true
  function shutAll(): void {
    again = false
    for (const m of all<Member>("SELECT m.* FROM members m JOIN runs r ON r.id = m.run WHERE m.state = 'here' AND r.state IN ('done', 'stopped', 'failed')")) try { h.shut(m.creature!) } catch (err) { console.error(`creature ${m.creature} could not be stopped:`, (err as Error).message) }
  }
  let busy = false
  async function tick(): Promise<void> {
    if (busy) return
    busy = true
    try {
      await clear()
      if (again) shutAll()
      const r = one<Run>("SELECT * FROM runs WHERE state IN ('making', 'running') ORDER BY id LIMIT 1") ?? one<Run>("SELECT * FROM runs WHERE state = 'waiting' ORDER BY id LIMIT 1")
      if (!r) return
      if (r.state === 'waiting') { if (2 * setupOf(r).size > h.room()) return; change(r, { state: 'making' }) }
      if (r.state === 'making') { if (r.stop || r.held === null || r.held_until! <= h.now()) { if (r.held) change(r, { held: null, held_until: null }); await make(r) } } else await live(r)
    } finally { busy = false }
  }

  // ---- for a villager
  const memberOf = (creature: number) => {
    const m = one<Member>("SELECT m.* FROM members m JOIN runs r ON r.id = m.run WHERE m.creature = ? AND m.state = 'here' AND r.state = 'running'", creature)
    if (!m || h.state(creature, m.life!) !== 'here') throw new Refused(404, 'not found')
    return { m, r: runOf(m.run) }
  }
  const itsTurn = (m: Member) => m.turn === 'sent' || m.turn === 'came' || m.turn === 'rests'
  function mine(by: number): ExperimentAnswer {
    const { m, r } = memberOf(by), turn = itsTurn(m) && r.part !== 'evening'
    if (m.turn === 'sent') put(m, { turn: 'came', came: h.now() })
    return { mine: { text: told(setupOf(r), m, villagers(r.id), deedsOf(r.id), r.day, r.part, turn), until: turn ? m.sent! + (r.free ? SLOW_MS : TURN_MS) : null } }
  }
  function act(by: number, v: unknown): ExperimentAnswer {
    const { m, r } = memberOf(by)
    if (!itsTurn(m) || r.part === 'evening') throw new Refused(409, 'it is not your turn now; rest, and you are woken when it is')
    const d = deedsOf(r.id)
    if (d.filter((x) => x.day === r.day && x.part === r.part && x.village === m.village && x.who === m.n && x.kind !== 'found').length >= MAX_ACTS) throw new Refused(429, 'that is enough for this part of the day')
    const a = readAct(v, m, villagers(r.id), d, r.day, setupOf(r).place)
    wrote(r, m, a.do, r.part, { ...('to' in a ? { to: a.to } : {}), ...('amount' in a ? { amount: a.amount } : {}), ...('words' in a ? { words: a.words } : {}) })
    return mine(by)
  }

  async function handle(c: Record<string, unknown>): Promise<ExperimentAnswer & { estimate?: Estimate }> {
    const only = (...keys: string[]) => { const x = Object.keys(c).filter((k) => k !== 'do' && !keys.includes(k)); if (x.length) throw new Refused(400, `unexpected fields: ${x.join(', ')}`) }
    switch (c.do) {
      case 'experiment-list':
        only()
        return { runs: all<Run>('SELECT * FROM runs ORDER BY id DESC').map(view), form: { questions: QUESTIONS, places: Object.entries(PLACES).map(([id, p]) => ({ id, name: p.name })), rules: RULES, sizes: SIZES, days: DAYS } }
      case 'experiment-get': only('id'); return { one: whole1(runOf(c.id)) }
      case 'experiment-table': {
        only('id')
        const r = runOf(c.id)
        return { table: table(setupOf(r), series(r).map((x) => ({ id: x.id, check: x.chk === 1, rules: setupOf(x).rules, all: members(x.id).map((m) => ({ village: m.village, n: m.n, name: m.name, of: m.of_name ?? (m.of_creature === null ? null : `number ${m.of_creature}`) })), deeds: deedsOf(x.id) }))) }
      }
      case 'experiment-new': {
        only('set', 'start', 'wait')
        const start = flag(c.start, 'start'), wants = flag(c.wait, 'wait'), said = readSetup(c.set), living = await h.living(), here = living.map((x) => x.creature)
        const of = said.of === undefined ? here : said.of
        if (of !== null && !of.length) throw new Refused(409, 'nobody lives here who could be copied')
        const unknown = (of ?? []).filter((x) => !here.includes(x))
        if (unknown.length) throw new Refused(404, `nobody lives there: ${unknown.join(', ')}`)
        const s: Setup = { ...said, of }, x = await mayStart(s, 1, start, wants)
        if (!start) return { estimate: x.estimate }
        enough(1)
        return { ids: [add(s, living, { series: null, check: false, free: x.free, share: x.share })], estimate: x.estimate }
      }
      case 'experiment-again': {
        only('id', 'times', 'check', 'start', 'wait')
        const r = runOf(c.id), start = flag(c.start, 'start'), wants = flag(c.wait, 'wait'), check = flag(c.check, 'check'), times = c.times ?? (check ? 1 : 5)
        if (typeof times !== 'number' || !Number.isInteger(times) || times < 1 || times > MAX_TIMES) throw new Refused(400, `times must be from 1 to ${MAX_TIMES}`)
        const s = setupOf(series(r).find((x) => !x.chk) ?? r)
        if (check && sameRules(s.rules)) throw new Refused(409, 'both villages have the same rule already')
        const x = await mayStart(s, times, start, wants)
        if (!start) return { estimate: x.estimate }
        enough(times)
        const living = await h.living()
        return { ids: Array.from({ length: times }, () => add(s, living, { series: r.series, check, free: x.free, share: x.share })), estimate: x.estimate }
      }
      case 'experiment-stop': {
        only('id')
        const r = runOf(c.id)
        if (isOver(r)) throw new Refused(409, 'it is over')
        if (r.state === 'waiting') finish(r, 'stopped')
        else { change(r, { stop: 1 }); if (r.held && r.state === 'running' && !members(r.id).some((m) => m.state === 'here' && itsTurn(m))) finish(r, 'stopped') }
        return { ids: [r.id] }
      }
      case 'experiment-keep': {
        only('id', 'village', 'n', 'name')
        const r = runOf(c.id), m = members(r.id).find((x) => x.village === c.village && x.n === c.n), name = c.name === undefined ? null : lineOf(c.name, 'name', 40)
        if (!m) throw new Refused(404, 'no such villager')
        if (!isOver(r)) throw new Refused(409, 'one can be kept when it is over')
        if (m.state !== 'here' || r.keep_until! <= h.now() || h.state(m.creature!, m.life!) !== 'here') throw new Refused(409, m.state === 'kept' ? 'it is yours already' : 'its life is over')
        // from here on nobody ends it with the others
        put(m, { state: 'kept' })
        try { await h.keep(m.creature!, name) } catch (err) { put(m, { state: 'here' }); throw err }
        return { creature: m.creature! }
      }
      case 'experiment-remove': {
        only('id')
        const r = runOf(c.id)
        if (!isOver(r)) throw new Refused(409, 'stop it first')
        change(r, { keep_until: h.now() })
        if (busy) throw new Refused(409, 'something of it still runs; try again in a minute')
        busy = true
        try { await clear() } finally { busy = false }
        if (members(r.id).some((m) => m.state === 'here' || m.state === 'coming')) throw new Refused(409, 'its copies could not be ended yet; try again in a minute')
        run('DELETE FROM runs WHERE id = ?', r.id)
        return {}
      }
      case 'village-mine': only('by'); return mine(Number(c.by))
      case 'village-act': only('by', 'act'); if (!isObj(c.act)) throw new Refused(400, 'say what to do'); return act(Number(c.by), c.act)
      default: throw new Refused(400, 'unknown command')
    }
  }
  /** Whether it lives in an experiment now: nobody else has to do with it. */
  const has = (creature: number) => one("SELECT 1 FROM members WHERE creature = ? AND state IN ('here', 'coming')", creature) !== undefined
  return { handle, tick, has, close: () => db.close() }
}
export type Experiments = ReturnType<typeof makeExperiments>
