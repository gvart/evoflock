import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { askCounted } from './ai-help.ts'
import { resolveOwner } from './creature-fs.ts'
import { getGenes } from './genes-read.ts'
import { addsTo, against, between, grade, pickOf, preferred, type Adds, type Chose, type Grade, type Preferred } from './bench-marks.ts'
import { BENCHES, benchTasks, SEED, type Bench, type PartTasks } from './bench-tasks.ts'
import { dice } from './trial-work.ts'
import { asksOf, benchOf, briefsOf, isBad, packBriefs, packTasks, readPack, type Category, type Pack } from './bench-pack.ts'
import { clean, GIVEN, hadOf, markOf, MAX_BENCHED, parseGenome, TICKET, type Benched, type Genome, type Item, type Tested } from './genes.ts'
import { addGenome, getGenome, isOurs, listGenomes, type Parent } from './genomes.ts'
import { refused, type HelperEnv, type Result } from './helper.ts'
import { estimate, moneyOf, type Estimate, type LabMoney, type Work } from './lab.ts'
import { labModel, planned as withPlan, tooLittle, type LabModels } from './lab-ask.ts'
import { onPlan, PlanFull } from './claude-lab.ts'
import { isZone, tonight } from './job-times.ts'
import { isOver, OVER, type Seed } from './lifecycle.ts'
import { readLives, type LifeEntry } from './lives.ts'
import { mayChange, NEVER, noMind } from './lock.ts'
import { NoMind, Refused, type Lacking } from './minds.ts'
import { clashesOf, isGone, type Side } from './mix.ts'
import { CLAUDE, formatOf, givenTo, labLimit, readDesk, tempToken, type ModelEntry } from './models.ts'
import { most } from './money.ts'
import { plainReason } from './settings.ts'
import { cutTasks, isShort, upTo, added as addedTasks, alike, bear, briefSheet, checked, checking, compare, compared, comparing, deciding, invented, inventing, isRight, judged, judging, line, mustBe, nameless, parseTest, PER_TEST, planned, planning, pointsOf, proofFrom, rightOf, sheet, taught, teaching, whyOf, worth, writing, written, type Asked, type Change, type Finding, type Score } from './trial-marks.ts'
import { PAID } from './till.ts'
import type { Proof } from './jobs.ts'
import { isWork, TESTS, type Task, type Test } from './trial-tasks.ts'
import { readIndex } from './version-list.ts'
import { mixInto } from './versions.ts'
import { gradeMark } from './steady.ts'
import { versionHere } from './house-parts.ts'
import { makeBench, NoMoney, type BenchHost } from './work-bench.ts'
import { programFolder, type Form, type WorkKind } from './work-files.ts'
import { briefing, briefsFrom } from './training-briefs.ts'

/** Tests that compare creatures, training, a check-up, and breeding towards a goal. Whoever takes a test is not woken for
 *  it: a model is told who it is, from its genes, and answers in its place. So nothing is left in the real one, and a hundred
 *  children can be tried without one of them living. It shows how somebody thinks and answers, not what they do with tools:
 *  for that there are tests of real work, where a copy lives for each task (work-bench.ts).
 *  Each piece of work goes on by itself and is kept in trials.db with all it found; the relay holds every call to the lab's day. */

/** the version of the app, said with each benchmark: an answer can depend on how the app asks */
const APP = ((v) => (v && /^[0-9A-Za-z.+-]{1,20}$/.test(v) ? v : null))(versionHere())
type Genes = Genome['genes']
export type Whom = { creature: number; version?: string; life?: number } | { genome: string } | { trial: string; child: number }
/** One brief, done by one of them and by the model alone. `flip`: at the first look what the model alone made stands first.
 *  `looks`: what the judge said at each of the two looks, the sides swapped between them. */
export type Pair = { part: string; n: number; who: number; ask: string; good: string; notes?: string[]; own: string | null; alone: string | null; flip: boolean; looks: [Chose | null, Chose | null]; why?: [string | null, string | null] }
/** A pair before somebody who judges it: no names, and no word on which is whose. */
export type Shown2 = { k: number; look: 0 | 1; /** how many looks are still open, with this one */ left: number; of: number; part: string; ask: string; good: string; a: string; b: string }
type State = 'planned' | 'running' | 'done' | 'stopped' | 'failed'
/** What came of one test. `said` is what was answered; null: the model gave no answer, which counts for nothing. */
export type Cell = { points: number; give: number; /** how many answers were right; older ones do not have it */ right?: number; scores: Score; said: (string | null)[]; /** why each got its points, for the person */ why?: (string | null)[]; /** against the last time that the same one took it with the same model */ change?: Change & { was: number; at: number } }
type Named = { id: string; name: string }
/** `key`: by it the same one is found again in another run. */
type Taker = { name: string | null; key: string; parents: Parent[]; generation: number; /** the genes and the model that took it, as a mark: see gradeMark in steady.ts. Older ones have none */ mark?: string }
type Lesson = { id: string; text: string; round: number; /** so many more tasks were right in that round than before it */ up: number; off?: true }
/** `with`: the habits that it had when it was tried, as ids; without it nobody knows any more. */
type Tried = Cell & { with?: string[] }
/** Whether what was learned holds: the same 30 tasks, which nobody practised with, without the habits and with them. */
type Fresh = { with: string[]; tasks: Task[]; before: Cell | null; after: Cell | null; change: Change | null }
type Doing = 'before' | 'practice' | 'habits' | 'test' | 'retest' | 'writing' | 'fresh-before' | 'fresh-after'
/** What a training does just now; only while it runs. */
type Now = { doing: Doing; round: number; /** habits that are being tried for the first time */ habits: string[]; asked: string[]; scores: Score; said: (string | null)[]; why: (string | null)[] }
export type Kid = { n: number; round: number; name: string | null; from: [number, number] | null; /** the one thing that neither parent had */ thought?: string; cells: (Cell | null)[]
  /** null: it has not taken all tests yet */ points: number | null; give: number | null; /** the other ten tasks of each test, once it reached the goal: whoever is chosen by a test looks better on it than it is */ again?: (Cell | null)[] }
/** What a measuring does just now; only while it runs. */
type Seen = { asked: string[]; scores: Score; said: (string | null)[]; why: (string | null)[] }
type Measuring = Seen & { doing: 'own' | 'alone' | 'practice' }
type Base = { id: string; at: number; state: State; /** why it stopped */ why?: string; model: string; judge: string; /** dollars */ spent: number; /** the most it may spend; null: as much as the lab has */ most: number | null
  /** how long the calls of each sort took, one by one, as [calls, ms]: by it the next one is told how long it takes */ pace?: Record<string, [number, number]>
  /** what measures a draft: how many questions it asked so far */ calls?: number
  /** Evoflock ended in the middle of it: how often in a row with nothing done in between, and how many calls it had made then */ cut?: { n: number; calls: number }
  step: { done: number; total: number; say: string }; /** the creatures whose thoughts are in it */ of: number[] }
export type Run = Base & (
  | { kind: 'test'; tests: Named[]; who: Taker[]; cells: (Cell | null)[][] }
  | { kind: 'train'; tests: Named[]; who: Taker[]; trainer: string; /** it practises apart from anyone who lives, from a version, an ended life or a file: what it keeps becomes a new file of genes, and nobody is changed */ apart?: true; /** how its real jobs went when this began, for its trainer */ jobs?: Proof; /** so many of its tasks must be right */ goal: number; left: number; /** the questions that count, as the test may be removed */ asked: string[]; rounds: (Tried & { note: string | null })[]; lessons: Lesson[]
    /** other choices of habits, tried with the same tasks */ tries: Tried[]; fresh: Fresh | null; /** begun and not finished */ doing?: 'retest' | 'fresh'; now?: Now; /** planned: when it begins */ when?: number; kept?: string; /** when that was */ keptAt?: number; /** nothing of it was wanted, since */ thrown?: number }
  | { kind: 'check'; who: Taker[]; found: Finding[] | null; tests: Named[]; chosen: string[]; decided: Record<string, string>; before: Record<string, Cell>; after: Record<string, Cell>; change: Change | null; kept?: string; /** its person does not want it, since */ thrown?: number }
  | { kind: 'breed'; goal: string; want: number; tests: Named[]; children: number; left: number; helper: string | null; who: Taker[]; kids: Kid[]; /** who reached the goal, also with tasks nobody was chosen by */ won: number | null }
  /** A benchmark: tasks made from `seed`, taken `times` times by each, and by the model alone (`bare`), which shows what a creature adds to what it thinks with. Cells are [part][time]. */
  | { kind: 'bench'; bench: Named; /** it came as a file: the checksum of that file, and the field it is of */ pack?: string; category?: Category; /** work that no rule marks, each beside what the model alone made of it, and who says which is better */ pairs?: Pair[]; judged?: { by: 'person' | 'ai'; model?: string }; seed: string; /** the site chose the seed: its ticket */ ticket?: string; times: number; parts: Named[]; /** the model, as a file of genes names it */ with: string; who: Taker[]; bare: (Cell | null)[][] | null; cells: (Cell | null)[][][]
    /** 2: its grade is what each adds to the model alone, with a range. Runs of before have none, and are of the old method */ method?: 2; /** the model that answered, as its provider names it; until the first answer, as it was chosen */ on?: { id: string; provider: string }; via?: 'key' | 'plan' | 'local'; /** the version of the app */ app?: string }
  /** A draft against the model alone, on tasks that whoever trains it never sees (`own`, `alone`), and then on tasks for practice, which it is shown.
   *  What the model alone did with the same tasks is taken over from an earlier run. */
  | { kind: 'measure'; tests: Named[]; who: Taker[]; /** the questions that count, and those for practice */ asked: string[]; practised: string[]; own: Cell | null; alone: Cell | null; practice: Cell | null; /** the same tasks once more, for both sides, and no practice */ again?: true; now?: Measuring; /** what was answered when it was stopped: nobody is asked that again */ half?: Measuring }
  | { kind: 'write'; wish: string; test: string | null; exam?: true; /** an exam that was too easy: this one is harder */ after?: string; /** what the model alone did with its tasks for practice, before anybody was measured */ tried?: { right: number; of: number } }
  /** For a draft that is trained by its work (training-works.ts): what is to be made, and one work, made by a copy with the draft or by the model alone. */
  | { kind: 'briefs'; wish: string; medium: WorkKind; minutes: number; want: number; programs: string[]; /** those of before */ had: string[]; briefs: string[] | null }
  | { kind: 'make'; who: Taker[]; by: number; medium: WorkKind; brief: string; minutes: number; programs: string[]; /** its file in the lab */ to: string; /** null: nothing that can be used was there in time */ made?: { size: number; form?: Form } | null; took?: number }
  | { kind: 'plan'; goal: string; plan: { a: Whom; b: Whom; names: [string, string]; why: string; tests: string[]; wishes: string[] } | null })
/** A task as a page shows it. right: null while it is not marked. */
export type Lamp = { ask: string; said: string | null; right: boolean | null; why: string | null }
export type Shown = { right: number; of: number; points: number; give: number; tasks: Lamp[]; with?: string[]; note?: string | null }
/** A training as a page gets it: every number is a count of tasks. */
export type Training = Omit<Of<'train'>, 'asked' | 'jobs' | 'rounds' | 'tries' | 'fresh' | 'now'> & {
  /** how many tasks count */ tasks: number; rounds: Shown[]; tries: Shown[]
  fresh: { with: string[]; of: number; before: Shown | null; after: Shown | null; change: Change | null; /** the habits were chosen anew since */ old: boolean } | null
  /** how good it is with just the habits that are chosen now; null: nobody has tried it with only these */ result: { right: number; of: number; before: number } | null
  /** real work: there are no new tasks for a last look */ work?: true
  /** it is over, and nobody has said yet what stays */ waits: boolean
  now?: { doing: Doing; round: number; habits: string[]; right: number; tasks: Lamp[] } }
type Of<K extends Run['kind']> = Extract<Run, { kind: K }>
/** What the cells of a benchmark come to. `all`: all parts together, by the times that are whole; null while there is none. */
type Graded = { parts: (Grade | null)[]; all: Grade | null }
export type Benchmark = Of<'bench'> & { /** briefs that wait for a judge: how many looks there are, and how many are open */ judging?: { of: number; open: number }; /** what was asked, part by part: made again from the seed */ asks: string[][]; grades: { bare: Graded | null; who: (Graded & { /** against the model alone, task by task */ change: Change | null; /** what it adds to the model alone: the grade that can be said of it. null: the model did not take it alone, or nothing is whole yet */ adds: Adds | null; /** in how many briefs a judge took its work over that of the model alone; null: there are none, or not all are judged yet */ briefs: Preferred | null })[]
  /** each two of them against each other, `b` against `a`, on the same tasks with the same model: only such two can be compared. Left out with more than six */ between: { a: number; b: number; change: Change }[] } }
/** How many of a test's tasks somebody had right, and when. */
export type Mark = { right: number; of: number; at: number }
/** How good somebody is at each thing it was tested in, and how good it was a week ago, or first if nobody tested it then. */
export type Progress = { creature: number; tests: { test: string; name: string; /** what it is about; empty when it was removed */ about: string; now: Mark; before: Mark | null; change: Change | null }[]; /** how its jobs went; from the web app, which keeps them */ jobs?: Proof }
/** A benchmark as it is offered. One that came as a file has `pack`, the checksum of the file, and the field it is of. */
export type Offered = Bench & { /** how many tasks one run has */ tasks: number; pack?: string; category?: Category; by?: string; /** so many briefs besides, which a judge compares */ briefs?: number; /** the site where agents are shared signed this file: everybody who takes it takes the same */ official?: true; at?: number }
/** The lab as one agent has it: what it can take with the model it thinks with, what it is in now, and how it did. Never a question or an answer. */
export type OwnTrials = { model: { id: string; name: string } | null; /** why nothing can begin with that model */ lacks?: string; tests: { id: string; name: string; about: string; tasks: number; kind: 'test' | 'bench'; /** it can practise with it */ practice?: true }[]
  now: { id: string; kind: Run['kind']; title: string; done: number; total: number } | null; /** what it practised and its person has not put into it */ waits: string[]; benched: Benched[]; tested: Progress['tests'] }
export type TrialAnswer = { own?: OwnTrials; progress?: Progress[]; runs?: { /** planned: when it begins */ when?: number; id: string; kind: Run['kind']; at: number; state: State; why?: string; title: string; spent: number; points?: number; /** training: how many of its tasks are right now, and were before */ right?: number; before?: number; of?: number; goal?: number; /** what it learned waits for a yes or no, for this creature */ waits?: true; /** nothing of it was wanted, since */ thrown?: number; /** the version that has what it learned; `genome@<id>` for a file that a practice apart made */ kept?: string; /** training: apart from anyone living. It is on the page of a new version, and never in what needs you */ apart?: true; /** training and benchmarks: who took it. `c <creature> <life> <version or now>`, or `g <id>` for a file */ takers?: string[]; creature?: number; /** training: what it practised */ test?: string; step: Base['step'] }[]; benches?: Offered[]; /** a pack that was just brought */ pack?: Offered; /** the next two results to judge; null: none is open */ pair?: Shown2 | null; tests?: (Named & { about: string; own: boolean; tasks: number; /** how many there are for practice */ more: number; /** real work, not questions */ work?: true; /** made of finished jobs */ jobs?: true })[]; test?: Test; run?: Run | Training | Benchmark }
export type TrialCommand = { do: 'trial-list' } | { do: 'trial-own'; by: number } | { do: 'trial-progress' } | { do: 'trial-start'; kind: unknown } | { do: 'trial-get'; id: string; child?: number } | { do: 'trial-more'; id: string } | { do: 'trial-try'; id: string } | { do: 'trial-stop'; id: string } | { do: 'trial-drop'; id: string }
  | { do: 'trial-set'; id: string; off?: unknown; when?: unknown } | { do: 'trial-keep'; id: string } | { do: 'trial-throw'; id: string } | { do: 'trial-retest'; id: string } | { do: 'trial-fresh'; id: string } | { do: 'trial-file'; id: string; child: number; name?: unknown }
  | { do: 'trial-test-get'; id: string } | { do: 'trial-test-add'; test: unknown } | { do: 'trial-test-remove'; id: string }
  | { do: 'trial-pack-add'; text: unknown; official?: unknown } | { do: 'trial-pack-remove'; id: string } | { do: 'trial-pair'; id: string } | { do: 'trial-judge'; id: string; k?: unknown; look?: unknown; pick?: unknown }

export type TrialHost = {
  keeperData: string; clock(): number; gone: ReadonlySet<string>
  ids(): number[]
  envFor(id: number): HelperEnv | null
  inTurn<T>(id: number, fn: () => Promise<T>): Promise<T>
  /** the genes of somebody here, as a mix reads them */
  side(v: unknown): Promise<Side>
  /** chance, from 0 to 1 */ random?(): number
  /** how long a call that failed waits before it is tried again */ waitMs?: number
  models?: LabModels
  /** where copies do real work; without it there are only questions */ bench?: BenchHost
}

