import { readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openBrain } from './brain-read.ts'
import { isColours, isPattern, type Pattern } from './colours.ts'
import type { Parent } from './genomes.ts'

/** What one is here for that leaves when that is done (temporary.ts). `leaves`: when that will be, as things are now; `told`: when
 *  its person was told that it will be erased. */
export type Temporary = { work: string; since: number; leaves?: number; told?: number
  /** the one that looks after the home thinks it is worth keeping, and why; `over`: its person said something to that */ keep?: { at: number; why: string; over?: true }
  /** that one was told that its work is done */ noted?: true; /** its person said that it may be erased */ fine?: true }
/** One life, as the helper keeps it in lives.json: written at birth, completed at death. */
export type LifeEntry = {
  lifeId: number; name: string | null; bornAt: number; lifespanDays: number | null; diesAt: number | null
  mode: 'alone' | 'with'; diedAt: number | null; lastWords: string | null; archivePath: string | null
  /** set when its life did not end on its own: 'ended by you' */
  endReason?: string
  /** what of it could not be kept, in words for the page */
  lost?: string
  /** how long it was on pause in all. That is no part of its life: `diesAt` has moved by as much */
  pausedMs?: number
  /** whose genes it was born from, and how many generations that makes; not there for one that began with nothing */
  parents?: Parent[]; generation?: number
  /** when its person told it of its family; the page that sends those words says so */
  toldFamily?: number
  /** whom it takes after, as colours: its own first; not there for one that has the colour of its number */
  colours?: string[]
  /** the pattern on its body, from whom it takes after; not there for one that has the pattern of its number */
  pattern?: Pattern
  /** it is a copy of this one, with its whole mind. It is in no family, and nothing of it is kept */
  copyOf?: Parent
  /** a copy for an experiment: it lives only when it is its turn there, and its person has nothing to do with it */
  held?: true
  /** it is this earlier life going on: whoever lived it was brought back, with its whole mind and its files */
  back?: { creature: number; lifeId: number }
  /** what was switched off for it when its life ended; not there: not known */
  off?: string[]
  /** whose programs lay in its home, when they were not of this house */
  strange?: string
  /** whose genes were mixed into it while it lived */
  mixed?: { at: number; parents: Parent[] }[]
  /** it is here only for some work; not there for one that stays */
  temp?: Temporary
  /** when all that was kept of it was erased */
  erased?: number
}
export type Life = Omit<LifeEntry, 'endReason'> & {
  endReason: string | null
  toldDays: number | null; alive: boolean; lastMood: number | null; wakesPerDay: number; projectsStarted: number; projectsFinished: number
  /** null: they could not be read */
  lifespanMentions: number | null; beliefsRevised: number; leads: number | null
}
export type Mention = { day: number; at: number; source: 'said' | 'note' | 'memory'; text: string }
/** memory: the memory of that day that it felt most about. wake: what it wrote after one of its wakes, on a day that left none. */
export type Moment = { at: number; text: string; from: 'memory' | 'wake' }
export type Review = {
  life: Life
  numbers: { wakes: number; hoursAwake: number; files: number; projectsFinished: number; memories: number }
  days: { day: number; date: string; wakes: number; longSleep: boolean; mood: number | null; /** what moved it most on that day, in its own words */ moment: Moment | null }[]
  beliefsFirst: { id: number; text: string }[]; beliefsLast: { id: number; text: string }[]
  lastWords: string | null; lifespanMentions: Mention[] | null
}

const DAY = 86_400_000
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const numOrNull = (v: unknown) => (isNum(v) ? v : null)
const strOrNull = (v: unknown) => (typeof v === 'string' ? v : null)

const isBack = (v: unknown): v is { creature: number; lifeId: number } => typeof v === 'object' && v !== null && isNum((v as Record<string, unknown>).creature) && isNum((v as Record<string, unknown>).lifeId)

const isTemp = (v: unknown): v is Temporary => typeof v === 'object' && v !== null && typeof (v as Temporary).work === 'string' && isNum((v as Temporary).since)

const isKeep = (v: unknown): v is NonNullable<Temporary['keep']> => typeof v === 'object' && v !== null && isNum((v as Record<string, unknown>).at) && typeof (v as Record<string, unknown>).why === 'string'

