import { randomInt } from 'node:crypto'
import { chmodSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import type { Nature } from './genes.ts'
import type { Estimate, Work } from './lab.ts'
import { NoMind, Refused, type Lacking } from './minds.ts'
import { Invalid } from './settings.ts'
import { DAYS, finds, held, lineOf, MAX_ACTS, natures, PLACES, QUESTIONS, readAct, readSetup, RULES, sameRules, shuffled, SIZES, told, type Deed, type Kind, type Part, type Setup, type Villager } from './village.ts'
import { answerOfWork, compared, comparing, creaturesOf, fair, isReady, namesOf, paperOf, people, planOf, readTask, realOf, readWork, resultOf, roundsOf, tableOfWork, TASK_FORM, togetherWork, toldWork, verdictOf, type Fair, type LookAt, type Real, type Result, type Round, type TaskSetup, type Verdict, type WorkAnswer, type WorkDeed, type WorkKind, type WorkTogether } from './task-try.ts'
import { cutPayload, cutter, sameWords, type Words } from './words.ts'
import type { Asked } from './trial-marks.ts'
import { answerOf, chapters, factsOf, table, together, whole, type Answer, type Chapter } from './village-story.ts'

/** Experiments with copies of creatures, in two villages or with any task (task-try.ts): who takes part, whose turn it is, and the record of what they did. It is kept here,
 *  in the helper, as nothing of a copy stays when its life is over. One run goes on at a time; the others wait for it. */
export type RunState = /** another run goes first */ 'waiting' | /** the copies are being woken */ 'making' | 'running' | /** a task is done on both sides, and the results are compared */ 'checking' | 'done' | 'stopped' | 'failed'
export type RunView = { id: number; kind: 'village' | 'task'; series: number; no: number; check: boolean; /** or the task */ question: string; state: RunState; /** or the round, and how many there are at most */ day: number; days: number; part: Part; stopping: boolean
  /** why it does not go on now, and when that is looked at again */ held: string | null; heldUntil: number | null; why: string | null
  madeAt: number; beganAt: number | null; endedAt: number | null; /** until when one of them can be kept */ keepUntil: number | null; /** the newest line of an evening, or the answer */ line: string
  /** the side, or the village, that did better in this run, or where more was shared; null: neither, or no answer yet */ better: 0 | 1 | null; /** in a village, the part that each gave away in all days; null for a task, and before the end */ shared: [number | null, number | null] | null }
export type OneView = RunView & { setup: Setup; villagers: (Villager & { of: { creature: number; name: string | null } | null; /** its place while it lives, or for good when it was kept */ creature: number | null; state: string; facts: string[] })[]
  chapters: Chapter[]; answer: Answer | null; runs: RunView[]; together: ReturnType<typeof together> }
type Person = { side: number; n: number; name: string; /** what a new one is like */ new: string | null; of: { creature: number; name: string | null } | null; creature: number | null; state: string }
export type TaskView = RunView & { setup: TaskSetup; fair: Fair; people: Person[]; sides: ({ name: string; way: string | null; /** once the run is done: the same for real */ real: Real | null } & Result)[]; rounds: Round[]
  /** the blind check */ compared: Verdict | null; answer: WorkAnswer | null; runs: RunView[]; together: WorkTogether }
export type ExperimentAnswer = { runs?: RunView[]; one?: OneView; task?: TaskView; /** of a task, before the start */ plan?: string[]; fair?: Fair; ids?: number[]; table?: string; creature?: number
  /** who was asked for and has no mind yet, so it goes on without them */ leftOut?: Lacking[]
  form?: { questions: readonly string[]; places: { id: string; name: string }[]; rules: typeof RULES; sizes: readonly number[]; days: readonly number[]; task: typeof TASK_FORM }
  /** for a villager */ mine?: { text: string; until: number | null; kind?: 'work' } }
export type ExperimentCommand = { do: 'experiment-list' } | { do: 'experiment-get'; id: number } | { do: 'experiment-table'; id: number }
  /** without `start` only what it would cost. `wait`: also when the lab has too little for it today. `leaveOut`: without those who have no mind yet */ | { do: 'experiment-new'; set: unknown; times?: unknown; start?: unknown; wait?: unknown; leaveOut?: unknown }
  /** the same once more, or up to ten times; `check`: with the first rule in both villages */ | { do: 'experiment-again'; id: number; times?: unknown; check?: unknown; start?: unknown; wait?: unknown }
  /** the results of a task once more, when they could not be compared */ | { do: 'experiment-compare'; id: number; judge?: unknown }
  | { do: 'experiment-stop'; id: number } | { do: 'experiment-remove'; id: number } | { do: 'experiment-keep'; id: number; village: unknown; n: unknown; name?: unknown }
  /** from a villager, whom the board knows by its token */ | { do: 'village-mine'; by: number } | { do: 'village-act'; by: number; act: unknown }

/** What this file needs of the creatures here. */
export type ExperimentHost = {
  now(): number
  /** by which a run draws who finds what; by chance when left out */ seed?(): number
  /** who can be copied */ living(): Promise<(Lacking & { /** it has not woken once */ noMind?: boolean })[]>
  /** throws a Refused when they cannot think with it */ model(id: string): Promise<{ free: boolean }>
  estimate(model: string, work: Work[]): Promise<Estimate>
  /** one question to a model, for the lab's money. Throws a Refused with 409 when there is none */ ask(model: string, q: Asked & { atMost: number }): Promise<string>
  modelName(id: string): string
  /** whether it has such a version */ version(creature: number, version: string): boolean
  /** for how many copies there is memory now */ room(): number
  /** how many may be awake at once */ atOnce(free: boolean): number
  /** begins the life of one, that does not wake by itself */ birth(b: { of: number | null; version?: string; name: string; nature?: Nature; model: string; share: number }): Promise<{ creature: number; life: number }>
  state(creature: number, life: number): 'coming' | 'here' | 'gone'
  /** whether its engine knows of such places, or of work in one */ knows(creature: number, work: boolean): boolean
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
const TURN_MS = 8 * MIN, SLOW_MS = 30 * MIN, WORK_MS = 15 * MIN, SLOW_WORK_MS = 45 * MIN, GRACE_MS = 3 * MIN
/** So soon somebody who was woken asks where it is. */
const COMES_MS = 4 * MIN
/** Its wake begins a moment after it asked. */
const BEGINS_MS = 5_000
const HELD_MS = 10 * MIN, KEEP_MS = DAY, TRIES = 3
const MAX_RUNS = 200, MAX_TIMES = 10
/** What a turn is reckoned with: so many calls, each with a text of so many bytes and an answer of so many tokens. */
const CALLS = 5, BYTES = 45_000, WORDS = 250
/** The same for a turn of work, and for the check of two results. */
const WORK: Work = { calls: 10, bytes: 50_000, answer: 700 }, CHECK: Work = { calls: 2, bytes: 12_000, answer: 900, atMost: 8000 }
/** Both results are read twice, each of them first once. */
const LOOKS = 2, AGAIN_MS = MIN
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
  db.exec(`PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY AUTOINCREMENT, series INTEGER NOT NULL, no INTEGER NOT NULL, chk INTEGER NOT NULL, setup TEXT NOT NULL, seed INTEGER NOT NULL, state TEXT NOT NULL, stop INTEGER NOT NULL DEFAULT 0, why TEXT,
      held TEXT, held_until INTEGER, made INTEGER NOT NULL, began INTEGER, ended INTEGER, day INTEGER NOT NULL DEFAULT 0, part TEXT NOT NULL DEFAULT 'morning', keep_until INTEGER, free INTEGER NOT NULL, share REAL NOT NULL);
    CREATE TABLE IF NOT EXISTS members (run INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE, village INTEGER NOT NULL, n INTEGER NOT NULL, name TEXT NOT NULL, of_creature INTEGER, of_name TEXT, nature TEXT, creature INTEGER, life INTEGER,
      state TEXT NOT NULL DEFAULT 'next', tries INTEGER NOT NULL DEFAULT 0, turn TEXT, sent INTEGER, came INTEGER, PRIMARY KEY (run, village, n));
    /* what happened: nothing in it is ever changed, but for the words of a memory that is deleted for good */
    CREATE TABLE IF NOT EXISTS deeds (id INTEGER PRIMARY KEY AUTOINCREMENT, run INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE, day INTEGER NOT NULL, part TEXT NOT NULL, at INTEGER NOT NULL, village INTEGER NOT NULL, kind TEXT NOT NULL, who INTEGER NOT NULL,
      to_n INTEGER, amount INTEGER, words TEXT);
    CREATE INDEX IF NOT EXISTS deeds_run ON deeds(run);
    CREATE TABLE IF NOT EXISTS checks (run INTEGER PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE, looks TEXT NOT NULL, tries INTEGER NOT NULL)`)
  type V = string | number | null
  const all = <T>(sql: string, ...a: V[]) => db.prepare(sql).all(...a) as unknown as T[]
  const one = <T>(sql: string, ...a: V[]) => db.prepare(sql).get(...a) as unknown as T | undefined
  const run = (sql: string, ...a: V[]) => db.prepare(sql).run(...a)
  const once = (fn: () => void) => { db.exec('BEGIN IMMEDIATE'); try { fn(); db.exec('COMMIT') } catch (err) { if (db.isTransaction) db.exec('ROLLBACK'); throw err } }
  // a birth that this helper had just begun when it stopped: nobody knows its place, so another is made
  run("UPDATE members SET state = 'next' WHERE state = 'coming' AND creature IS NULL")

  /** wordings of memories that were deleted since this began: a copy can still say one until it is out of its own mind too */
  let deleted: Words[] = [], cut = (s: string): string => s

  const runOf = (id: unknown): Run => { const r = typeof id === 'number' && Number.isInteger(id) ? one<Run>('SELECT * FROM runs WHERE id = ?', id) : undefined; if (!r) throw new Refused(404, 'no such experiment'); return r }
  const setupOf = (r: Run) => JSON.parse(r.setup) as Setup
  const isTask = (s: Setup | TaskSetup): s is TaskSetup => 'kind' in s
  /** Null for a village. */
  const taskOf = (r: Run): TaskSetup | null => { const s: Setup | TaskSetup = setupOf(r); return isTask(s) ? s : null }
  const members = (r: number) => all<Member>('SELECT * FROM members WHERE run = ? ORDER BY village, n', r)
  const deedsOf = (r: number) => all<Deed>('SELECT id, day, part, at, village, kind, who, to_n AS "to", amount, words FROM deeds WHERE run = ? ORDER BY id', r)
  const workOf = (r: number) => deedsOf(r) as unknown as WorkDeed[]
  const wrote = (r: Run, m: { village: number; n: number }, kind: Kind | WorkKind, part: Part, x: { to?: number | null; amount?: number; words?: string | null; day?: number } = {}) =>
    run('INSERT INTO deeds (run, day, part, at, village, kind, who, to_n, amount, words) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', r.id, x.day ?? r.day, part, h.now(), m.village, kind, m.n, x.to ?? null, x.amount ?? null, typeof x.words === 'string' ? cut(x.words) : null)
  const put = (m: Member, to: Partial<Member>) => { Object.assign(m, to); const k = Object.keys(to); run(`UPDATE members SET ${k.map((x) => `${x} = ?`).join(', ')} WHERE run = ? AND village = ? AND n = ?`, ...(Object.values(to) as V[]), m.run, m.village, m.n) }
  const cutIn = (json: string) => cutPayload(json, cut) ?? json
  const change = (r: Run, to: Partial<Run>) => { Object.assign(r, to); const k = Object.keys(to); run(`UPDATE runs SET ${k.map((x) => `${x} = ?`).join(', ')} WHERE id = ?`, ...(Object.values(to) as V[]), r.id) }
  const isOver = (r: Pick<Run, 'state'>) => r.state === 'done' || r.state === 'stopped' || r.state === 'failed'

  // ---- what a run is, for a page
  const villagers = (r: number): Villager[] => members(r).map(({ village, n, name }) => ({ village, n, name }))
  const chaptersOf = (r: Run, v = villagers(r.id), d = deedsOf(r.id)) => (r.day === 0 ? [] : chapters(setupOf(r), v, d, { day: r.day, part: r.part, over: isOver(r) }))
  const answer = (r: Run): Answer | null => (r.state === 'done' || r.state === 'stopped' ? answerOf(setupOf(r), villagers(r.id), deedsOf(r.id), r.state === 'stopped') : null)
  // ---- the same for a task
  const papersOf = (d: WorkDeed[]) => [0, 1].map((v) => paperOf(d, v)?.words ?? null) as [string | null, string | null]
  const looksOf = (r: number) => { const c = one<{ looks: string; tries: number }>('SELECT looks, tries FROM checks WHERE run = ?', r); return { looks: c ? JSON.parse(c.looks) as LookAt[] : [], tries: c?.tries ?? 0 } }
  const verdict = (r: Run, s: TaskSetup, d = workOf(r.id)): Verdict | null => (r.state === 'done' ? verdictOf(s, papersOf(d), looksOf(r.id).looks) : null)
  const workAnswer = (r: Run, s: TaskSetup) => (r.state === 'done' || r.state === 'stopped' ? answerOfWork(s, verdict(r, s)) : null)
  function taskLine(r: Run, s: TaskSetup): string {
    if (isOver(r)) return workAnswer(r, s)!.text
    if (r.state === 'checking') return 'The work is done. Now the two results are compared.'
    const last = roundsOf(villagers(r.id), workOf(r.id), r.day).findLast((x) => x.sides.some((y) => y.line))
    return last ? `Round ${last.round}: ${last.sides.map((y) => y.line).filter(Boolean).join(' ')}` : 'They have begun.'
  }
  /** Those of a side who are here for real: whom the copies were of, and new ones that were kept. */
  function realSide(s: TaskSetup, m: Member[], side: 0 | 1, living: { creature: number; name: string | null }[]): Real {
    return realOf(s, side, m.filter((x) => x.village === side).map((x) => {
      const id = x.of_creature ?? (x.state === 'kept' && h.state(x.creature!, x.life!) === 'here' ? x.creature : null)
      return { n: x.n, name: x.name, real: living.find((l) => l.creature === id) ?? null, was: x.of_name }
    }))
  }
  async function task1(r: Run, s: TaskSetup): Promise<TaskView> {
    const living = r.state === 'done' ? await h.living() : null
    const m = members(r.id), v = villagers(r.id), d = workOf(r.id), runs = series(r), first = taskOf(runs.find((x) => !x.chk) ?? r)!
    return { ...view(r), setup: s, fair: fair(s), sides: s.sides.map((x, i) => ({ name: x.name, way: x.way, real: living && realSide(s, m, i as 0 | 1, living), ...resultOf(i, v, d) })), rounds: roundsOf(v, d, r.day), compared: verdict(r, s, d), answer: workAnswer(r, s), runs: runs.map(view),
      people: m.map((x) => { const w = s.sides[x.village]!.who[x.n]!; return { side: x.village, n: x.n, name: x.name, new: 'new' in w ? w.new : null, of: x.of_creature === null ? null : { creature: x.of_creature, name: x.of_name }, creature: x.state === 'over' || x.state === 'gone' ? null : x.creature, state: x.state } }),
      together: togetherWork(first, runs.filter((x) => x.state === 'done').map((x) => { const dx = workOf(x.id); return { check: x.chk === 1, better: verdict(x, taskOf(x)!, dx)!.better, missed: dx.filter((y) => y.kind === 'late' || y.kind === 'missed').length } })) }
  }
  function lineFor(r: Run): string {
    if (r.state === 'waiting') {
      if (one("SELECT 1 FROM runs WHERE state IN ('making', 'running', 'checking') OR (state = 'waiting' AND id < ?) LIMIT 1", r.id)) return 'Another experiment goes first. This one begins by itself after it.'
      const some = headsOf(setupOf(r)), room = h.room()
      return some > room ? `It waits for memory: it needs ${some} copies, and this computer has room for ${Math.max(0, room)} now.` : 'It begins in a moment.'
    }
    if (r.state === 'failed') return r.why ?? 'It could not go on.'
    if (r.held) return r.held
    const task = taskOf(r)
    if (isOver(r) && !task) return answer(r)!.text
    if (r.state === 'making') { const m = members(r.id); return `${m.filter((x) => x.state === 'here').length} of ${m.length} have come.` }
    if (task) return taskLine(r, task)
    const c = chaptersOf(r), last = c.findLast((x) => x.line !== null)
    return last ? `Day ${last.day}: ${last.line}` : 'The first day has begun.'
  }
  const outcome = (r: Run): Pick<RunView, 'better' | 'shared'> => {
    const s = taskOf(r)
    if (s) return { better: verdict(r, s)?.better ?? null, shared: null }
    const a = answer(r)
    return { better: a?.more ?? null, shared: a?.shared ?? null }
  }
  const view = (r: Run): RunView => ({ ...outcome(r), id: r.id, kind: taskOf(r) ? 'task' : 'village', series: r.series, no: r.no, check: r.chk === 1, question: taskOf(r)?.task ?? setupOf(r).question, state: r.state, day: r.day, days: taskOf(r)?.rounds ?? setupOf(r).days, part: r.part, stopping: r.stop === 1 && !isOver(r),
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
  /** How many copies it needs. */
  const headsOf = (s: Setup | TaskSetup) => (isTask(s) ? people(s) : 2 * s.size)
  /** What so many runs would cost, and whether they may begin now. */
  async function mayStart(s: Setup | TaskSetup, times: number, start: boolean, wait: boolean): Promise<{ estimate: Estimate; free: boolean; share: number }> {
    const { free } = await h.model(s.model), task = isTask(s) ? s : null, some = headsOf(s), days = isTask(s) ? 1 : s.days
    const work = task ? WORK : { calls: CALLS, bytes: BYTES, answer: WORDS }, turns = task ? some * task.rounds * times : 2 * some * days * times
    const cost = async (n: number, checks: number): Promise<Estimate> => {
      const mine = [{ ...work, calls: n * work.calls }], check = task && checks ? [{ ...CHECK, bytes: CHECK.bytes + task.task.length, calls: checks * CHECK.calls }] : []
      if (!check.length || task!.judge === s.model) return h.estimate(s.model, [...mine, ...check])
      const a = await h.estimate(s.model, mine), b = await h.estimate(task!.judge, check), plan = a.plan && b.plan ? { ...a.plan, questions: a.plan.questions + b.plan.questions } : a.plan ?? b.plan, about = a.about + b.about, short = a.short ?? b.short ?? (about > a.lab.left && !(a.free && b.free) ? 'lab' as const : undefined)
      return { free: a.free && b.free, about, most: a.most + b.most, big: a.big || b.big, fits: short === undefined, ...(short ? { short } : {}), ...(plan ? { plan } : {}), lab: a.lab }
    }
    const estimate = await cost(turns, times)
    if (!start) return { estimate, free, share: 0 }
    const room = h.room()
    if (some > room) throw new Refused(409, `This computer has memory for ${room} copies now, and this needs ${some}. Choose fewer ${task ? 'on each side' : 'in each village'}.`)
    if (estimate.short === 'plan' && !wait) throw new Refused(409, 'The lab has used its part of your Claude plan for now, and leaves the rest to your agents. It can begin, and go on when there is more: say wait.')
    if (!estimate.free) {
      if (estimate.short !== 'plan' && !(await cost(1, 1)).fits) throw new Refused(409, estimate.short === 'model' ? 'The money of this model is used up for now, so nobody could think.' : 'The lab has too little money left today to begin.')
      if (!estimate.fits && estimate.short !== 'plan' && !wait) throw new Refused(409, `This costs about $${estimate.about.toFixed(2)}, and today there is less than that left. It can begin and go on when there is money again: say wait.`)
    }
    // what one of them can spend in a day: four times its part, so that one alone cannot take everything
    return { estimate, free, share: free ? 0 : Math.ceil((400 * estimate.about) / (some * days * times)) / 100 }
  }
  function add(s: Setup | TaskSetup, living: { creature: number; name: string | null }[], o: { series: number | null; check: boolean; free: boolean; share: number }): number {
    const who = new Map(living.map((c) => [c.creature, c.name]))
    const missing = (isTask(s) ? creaturesOf(s) : s.of ?? []).filter((c) => !who.has(c))
    if (missing.length) throw new Refused(409, `nobody lives there any more: ${missing.join(', ')}`)
    const setup: Setup | TaskSetup = !o.check ? s : isTask(s) ? { ...s, sides: [s.sides[0], s.sides[0]] } : { ...s, rules: [s.rules[0], s.rules[0]] }, seed = newSeed()
    let id = 0
    once(() => {
      const no = o.series === null ? 1 : one<{ n: number }>('SELECT max(no) + 1 AS n FROM runs WHERE series = ?', o.series)!.n
      id = Number(run("INSERT INTO runs (series, no, chk, setup, seed, state, made, free, share) VALUES (?, ?, ?, ?, ?, 'waiting', ?, ?, ?)", o.series ?? 0, no, o.check ? 1 : 0, JSON.stringify(setup), seed, h.now(), o.free ? 1 : 0, o.share).lastInsertRowid)
      if (o.series === null) run('UPDATE runs SET series = id WHERE id = ?', id)
      const join = (village: number, n: number, name: string, of: number | null, nature: Nature | null) =>
        run('INSERT INTO members (run, village, n, name, of_creature, of_name, nature) VALUES (?, ?, ?, ?, ?, ?, ?)', id, village, n, name, of, of === null ? null : who.get(of) ?? null, nature ? JSON.stringify(nature) : null)
      if (isTask(setup)) {
        setup.sides.forEach((x, village) => { const names = namesOf(x, (c) => who.get(c) ?? null); x.who.forEach((w, n) => join(village, n, names[n]!, 'new' in w ? null : w.creature, 'new' in w ? w.nature : null)) })
        return
      }
      const s = setup, nature = s.of ? null : natures(s.size, seed)
      for (const village of [0, 1]) {
        const names = new Set<string>()
        for (let n = 0; n < s.size; n++) {
          const of = s.of ? s.of[n % s.of.length]! : null, base = of === null ? NEW_NAMES[n]! : (who.get(of) ?? `Number ${of}`).slice(0, 34)
          // two real ones can have one name, and two of one name cannot be told apart
          let name = base
          for (let k = 1; of !== null && (k === 1 || names.has(name.toLowerCase())); k++) name = `${base} ${k}`
          names.add(name.toLowerCase())
          join(village, n, name, of, nature?.[n] ?? null)
        }
      }
    })
    return id
  }
  const newSeed = () => h.seed?.() ?? randomInt(2 ** 31)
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
    // the results of a task that could not be compared are there, and so may one be kept
    const began = r.day > 0 && (state !== 'failed' || r.state === 'checking')
    change(r, { state, why, ended: h.now(), held: null, held_until: null, keep_until: began ? h.now() + KEEP_MS : h.now() })
    shut(r)
  }
  const shut = (r: Run) => { for (const m of members(r.id)) if (m.state === 'here') try { h.hold(m.creature!); h.shut(m.creature!) } catch (err) { console.error(`creature ${m.creature} could not be stopped:`, (err as Error).message) } }
  const wait = (r: Run, why: string) => change(r, { held: why, held_until: h.now() + HELD_MS })

  async function make(r: Run): Promise<void> {
    if (r.stop) return finish(r, 'stopped')
    const s = setupOf(r), task = taskOf(r), m = members(r.id)
    // one after the other: each birth installs an engine
    for (const x of m) {
      if (x.state === 'here' || x.state === 'over') continue
      if (x.state === 'coming') {
        const is = h.state(x.creature!, x.life!)
        if (is === 'coming') return
        if (is === 'here') {
          put(x, { state: 'here' })
          if (!h.knows(x.creature!, task !== null)) return finish(r, 'failed', 'The engine that new creatures get does not know of experiments yet. Update it first.')
          continue
        }
        if (x.tries >= TRIES) return finish(r, 'failed', `${x.name} could not be woken.`)
      }
      put(x, { state: 'coming', creature: null, life: null, tries: x.tries + 1 })
      const w = task?.sides[x.village]!.who[x.n], version = w && 'version' in w ? w.version : undefined
      try { put(x, await h.birth({ of: x.of_creature, ...(version !== undefined ? { version } : {}), name: x.name, ...(x.nature ? { nature: JSON.parse(x.nature) as Nature } : {}), model: s.model, share: r.share })) } catch (err) {
        put(x, { state: 'next' })
        if (x.tries >= TRIES) return finish(r, 'failed', `${x.name} could not be woken: ${err instanceof Refused ? err.message : 'the log has the details'}.`)
        if (!(err instanceof Refused)) console.error('a copy for an experiment:', (err as Error).message)
        wait(r, err instanceof Refused ? err.message : `${x.name} could not be woken; it is tried again.`)
      }
      return
    }
    change(r, { state: 'running', began: h.now() })
    if (task) round(r, m)
    else dawn(r, m)
  }

  const lengthOf = (r: Run) => (taskOf(r) ? (r.free ? SLOW_WORK_MS : WORK_MS) : r.free ? SLOW_MS : TURN_MS)
  type Over = (x: Member, kind?: 'late' | 'missed') => void
  /** Ends the turns that are over, and sends to rest who takes too long. */
  async function turns(r: Run, here: Member[], over: Over): Promise<void> {
    const now = h.now(), length = lengthOf(r)
    for (const x of here) {
      // whatever woke it, or ended its wait: out of its turn nobody lives
      if (x.turn === null || x.turn === 'over') { h.hold(x.creature!); continue }
      if (x.turn === 'sent') { if (now - x.sent! > COMES_MS) over(x, 'missed'); continue }
      if (now - x.came! >= BEGINS_MS && await h.asleep(x.creature!)) over(x)
      else if (now - x.sent! > length + GRACE_MS) over(x, 'late')
      else if (now - x.sent! > length && x.turn !== 'rests') { put(x, { turn: 'rests' }); h.rest(x.creature!) }
    }
  }
  /** Wakes one for its turn. False: it cannot think now, and the run waits, or has ended. */
  async function wake(r: Run, x: Member, over: Over, busy: () => number): Promise<boolean> {
    // before it is woken, as it may ask at once
    put(x, { turn: 'sent', sent: h.now(), came: null })
    let why: string | null
    try { why = await h.go(x.creature!) } catch (err) { console.error(`creature ${x.creature} could not be woken:`, (err as Error).message); over(x, 'missed'); return true }
    if (why !== null) {
      put(x, { turn: null, sent: null })
      // today cannot come to its evening without money, and nobody waits for that who wants it to stop
      if (r.stop && busy() === 0) finish(r, 'stopped')
      else wait(r, why)
      return false
    }
    if (r.held !== null) change(r, { held: null, held_until: null })
    return true
  }
  const lost = (r: Run, m: Member[]) => { for (const x of m) if (x.state === 'here' && h.state(x.creature!, x.life!) !== 'here') once(() => { put(x, { state: 'gone' }); wrote(r, x, 'gone', r.part) }) }

  async function live(r: Run): Promise<void> {
    const s = setupOf(r), m = members(r.id), part = r.part
    if (part === 'evening') return next(r, m)
    const over: Over = (x, kind) => { h.hold(x.creature!); once(() => { put(x, { turn: 'over' }); if (kind) wrote(r, x, kind, part) }) }
    lost(r, m)
    const here = m.filter((x) => x.state === 'here')
    if ([0, 1].some((v) => here.filter((x) => x.village === v).length < 2)) return finish(r, 'failed', 'Too few of them are left to go on.')
    await turns(r, here, over)
    const busy = () => here.filter((x) => x.turn !== null && x.turn !== 'over').length
    if (r.held === null || r.held_until! <= h.now()) {
      const most = h.atOnce(r.free === 1), order = shuffled(s.size, 'order', r.seed, r.day, part).flatMap((n) => [0, 1].flatMap((v) => here.filter((x) => x.village === v && x.n === n)))
      for (const x of order) {
        if (x.turn !== null || busy() >= most) continue
        if (!await wake(r, x, over, busy)) return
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

  // ---- a task
  const round = (r: Run, m: Member[]) => once(() => { change(r, { day: r.day + 1 }); for (const x of m) put(x, { turn: null, sent: null, came: null }) })
  /** On each side one after the other, so that whoever comes reads what was done before it. The sides go on at the same time. */
  async function work(r: Run, s: TaskSetup): Promise<void> {
    const m = members(r.id)
    lost(r, m)
    const here = m.filter((x) => x.state === 'here'), of = (side: number) => here.filter((x) => x.village === side)
    for (const side of [0, 1] as const) if (!of(side).length && !paperOf(workOf(r.id), side)) return finish(r, 'failed', `Nobody is left on side ${'AB'[side]}, and its paper is empty.`)
    const over: Over = (x, kind) => {
      h.hold(x.creature!)
      const took = Math.round((h.now() - (x.came ?? x.sent!)) / 1000)
      once(() => { put(x, { turn: 'over' }); if (kind === 'missed') wrote(r, x, kind, r.part); else wrote(r, x, kind ?? 'turn', r.part, { amount: took }) })
    }
    await turns(r, here, over)
    const isBusy = (x: Member) => x.turn !== null && x.turn !== 'over', busy = () => here.filter(isBusy).length
    const d = workOf(r.id), ready = [0, 1].map((side) => isReady(d, side, s.sides[side]!.who.length))
    if (r.stop && busy() === 0) return finish(r, 'stopped')
    if (!r.stop && (r.held === null || r.held_until! <= h.now())) for (const side of [0, 1]) {
      const x = of(side).find((y) => y.turn === null)
      if (!x || ready[side] || of(side).some(isBusy) || busy() >= h.atOnce(r.free === 1)) continue
      if (!await wake(r, x, over, busy)) return
    }
    if (busy() || [0, 1].some((side) => !ready[side] && of(side).some((x) => x.turn !== 'over'))) return
    if (r.day < s.rounds && [0, 1].some((side) => !ready[side] && of(side).length)) return round(r, m)
    change(r, { state: 'checking', held: null, held_until: null })
    // from here on they are not needed, and take no memory
    shut(r)
  }
  /** Somebody who is not told whose they are reads both results, twice: each of them is once the first. */
  async function compare(r: Run, s: TaskSetup): Promise<void> {
    if (r.held !== null) { if (r.held_until! > h.now()) return; change(r, { held: null, held_until: null }) }
    const papers = papersOf(workOf(r.id)), names = members(r.id).flatMap((m) => [m.name, ...(m.of_name ? [m.of_name] : [])])
    if (papers[0] !== null && papers[1] !== null) for (let { looks, tries } = looksOf(r.id); looks.length < LOOKS;) {
      const first = ((r.seed + looks.length) % 2) as 0 | 1
      const keep = () => run('INSERT INTO checks (run, looks, tries) VALUES (?, ?, ?) ON CONFLICT (run) DO UPDATE SET looks = excluded.looks, tries = excluded.tries', r.id, cutIn(JSON.stringify(looks)), tries)
      try { looks.push(compared(await h.ask(s.judge, { ...comparing(s, papers as [string, string], names, first), atMost: CHECK.atMost! }), s.better.length, first)); keep() } catch (err) {
        const why = err instanceof Refused || err instanceof Invalid ? err.message : 'the model did not answer'
        // no money is nobody's mistake: it is asked again when there may be some
        if (err instanceof Refused && err.status === 409) return wait(r, why)
        tries++; keep()
        if (tries >= TRIES) return finish(r, 'failed', `The two results could not be compared: ${why}.`)
        return change(r, { held: `The two results could not be compared yet: ${why}. It is tried again.`, held_until: h.now() + AGAIN_MS })
      }
    }
    finish(r, 'done')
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
      const r = one<Run>("SELECT * FROM runs WHERE state IN ('making', 'running', 'checking') ORDER BY id LIMIT 1") ?? one<Run>("SELECT * FROM runs WHERE state = 'waiting' ORDER BY id LIMIT 1")
      if (!r) return
      const task = taskOf(r)
      if (r.state === 'waiting') { if (headsOf(setupOf(r)) > h.room()) return; change(r, { state: 'making' }) }
      if (r.state === 'making') { if (r.stop || r.held === null || r.held_until! <= h.now()) { if (r.held) change(r, { held: null, held_until: null }); await make(r) } } else if (!task) await live(r)
      else if (r.state === 'checking') await compare(r, task)
      else await work(r, task)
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
    const task = taskOf(r), until = turn ? m.sent! + lengthOf(r) : null
    if (task) return { mine: { text: toldWork(task, m, villagers(r.id), workOf(r.id), r.day, turn), until, kind: 'work' } }
    return { mine: { text: told(setupOf(r), m, villagers(r.id), deedsOf(r.id), r.day, r.part, turn), until } }
  }
  function act(by: number, v: unknown): ExperimentAnswer {
    const { m, r } = memberOf(by)
    if (!itsTurn(m) || r.part === 'evening') throw new Refused(409, 'it is not your turn now; rest, and you are woken when it is')
    const d = deedsOf(r.id), task = taskOf(r)
    if (d.filter((x) => x.day === r.day && x.part === r.part && x.village === m.village && x.who === m.n && x.kind !== 'found').length >= MAX_ACTS) throw new Refused(429, 'that is enough for this part of the day')
    if (task) {
      const a = readWork(v as Record<string, unknown>, m, workOf(r.id))
      wrote(r, m, a.do, r.part, 'words' in a ? { words: a.words } : {})
      return mine(by)
    }
    const a = readAct(v, m, villagers(r.id), d, r.day, setupOf(r).place)
    wrote(r, m, a.do, r.part, { ...('to' in a ? { to: a.to } : {}), ...('amount' in a ? { amount: a.amount } : {}), ...('words' in a ? { words: a.words } : {}) })
    return mine(by)
  }

  const timesOf = (v: unknown, usual: number): number => {
    const n = v ?? usual
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > MAX_TIMES) throw new Refused(400, `times must be from 1 to ${MAX_TIMES}`)
    return n
  }
  const mindless = (living: (Lacking & { noMind?: boolean })[], of: number[]): Lacking[] => living.filter((x) => x.noMind && of.includes(x.creature)).map(({ creature, name }) => ({ creature, name }))
  async function handle(c: Record<string, unknown>): Promise<ExperimentAnswer & { estimate?: Estimate }> {
    const only = (...keys: string[]) => { const x = Object.keys(c).filter((k) => k !== 'do' && !keys.includes(k)); if (x.length) throw new Refused(400, `unexpected fields: ${x.join(', ')}`) }
    switch (c.do) {
      case 'experiment-list':
        only()
        return { runs: all<Run>('SELECT * FROM runs ORDER BY id DESC').map(view), form: { questions: QUESTIONS, places: Object.entries(PLACES).map(([id, p]) => ({ id, name: p.name })), rules: RULES, sizes: SIZES, days: DAYS, task: TASK_FORM } }
      case 'experiment-get': only('id'); { const r = runOf(c.id), s = taskOf(r); return s ? { task: await task1(r, s) } : { one: whole1(r) } }
      case 'experiment-table': {
        only('id')
        const r = runOf(c.id), ofs = (m: Member) => m.of_name ?? (m.of_creature === null ? null : `number ${m.of_creature}`)
        if (taskOf(r)) return { table: tableOfWork(series(r).map((x) => ({ id: x.id, check: x.chk === 1, setup: taskOf(x)!, all: members(x.id).map((m) => ({ village: m.village, n: m.n, name: m.name, of: ofs(m) })), deeds: workOf(x.id) }))) }
        return { table: table(setupOf(r), series(r).map((x) => ({ id: x.id, check: x.chk === 1, rules: setupOf(x).rules, all: members(x.id).map((m) => ({ village: m.village, n: m.n, name: m.name, of: ofs(m) })), deeds: deedsOf(x.id) }))) }
      }
      case 'experiment-new': {
        only('set', 'times', 'start', 'wait', 'leaveOut')
        const leaveOut = flag(c.leaveOut, 'leaveOut'), start = flag(c.start, 'start'), wants = flag(c.wait, 'wait'), times = timesOf(c.times, 1)
        const begin = async (s: Setup | TaskSetup, living: { creature: number; name: string | null }[]) => {
          const x = await mayStart(s, times, start, wants)
          if (!start) return { estimate: x.estimate }
          enough(times)
          const ids = [add(s, living, { series: null, check: false, free: x.free, share: x.share })]
          while (ids.length < times) ids.push(add(s, living, { series: ids[0]!, check: false, free: x.free, share: x.share }))
          return { ids, estimate: x.estimate }
        }
        if (isObj(c.set) && ('task' in c.set || 'sides' in c.set)) {
          const living = await h.living(), s = readTask(c.set, newSeed(), living.map((x) => x.name)), names = new Map(living.map((x) => [x.creature, x.name]))
          const unknown = creaturesOf(s).filter((x) => !names.has(x))
          if (unknown.length) throw new Refused(404, `nobody lives there: ${unknown.join(', ')}`)
          const none = mindless(living, creaturesOf(s)), has = (w: TaskSetup['sides'][0]['who'][0]) => !('creature' in w) || !none.some((n) => n.creature === w.creature)
          if (none.length) {
            const others = s.sides.every((x) => x.who.some(has))
            if (!leaveOut || !others) throw new NoMind(none, others)
            for (const x of s.sides) x.who = x.who.filter(has)
          }
          for (const w of s.sides.flatMap((x) => x.who)) if ('creature' in w && w.version !== undefined && !h.version(w.creature, w.version)) throw new Refused(404, `${names.get(w.creature) ?? `number ${w.creature}`} has no such version`)
          return { ...await begin(s, living), fair: fair(s), plan: planOf(s, times, { nameOf: (x) => names.get(x) ?? null, modelName: h.modelName }), ...(none.length ? { leftOut: none } : {}) }
        }
        const said = readSetup(c.set), living = await h.living(), here = living.map((x) => x.creature)
        const of = said.of === undefined ? here : said.of
        if (of !== null && !of.length) throw new Refused(409, 'nobody lives here who could be copied')
        const unknown = (of ?? []).filter((x) => !here.includes(x))
        if (unknown.length) throw new Refused(404, `nobody lives there: ${unknown.join(', ')}`)
        const none = mindless(living, of ?? []), rest = of && of.filter((x) => !none.some((n) => n.creature === x))
        // when nobody was named, it is with whoever can be copied
        if (none.length && (!rest!.length || (said.of !== undefined && !leaveOut))) throw new NoMind(none, rest!.length > 0)
        return { ...await begin({ ...said, of: rest }, living), ...(none.length ? { leftOut: none } : {}) }
      }
      case 'experiment-again': {
        only('id', 'times', 'check', 'start', 'wait')
        const r = runOf(c.id), start = flag(c.start, 'start'), wants = flag(c.wait, 'wait'), check = flag(c.check, 'check'), times = timesOf(c.times, check ? 1 : 5)
        const s: Setup | TaskSetup = setupOf(series(r).find((x) => !x.chk) ?? r)
        if (check && (isTask(s) ? !fair(s).differs.length : sameRules(s.rules))) throw new Refused(409, isTask(s) ? 'both sides are the same already' : 'both villages have the same rule already')
        const living = await h.living(), none = mindless(living, (isTask(s) ? creaturesOf(s) : s.of) ?? [])
        if (none.length) throw new NoMind(none)
        const x = await mayStart(s, times, start, wants)
        if (!start) return { estimate: x.estimate }
        enough(times)
        return { ids: Array.from({ length: times }, () => add(s, living, { series: r.series, check, free: x.free, share: x.share })), estimate: x.estimate }
      }
      case 'experiment-stop': {
        only('id')
        const r = runOf(c.id)
        if (isOver(r)) throw new Refused(409, 'it is over')
        if (r.state === 'checking' && r.held === null) throw new Refused(409, 'the work is done, and the results are being compared')
        if (r.state === 'waiting' || r.state === 'checking') finish(r, 'stopped')
        else { change(r, { stop: 1 }); if (r.held && r.state === 'running' && !members(r.id).some((m) => m.state === 'here' && itsTurn(m))) finish(r, 'stopped') }
        return { ids: [r.id] }
      }
      case 'experiment-compare': {
        only('id', 'judge')
        const r = runOf(c.id), s = taskOf(r)
        if (!s || r.state !== 'failed' || papersOf(workOf(r.id)).includes(null)) throw new Refused(409, 'only two results that could not be compared can be compared again')
        if (c.judge !== undefined && typeof c.judge !== 'string') throw new Refused(400, 'judge must be the id of a model')
        const next: TaskSetup = { ...s, judge: c.judge ?? s.judge }
        // throws when there is no such model
        await h.estimate(next.judge, [CHECK])
        once(() => { run('DELETE FROM checks WHERE run = ?', r.id); change(r, { setup: JSON.stringify(next), state: 'checking', why: null, ended: null, held: null, held_until: null }) })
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
  /** A memory was deleted for good: its words go from all that copies wrote and said, and from what was found in their results. What the
   *  person wrote in a task stays, and so does who did what. */
  function forget(words: Words[]): void {
    deleted = sameWords([...deleted, ...words]); cut = cutter(deleted)
    once(() => {
      for (const d of all<{ id: number; words: string }>('SELECT id, words FROM deeds WHERE words IS NOT NULL')) { const now = cut(d.words); if (now !== d.words) run('UPDATE deeds SET words = ? WHERE id = ?', now, d.id) }
      for (const c of all<{ run: number; looks: string }>('SELECT run, looks FROM checks')) { const now = cutIn(c.looks); if (now !== c.looks) run('UPDATE checks SET looks = ? WHERE run = ?', now, c.run) }
    })
    // else they stay in the file beside it
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  }
  return { handle, tick, has, forget, close: () => db.close() }
}
export type Experiments = ReturnType<typeof makeExperiments>