const MAX_RUNS = 200, MAX_RUNNING = 4, MAX_TESTS = 100, MAX_TAKERS = 20
/** Tokens: what an answer usually takes, and the most it may, with what is thought first. */
const ANSWER = { usual: 200, most: 4000 }, BRIEF = { usual: 1500, most: 8000 }, KEPT_BRIEF = 40_000, HELP = { usual: 700, most: 8000 }, WRITE = { usual: 4500, most: 16_000 }, MARK = { usual: 1000, most: 8000 }
/** New tasks for a last look at what was learned: so many, so many in one call, and so many calls at most. */
const FRESH = 30, AT_ONCE = 15, WRITES = 5
/** So many more tasks count in an exam for a draft: with ten alone hardly any difference could be told from luck. */
const EXAM_MORE = 10
/** An exam of which the model alone does so many of ten cannot show what a draft adds. It is tried with the tasks for practice, never
 *  with those that count: whoever chooses tasks by how the model did on them makes it look worse than it is. So often a harder one is written. */
export const EASY = 0.8
const HARDER = 2
/** What a task of real work takes: so many calls, each with a text of so many bytes and an answer of so many tokens. A copy may spend
 *  so many times as much on it. */
const DOES = { calls: 10, bytes: 50_000, answer: 700 }, SHARE = 4
/** The same for a film, a picture or a sound: more steps, each looked at. So many questions it counts in the day of training, a guess, as the lab does not see them. */
const MAKES = { calls: 20, bytes: 60_000, answer: 1200 }
/** An answer an AI reads is short; work is not, so fewer go into one call. */
const MARKS = { asked: 10, done: 3 }, READS = 20_000, KEPT_WORK = 4000
/** So many tasks for practice it takes to train with a test, or to be sure of the winner of a breeding. */
const PRACTICE = 3
const CALL_MS = 270_000, TOKEN_MS = 240_000, LANES = 4, TRIES = 3, KEPT_SAID = 4000, KEPT_RESULT = 1000
/** The longest answer that is marked: more than a model may write in one. */
const WHOLE = 20_000
/** So many of ten may stay without an answer, or a mark; with more nobody can say how good it was. */
const VOID = 0.2
/** These end a piece of work for now; it can go on when there is money. */
const NO_MONEY: ReadonlySet<string> = new Set([PAID.day, PAID.week, PAID.lab, PAID.big, PAID.credit])
const GONE = 'the one who practised does not live here any more'
const NO_ANSWER = 'It gave no answer.', MISSED = 'The copy did not wake for it, so it counts for nothing.'
/** One that is planned waits for money, or for another to end, so long; and so late it may begin when the app was off. */
const LATE = 12 * 3_600_000, WEEK = 7 * 86_400_000, AHEAD = 30 * 86_400_000, MAX_PLANNED = 50
/** One that Evoflock's own end stopped goes on after so long, unless that happened so often in a row with nothing done. */
const CUT = 'Evoflock was started anew in the middle of it.', CUT_WAIT = 60_000, CUTS = 3
/** It cannot begin now, but maybe a little later. */
class NotYet extends Refused {}
class Halt extends Refused { constructor(why: string) { super(409, why) } }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const ID = /^[a-f0-9]{12}$/
const newId = () => randomBytes(6).toString('hex')
const text = (v: unknown, what: string): string => { const t = typeof v === 'string' && v.length <= 1000 ? clean(v, 1000) : ''; if (!t) throw new Refused(400, `${what} must be 1 to 1000 characters`); return t }
const dollars = (v: unknown): number | null => { if (v === undefined || v === null) return null; if (typeof v !== 'number' || !(v >= 0.01 && v <= 1000) || Math.round(v * 100) / 100 !== v) throw new Refused(400, 'most must be an amount in dollars with whole cents, from 0.01 to 1000'); return v }
const KINDS: Record<Run['kind'], string[]> = { test: ['who', 'tests', 'judge', 'leaveOut'], train: ['who', 'test', 'judge', 'trainer', 'goal', 'rounds', 'when', 'jobs', 'apart'], check: ['who', 'judge'], bench: ['who', 'bench', 'times', 'seed', 'ticket', 'bare', 'judge', 'judged', 'leaveOut'], breed: ['goal', 'a', 'b', 'tests', 'judge', 'helper', 'want', 'children', 'rounds'], write: ['wish', 'exam', 'after'], measure: ['who', 'again', 'test', 'judge'], plan: ['goal', 'jobs'], briefs: ['wish', 'medium', 'minutes', 'want', 'had', 'programs'], make: ['who', 'by', 'medium', 'brief', 'minutes', 'programs', 'to'] }
const FIELDS: Record<TrialCommand['do'], string[]> = { 'trial-list': [], 'trial-own': ['by'], 'trial-progress': [], 'trial-start': [], 'trial-get': ['id', 'child'], 'trial-more': ['id', 'rounds', 'most', 'start'], 'trial-try': ['id', 'items', 'tests', 'most', 'start'], 'trial-stop': ['id'], 'trial-drop': ['id'], 'trial-set': ['id', 'off', 'when'], 'trial-keep': ['id'], 'trial-throw': ['id'], 'trial-retest': ['id', 'most', 'start'], 'trial-fresh': ['id', 'most', 'start'], 'trial-file': ['id', 'child', 'name'], 'trial-test-get': ['id'], 'trial-test-add': ['test'], 'trial-test-remove': ['id'], 'trial-pack-add': ['text', 'official'], 'trial-pack-remove': ['id'], 'trial-pair': ['id'], 'trial-judge': ['id', 'k', 'look', 'pick'] }

/** How the calls of one run are made: its money, its tokens, and how to stop it. */
type Job = { run: Run; stop: AbortController; /** it was deleted, or a memory in it was: nothing of it is written any more */ dead: boolean; held: number; open: Set<Promise<unknown>>; tokens: Map<string, { token: string; at: number; ends: (() => void)[] }> }
type Part = { m: ModelEntry; work: Work[]; /** so many tasks of real work are done with it, a few at once */ jobs?: number }

