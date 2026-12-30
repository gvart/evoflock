import { randomBytes } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { Item, Genome } from './genes.ts'
import type { Shown } from './genomes.ts'
import { Refused } from './minds.ts'
import { whichThere } from './nearest.ts'
import { countsOf, MAX_ROUNDS, saySure, sureOf, type Counts } from './sure.ts'
import { compare, cutAsk, cutGenes, cutTasks, isRight, upTo, type Change, type Score } from './trial-marks.ts'
import { dayEnd, dayStart } from './spend.ts'
import { EASY, type Run, type TrialCommand } from './trials.ts'
import type { Result } from './helper.ts'
import { makeWorks, missedOf, setOf, tallyOf, viewOf, type Tally, type Work, type WorkSet, type WorksHost, type WorksNow, type WorkView } from './training-works.ts'
import type { WorkKind } from './work-files.ts'

/** Drafts that agents train. The agent that wrote a draft hands in each version of it; the lab writes an exam for it once,
 *  gives the version and the model alone the same tasks, and keeps the scores. The trainer hears the score and sees other
 *  tasks for practice, answer by answer, but never those that count, so that it cannot teach them by heart. The person said
 *  yes to the training once, and set how much may go on: a small computer gets hot, and a plan has an end.
 *  What is kept here is the line of versions; the runs themselves are in the lab (trials.ts, kind `measure`). */

export type Limits = { /** at once */ atOnce: number; /** percent of a day's share of the plan */ plan: number; /** in °C: above it nothing new begins */ heat: number }
export const LIMITS: Limits = { atOnce: 2, plan: 25, heat: 78 }
const RANGE: Record<keyof Limits, [number, number]> = { atOnce: [1, 4], plan: [5, 100], heat: [50, 95] }
/** A film, a voice or a piece of music that the person judges: which of two is better, without knowing whose is whose. */
export type Pick = { id: string; brief: string; /** which one stands as A */ a: 'own' | 'alone'; at: number; /** words: the person answered without naming one */ chosen?: 'own' | 'alone' | 'same' | 'none' | 'words'; why?: string; doneAt?: number }
type State = 'waits' | 'runs' | 'done' | 'failed' | 'stopped'
export type Version = { n: number; mark: string; genome: string; at: number; state: State; why?: string; /** the lab has used its part of the plan, and goes on then */ until?: number; /** what its trainer says it changed */ note: string; added: string[]; removed: string[]
  run?: string; doneAt?: number; /** 1 right, 0 not, null not marked, in the order of the tasks */ own?: (0 | 1 | null)[]; alone?: (0 | 1 | null)[]; /** against the model alone, and against the version before */ against?: Change; since?: Change; /** its scores are of an exam that is not the one of this draft any more: nothing newer can be held against them */ past?: true
  /** what was measured was whole: the tasks, and what the draft says. false: an earlier version of the app had cut some of it off, so the scores count for nothing. Left out: nobody looked yet */ whole?: boolean; picks?: Pick[]
  /** how often it was measured, when more than once: `own` and `alone` then hold the marks of all rounds, one round after the other */ rounds?: number; /** the round that is asked for or under way, on top of what it has */ more?: { /** when it was asked for */ at: number; run?: string }
  /** trained by its work: each brief, made twice (training-works.ts), and how many of them there are to be */ works?: Work[]; want?: number }
export type Line = { id: string; by: number; life: number; name: string; /** what it has to be good at, in its trainer's words */ skill: string; /** it is judged by what it makes, and by the person, not by an exam */ work?: WorkSet; /** the exam, or a test of the lab that was named */ test?: string; /** the exam that was looked at, whether its tasks are whole */ checked?: string; /** the run that writes the exam */ writing?: string; /** an exam that was too easy, until the harder one is written */ after?: string; /** the lab wrote a harder one once, or cannot */ harder?: true; /** what the model alone did with the tasks for practice of this exam, before the draft was measured */ tried?: { right: number; of: number }
  /** how many questions of which run are counted already */ counted?: { run: string; n: number }; versions: Version[]; /** the person stopped it */ stopped?: true }
type News = { creature: number; life: number; text: string }
type Kept = { v: 1; lines: Line[]; limits: Limits; paused?: true; /** what training took since `day` began: its questions, and by how much the plan's week rose meanwhile, by whomever. `seen`: that could be read */ used: { day: number; questions: number; week: number; seen?: true }; news: News[] }
export type Holds = 'paused' | 'hot' | 'plan' | 'asks'
/** A line as a page gets it, with what runs. */
export type LineView = Omit<Line, 'versions'> & { versions: (Omit<Version, 'works'> & { works?: WorkView[]; tally?: Tally; /** both sides, task by task, and what can be said from it */ sure?: Counts & { says: string; more?: number | null } })[]; /** the model alone can already do what it is trained for */ hardly?: true; now?: { doing: string; done: number; of: number; task: string | null; own: (0 | 1 | null)[]; alone: (0 | 1 | null)[]; since: number; works?: WorksNow }; tests?: { name: string; asked: number } }
export type TrainingAnswer = { lines?: LineView[]; limits?: Limits; paused?: boolean; holds?: Holds | null; warmth?: number | null; /** percent of a day's share of the plan */ used?: number; /** when the next day begins, and with it a new share */ until?: number; /** the lab has used its part of the plan, whoever used it, and can go on then */ shut?: number; /** how the draft that was handed in stands, for its trainer */ says?: string; /** the drafts that something waits for */ waits?: { draft: string; open: boolean; says: string }[]; brief?: Brief[]; /** drafts can be trained by their work too */ works?: true; news?: News[]; mine?: Mine[]; line?: LineView; /** the two that the person is to choose from */ pick?: Pick; /** a film, a picture or a sound, for Talk */ file?: { data: string; kind: WorkKind } }
/** One draft in the list of all. */
export type Brief = { draft: string; state: string; version: number; score?: { version: number; right: number; of: number; alone: number; means: string }; pairs?: string }
/** What a trainer is told about its draft: the scores, and its practice task by task. */
export type Mine = { draft: string; for: string; state: string; versions: { version: number; right?: number; of?: number; alone?: number; means?: string; rounds?: number; only_draft_right?: number; only_model_alone_right?: number; both_right?: number; neither_right?: number; note: string; /** trained by its work: what the person chose, pair by pair */ pairs?: { brief: string; result: string; why?: string }[] }[]; /** before the draft was measured */ model_alone_before?: string; practice?: { task: string; answer: string | null; right: boolean; why: string | null }[]; chosen?: { brief: string; better: string; why?: string }[] }
export type TrainingCommand = { do: 'training-list' } | { do: 'training-mine'; by: number; /** all there is of one; without it a short list of all */ draft?: unknown } | { do: 'training-waits'; by: number; drafts: unknown } | { do: 'training-add'; by: number; draft: unknown; skill?: unknown; test?: unknown; note?: unknown; again?: unknown; work?: unknown; try?: true } | { do: 'training-set'; limits?: unknown; paused?: unknown }
  | { do: 'training-stop'; id: string } | { do: 'training-go'; id: string } | { do: 'training-again'; id: string } | { do: 'training-news' } | { do: 'training-pick'; by: number; draft: unknown; brief: unknown } | { do: 'training-picked'; id: string; chosen: unknown; why?: unknown } | { do: 'training-file'; id: string; side: unknown } | { do: 'training-asked'; id: string }