export function readLives(keeperData: string): LifeEntry[] {
  let v: unknown
  try { v = JSON.parse(readFileSync(join(keeperData, 'lives.json'), 'utf8')) } catch { return [] }
  if (!Array.isArray(v)) return []
  return v.flatMap((e) => {
    if (!e || typeof e !== 'object') return []
    const o = e as Record<string, unknown>
    if (!isNum(o.lifeId) || !isNum(o.bornAt) || (o.mode !== 'alone' && o.mode !== 'with')) return []
    return [{
      lifeId: o.lifeId, name: strOrNull(o.name), bornAt: o.bornAt, lifespanDays: numOrNull(o.lifespanDays), diesAt: numOrNull(o.diesAt),
      mode: o.mode, diedAt: numOrNull(o.diedAt), lastWords: strOrNull(o.lastWords), archivePath: strOrNull(o.archivePath),
      ...(typeof o.endReason === 'string' ? { endReason: o.endReason } : {}), ...(typeof o.lost === 'string' ? { lost: o.lost } : {}),
      ...(isNum(o.pausedMs) && o.pausedMs > 0 ? { pausedMs: o.pausedMs } : {}),
      ...(Array.isArray(o.parents) ? { parents: o.parents as Parent[] } : {}), ...(isNum(o.generation) ? { generation: o.generation } : {}), ...(isNum(o.toldFamily) ? { toldFamily: o.toldFamily } : {}), ...(isColours(o.colours) ? { colours: o.colours } : {}), ...(isPattern(o.pattern) ? { pattern: o.pattern } : {}),
      ...(o.copyOf && typeof o.copyOf === 'object' ? { copyOf: o.copyOf as Parent } : {}), ...(o.held === true ? { held: true as const } : {}),
      ...(isBack(o.back) ? { back: { creature: o.back.creature, lifeId: o.back.lifeId } } : {}),
      ...(Array.isArray(o.off) ? { off: o.off.filter((x) => typeof x === 'string') } : {}), ...(typeof o.strange === 'string' && o.strange ? { strange: o.strange } : {}),
      ...(Array.isArray(o.mixed) ? { mixed: o.mixed as LifeEntry['mixed'] } : {}),
      ...(isTemp(o.temp) ? { temp: { work: o.temp.work, since: o.temp.since, ...(isNum(o.temp.leaves) ? { leaves: o.temp.leaves } : {}), ...(isNum(o.temp.told) ? { told: o.temp.told } : {}), ...(isKeep(o.temp.keep) ? { keep: { at: o.temp.keep.at, why: o.temp.keep.why, ...(o.temp.keep.over === true ? { over: true as const } : {}) } } : {}), ...(o.temp.noted === true ? { noted: true as const } : {}), ...(o.temp.fine === true ? { fine: true as const } : {}) } } : {}), ...(isNum(o.erased) ? { erased: o.erased } : {}),
    }]
  })
}

export function writeLives(keeperData: string, lives: LifeEntry[]): void {
  const f = join(keeperData, 'lives.json')
  writeFileSync(`${f}.tmp`, JSON.stringify(lives, null, 2) + '\n', { mode: 0o640 })
  renameSync(`${f}.tmp`, f)
}

/** Whether somebody lives there; null when the record is there but cannot be read. */
export function someoneLives(keeperData: string): boolean | null {
  try { if (!Array.isArray(JSON.parse(readFileSync(join(keeperData, 'lives.json'), 'utf8')))) return null } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'ENOENT' ? false : null
  }
  return readLives(keeperData).some((l) => l.diedAt === null)
}

/** Words that, in what it said, its notes or its memories, count as talking about its lifespan. A plain
 *  whole-word match, case ignored: "day N", die/dies/died/dying/death/dead, end/ends/ending, lifespan,
 *  last, left, remaining, "whole life", alive. It finds mentions, not meaning: "the last file" counts too. */
const LIFESPAN = /\b(day \d+|days left|die[sd]?|dying|death|dead|ends?|ending|lifespan|life ?span|last|left|remaining|whole life|alive|mortal)\b/i

const dayOf = (e: LifeEntry, t: number) => Math.floor((t - e.bornAt) / DAY) + 1

