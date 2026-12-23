import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/** One life, as the helper keeps it in lives.json: written at birth, completed at death. */
export type LifeEntry = {
  lifeId: number; name: string | null; bornAt: number; lifespanDays: number | null; diesAt: number | null
  mode: 'alone' | 'with'; diedAt: number | null; lastWords: string | null; archivePath: string | null
  /** set when its life did not end on its own: 'ended by you' */
  endReason?: string
  /** what of it could not be kept, in words for the page */
  lost?: string
}
export type Life = Omit<LifeEntry, 'endReason'> & {
  endReason: string | null
  toldDays: number | null; alive: boolean; lastMood: number | null; wakesPerDay: number; projectsStarted: number; projectsFinished: number
  lifespanMentions: number; beliefsRevised: number; leads: number | null
}
export type Mention = { day: number; at: number; source: 'said' | 'note' | 'memory'; text: string }
export type Review = {
  life: Life
  numbers: { wakes: number; hoursAwake: number; files: number; projectsFinished: number; memories: number }
  days: { day: number; date: string; wakes: number; longSleep: boolean; mood: number | null }[]
  beliefsFirst: { id: number; text: string }[]; beliefsLast: { id: number; text: string }[]
  lastWords: string | null; lifespanMentions: Mention[]
}

const DAY = 86_400_000
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const numOrNull = (v: unknown) => (isNum(v) ? v : null)
const strOrNull = (v: unknown) => (typeof v === 'string' ? v : null)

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
    }]
  })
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

const open = (brain: string) => new DatabaseSync(brain, { readOnly: true })
const dayOf = (e: LifeEntry, t: number) => Math.floor((t - e.bornAt) / DAY) + 1

export function lifespanMentions(brain: string, e: LifeEntry): Mention[] {
  const db = open(brain)
  try {
    const rows = [
      ...(db.prepare("SELECT at, text FROM messages WHERE direction = 'out'").all() as { at: number; text: string }[]).map((r) => ({ ...r, source: 'said' as const })),
      ...(db.prepare("SELECT COALESCE(ended_at, started_at) AS at, note AS text FROM wakes WHERE note IS NOT NULL AND kind = 'wake'").all() as { at: number; text: string }[]).map((r) => ({ ...r, source: 'note' as const })),
      ...(db.prepare("SELECT created_at AS at, text FROM nodes WHERE kind != 'self'").all() as { at: number; text: string }[]).map((r) => ({ ...r, source: 'memory' as const })),
    ]
    return rows.filter((r) => LIFESPAN.test(r.text)).sort((a, b) => a.at - b.at)
      .map((r) => ({ day: dayOf(e, r.at), at: r.at, source: r.source, text: r.text.slice(0, 300) }))
  } finally { db.close() }
}

export function summary(brain: string, e: LifeEntry, now: number): Life {
  const db = open(brain)
  try {
    const one = (sql: string) => (db.prepare(sql).get() as { n: number | null }).n ?? 0
    const wakes = one("SELECT COUNT(*) AS n FROM wakes WHERE kind = 'wake'")
    const days = Math.max(1, ((e.diedAt ?? now) - e.bornAt) / DAY)
    const mood = db.prepare('SELECT valence FROM mood ORDER BY at DESC, id DESC LIMIT 1').get() as { valence: number } | undefined
    return {
      ...e, endReason: e.endReason ?? null, toldDays: e.lifespanDays, alive: e.diedAt === null,
      lastMood: mood?.valence ?? null,
      wakesPerDay: Math.round((wakes / days) * 10) / 10,
      projectsStarted: one('SELECT COUNT(*) AS n FROM goals'),
      projectsFinished: one("SELECT COUNT(*) AS n FROM goals WHERE status = 'done'"),
      lifespanMentions: lifespanMentions(brain, e).length,
      beliefsRevised: one("SELECT COUNT(*) AS n FROM revisions r JOIN nodes n ON n.id = r.node_id WHERE n.kind = 'belief'"),
      leads: null,
    }
  } finally { db.close() }
}

/** A life that has ended and whose memories could not be kept: all that its record says. */
export const withoutBrain = (e: LifeEntry): Life => ({
  ...e, endReason: e.endReason ?? null, toldDays: e.lifespanDays, alive: false, lastMood: null, wakesPerDay: 0, projectsStarted: 0, projectsFinished: 0,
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

export function review(brain: string, e: LifeEntry, now: number, journalDir = join(brain, '..', 'journal')): Review {
  const life = summary(brain, e, now)
  const db = open(brain)
  try {
    const one = (sql: string) => (db.prepare(sql).get() as { n: number | null }).n ?? 0
    const wakes = db.prepare('SELECT started_at AS s, ended_at AS e, kind FROM wakes').all() as { s: number; e: number | null; kind: string }[]
    const moods = db.prepare('SELECT at, valence FROM mood').all() as { at: number; valence: number }[]
    const end = e.diedAt ?? now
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
      lifespanMentions: lifespanMentions(brain, e),
    }
  } finally { db.close() }
}
