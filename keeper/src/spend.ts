import { DatabaseSync } from 'node:sqlite'
import { usd } from './money.ts'

/** The count of what paid models cost. Before a call is made, the most it can cost is set aside here; afterwards its real
 *  cost takes that place. In doubt it counts more, and what cannot be counted is an error, never an ok. */
export type Limits = { day: number; week: number } // nano-dollars
export type Share = { day: number | null; week: number | null } // nano-dollars
/** lab: what everything the lab does may cost in a day, whatever the model; null for a call that is not the lab's */
export type Ask = { model: string; creature: number; need: number; total: Limits; share: Share | null; held: Limits; lab?: number | null }
export type Room = { day: number; week: number; open: number } // left after everything set aside, not under 0; open: set aside for this model now, by anyone
/** busy: it would fit if the open calls cost nothing. more: the first midnight after which it fits, as things stand;
 *  if none brings enough, the one that ends what counts now */
export type Answer = { ok: true; id: number } | { ok: false; why: 'busy' | 'day' | 'week'; whose: 'model' | 'share' | 'lab'; more: number }
/** One day where the owner lives, and who spent what with which model; creature 0 is nobody. */
export type DaySpent = { start: number; end: number; of: { model: string; creature: number; lab: boolean; cost: number }[] }
export interface Spend {
  reserve(a: Ask): Answer
  /** null: the reserve is the cost, until a higher one is known. Otherwise only the first end of a call counts; a call it
   *  does not know is an error */
  settle(id: number, cost: number | null): void
  /** the call was never made */
  release(id: number): void
  room(a: Omit<Ask, 'need'>): Room
  /** null: it fits now. Otherwise the `more` that reserve would answer. Nothing is set aside */
  when(a: Ask): number | null
  /** broken: today's reserves kept without a known cost */
  totals(model: string, creature?: number): { day: number; week: number; broken: number }
  /** what the lab's calls cost today, with every model; `ends`: when that begins anew; `all`: what every call cost, also of a
   *  model that was removed since */
  lab(): { day: number; /** of it what no copy spent */ alone: number; open: number; broken: number; ends: number; all: number }
  /** everyone with a call for this model that counts today or this week: their totals add up to the model's */
  creatures(model: string): number[]
  /** every model with a call, among those still kept, that cost more than was set aside for it */
  overran(): string[]
  spentSince(creature: number, since: number): number
  /** what was spent on each of the last days, today last. `since`: the first call that is still kept */
  days(n: number): { since: number | null; days: DaySpent[] }
  close(): void
}

/** So many days can be looked back on: a few less than are kept. */
export const MAX_DAYS = 56
const KEEP_MS = 60 * 86_400_000, KEEP_ROWS = 20_000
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