type FileHost = { [K in 'give' | 'read' | 'remove']: WorksHost[K] }
export type TrainingHost = {
  file: string; now(): number; /** where this computer stands: by that a day begins */ zone(): string
  /** the lab */ lab(c: TrialCommand): Promise<Result>
  /** the drafts in the home of one that lives here */ drafts(creature: number): Promise<Genome[]>
  /** lays a draft with the files of the lab, once */ bring(g: Genome, by: number): Shown
  /** takes the file of an earlier version away, unless something else was done with it */ letGo(genome: string): void
  genes(genome: string): Genome | null
  life(creature: number): number | null
  /** chance, from 0 to 1 */ random?(): number
  /** the person's yes to training: given, asked for, or neither */ may(creature: number): 'yes' | 'asks' | 'no'
  warmth(): number | null
  /** until when the lab may not ask this model, as it has used its part of the plan; null: it may */ shut?(model: string): number | null
  /** where the works lie, for drafts that are trained by them */ works?: FileHost & { sweep(keep: ReadonlySet<string>): void }
  /** how much of the plan's week is used by everybody, 0 to 1; null: nobody knows */ week(): number | null
}

const MAX_LINES = 60, MAX_VERSIONS = 60, MAX_CHANGES = 12, MAX_PICKS = 20
/** Questions that stand for a day's share of a plan while nobody can read it. */
const BLIND_DAY = 480
/** A plan says how much is used in whole percents. */
const STEP = 0.01
const clean = (v: unknown, what: string, max: number, empty = false): string => { const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''; if (!s && !empty) throw new Refused(400, `${what} must be 1 to ${max} characters`); if (s.length > max) throw new Refused(400, `${what} has ${s.length} characters, ${s.length - max} too many: at most ${max}`); return s }
const keyOf = (name: string) => name.normalize('NFKC').trim().toLowerCase()
const marks = (s: Score): (0 | 1 | null)[] => s.map((x) => (x === null ? null : isRight(x) ? 1 : 0))
const right = (l: (0 | 1 | null)[] | undefined) => (l ?? []).filter((x) => x === 1).length
const linesOf = (g: Genome): string[] => [...(g.genes.self ? g.genes.self.split(/(?<=[.!?])\s+|\n+/) : []), ...(g.genes.voice ?? []), ...(['skills', 'beliefs', 'likes'] as const).flatMap((k) => ((g.genes as Record<string, unknown>)[k] as Item[] | undefined ?? []).map((i) => i.text))].map((x) => x.trim()).filter(Boolean)
/** What stands in one and not in the other. */
export function changesOf(was: Genome, is: Genome): { added: string[]; removed: string[] } {
  const a = linesOf(was), b = linesOf(is)
  return { added: b.filter((x) => !a.includes(x)).slice(0, MAX_CHANGES), removed: a.filter((x) => !b.includes(x)).slice(0, MAX_CHANGES) }
}
export const wordOf = (c: Change | undefined): string => (!c ? 'not known' : c.word === 'better' ? 'better than the model alone' : c.word === 'worse' ? 'worse than the model alone' : 'too close to the model alone to call')

const against = (v: Version): Change | undefined => { const s = v.own && v.alone && sureOf(v.own, v.alone, v.rounds); return s ? { by: s.by, give: s.give, word: s.word } : undefined }
/** How often each task was right, from 0 to 1. */
const rates = (v: Version): Score => { const r = v.rounds ?? 1, n = v.own!.length / r; return Array.from({ length: n }, (_, i) => { const l = Array.from({ length: r }, (_, k) => v.own![k * n + i]).filter((x) => x !== null && x !== undefined); return l.length ? l.reduce((a: number, x) => a + x!, 0) / l.length : null }) }
/** Where what goes on with a version is done. */
const runIn = (l: Line, v: Version): string | undefined => (l.work ? v.run : undefined) ?? l.writing ?? (v.more ? v.more.run : v.run)
const over = (n: number | undefined) => ((n ?? 1) > 1 ? ` over ${n} rounds` : '')

