import { request as httpRequest, type IncomingMessage } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { IN_US } from './format-messages.ts'
import { inputBound, Refused, THEIRS, type Checked, type Last } from './formats.ts'
import { earlier, formatOf, givens, labLimit, limitOf, moneyTrouble, nanoLimit, readDesk, readModels, sizesOf, type ModelEntry } from './models.ts'
import { CAP, capFor, FLOOR, most, usd, type Price } from './money.ts'
import type { RelayOptions } from './relay.ts'
import { dayStart, weekStart, type Ask, type Limits, type Room, type Spend } from './spend.ts'

/** What the relay says about money. */
export const PAID = {
  day: 'The money for today is used up. More comes at midnight.', week: 'The money for this week is used up. More comes on Monday.',
  big: 'One answer from this model costs more than its limit allows.', busy: 'The model is busy. Try again in a few minutes.',
  broken: 'The model does not answer properly at the moment. Try again later.', clock: 'The time on this computer is not right yet. Try again in a few minutes.',
  away: 'The model cannot be used at the moment. Try again in a few minutes.', price: 'The model cannot be used at the moment: its price is not known.',
  lab: 'The lab has used its money for today. More comes at midnight.',
  dateless: 'The model\'s server does not tell the time, so its cost cannot be counted.', credit: THEIRS.credit, error: THEIRS.error,
}

const MINUTE = 60_000
const MAX_LINES = 5
// a test asks for a short answer
const TEST_CAP = 1000
const PAUSE_MS = 10 * MINUTE
// how long an answer to /v1/left holds, and a refusal for money: each one goes over every call of the week
const HOLDS_MS = 1000
// how long the last bill is not trusted after a call that did so broke off
const DOUBT_MS = 24 * 60 * MINUTE
/** The length of a last wake: the money held for it opens this long before the end. */
export const LAST_WAKE_MS = 15 * MINUTE
// how far this computer's time may be from the provider's, and how far it may jump before it is compared again
const APART_MS = 5 * MINUTE, JUMP_MS = MINUTE

export type End = 'free' | 'kept' | 'cut' | number // nothing was sent, or the provider refused it; nobody knows what it cost; the same, since we ended it; nano-dollars
/** A call that was let through: the longest answer it may have, and what happens when it is over. Only the first end counts. */
export type Paid = { cap: number; price: Price; end(how: End, used?: Pick<Last, 'prompt' | 'output'>): void }

/** Writes lines to the journal, of one kind only a few a minute: a creature can make as many as it likes. */
export function fewLines(mono: () => number) {
  const kinds = new Map<string, { since: number; n: number }>()
  return (kind: string, line: string, to: (s: string) => void = console.log) => {
    let k = kinds.get(kind)
    if (!k || mono() - k.since >= MINUTE) {
      if (k && k.n > MAX_LINES) to(`${kind}: ${k.n - MAX_LINES} more like these in a minute`)
      kinds.set(kind, (k = { since: mono(), n: 0 }))
    }
    if (++k.n <= MAX_LINES) to(line)
  }
}

/** Why a call does not fit, where the room alone shows it for sure: also if every open call cost nothing. Null: it fits, or
 *  only the count can say. The week first, as there. */
export function plainNo(r: Room, need: number): 'day' | 'week' | null {
  if (need > r.week + r.open) return 'week'
  return need > r.day + r.open && need <= r.week ? 'day' : null
}

const dearest = (p: Price, input: number, cap: number, margin = 1) => Math.ceil(most(p, input, cap) * margin)