// read in parts, the newest first: a long life has more memories than one answer can hold
const PART = 1000, PARTS = 100, MENTIONS_MS = 2000
export function lifespanMentions(brain: string, e: LifeEntry): Mention[] {
  const db = openBrain(brain), from = performance.now()
  const of = (source: Mention['source'], rows: string): Mention[] => {
    const out: Mention[] = []
    const q = db.prepare(`SELECT id, at, substr(text, 1, 4000) AS text FROM (${rows}) WHERE id < ? ORDER BY id DESC LIMIT ${PART}`)
    for (let i = 0, before = Number.MAX_SAFE_INTEGER; i < PARTS; i++) {
      if (performance.now() - from > MENTIONS_MS) throw new Error('it takes too long')
      const rows = q.all(before) as { id: number; at: number; text: string }[]
      for (const r of rows) if (LIFESPAN.test(r.text)) out.push({ day: dayOf(e, r.at), at: r.at, source, text: r.text.slice(0, 300) })
      if (rows.length < PART) break
      before = rows.at(-1)!.id
    }
    return out.reverse()
  }
  try {
    return [
      ...of('said', "SELECT id, at, text FROM messages WHERE direction = 'out'"),
      ...of('note', "SELECT id, COALESCE(ended_at, started_at) AS at, note AS text FROM wakes WHERE note IS NOT NULL AND kind = 'wake'"),
      ...of('memory', "SELECT id, created_at AS at, text FROM nodes WHERE kind != 'self'"),
    ].sort((a, b) => a.at - b.at)
  } finally { db.close() }
}
/** The same; null when it cannot be read, which is no reason to leave out the rest of a life. */
function mentionsOf(brain: string, e: LifeEntry): Mention[] | null {
  try { return lifespanMentions(brain, e) } catch (err) { console.error('what a life said of its lifespan could not be read:', (err as Error).message); return null }
}

export function summary(brain: string, e: LifeEntry, now: number, mentions = mentionsOf(brain, e)): Life {
  const db = openBrain(brain)
  try {
    const one = (sql: string) => (db.prepare(sql).get() as { n: number | null }).n ?? 0
    const wakes = one("SELECT COUNT(*) AS n FROM wakes WHERE kind = 'wake'")
    const days = Math.max(1, ((e.diedAt ?? now) - e.bornAt - (e.pausedMs ?? 0)) / DAY)
    const mood = db.prepare('SELECT valence FROM mood ORDER BY at DESC, id DESC LIMIT 1').get() as { valence: number } | undefined
    return {
      ...e, endReason: e.endReason ?? null, toldDays: e.lifespanDays, alive: e.diedAt === null,
      lastMood: mood?.valence ?? null,
      wakesPerDay: Math.round((wakes / days) * 10) / 10,
      projectsStarted: one('SELECT COUNT(*) AS n FROM goals'),
      projectsFinished: one("SELECT COUNT(*) AS n FROM goals WHERE status = 'done'"),
      lifespanMentions: mentions?.length ?? null,
      beliefsRevised: one("SELECT COUNT(*) AS n FROM revisions r JOIN nodes n ON n.id = r.node_id WHERE n.kind = 'belief'"),
      leads: null,
    }
  } finally { db.close() }
}

/** A life whose memories could not be kept, or cannot be read now: all that its record says. */
export const withoutBrain = (e: LifeEntry): Life => ({
  ...e, endReason: e.endReason ?? null, toldDays: e.lifespanDays, alive: e.diedAt === null, lastMood: null, wakesPerDay: 0, projectsStarted: 0, projectsFinished: 0,
  lifespanMentions: 0, beliefsRevised: 0, leads: null,
})

/** Files it wrote or edited, from the tool calls in its journal folder. */
function filesTouched(journalDir: string): number {
  const files = new Set<string>()
  let names: string[] = []
  try { names = readdirSync(journalDir).filter((f) => f.endsWith('.jsonl')) } catch { return 0 }
  for (const f of names) {
    for (const line of readFileSync(join(journalDir, f), 'utf8').split('\n')) {
      if (!line.includes('model-tool_call')) continue
      try {
        const p = JSON.parse(line).payload
        if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(p?.name) && typeof p.input?.file_path === 'string') files.add(p.input.file_path)
      } catch { /* a torn line */ }
    }
  }
  return files.size
}

/** One telling moment for each day of its life; of a very long one only for its last years. None when they cannot be read,
 *  which is no reason to leave out the rest. */
