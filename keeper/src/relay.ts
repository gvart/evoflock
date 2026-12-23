import { createServer, request as httpRequest, type IncomingMessage, type OutgoingHttpHeaders, type ServerResponse } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { createHash, timingSafeEqual } from 'node:crypto'
import type { Socket } from 'node:net'
import { FORMATS, inputBound, Refused, TOO_BIG, type Checked, type FormatRules, type Last } from './formats.ts'
import { byToken, formatOf, givens, limitOf, moneyTrouble, nanoLimit, readDesk, readModels, sizesOf, type Format, type ModelEntry } from './models.ts'
import { CAP, capFor, cost, FLOOR, most, usd, type Price } from './money.ts'
import { dayStart, weekStart, type Ask, type Limits, type Spend } from './spend.ts'

/** How a creature reaches the model it was given: it brings its own token, and the call goes on to the model's server
 *  with the key in the token's place. The creature never learns the key or the address. What it reads from here must
 *  not tell of anything around it. */
export type RelayOptions = {
  dir: string
  port: number
  host?: string
  /** the key of a saved model, if it was saved for this address; else null */
  keyOf(id: string, url: string): string | null
  /** what paid models cost; no other call touches it */
  spend: Spend
  /** the time as this computer has it, and one that only runs forward; both in ms */
  clock?: { now(): number; mono(): number }
  /** where an address really is: only for tests, which put a server of their own there */
  reach?(url: string): string
}

/** What it says of itself: whoever reads why a call failed knows it by these words. */
export const SAYS = {
  away: 'your model cannot be reached right now', strange: 'your model answered with something that is not an answer',
  token: 'this needs your token', other: 'this is not the model you think with', open: 'you have too many calls open at once',
}
/** The same about money. */
export const PAID = {
  day: 'The money for today is used up. More comes at midnight.', week: 'The money for this week is used up. More comes on Monday.',
  big: 'One answer from this model costs more than its limit allows.', busy: 'The model is busy. Try again in a few minutes.',
  broken: 'The model does not answer properly at the moment. Try again later.', clock: 'The time on this computer is not right yet. Try again in a few minutes.',
  away: 'The model cannot be used at the moment. Try again in a few minutes.', price: 'The model cannot be used at the moment: its price is not known.',
  credit: 'The model has no credit left at its provider.', error: 'The model answered with an error.',
}

const MAX_BODY = 8 * 1024 * 1024
const MAX_OPEN = 8
const MAX_ERROR = 2000
// what one answer may hold, in MB. A server that never ends its line would fill the memory of whoever reads it
const MAX_ANSWER = 64
const MAX_TEST_ANSWER = 4
// a test asks for a short answer
const TEST_CAP = 1000
const MINUTE = 60_000
// how long a paid call waits for others to be settled, and is read on after the creature left
const WAIT_MS = 2 * MINUTE, READ_ON_MS = 2 * MINUTE
const PAUSE_MS = 10 * MINUTE
/** The length of a last wake: the money held for it opens this long before the end. */
export const LAST_WAKE_MS = 15 * MINUTE
// how far this computer's time may be from the provider's, and how far it may jump before it is compared again
const APART_MS = 5 * MINUTE, JUMP_MS = MINUTE

/** The whole body. One that is too big is read to its end and dropped, so the client is there to hear why. Kept in one
 *  piece: a body sent byte by byte would take far more memory than it holds. */
const read = (req: IncomingMessage): Promise<Buffer> => new Promise((resolve, reject) => {
  if (req.destroyed) return reject(new Error('the client left'))
  let size = 0
  let buf = Buffer.allocUnsafe(64 * 1024)
  req.on('data', (c: Buffer) => {
    size += c.length
    if (size > MAX_BODY) { buf = Buffer.alloc(0); return }
    if (size > buf.length) { const old = buf; buf = Buffer.allocUnsafe(Math.min(MAX_BODY, Math.max(size, buf.length * 2))); old.copy(buf) }
    c.copy(buf, size - c.length)
  })
  req.on('end', () => (size > MAX_BODY ? reject(new Refused(413, TOO_BIG)) : resolve(buf.subarray(0, size))))
  req.on('error', reject)
  req.on('close', () => reject(new Error('the client left')))
})

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** A key, plain or as any JSON writer may escape it. */
const anyForm = (key: string) => new RegExp([...key].map((c) => `(?:${literal(c)}|\\\\${literal(c)}|\\\\u${c.charCodeAt(0).toString(16).padStart(4, '0')})`).join(''), 'gi')
/** A server's own error text without its key and address. */
function plain(text: string, key: string | null, hosts: string[]): string {
  let s = key ? text.replace(anyForm(key), '…') : text
  for (const h of hosts) s = s.replace(new RegExp(`(?:https?:(?:\\\\?/){2})?(?<![\\w.-])${literal(h)}(?::\\d+)?(?![\\w-]|\\.\\w)`, 'gi'), 'the model server')
  return s.slice(0, MAX_ERROR)
}

