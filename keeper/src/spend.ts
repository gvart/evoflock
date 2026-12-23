import { DatabaseSync } from 'node:sqlite'
import { usd } from './money.ts'

/** The count of what paid models cost. Before a call is made, the most it can cost is set aside here; afterwards its real
 *  cost takes that place. In doubt it counts more, and what cannot be counted is an error, never an ok. */
export type Limits = { day: number; week: number } // nano-dollars
export type Share = { day: number | null; week: number | null } // nano-dollars
export type Ask = { model: string; creature: number; need: number; total: Limits; share: Share | null; held: Limits }
export type Room = { day: number; week: number; open: number } // left after everything set aside, not under 0; open: set aside for this model now, by anyone
/** busy: it would fit if the open calls cost nothing. more: when what counts now no longer does */
export type Answer = { ok: true; id: number } | { ok: false; why: 'busy' | 'day' | 'week'; whose: 'model' | 'share'; more: number }
export interface Spend {
  reserve(a: Ask): Answer
  /** null: the reserve is the cost. Only the first end of a call counts; a call it does not know is an error */
  settle(id: number, cost: number | null): void
  /** the call was never made */
  release(id: number): void
  room(a: Omit<Ask, 'need'>): Room
  /** broken: today's reserves kept without a known cost */
  totals(model: string, creature?: number): { day: number; week: number; broken: number }
  spentSince(creature: number, since: number): number
  close(): void
}

const KEEP_MS = 60 * 86_400_000
type Span = { start: number; end: number }

const formatters = new Map<string, Intl.DateTimeFormat>()
/** localDay of the engine (engine/src/mind.ts), which is not there where this runs. */
function dayOf(now: number, zone: string): Span {
  let f = formatters.get(zone)
  if (!f) formatters.set(zone, (f = new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })))
  const minute = Math.floor(now / 60_000)
  const date = (m: number) => f.format(m * 60_000)
  // the first minute in (from, to] for which `is` holds
  const first = (from: number, to: number, is: (m: number) => boolean) => {
    while (to - from > 1) {
      const mid = Math.floor((from + to) / 2)
      if (is(mid)) to = mid
      else from = mid
    }
    return to * 60_000
  }
  const today = date(minute)
  const most = 26 * 60
  return { start: first(minute - most, minute, (m) => date(m) === today), end: first(minute, minute + most, (m) => date(m) !== today) }
}

/** Day by day, not in steps of 24 hours: the clocks may change in it. */
function weekOf(now: number, zone: string): Span {
  const weekday = new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short' })
  const monday = (t: number) => weekday.format(t) === 'Mon'
  const today = dayOf(now, zone)
  let { start, end } = today
  while (!monday(start)) start = dayOf(start - 1, zone).start
  while (!monday(end)) end = dayOf(end, zone).end
  return { start, end }
}

export const dayStart = (now: number, zone: string): number => dayOf(now, zone).start
export const weekStart = (now: number, zone: string): number => weekOf(now, zone).start // Monday

/** NaN is neither over a limit nor under it, so it must not get as far as a comparison. */
function whole(n: number, what: string): number {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`${what} is not a whole number from 0: ${n}`)
  return n
}