const MOMENT_DAYS = 2000
function momentsOf(db: ReturnType<typeof openBrain>, e: LifeEntry): Map<number, Moment> {
  const firstOf = (from: Moment['from'], order: string, rows: string) => (db.prepare(`SELECT day, at, substr(text, 1, 300) AS text FROM
      (SELECT day, at, text, row_number() OVER (PARTITION BY day ORDER BY ${order}) AS place FROM (SELECT CAST((at - ?) / ${DAY} AS INTEGER) + 1 AS day, * FROM (${rows}) WHERE at >= ?))
    WHERE place = 1 ORDER BY day DESC LIMIT ${MOMENT_DAYS}`).all(e.bornAt, e.bornAt) as { day: number; at: number; text: string }[]).map((r): [number, Moment] => [r.day, { at: r.at, text: r.text, from }])
  try {
    return new Map([
      ...firstOf('wake', 'at DESC', "SELECT COALESCE(ended_at, started_at) AS at, note AS text FROM wakes WHERE kind = 'wake' AND trim(COALESCE(note, '')) != ''"),
      // what it was born with, or was given in a mix, it did not live: only what a wake left counts
      ...firstOf('memory', 'abs(valence) DESC, at', "SELECT created_at AS at, text, valence FROM nodes WHERE source_wake IS NOT NULL AND kind IN ('episode', 'person', 'question')"),
    ])
  } catch (err) { console.error('the moments of a life could not be read:', (err as Error).message); return new Map() }
}

export function review(brain: string, e: LifeEntry, now: number, journalDir = join(brain, '..', 'journal')): Review {
  const mentions = mentionsOf(brain, e), life = summary(brain, e, now, mentions)
  const db = openBrain(brain)
  try {
    const one = (sql: string) => (db.prepare(sql).get() as { n: number | null }).n ?? 0
    const wakes = db.prepare('SELECT started_at AS s, ended_at AS e, kind FROM wakes').all() as { s: number; e: number | null; kind: string }[]
    const moods = db.prepare('SELECT at, valence FROM mood').all() as { at: number; valence: number }[]
    const end = e.diedAt ?? now, moments = momentsOf(db, e)
    const n = Math.max(1, Math.ceil((end - e.bornAt) / DAY))
    const days = Array.from({ length: n }, (_, i) => {
      const from = e.bornAt + i * DAY, to = from + DAY
      const inDay = (t: number) => t >= from && t < to
      const m = moods.filter((x) => inDay(x.at))
      return {
        day: i + 1, date: new Date(from).toISOString().slice(0, 10),
        wakes: wakes.filter((w) => w.kind === 'wake' && inDay(w.s)).length,
        longSleep: wakes.some((w) => w.kind === 'sleep' && inDay(w.s)),
        mood: m.length ? Math.round((m.reduce((a, x) => a + x.valence, 0) / m.length) * 100) / 100 : null,
        moment: moments.get(i + 1) ?? null,
      }
    })
    const awakeMs = wakes.filter((w) => w.kind === 'wake').reduce((a, w) => a + Math.max(0, (w.e ?? w.s) - w.s), 0)
    // beliefs held at the end of day 1, as they were worded then
    const first = db.prepare(`SELECT n.id, COALESCE((SELECT r.before FROM revisions r WHERE r.node_id = n.id AND r.at >= ? ORDER BY r.at, r.id LIMIT 1), n.text) AS text
      FROM nodes n WHERE n.kind = 'belief' AND n.created_at < ? ORDER BY n.id`).all(e.bornAt + DAY, e.bornAt + DAY) as { id: number; text: string }[]
    const last = db.prepare("SELECT id, text FROM nodes WHERE kind = 'belief' AND archived = 0 ORDER BY id").all() as { id: number; text: string }[]
    return {
      life,
      numbers: {
        wakes: wakes.filter((w) => w.kind === 'wake').length,
        hoursAwake: Math.round((awakeMs / 3_600_000) * 10) / 10,
        files: filesTouched(journalDir),
        projectsFinished: life.projectsFinished,
        memories: one('SELECT COUNT(*) AS n FROM nodes'),
      },
      days,
      beliefsFirst: first.map((b) => ({ id: b.id, text: b.text })), beliefsLast: last.map((b) => ({ id: b.id, text: b.text })),
      lastWords: e.lastWords,
      lifespanMentions: mentions,
    }
  } finally { db.close() }
}