const weekdays = new Map<string, Intl.DateTimeFormat>()
/** Day by day, not in steps of 24 hours: the clocks may change in it. */
function weekOf(now: number, zone: string): Span {
  let f = weekdays.get(zone)
  if (!f) weekdays.set(zone, (f = new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short' })))
  const monday = (t: number) => f.format(t) === 'Mon'
  const today = dayOf(now, zone)
  let { start, end } = today
  while (!monday(start)) start = dayOf(start - 1, zone).start
  while (!monday(end)) end = dayOf(end, zone).end
  return { start, end }
}

export const dayStart = (now: number, zone: string): number => dayOf(now, zone).start
export const dayEnd = (now: number, zone: string): number => dayOf(now, zone).end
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
      CREATE TABLE IF NOT EXISTS old_zones (kind TEXT NOT NULL, name TEXT NOT NULL, until INTEGER NOT NULL);`)
    // a file from before the lab had a limit of its own
    if (!db.prepare('PRAGMA table_info(calls)').all().some((c) => c.name === 'lab')) db.exec('ALTER TABLE calls ADD COLUMN lab INTEGER NOT NULL DEFAULT 0')
    db.exec('CREATE INDEX IF NOT EXISTS calls_lab_at ON calls (at) WHERE lab = 1')
    // whoever made these calls is gone: nobody knows what they cost
    db.exec('UPDATE calls SET cost = reserved, broken = 1 WHERE cost IS NULL')
    // the newest ones stay, however old they look: to a clock that runs far ahead, today's calls are old
    db.prepare('DELETE FROM calls WHERE at < ? AND id <= (SELECT id FROM calls ORDER BY id DESC LIMIT 1 OFFSET ?)').run(whole(now(), 'the time') - KEEP_MS, KEEP_ROWS)
  })

  const zoneRow = db.prepare('SELECT name FROM zone WHERE id = 1')
  const setZone = db.prepare('INSERT OR REPLACE INTO zone (id, name) VALUES (1, ?)')
  const addOld = db.prepare('INSERT INTO old_zones (kind, name, until) VALUES (?, ?, ?)')
  const oldZones = db.prepare('SELECT DISTINCT name FROM old_zones WHERE kind = ? AND until > ?')
  const newest = db.prepare('SELECT max(at) AS at FROM calls')
  const sums = db.prepare(`
    SELECT coalesce(sum(coalesce(cost, reserved)) FILTER (WHERE at >= $day), 0) AS day,
      coalesce(sum(coalesce(cost, reserved)) FILTER (WHERE at >= $week), 0) AS week,
      coalesce(sum(reserved) FILTER (WHERE cost IS NULL AND at >= $day), 0) AS openDay,
      coalesce(sum(reserved) FILTER (WHERE cost IS NULL AND at >= $week), 0) AS openWeek,
      coalesce(sum(cost) FILTER (WHERE broken = 1 AND at >= $day), 0) AS broken
    FROM calls WHERE model = $model AND at >= min($day, $week) AND ($creature IS NULL OR creature = $creature)`)
  const labSums = db.prepare(`
    SELECT coalesce(sum(coalesce(cost, reserved)), 0) AS day, coalesce(sum(coalesce(cost, reserved)) FILTER (WHERE creature = 0), 0) AS alone,
      coalesce(sum(reserved) FILTER (WHERE cost IS NULL), 0) AS open, coalesce(sum(cost) FILTER (WHERE broken = 1), 0) AS broken
    FROM calls WHERE lab = 1 AND at >= ?`)
  const allSum = db.prepare('SELECT coalesce(sum(coalesce(cost, reserved)), 0) AS n FROM calls WHERE at >= ?')
  const who = db.prepare('SELECT DISTINCT creature FROM calls WHERE model = ? AND at >= ? ORDER BY creature')
  const openNow = db.prepare('SELECT coalesce(sum(reserved), 0) AS n FROM calls WHERE model = ? AND cost IS NULL')
  const insert = db.prepare('INSERT INTO calls (at, model, creature, reserved, lab) VALUES (?, ?, ?, ?, ?)')
  const one = db.prepare('SELECT model, reserved, cost, broken FROM calls WHERE id = ?')
  const end = db.prepare('UPDATE calls SET cost = ?, broken = ? WHERE id = ?')
  const remove = db.prepare('DELETE FROM calls WHERE id = ? AND cost IS NULL')
  const since = db.prepare('SELECT coalesce(sum(coalesce(cost, reserved)), 0) AS n FROM calls WHERE creature = ? AND at >= ?')

  const oldest = db.prepare('SELECT min(at) AS at FROM calls')
  // by quarters of an hour: every midnight of every zone is at the end of one
  const quarters = db.prepare('SELECT at / 900000 AS quarter, model, creature, lab, sum(coalesce(cost, reserved)) AS cost FROM calls WHERE at >= ? GROUP BY 1, 2, 3, 4 ORDER BY 1')

  const known = new Map<string, { day: Span; week: Span }>()
  const spansIn = (t: number, zone: string) => {
    let s = known.get(zone)
    const over = (x: Span) => t < x.start || t >= x.end
    // a refusal goes through the days of a week, and the week is the slow one to find
    if (!s || over(s.day)) known.set(zone, (s = { day: dayOf(t, zone), week: !s || over(s.week) ? weekOf(t, zone) : s.week }))
    return s
  }

  /** What counts as today and this week. After a change of zone the old day and week go on beside the new ones until
   *  they would have ended: a midnight that is moved must not bring money. Kept is the name of the old zone, not when its
   *  day began: the clock may be wrong when the change is noticed. For the same reason it goes on at least until the day
   *  of the newest call has ended. */
  const spans = (t: number, zone: string): { day: Span; week: Span; ends: number[] } => {
    const each = (kind: 'day' | 'week') => [zone, ...(oldZones.all(kind, t) as { name: string }[]).map((z) => z.name)].map((z) => spansIn(t, z)[kind])
    const all = (e: Span[]): Span => ({ start: Math.min(...e.map((s) => s.start)), end: Math.max(...e.map((s) => s.end)) })
    const day = each('day'), week = each('week')
    return { day: all(day), week: all(week), ends: [...day, ...week].map((s) => s.end).sort((a, b) => a - b) }
  }

  /** The time and the zone now; a change of zone is written down. */
  const present = (): { t: number; zone: string } => {
    const t = whole(now(), 'the time'), zone = o.zone()
    const was = (zoneRow.get() as { name: string } | undefined)?.name
    if (was !== zone) {
      spansIn(t, zone) // one that does not exist throws here
      if (was !== undefined) {
        const upTo = Math.max(t, (newest.get() as { at: number | null }).at ?? 0)
        addOld.run('day', was, dayOf(upTo, was).end)
        addOld.run('week', was, weekOf(upTo, was).end)
      }
      setZone.run(zone)
    }
    return { t, zone }
  }
  const counting = () => { const { t, zone } = present(); return spans(t, zone) }

  const labSum = (from: number) => labSums.get(from) as { day: number; alone: number; open: number; broken: number }

  type Sums = { day: number; week: number; openDay: number; openWeek: number; broken: number }
  // no upper end: what was written while the clock ran ahead still counts when it is put right
  const sum = (s: { day: Span; week: Span }, model: string, creature: number | null) =>
    sums.get({ $day: s.day.start, $week: s.week.start, $model: model, $creature: creature }) as Sums

  /** Each limit that applies and what is left under it. The week first: when both are used up, midnight brings nothing. */
  const lefts = (a: Omit<Ask, 'need'>, s: { day: Span; week: Span }) => {
    const held = { day: whole(a.held.day, 'held'), week: whole(a.held.week, 'held') }
    const all = sum(s, a.model, null)
    const own = sum(s, a.model, whole(a.creature, 'the creature'))
    const lab = a.lab == null ? [] : (() => { const by = labSum(s.day.start); return [{ why: 'day' as const, whose: 'lab' as const, left: whole(a.lab, 'a limit') - by.day, open: by.open, more: s.day.end }] })()
    return [...(['week', 'day'] as const).flatMap((why) => {
      const line = (whose: 'model' | 'share', limit: number, by: Sums) =>
        ({ why, whose, left: whole(limit, 'a limit') - by[why], open: why === 'day' ? by.openDay : by.openWeek, more: s[why].end })
      const share = a.share ? a.share[why] : null
      const total = line('model', a.total[why], all)
      return [{ ...total, left: total.left - held[why] }, ...(share === null ? [] : [line('share', share, own)])]
    }), ...lab]
  }

  /** Why a call does not fit now, and when it will; null when it does. */
  const refusal = (a: Ask, t: number, zone: string): Extract<Answer, { ok: false }> | null => {
    const need = whole(a.need, 'what a call needs')
    const at = spans(t, zone)
    const over = lefts(a, at).filter((l) => need > l.left)
    if (!over.length) return null
    const paid = over.find((l) => need > l.left + l.open)
    const { why, whose, more } = paid ?? over[0]
    const no = { ok: false, why: paid ? why : 'busy', whose } as const
    // What counts changes only where a day or a week of a counting zone ends, so from one end to the next. The days
    // between count too: a call from ahead of the clock is over with its own day. It always moves on, since the day that
    // holds a moment ends after it
    const last = Math.max(...at.ends)
    for (let e = at.ends[0]; e <= last;) {
      const then = spans(e, zone)
      if (lefts(a, then).every((l) => need <= l.left)) return { ...no, more: e }
      e = then.ends[0]
    }
    return { ...no, more }
  }

  return {
    reserve: (a) => alone(() => {
      const { t, zone } = present()
      return refusal(a, t, zone) ?? { ok: true, id: Number(insert.run(t, a.model, a.creature, a.need, a.lab == null ? 0 : 1).lastInsertRowid) }
    }),

    when: (a) => alone(() => {
      const { t, zone } = present()
      return refusal(a, t, zone)?.more ?? null
    }),

    settle(id, cost) {
      const above = alone(() => {
        const call = one.get(id) as { model: string; reserved: number; cost: number | null; broken: number } | undefined
        if (!call) throw new Error(`no such call: ${id}`)
        // by its type first: '' and false would pass as 0. Before it is rounded: so would -0.5
        const real = typeof cost === 'number' && cost >= 0 ? Math.ceil(cost) : NaN
        const good = Number.isSafeInteger(real)
        if (call.cost !== null && !(call.broken && good && real > call.cost)) return null
        end.run(good ? real : call.reserved, good ? 0 : 1, id)
        return good && real > call.reserved ? { model: call.model, real } : null
      })
      if (above) console.log(`${above.model}: a call cost $${usd(above.real)}, more than was set aside for it`)
    },

    release(id) { remove.run(id) },

    room: (a) => alone(() => {
      const all = lefts(a, counting())
      const least = (why: 'day' | 'week') => Math.max(0, Math.min(...all.filter((l) => l.why === why).map((l) => l.left)))
      // what the lab has open with another model may be in the way too
      return { day: least('day'), week: least('week'), open: (openNow.get(a.model) as { n: number }).n + (a.lab == null ? 0 : labSum(0).open) }
    }),

    totals: (model, creature) => alone(() => {
      const { day, week, broken } = sum(counting(), model, creature ?? null)
      return { day, week, broken }
    }),

    lab: () => alone(() => { const { day } = counting(); return { ...labSum(day.start), ends: day.end, all: (allSum.get(day.start) as { n: number }).n } }),

    creatures: (model) => alone(() => {
      const { day, week } = counting()
      return (who.all(model, Math.min(day.start, week.start)) as { creature: number }[]).map((r) => r.creature)
    }),

    overran: () => (db.prepare('SELECT DISTINCT model FROM calls WHERE cost > reserved ORDER BY model').all() as { model: string }[]).map((r) => r.model),

    spentSince: (creature, from) => (since.get(whole(creature, 'the creature'), whole(from, 'the time')) as { n: number }).n,

    days: (n) => alone(() => {
      if (!Number.isInteger(n) || n < 1 || n > MAX_DAYS) throw new RangeError(`that many days are not kept: ${n}`)
      const { t, zone } = present(), days: DaySpent[] = []
      for (let s = dayOf(t, zone); ; s = dayOf(s.start - 1, zone)) { days.unshift({ ...s, of: [] }); if (days.length === n) break }
      const by = new Map<string, DaySpent['of'][number]>()
      let i = 0
      for (const r of quarters.all(days[0]!.start) as { quarter: number; model: string; creature: number; lab: number; cost: number }[]) {
        // they come in the order of time; what a clock that ran ahead wrote counts as today, as it does for the limits
        while (i < n - 1 && r.quarter * 900_000 >= days[i]!.end) i++
        const key = JSON.stringify([i, r.model, r.creature, r.lab]), had = by.get(key)
        if (had) had.cost += r.cost
        else { const one = { model: r.model, creature: r.creature, lab: r.lab === 1, cost: r.cost }; by.set(key, one); days[i]!.of.push(one) }
      }
      return { since: (oldest.get() as { at: number | null }).at, days }
    }),

    close: () => db.close(),
  }
}