export function makeTrainings(h: TrainingHost) {
  let kept: Kept | null = null
  const today = () => dayStart(h.now(), h.zone())
  function read(): Kept {
    if (kept) return kept
    let v: Partial<Kept> = {}
    try { v = JSON.parse(readFileSync(h.file, 'utf8')) as Partial<Kept> } catch (err) { if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err }
    // one way to say it for all, also for what was measured by an earlier version of the app
    for (const x of (v.lines ?? []).flatMap((l) => l.versions)) if (x.own && x.alone) x.against = against(x)
    return (kept = { v: 1, lines: v.lines ?? [], limits: { ...LIMITS, ...v.limits }, ...(v.paused ? { paused: true as const } : {}), used: v.used ?? { day: today(), week: 0, questions: 0 }, news: v.news ?? [] })
  }
  const save = () => { writeFileSync(`${h.file}.tmp`, JSON.stringify(read()), { mode: 0o600 }); renameSync(`${h.file}.tmp`, h.file) }
  const last = (l: Line): Version => l.versions.at(-1)!
  const lineOf = (id: unknown): Line => { const l = read().lines.find((x) => x.id === id); if (!l) throw new Refused(404, 'this draft is not trained here'); return l }
  const lives = (l: Line) => h.life(l.by) === l.life
  const open = (l: Line) => l.versions.length > 0 && (last(l).state === 'waits' || last(l).state === 'runs')
  const tell = (l: Line, text: string) => { read().news.push({ creature: l.by, life: l.life, text }) }
  const runs = () => read().lines.filter((l) => l.versions.length && last(l).state === 'runs')

  const none = (): never => { throw new Refused(409, 'films, pictures and sounds cannot be made for the lab on this host') }
  const works = makeWorks({ now: h.now, random: h.random ?? Math.random, lab: h.lab, tell, give: h.works?.give ?? none, read: h.works?.read ?? none, remove: h.works?.remove ?? (() => {}) })

  // ---- what goes on
  /** Percent of a day's share of the plan that training took today. Nobody says what a question takes. Both of these are rather too
   *  much: a day for so many questions, and the whole rise of the plan's use, in which there is also what the agents did. So the
   *  smaller one holds. */
  function usedNow(): number { const { used: u } = read(); return Math.round(Math.min(u.questions / BLIND_DAY, u.seen ? (u.week + STEP) * 7 : Infinity) * 100) }
  let week: number | null = null
  function count(): void {
    const k = read(), now = h.week()
    if (k.used.day !== today()) k.used = { day: today(), week: 0, questions: 0 }
    if (runs().length && week !== null && now !== null) { k.used.seen = true; if (now > week) k.used.week += now - week }
    week = now
  }
  /** What a run asked since it was looked at last. */
  function countOf(l: Line, r: Run): void {
    const n = r.calls ?? 0, had = l.counted?.run === r.id ? l.counted.n : 0
    read().used.questions += Math.max(0, n - had)
    l.counted = { run: r.id, n }
  }
  function holds(): Exclude<Holds, 'asks'> | null {
    const k = read(), warm = h.warmth()
    return k.paused ? 'paused' : warm !== null && warm > k.limits.heat ? 'hot' : usedNow() >= k.limits.plan ? 'plan' : null
  }
  async function runOf(id: string): Promise<Run | null> { const r = await h.lab({ do: 'trial-get', id }); if (r.ok) return r.trial!.run as Run; if (r.status === 404) return null; throw new Error(r.error) }
  /** Looks how the run of one version stands. */
  async function look(l: Line): Promise<void> {
    const v = last(l), id = runIn(l, v)
    if (!id) { v.state = 'waits'; return }
    const r = await runOf(id)
    if (r) countOf(l, r)
    if (r?.state === 'running') return
    const fail = (why: string) => { if (v.more) { delete v.more; delete v.why; v.state = 'done'; tell(l, `The lab could not measure version ${v.n} of your draft “${l.name}” again: ${why} What it had before stays.`); return } v.state = 'failed'; v.why = why; delete l.writing; tell(l, `The lab could not measure version ${v.n} of your draft “${l.name}”: ${why} Hand it in again with train_draft if it is worth another try.`) }
    if (!r) return fail('its run is not there any more.')
    if (r.state === 'stopped') { v.state = 'waits'; v.why = r.why; return }
    if (r.state !== 'done') return fail(`${r.why ?? 'it failed'}.`)
    if (l.work) return works.took(l, r)
    if (r.kind === 'write') {
      if (l.after) await h.lab({ do: 'trial-test-remove', id: l.after })
      l.test = r.test!; delete l.after; delete l.writing; v.state = 'waits'; delete v.why
      if (r.tried) l.tried = r.tried; else delete l.tried
      if (triedEasy(l)) tell(l, `The lab wrote harder tasks for your draft “${l.name}” two times, and the model alone still had ${l.tried!.right} of ${l.tried!.of} right before the draft was measured. The model alone can already do this, so a draft will hardly help here. It is measured all the same. Ask your person whether this draft should be good at something else.`)
      return
    }
    if (r.kind !== 'measure' || !r.own || !r.alone) return fail('nothing came of it.')
    const more = !!v.more, had = more ? { own: v.own!, alone: v.alone! } : { own: [], alone: [] }
    Object.assign(v, { state: 'done', doneAt: h.now(), own: [...had.own, ...marks(r.own.scores)], alone: [...had.alone, ...marks(r.alone.scores)] })
    if (more) v.rounds = (v.rounds ?? 1) + 1; else delete v.rounds
    v.against = against(v)
    delete v.more; delete v.why; delete v.past
    if (await harden(l)) return
    const was = l.versions.toReversed().find((x) => x !== v && x.state === 'done' && x.own && !x.past)
    if (was) v.since = compare(rates(was), rates(v)) ?? undefined
    const s = sureOf(v.own!, v.alone!, v.rounds), next = s?.more ? ` ${saySure(s)} train_draft with again: true measures this version once more, with fresh answers.` : ''
    tell(l, `The lab measured version ${v.n} of your draft “${l.name}”${more ? ' again' : ''}: ${right(v.own)} of ${v.own!.length} right${over(v.rounds)}${was?.own ? `, version ${was.n} had ${right(was.own)}${was.own.length === v.own!.length ? '' : ` of ${was.own.length}`}` : ''}, and the model alone ${right(v.alone)}. That is ${wordOf(v.against)}.${next}${tooEasy(v) ? ' The model alone does nearly all of this by itself, so more writing will hardly show here. Ask your person whether this draft should be good at something that the model alone is not.' : ''} my_training with part: practice shows its practice, answer by answer. Where it fails there for a reason you can name, write it again with draft_agent and hand it in with train_draft; when nothing more comes of it, tell your person how it stands.`)
  }
  /** The model alone does nearly all of it, so that no version could show what it adds. */
  const tooEasy = (v: Version) => v.state === 'done' && !!v.alone?.length && v.against?.word === 'about the same' && right(v.alone) >= EASY * v.alone.length
  /** The lab gave up on harder tasks. */
  const triedEasy = (l: Line) => !!l.tried && l.tried.right >= EASY * l.tried.of
  /** What was measured says more than what was tried before it. */
  const hardly = (l: Line): boolean => { const v = l.versions.findLast((x) => x.own && !x.past); return v ? tooEasy(v) && (l.harder === true || triedEasy(l)) : triedEasy(l) }
  /** An exam that turned out too easy is replaced by a harder one, once, and the newest version takes that instead. What was
   *  measured before stays, but nothing newer is held against it: only the same tasks can be compared. */
  async function harden(l: Line): Promise<boolean> {
    const v = last(l)
    if (l.harder || l.stopped || !l.test || v.rounds || !tooEasy(v)) return false
    // one that was named stays: that was a choice. A file that is gone cannot be measured again
    const own = (await h.lab({ do: 'trial-own', by: l.by })).trial?.own
    if (!own) return false
    l.harder = true
    if (own.tests.some((t) => t.id === l.test) || !h.genes(v.genome)) return false
    tell(l, `The exam for your draft “${l.name}” was too easy: the model alone had ${right(v.alone)} of ${v.alone!.length} right, version ${v.n} ${right(v.own)}. The lab writes a harder one and measures version ${v.n} with it. You are told how it did.`)
    l.after = l.test; delete l.test; delete l.tried
    for (const x of l.versions) if (x.own && x !== v) x.past = true
    again(v)
    v.state = 'waits'
    return true
  }
  /** Up to 0.21.0 the lab cut every task off after 1,000 characters and what a draft says after 300, in silence. A score of that says
   *  nothing: it does not count, an exam with such tasks is written anew, and the newest version is measured again. */
  async function mend(l: Line): Promise<void> {
    const v = last(l), looked = (x: Version) => x.whole !== undefined || !(x.own || x.run)
    if (l.checked === l.test && l.versions.every(looked)) return
    const t = l.test && l.checked !== l.test ? (await h.lab({ do: 'trial-test-get', id: l.test })).trial?.test : undefined, cut = !!t && cutTasks(t) > 0
    let before: Genome | null = null, parts = false
    for (const x of l.versions) {
      const g = h.genes(x.genome)
      // the same cut was made in what changed
      if (g && before && [...x.added, ...x.removed].some((s) => s.length === 300)) Object.assign(x, changesOf(before, g))
      before = g
      if (looked(x) && !(cut && x === v)) continue
      const r = x.run ? await runOf(x.run) : null, m = r?.kind === 'measure' ? r : null
      // of a file that is gone nobody knows, so the one before it says it
      parts = g ? cutGenes(g.genes) : parts
      if (x.own && m && l.test && m.tests[0]!.id !== l.test) x.past = true
      x.whole = !(parts || (cut && !x.past) || m?.asked.some(cutAsk))
      if (!x.whole && x !== v) x.past = true
    }
    if (cut) {
      if (v.state === 'runs') { await h.lab({ do: 'trial-stop', id: runIn(l, v)! }); v.state = 'waits' }
      if (t!.exam) await h.lab({ do: 'trial-test-remove', id: t!.id })
      l.after = undefined; l.harder = undefined; l.test = undefined; l.tried = undefined
    }
    l.checked = l.test
    if (v.whole !== false) return
    // what waits, was stopped or failed begins from the start
    const had = v.own ? right(v.own) : null, of = v.own?.length
    if (v.state === 'done' && (l.stopped || !before)) { v.past = true; return }
    if (v.state === 'runs') await h.lab({ do: 'trial-stop', id: runIn(l, v)! })
    again(v)
    if (v.state === 'done' || v.state === 'runs') v.state = 'waits'
    if (had !== null) tell(l, `The score of version ${v.n} of your draft “${l.name}”, ${had} of ${of}, does not count, and neither do those before it: the lab had cut off ${cut ? 'long tasks after 1,000 characters' : 'long lines of the draft after 300 characters'} without saying so. That was a fault of the lab, not of your draft. ${cut ? 'It writes a new exam with whole tasks and measures' : 'It measures'} this version again by itself. You are told how it did.`)
  }
  /** Takes what was measured away, so that it is measured anew. */
  function again(v: Version): void { for (const k of ['own', 'alone', 'against', 'since', 'run', 'doneAt', 'why', 'until', 'whole', 'rounds', 'more'] as const) delete v[k] }
  /** What runs is stopped where it is, and goes on from there. A film that is half made cannot go on, so it is only stopped for the person, not for the plan. */
  async function rest(all: boolean): Promise<void> { for (const l of runs()) if (all || !l.work) { const v = last(l); await h.lab({ do: 'trial-stop', id: runIn(l, v)! }); v.state = 'waits' } }
  async function begin(l: Line): Promise<void> {
    const v = last(l), own = (await h.lab({ do: 'trial-own', by: l.by })).trial?.own
    const no = (why: string) => { v.why = why }
    delete v.until
    if (!own?.model) return no(own?.lacks ?? 'the lab cannot ask the model that its trainer thinks with')
    const shut = h.shut?.(own.model.id) ?? null
    if (shut !== null) { v.until = shut; return no(`The lab has used its part of the plan, and leaves the rest to the agents. It goes on by itself ${from(shut)}.`) }
    if (l.work) { const why = await works.begin(l, own.model.id); return why === null ? undefined : no(why) }
    const id = runIn(l, v), had = id ? await runOf(id) : null, start = (c: object) => h.lab({ do: 'trial-start', model: own.model!.id, start: true, ...c } as unknown as TrialCommand)
    // it came to its end before it could be stopped, or is still being stopped
    if (had?.state === 'done' || had?.state === 'running') { v.state = 'runs'; return }
    const r = id ? await h.lab({ do: 'trial-more', id, start: true } as TrialCommand) : !l.test ? await start({ kind: 'write', wish: l.skill, exam: true, ...(l.after ? { after: l.after } : {}) }) : await start({ kind: 'measure', who: { genome: v.genome }, test: l.test, ...(v.more ? { again: true } : {}) })
    if (!r.ok) return no(r.error ?? 'the lab could not begin')
    const run = r.trial?.run as Run | undefined
    if (!run) return no('the lab could not begin')
    if (!id) { if (run.kind === 'write') l.writing = run.id; else if (v.more) v.more.run = run.id; else { v.run = run.id; v.whole = true } }
    v.state = 'runs'; delete v.why
  }
  /** A time by the clock of this house. */
  const from = (at: number): string => new Intl.DateTimeFormat('en-GB', { timeZone: h.zone(), ...(at - h.now() > 20 * 3_600_000 ? { weekday: 'long' as const } : {}), hour: '2-digit', minute: '2-digit' }).format(at).replace(/^/, 'from ')
  /** Until when the lab leaves the plan alone, as far as the last look said. */
  const shutNow = (l: Line[]): number | null => { const all = l.flatMap((x) => { const v = last(x); return v?.state === 'waits' && !x.stopped && v.until !== undefined && v.until > h.now() ? [v.until] : [] }); return all.length ? Math.max(...all) : null }
  /** How it stands, for its trainer, and when it goes on. */
  function stateOf(l: Line, hold = holds()): string {
    const v = last(l), nothing = 'You need not do anything until then'
    if (l.stopped) return 'your person stopped it'
    if (v.state === 'runs') return 'is measured right now'
    if (v.state === 'done') return 'measured'
    if (v.state !== 'waits') return `${v.state}: ${v.why ?? ''}`
    if (h.may(l.by) !== 'yes') return 'waits for a yes from your person'
    if (hold === 'plan') return `waits: training has used its part of the plan for today. It goes on by itself ${from(dayEnd(h.now(), h.zone()))}. ${nothing}`
    if (hold) return hold === 'hot' ? 'waits: the computer is too warm. It goes on by itself when it is cooler' : 'waits: your person paused training'
    // one that was handed in just now was not tried yet, and waits for the same
    const shut = shutNow(read().lines.filter((x) => x.by === l.by))
    if (shut !== null) return `waits: the lab has used its part of the plan. It goes on by itself ${from(shut)}. ${nothing}`
    return `waits for its turn${v.why ? `: ${v.why}` : ''}`
  }
  /** Whether something that waits for it still has to: works that are made wait for the person's choice. */
  const unsettled = (l: Line): boolean => !l.stopped && (open(l) || last(l).works?.some((w) => w.state !== 'done') === true)
  const ownLines = (by: number): Line[] => { const life = h.life(by); return read().lines.filter((l) => l.by === by && l.life === life && l.versions.length > 0) }
  /** All of them, each in a few words. */
  const briefs = (by: number): Brief[] => ownLines(by).map((l) => {
    const v = last(l), s = l.versions.findLast((x) => x.own && !x.past && x.whole !== false), made = v.works?.filter((w) => w.state !== 'making' && !w.late) ?? []
    return { draft: l.name, state: stateOf(l), version: v.n, ...(s ? { score: { version: s.n, right: right(s.own), of: s.own!.length, alone: right(s.alone), means: wordOf(s.against) } } : {}), ...(made.length ? { pairs: `your person has chosen in ${made.filter((w) => w.state === 'done').length} of ${made.length}` } : {}) }
  })
  let busy: Promise<void> | null = null
  /** Sees what is done, and begins what may begin. One at a time. */
  function tick(): Promise<void> {
    return (busy ??= (async () => {
      count()
      const k = read()
      for (const l of runs()) try { await look(l) } catch (err) { console.error(`training of ${l.id}:`, (err as Error).message) }
      for (const l of k.lines) if (l.versions.length && !l.work && lives(l) && h.may(l.by) === 'yes') try { await mend(l); await harden(l) } catch (err) { console.error(`the exam of ${l.id}:`, (err as Error).message) }
      if (holds() === 'plan') await rest(false)
      for (const l of k.lines) if (open(l) && !l.stopped) {
        if (!lives(l)) { await halt(l, 'Its trainer does not live here any more.'); continue }
        if (h.may(l.by) === 'no') await halt(l, 'You did not allow this training.')
      }
      const next = k.lines.filter((l) => l.versions.length && last(l).state === 'waits' && !l.stopped && h.may(l.by) === 'yes').sort((a, b) => (last(a).more?.at ?? last(a).at) - (last(b).more?.at ?? last(b).at))
      for (const l of next) { if (holds() || runs().length >= k.limits.atOnce) break; if (!(l.work && runs().some((x) => x.work))) await begin(l) }
      if (k.lines.some((l) => l.work)) try { h.works?.sweep(works.files(k.lines)) } catch (err) { console.error('works that nobody needs any more:', (err as Error).message) }
      save()
    })().finally(() => { busy = null }))
  }
  async function halt(l: Line, why: string): Promise<void> {
    const v = last(l), id = runIn(l, v)
    if (v.state === 'runs' && id) await h.lab({ do: 'trial-stop', id })
    // what it had before this round stays
    if (v.more) { delete v.more; delete v.why; v.state = 'done'; return }
    v.state = 'stopped'; v.why = why
  }

  // ---- for pages and for trainers
  async function view(l: Line): Promise<LineView> {
    const v = last(l), out: LineView = structuredClone(l)
    for (const [i, x] of out.versions.entries()) if (l.versions[i]!.works) { x.works = l.versions[i]!.works!.map(viewOf); x.tally = tallyOf(l.versions[i]!.works!) }
    // by the run one could find out whose work it is
    if (l.work) { delete out.counted; for (const x of out.versions) delete x.run }
    // nor does a page say of a pair that a trainer showed whose is whose, before it is chosen
    for (const x of out.versions) if (x.picks) x.picks = x.picks.map((p) => { if (p.chosen) return p; const { a: _, ...rest } = p; return rest as Pick })
    for (const x of out.versions) { const s = x.own && x.alone && x.whole !== false && sureOf(x.own, x.alone, x.rounds); if (s) x.sure = { ...countsOf(x.own!, x.alone!), says: saySure(s), ...(s.more === undefined ? {} : { more: s.more }) } }
    if (hardly(l)) out.hardly = true
    if (v?.state !== 'runs') return out
    const r = await runOf(runIn(l, v)!).catch(() => null)
    if (!r) return out
    if (l.work) return { ...out, now: { doing: r.kind === 'briefs' ? 'briefs' : 'works', done: 0, of: 0, task: r.kind === 'make' ? r.brief ?? null : null, own: [], alone: [], since: r.at, ...(r.kind === 'make' ? { works: works.now(l, r)! } : {}) } }
    const now = r.kind === 'measure' ? r.now : undefined, lane = (cell: { scores: Score } | null, doing: string): (0 | 1 | null)[] => (cell ? marks(cell.scores) : now?.doing === doing ? marks(now.scores) : [])
    return { ...out, now: { doing: r.kind === 'write' ? 'writing' : now?.doing ?? 'own', done: r.step.done, of: r.step.total, task: now ? now.asked[now.said.findIndex((x) => x === null)] ?? null : null, own: r.kind === 'measure' ? lane(r.own, 'own') : [], alone: r.kind === 'measure' ? lane(r.alone, 'alone') : [], since: r.at }, ...(r.kind === 'measure' ? { tests: { name: r.tests[0]!.name, asked: r.asked.length } } : {}) }
  }
  async function mine(by: number, draft: unknown): Promise<Mine[]> {
    const all = ownLines(by), name = clean(draft, 'draft', 80), one = all.filter((l) => keyOf(l.name) === keyOf(name))
    if (!one.length) throw new Refused(404, `the lab does not know a draft “${name}” of yours.${whichThere(name, all.map((l) => l.name), 'It knows') || ' Hand it in with train_draft first'}`)
    return Promise.all(one.map(async (l): Promise<Mine> => {
      const v = last(l), done = l.versions.toReversed().find((x) => x.own && x.run && x.whole !== false), r = done && await runOf(done.run!).catch(() => null), cell = r?.kind === 'measure' ? r.practice : null
      const state = stateOf(l)
      const picks = l.versions.flatMap((x) => x.picks ?? []).filter((p) => p.chosen)
      return { draft: l.name, for: l.skill, state, versions: l.versions.slice(-10).map((x) => ({ version: x.n, ...(x.own ? { right: right(x.own), of: x.own.length, alone: right(x.alone), ...sidesOf(x), means: x.whole === false ? 'does not count: the lab had cut something off' : x.past ? 'measured with another exam: do not compare it with the others' : `${wordOf(x.against)}. ${saySure(sureOf(x.own, x.alone ?? [], x.rounds) ?? { by: 0, give: 0, word: 'about the same', rounds: 1, more: null })}` } : {}), ...(l.work ? { pairs: (x.works ?? []).filter((w) => w.state !== 'making').map((w) => ({ brief: w.state === 'done' ? w.brief : 'you read it when your person has chosen', result: w.state !== 'done' ? 'waits for your person' : w.late ? w.late === 'both' ? 'neither delivered anything that can be used in time' : w.late === 'own' ? 'your draft failed to deliver: it had nothing that can be used in time' : 'the model alone failed to deliver: it had nothing that can be used in time' : w.chosen === 'own' ? 'your draft' : w.chosen === 'alone' ? 'the model alone' : w.chosen === 'same' ? 'both the same' : w.chosen === 'none' ? 'neither is good' : 'they named none', ...(w.why ? { why: w.why } : {}) })), ...missedOf(x.works ?? []) } : {}), note: x.note })),
        ...(l.tried ? { model_alone_before: `${l.tried.right} of ${l.tried.of} tasks for practice right, before the draft was measured${hardly(l) ? '. The model alone can already do this. A draft will hardly help here' : ''}` } : {}),
        ...(cell && r?.kind === 'measure' ? { practice: r.practised.map((task, i) => ({ task, answer: cell.said[i] ? upTo(cell.said[i], 2000) : null, right: isRight(cell.scores[i] ?? 0), why: cell.why?.[i] ?? null })) } : {}),
        ...(picks.length ? { chosen: picks.map((p) => ({ brief: p.brief, better: p.chosen === 'own' ? 'your draft' : p.chosen === 'alone' ? 'the model alone' : p.chosen === 'same' ? 'both the same' : p.chosen === 'none' ? 'neither is good' : 'they named none', ...(p.why ? { why: p.why } : {}) })) } : {}) }
    }))
  }
  /** Task by task, all rounds together. */
  const sidesOf = (v: Version) => { const c = countsOf(v.own!, v.alone ?? []); return v.whole === false || v.past ? {} : { rounds: v.rounds ?? 1, only_draft_right: c.own, only_model_alone_right: c.alone, both_right: c.both, neither_right: c.neither } }
  /** The newest version takes the same tasks once more, and so does the model alone. What comes of it is added up. */
  async function once(l: Line): Promise<void> {
    const v = last(l)
    if (l.work) return works.more(l)
    if (l.stopped) throw new Refused(409, 'the training of this draft is stopped')
    if (v.more) throw new Refused(409, `version ${v.n} is being measured again already`)
    if (v.state === 'waits' || v.state === 'runs') throw new Refused(409, `version ${v.n} is ${v.state === 'runs' ? 'measured right now' : 'waiting to be measured'}. Wait until that is done`)
    if (v.state !== 'done' || !v.own || v.past || v.whole === false || !l.test) throw new Refused(409, `version ${v.n} has no score that another round could be added to`)
    if ((v.rounds ?? 1) >= MAX_ROUNDS) throw new Refused(409, `version ${v.n} was measured ${MAX_ROUNDS} times. The same tasks say no more than they did`)
    if (!h.genes(v.genome)) throw new Refused(409, `the file of version ${v.n} is not here any more`)
    // it stands in line behind those that wait already
    v.more = { at: h.now() }; v.state = 'waits'; delete v.why
  }
  async function add(c: Extract<TrainingCommand, { do: 'training-add' }>): Promise<LineView | null> {
    const k = read(), life = h.life(c.by), name = clean(c.draft, 'draft', 80), has = await h.drafts(c.by)
    if (life === null) throw new Refused(404, 'no such creature')
    const all = has.filter((g) => keyOf(g.name) === keyOf(name)).sort((a, b) => b.made - a.made), g = all[0]
    let l = k.lines.find((x) => x.by === c.by && x.life === life && keyOf(x.name) === keyOf(name))
    if (!g) throw new Refused(404, `you have no draft of the name “${name}”.${whichThere(name, has.map((x) => x.name), 'Your drafts are') || ' Write it with draft_agent first'}`)
    if (c.again !== undefined && typeof c.again !== 'boolean') throw new Refused(400, 'again must be true or false')
    if (c.again) {
      if (c.skill !== undefined || c.test !== undefined || c.work !== undefined) throw new Refused(400, 'again measures the same version once more: leave out skill, test and work')
      if (!l) throw new Refused(409, 'this draft was not measured yet. Hand it in without again first')
      if (l.stopped) throw new Refused(409, 'your person stopped the training of this draft. Talk to them first')
      // a draft that was written anew since is another version, and must not be taken for the one that was measured
      if (h.bring(g, c.by).mark !== last(l).mark) throw new Refused(409, `the draft says something else now than version ${last(l).n}, which was measured. Hand it in without again: that is a new version`)
      const was = structuredClone(last(l))
      await once(l)
      if (c.try) { l.versions[l.versions.length - 1] = was; return null }
      save()
      return view(l)
    }
    const skill = c.skill === undefined ? l?.skill : clean(c.skill, 'skill', 1000), note = clean(c.note ?? '', 'changed', 300, true)
    if (!skill) throw new Refused(400, 'say in skill what this draft has to be good at: the lab writes its exam from that')
    if (c.work !== undefined && c.test !== undefined) throw new Refused(400, 'a draft is judged by its work or by a test, not by both')
    const work = c.work === undefined ? (c.test === undefined ? l?.work : undefined) : setOf(c.work, l?.work)
    if (work && !h.works) none()
    let test: string | undefined
    if (c.test !== undefined) {
      const own = (await h.lab({ do: 'trial-own', by: c.by })).trial?.own, word = String(c.test).trim().toLowerCase(), t = own?.tests.find((x) => x.kind === 'test' && (x.id === word || x.name.toLowerCase() === word))
      if (!t) throw new Refused(404, 'there is no such test. my_tests lists them; leave test out, and the lab writes an exam for this draft')
      test = t.id
    }
    if (l?.stopped) throw new Refused(409, 'your person stopped the training of this draft. Talk to them first')
    const now = l && l.versions.length ? last(l) : null
    if (now?.state === 'runs') throw new Refused(409, `version ${now.n} of it is measured right now. Wait until you are told how it did`)
    if (!l && k.lines.length >= MAX_LINES) throw new Refused(409, `${MAX_LINES} drafts are trained here already`)
    if (c.try) return null
    const f = h.bring(g, c.by), had = l?.versions.find((x) => x.mark === f.mark)
    if (had && had === now && (now.state === 'done' || now.more) && (!test || test === l!.test)) throw new Refused(409, `version ${had.n} is this very text, and was ${work ? 'made to the end' : `measured: ${right(had.own)} of ${had.own!.length}`}. Write the draft again before you hand it in, or say again: true to have this version ${work ? 'make more pairs' : 'measured once more'}`)
    if (!l) k.lines.push(l = { id: randomBytes(6).toString('hex'), by: c.by, life, name: g.name, skill, versions: [] })
    // another aim is another exam: the scores of before say nothing about it
    if (test ? test !== l.test : skill !== l.skill) {
      delete l.test; delete l.writing; delete l.after; delete l.harder
      if (test) l.test = test
      for (const x of l.versions) if (x.own) x.past = true
    }
    if (work?.kind !== l.work?.kind) {
      // judged in another way: nothing of before can be held against it
      delete l.writing; delete l.after; delete l.harder; delete l.tried; if (!test) delete l.test
      for (const x of l.versions) if (x.own) x.past = true
    }
    if (work) l.work = work; else delete l.work
    Object.assign(l, { skill, name: g.name })
    // pairs that are made already stay with the version that made them
    if (now?.works && now.state !== 'done' && works.cut(now)) { now.state = 'done'; delete now.run; delete now.why }
    // a further round that did not begin or finish is left: this one is newer
    if (now?.more) { delete now.more; delete now.why; now.state = 'done' }
    // one that waits, failed or was stopped was never measured: this takes its place
    const over = now && now.state !== 'done' ? now : null, before = l.versions.toReversed().find((x) => x !== over), was = before && h.genes(before.genome)
    const v: Version = { n: over?.n ?? (now?.n ?? 0) + 1, mark: f.mark, genome: f.id, at: h.now(), state: 'waits', note, ...(was ? changesOf(was, g) : { added: [], removed: [] }), ...(over?.picks ? { picks: over.picks } : {}) }
    if (over) l.versions[l.versions.length - 1] = v; else l.versions.push(v)
    if (over && over.genome !== v.genome) h.letGo(over.genome)
    if (l.versions.length > MAX_VERSIONS) l.versions.splice(0, l.versions.length - MAX_VERSIONS)
    // the files of older versions: what they changed is written down, and one that is wanted back lies in the home of its trainer
    for (const x of l.versions.slice(0, -3)) if (x.genome !== v.genome) h.letGo(x.genome)
    save()
    return view(l)
  }
  const doneLine = async (l: Line): Promise<TrainingAnswer> => { save(); return { line: await view(l) } }

  return {
    tick,
    /** Whether anything is trained here, without which nobody has to look. */
    any: () => read().lines.length > 0,
    async handle(c: TrainingCommand): Promise<TrainingAnswer> {
      const k = read()
      switch (c.do) {
        case 'training-list': return { lines: await Promise.all(k.lines.filter((l) => l.versions.length).map(view)), limits: k.limits, paused: k.paused === true, holds: holds() ?? (k.lines.some((l) => open(l) && !l.stopped && h.may(l.by) === 'asks') ? 'asks' : null), warmth: h.warmth(), used: usedNow(), until: dayEnd(h.now(), h.zone()), ...((s) => (s === null ? {} : { shut: s }))(shutNow(k.lines)), ...(h.works ? { works: true as const } : {}) }
        case 'training-mine': return c.draft === undefined ? { brief: briefs(c.by), limits: k.limits } : { mine: await mine(c.by, c.draft), limits: k.limits }
        case 'training-waits': {
          if (!Array.isArray(c.drafts) || !c.drafts.length || c.drafts.length > MAX_LINES) throw new Refused(400, 'drafts must name the drafts that are waited for')
          const all = ownLines(c.by)
          return { waits: c.drafts.map((x) => { const name = clean(x, 'draft', 80), l = all.find((y) => keyOf(y.name) === keyOf(name)); return l ? { draft: l.name, open: unsettled(l), says: stateOf(l) } : { draft: name, open: false, says: `the lab does not know it.${whichThere(name, all.map((y) => y.name), 'It knows')}` } }) }
        }
        case 'training-add': { const l = await add(c); return l ? { line: l, says: stateOf(lineOf(l.id)) } : {} }
        case 'training-set': {
          if (c.limits !== undefined) {
            const v = c.limits as Record<string, unknown> | null
            if (!v || typeof v !== 'object' || Object.keys(v).some((x) => !Object.hasOwn(RANGE, x))) throw new Refused(400, `limits are ${Object.keys(RANGE).join(', ')}`)
            for (const [key, n] of Object.entries(v)) { const [a, b] = RANGE[key as keyof Limits]; if (typeof n !== 'number' || !Number.isInteger(n) || n < a || n > b) throw new Refused(400, `${key} is a whole number from ${a} to ${b}`) }
            k.limits = { ...k.limits, ...v }
          }
          if (c.paused !== undefined) { if (typeof c.paused !== 'boolean') throw new Refused(400, 'paused must be true or false'); if (c.paused) k.paused = true; else delete k.paused }
          if (c.paused === true) await rest(true)
          save()
          return { limits: k.limits, paused: k.paused === true }
        }
        case 'training-stop': {
          const l = lineOf(c.id)
          if (l.stopped) throw new Refused(409, 'it is stopped already')
          if (open(l)) await halt(l, 'You stopped it.')
          l.stopped = true
          tell(l, `Your person stopped the training of your draft “${l.name}” in the lab. Do not train it further until they say so.`)
          return doneLine(l)
        }
        case 'training-go': {
          const l = lineOf(c.id), v = last(l)
          if (!l.stopped && v.state !== 'failed' && v.state !== 'stopped') throw new Refused(409, 'it goes on already')
          delete l.stopped
          if (v.whole === false && h.genes(v.genome)) { again(v); v.state = 'waits' }
          if (v.state !== 'done') { v.state = 'waits'; delete v.why }
          tell(l, `Your person wants the training of your draft “${l.name}” to go on.`)
          return doneLine(l)
        }
        case 'training-again': {
          const l = lineOf(c.id), v = last(l)
          await once(l)
          tell(l, `Your person has version ${v.n} of your draft “${l.name}” measured once more, with the same tasks and fresh answers. The results are added up. You are told how it did.`)
          return doneLine(l)
        }
        case 'training-news': { const { news } = k; if (news.length) { k.news = []; save() } return { news: news.filter((n) => h.life(n.creature) === n.life) } }
        case 'training-pick': {
          const life = h.life(c.by), name = clean(c.draft, 'draft', 80), l = k.lines.find((x) => x.by === c.by && x.life === life && keyOf(x.name) === keyOf(name))
          if (!l) { const known = k.lines.filter((x) => x.by === c.by && x.life === life).map((x) => x.name); throw new Refused(404, `the lab does not know a draft “${name}” of yours.${whichThere(name, known, 'It knows') || ' Hand it in with train_draft first'}`) }
          const v = last(l), pick: Pick = { id: randomBytes(4).toString('hex'), brief: clean(c.brief, 'brief', 500), a: (h.random ?? Math.random)() < 0.5 ? 'own' : 'alone', at: h.now() }
          v.picks = [...(v.picks ?? []), pick].slice(-MAX_PICKS)
          save()
          return { pick }
        }
        case 'training-file': return { file: await works.file(k.lines, c.id, c.side) }
        case 'training-asked': return doneLine(works.asked(k.lines, c.id))
        case 'training-picked': {
          for (const l of k.lines) for (const v of l.versions) for (const p of v.picks ?? []) if (p.id === c.id && !p.chosen) {
            if (c.chosen !== 'a' && c.chosen !== 'b' && c.chosen !== 'same' && c.chosen !== 'none' && c.chosen !== 'words') throw new Refused(400, 'chosen is a, b, same, none or words')
            p.chosen = c.chosen === 'a' ? p.a : c.chosen === 'b' ? (p.a === 'own' ? 'alone' : 'own') : c.chosen
            if (c.why !== undefined) p.why = clean(c.why, 'why', 1000, true) || undefined
            p.doneAt = h.now()
            tell(l, `Your person answered which is better for “${p.brief}” (version ${v.n} of your draft “${l.name}”): ${p.chosen === 'own' ? 'the one by your draft' : p.chosen === 'alone' ? 'the one by the model alone' : p.chosen === 'same' ? 'both are the same to them' : p.chosen === 'none' ? 'neither is good' : 'they named none of the two'}.${p.why ? ` In their words: ${JSON.stringify(p.why)}` : ''}`)
            return doneLine(l)
          }
          if (c.chosen !== 'a' && c.chosen !== 'b' && c.chosen !== 'same' && c.chosen !== 'none' && c.chosen !== 'words') throw new Refused(400, 'chosen is a, b, same, none or words')
          const l = await works.picked(k.lines, c.id, c.chosen, c.why === undefined ? undefined : clean(c.why, 'why', 1000, true))
          if (l) return doneLine(l)
          throw new Refused(404, 'nothing is to be chosen there')
        }
      }
    },
  }
}
export type Trainings = ReturnType<typeof makeTrainings>