export function makeTrials(file: string, o: TrialHost) {
  const rnd = o.random ?? Math.random
  const db = new DatabaseSync(file)
  try { chmodSync(file, 0o600) } catch { /* not ours to change */ }
  // what is deleted must not stay in the file: there are thoughts in it
  db.exec(`PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, at INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS minds (run TEXT NOT NULL, n INTEGER NOT NULL, genes TEXT NOT NULL, PRIMARY KEY (run, n));
    CREATE TABLE IF NOT EXISTS tests (id TEXT PRIMARY KEY, at INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS packs (id TEXT PRIMARY KEY, at INTEGER NOT NULL, sum TEXT NOT NULL, text TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0)`)
  // whether the site where agents are shared signed it: a house of before has no such column
  if (!(db.prepare('PRAGMA table_info(packs)').all() as { name: string }[]).some((c) => c.name === 'official')) db.exec('ALTER TABLE packs ADD COLUMN official INTEGER NOT NULL DEFAULT 0')
  const bench = o.bench ? makeBench(db, o.bench) : null
  const all = () => (db.prepare('SELECT data FROM runs ORDER BY at DESC, rowid DESC').all() as { data: string }[]).map((r) => live.get((JSON.parse(r.data) as Run).id)?.run ?? JSON.parse(r.data) as Run)
  const live = new Map<string, Job>()
  /** those that Evoflock's own end stopped, and since when: each goes on by itself, as its person never stopped it */
  const cuts = new Map<string, number>()
  /** those that begin by themselves, and when */
  const plans = new Map<string, number>()
  /** what is just going on is not written down: after a restart it would be a lie */
  const write = (r: Run) => { if (r.state === 'planned') plans.set(r.id, (r as Of<'train'>).when!); else plans.delete(r.id)
    const { now: _, ...rest } = r as Of<'train'>; put(rest as Run) }
  const put = (r: Run) => db.prepare('INSERT INTO runs (id, at, data) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET at = excluded.at, data = excluded.data').run(r.id, r.at, JSON.stringify(r))
  const save = (j: Job) => { if (!j.dead) write(j.run) }
  /** These genes without what was deleted for good, also since they were read. */
  const without = (g: Genes): Genes => Object.fromEntries(Object.entries(g).map(([k, v]) => [k, Array.isArray(v) ? v.filter((i: Item | string) => typeof i === 'string' || !isGone(i, o.gone)) : v])) as Genes
  const keepMind = (run: string, n: number, g: Genes) => db.prepare('INSERT INTO minds (run, n, genes) VALUES (?, ?, ?) ON CONFLICT(run, n) DO UPDATE SET genes = excluded.genes').run(run, n, JSON.stringify(without(g)))
  function mind(run: string, n: number): Genes {
    const r = db.prepare('SELECT genes FROM minds WHERE run = ? AND n = ?').get(run, n) as { genes: string } | undefined
    if (!r) throw new Refused(404, 'its genes are not kept any more')
    return JSON.parse(r.genes) as Genes
  }
  const drop = (id: string) => { plans.delete(id); cuts.delete(id); const j = live.get(id); if (j) { j.dead = true; j.stop.abort(); /* its calls still come to an end, but nobody can read it from now on */ live.delete(id) } db.prepare('DELETE FROM minds WHERE run = ?').run(id); db.prepare('DELETE FROM runs WHERE id = ?').run(id) }
  for (const r of all()) if (r.state === 'planned') write(r)
  else if (r.state === 'running') {
    const calls = Object.values(r.pace ?? {}).reduce((n, x) => n + x[0], 0), cut = { n: r.cut?.calls === calls ? r.cut.n + 1 : 1, calls }, goes = cut.n <= CUTS && !forDraft(r)
    write({ ...r, state: 'stopped', why: goes ? `${CUT} It goes on by itself in a moment.` : CUT, cut })
    if (goes) cuts.set(r.id, o.clock())
  }

  function run(id: unknown): Run {
    const j = typeof id === 'string' ? live.get(id) : undefined, r = j ? undefined : typeof id === 'string' && ID.test(id) ? db.prepare('SELECT data FROM runs WHERE id = ?').get(id) as { data: string } | undefined : undefined
    if (!j && !r) throw new Refused(404, 'there is nothing of this name in the lab')
    return j?.run ?? JSON.parse(r!.data) as Run
  }
  const own = () => (db.prepare('SELECT data FROM tests ORDER BY at, rowid').all() as { data: string }[]).map((r) => JSON.parse(r.data) as Test)
  function test(id: unknown): Test {
    const t = [...TESTS, ...own()].find((x) => x.id === id)
    if (!t) throw new Refused(404, 'there is no such test')
    return t
  }
  const practised = (l: Test[], what: string): void => { const t = l.find((x) => x.more.length < PRACTICE); if (t) throw new Refused(409, `“${t.name}” has too few tasks for ${what}: beside those that count it takes ${PRACTICE} others`) }
  const testsOf = (v: unknown, max: number): Test[] => {
    if (!Array.isArray(v) || !v.length || v.length > max || new Set(v).size < v.length) throw new Refused(400, `tests must name 1 to ${max} tests`)
    return v.map((id) => fit(test(id)))
  }
  /** One of before whose tasks were cut off when it was made shows nothing about whoever takes it. */
  const fit = (t: Test): Test => { const n = cutTasks(t); if (n) throw new Refused(409, `${n} of the tasks of “${t.name}” were cut off when it was made, by an earlier version of the app, so nobody can do them well. Make this test again`); return t }
  const named = (l: Test[]): Named[] => l.map(({ id, name }) => ({ id, name }))
  function addTest(t: Pick<Test, 'name' | 'about' | 'tasks' | 'more' | 'jobs' | 'exam' | 'free'>, wish?: string): Test {
    if (own().filter((x) => !!x.exam === !!t.exam).length >= MAX_TESTS) throw new Refused(409, `there are ${MAX_TESTS} tests of your own already; remove one first`)
    const x: Test = { id: newId(), ...t, made: o.clock(), ...(wish ? { wish } : {}) }
    db.prepare('INSERT INTO tests (id, at, data) VALUES (?, ?, ?)').run(x.id, x.made!, JSON.stringify(x))
    return x
  }

  // a training of before the counts: its goal was in points of 100
  for (const r of all()) if (r.kind === 'train' && !r.asked) {
    const of = r.rounds[0]?.scores.length ?? 10, asks = [...TESTS, ...own()].find((x) => x.id === r.tests[0]!.id)?.tasks.map((x) => x.ask), whole = !r.lessons.some((l) => l.off)
    const n = r.rounds.map((c) => rightOf(c.scores))
    r.asked = asks ?? Array.from({ length: of }, () => '')
    r.goal = Math.min(r.asked.length, Math.max(1, Math.round(r.goal * r.asked.length / 100)))
    r.rounds.forEach((c, i) => { if (whole) c.with = r.lessons.filter((l) => l.round <= i).map((l) => l.id) })
    for (const l of r.lessons) l.up = (n[l.round] ?? 0) - (n[l.round - 1] ?? 0)
    r.tries = []; r.fresh = null
    write(r)
  }

  function resultsFor(key: string): Tested[] {
    const found = new Map<string, Tested>()
    for (const r of all()) if (r.kind === 'test') { const i = r.who.findIndex((x) => x.key === key); if (i >= 0) for (const t of resultsIn(r.tests, r.cells[i]!, r.at)) if (!found.has(t.id)) found.set(t.id, t) }
    return [...found.values()]
  }

  // ---- who
  const lifeNow = (creature: number): LifeEntry | undefined => { const env = o.envFor(creature); return env?.life ? readLives(env.life.keeperData).find((l) => l.diedAt === null) : undefined }
  type Mind = Taker & { genes: Genes; of: number[]; /** how they are as one side of a pair */ side: Side }
  async function whom(v: unknown): Promise<Mind> {
    if (isObj(v) && v.trial !== undefined) {
      if (Object.keys(v).some((k) => k !== 'trial' && k !== 'child')) throw new Refused(400, 'a child of a breeding is named by trial and child')
      const { r, kid } = child(v.trial, v.child), genes = mind(r.id, kid.n), name = `No. ${kid.n}`, parents = parentsOf(r)
      return { name, key: `t ${r.id} ${kid.n}`, parents, generation: generationOf(r, kid), genes, of: r.of, side: { name, genes, parent: parents[0]!, generation: generationOf(r, kid) } }
    }
    if (isObj(v) && typeof v.creature === 'number' && v.life === undefined && lifeNow(v.creature)?.copyOf) throw new Refused(409, 'this is a copy; test the one it is of')
    const s = await o.side(v), { creature, lifeId, version } = s.parent
    return { name: s.name, key: creature === null ? `g ${(v as { genome: string }).genome}` : `c ${creature} ${lifeId} ${version ?? 'now'}`, parents: [s.parent], generation: s.generation, genes: s.genes, of: creature === null ? [] : [creature], side: s }
  }
  const taker = ({ name, key, parents, generation, genes }: Mind, m?: ModelEntry): Taker => ({ name, key, parents, generation, ...(m ? { mark: gradeMark(genes, `${m.provider}/${m.modelId}`) } : {}) })
  const parentsOf = (r: Of<'breed'>): Parent[] => [...new Map(r.who.flatMap((w) => w.parents).map((p) => [JSON.stringify([p.creature, p.lifeId, p.version, p.creature === null ? p.name : 0]), p])).values()]
  const generationOf = (r: Of<'breed'>, k: Kid) => (k.round === 0 ? r.who[k.n]!.generation : Math.max(...r.who.map((w) => w.generation)) + k.round)
  function child(id: unknown, n: unknown): { r: Of<'breed'>; kid: Kid } {
    const r = run(id), kid = r.kind === 'breed' ? r.kids.find((k) => k.n === n) : undefined
    if (r.kind !== 'breed' || !kid) throw new Refused(404, 'there is no such child')
    return { r, kid }
  }

  // ---- money
  function model(id: unknown, what = 'model'): ModelEntry {
    if (!o.models) throw new Refused(409, 'models are not kept on this host')
    return labModel(o.models, id, what)
  }
  const bytesOf = (q: Asked) => Buffer.byteLength(q.system + q.prompt)
  /** What it takes that somebody takes some tests, and that they are marked. */
  function taking(m: ModelEntry, j: ModelEntry, genes: Genes, tests: Test[], times: number, which: ('tasks' | 'more')[] = ['tasks']): Part[] {
    return tests.flatMap((t) => which.flatMap((k): Part[] => {
      const marks = t[k].filter((x) => 'judge' in x.look), n = times * t[k].length
      if (!n) return []
      if (isWork(t)) {
        if (!bench) throw new Refused(409, 'real work cannot be tested on this host')
        return [{ m, jobs: n, work: [{ ...DOES, calls: n * DOES.calls }] }, ...(marks.length ? [{ m: j, work: [{ calls: times * Math.ceil(marks.length / MARKS.done), bytes: 12_000, answer: MARK.usual, atMost: MARK.most }] }] : [])]
      }
      return [{ m, work: [{ calls: times * t[k].length, bytes: bytesOf(sheet('Someone', genes, t[k][0]!)), answer: ANSWER.usual, atMost: ANSWER.most }] },
        ...(marks.length ? [{ m: j, work: [{ calls: times * Math.ceil(marks.length / 10), bytes: bytesOf(judging(marks.slice(0, 10).map((task) => ({ task, said: 'x'.repeat(600) })))), answer: MARK.usual, atMost: MARK.most }] }] : [])]
    }))
  }
  const helping = (m: ModelEntry, calls: number, bytes: number, size = HELP): Part => ({ m, work: [{ calls, bytes, answer: size.usual, atMost: size.most }] })
  /** One estimate for work of more than one model. It goes on until its money is used, so more than that it cannot cost. */
  async function cost(parts: Part[], cap: number | null, later = false): Promise<Estimate> {
    const by = new Map<string, Part>()
    for (const p of parts) by.set(p.m.id, { m: p.m, work: [...(by.get(p.m.id)?.work ?? []), ...p.work] })
    const paid = [...by.values()].some((p) => p.m.money), today: LabMoney = moneyOf(labLimit(o.models!.dir), paid ? await o.models!.lab() : null)
    // for another time a whole day counts, not what is left of this one
    const lab: LabMoney = later ? { ...today, today: 0, left: today.limit } : today
    let about = 0, top = 0, short: Estimate['short'], plan: Estimate['plan']
    const left = (n: number) => (cap === null ? n : Math.min(n, cap))
    for (const p of by.values()) {
      const room = !p.m.money ? 0 : later ? Math.min(p.m.money.day, p.m.money.week) : await o.models!.room(p.m), e = withPlan(o.models!, p.m, p.work, estimate(p.m, p.work, lab, room))
      if (e.plan) {
        plan = { ...e.plan, questions: e.plan.questions + (plan?.questions ?? 0) }
        // at another time there is another part of the plan
        if (e.short && !later) short ??= e.short
        continue
      }
      // one call must fit in any case
      const one = estimate(p.m, p.work.map((w) => ({ ...w, calls: 1 })).slice(0, 1), lab, room)
      about += e.about; top += e.most
      if (!e.free && (one.short ?? (left(e.about) > room ? 'model' : undefined))) short ??= one.short ?? 'model'
    }
    if (left(about) > lab.left && paid && short !== 'plan') short = 'lab'
    return { free: !paid, about: left(about), most: left(top), big: paid && left(about) >= lab.limit * 0.05, fits: short === undefined, ...(short ? { short } : {}), ...(plan ? { plan } : {}), lab: today }
  }
  const sort = (m: ModelEntry, atMost: number | 'work') => `${m.id} ${atMost}`
  /** How long some work takes, by the last pieces of work of the same models. */
  function timeOf(parts: Part[], least: Part[]): NonNullable<Estimate['time']> {
    const past = all().filter((r) => r.pace), known = new Map<string, number>()
    let from: 'before' | 'usual' = 'before'
    const each = (m: ModelEntry, atMost: number | 'work'): number => {
      const key = sort(m, atMost)
      if (!known.has(key)) {
        const l = past.flatMap((r) => (r.pace![key] ? [r.pace![key]] : [])).slice(0, 5), calls = l.reduce((n, x) => n + x[0], 0)
        if (calls) known.set(key, l.reduce((n, x) => n + x[1], 0) / calls)
      }
      if (!known.has(key)) from = 'usual'
      return known.get(key) ?? (atMost === 'work' ? 180_000 : atMost >= WRITE.most ? 45_000 : atMost >= HELP.most ? 15_000 : 5000) * (m.money ? 1 : onPlan(m) ? 2 : 6)
    }
    const minutes = (l: Part[]) => Math.max(1, Math.round(l.reduce((n, { m, work, jobs }) => n + (jobs ? (jobs / Math.min(bench!.lanes(!m.money), jobs)) * each(m, 'work') : work.reduce((k, w) => k + (w.calls / Math.min(lanes(m), Math.max(1, w.calls))) * each(m, w.atMost ?? ANSWER.most), 0)), 0) / 60_000))
    return { least: minutes(least), most: minutes(parts), from }
  }
  async function may(parts: Part[], cap: number | null, go: unknown, later = false, least = parts): Promise<{ e: Estimate; go: boolean }> {
    if (go !== undefined && typeof go !== 'boolean') throw new Refused(400, 'start must be true or false')
    const e = { ...await cost(parts, cap, later), time: timeOf(parts, least) }
    if (go && later && !e.fits) throw new Refused(409, e.short === 'lab' ? 'This costs more than the lab may spend in a day. Raise its limit, or say how much this may spend.' : 'This costs more than this model may spend in a day. Raise its limit, or take another one.')
    if (go && !e.fits) throw new NotYet(409, tooLittle(e))
    if (go && !later && live.size >= MAX_RUNNING) throw new NotYet(409, `${MAX_RUNNING} things run in the lab already; wait for one, or stop one`)
    return { e, go: go === true }
  }

  // ---- asking
  function token(j: Job, m: ModelEntry): string {
    let t = j.tokens.get(m.id)
    // each lasts ten minutes, longer than a call may take after this
    if (!t || Date.now() - t.at > TOKEN_MS) { const n = tempToken(o.models!.dir, m.id, true); j.tokens.set(m.id, t = { token: n.token, at: Date.now(), ends: [...(t?.ends ?? []), n.end] }) }
    return t.token
  }
  const pause = (j: Job, ms: number) => new Promise<void>((done) => { const t = setTimeout(over, ms); function over() { clearTimeout(t); j.stop.signal.removeEventListener('abort', over); done() } j.stop.signal.addEventListener('abort', over) })
  /** Waits until so much can still be spent, and sets it aside. What it gives is told what it really was. */
  async function setAside(j: Job, hold: number): Promise<(nano: number) => void> {
    const { run: r } = j
    while (r.most !== null && hold && r.spent * 1e9 + j.held + hold > r.most * 1e9) {
      if (!j.open.size) throw new Halt('It has used what it may spend. Give it more, and it goes on.')
      await Promise.race(j.open)
      j.stop.signal.throwIfAborted()
    }
    j.held += hold
    return (nano) => { j.held -= hold; r.spent = Math.round((r.spent + nano / 1e9) * 1e9) / 1e9 }
  }
  /** One question, held to what the run may spend: the most that a call can cost is set aside before it begins. */
  async function ask(j: Job, m: ModelEntry, q: Asked, atMost: number): Promise<string> {
    const { run: r } = j, hold = m.money ? Math.ceil(most(m.money.price, bytesOf(q) + 3000, atMost) * (formatOf(m) === 'messages' ? 1.1 : 1)) : 0
    for (let n = 1; ; n++) {
      j.stop.signal.throwIfAborted()
      const took = await setAside(j, hold)
      const began = performance.now()
      if (r.kind === 'measure' || r.kind === 'write' || r.kind === 'briefs') r.calls = (r.calls ?? 0) + 1
      const signal = AbortSignal.any([j.stop.signal, AbortSignal.timeout(CALL_MS)])
      const call = (onPlan(m) ? o.models!.claude!.ask(m, q, signal).then((text): Awaited<ReturnType<typeof askCounted>> => ({ text, cost: 0, model: o.models!.claude!.exactOf(m) ?? undefined })) : askCounted(m, { ...q, atMost }, { relayUrl: `http://127.0.0.1:${o.models!.relayPort}/v1`, token: token(j, m), signal }))
        .then((a) => { took(a.cost ?? hold); if (r.kind === 'bench' && a.model && m.id === r.model) r.on = { id: a.model, provider: m.provider }; const p = (r.pace ??= {})[sort(m, atMost)] ??= [0, 0]; p[0]++; p[1] = Math.round(p[1] + performance.now() - began); return a.text }, (err) => { took(err instanceof Refused ? 0 : hold); throw err })
      const settled: Promise<unknown> = call.then(() => {}, () => {}).finally(() => j.open.delete(settled))
      j.open.add(settled)
      try { return (await call).trim() } catch (err) {
        j.stop.signal.throwIfAborted()
        if (err instanceof PlanFull || NO_MONEY.has((err as Error).message)) throw new Halt((err as Error).message)
        if (n >= TRIES) throw (err as Error).name === 'TimeoutError' ? new Refused(504, 'the model took too long; try again, or take another one') : err
        await pause(j, (o.waitMs ?? 5000) * n)
      }
    }
  }
  /** The same for all, a few at a time. When one fails no new one begins, and those that run are waited for. */
  async function each<T, R>(l: T[], lanes: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
    const out: R[] = []
    let next = 0, failed: { err: unknown } | null = null
    await Promise.all(Array.from({ length: Math.min(lanes, l.length) }, async () => { while (!failed && next < l.length) { const i = next++; try { out[i] = await fn(l[i]!, i) } catch (err) { failed ??= { err } } } }))
    if (failed) throw (failed as { err: unknown }).err
    return out
  }
  // a server at home has one processor to think with
  const lanes = (m: ModelEntry) => (m.money ? LANES : onPlan(m) ? 2 : 1)
  /** An answer in JSON: asked once more when it is none. */
  async function read<T>(j: Job, m: ModelEntry, q: Asked, size: typeof HELP, fn: (said: string) => T): Promise<T> {
    const first = await ask(j, m, q, size.most)
    try { return fn(first) } catch { return fn(await ask(j, m, q, size.most)) }
  }
  /** What somebody did with a task. `said`: for whoever reads it; `counts`: what the words are looked for in; null: it never came to it. */
  type Handed = { said: string | null; counts: string | null; /** nothing was handed in */ none?: string }
  /** A copy does a task of real work, from its birth to its end. */
  async function does(j: Job, m: ModelEntry, who: { name: string | null; like: (number | null)[] }, genes: Genes, task: Task): Promise<Handed> {
    // it lives with these, so there is no paper on which something could stand first; how it looks is nothing it works with
    const { look: _, ...g } = without(genes), day = o.bench!.day(m.id, Math.ceil(SHARE * 100 * estimate(m, [DOES], moneyOf(0, null), 0).about) / 100), took = await setAside(j, Math.round(day * 1e9)), began = performance.now()
    const call = bench!.work({ name: line(who.name, 40) ?? 'Someone', genes: g, like: who.like, task, model: m.id, free: !m.money, day, stop: j.stop.signal, paid: (usd) => took(Math.round(usd * 1e9)) })
    const settled: Promise<unknown> = call.then(() => {}, () => {}).finally(() => j.open.delete(settled))
    j.open.add(settled)
    try {
      const d = await call, p = (j.run.pace ??= {})[sort(m, 'work')] ??= [0, 0]
      p[0]++; p[1] = Math.round(p[1] + performance.now() - began)
      if (d.missed) return { said: null, counts: null }
      const files = d.files.map((f) => `${f.name}:\n${f.text ?? '(there is no such file)'}`), none = d.paper === null && d.files.every((f) => f.text === null)
      if (none) return { said: d.late ? 'It did not finish in time.' : 'It handed in nothing.', counts: '', none: d.late ? 'Its time was over, and nothing was handed in.' : 'It handed in nothing.' }
      return { said: upTo([d.paper ?? '(Nothing is on the paper.)', ...files].join('\n\n'), READS), counts: upTo(d.files.length ? d.files.map((f) => f.text ?? '').join('\n') : d.paper ?? '', READS) }
    } catch (err) {
      j.stop.signal.throwIfAborted()
      if (err instanceof NoMoney) throw new Halt(err.message)
      throw err
    }
  }
  /** What is to be made for a draft that is trained by its work. */
  async function doBriefs(j: Job): Promise<void> {
    const r = j.run as Of<'briefs'>
    say(j, 'The lab writes what is to be made.')
    r.briefs = await read(j, model(r.model), briefing(r), HELP, (s) => briefsFrom(s, r.medium, r.want, r.had))
  }
  /** One work, by a copy that lives for it. Whoever makes it is called the same on both sides. */
  async function doMake(j: Job): Promise<void> {
    const r = j.run as Of<'make'>, m = model(r.model), { look: _, ...g } = without(mind(r.id, 0))
    if (!bench) throw new Refused(409, 'real work cannot be done on this host')
    say(j, 'A copy makes it.', 1)
    const day = o.bench!.day(m.id, Math.ceil(SHARE * 100 * estimate(m, [MAKES], moneyOf(0, null), 0).about) / 100), took = await setAside(j, Math.round(day * 1e9))
    r.calls = (r.calls ?? 0) + MAKES.calls
    const task: Task = { ask: r.brief, look: { never: [] }, work: { files: [], result: [], make: { kind: r.medium, to: r.to, minutes: r.minutes, programs: r.programs, from: r.by } } }
    const call = bench.work({ name: 'Someone', genes: g, like: [r.by], task, model: m.id, free: !m.money, day, stop: j.stop.signal, paid: (usd) => took(Math.round(usd * 1e9)) }), settled: Promise<unknown> = call.then(() => {}, () => {}).finally(() => j.open.delete(settled))
    j.open.add(settled)
    try {
      const d = await call
      if (d.missed) throw new Refused(502, 'the copy did not wake for it; try again')
      r.made = d.made ?? null; r.took = d.took ?? 0; r.step.done = 1
    } catch (err) {
      j.stop.signal.throwIfAborted()
      if (err instanceof NoMoney) throw new Halt(err.message)
      throw err
    }
  }
  const making = (m: ModelEntry): Part[] => [{ m, jobs: 1, work: [MAKES] }]
  /** Somebody takes the tasks of a test. `more`: what they hold to besides. `seen`: where whoever watches can see it happen. */
  async function take(j: Job, who: { name: string | null; genes: Genes; /** its answers are as long as the task asks for */ free?: boolean; /** the creatures it has them from, null for a file; all that the run is about when left out */ like?: (number | null)[] }, tasks: Task[], more: string[] = [], seen?: Seen): Promise<Cell> {
    const { run: r } = j, m = model(r.model)
    // strong enough to be among what it is told in any case
    const having = (strength: number) => (more.length ? { ...who.genes, skills: [...more.map((x): Item => ({ text: x, strength, valence: 0 })), ...(who.genes.skills ?? [])] } : who.genes), genes = having(99)
    const real = tasks.some((x) => x.work), counts = new Map<number, string>(), none = new Map<number, string>(), kept = real ? KEPT_WORK : KEPT_SAID
    if (real && !bench) throw new Refused(409, 'real work cannot be tested on this host')
    const said = await each(tasks, real ? bench!.lanes(!m.money) : lanes(m), async (task, i) => {
      if (task.work) {
        const d = await does(j, m, { name: who.name, like: who.like ?? ('who' in r ? r.who.flatMap((w) => w.parents.map((p) => p.creature)) : r.of) }, having(1), task)
        r.step.done++
        if (d.counts !== null) counts.set(i, d.counts)
        if (d.none) none.set(i, d.none)
        if (seen) { seen.said[i] = d.said && upTo(d.said, kept); seen.scores[i] = d.said === null || d.none ? 0 : worth(task.look, d.counts!); seen.why[i] = d.said === null ? MISSED : d.none ?? whyOf(task.look, d.counts!) }
        save(j)
        return d.said
      }
      // it answered this one before it was stopped; an answer that was kept only in part is asked for again
      const before = r.kind === 'measure' ? seen?.said[i] : null
      if (before && !isShort(before)) { r.step.done++; return before }
      const q = sheet(who.name, genes, task, o.gone, who.free), a = await ask(j, m, q, ANSWER.most) || await ask(j, m, q, ANSWER.most)
      r.step.done++
      if (seen) { seen.said[i] = a ? upTo(a, KEPT_SAID) : null; seen.scores[i] = a ? worth(task.look, a) : 0; seen.why[i] = a ? whyOf(task.look, a) : NO_ANSWER }
      // of a long answer whose last line counts, the end is kept
      return a ? 'result' in task.look && a.length > 4000 ? `${clean(a.slice(0, 3000), 3000)}\n…\n${clean(a.slice(-900), 900)}` : upTo(a, WHOLE) : null
    })
    const empty = said.filter((x) => x === null).length
    if (empty > tasks.length * VOID) throw new Refused(502, `${real ? `the copies did not wake for ${empty} of ${tasks.length} tasks; try again` : `the model gave no answer to ${empty} of ${tasks.length} tasks; take another one`}`)
    const scores: Score = tasks.map((task, i) => (said[i] === null ? null : none.has(i) ? 0 : worth(task.look, counts.get(i) ?? said[i]!)))
    const why = tasks.map((task, i) => (said[i] === null ? real ? MISSED : NO_ANSWER : none.get(i) ?? whyOf(task.look, counts.get(i) ?? said[i]!)))
    const open = () => tasks.flatMap((task, i) => ('judge' in task.look && said[i] !== null && scores[i] === null ? [i] : []))
    const batch = real ? MARKS.done : MARKS.asked
    for (let n = 0; n < 2 && open().length; n++) {
      const parts = Array.from({ length: Math.ceil(open().length / batch) }, (_, k) => open().slice(k * batch, k * batch + batch)), judge = model(r.judge)
      await each(parts, lanes(judge), async (l) => { const p = await read(j, judge, judging(l.map((i) => ({ task: tasks[i]!, said: said[i]! }))), MARK, (s) => judged(s, l.length))
        l.forEach((i, k) => { scores[i] = p[k]!.score; why[i] = p[k]!.why; if (seen) { seen.scores[i] = scores[i]!; seen.why[i] = why[i]! } })
      })
    }
    if (scores.filter((x) => x === null).length > tasks.length * VOID) throw new Refused(502, 'the answers could not be marked; let another model read them')
    scores.forEach((x, i) => { if (x === null && said[i] !== null) why[i] = 'Nobody could mark this answer, so it does not count as right.' })
    save(j)
    return { ...pointsOf(scores), right: rightOf(scores), scores, why, said: said.map((x, i) => (x === null ? null : 'result' in tasks[i]!.look && x.length > KEPT_RESULT ? `${clean(x, KEPT_RESULT - 300)}\n…\n${clean(x.slice(-250), 250)}` : upTo(x, kept))) }
  }
  const say = (j: Job, words: string, total = 0) => { j.run.step = { done: 0, total, say: words }; save(j) }
  const size = (l: Test[], which: 'tasks' | 'more' = 'tasks') => l.reduce((n, t) => n + t[which].length, 0)

  /** Lets a run go on by itself; whoever asks sees in it how far it is. */
  function go(r: Run, fn: (j: Job) => Promise<void>): void {
    r.state = 'running'; delete r.why; cuts.delete(r.id)
    const j: Job = { run: r, stop: new AbortController(), dead: false, held: 0, open: new Set(), tokens: new Map() }
    live.set(r.id, j)
    save(j)
    void (async () => {
      try { await fn(j); r.state = 'done' } catch (err) {
        r.state = j.stop.signal.aborted || err instanceof Halt ? 'stopped' : 'failed'
        r.why = j.stop.signal.aborted ? 'You stopped it.' : plainReason(err)
        if (!j.stop.signal.aborted && !(err instanceof Refused)) console.error(`${r.kind} ${r.id} in the lab:`, (err as Error).message)
      }
      if (r.kind === 'measure' && r.state === 'stopped' && r.now) r.half = r.now
      if (r.kind === 'train' || r.kind === 'measure') delete r.now
      await Promise.all(j.open)
      for (const t of j.tokens.values()) for (const end of t.ends) try { end() } catch (err) { console.error('a token of the lab was not taken back; it ends by itself:', (err as Error).message) }
      live.delete(r.id)
      try { save(j) } catch (err) { console.error('what came of it in the lab could not be saved:', (err as Error).message) }
    })()
  }
  function begin(r: Run, minds: Genes[], fn: (j: Job) => Promise<void>): Run {
    minds.forEach((g, n) => keepMind(r.id, n, g))
    write(r)
    // the oldest go; those that run stay, and what waits for a word of the person
    for (const x of all().filter((x) => !waits(x) && !(x.kind === 'bench' && openLooks(x)) && x.state !== 'planned').slice(MAX_RUNS)) if (!live.has(x.id) && x.id !== r.id) drop(x.id)
    go(r, fn)
    return r
  }

  // ---- what is done
  /** What the same one had the last time, with the same tasks, model and judge. */
  function last(r: Of<'test'>, key: string, id: string): { cell: Cell; at: number } | null {
    for (const x of all()) if (x.kind === 'test' && x.id !== r.id && x.at <= r.at && x.model === r.model && x.judge === r.judge) {
      const c = x.cells[x.who.findIndex((w) => w.key === key)]?.[x.tests.findIndex((t) => t.id === id)]
      if (c) return { cell: c, at: x.at }
    }
    return null
  }
  async function doTest(j: Job): Promise<void> {
    const r = j.run as Of<'test'>, tests = r.tests.map((t) => test(t.id))
    say(j, 'They take the tests.', r.cells.reduce((n, row) => n + row.reduce((k, c, t) => k + (c ? 0 : tests[t]!.tasks.length), 0), 0))
    for (const [i, w] of r.who.entries()) for (const [k, t] of tests.entries()) if (!r.cells[i]![k]) {
      const c = await take(j, { name: w.name, genes: mind(r.id, i), like: w.parents.map((p) => p.creature) }, t.tasks), was = last(r, w.key, t.id), change = was && compare(was.cell.scores, c.scores)
      r.cells[i]![k] = { ...c, ...(change ? { change: { ...change, was: was.cell.points, at: was.at } } : {}) }
      save(j)
    }
  }
  // ---- benchmarks
  // A pack is kept as the text that came, and read again when it is needed: its checksum is of that text, and what was read
  // from it once must be what is read from it later. A pack that was removed stays, hidden, as long as the house lives: a
  // result names its tasks by the seed, and without the pack nobody could show them again.
  type Kept = { pack: Pack; sum: string; at: number; hidden: boolean; /** the site signed this file */ official: boolean }
  const MAX_PACKS = 40, packCache = new Map<string, Kept>()
  type Row = { id: string; at: number; sum: string; text: string; hidden: number; official: number }
  const keptOf = (r: Row): Kept => { const had = packCache.get(r.id); if (had && had.sum === r.sum) return { ...had, hidden: !!r.hidden, official: !!r.official }; const k = { pack: readPack(r.text).pack, sum: r.sum, at: r.at, hidden: !!r.hidden, official: !!r.official }; packCache.set(r.id, k); return k }
  const packs = (): Kept[] => (db.prepare('SELECT id, at, sum, text, hidden, official FROM packs ORDER BY at, rowid').all() as Row[]).map(keptOf)
  const packOf = (id: string): Kept | null => { const r = db.prepare('SELECT id, at, sum, text, hidden, official FROM packs WHERE id = ?').get(id) as Row | undefined; return r ? keptOf(r) : null }
  function addPack(text: unknown, official = false): Kept {
    if (typeof text !== 'string' || !text.trim()) throw new Refused(400, 'text must be the text of a pack file')
    let read: ReturnType<typeof readPack>
    try { read = readPack(text, BENCHES.map((b) => b.id)) } catch (err) { if (isBad(err)) throw new Refused(400, `This pack cannot be taken. ${err.message}`); throw err }
    const had = packOf(read.pack.id)
    // a benchmark never changes: the same name with other tasks would make two grades look like one
    if (had && had.sum !== read.sum) throw new Refused(409, `there is a pack ${read.pack.id} here already, and this file is not the same; a changed pack needs the next number in its id`)
    // the same file again: it is shown again, and it is official from the day the site's signature came with it
    if (had) { db.prepare('UPDATE packs SET hidden = 0, official = MAX(official, ?) WHERE id = ?').run(official ? 1 : 0, read.pack.id); return { ...had, hidden: false, official: had.official || official } }
    if (packs().filter((k) => !k.hidden).length >= MAX_PACKS) throw new Refused(409, `there are ${MAX_PACKS} packs here already; remove one first`)
    db.prepare('INSERT INTO packs (id, at, sum, text, official) VALUES (?, ?, ?, ?, ?)').run(read.pack.id, o.clock(), read.sum, text, official ? 1 : 0)
    return packOf(read.pack.id)!
  }
  /** A benchmark by its id: one of the app, or a pack that was brought here. */
  const benchFor = (id: unknown): { b: Bench; kept?: Kept } | null => { const b = BENCHES.find((x) => x.id === id); if (b) return { b }; const k = typeof id === 'string' ? packOf(id) : null; return k ? { b: benchOf(k.pack), kept: k } : null }
  const tasksFor = (id: string, seed: string): PartTasks[] => { if (BENCHES.some((x) => x.id === id)) return benchTasks(id, seed); const k = packOf(id); if (!k) throw new Error('no such benchmark'); return packTasks(k.pack, seed) }
  const benchTests = (id: string, seed: string): Test[] => tasksFor(id, seed).map(({ id, name, about, tasks }) => ({ id, name, about, tasks, more: [] }))
  /** Whose work stands first at a look: the sides are swapped between the two looks, so that a judge who likes the first place gives each one a turn. */
  const sideA = (p: Pair, look: 0 | 1): 'own' | 'alone' => (p.flip === (look === 0) ? 'alone' : 'own')
  const openLooks = (r: Of<'bench'>): number => (r.pairs ?? []).reduce((n, p) => n + p.looks.filter((x) => x === null).length, 0)
  /** The next pair for a person who judges: every first look before any second, each in an order of its own, so that the same
   *  two do not come twice in a row. The order is made from the seed, so it is the same whenever the page asks again. */
  function nextPair(r: Of<'bench'>): Shown2 | null {
    const pairs = r.pairs ?? [], left = openLooks(r), n = Number.parseInt(r.seed, 16)
    for (const look of [0, 1] as const) for (const k of dice((n ^ (look ? 0x5bd1e995 : 0x1b873593)) | 0).mixed(pairs.map((_, k) => k))) {
      const p = pairs[k]!
      if (p.looks[look] === null && p.own !== null && p.alone !== null) { const first = sideA(p, look); return { k, look, left, of: pairs.length * 2, part: p.part, ask: p.ask, good: p.good, a: first === 'own' ? p.own : p.alone, b: first === 'own' ? p.alone : p.own } }
    }
    return null
  }
  function judgePair(r: Of<'bench'>, c: { k?: unknown; look?: unknown; pick?: unknown }): void {
    if (r.judged?.by !== 'person' || !r.pairs?.length) throw new Refused(409, 'this run has no briefs for a person to judge')
    if (live.has(r.id) || r.state !== 'done') throw new Refused(409, 'the briefs are not all done yet; wait until the run has ended')
    const p = Number.isInteger(c.k) ? r.pairs[c.k as number] : undefined, look = c.look === 0 || c.look === 1 ? c.look : null
    if (!p || look === null) throw new Refused(400, 'k must name a pair of this run, and look must be 0 or 1')
    if (c.pick !== 'a' && c.pick !== 'b' && c.pick !== 'equal') throw new Refused(400, 'pick must be a, b or equal')
    // what was said stays: whoever could change it after seeing whose it was would not be judging blind
    if (p.looks[look] !== null) throw new Refused(409, 'this look was judged already, and what was said stays')
    if (look === 1 && p.looks[0] === null) throw new Refused(409, 'its first look comes first')
    p.looks[look] = c.pick === 'equal' ? 'equal' : (c.pick === 'a') === (sideA(p, look) === 'own') ? 'own' : 'alone'
    write(r)
  }
  /** One time after the other, for all of them and for the model alone: when it stops early, each has been asked equally often. */
  async function doBench(j: Job): Promise<void> {
    const r = j.run as Of<'bench'>, tests = benchTests(r.bench.id, r.seed), open = (l: (Cell | null)[][]) => l.reduce((n, row, k) => n + row.filter((c) => !c).length * tests[k]!.tasks.length, 0)
    say(j, 'They take the benchmark.', (r.bare ? open(r.bare) : 0) + r.cells.reduce((n, l) => n + open(l), 0))
    for (let t = 0; t < r.times; t++) for (const [k, x] of tests.entries()) {
      // nobody's genes: what the model says by itself, to the same tasks
      if (r.bare && !r.bare[k]![t]) { r.bare[k]![t] = await take(j, { name: null, genes: {} }, x.tasks); save(j) }
      for (const [i, w] of r.who.entries()) if (!r.cells[i]![k]![t]) { r.cells[i]![k]![t] = await take(j, { name: w.name, genes: mind(r.id, i), like: w.parents.map((p) => p.creature) }, x.tasks); save(j) }
    }
    // work that no rule marks: each does every brief once, and the model alone does it once for all of them
    const pairs = r.pairs ?? [], m = model(r.model)
    if (!pairs.length) return
    say(j, 'They do the briefs.', new Set(pairs.filter((p) => p.alone === null).map((p) => p.n)).size + pairs.filter((p) => p.own === null).length + (r.judged?.by === 'ai' ? pairs.length * 2 : 0))
    const made = async (q: Asked): Promise<string | null> => { const a = await ask(j, m, q, BRIEF.most) || await ask(j, m, q, BRIEF.most); r.step.done++; return a ? upTo(a, KEPT_BRIEF) : null }
    const briefs = [...new Map(pairs.map((p) => [p.n, p])).values()]
    await each(briefs.filter((b) => b.alone === null), lanes(m), async (b) => { const a = await made(briefSheet(null, {}, b, o.gone)); for (const p of pairs) if (p.n === b.n) p.alone = a; save(j) })
    await each(pairs.filter((p) => p.own === null), lanes(m), async (p) => { p.own = await made(briefSheet(r.who[p.who]!.name, mind(r.id, p.who), p, o.gone)); save(j) })
    // who handed in nothing has not done better: no judge is needed for that
    for (const p of pairs) if (p.own === null || p.alone === null) { const x: Chose = p.own === null && p.alone === null ? 'equal' : p.own === null ? 'alone' : 'own'; p.looks = [x, x] }
    if (r.judged?.by === 'ai') {
      const judge = model(r.judge), open = pairs.flatMap((p, k) => ([0, 1] as const).flatMap((look) => (p.looks[look] === null ? [{ p, k, look }] : [])))
      await each(open, lanes(judge), async ({ p, look }) => {
        const first = sideA(p, look), q = comparing(p, first === 'own' ? p.own! : p.alone!, first === 'own' ? p.alone! : p.own!)
        const said = compared(await ask(j, judge, q, MARK.most) || await ask(j, judge, q, MARK.most))
        r.step.done++
        // a judge that does not say which is treated as one that sees no difference
        p.looks[look] = said.pick === null || said.pick === 'equal' ? 'equal' : (said.pick === 'a') === (first === 'own') ? 'own' : 'alone'
        ;(p.why ??= [null, null])[look] = said.why
        save(j)
      })
    }
    save(j)
  }
  function graded(r: Of<'bench'>): Benchmark['grades'] {
    const of = (l: (Cell | null)[][]): { g: Graded; runs: Score[] } => {
      const marks = l.map((row) => row.flatMap((c) => (c ? [c.scores] : []))), whole = Math.min(...marks.map((x) => x.length)), runs = Array.from({ length: whole }, (_, t) => marks.flatMap((x) => x[t]!))
      return { g: { parts: marks.map(grade), all: grade(runs) }, runs }
    }
    const bare = r.bare ? of(r.bare) : null
    const who = r.cells.map(of)
    return { bare: bare?.g ?? null, who: who.map((x, i) => ({ ...x.g, change: bare ? against(bare.runs, x.runs) : null, adds: bare ? addsTo(bare.runs, x.runs) : null, briefs: preferred((r.pairs ?? []).filter((p) => p.who === i).map((p) => pickOf(p.looks[0], p.looks[1]))) })),
      between: who.length > 6 ? [] : who.flatMap((x, a) => who.slice(a + 1).flatMap((y, k) => { const change = between(x.runs, y.runs); return change ? [{ a, b: a + 1 + k, change }] : [] })) }
  }
  /** The newest benchmarks that somebody took to the end, one of each benchmark and model: for the file of their genes. A grade
   *  with another model does not take the place of one, as the two say different things. */
  function benchedFor(key: string): Benched[] {
    const found = new Map<string, Benched>()
    for (const r of all()) if (r.kind === 'bench' && r.state === 'done' && found.size < MAX_BENCHED && !found.has(`${r.bench.id} ${r.on?.id ?? r.with}`)) {
      const i = r.who.findIndex((x) => x.key === key), g = i < 0 ? null : graded(r), a = g?.who[i]!.all, plus = g?.who[i]!.adds
      if (g && a) found.set(`${r.bench.id} ${r.on?.id ?? r.with}`, { id: r.bench.id, name: r.bench.name, seed: r.seed, times: a.times, right: a.right, sometimes: a.sometimes, of: a.of, points: a.points, give: a.give, steady: a.steady, bare: g.bare?.all?.points ?? null, word: (r.method === 2 ? plus?.word : g.who[i]!.change?.word) ?? null, model: r.with, ...(r.who[i]!.mark ? { mark: r.who[i]!.mark } : {}), at: r.at, ...(r.ticket ? { ticket: r.ticket } : {}),
        ...(r.method === 2 ? { method: 2 as const, ...(r.on ? { on: r.on } : {}), ...(plus ? { adds: plus.adds, low: plus.low, high: plus.high } : {}), ...(r.via ? { via: r.via } : {}), ...(r.app ? { app: r.app } : {}) } : {}), ...(r.pack ? { pack: r.pack, ...(r.category ? { category: r.category } : {}) } : {}), ...(g.who[i]!.briefs && r.judged ? { judged: r.judged, chosen: g.who[i]!.briefs!.chosen, against: g.who[i]!.briefs!.against, briefs: g.who[i]!.briefs!.of } : {}) })
    }
    return [...found.values()]
  }
  const benchLeft = (r: Of<'bench'>, m: ModelEntry): Part[] => [...benchTests(r.bench.id, r.seed).flatMap((x, k) => {
    const left = (l: (Cell | null)[]) => l.filter((c) => !c).length, bare = r.bare ? left(r.bare[k]!) : 0
    return [...r.who.flatMap((_, i) => { const n = left(r.cells[i]![k]!); return n ? taking(m, m, mind(r.id, i), [x], n) : [] }), ...(bare ? taking(m, m, {}, [x], bare) : [])]
  }), ...briefsLeft(r, m)]
  /** The briefs that nobody has done yet, and the looks of a model that judges them. */
  const briefsLeft = (r: Of<'bench'>, m: ModelEntry): Part[] => {
    const pairs = r.pairs ?? [], made = new Set(pairs.filter((p) => p.alone === null).map((p) => p.n)).size + pairs.filter((p) => p.own === null).length, looks = r.judged?.by === 'ai' ? openLooks(r) : 0
    return [...(made ? [helping(m, made, 6000, BRIEF)] : []), ...(looks ? [helping(model(r.judge), looks, 16_000, MARK)] : [])]
  }

  const chosen = (r: Of<'train'>): string[] => r.lessons.filter((l) => !l.off).map((l) => l.id)
  const holds = (r: Of<'train'>, ids: string[]): string[] => r.lessons.filter((l) => ids.includes(l.id)).map((l) => l.text)
  const sameAs = (a: string[] | undefined, b: string[]) => a !== undefined && a.join() === b.join()
  /** How good it was with just the habits that are chosen now, if that was tried. */
  const measured = (r: Of<'train'>): Tried | undefined => { const now = chosen(r); return [...r.rounds, ...r.tries].findLast((c) => sameAs(c.with, now)) }
  /** It is over, somebody can still get what was learned, and nobody has said yet whether they do. */
  const waits = (r: Run): boolean => r.kind === 'train' && !live.has(r.id) && r.lessons.length > 0 && !r.kept && r.thrown === undefined && !r.apart && lifeNow(r.of[0]!)?.lifeId === r.who[0]!.parents[0]!.lifeId
  /** Tasks that whoever watches can see being done. */
  function seen(j: Job, doing: Doing, tasks: Task[] = [], habits: string[] = []): Now {
    const r = j.run as Of<'train'>, none = () => tasks.map(() => null)
    return r.now = { doing, round: r.rounds.length, habits, asked: tasks.map((x) => x.ask), scores: none(), said: none(), why: none() }
  }
  /** The tasks that count, with the habits that are chosen now. */
  async function again(j: Job, t: Test): Promise<Tried> {
    const r = j.run as Of<'train'>, ids = chosen(r)
    say(j, 'It takes the same tasks with just these habits.', t.tasks.length)
    const c = { ...await take(j, { name: r.who[0]!.name, genes: mind(r.id, 0) }, t.tasks, holds(r, ids), seen(j, 'retest', t.tasks)), with: ids }
    r.tries.push(c)
    save(j)
    return c
  }
  async function doTrain(j: Job): Promise<void> {
    const r = j.run as Of<'train'>, t = test(r.tests[0]!.id), who = { name: r.who[0]!.name, genes: mind(r.id, 0) }
    if (!r.rounds.length) { say(j, 'How it is before it practises.', t.tasks.length); r.rounds.push({ ...await take(j, who, t.tasks, [], seen(j, 'before', t.tasks)), with: [], note: null }); save(j) }
    let at: Tried = measured(r) ?? await again(j, t)
    while (r.left > 0 && rightOf(at.scores) < r.goal) {
      // it practises with other tasks than those that count: else it would only learn these ten by heart
      say(j, 'It practises.', t.more.length + t.tasks.length)
      const ids = chosen(r), has = holds(r, ids), known = r.lessons.map((l) => l.text)
      const tried = await take(j, who, t.more, has, seen(j, 'practice', t.more)), weak = t.more.flatMap((task, i) => (tried.scores[i] !== null && tried.scores[i]! < 1 ? [{ task, said: tried.said[i]!, score: tried.scores[i]! }] : []))
      seen(j, 'habits')
      const got = weak.length ? await read(j, model(r.trainer), teaching(t, weak, known, r.jobs), HELP, (s) => taught(s, known)) : { lessons: [], note: null }
      if (!got.lessons.length) { r.left = 0; r.step.say = weak.length ? 'Its trainer had nothing new to say.' : 'It made no mistake in practice.'; return }
      const c: Cell = await take(j, who, t.tasks, [...has, ...got.lessons], seen(j, 'test', t.tasks, got.lessons)), up = rightOf(c.scores) - rightOf(at.scores)
      const fresh = got.lessons.map((x, i): Lesson => ({ id: `l${r.lessons.length + i + 1}`, text: x, round: r.rounds.length, up }))
      r.lessons.push(...fresh)
      at = { ...c, with: [...ids, ...fresh.map((l) => l.id)] }
      r.rounds.push({ ...at, note: got.note })
      r.left--
      save(j)
    }
  }
  async function doRetest(j: Job): Promise<void> {
    const r = j.run as Of<'train'>
    await again(j, test(r.tests[0]!.id))
    delete r.doing
  }
  const hadIn = (t: Test, l: Task[]) => [...t.tasks, ...t.more, ...l].map((x) => x.ask)
  async function doFresh(j: Job): Promise<void> {
    const r = j.run as Of<'train'>, t = test(r.tests[0]!.id), f = r.fresh!, who = { name: r.who[0]!.name, genes: mind(r.id, 0) }
    for (let n = 0; f.tasks.length < FRESH; n++) {
      if (n === WRITES) throw new Refused(502, `the model wrote only ${f.tasks.length} new tasks that can be used, and ${FRESH} are needed; let it go on, or begin anew with another trainer`)
      say(j, 'New tasks are written, which nobody has seen.')
      seen(j, 'writing')
      const had = hadIn(t, f.tasks)
      f.tasks.push(...(await read(j, model(r.trainer), alike(t, AT_ONCE, had), WRITE, (s) => addedTasks(s, had))).slice(0, FRESH - f.tasks.length))
      save(j)
    }
    say(j, `It takes ${FRESH} new tasks, without the habits and with them.`, FRESH * (f.before ? 1 : 2))
    if (!f.before) { f.before = await take(j, who, f.tasks, [], seen(j, 'fresh-before', f.tasks)); save(j) }
    f.after = await take(j, who, f.tasks, holds(r, f.with), seen(j, 'fresh-after', f.tasks))
    f.change = compare(f.before.scores, f.after.scores)
    delete r.doing
  }
  async function doCheck(j: Job): Promise<void> {
    const r = j.run as Of<'check'>, creature = r.of[0]!, env = o.envFor(creature)
    if (!env) throw new Refused(404, 'no such creature')
    say(j, 'Its genes and its last seven days are read.')
    const v = await o.inTurn(creature, () => getGenes(env, env.owner ?? resolveOwner(env.dataDir), {}))
    r.found = await read(j, model(r.model), checking(v, o.clock()), HELP, checked)
  }
  async function doTry(j: Job): Promise<void> {
    const r = j.run as Of<'check'>, tests = r.tests.map((t) => test(t.id)), who = { name: r.who[0]!.name, genes: mind(r.id, 0) }, m = model(r.model)
    say(j, 'The copy takes the same tests, before and after.', size(tests.filter((t) => !r.before[t.id])) + size(tests))
    for (const f of r.found!) if (r.chosen.includes(f.id) && !r.decided[f.id]) {
      const said = line((await ask(j, m, sheet(who.name, who.genes, deciding(f.question), o.gone), ANSWER.most)).split('\n').find((x) => x.trim()), 300)
      if (!said) throw new Refused(502, 'the copy came to no decision; try again, or take another model')
      r.decided[f.id] = said
    }
    for (const t of tests) if (!r.before[t.id]) { r.before[t.id] = await take(j, who, t.tasks); save(j) }
    for (const t of tests) if (!r.after[t.id]) { r.after[t.id] = await take(j, who, t.tasks, added(r).filter((a) => a.kind === 'belief').map((a) => a.text)); save(j) }
    r.change = compare(tests.flatMap((t) => r.before[t.id]!.scores), tests.flatMap((t) => r.after[t.id]!.scores))
  }
  /** What a check-up or a training leaves in it, when you say so. */
  const added = (r: Of<'check'> | Of<'train'>): { kind: 'skill' | 'question' | 'belief'; text: string }[] => (r.kind === 'train' ? r.lessons.filter((l) => !l.off).map((l) => ({ kind: 'skill' as const, text: l.text }))
    : r.found!.filter((f) => r.chosen.includes(f.id) && r.decided[f.id]).flatMap((f) => [{ kind: 'question' as const, text: f.question }, { kind: 'belief' as const, text: r.decided[f.id]! }]))

  const ranked = (r: Of<'breed'>) => r.kids.filter((k) => k.points !== null).sort((a, b) => b.points! - a.points! || b.n - a.n)
  async function doBreed(j: Job): Promise<void> {
    const r = j.run as Of<'breed'>, tests = r.tests.map((t) => test(t.id)), m = r.helper === null ? null : model(r.helper)
    const missing = () => r.kids.reduce((n, k) => n + k.cells.reduce((x, c, t) => x + (c ? 0 : tests[t]!.tasks.length), 0), 0)
    const fill = async () => { for (const k of r.kids) {
      for (const [i, t] of tests.entries()) if (!k.cells[i]) { k.cells[i] = await take(j, { name: k.name, genes: mind(r.id, k.n) }, t.tasks); save(j) }
      if (k.points === null) { Object.assign(k, pointsOf(k.cells.flatMap((c) => c!.scores))); save(j) }
    } }
    const look = async () => { for (let k = ranked(r)[0]!; k.points! >= r.want; k = ranked(r)[0]!) {
      if (k.again?.every(Boolean)) { r.won = k.n; return }
      k.again ??= tests.map(() => null)
      say(j, `${k.round ? `No. ${k.n}` : k.name ?? 'A parent'} reached the goal. It takes other tasks of the same kind, to be sure.`, size(tests, 'more'))
      for (const [i, t] of tests.entries()) if (!k.again[i]) { k.again[i] = await take(j, { name: k.name, genes: mind(r.id, k.n) }, t.more); save(j) }
      Object.assign(k, pointsOf([...k.cells, ...k.again].flatMap((c) => c!.scores)))
      save(j)
    } }
    if (missing()) { say(j, r.kids.at(-1)!.round ? 'The children take the tests.' : 'The parents take the tests.', missing()); await fill() }
    await look()
    while (r.won === null && r.left > 0) {
      const [a, b] = ranked(r) as [Kid, Kid], round = r.kids.at(-1)!.round + 1, from = r.kids.length
      say(j, 'Two of them have children.')
      const thoughts = m ? await read(j, m, inventing(r.goal, r.children, r.kids.flatMap((k) => k.thought ?? [])), HELP, (s) => { const l = invented(s, r.children); if (!l.length) throw new Refused(502, 'the model had no new thought; take another one, or breed without'); return l }) : []
      const side = (k: Kid): Side => ({ name: k.name ?? '', genes: mind(r.id, k.n), parent: r.who[0]!.parents[0]!, generation: 1 }), x = side(a), y = side(b), clashes = clashesOf(x.genes, y.genes)
      if (j.dead) return
      const kids = Array.from({ length: r.children }, (_, i): Kid => {
        const genes = bear(x, y, clashes, rnd, o.gone), thought = thoughts[i]
        keepMind(r.id, from + i, thought ? { ...genes, beliefs: [{ text: thought, strength: 0.8, valence: 0 }, ...(genes.beliefs ?? [])] } : genes)
        return { n: from + i, round, name: null, from: [a.n, b.n], ...(thought ? { thought } : {}), cells: tests.map(() => null), points: null, give: null }
      })
      r.kids.push(...kids); r.left--
      say(j, 'The children take the tests.', missing())
      await fill(); await look()
    }
  }
  async function doWrite(j: Job): Promise<void> {
    const r = j.run as Of<'write'>
    if (!r.exam) { say(j, 'The tasks are written.'); r.test = addTest(await read(j, model(r.model), writing(r.wish), WRITE, written), r.wish).id; return }
    let easy = r.after ? test(r.after).more : []
    for (let n = 0; ; n++) {
      say(j, easy.length ? 'Harder tasks are written.' : 'The tasks are written.')
      const t = await exam(j, r, easy.map((x) => x.ask))
      say(j, 'The model alone tries the tasks for practice.', t.more.length)
      const alone = await take(j, { name: null, genes: {}, like: [null], free: true }, t.more)
      if (rightOf(alone.scores) < EASY * t.more.length || n >= HARDER) { r.tried = { right: rightOf(alone.scores), of: t.more.length }; r.test = addTest({ ...t, exam: true, free: true }, r.wish).id; return }
      easy = t.more
    }
  }
  async function exam(j: Job, r: Of<'write'>, easy: string[]): Promise<Pick<Test, 'name' | 'about' | 'tasks' | 'more'>> {
    const t = await read(j, model(r.model), writing(r.wish, easy, true), WRITE, (s) => written(s, easy))
    const had = [...easy, ...t.tasks.map((x) => x.ask), ...t.more.map((x) => x.ask)], more = await read(j, model(r.model), alike({ name: t.name, about: t.about, more: t.tasks }, EXAM_MORE, had, true), WRITE, (s) => { const l = addedTasks(s, had); if (l.length < EXAM_MORE / 2) throw new Refused(502, 'the model wrote too few tasks that can be used; try again'); return l })
    return { ...t, tasks: [...t.tasks, ...more.slice(0, EXAM_MORE)] }
  }
  /** What the model alone did with these very tasks before, marked by the same judge. */
  const aloneOf = (r: Pick<Of<'measure'>, 'id' | 'tests' | 'model' | 'judge'>): Cell | null => { for (const x of all()) if (x.kind === 'measure' && x.id !== r.id && x.alone && x.tests[0]!.id === r.tests[0]!.id && x.model === r.model && x.judge === r.judge) return x.alone; return null }
  async function doMeasure(j: Job): Promise<void> {
    const r = j.run as Of<'measure'>, t = test(r.tests[0]!.id), who = { name: r.who[0]!.name, genes: mind(r.id, 0), like: [null], free: t.free === true }
    if (!r.again) r.alone ??= aloneOf(r)
    const left = r.half ?? r.now
    delete r.half
    for (const [doing, tasks, words] of [['own', t.tasks, 'The draft does the tasks that count.'], ['alone', t.tasks, 'The model alone does the same tasks.'], ['practice', t.more, 'The draft does other tasks, for practice.']] as const) {
      if (r[doing] || !tasks.length || (r.again && doing === 'practice')) continue
      say(j, words, tasks.length)
      const none = () => tasks.map(() => null)
      r.now = left?.doing === doing ? left : { doing, asked: tasks.map((x) => x.ask), scores: none(), said: none(), why: none() }
      r[doing] = await take(j, doing === 'alone' ? { name: null, genes: {}, like: [null], free: t.free === true } : who, tasks, [], r.now)
      save(j)
    }
  }
  /** A test, or an exam, which the model alone tries before it counts. */
  const composing = (m: ModelEntry, wish: string, asExam: boolean): Part[] => [helping(m, asExam ? 2 : 1, bytesOf(writing(wish)), WRITE), ...(asExam ? [helping(m, PER_TEST, 2000, ANSWER)] : [])]
  const measuring = (m: ModelEntry, j: ModelEntry, g: Genes, t: Test, r: Pick<Of<'measure'>, 'own' | 'alone' | 'practice' | 'again'>): Part[] => [...(r.own ? [] : taking(m, j, g, [t], 1)), ...(r.alone ? [] : taking(m, j, {}, [t], 1)), ...(r.practice || r.again ? [] : taking(m, j, g, [t], 1, ['more']))]
  async function doPlan(j: Job, who: { w: Whom; m: Mind; proof?: Proof }[]): Promise<void> {
    const r = j.run as Of<'plan'>, tests = [...TESTS, ...own().filter((t) => !t.exam)].slice(0, 40)
    say(j, 'The genes of all are compared.')
    const p = await read(j, model(r.model), planning(r.goal, who.map((x, i) => ({ n: i + 1, genes: without(x.m.genes), ...(x.proof ? { proof: x.proof } : {}) })), tests), HELP, (s) => planned(s, who.length, tests.length)), a = who[p.a - 1]!, b = who[p.b - 1]!
    r.plan = { a: a.w, b: b.w, names: [a.m.name ?? 'Unnamed', b.m.name ?? 'Unnamed'], why: p.why, tests: p.tests.map((n) => tests[n - 1]!.id), wishes: p.wishes }
  }
  /** Everybody who could be a parent: those who live, those whose life is over, and the files that were brought. */
  async function everyone(): Promise<{ w: Whom; m: Mind }[]> {
    const lives = o.ids().flatMap((creature) => { const env = o.envFor(creature); return env?.life ? readLives(env.life.keeperData).filter((l) => !l.copyOf && (l.diedAt === null || (l.archivePath && !l.lost))).map((l) => ({ at: l.diedAt ?? Infinity, w: (l.diedAt === null ? { creature } : { creature, life: l.lifeId }) as Whom })) : [] })
    const out: { w: Whom; m: Mind }[] = [], none = mindless(lives.map((l) => l.w)).map((n) => n.v)
    for (const w of [...lives.sort((a, b) => b.at - a.at).map((l) => l.w).filter((w) => !none.includes(w)), ...listGenomes(o.keeperData).map((g): Whom => ({ genome: g.id }))]) {
      if (out.length >= MAX_TAKERS) break
      try { out.push({ w, m: await whom(w) }) } catch (err) { if (!(err instanceof Refused)) console.error('somebody was left out of a plan for the lab:', (err as Error).message) }
    }
    return out
  }

  // ---- what is asked for
  /** Whoever of these has not woken once. A version, or a life that is over, has a mind of its own. */
  const mindless = (l: unknown[]) => l.flatMap((v): (Lacking & { v: unknown })[] => {
    if (!isObj(v) || typeof v.creature !== 'number' || v.version !== undefined || v.life !== undefined) return []
    const life = lifeNow(v.creature)
    return life && noMind(o.envFor(v.creature)!.dataDir) ? [{ creature: v.creature, name: life.name, v }] : []
  })
  async function start(c: Record<string, unknown>): Promise<Result> {
    const l = c.kind === 'test' || c.kind === 'bench' ? c.who : c.kind === 'breed' ? [c.a, c.b] : [c.who], none = mindless(Array.isArray(l) ? l : [])
    if (!none.length) return startWith(c)
    const named = none.map(({ creature, name }) => ({ creature, name })), rest = (l as unknown[]).filter((v) => !none.some((n) => n.v === v)), others = (c.kind === 'test' || c.kind === 'bench') && rest.length > 0
    if (!others || c.leaveOut !== true) throw new NoMind(named, others)
    return { ...await startWith({ ...c, who: rest }), leftOut: named }
  }
  async function startWith(c: Record<string, unknown>): Promise<Result> {
    const kind = c.kind as Run['kind']
    if (typeof kind !== 'string' || !Object.hasOwn(KINDS, kind)) throw new Refused(400, `kind must be one of: ${Object.keys(KINDS).join(', ')}`)
    only(c, ['kind', 'model', 'most', 'start', ...KINDS[kind]])
    const m = model(c.model), judge = c.judge === undefined ? m : model(c.judge), cap = dollars(c.most)
    const base = (of: number[]): Base => ({ id: newId(), at: o.clock(), state: 'running', model: m.id, judge: judge.id, spent: 0, most: cap, step: { done: 0, total: 0, say: '' }, of: [...new Set(of)] })
    const answer = async (parts: Part[], make: () => Run, least = parts): Promise<Result> => { const x = await may(parts, cap, c.start, false, least); return { ok: true, estimate: x.e, ...(x.go ? { trial: { run: view(make()) } } : {}) } }
    switch (kind) {
      case 'test': {
        const tests = testsOf(c.tests, 20)
        if (!Array.isArray(c.who) || !c.who.length || c.who.length > MAX_TAKERS) throw new Refused(400, `who must name 1 to ${MAX_TAKERS} of them`)
        const who: Mind[] = []
        for (const v of c.who) who.push(await whom(v))
        if (new Set(who.map((w) => w.key)).size < who.length) throw new Refused(400, 'who names the same one twice')
        return answer(who.flatMap((w) => taking(m, judge, w.genes, tests, 1)), () => begin({ ...base(who.flatMap((w) => w.of)), kind, tests: named(tests), who: who.map((w) => taker(w, m)), cells: who.map(() => tests.map(() => null)) }, who.map((w) => w.genes), doTest))
      }
      case 'train': {
        const t = fit(test(c.test))
        practised([t], 'practice')
        const w = await practising(c.who, c.apart), trainer = c.trainer === undefined ? m : model(c.trainer), goal = c.goal === undefined ? Math.ceil(t.tasks.length * 0.9) : mustBe(c.goal, 1, t.tasks.length, 'goal'), rounds = c.rounds === undefined ? 5 : mustBe(c.rounds, 1, 20, 'rounds')
        const parts = training(m, judge, trainer, w.genes, t, rounds, true), one = training(m, judge, trainer, w.genes, t, 1, true), when = whenOf(c.when), proof = w.apart ? null : proofOf(c.jobs, w.of[0]!), r: Of<'train'> = { ...base(w.of), kind, tests: named([t]), who: [taker(w)], trainer: trainer.id, ...(w.apart ? { apart: true as const } : {}), goal, left: rounds, asked: t.tasks.map((x) => x.ask), ...(proof ? { jobs: proof } : {}), rounds: [], lessons: [], tries: [], fresh: null }
        if (when === null) return answer(parts, () => begin(r, [w.genes], doTrain), one)
        const x = await may(parts, cap, c.start, true, one)
        if (!x.go) return { ok: true, estimate: x.e }
        if (plans.size >= MAX_PLANNED) throw new Refused(409, `${MAX_PLANNED} are planned already; take one back first`)
        Object.assign(r, { state: 'planned', when, step: { done: 0, total: 0, say: 'It is planned.' } })
        keepMind(r.id, 0, w.genes)
        write(r)
        return { ok: true, estimate: x.e, trial: { run: view(r) } }
      }
      case 'check': {
        const w = await living(c.who)
        return answer([helping(m, 1, 12_000 + Math.min(40_000, Buffer.byteLength(JSON.stringify(w.genes))))], () => begin({ ...base(w.of), kind, who: [taker(w)], found: null, tests: [], chosen: [], decided: {}, before: {}, after: {}, change: null }, [w.genes], doCheck))
      }
      case 'breed': {
        const goal = text(c.goal, 'goal'), tests = testsOf(c.tests, 6)
        practised(tests, 'breeding')
        const a = await whom(c.a), b = await whom(c.b)
        if (a.key === b.key) throw new Refused(409, 'these are the same creature at the same time; take another one, or an older version of it')
        const want = c.want === undefined ? 90 : mustBe(c.want, 1, 100, 'want'), children = c.children === undefined ? 5 : mustBe(c.children, 2, 12, 'children'), rounds = c.rounds === undefined ? 1 : mustBe(c.rounds, 1, 20, 'rounds')
        // null: no new thoughts, only what the two have
        const helper = c.helper === null ? null : c.helper === undefined ? m : model(c.helper), names = [a.name, b.name], genes = [a, b].map((x) => nameless(x.genes, names))
        const kid = (n: number, x: Mind): Kid => ({ n, round: 0, name: x.name, from: null, cells: tests.map(() => null), points: null, give: null })
        return answer(breeding(m, judge, helper, genes[0]!, tests, 2, children, rounds), () => begin({ ...base([...a.of, ...b.of]), kind, goal, want, tests: named(tests), children, left: rounds, helper: helper?.id ?? null, who: [taker(a), taker(b)], kids: [kid(0, a), kid(1, b)], won: null }, genes, doBreed))
      }
      case 'bench': {
        const found = benchFor(c.bench), b = found?.b, kept = found?.kept
        if (!b || kept?.hidden) throw new Refused(c.bench === undefined ? 400 : 404, `bench must be one of: ${[...BENCHES.map((x) => x.id), ...packs().filter((k) => !k.hidden).map((k) => k.pack.id)].join(', ')}`)
        if (!Array.isArray(c.who) || !c.who.length || c.who.length > MAX_TAKERS) throw new Refused(400, `who must name 1 to ${MAX_TAKERS} of them`)
        const times = c.times === undefined ? 3 : mustBe(c.times, 1, 5, 'times'), bare = c.bare ?? true
        if (typeof bare !== 'boolean') throw new Refused(400, 'bare must be true or false')
        // a seed is named to take the very tasks again that somebody else took; without one they are new
        if (c.seed !== undefined && (typeof c.seed !== 'string' || !SEED.test(c.seed))) throw new Refused(400, 'seed must be eight figures from 0 to f')
        // a ticket is of the site where agents are shared, which chose this seed: it goes along with the result
        if (c.ticket !== undefined && (typeof c.ticket !== 'string' || !TICKET.test(c.ticket) || c.seed === undefined)) throw new Refused(400, 'ticket must be a ticket of the site, with the seed it names')
        const seed = c.seed ?? randomBytes(4).toString('hex'), tests = benchTests(b.id, seed), who: Mind[] = [], briefs = kept ? packBriefs(kept.pack, seed) : []
        if (briefs.length && !bare) throw new Refused(400, 'this benchmark has briefs, which are judged against what the model alone makes: bare cannot be false')
        if (!(c.judged === undefined || c.judged === 'person' || c.judged === 'ai')) throw new Refused(400, 'judged must be person or ai')
        const by = c.judged === 'ai' ? 'ai' as const : 'person' as const
        // nothing of a benchmark is read by an AI, but briefs when the person asks for that
        if (c.judge !== undefined && by !== 'ai') throw new Refused(400, 'unexpected fields: judge')
        if (by === 'ai' && !briefs.length) throw new Refused(400, 'this benchmark has no briefs, so there is nothing for a model to judge')
        for (const v of c.who) who.push(await whom(v))
        if (new Set(who.map((w) => w.key)).size < who.length) throw new Refused(400, 'who names the same one twice')
        const row = () => tests.map(() => Array.from({ length: times }, () => null))
        const flips = dice((Number.parseInt(seed, 16) ^ 0x2545f491) | 0), pairs = briefs.flatMap((x, n): Pair[] => who.map((_, i) => ({ part: x.part, n, who: i, ask: x.ask, good: x.good, ...(x.notes ? { notes: x.notes } : {}), own: null, alone: null, flip: flips.upTo(0, 1) === 1, looks: [null, null] })))
        const extra = briefs.length ? [helping(m, briefs.length * (who.length + 1), 6000, BRIEF), ...(by === 'ai' ? [helping(judge, pairs.length * 2, 16_000, MARK)] : [])] : []
        return answer([...who.flatMap((w) => taking(m, m, w.genes, tests, times)), ...(bare ? taking(m, m, {}, tests, times) : []), ...extra], () => begin({ ...base(who.flatMap((w) => w.of)), kind, bench: { id: b.id, name: b.name }, ...(kept ? { pack: kept.sum, category: kept.pack.category } : {}), ...(pairs.length ? { pairs, judged: by === 'ai' ? { by, model: clean(`${judge.provider}/${judge.modelId}`, 80).replace(/\s+/g, ' ') || judge.id } : { by } } : {}), seed, ...(c.ticket ? { ticket: c.ticket as string } : {}), times, parts: named(tests), with: clean(`${m.provider}/${m.modelId}`, 80).replace(/\s+/g, ' ') || m.id, who: who.map((w) => taker(w, m)), bare: bare ? row() : null, cells: who.map(row), method: 2, on: { id: clean(m.modelId, 80).replace(/\s+/g, ' ') || m.id, provider: m.provider }, via: onPlan(m) || m.provider === 'chatgpt' ? 'plan' : m.provider === 'local' ? 'local' : 'key', ...(APP ? { app: APP } : {}) }, who.map((w) => w.genes), doBench))
      }
      case 'measure': {
        if (c.again !== undefined && c.again !== true) throw new Refused(400, 'again must be true or left out')
        const again = c.again === true ? { again: true as const } : {}, t = fit(test(c.test)), w = await whom(c.who), tests = named([t]), alone = c.again ? null : aloneOf({ id: '', tests, model: m.id, judge: judge.id })
        return answer(measuring(m, judge, w.genes, t, { own: null, alone, practice: null, ...again }), () => begin({ ...base(w.of), kind, tests, who: [taker(w, m)], asked: t.tasks.map((x) => x.ask), practised: t.more.map((x) => x.ask), own: null, alone, practice: null, ...again }, [w.genes], doMeasure))
      }
      case 'write': {
        const wish = text(c.wish, 'wish')
        if (c.exam !== undefined && c.exam !== true) throw new Refused(400, 'exam must be true or left out')
        if (c.after !== undefined && !(c.exam && test(c.after).exam)) throw new Refused(400, 'after names an exam that was too easy')
        return answer(composing(m, wish, !!c.exam), () => begin({ ...base([]), kind, wish, test: null, ...(c.exam ? { exam: true as const } : {}), ...(c.after ? { after: c.after as string } : {}) }, [], doWrite))
      }
      case 'briefs': {
        const { medium, minutes } = mediumOf(c), wish = text(c.wish, 'wish'), want = mustBe(c.want, 1, 15, 'want'), had = Array.isArray(c.had) ? c.had.filter((x): x is string => typeof x === 'string').slice(-60) : []
        return answer([helping(m, 1, 5000)], () => begin({ ...base([]), kind, wish, medium, minutes, want, had, programs: programsOf(c), briefs: null }, [], doBriefs))
      }
      case 'make': {
        // who null: the model alone
        const { medium, minutes } = mediumOf(c), w = c.who === null ? null : await whom(c.who), by = mustBe(c.by, 1, Number.MAX_SAFE_INTEGER, 'by'), brief = text(c.brief, 'brief')
        if (!bench) throw new Refused(409, 'real work cannot be done on this host')
        if (typeof c.to !== 'string' || !ID.test(c.to)) throw new Refused(400, 'to must name a file')
        return answer(making(m), () => begin({ ...base(w?.of ?? []), kind, who: w ? [taker(w, m)] : [], by, medium, brief, minutes, programs: programsOf(c), to: c.to as string }, [w?.genes ?? {}], doMake))
      }
      default: {
        const goal = text(c.goal, 'goal'), who = (await everyone()).map((x) => { const p = 'creature' in x.w && x.w.life === undefined ? proofOf(c.jobs, x.w.creature) : null; return { ...x, ...(p ? { proof: p } : {}) } })
        if (who.length < 2) throw new Refused(409, 'it takes two to breed; wake somebody else first, or bring a .genome file')
        return answer([helping(m, 1, 6000 + who.length * 2500)], () => begin({ ...base(who.flatMap((x) => x.m.of)), kind: 'plan', goal, plan: null }, [], (j) => doPlan(j, who)))
      }
    }
  }
  const programsOf = (c: Record<string, unknown>) => (Array.isArray(c.programs) ? c.programs.map(programFolder) : [])
  const mediumOf = (c: Record<string, unknown>) => { if (c.medium !== 'film' && c.medium !== 'picture' && c.medium !== 'sound') throw new Refused(400, 'medium must be film, picture or sound'); return { medium: c.medium as WorkKind, minutes: mustBe(c.minutes, 1, 60, 'minutes') } }
  /** How the jobs of one went, in what the web app sent along by the numbers of the creatures. */
  const proofOf = (v: unknown, creature: number): Proof | null => (isObj(v) && Object.hasOwn(v, creature) ? proofFrom(v[creature]) : null)
  /** When a practice begins; null: now. The evening is that of this house, as for a job. */
  function whenOf(v: unknown): number | null {
    const now = o.clock()
    if (v === undefined || v === null || v === 'now') return null
    if (v === 'tonight') { const z = o.models ? readDesk(o.models.dir).timeZone : 'UTC', at = tonight(now, isZone(z) ? z : 'UTC'); return at > now ? at : null }
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v > now + AHEAD) throw new Refused(400, 'when must be now, tonight, or a time within 30 days')
    return v > now ? v : null
  }
  const training = (m: ModelEntry, j: ModelEntry, t: ModelEntry, g: Genes, x: Test, rounds: number, first: boolean) => [...(first ? taking(m, j, g, [x], 1) : []), ...taking(m, j, g, [x], rounds, ['more', 'tasks']), helping(t, rounds, 6000)]
  const breeding = (m: ModelEntry, j: ModelEntry, h: ModelEntry | null, g: Genes, tests: Test[], open: number, children: number, rounds: number) => [...taking(m, j, g, tests, open + children * rounds), ...taking(m, j, g, tests, 1, ['more']), ...(h && rounds ? [helping(h, rounds, 3000)] : [])]
  /** Who is trained or looked after: somebody who lives here, as they are now. */
  async function living(v: unknown): Promise<Mind> {
    if (!isObj(v) || typeof v.creature !== 'number' || Object.keys(v).length > 1) throw new Refused(400, 'who must name a creature that lives here')
    return whom(v)
  }
  /** Who practises: somebody who lives here, or, apart from anyone living, a version, a life that is over or a file. */
  async function practising(v: unknown, apart: unknown): Promise<Mind & { apart: boolean }> {
    if (apart !== undefined && typeof apart !== 'boolean') throw new Refused(400, 'apart must be true or false')
    const later = isObj(v) && (v.genome !== undefined || v.life !== undefined || v.version !== undefined)
    if (apart === false && later) throw new Refused(400, 'a version, a life that is over and a file can only practise apart')
    return later || apart ? { ...await whom(v), apart: true } : { ...await living(v), apart: false }
  }
  /** what is being put into the real one just now */
  const keeping = new Set<string>()
  const idle = (r: Run) => { if (live.has(r.id)) throw new Refused(409, 'it is still running; wait, or stop it'); if (keeping.has(r.id)) throw new Refused(409, 'this is being put into the real one just now') }
  /** Nothing else began or changed with it while the money was counted. */
  const still = (r: Run) => { idle(r); if (JSON.stringify(run(r.id)) !== JSON.stringify(r)) throw new Refused(409, 'something changed in it meanwhile; try again') }
  const notKept = (r: { kept?: string; thrown?: number }) => { if (r.thrown !== undefined) throw new Refused(409, 'you threw this away; begin anew'); if (r.kept) throw new Refused(409, 'this is in it already; begin anew from how it is now') }

  async function goOn(r: Run, c: Record<string, unknown>, parts: Part[], fn: (j: Job) => Promise<void>, before = () => {}, least = parts): Promise<Result> {
    const cap = c.most === undefined ? r.most : dollars(c.most)
    const x = await may(parts, cap === null ? null : Math.max(0, Math.round((cap - r.spent) * 1e6) / 1e6), c.start, false, least)
    if (x.go) { still(r); before(); r.most = cap; go(r, fn) }
    return { ok: true, estimate: x.e, ...(x.go ? { trial: { run: view(r) } } : {}) }
  }
  const trained = (r: Run): Of<'train'> => {
    if (r.kind !== 'train') throw new Refused(409, 'only what was learned in training can be tried like this')
    idle(r); notKept(r)
    if (!chosen(r).length) throw new Refused(409, r.lessons.length ? 'choose at least one habit' : 'it has learned nothing yet')
    return r
  }
  /** The same tasks once more, with just the habits that are chosen now. */
  async function retest(x: Run, c: Record<string, unknown>): Promise<Result> {
    const r = trained(x)
    if (measured(r)) throw new Refused(409, 'it was tried with just these habits already')
    return goOn(r, c, taking(model(r.model), model(r.judge), mind(r.id, 0), [test(r.tests[0]!.id)], 1), doRetest, () => { r.doing = 'retest' })
  }
  /** 30 tasks that nobody has seen, without the habits and with them. */
  async function fresh(x: Run, c: Record<string, unknown>): Promise<Result> {
    const r = trained(x), t = test(r.tests[0]!.id)
    if (isWork(t)) throw new Refused(409, 'new tasks can be written for questions only, not for real work')
    const same = r.fresh && sameAs(r.fresh.with, chosen(r)) ? r.fresh : null
    if (same?.change) throw new Refused(409, 'these habits were checked with new tasks already')
    const lack = FRESH - (same?.tasks.length ?? 0), all30 = { ...t, tasks: Array.from({ length: FRESH }, (_, i) => t.tasks[i % t.tasks.length]!) }
    const parts = [...(lack ? [helping(model(r.trainer), Math.ceil(lack / AT_ONCE), bytesOf(alike(t, AT_ONCE, hadIn(t, []))) + 2000, WRITE)] : []), ...taking(model(r.model), model(r.judge), mind(r.id, 0), [all30], same?.before ? 1 : 2)]
    return goOn(r, c, parts, doFresh, () => { r.doing = 'fresh'; if (!same) r.fresh = { with: chosen(r), tasks: [], before: null, after: null, change: null } })
  }

  /** One that stopped goes on where it was; training and breeding do so many more rounds. */
  async function more(r: Run, c: Record<string, unknown>): Promise<Result> {
    idle(r)
    const m = model(r.model), judge = model(r.judge), rounds = c.rounds === undefined ? null : mustBe(c.rounds, 1, 20, 'rounds')
    if (rounds !== null && r.kind !== 'train' && r.kind !== 'breed') throw new Refused(400, 'only training and breeding have rounds')
    const next = (parts: Part[], fn: (j: Job) => Promise<void>, before?: () => void, least?: Part[]) => goOn(r, c, parts, fn, before, least)
    switch (r.kind) {
      case 'test': {
        const parts = r.who.flatMap((_, i) => { const t = r.tests.filter((_, k) => !r.cells[i]![k]).map((x) => test(x.id)); return t.length ? taking(m, judge, mind(r.id, i), t, 1) : [] })
        if (!parts.length) throw new Refused(409, 'all of them took all tests; begin a new one')
        return next(parts, doTest)
      }
      case 'bench': {
        const parts = benchLeft(r, m)
        if (!parts.length) throw new Refused(409, 'all of them took it to the end; begin a new one')
        return next(parts, doBench)
      }
      case 'measure': {
        const parts = measuring(m, judge, mind(r.id, 0), test(r.tests[0]!.id), r)
        if (!parts.length) throw new Refused(409, 'it was measured to the end; begin a new one')
        return next(parts, doMeasure)
      }
      case 'write':
        if (r.test) throw new Refused(409, 'this test is written')
        return next(composing(m, r.wish, !!r.exam), doWrite)
      case 'briefs':
        if (r.briefs) throw new Refused(409, 'these are written')
        return next([helping(m, 1, 5000)], doBriefs)
      case 'make':
        if (r.made !== undefined) throw new Refused(409, 'this is made')
        return next(making(m), doMake)
      case 'train': {
        notKept(r)
        if (rounds === null && r.doing) return r.doing === 'fresh' ? fresh(r, c) : retest(r, c)
        const n = rounds ?? Math.max(1, r.left), at = measured(r)
        if (at && rightOf(at.scores) >= r.goal) throw new Refused(409, 'it is as good as you wanted it already')
        // before its first task it is taken as it is now, not as it was when this was planned
        const w = r.rounds.length || r.apart ? null : await living({ creature: r.of[0]! })
        if (w && w.parents[0]!.lifeId !== r.who[0]!.parents[0]!.lifeId) throw new Refused(409, GONE)
        const parts = (k: number) => training(m, judge, model(r.trainer), w?.genes ?? mind(r.id, 0), test(r.tests[0]!.id), k, !at)
        return next(parts(n), doTrain, () => {
          r.left = n; delete r.doing; delete r.when
          if (w) { r.who = [taker(w)]; r.at = o.clock(); keepMind(r.id, 0, w.genes) }
        }, parts(1))
      }
      case 'breed': {
        if (r.won !== null) throw new Refused(409, 'one of them reached the goal already')
        const open = r.kids.filter((k) => k.points === null).length, n = rounds ?? (r.left || (open ? 0 : 1))
        return next(breeding(m, judge, r.helper === null ? null : model(r.helper), mind(r.id, 0), r.tests.map((t) => test(t.id)), open, r.children, n), doBreed, () => { r.left = n })
      }
      case 'check':
        notKept(r)
        if (!r.found) return next([helping(m, 1, 30_000)], doCheck)
        if (!r.chosen.length || r.change) throw new Refused(409, 'choose what to try on a copy')
        return next(taking(m, judge, mind(r.id, 0), r.tests.map((t) => test(t.id)), 2), doTry)
      default: throw new Refused(409, 'this cannot go on; begin a new one')
    }
  }
  /** Tries some of what a check-up found, on a copy. */
  async function tryOut(r: Run, c: Record<string, unknown>): Promise<Result> {
    if (r.kind !== 'check' || !r.found) throw new Refused(409, 'only what a check-up found can be tried')
    idle(r); notKept(r)
    const { found } = r, items = c.items
    if (!Array.isArray(items) || !items.length || new Set(items).size < items.length || !items.every((x) => found.some((f) => f.id === x))) throw new Refused(400, 'items must name some of what was found')
    const m = model(r.model), judge = model(r.judge), tests = c.tests === undefined ? TESTS.filter((t) => !isWork(t)) : testsOf(c.tests, 10), cap = c.most === undefined ? null : dollars(c.most)
    const x = await may([...taking(m, judge, mind(r.id, 0), tests, 2), helping(m, items.length, 8000, ANSWER)], cap, c.start)
    if (x.go) { still(r); Object.assign(r, { chosen: items, tests: named(tests), after: {}, change: null, most: cap === null ? null : Math.round((r.spent + cap) * 100) / 100 }); go(r, doTry) }
    return { ok: true, estimate: x.e, ...(x.go ? { trial: { run: view(r) } } : {}) }
  }

  /** Puts what was learned into the real one. What it is now is kept as a version first. */
  async function keep(r: Run): Promise<Result> {
    if (r.kind !== 'train' && r.kind !== 'check') throw new Refused(409, 'only training and a check-up change somebody; wake a child of a breeding instead')
    idle(r); notKept(r)
    if (r.kind === 'check' && !r.change) throw new Refused(409, 'try it on a copy first')
    const list = added(r), { creature, lifeId } = r.who[0]!.parents[0]!, env = o.envFor(creature!)
    if (!list.length) throw new Refused(409, 'there is nothing to keep')
    if (r.kind === 'train' && r.apart) return keepApart(r, list)
    if (!env?.life) throw new Refused(404, 'no such creature')
    keeping.add(r.id)
    try { return await o.inTurn(creature!, async () => {
      // it may have died while this waited, or this was deleted, as a memory in it was
      run(r.id)
      const life = lifeNow(creature!)
      if (!life || life.lifeId !== lifeId) throw new Refused(409, GONE)
      if (isOver({ ...env, ...env.life! })) throw new Refused(409, OVER)
      if (!mayChange(env.backupDir)) throw new Refused(409, NEVER)
      if (existsSync(join(env.dataDir, 'genes.json'))) throw new Refused(409, 'it has not begun to live yet; try again when it has woken once')
      const x = await mixInto(env, env.owner ?? resolveOwner(env.dataDir), r.kind === 'train' ? 'After practice' : 'After a check-up', life.lifespanDays, (mind, first, now) => {
        const has = new Set(mind.nodes.map((n) => markOf(n.text))), nodes = list.filter((l) => !has.has(markOf(l.text))).map((l) => ({ ...l, strength: 0.8, valence: 0.2 }))
        if (!nodes.length) throw new Refused(409, 'nothing in it would change')
        return { join: { now, first, fade: [], nodes, drop: [], goals: [], was: mind.nature } }
      }, () => {})
      r.kept = x.version
      if (r.kind === 'train') r.keptAt = o.clock()
      // it may have been deleted meanwhile
      if (db.prepare('SELECT 1 FROM runs WHERE id = ?').get(r.id)) write(r)
      return { ok: true, creatureId: creature!, version: x.version, kept: x.kept, ...(x.note ? { note: x.note } : {}) }
    }) } finally { keeping.delete(r.id) }
  }

  /** What was practised apart becomes a file of genes of its own, with those that were brought: the one it began from, and
   *  the habits that are kept as things it can do. Nobody who lives is changed, and nothing of a life that is over is touched. */
  function keepApart(r: Of<'train'>, list: { kind: 'skill' | 'question' | 'belief'; text: string }[]): Result {
    const genes = mind(r.id, 0), taker = r.who[0]!, has = new Set((genes.skills ?? []).map((i) => markOf(i.text)))
    const skills = list.filter((l) => !has.has(markOf(l.text))).map((l): Item => ({ text: l.text, strength: 0.8, valence: 0.2 }))
    if (!skills.length) throw new Refused(409, 'nothing in it would change')
    // a version is what can be given away: memories and dreams stay where they were, so a grade of this file is a grade of what goes out
    const kept = Object.fromEntries(Object.entries(genes).filter(([k]) => (GIVEN as string[]).includes(k))) as Genome['genes']
    const file = taker.key.startsWith('g ') ? listGenomes(o.keeperData).find((g) => g.id === taker.key.slice(2)) : undefined
    // the programs its work takes go on with it; those of somebody else's agent do not
    const files = file && !file.from && isOurs(o.keeperData, file.id) ? getGenome(o.keeperData, file.id).files : undefined
    const card = addGenome(o.keeperData, { format: 'evoflock-genome', v: 1, name: taker.name ?? 'Unnamed', made: o.clock(), day: null, generation: taker.generation, genes: { ...kept, skills: [...(genes.skills ?? []), ...skills] }, ...(files?.length ? { files } : {}) }, o.clock(), file?.from, r.id)
    r.kept = `genome@${card.id}`; r.keptAt = o.clock()
    write(r)
    return { ok: true, card }
  }

  /** A training for a page: tasks with their answers instead of lists of numbers. */
  function shown(r: Of<'train'>): Training {
    const { asked, rounds, tries, fresh, now, pace: _, jobs: __, ...rest } = structuredClone(r), of = asked.length, on = chosen(r), at = measured(r)
    const lamps = (asks: string[], c: Pick<Cell, 'scores' | 'said' | 'why'>, open = false): Lamp[] => asks.map((ask, i) => ({ ask, said: c.said[i] ?? null, right: open && c.scores[i] === null ? null : isRight(c.scores[i] ?? null), why: c.why?.[i] ?? null }))
    const cell = (asks: string[], c: Tried & { note?: string | null }): Shown => ({ right: rightOf(c.scores), of: asks.length, points: c.points, give: c.give, tasks: lamps(asks, c), ...(c.with ? { with: c.with } : {}), ...('note' in c ? { note: c.note } : {}) })
    const asks = fresh?.tasks.map((t) => t.ask) ?? []
    return { ...rest, tasks: of, rounds: rounds.map((c) => cell(asked, c)), tries: tries.map((c) => cell(asked, c)),
      fresh: fresh && { with: fresh.with, of: FRESH, before: fresh.before && cell(asks, fresh.before), after: fresh.after && cell(asks, fresh.after), change: fresh.change, old: !sameAs(fresh.with, on) },
      result: at ? { right: rightOf(at.scores), of, before: rightOf(r.rounds[0]!.scores) } : null, waits: waits(r), ...([...TESTS, ...own()].some((t) => t.id === r.tests[0]!.id && isWork(t)) ? { work: true as const } : {}),
      ...(now ? { now: { doing: now.doing, round: now.round, habits: now.habits, right: rightOf(now.scores), tasks: lamps(now.asked, now, true) } } : {}) }
  }
  /** As a page gets it. A breeding is long, so its answers are given for one child at a time. */
  function view(r: Run, n?: number): Run | Training | Benchmark {
    if (r.kind === 'train') return shown(r)
    const v = structuredClone(r)
    delete v.pace
    if (v.kind === 'measure') delete v.half
    if (v.kind === 'bench') {
      const open = openLooks(v), of = (v.pairs?.length ?? 0) * 2
      // while a look is open nobody is told whose work is which, and neither is the page: the person who judges reads it
      if (open || live.has(v.id)) delete v.pairs
      return { ...v, asks: tasksFor(v.bench.id, v.seed).map((p) => p.tasks.map((t) => t.ask)), grades: graded(r as Of<'bench'>), ...(of && !live.has(v.id) && v.state === 'done' ? { judging: { of, open } } : {}) }
    }
    if (v.kind === 'breed') for (const k of v.kids) if (k.n !== n) for (const c of [...k.cells, ...(k.again ?? [])]) if (c) { c.said = []; delete c.why }
    return v
  }
  function titleOf(r: Run): { title: string; test?: string } & Partial<Record<'points' | 'right' | 'before' | 'of' | 'goal' | 'creature', number>> {
    const who = 'who' in r ? r.who.map((w) => w.name ?? 'Unnamed').join(', ') : ''
    switch (r.kind) {
      case 'test': return { title: `${who}: ${r.tests.map((t) => t.name).join(', ')}`.slice(0, 200) }
      case 'train': { const c = measured(r), first = r.rounds[0]; return { title: `${who}: ${r.tests[0]!.name}`, test: r.tests[0]!.name, creature: r.of[0]!, goal: r.goal, of: r.asked.length, ...(c ? { points: c.points, right: rightOf(c.scores) } : {}), ...(first ? { before: rightOf(first.scores) } : {}) } }
      case 'bench': { const best = Math.max(-1, ...graded(r).who.map((g) => g.all?.points ?? -1)); return { title: `${who}: ${r.bench.name}`.slice(0, 200), ...(best >= 0 ? { points: best } : {}) } }
      case 'check': return { title: who }
      case 'write': case 'briefs': return { title: r.wish.slice(0, 200) }
      case 'make': return { title: r.brief.slice(0, 200) }
      case 'measure': return { title: `${who}: ${r.tests[0]!.name}`.slice(0, 200), of: r.asked.length, ...(r.own ? { right: rightOf(r.own.scores) } : {}) }
      default: { const best = r.kind === 'breed' ? ranked(r)[0]?.points : null; return { title: r.goal.slice(0, 200), ...(best ? { points: best } : {}) } }
    }
  }
  /** What each of those who live here has shown so far. Nobody is tested for it: it goes by tests, by how somebody was before a
   *  practice, and by how it was with what it kept of one. */
  function progress(): Progress[] {
    const runs = all().filter((r) => r.kind === 'test' || r.kind === 'train'), now = o.clock()
    return o.ids().flatMap((creature) => {
      const life = lifeNow(creature)
      if (!life || life.copyOf) return []
      const key = `c ${creature} ${life.lifeId} now`, seen: { id: string; name: string; with: string; at: number; cell: Cell }[] = [], has = keptIn(creature)
      for (const r of runs) {
        const by = `${r.model} ${r.judge}`, i = r.who.findIndex((w) => w.key === key)
        if (i < 0) continue
        if (r.kind === 'test') r.tests.forEach((t, k) => { const cell = r.cells[i]![k]; if (cell) seen.push({ ...t, with: by, at: r.at, cell }) })
        else {
          const cell = r.kept && has(r.kept) ? measured(r) : undefined
          if (r.rounds[0]) seen.push({ ...r.tests[0]!, with: by, at: r.at, cell: r.rounds[0] })
          if (cell) seen.push({ ...r.tests[0]!, with: by, at: r.keptAt ?? r.at, cell })
        }
      }
      seen.sort((a, b) => a.at - b.at)
      const mark = (x: (typeof seen)[number]): Mark => ({ right: rightOf(x.cell.scores), of: x.cell.scores.length, at: x.at })
      return [{ creature, tests: [...new Set(seen.map((x) => x.id))].map((id) => {
        const last = seen.findLast((x) => x.id === id)!
        // only what was answered and marked by the same models can be compared
        const older = seen.filter((x) => x.id === id && x !== last && x.with === last.with), was = older.findLast((x) => x.at <= now - WEEK) ?? older[0]
        return { test: id, name: last.name, about: [...TESTS, ...own()].find((x) => x.id === id)?.about ?? '', now: mark(last), before: was ? mark(was) : null, change: was ? compare(was.cell.scores, last.cell.scores) : null }
      }) }]
    })
  }
  /** Whether it still has what a version brought: not when it went back to one from before. A version that is not kept any more is long past that. */
  function keptIn(creature: number): (version: string) => boolean {
    const env = o.envFor(creature), line = new Set<string>()
    if (!env) return () => false
    let ix: ReturnType<typeof readIndex>
    try { ix = readIndex(env.backupDir) } catch { return () => true }
    for (let f = ix.head; f !== null && !line.has(f); f = ix.versions[f]?.parent ?? null) line.add(f)
    return (v) => line.has(v) || !ix.versions[v]
  }

  function callOff(r: Run, why: string): void {
    r.state = 'stopped'; r.why = why; r.step.say = ''
    delete (r as Of<'train'>).when
    write(r)
  }
  let ticking = false
  /** Every half minute: what is planned begins when its time has come. The money is looked at then, as for any other start. */
  async function tick(): Promise<void> {
    void bench?.clear().catch((err) => console.error('copies of tests:', (err as Error).message))
    if (ticking) return
    ticking = true
    try {
      for (const [id, when] of [...plans]) {
        const now = o.clock(), late = () => o.clock() - when > LATE
        if (when > now) continue
        const again = () => { const r = plans.get(id) === when ? run(id) : null; return r?.state === 'planned' ? r : null }
        const r = again()
        if (!r) continue
        if (late()) { callOff(r, r.why ?? 'Its time had passed when the app was on again.'); continue }
        try { await more(r, { start: true }) } catch (err) {
          // it may have been taken back, or begun by hand, meanwhile
          const r = again()
          if (!r) continue
          if (!(err instanceof Refused)) console.error('a planned practice could not begin yet:', (err as Error).message)
          else if (!(err instanceof NotYet)) callOff(r, plainReason(err))
          else if (r.why !== err.message) { r.why = err.message; write(r) }
        }
      }
      // not at once: what it needs is only just starting too
      for (const [id, since] of [...cuts]) {
        if (o.clock() - since < CUT_WAIT) continue
        const why = (w: string) => { const r = cuts.has(id) ? run(id) : null; if (r?.state === 'stopped' && r.why !== w) write({ ...r, why: w }) }
        try { await more(run(id), { start: true }) } catch (err) {
          if (!(err instanceof Refused)) console.error('what a restart stopped in the lab does not go on:', (err as Error).message)
          // without money now it waits for more; else its person looks at it
          if (err instanceof NotYet && o.clock() - since < LATE) { why(err.message); continue }
          why(CUT)
          cuts.delete(id)
        }
      }
    } finally { ticking = false }
  }
  const only = (c: Record<string, unknown>, keys: string[]) => { const x = Object.keys(c).filter((k) => k !== 'do' && !keys.includes(k)); if (x.length) throw new Refused(400, `unexpected fields: ${x.join(', ')}`) }
  function ownOf(creature: number): OwnTrials {
    const life = lifeNow(creature)
    if (!life) throw new Refused(404, 'no such creature')
    const id = (o.models && givenTo(o.models.dir, creature)?.model) ?? CLAUDE, mine = all().filter((r) => r.of.includes(creature) && r.at >= life.bornAt), on = mine.find((r) => live.has(r.id))
    let can: ModelEntry | null = null, lacks: string | undefined
    try { can = model(id) } catch (err) { if (!(err instanceof Refused)) throw err; lacks = err.message }
    return {
      model: can && { id: can.id, name: can.name }, ...(lacks ? { lacks } : {}),
      tests: [...BENCHES.filter((b) => !b.before).map((b) => ({ id: b.id, name: b.name, about: b.about, tasks: benchTasks(b.id, '00000000').reduce((n, x) => n + x.tasks.length, 0), kind: 'bench' as const })),
        ...[...TESTS, ...own().filter((t) => !t.exam)].map((t) => ({ id: t.id, name: t.name, about: t.about, tasks: t.tasks.length, kind: 'test' as const, ...(t.more.length ? { practice: true as const } : {}) }))],
      now: on ? { id: on.id, kind: on.kind, title: titleOf(on).title, done: on.step.done, total: on.step.total } : null,
      waits: mine.filter(waits).map((r) => titleOf(r).title), benched: benchedFor(`c ${creature} ${life.lifeId} now`), tested: progress().find((p) => p.creature === creature)?.tests ?? [],
    }
  }
  /** What measures a draft that is trained: it stands with that draft (trainings.ts), not among what the person began. */
  function forDraft(r: Run): boolean { return r.kind === 'measure' || (r.kind === 'write' && r.exam === true) || r.kind === 'briefs' || r.kind === 'make' }
  const list = (): Result => ({ ok: true, trial: { runs: all().filter((r) => !forDraft(r)).map((r) => ({ id: r.id, kind: r.kind, at: r.at, state: r.state, ...(r.why ? { why: r.why } : {}), ...(r.state === 'planned' ? { when: plans.get(r.id)! } : {}), ...titleOf(r), ...(waits(r) ? { waits: true as const } : {}), ...('thrown' in r && r.thrown !== undefined ? { thrown: r.thrown } : {}), ...('kept' in r && r.kept ? { kept: r.kept } : {}), ...(r.kind === 'train' && r.apart ? { apart: true as const } : {}), ...(r.kind === 'train' || r.kind === 'bench' ? { takers: r.who.map((w) => w.key) } : {}), spent: r.spent, step: r.step })),
    benches: [...BENCHES.map((b) => ({ ...b, tasks: benchTasks(b.id, '00000000').reduce((n, x) => n + x.tasks.length, 0) })), ...packs().filter((k) => !k.hidden).map((k) => ({ ...benchOf(k.pack), tasks: asksOf(k.pack), pack: k.sum, category: k.pack.category, ...(k.pack.by ? { by: k.pack.by } : {}), ...(briefsOf(k.pack) ? { briefs: briefsOf(k.pack) } : {}), ...(k.official ? { official: true as const } : {}), at: k.at }))],
    tests: [...TESTS.map((t) => ({ t, own: false })), ...own().filter((t) => !t.exam).map((t) => ({ t, own: true }))].map(({ t, own }) => ({ id: t.id, name: t.name, about: t.about, own, tasks: t.tasks.length, more: t.more.length, ...(isWork(t) ? { work: true as const } : {}), ...(t.jobs ? { jobs: true as const } : {}) })) } })

  const resultsIn = (tests: Named[], cells: (Cell | null)[], at: number): Tested[] => tests.flatMap((t, i) => { const c = cells[i]; return c && TESTS.some((x) => x.id === t.id) ? [{ id: t.id, name: t.name, points: Math.round(c.points), give: Math.round(c.give), at }] : [] })
  /** The genes of a child, without what was deleted meanwhile. */
  const born = (id: unknown, n: unknown): { r: Of<'breed'>; kid: Kid; genes: Genes } => {
    const { r, kid } = child(id, n)
    if (kid.round === 0) throw new Refused(409, 'this is one of the parents, who live or lived already')
    return { r, kid, genes: without(mind(r.id, kid.n)) }
  }
  return {
    async handle(c: Record<string, unknown>): Promise<Result> {
      try {
        const name = String(c.do)
        if (!Object.hasOwn(FIELDS, name)) throw new Refused(400, 'unknown command')
        if (name !== 'trial-start') only(c, FIELDS[name as TrialCommand['do']])
        switch (name as TrialCommand['do']) {
          case 'trial-list': return list()
          case 'trial-own': return { ok: true, trial: { own: ownOf(c.by as number) } }
          case 'trial-progress': return { ok: true, trial: { progress: progress() } }
          case 'trial-start': return await start(c)
          case 'trial-get': return { ok: true, trial: { run: view(run(c.id), c.child === undefined ? undefined : child(c.id, c.child).kid.n) } }
          case 'trial-more': return await more(run(c.id), c)
          case 'trial-try': return await tryOut(run(c.id), c)
          case 'trial-stop': { const r = run(c.id), j = live.get(r.id); j?.stop.abort(); if (cuts.delete(r.id)) { r.why = 'You stopped it.'; write(r) } if (r.state === 'planned') callOff(r, 'You called it off.'); return { ok: true, trial: { run: view(r) } } }
          case 'trial-drop': drop(run(c.id).id); return { ok: true }
          case 'trial-set': {
            const r = run(c.id), { off } = c
            if (c.when !== undefined) {
              if (off !== undefined || r.kind !== 'train' || r.state !== 'planned') throw new Refused(409, 'only a practice that is planned has a time')
              const when = whenOf(c.when)
              if (when === null) throw new Refused(400, 'when must be later than now; to begin at once, let it go on')
              r.when = when; delete r.why
              write(r)
              return { ok: true, trial: { run: view(r) } }
            }
            if (r.kind !== 'train') throw new Refused(409, 'only what was learned in training can be left out')
            idle(r); notKept(r)
            if (!Array.isArray(off) || !off.every((x) => r.lessons.some((l) => l.id === x))) throw new Refused(400, 'off must be a list of what it learned')
            const was = chosen(r)
            for (const l of r.lessons) if (off.includes(l.id)) l.off = true; else delete l.off
            // what was begun was for the other choice
            if (!sameAs(was, chosen(r))) delete r.doing
            write(r)
            return { ok: true, trial: { run: view(r) } }
          }
          case 'trial-keep': return await keep(run(c.id))
          case 'trial-throw': {
            const r = run(c.id)
            if (r.kind !== 'train' && r.kind !== 'check') throw new Refused(409, 'only a training or a check-up can be not wanted; delete this instead')
            if (r.state === 'planned') throw new Refused(409, 'it has not begun; delete it instead')
            idle(r); notKept(r)
            r.thrown = o.clock()
            if (r.kind === 'train') delete r.doing
            write(r)
            return { ok: true, trial: { run: view(r) } }
          }
          case 'trial-retest': return await retest(run(c.id), c)
          case 'trial-fresh': return await fresh(run(c.id), c)
          case 'trial-file': {
            const { r, kid, genes } = born(c.id, c.child), name = c.name === undefined ? `No. ${kid.n}` : line(c.name, 80), tests = resultsIn(r.tests, kid.cells, r.at)
            if (!name) throw new Refused(400, 'name must be 1 to 80 characters')
            return { ok: true, genome: parseGenome({ format: 'evoflock-genome', v: 1, name, made: o.clock(), day: null, generation: generationOf(r, kid), genes, ...(tests.length ? { tests } : {}) }) }
          }
          case 'trial-test-get': return { ok: true, trial: { test: test(c.id) } }
          case 'trial-test-add': return { ok: true, trial: { test: addTest(parseTest(c.test)) } }
          case 'trial-pair': { const r = run(c.id); if (r.kind !== 'bench') throw new Refused(409, 'this is no benchmark'); return { ok: true, trial: { pair: r.judged?.by === 'person' && r.state === 'done' && !live.has(r.id) ? nextPair(r) : null } } }
          case 'trial-judge': { const r = run(c.id); if (r.kind !== 'bench') throw new Refused(409, 'this is no benchmark'); judgePair(r, c); return { ok: true, trial: { pair: nextPair(r), run: view(r) } } }
          case 'trial-pack-add': { const k = addPack(c.text, c.official === true); return { ok: true, trial: { pack: { ...benchOf(k.pack), tasks: asksOf(k.pack), pack: k.sum, category: k.pack.category, ...(k.official ? { official: true as const } : {}), ...(k.pack.by ? { by: k.pack.by } : {}), ...(briefsOf(k.pack) ? { briefs: briefsOf(k.pack) } : {}), at: k.at } } } }
          case 'trial-pack-remove': {
            const k = typeof c.id === 'string' ? packOf(c.id) : null
            if (!k || k.hidden) throw new Refused(BENCHES.some((b) => b.id === c.id) ? 409 : 404, BENCHES.some((b) => b.id === c.id) ? 'this benchmark belongs to the app and stays' : 'there is no such pack here')
            if ([...live.values()].some(({ run: r }) => r.kind === 'bench' && r.bench.id === k.pack.id)) throw new Refused(409, 'somebody is taking this benchmark; wait, or stop it')
            // its results stay, and so does what they were asked
            db.prepare('UPDATE packs SET hidden = 1 WHERE id = ?').run(k.pack.id)
            return { ok: true }
          }
          case 'trial-test-remove': {
            const t = test(c.id)
            if (TESTS.includes(t)) throw new Refused(409, 'this test belongs to the app and stays')
            if ([...live.values()].some(({ run: r }) => 'tests' in r && r.tests.some((x) => x.id === t.id))) throw new Refused(409, 'somebody is taking this test; wait, or stop it')
            db.prepare('DELETE FROM tests WHERE id = ?').run(t.id)
            return { ok: true }
          }
        }
      } catch (err) { return refused(String(c.do), err) }
    },
    tick,
    has: (creature: number): boolean => bench?.has(creature) ?? false,
    /** For a copy at work: what it is told, or what it does. */
    place(c: Record<string, unknown>): { text: string; until: number | null; kind: 'work' } {
      if (!bench) throw new Refused(404, 'not found')
      if (c.do === 'village-mine') return bench.mine(Number(c.by))
      if (!isObj(c.act)) throw new Refused(400, 'say what to do')
      return bench.act(Number(c.by), c.act)
    },
    /** For the birth of a child that was bred. */
    seed(id: unknown, n: unknown): Seed {
      const { r, kid, genes } = born(id, n)
      // whoever is itself not of one alone is left out: nobody could say from which of them it is
      const had = new Map(r.who.flatMap((x, i) => (x.parents.length === 1 ? [[JSON.stringify(x.parents[0]), hadOf(mind(r.id, i), genes)] as const] : [])))
      return { genes, parents: parentsOf(r).map((p) => { const h = had.get(JSON.stringify(p)); return h ? { ...p, had: h } : p }), generation: generationOf(r, kid) }
    },
    /** How somebody did in the tests of the app, the newest of each: for the file of their genes. Never a test of your own, whose name can say anything. */
    resultsOf(creature: number, lifeId: number | null, version: string | null): Tested[] {
      return resultsFor(`c ${creature} ${lifeId} ${version ?? 'now'}`)
    },
    /** The same for a file that was brought: what it did here, and not what it says. */
    resultsOfFile: (id: string): Tested[] => resultsFor(`g ${id}`),
    /** How somebody did in the benchmarks, the newest of each that it took to the end: for the file of their genes. */
    benchedOf: (creature: number, lifeId: number | null, version: string | null): Benched[] => benchedFor(`c ${creature} ${lifeId} ${version ?? 'now'}`),
    /** The same for a file: what it did here, and not what it says. */
    benchedOfFile: (id: string): Benched[] => benchedFor(`g ${id}`),
    /** Which of these were taken by what it is at this moment: the others are grades of an earlier state of it. */
    stillOf: async (creature: number, which: { life?: number; version?: string }, l: Benched[]): Promise<boolean[]> => {
      if (!l.some((b) => b.mark)) return l.map(() => false)
      const now = gradeMark((await o.side({ creature, ...which })).genes, '').slice(0, 4)
      return l.map((b) => b.mark?.slice(0, 4) === now)
    },
    /** A memory was deleted for good: nothing that was made with it stays. What somebody answered may repeat it in other words, so
     *  the answers of that creature go, and what a check-up or a trainer wrote after reading it. Its points stay. */
    forget(creature: number, marks: ReadonlySet<string>): void {
      for (const r of all()) {
        let had = false
        for (const { n, genes } of db.prepare('SELECT n, genes FROM minds WHERE run = ?').all(r.id) as { n: number; genes: string }[]) {
          let mine = false
          const g = Object.fromEntries(Object.entries(JSON.parse(genes) as Genes).map(([k, v]) => { if (!Array.isArray(v)) return [k, v]; const l = v.filter((i: Item | string) => typeof i === 'string' || !isGone(i, marks)); mine ||= l.length < v.length; return [k, l] })) as Genes
          if (mine) { had = true; keepMind(r.id, n, g) }
        }
        if (!had && !r.of.includes(creature)) continue
        // one that is planned has read nothing yet, and begins with its genes as they are then
        if (r.state === 'planned') continue
        const j = live.get(r.id)
        if (j || r.kind === 'train' || r.kind === 'check' || r.kind === 'plan') { drop(r.id); continue }
        const cells = r.kind === 'test' ? r.cells.flat() : r.kind === 'bench' ? r.cells.flat(2) : r.kind === 'measure' ? [r.own, r.practice] : r.kind === 'breed' ? r.kids.flatMap((k) => [...k.cells, ...(k.again ?? [])]) : []
        for (const c of cells) if (c) { c.said = c.said.map(() => null); if (c.why) c.why = c.why.map(() => null) }
        if (r.kind === 'measure') delete r.half
        write(r)
      }
    },
  }
}
export type Trials = ReturnType<typeof makeTrials>