type End = 'free' | 'kept' | number // nothing was sent, or the provider refused it; nobody knows what it cost; nano-dollars
/** A call that was let through: the longest answer it may have, and what happens when it is over. Only the first end counts. */
type Paid = { cap: number; price: Price; end(how: End, used?: Omit<Last, 'rest' | 'items'>): void }

/** Everything about money. It decides without an await between the check and the amount set aside. */
function makeTill(o: RelayOptions) {
  const { now, mono } = o.clock ?? { now: Date.now, mono: () => performance.now() }
  const { spend } = o
  let closed = false

  // by server: how far the two clocks were apart when its time was the same as ours
  const agreed = new Map<string, number>()
  const comparing = new Map<string, Promise<boolean>>()
  const right = (base: string) => Math.abs(now() - mono() - (agreed.get(base) ?? NaN)) <= JUMP_MS
  /** Compares the time with the one an answer of this server names. Age: how long that answer was kept on its way. */
  function compare(base: string, r: IncomingMessage): boolean {
    const theirs = Date.parse(r.headers.date ?? '') + (Number(r.headers.age ?? 0) || 0) * 1000
    const ok = Math.abs(now() - theirs) <= APART_MS
    if (ok) agreed.set(base, now() - mono())
    else agreed.delete(base)
    return ok
  }
  /** Asks a server for its time, without a key: any answer has it. */
  const askTime = (base: string): Promise<boolean> => {
    const running = comparing.get(base) ?? new Promise<boolean>((resolve) => {
      const url = new URL(`${o.reach?.(base) ?? base}/models`)
      const q = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, { method: 'HEAD', agent: false, headers: { 'cache-control': 'no-cache' } })
      const timer = setTimeout(() => q.destroy(), 10_000)
      q.on('response', (r) => { resolve(compare(base, r)); r.resume(); q.destroy() })
      q.on('error', () => {})
      q.on('close', () => { clearTimeout(timer); resolve(false) })
      q.end()
    }).catch(() => false).then((ok) => {
      comparing.delete(base)
      if (!ok) console.error('no paid call is made: the time here is not the one a provider names, or it does not answer')
      return ok
    })
    comparing.set(base, running)
    return running
  }

  /** The limits of a model and what of them is kept for last wakes, as they are for this creature; null for nobody. */
  function limits(m: ModelEntry, creature: number | null): Omit<Ask, 'need'> {
    const t = now()
    const { timeZone } = readDesk(o.dir)
    const total: Limits = { day: nanoLimit(m.money!.day), week: nanoLimit(m.money!.week) }
    const hold = Math.min(sizesOf(m).hold, Math.floor(total.day / 4))
    const held: Limits = { day: 0, week: 0 }
    let share: Ask['share'] = null
    let mine = 0
    for (const [id, g] of givens(o.dir)) {
      if (id === creature) {
        const l = limitOf(m, g)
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
    return { model: m.id, creature: creature ?? 0, total, share, held }
  }
  const whole = (a: Omit<Ask, 'need'>) => Math.min(a.total.day, a.total.week, a.share?.day ?? Infinity, a.share?.week ?? Infinity)

  // what the last call was billed: by creature, entry and model for the bound, by creature and entry for what comes next
  const last = new Map<string, Last>()
  const latest = new Map<string, { price: Price; bytes: number; prompt: number; output: number; cost: number }>()
  // models of which a call once cost more than was set aside: the same text did not count the same twice
  const bytesOnly = new Set<string>()
  const failed = new Map<string, number>(), paused = new Map<string, number>()
  const waiting = new Map<string, Set<() => void>>()

  /** Writes how a call ended, again and again until it is written: until then its whole reserve counts. */
  function write(model: string, what: () => void): void {
    try { what() } catch (err) {
      console.error('what a call cost could not be written; it is tried again:', (err as Error).message)
      setTimeout(() => { if (!closed) write(model, what) }, 5000).unref()
      return
    }
    for (const go of waiting.get(model) ?? []) go()
  }

  /** Sets aside what the call can cost at most, or throws a Refused; null when only calls that still run are in the way. */
  function take(creature: number, m: ModelEntry, model: string, price: Price, c: Checked): Paid | null {
    if (mono() < (paused.get(m.id) ?? -Infinity)) throw new Refused(402, PAID.broken)
    const key = `${creature} ${m.id}`
    const a = limits(m, creature)
    const input = inputBound(c, bytesOnly.has(m.id) ? null : last.get(`${key} ${model}`) ?? null)
    const want = Math.min(c.asked ?? CAP, creature ? CAP : TEST_CAP)
    let cap = want
    let need = most(price, input, cap)
    let r = spend.reserve({ ...a, need })
    if (!r.ok && r.why !== 'busy' && want > FLOOR) {
      const room = spend.room(a)
      cap = Math.min(want, capFor(price, input, Math.min(room.day, room.week)) ?? FLOOR)
      need = most(price, input, cap)
      r = spend.reserve({ ...a, need })
    }
    if (!r.ok) {
      if (need > whole(a)) throw new Refused(402, PAID.big)
      if (r.why === 'busy') return null
      throw new Refused(402, PAID[r.why])
    }
    const { id } = r
    let over = false
    return {
      cap, price,
      end(how, used) {
        if (over || closed) return
        over = true
        if (how === 'free') return write(m.id, () => spend.release(id))
        if (how === 'kept') {
          const n = (failed.get(m.id) ?? 0) + 1
          failed.set(m.id, n % 2)
          if (n === 2) { paused.set(m.id, mono() + PAUSE_MS); console.log(`${m.id}: two calls in a row without a proper end; no more for 10 minutes`) }
          return write(m.id, () => spend.settle(id, null))
        }
        failed.delete(m.id)
        if (how > need) bytesOnly.add(m.id)
        if (used) {
          last.set(`${key} ${model}`, { rest: c.rest, items: c.items.map((i) => i.hash), ...used })
          latest.set(key, { price, bytes: c.bytes, ...used, cost: how })
        }
        write(m.id, () => spend.settle(id, how))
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
  /** What a creature hears of its money. */
  function left(creature: number, m: ModelEntry, since: number | null) {
    const a = limits(m, creature)
    const { opening } = sizesOf(m)
    // asked every few seconds, and each sum goes over every call of the week: only those that are needed
    const room = spend.room(a), all = a.share?.day != null || a.share?.week != null ? spend.room({ ...a, share: null }) : room
    const least = Math.min(room.day, room.week)
    const opens = opening <= least
    let more = opens ? null : spend.when({ ...a, need: opening })
    let say: string | null = null
    if (!opens) {
      // it does not fit, so nothing is set aside: this only tells why
      const r = spend.reserve({ ...a, need: opening })
      if (r.ok) spend.release(r.id)
      const why = opening > whole(a) ? 'big' : r.ok ? 'busy' : r.why
      say = PAID[why]
      // calls that run end soon, and no midnight helps against a limit that is too low
      if (why === 'busy' || why === 'big') more = null
    }
    const trouble = moneyTrouble(m) !== null
    if (trouble) { more = null; say = PAID.price }
    const l = latest.get(`${creature} ${m.id}`)
    // the next call has the last answer in it, and what a tool said
    const input = l ? Math.ceil(bytesOnly.has(m.id) ? l.bytes : l.prompt * 1.05) + l.output + 4000 : 0
    const next = l ? Math.max(most(l.price, input, CAP), most(l.price, input, FLOOR) + 3 * l.cost) : opening
    const share = Math.min(ratio(all.day, a.total.day), ratio(all.week, a.total.week), ratio(room.day, a.share?.day), ratio(room.week, a.share?.week))
    return { share: Math.max(0, Math.min(1, share)), opens: opens && !trouble, ending: least < next, more, say, spent: since === null ? 0 : usd(spend.spentSince(creature, since)) }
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

  return { right, askTime, compare, take, settled, left, spent, close: () => { closed = true } }
}

/** The providers' words for an account without money. OpenAI says it with the status for too many calls. */
function noCredit(status: number, text: string): boolean {
  if (status === 402) return true
  if (status !== 429) return false
  try {
    const { code, type } = JSON.parse(text).error
    return [code, type].some((c) => typeof c === 'string' && /^(credit_balance_exhausted|insufficient_quota)$|_(spend|usage)_limit_exceeded$/.test(c))
  } catch { return false }
}
// a provider may write anything into an error; what tells of somebody around the creature is not passed on
const AROUND = /owner|keeper|observ|monitor|watch|recorder|sensor|mirror|seen/i
const sameWord = (a: string, b: string) => timingSafeEqual(...[a, b].map((x) => createHash('sha256').update(x).digest()) as [Buffer, Buffer])

export function startRelay(o: RelayOptions): Promise<{ port: number; close(): Promise<void> }> {
  const till = makeTill(o)
  const refuse = (res: ServerResponse, status: number, message: string) => {
    if (res.headersSent) return void res.destroy()
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: { message } }))
  }

  // what ends with each connection. A response waiting behind another one on it never closes by itself
  const ends = new WeakMap<Socket, Set<() => void>>()
  /** Runs `what` once: when the answer is sent, or when the client left. */
  const atEnd = (req: IncomingMessage, res: ServerResponse, what: () => void) => {
    const all = ends.get(req.socket)!
    const end = () => { if (all.delete(end)) what() }
    all.add(end)
    res.on('close', end)
  }

  // the tokens of tests whose answer was too long: whoever asks with one hears of it
  const long = new Set<string>()
  // paid calls that run: they end with the relay, and count whole when it starts again
  const running = new Set<{ destroy(): void }>()

  type Call = { url: URL; headers: OutgoingHttpHeaders; body: Buffer; key: string | null; mb: number; tooLong(): void
    paid: { m: ModelEntry; rules: FormatRules; ticket: Paid } | null }
  function forward(req: IncomingMessage, res: ServerResponse, { url, headers, body, key, mb, tooLong, paid }: Call) {
    let answered = false, connected = false
    let coming: IncomingMessage | null = null
    let readOn: NodeJS.Timeout | undefined
    let over = false
    const end = (how: End, used?: Parameters<Paid['end']>[1]) => { if (over || !paid) return; over = true; clearTimeout(readOn); running.delete(up); paid.ticket.end(how, used) }
    // before a connection was there, nothing was sent
    const unreachable = () => { if (!answered) { answered = true; end(connected ? 'kept' : 'free'); refuse(res, 502, SAYS.away) } }
    // no timeout anywhere: a server may be silent for minutes while it loads a model. A connection of its own for each
    // call, and probes on it, so a machine that is switched off is still found out.
    const up = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, { method: 'POST', agent: false, headers })
    if (paid) running.add(up)
    up.on('socket', (s) => { s.setKeepAlive(true, 60_000); s.once(url.protocol === 'https:' ? 'secureConnect' : 'connect', () => { connected = true }) })
    up.on('error', unreachable)
    // also without an error, when the server wants to speak another protocol
    up.on('close', unreachable)
    atEnd(req, res, () => {
      if (!paid || over) return void up.destroy()
      // it is paid for anyway, and its end says how much
      readOn = setTimeout(() => up.destroy(), READ_ON_MS)
      coming?.unpipe(res)
      coming?.resume()
    })
    up.on('response', (r) => {
      answered = true
      coming = r
      if (paid && r.headers.date) till.compare(paid.m.baseUrl!, r)
      const status = r.statusCode ?? 0
      if (status < 200 || (status >= 300 && status < 400)) { r.on('error', () => {}); end('kept'); up.destroy(); return refuse(res, 502, SAYS.strange) }
      const pass: OutgoingHttpHeaders = {}
      for (const h of ['content-type', 'retry-after'] as const) if (r.headers[h]) pass[h] = r.headers[h]
      if (status < 400) {
        if (paid) {
          const meter = paid.rules.meter()
          const settle = () => {
            if (over) return
            try {
              const { used, cost: said } = meter.end()
              // only this provider's own word is its bill; a finite number, or the meter gives none
              const how = paid.m.provider === 'openrouter' && said !== null ? Math.ceil(said * 1e9) : used ? cost(paid.ticket.price, used) : 'kept'
              end(how, used ? { prompt: used.prompt, output: used.output } : undefined)
            } catch { end('kept') }
          }
          // before it is passed on: whoever has the whole answer finds it counted
          r.on('data', (c: Buffer) => meter.feed(c))
          for (const e of ['end', 'error', 'close']) r.on(e, settle)
        }
        if (res.destroyed) { r.on('error', () => {}); return void r.resume() }
        res.writeHead(status, pass)
        // broken off in the middle: the client must not take it for a whole answer
        r.on('error', () => res.destroy())
        let size = 0
        r.on('data', (c: Buffer) => {
          size += c.length
          if (size <= mb * 1024 * 1024 || res.destroyed) return
          tooLong()
          res.destroy()
          up.destroy()
        })
        return void r.pipe(res)
      }
      end(status === 408 || status >= 500 ? 'kept' : 'free')
      // it would speak of the key or its account
      if (status === 401 || status === 403) { r.on('error', () => {}); up.destroy(); return refuse(res, status, 'your model did not accept this call') }
      const address = r.socket.remoteAddress?.replace(/^::ffff:/i, '')
      const hosts = [url.hostname.replace(/^\[|\]$/g, ''), ...(address ? [address] : [])]
      let text = ''
      const done = () => {
        if (res.headersSent) return
        if (paid && noCredit(status, text)) return refuse(res, 402, PAID.credit)
        const said = plain(text, key, hosts)
        if (paid && AROUND.test(said)) return refuse(res, status, PAID.error)
        res.writeHead(status, pass)
        res.end(said)
      }
      r.setEncoding('utf8')
      r.on('data', (c: string) => { text += c; if (text.length > 64 * 1024) { done(); up.destroy() } })
      r.on('end', done)
      r.on('error', done)
    })
    up.end(body)
  }

  // calls open now, and the last body being read, by creature
  const open = new Map<number, number>()
  const turn = new Map<number, Promise<unknown>>()
  /** Reads a creature's bodies one after the other, so a slow or big one costs only its own next call. */
  const inTurn = (creature: number, req: IncomingMessage): Promise<Buffer> => {
    const mine = (turn.get(creature) ?? Promise.resolve()).then(() => read(req))
    turn.set(creature, mine.catch(() => {}))
    return mine
  }

  /** The answer to a question about money; what cannot be counted is no answer. */
  function tell(res: ServerResponse, what: () => object) {
    let v: object
    try { v = what() } catch (err) { console.error('what was spent could not be told:', (err as Error).message); throw new Refused(503, PAID.away) }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(v))
  }

  async function route(req: IncomingMessage, res: ServerResponse) {
    const at = Date.now()
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1]
    const [address, query] = (req.url ?? '').split('?', 2) as [string, string | undefined]
    if (req.method === 'GET' && address === '/spend') {
      let ask: string | null = null
      try { ask = readDesk(o.dir).ask } catch { /* nobody has the word */ }
      if (!token || !ask || !sameWord(token, ask)) throw new Refused(401, SAYS.token)
      return tell(res, till.spent)
    }
    const who = token ? byToken(o.dir, token) : null
    if (!who) throw new Refused(401, SAYS.token)
    // asked every few seconds, so it leaves no line in the log
    if (req.method === 'GET' && address === '/v1/left' && who.creature && who.model.money) {
      const since = new URLSearchParams(query).get('since')
      if (since !== null && !/^\d{1,15}$/.test(since)) throw new Refused(400, 'since must be a time in milliseconds')
      return tell(res, () => till.left(who.creature, who.model, since === null ? null : Number(since)))
    }
    atEnd(req, res, () => console.log(`${who.creature ? `creature ${who.creature}` : 'test'}: ${res.writableFinished ? res.statusCode : 'broken off'} in ${Date.now() - at} ms`))
    if (long.has(token!)) throw new Refused(413, 'that answer was too long')
    const found = req.method === 'POST' ? Object.entries(FORMATS).flatMap(([format, rules]) => { const p = rules.path(req.url ?? ''); return p ? [{ format: format as Format, rules, ...p }] : [] })[0] : undefined
    if (!found) throw new Refused(404, 'not found')
    const calls = open.get(who.creature) ?? 0
    if (calls >= MAX_OPEN) throw new Refused(429, `${SAYS.open}: up to ${MAX_OPEN}`)
    open.set(who.creature, calls + 1)
    // a paid call keeps its place until it is settled, also when the creature left it
    let holds = 1
    const drop = () => { if (--holds === 0) open.set(who.creature, open.get(who.creature)! - 1) }
    atEnd(req, res, drop)
    const gone = new AbortController()
    atEnd(req, res, () => gone.abort())
    const raw = await inTurn(who.creature, req)
    const { rules } = found
    let checked: Checked | null = null
    let model: unknown, was = ''
    let until = 0
    for (;;) {
      if (req.socket.destroyed) return
      // read anew: the creature decides how long its body takes, and all this may have changed meanwhile
      let m!: ModelEntry, price: Price | null = null
      const of = (asked: unknown) => {
        model = found.model ?? asked
        const now = byToken(o.dir, token!)
        if (now?.creature !== who.creature) throw new Refused(401, SAYS.token)
        const x = [now.model, ...now.before].find((x) => model === x.modelId || model === x.deepId)
        if (!x || x.provider === 'claude' || !x.baseUrl || formatOf(x) !== found.format || typeof model !== 'string') throw new Refused(403, SAYS.other)
        if (moneyTrouble(x)) throw new Refused(403, PAID.price)
        m = x
        price = x.money ? (model === x.modelId ? x.money.price : x.money.deepPrice!) : null
        return { money: !!x.money, provider: x.provider, price }
      }
      const use = checked ? of(model) : null
      if (!checked || JSON.stringify(use) !== was) { checked = rules.check(raw, (asked) => { const u = of(asked); was = JSON.stringify(u); return u }) }
      let ticket: Paid | null = null
      if (m.money) {
        if (!till.right(m.baseUrl!)) {
          if (!await till.askTime(m.baseUrl!)) throw new Refused(503, PAID.clock)
          continue
        }
        try { ticket = till.take(who.creature, m, model as string, price!, checked) } catch (err) {
          if (err instanceof Refused) throw err
          console.error('a paid call was refused, as it could not be counted:', (err as Error).message)
          throw new Refused(503, PAID.away)
        }
        if (!ticket) {
          until ||= performance.now() + WAIT_MS
          if (!await till.settled(m.id, until - performance.now(), gone.signal)) throw new Refused(503, PAID.busy)
          continue
        }
        holds++
        const { end } = ticket
        ticket.end = (how, used) => { end(how, used); drop() }
      }
      try {
        const key = o.keyOf(m.id, m.baseUrl!)
        const body = checked.send(ticket?.cap ?? 0)
        forward(req, res, {
          url: new URL((o.reach?.(m.baseUrl!) ?? m.baseUrl!) + found.to), key, body, mb: who.creature ? MAX_ANSWER : MAX_TEST_ANSWER,
          headers: {
            'content-type': 'application/json', 'content-length': body.length,
            ...(req.headers.accept ? { accept: req.headers.accept } : {}),
            // its encoding is not passed on, so there must be none
            'accept-encoding': 'identity',
            ...(key ? rules.auth(key) : {}),
          },
          paid: ticket && { m, rules, ticket },
          tooLong: () => {
            console.log(`${who.creature ? `creature ${who.creature}` : 'test'}: its answer was longer than ${who.creature ? MAX_ANSWER : MAX_TEST_ANSWER} MB and was ended`)
            if (who.creature) return
            // each test has a token of its own; the old ones are of no use
            if (long.size >= 100) long.clear()
            long.add(token!)
          },
        })
      } catch (err) { ticket?.end('free'); throw err }
      return
    }
  }

  // probes, so a client that vanished without a word gives its place back
  const server = createServer({ keepAlive: true, keepAliveInitialDelay: 60_000 }, (req, res) => {
    // a client that left is no fault of ours
    res.on('error', () => {})
    route(req, res).catch((err) => {
      if (res.destroyed) return
      if (err instanceof Refused) refuse(res, err.status, err.message)
      // a key node will not send, for one; its message is not repeated anywhere
      else refuse(res, 502, SAYS.away)
    })
  })
  server.on('connection', (s: Socket) => {
    const all = new Set<() => void>()
    ends.set(s, all)
    s.on('close', () => { for (const end of all) end() })
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(o.port, o.host ?? '0.0.0.0', () => {
      const addr = server.address()
      resolve({ port: typeof addr === 'object' && addr ? addr.port : o.port, close: () => new Promise<void>((done) => { till.close(); server.close(() => done()); server.closeAllConnections(); for (const up of running) up.destroy() }) })
    })
  })
}