export function openSpend(file: string, o: { zone(): string; now?(): number }): Spend {
  const now = o.now ?? Date.now
  const db = new DatabaseSync(file)
  // Only one process uses the file, so nobody should ever wait. If one does, it holds up every call of the relay: after
  // two seconds SQLite throws, and the call is not made.
  // EXTRA: with FULL, a power cut just after a reserve can bring back the removed journal, and with it the time before the reserve
  db.exec('PRAGMA busy_timeout = 2000; PRAGMA journal_mode = DELETE; PRAGMA synchronous = EXTRA')

  /** Everything that decides or writes holds the file from its first read on. */
  const alone = <T>(fn: () => T): T => {
    db.exec('BEGIN IMMEDIATE')
    try {
      const r = fn()
      db.exec('COMMIT')
      return r
    } catch (err) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw err
    }
  }

  alone(() => {
    // AUTOINCREMENT: the number of a released call is never given to another
    db.exec(`
      CREATE TABLE IF NOT EXISTS calls (
        id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, model TEXT NOT NULL, creature INTEGER NOT NULL,
        reserved INTEGER NOT NULL, cost INTEGER, broken INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS calls_model_at ON calls (model, at);
      CREATE INDEX IF NOT EXISTS calls_creature_at ON calls (creature, at);
      CREATE TABLE IF NOT EXISTS zone (id INTEGER PRIMARY KEY CHECK (id = 1), name TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS old_spans (kind TEXT NOT NULL, start INTEGER NOT NULL, until INTEGER NOT NULL);`)
    // whoever made these calls is gone: nobody knows what they cost
    db.exec('UPDATE calls SET cost = reserved, broken = 1 WHERE cost IS NULL')
    // by the newest call too: a clock that runs far ahead would delete what counts today
    db.prepare('DELETE FROM calls WHERE at < min(?, (SELECT max(at) FROM calls)) - ?').run(whole(now(), 'the time'), KEEP_MS)
  })

  const zoneRow = db.prepare('SELECT name FROM zone WHERE id = 1')
  const setZone = db.prepare('INSERT OR REPLACE INTO zone (id, name) VALUES (1, ?)')
  const addOld = db.prepare('INSERT INTO old_spans (kind, start, until) VALUES (?, ?, ?)')
  const oldSpans = db.prepare('SELECT min(start) AS start, max(until) AS until FROM old_spans WHERE kind = ? AND until > ?')
  const sums = db.prepare(`
    SELECT coalesce(sum(coalesce(cost, reserved)) FILTER (WHERE at >= $day), 0) AS day,
      coalesce(sum(coalesce(cost, reserved)) FILTER (WHERE at >= $week), 0) AS week,
      coalesce(sum(reserved) FILTER (WHERE cost IS NULL AND at >= $day), 0) AS openDay,
      coalesce(sum(reserved) FILTER (WHERE cost IS NULL AND at >= $week), 0) AS openWeek,
      coalesce(sum(cost) FILTER (WHERE broken = 1 AND at >= $day), 0) AS broken
    FROM calls WHERE model = $model AND at >= min($day, $week) AND ($creature IS NULL OR creature = $creature)`)
  const openNow = db.prepare('SELECT coalesce(sum(reserved), 0) AS n FROM calls WHERE model = ? AND cost IS NULL')
  const insert = db.prepare('INSERT INTO calls (at, model, creature, reserved) VALUES (?, ?, ?, ?)')
  const one = db.prepare('SELECT model, reserved, cost FROM calls WHERE id = ?')
  const end = db.prepare('UPDATE calls SET cost = ?, broken = ? WHERE id = ?')
  const remove = db.prepare('DELETE FROM calls WHERE id = ? AND cost IS NULL')
  const since = db.prepare('SELECT coalesce(sum(coalesce(cost, reserved)), 0) AS n FROM calls WHERE creature = ? AND at >= ?')

  let last: { zone: string; day: Span; week: Span } | null = null
  const spansIn = (t: number, zone: string) => {
    if (last?.zone !== zone || t < last.day.start || t >= last.day.end) last = { zone, day: dayOf(t, zone), week: weekOf(t, zone) }
    return last
  }

  /** What counts as today and this week. After a change of zone the old day and week go on beside the new ones until
   *  they would have ended: a midnight that is moved must not bring money. */
  const spans = (t: number): { day: Span; week: Span } => {
    const zone = o.zone()
    const { day, week } = spansIn(t, zone)
    const was = (zoneRow.get() as { name: string } | undefined)?.name
    if (was !== zone) {
      if (was !== undefined) for (const [kind, s] of [['day', dayOf(t, was)], ['week', weekOf(t, was)]] as const) addOld.run(kind, s.start, s.end)
      setZone.run(zone)
    }
    const both = (kind: string, s: Span): Span => {
      const old = oldSpans.get(kind, t) as { start: number | null; until: number | null }
      return old.start === null || old.until === null ? s : { start: Math.min(s.start, old.start), end: Math.max(s.end, old.until) }
    }
    return { day: both('day', day), week: both('week', week) }
  }

  type Sums = { day: number; week: number; openDay: number; openWeek: number; broken: number }
  // no upper end: what was written while the clock ran ahead still counts when it is put right
  const sum = (s: { day: Span; week: Span }, model: string, creature: number | null) =>
    sums.get({ $day: s.day.start, $week: s.week.start, $model: model, $creature: creature }) as Sums

  /** Each limit that applies and what is left under it. The week first: when both are used up, midnight brings nothing. */
  const lefts = (a: Omit<Ask, 'need'>, s: { day: Span; week: Span }) => {
    const held = { day: whole(a.held.day, 'held'), week: whole(a.held.week, 'held') }
    const all = sum(s, a.model, null)
    const own = sum(s, a.model, whole(a.creature, 'the creature'))
    return (['week', 'day'] as const).flatMap((why) => {
      const line = (whose: 'model' | 'share', limit: number, by: Sums) =>
        ({ why, whose, left: whole(limit, 'a limit') - by[why], open: why === 'day' ? by.openDay : by.openWeek, more: s[why].end })
      const share = a.share ? a.share[why] : null
      const total = line('model', a.total[why], all)
      return [{ ...total, left: total.left - held[why] }, ...(share === null ? [] : [line('share', share, own)])]
    })
  }

  return {
    reserve: (a) => alone(() => {
      const t = whole(now(), 'the time')
      const need = whole(a.need, 'what a call needs')
      const over = lefts(a, spans(t)).filter((l) => need > l.left)
      if (!over.length) return { ok: true, id: Number(insert.run(t, a.model, a.creature, need).lastInsertRowid) }
      const paid = over.find((l) => need > l.left + l.open)
      const { why, whose, more } = paid ?? over[0]
      return { ok: false, why: paid ? why : 'busy', whose, more }
    }),

    settle(id, cost) {
      const above = alone(() => {
        const call = one.get(id) as { model: string; reserved: number; cost: number | null } | undefined
        if (!call) throw new Error(`no such call: ${id}`)
        if (call.cost !== null) return null
        // before it is rounded: -0.5 would become 0
        const real = cost !== null && cost >= 0 ? Math.ceil(cost) : NaN
        const known = Number.isSafeInteger(real)
        end.run(known ? real : call.reserved, known ? 0 : 1, id)
        return known && real > call.reserved ? { model: call.model, real } : null
      })
      if (above) console.log(`${above.model}: a call cost $${usd(above.real)}, more than was set aside for it`)
    },

    release(id) { remove.run(id) },

    room: (a) => alone(() => {
      const all = lefts(a, spans(whole(now(), 'the time')))
      const least = (why: 'day' | 'week') => Math.max(0, Math.min(...all.filter((l) => l.why === why).map((l) => l.left)))
      return { day: least('day'), week: least('week'), open: (openNow.get(a.model) as { n: number }).n }
    }),

    totals: (model, creature) => alone(() => {
      const { day, week, broken } = sum(spans(whole(now(), 'the time')), model, creature ?? null)
      return { day, week, broken }
    }),

    spentSince: (creature, from) => (since.get(whole(creature, 'the creature'), whole(from, 'the time')) as { n: number }).n,

    close: () => db.close(),
  }
}