/** Everything about money. It decides without an await between the check and the amount set aside. */
export function makeTill(o: RelayOptions) {
  const { now, mono } = o.clock ?? { now: Date.now, mono: () => performance.now() }
  const { spend } = o
  const few = fewLines(mono)
  let closed = false

  // by server: how far the two clocks were apart when its time was the same as ours
  const agreed = new Map<string, number>()
  const comparing = new Map<string, Promise<string | null>>()
  const right = (base: string) => Math.abs(now() - mono() - (agreed.get(base) ?? NaN)) <= JUMP_MS
  /** Compares the time with the one an answer of this server names. Age: how long that answer was kept on its way. */
  function compare(base: string, r: IncomingMessage): boolean {
    const theirs = Date.parse(r.headers.date ?? '') + (Number(r.headers.age ?? 0) || 0) * 1000
    const ok = Math.abs(now() - theirs) <= APART_MS
    if (ok) agreed.set(base, now() - mono())
    else agreed.delete(base)
    return ok
  }
  /** Asks a server for its time, without a key. Null: it is the same as ours; else why no paid call can be made. */
  const askTime = (base: string): Promise<string | null> => {
    const running = comparing.get(base) ?? new Promise<string | null>((resolve) => {
      const url = new URL(`${o.reach?.(base) ?? base}/models`)
      const q = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, { method: 'HEAD', agent: false, headers: { 'cache-control': 'no-cache' } })
      const timer = setTimeout(() => q.destroy(), 10_000)
      q.on('response', (r) => { resolve(compare(base, r) ? null : r.headers.date ? PAID.clock : PAID.dateless); r.resume(); q.destroy() })
      q.on('error', () => {})
      q.on('close', () => { clearTimeout(timer); resolve(PAID.clock) })
      q.end()
    }).catch(() => PAID.clock).then((no) => {
      comparing.delete(base)
      if (no) few('no paid call', `no paid call is made: ${no === PAID.dateless ? 'the server of a model with a price names no time' : 'the time here is not the one a provider names, or it does not answer'}`, console.error)
      return no
    })
    comparing.set(base, running)
    return running
  }

  /** The limits of a model and what of them is kept for last wakes, as they are for this creature; null for nobody. */
  function limits(m: ModelEntry, creature: number | null, lab = false): Omit<Ask, 'need'> {
    const t = now()
    const { timeZone } = readDesk(o.dir)
    const total: Limits = { day: nanoLimit(m.money!.day), week: nanoLimit(m.money!.week) }
    const hold = Math.min(sizesOf(m).hold, Math.floor(total.day / 4))
    const held: Limits = { day: 0, week: 0 }
    let share: Ask['share'] = null
    let mine = 0
    for (const [id, g] of givens(o.dir)) {
      if (id === creature) {
        // a wake that runs may still call the model it had before, with the limit it had with it
        const l = limitOf(m, g.model === m.id ? g : earlier(g).find((b) => b.model === m.id) ?? {})
        if (l?.kind !== 'money') throw new Error('a creature has no limit in money for a model that has one')
        share = { day: l.day === null ? null : nanoLimit(l.day), week: l.week === null ? null : nanoLimit(l.week) }
      }
      const end = g.lifeEnds
      if (g.model !== m.id || end === undefined || end <= t || end - t > 8 * 24 * 60 * MINUTE) continue
      if (id === creature && t >= end - LAST_WAKE_MS) { mine = hold; continue }
      // a last wake may begin on the day before
      const holds = (start: typeof dayStart) => [end - LAST_WAKE_MS, end].some((x) => start(x, timeZone) === start(t, timeZone))
      if (holds(dayStart)) held.day += hold
      if (holds(weekStart)) held.week += hold
    }
    const more = (n: number | null) => (n === null ? null : n + mine)
    if (share) share = { day: more(share.day), week: more(share.week) }
    return { model: m.id, creature: creature ?? 0, total, share, held, ...(lab ? { lab: nanoLimit(labLimit(o.dir)) } : {}) }
  }
  const whole = (a: Omit<Ask, 'need'>) => Math.min(a.total.day, a.total.week, a.share?.day ?? Infinity, a.share?.week ?? Infinity, a.lab ?? Infinity)

  // what the last call was billed: by creature, entry and model for the bound, by creature and entry for what comes next
  const last = new Map<string, Last>()
  const latest = new Map<string, { at: number; price: Price; bytes: number; prompt: number; output: number; cost: number }>()
  // models of which a call once cost more than was set aside: the same text did not count the same twice
  let bytesOnly: Set<string> | null = null
  /** Read from the count before it is first needed; until it can be, that is an error, and no paid call is made. */
  const overran = (): Set<string> => (bytesOnly ??= new Set(spend.overran()))
  // creatures and entries with an open call that is bound by the last one. Openrouter may send each call to another host, and
  // one that leaves out a part of the text bills too little: only one call at a time trusts that
  const leaning = new Set<string>()
  // creatures and entries of which such a call broke off, and when: nobody knows whether it cost more than was set aside, and
  // a bill that is too low and a break could follow each other all day
  const doubted = new Map<string, number>()
  const byBytes = (creature: number | 'lab', m: ModelEntry) => overran().has(m.id) || mono() - (doubted.get(`${creature} ${m.id}`) ?? -Infinity) < DOUBT_MS
  // the last no for each creature and entry, never a yes. need: what did not fit. says: null when only open calls were in
  // the way. again: a call that needs less was looked at in this second too
  const noes = new Map<string, { at: number; by: string; model: string; need: number; says: string | null; again: boolean }>()
  // by creature and entry too: what one creature sends may be why it gets no answer
  const failed = new Map<string, number>(), paused = new Map<string, number>()
  const answers = new Map<number, { at: number; key: string; by: string; v: object }>(), asking = new Set<number>()
  const waiting = new Map<string, Set<() => void>>()

  /** Writes how a call ended, again and again until it is written: until then its whole reserve counts. */
  function write(model: string, what: () => void, lab = false): void {
    try { what() } catch (err) {
      console.error('what a call cost could not be written; it is tried again:', (err as Error).message)
      setTimeout(() => { if (!closed) write(model, what, lab) }, 5000).unref()
      return
    }
    for (const [key, n] of noes) if (n.model === model && n.says === null) noes.delete(key)
    // the lab's money is one for all models
    for (const all of lab ? [...waiting.values()] : [waiting.get(model) ?? []]) for (const go of all) go()
  }

  /** Sets aside what the call can cost at most, or throws a Refused. 'busy' when only calls that still run
   *  are in the way; a number: so many ms until the count is asked again for this creature. */
  function take(creature: number, m: ModelEntry, model: string, price: Price, c: Checked, lab = false): Paid | 'busy' | number {
    const key = `${lab && !creature ? 'lab' : creature} ${m.id}`
    if (mono() < (paused.get(key) ?? -Infinity)) throw new Refused(402, PAID.broken)
    const a = limits(m, creature, lab)
    const strict = byBytes(lab && !creature ? 'lab' : creature, m)
    const bytes = inputBound(c, null, strict), low = strict || c.whole ? bytes : inputBound(c, last.get(`${key} ${model}`) ?? null)
    const beside = low < bytes && leaning.has(key), leans = low < bytes && !beside
    const input = beside ? bytes : low
    // beside another one it may fit as soon as that one is over
    const refuse = (says: string) => { if (beside) return 'busy' as const; throw new Refused(402, says) }
    // a body that goes on as it came has its length in it
    const want = c.whole ? c.asked! : Math.min(c.asked ?? CAP, creature || lab ? CAP : TEST_CAP)
    let cap = want
    let need = dearest(price, input, cap, c.whole?.margin)
    const least = c.whole ? need : most(price, input, Math.min(want, FLOOR))
    if (least > whole(a)) return refuse(PAID.big)
    const by = JSON.stringify(a)
    let n = noes.get(key)
    if (n && (mono() - n.at >= HOLDS_MS || n.by !== by)) n = undefined
    if (n) {
      if (n.says === null ? need >= n.need : least >= n.need) return n.says ? refuse(n.says) : 'busy'
      if (n.again) return HOLDS_MS - (mono() - n.at)
    }
    const no = (need: number, says: string | null) => noes.set(key, { at: n?.at ?? mono(), by, model: m.id, need, says, again: !!n })
    // a no from the count is dear, as it looks for the day that brings more; after one, the room is asked first
    // for the lab only the count can say which of the limits it is
    const sure = noes.has(key) && !lab ? plainNo(spend.room(a), least) : null
    if (sure) { no(least, PAID[sure]); return refuse(PAID[sure]) }
    let r = spend.reserve({ ...a, need })
    if (!r.ok && r.why !== 'busy' && want > FLOOR && !c.whole) {
      const room = spend.room(a)
      cap = Math.min(want, capFor(price, input, Math.min(room.day, room.week)) ?? FLOOR)
      need = most(price, input, cap)
      r = spend.reserve({ ...a, need })
    }
    if (!r.ok) {
      const says = r.why === 'busy' ? null : r.whose === 'lab' && !creature ? PAID.lab : PAID[r.why]
      no(need, says)
      return says === null ? 'busy' : refuse(says)
    }
    if (!n) noes.delete(key)
    if (leans) leaning.add(key)
    const { id } = r
    answers.delete(creature)
    // not the call itself: its text would stay in memory until it is over
    const at = now(), was = { rest: c.rest, items: c.items.map((i) => i.hash), bytes: c.bytes }
    let over = false
    return {
      cap, price,
      end(how, used) {
        if (over || closed) return
        over = true
        if (leans) leaning.delete(key)
        const doubt = leans && (how === 'cut' || how === 'kept')
        if (doubt) doubted.set(key, mono())
        answers.delete(creature)
        if (how === 'free') return write(m.id, () => spend.release(id), lab)
        const keep = () => {
          spend.settle(id, null)
          // it counts with its bytes, as far as that fits: a second row has what was not set aside
          const more = doubt ? spend.reserve({ ...a, need: most(price, bytes, cap) - need }) : null
          if (more?.ok) spend.settle(more.id, null)
        }
        if (how === 'cut') return write(m.id, keep, lab)
        if (how === 'kept') {
          const n = (failed.get(key) ?? 0) + 1
          failed.set(key, n % 2)
          if (n === 2) { paused.set(key, mono() + PAUSE_MS); console.log(`${m.id}: two calls of ${lab && !creature ? 'the lab' : `creature ${creature}`} in a row without a proper end; no more of them for 10 minutes`) }
          return write(m.id, keep, lab)
        }
        failed.delete(key)
        if (how > need) overran().add(m.id)
        if (used) {
          last.set(`${key} ${model}`, { ...was, ...used })
          latest.set(key, { at, price, bytes: was.bytes, ...used, cost: how })
        }
        write(m.id, () => spend.settle(id, how), lab)
      },
    }
  }

  /** Until a call of this model is over; false when it is too late, or when nobody waits any more. */
  const settled = (model: string, ms: number, gone: AbortSignal): Promise<boolean> => new Promise((resolve) => {
    const all = waiting.get(model) ?? new Set()
    waiting.set(model, all)
    const done = (yes: boolean) => { all.delete(go); clearTimeout(timer); gone.removeEventListener('abort', leave); resolve(yes) }
    const go = () => done(true), leave = () => done(false)
    const timer = setTimeout(leave, ms)
    all.add(go)
    gone.addEventListener('abort', leave)
  })

  const ratio = (left: number, limit: number | null | undefined) => (limit === null || limit === undefined ? 1 : left / limit)
  /** What a creature hears of its money. since: when its wake began, as it says; it changes nothing but this answer. */
  function left(creature: number, m: ModelEntry, since: number | null, lab: boolean) {
    const a = limits(m, creature, lab)
    const { opening } = sizesOf(m)
    // asked every few seconds, and each sum goes over every call of the week: only those that are needed
    const room = spend.room(a), all = a.share?.day != null || a.share?.week != null || lab ? spend.room({ ...a, share: null, lab: null }) : room
    const least = Math.min(room.day, room.week)
    const opens = opening <= least
    let more = opens ? null : spend.when({ ...a, need: opening })
    let say: string | null = null
    if (!opens) {
      // it does not fit, so nothing is set aside: this only tells why
      const ask = () => { const r = spend.reserve({ ...a, need: opening }); if (r.ok) spend.release(r.id); return r.ok ? 'busy' : r.why }
      const why = opening > whole(a) ? 'big' : (lab ? null : plainNo(room, opening)) ?? ask()
      say = PAID[why]
      // calls that run end soon, and no midnight helps against a limit that is too low
      if (why === 'busy' || why === 'big') more = null
    }
    const trouble = moneyTrouble(m) !== null
    if (trouble) { more = null; say = PAID.price }
    const l = latest.get(`${creature} ${m.id}`)
    // the next call has the last answer in it, and what a tool said
    const input = l ? Math.ceil(byBytes(creature, m) ? l.bytes : l.prompt * 1.05) + l.output + 4000 : 0
    // Claude Code asks twice to end a wake, and its calls cannot be made shorter
    const next = l && formatOf(m) === 'messages' ? 2 * dearest(l.price, input, CAP, IN_US) : l ? Math.max(most(l.price, input, CAP), most(l.price, input, FLOOR) + 3 * l.cost) : opening
    const share = Math.min(ratio(all.day, a.total.day), ratio(all.week, a.total.week), ratio(room.day, a.share?.day), ratio(room.week, a.share?.week), ratio(room.day, a.lab))
    // before its first call a wake has no size: the last one of the wake before says nothing about it
    const begun = since === null || (!!l && l.at >= since)
    return { share: Math.max(0, Math.min(1, share)), opens: opens && !trouble, ending: begun && least < next, more, say, spent: since === null ? 0 : usd(spend.spentSince(creature, since)) }
  }

  /** The same, counted at most once a second, or when a call of its own began or ended, or a limit changed. Another question of the same
   *  creature waits for that second, and one more is refused. */
  async function leftSoon(creature: number, m: ModelEntry, since: number | null, lab = false): Promise<object> {
    const key = `${m.id} ${since}`, by = JSON.stringify(limits(m, creature, lab))
    let a = answers.get(creature) ?? null
    if (a && (mono() - a.at >= HOLDS_MS || a.by !== by)) a = null
    if (a && a.key !== key) {
      if (asking.has(creature)) throw new Refused(429, 'one question at a time')
      asking.add(creature)
      try { await new Promise((r) => setTimeout(r, HOLDS_MS - (mono() - a!.at))) } finally { asking.delete(creature) }
      a = null
    }
    if (a) return a.v
    const v = left(creature, m, since, lab)
    answers.set(creature, { at: mono(), key, by, v })
    return v
  }

  /** What was spent with each model with money, in dollars. */
  const spent = () => Object.fromEntries(readModels(o.dir).filter((m) => m.money).map((m) => {
    const a = limits(m, null)
    const { day, week, broken } = spend.totals(m.id)
    return [m.id, {
      day: usd(day), week: usd(week), held: { day: usd(a.held.day), week: usd(a.held.week) }, open: usd(spend.room(a).open), broken: usd(broken),
      creatures: Object.fromEntries(spend.creatures(m.id).map((n) => { const s = spend.totals(m.id, n); return [n, { day: usd(s.day), week: usd(s.week) }] })),
    }]
  }))

  /** What the lab spent today, in dollars, and when it can spend anew. */
  const spentByLab = () => { const l = spend.lab(); return { day: usd(l.day), alone: usd(l.alone), open: usd(l.open), broken: usd(l.broken), ends: l.ends, all: usd(l.all) } }

  /** What one creature spent from one moment up to another, or up to now, with every model; in dollars. */
  const spentIn = (creature: number, from: number, to: number | null) => ({ usd: usd(Math.max(0, spend.spentSince(creature, from) - (to === null ? 0 : spend.spentSince(creature, Math.max(from, to))))) })

  /** The same for each of the last days. */
  const spentByDay = (n: number) => { const h = spend.days(n); return { since: h.since, days: h.days.map((d) => ({ ...d, of: d.of.map(({ cost, ...x }) => ({ ...x, usd: usd(cost) })) })) } }

  return { few, right, askTime, compare, take, settled, left: leftSoon, spent, spentByLab, spentIn, spentByDay, close: () => { closed = true } }
}
