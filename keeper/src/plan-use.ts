import type { BrainDb } from './brain-read.ts'

/** What an agent used, by what it thinks with. A plan is paid by the month: there a wake has no price, although Claude Code
 *  reckons one, and what counts is which part of the plan's five hours and of its week it took. The engine keeps with each
 *  wake how it is paid (`pays`), so one that changed its model has some of each. */

export type Pays = 'plan' | 'money' | 'time'
/** Parts of the plan, 0 to 1. `five` and `week`: used by it alone since they began; `fiveOf`, `weekOf`: what it may use of them. */
export type PlanSpent = { /** of the week, since midnight */ today: number; /** an earlier day of it; null before three of them */ usual: number | null; five: number; fiveOf: number; week: number; weekOf: number }

const HOUR = 3_600_000, DAY = 24 * HOUR
/** So many days back a day is held against, and so few are not enough to say what is usual. */
const USUAL_DAYS = 14, USUAL_MIN = 3
const isPays = (v: unknown): v is Pays => v === 'plan' || v === 'money' || v === 'time'
const OTHER = "id IN (SELECT value FROM json_each((SELECT CASE WHEN json_valid(value) THEN value ELSE '[]' END FROM state WHERE key = 'otherWakes')))"
const json = (v: unknown): Record<string, any> => { try { const o = JSON.parse(String(v)); return o && typeof o === 'object' ? o : {} } catch { return {} } }
const state = (db: BrainDb, key: string) => db.prepare('SELECT value FROM state WHERE key = ?').get(key)?.value ?? null
const num = (v: unknown) => { const n = Number(v); return v !== null && Number.isFinite(n) ? n : 0 }

/** How its wakes with Claude are paid, by the newest that says so. One from before the engine kept it had a plan. */
function claudePays(db: BrainDb): Pays {
  if (!hasPays(db)) return 'plan'
  const p = db.prepare(`SELECT pays FROM wakes WHERE pays IS NOT NULL AND kind = 'wake' AND NOT ${OTHER} ORDER BY id DESC LIMIT 1`).get()?.pays
  return isPays(p) ? p : 'plan'
}
const hasPays = (db: BrainDb) => db.prepare("SELECT 1 AS y FROM pragma_table_info('wakes') WHERE name = 'pays'").get() !== undefined
/** How it is paid what it thinks with now. */
export function paysNow(db: BrainDb): Pays {
  const mind = json(state(db, 'mind'))
  return mind.via === 'relay' ? (mind.limit?.kind === 'time' ? 'time' : 'money') : claudePays(db)
}
/** How a row of `wakes` is paid, as SQL; also for those from before it was kept. */
export function paysOf(db: BrainDb): string {
  const mind = json(state(db, 'mind')), other = mind.via === 'relay' && mind.limit?.kind === 'time' ? 'time' : 'money'
  const old = `CASE WHEN ${OTHER} THEN '${other}' ELSE '${claudePays(db)}' END`
  return hasPays(db) ? `COALESCE(pays, ${old})` : old
}

type Used = { today: number; usual: number | null }
/** What it used since midnight and on an earlier day, of one kind; `sum` is what is added up. A day counts from the first such wake on. */
function used(db: BrainDb, kind: Pays, sum: 'cost_usd' | 'week_delta', midnight: number): Used {
  const r = db.prepare(`SELECT COALESCE(SUM(CASE WHEN at >= ? THEN n END), 0) AS today, COALESCE(SUM(CASE WHEN at < ? AND at >= ? THEN n END), 0) AS before, MIN(started_at) AS first
    FROM (SELECT COALESCE(ended_at, started_at) AS at, started_at, ${sum} AS n, ${paysOf(db)} AS paid FROM wakes) WHERE paid = '${kind}'`).get(midnight, midnight, midnight - USUAL_DAYS * DAY)
  const days = r?.first == null ? 0 : Math.min(USUAL_DAYS, Math.floor((midnight - Number(r.first)) / DAY))
  return { today: num(r?.today), usual: days >= USUAL_MIN ? num(r?.before) / days : null }
}
/** What its wakes cost that are paid by use. */
export const moneySpent = (db: BrainDb, midnight: number): Used => used(db, 'money', 'cost_usd', midnight)
/** What it used of the plan. `may`: its limits, as its engine has them. */
export function planSpent(db: BrainDb, now: number, midnight: number, may: { quota: { fiveHour: number; week: number }; weeklyReserve: number }): PlanSpent {
  const u = json(state(db, 'usage')), open = (w: unknown) => num((w as { resetsAt?: unknown } | undefined)?.resetsAt) > now
  return {
    ...used(db, 'plan', 'week_delta', midnight),
    // the numbers it keeps are from before, once that time is over
    five: open(u.fiveHour) ? num(state(db, 'ownFive')) : 0, fiveOf: may.quota.fiveHour,
    // all together stop at the reserve, whatever its own part is
    week: open(u.week) ? num(state(db, 'ownWeek')) : 0, weekOf: Math.min(may.quota.week, may.weeklyReserve),
  }
}

/** What a stretch of work took beside what the relay counts: `usd` with a key of its own, `week` of the plan, and `ms` awake
 *  where neither says anything: a model without a price, or a plan that did not say how much of it is used. `open`: a wake of
 *  it still runs, and only its end says what it took. */
export type StretchUse = { usd: number; week: number; ms: number; open: boolean; /** some of it was on a plan */ plan: boolean }
export function stretchUse(db: BrainDb, w: { from: number; to: number | null }, now: number): StretchUse {
  const to = w.to ?? now, seen = num(json(state(db, 'usage')).at)
  const rows = db.prepare(`SELECT started_at AS a, ended_at AS b, cost_usd AS usd, week_delta AS week, ${paysOf(db)} AS paid, ${OTHER} AS other FROM wakes WHERE started_at < ? AND COALESCE(ended_at, ?) > ?`).all(to, now, w.from)
  const out: StretchUse = { usd: 0, week: 0, ms: 0, open: false, plan: false }
  for (const r of rows) {
    const a = num(r.a), b = r.b === null ? now : num(r.b), ms = Math.max(0, Math.min(to, b) - Math.max(w.from, a)), part = b > a ? ms / (b - a) : 0
    if (r.b === null) out.open = true
    if (r.paid === 'plan') { out.plan = true; if (seen >= a) out.week += num(r.week) * part; else out.ms += ms }
    else if (r.paid === 'time') out.ms += ms
    // what goes through the relay is counted there
    else if (!r.other) out.usd += num(r.usd) * part
  }
  return out
}
