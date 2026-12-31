import { createServer, request as httpRequest, type IncomingMessage, type OutgoingHttpHeaders, type ServerResponse } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { createHash, timingSafeEqual } from 'node:crypto'
import type { Socket } from 'node:net'
import { explain, FORMATS, Refused, THEIRS, TOO_BIG, type Checked, type FormatRules, type Kind } from './formats.ts'
import { byToken, formatOf, keyIdOf, moneyTrouble, PLAN, readDesk, type Format, type ModelEntry } from './models.ts'
import { cost, type Price } from './money.ts'
import { connectionRoutes } from './connection-call.ts'
import { doorRoutes, hub } from './doors.ts'
import { openAsks, type Asks } from './connection-asks.ts'
import { heldFiles, type HeldFiles } from './held-files.ts'
import { openUses, type Uses } from './connection-uses.ts'
import { MAX_DAYS, type Spend } from './spend.ts'
import { boundOf, isOff } from './bounds.ts'
import { checkOther, claudeRoute } from './claude-way.ts'
import { makeTill, PAID, type End, type Paid } from './till.ts'
import { FAR_BASE, FAR_HEADER, farHost, farOf } from './far.ts'
import { creatureWith, readStore } from './connection-store.ts'
import { forgetGone, keepKeysIn } from './grants.ts'
import { keyFor } from './seal.ts'

export { LAST_WAKE_MS, PAID } from './till.ts'

/** How a creature reaches the model it was given: it brings its own token, and the call goes on to the model's server
 *  with the key in the token's place. The creature never learns the key or the address. What it reads from here must
 *  not tell of anything around it. */
export type RelayOptions = {
  dir: string
  port: number
  host?: string
  /** the key of a saved model, if it was saved for this address; else null */
  keyOf(id: string, url: string): string | null
  /** the folder of the connections; without it there are none */
  connections?: string
  /** the file of the calls that wait for a yes; without it none that needs one is made */
  asks?: string
  /** the folder of the large files that such calls send; without it none is taken */
  files?: string
  /** the file of the newest keys of sign-ins, GitHub's and others (grants.ts) */
  github?: string
  /** the file of what was done with the connections; without it none that costs money is used */
  uses?: string
  /** what paid models cost; no other call touches it */
  spend: Spend
  /** how long whoever says yes to a call with a large file waits for its end; only for tests */
  patient?: number
  /** the time as this computer has it, and one that only runs forward; both in ms */
  clock?: { now(): number; mono(): number }
  /** where an address really is: only for tests, which put a server of their own there */
  reach?(url: string): string
  /** on a paired computer: where the door to the house stands (far-door.ts). Without it nothing goes on to a house */
  door?: string
}

/** What it says of itself: whoever reads why a call failed knows it by these words. */
export const SAYS = {
  away: 'your model cannot be reached right now', strange: 'your model answered with something that is not an answer',
  plan: 'your model needs a new sign-in',
  token: 'this needs your token', other: 'this is not the model you think with', open: 'you have too many calls open at once',
}

const MAX_BODY = 8 * 1024 * 1024
const MAX_OPEN = 8
const MAX_ERROR = 2000
// the bodies of all calls that are open, and of one creature's, in bytes: each takes about four times that in memory
const MAX_BODIES = 64 * 1024 * 1024
const MAX_OWN_BODIES = MAX_BODIES / 4
// what one answer may hold, in MB. A server that never ends its line would fill the memory of whoever reads it
const MAX_ANSWER = 64
const MAX_TEST_ANSWER = 4
const MINUTE = 60_000
// how long a paid call waits for others to be settled, and is read on after the creature left
const WAIT_MS = 2 * MINUTE, READ_ON_MS = 2 * MINUTE
// how long in all a paid call waits for a client that does not take its answer: its money is set aside until then
const PATIENCE_MS = 2 * MINUTE
// how long a paid call waits for the count of its tokens
const COUNT_MS = 5000

/** The whole body. One that is too big, or for which there is no room now, is read to its end and dropped, so the client is there to hear why. Kept in one
 *  piece: a body sent byte by byte would take far more memory than it holds. */
const read = (req: IncomingMessage, room: boolean): Promise<Buffer> => new Promise((resolve, reject) => {
  if (req.destroyed) return reject(new Error('the client left'))
  let size = 0
  let buf = Buffer.allocUnsafe(64 * 1024)
  req.on('data', (c: Buffer) => {
    size += c.length
    if (size > MAX_BODY || !room) { buf = Buffer.alloc(0); return }
    if (size > buf.length) { const old = buf; buf = Buffer.allocUnsafe(Math.min(MAX_BODY, Math.max(size, buf.length * 2))); old.copy(buf) }
    c.copy(buf, size - c.length)
  })
  req.on('end', () => (!room ? reject(new Refused(503, 'too much is being sent at once; try again in a minute')) : size > MAX_BODY ? reject(new Refused(413, TOO_BIG)) : resolve(buf.subarray(0, size))))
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

// what kind of error a provider sent, for the journal
const KINDS: Record<Kind, string> = { long: 'too long', tools: 'no tools', none: 'no such model', refused: 'not accepted', credit: 'no credit', slow: 'too slow', many: 'too many calls', bad: 'a bad call', error: 'an error', strange: 'no answer', plan: 'the plan is used up', barred: 'the plan does not allow it' }
const UNCOUNTED: Pick<Paid, 'price' | 'end'> = { price: { input: 0, cached: 0, write: 0, output: 0 }, end() {} }
const sameWord = (a: string, b: string) => timingSafeEqual(...[a, b].map((x) => createHash('sha256').update(x).digest()) as [Buffer, Buffer])

export function startRelay(o: RelayOptions): Promise<{ port: number; close(): Promise<void> }> {
  const till = makeTill(o)
  let asks: Asks | null = null
  // tried again at each question until it can be opened
  const openedAsks = (): Asks | null => {
    if (!asks && o.asks !== undefined) try { asks = openAsks(o.asks, o.clock?.now ?? Date.now) } catch (err) { console.error('what waits for a yes cannot be opened:', (err as Error).message) }
    return asks
  }
  let uses: Uses | null = null
  const openedUses = (): Uses | null => {
    if (!uses && o.uses !== undefined) try { uses = openUses(o.uses, { zone: () => readDesk(o.dir).timeZone, now: o.clock?.now ?? Date.now }) } catch (err) { console.error('what was done with connections cannot be opened:', (err as Error).message) }
    return uses
  }
  let files: HeldFiles | null = null
  const openedFiles = (): HeldFiles | null => {
    const a = openedAsks()
    if (!files && a && o.files !== undefined) try { files = heldFiles(o.files, () => openedAsks()?.held() ?? new Set(), o.clock?.now) } catch (err) { console.error('the folder for large files cannot be used:', (err as Error).message) }
    return files
  }
  keepKeysIn(o.github && o.connections ? { file: o.github, key: keyFor(o.connections, 'connections'), what: 'newest keys for GitHub' } : null)
  // the keys of a connection that was removed go with it, within a minute
  const clean = () => { try { forgetGone(() => readStore(o.connections!).connections.map((c) => c.values.grant)) } catch (err) { console.error('the keys of removed connections:', (err as Error).message) } }
  const cleaning = o.connections === undefined ? undefined : setInterval(clean, 60_000).unref()
  const connections = o.connections === undefined ? null : connectionRoutes(o.connections, openedAsks, openedUses, () => { try { return readDesk(o.dir).timeZone } catch { return 'UTC' } }, openedFiles, o.patient, (id) => !!boundOf(o.dir, id)?.strange)
  const claude = claudeRoute(o)
  /** theirs: it is what a provider said, in our words. With rules an error looks as in that format. */
  const refuse = (res: ServerResponse, rules: FormatRules | undefined, status: number, message: string, more: { headers?: OutgoingHttpHeaders; theirs?: Kind } = {}) => {
    if (res.headersSent) return void res.destroy()
    const no = rules?.no?.(status, message, more.theirs) ?? { status, body: { error: { message, code: more.theirs && status } } }
    res.writeHead(no.status, { 'content-type': 'application/json', ...more.headers, ...no.headers })
    res.end(JSON.stringify(no.body))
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

  type Call = { url: URL; headers: OutgoingHttpHeaders; body: Buffer; key: string | null; mb: number; tooLong(): void; note(kind: Kind): void
    /** a part of the answer came after its client had left, or never went out */
    missed(): void
    rules: FormatRules
    paid: { m: ModelEntry; ticket: Pick<Paid, 'price' | 'end'> } | null }
  function forward(req: IncomingMessage, res: ServerResponse, { url, headers, body, key, mb, tooLong, note, missed, rules, paid }: Call) {
    let answered = false, connected = false, cut = false
    // an answer that waits behind another on its connection is not destroyed with it
    let left = false
    let tired: NodeJS.Timeout | undefined
    let coming: IncomingMessage | null = null
    let readOn: NodeJS.Timeout | undefined
    let over = false
    const end = (how: End, used?: Parameters<Paid['end']>[1]) => { if (over || !paid) return; over = true; clearTimeout(readOn); running.delete(up); paid.ticket.end(how, used) }
    // what we ended ourselves says nothing about the provider
    const unknown = (): End => (cut ? 'cut' : 'kept')
    // before a connection was there, nothing was sent
    const unreachable = () => { if (!answered) { answered = true; end(connected ? unknown() : 'free'); refuse(res, rules, 502, SAYS.away) } }
    // no timeout anywhere: a server may be silent for minutes while it loads a model. A connection of its own for each
    // call, and probes on it, so a machine that is switched off is still found out.
    const up = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, { method: 'POST', agent: false, headers })
    if (paid) running.add(up)
    up.on('socket', (s) => { s.setKeepAlive(true, 60_000); s.once(url.protocol === 'https:' ? 'secureConnect' : 'connect', () => { connected = true }) })
    up.on('error', unreachable)
    // also without an error, when the server wants to speak another protocol
    up.on('close', unreachable)
    atEnd(req, res, () => {
      left = true
      if (coming?.isPaused()) missed()
      clearTimeout(tired)
      // a plan is not billed: nothing is worth waiting for
      if (!paid || over || paid.m.provider === PLAN) return void up.destroy()
      // it is paid for anyway, and its end says how much
      readOn = setTimeout(() => { cut = true; up.destroy() }, READ_ON_MS)
      coming?.unpipe(res)
      coming?.resume()
    })
    up.on('response', (r) => {
      answered = true
      coming = r
      if (paid && r.headers.date) till.compare(paid.m.baseUrl!, r)
      const status = r.statusCode ?? 0
      if (status < 200 || (status >= 300 && status < 400)) { r.on('error', () => {}); end('kept'); up.destroy(); return refuse(res, rules, 502, SAYS.strange) }
      const pass: OutgoingHttpHeaders = {}
      for (const h of ['content-type', 'retry-after'] as const) if (r.headers[h]) pass[h] = r.headers[h]
      if (status < 400) {
        if (paid) {
          const meter = rules.meter(paid.ticket.price)
          let rest = ''
          const settle = () => {
            if (over) return
            try {
              const { used, cost: said, rest: last } = meter.end()
              rest = last
              if (rest.trim()) missed()
              // only this provider's own word is its bill; a finite number, or the meter gives none
              if (!used) return end(unknown())
              end(paid.m.provider === 'openrouter' && said !== null ? Math.ceil(said * 1e9) : cost(paid.ticket.price, used), { prompt: used.prompt, output: used.output })
            } catch { end('kept') }
          }
          if (!left) res.writeHead(status, pass)
          let size = 0, patience = PATIENCE_MS
          r.on('data', (c: Buffer) => {
            const text = meter.feed(c)
            size += c.length
            if (size > mb * 1024 * 1024 && !left) { cut = true; tooLong(); res.destroy(); up.destroy() }
            if (left && text.trim()) missed()
            if (!text || left || res.write(text) || r.isPaused()) return
            r.pause()
            const from = performance.now()
            // its connection, not the answer: one that waits behind another would not close
            tired = setTimeout(() => req.socket.destroy(), patience)
            res.once('drain', () => { clearTimeout(tired); patience -= performance.now() - from; r.resume() })
          })
          // before its last piece is passed on: whoever has the whole answer finds it counted
          r.on('end', () => { settle(); const kind = meter.kind(); if (kind) note(kind); res.end(rest) })
          for (const e of ['error', 'close']) r.on(e, () => { settle(); if (!r.complete) res.destroy() })
          return
        }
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
      if (!paid && (status === 401 || status === 403)) { r.on('error', () => {}); up.destroy(); return refuse(res, rules, status, THEIRS.refused) }
      const address = r.socket.remoteAddress?.replace(/^::ffff:/i, '')
      const hosts = [url.hostname.replace(/^\[|\]$/g, ''), ...(address ? [address] : [])]
      let text = ''
      const done = () => {
        if (res.headersSent) return
        if (paid) {
          const x = explain(status, text), wait = r.headers['retry-after']
          note(x.kind)
          // it was taken back at OpenAI, or ended early
          if (paid.m.provider === PLAN && status === 401) return refuse(res, rules, 503, SAYS.plan)
          return refuse(res, rules, x.status, THEIRS[x.kind], { theirs: x.kind, headers: wait && /^\d{1,6}$/.test(wait) ? { 'retry-after': wait } : {} })
        }
        res.writeHead(status, pass)
        res.end(plain(text, key, hosts))
      }
      r.setEncoding('utf8')
      r.on('data', (c: string) => { text += c; if (text.length > 64 * 1024) { done(); up.destroy() } })
      r.on('end', done)
      r.on('error', done)
    })
    up.end(body)
  }

  /** A call of a creature here that is the house's to answer: it goes to the door as it came, with `token` for the house,
   *  and the answer comes back as the house gave it. Nothing is judged or counted here. */
  function passOn(req: IncomingMessage, res: ServerResponse, token: string | undefined, body: Buffer | null, rules?: FormatRules) {
    if (!o.door || !token) return refuse(res, rules, 503, SAYS.away)
    const headers: OutgoingHttpHeaders = { authorization: `Bearer ${token}`, 'accept-encoding': 'identity' }
    for (const h of ['content-type', 'accept', ...(/^\/connections\/git\//.test(req.url ?? '') ? ['content-encoding', 'git-protocol'] : []), ...(body ? [] : ['content-length']), ...(rules?.pass ?? [])]) { const v = req.headers[h]; if (typeof v === 'string' && /^[\x20-\x7e]{1,2000}$/.test(v)) headers[h] = v }
    if (body) headers['content-length'] = body.length
    const up = httpRequest(new URL(`/far${req.url}`, o.door), { method: req.method, agent: false, headers })
    let answered = false
    const away = () => { if (!answered) { answered = true; refuse(res, rules, 502, SAYS.away) } else if (!res.writableEnded) res.destroy() }
    up.on('socket', (s) => s.setKeepAlive(true, 60_000))
    up.on('error', away)
    up.on('response', (r) => {
      answered = true
      const pass: OutgoingHttpHeaders = {}
      for (const h of ['content-type', 'retry-after', 'etag', 'link', 'location', 'mcp-session-id', 'mcp-protocol-version']) if (r.headers[h]) pass[h] = r.headers[h]
      res.writeHead(r.statusCode ?? 502, pass)
      // broken off in the middle: the client must not take it for a whole answer
      r.on('error', () => res.destroy())
      r.on('aborted', () => res.destroy())
      r.pipe(res)
    })
    atEnd(req, res, () => { if (!res.writableFinished) up.destroy() })
    if (body) up.end(body)
    else { req.on('error', () => up.destroy()); req.pipe(up) }
  }

  // calls open now, and the last body being read, by creature
  const open = new Map<number, number>()
  const turn = new Map<number, Promise<unknown>>()
  /** Reads a creature's bodies one after the other, so a slow or big one costs only its own next call. */
  const inTurn = (creature: number, room: () => boolean, req: IncomingMessage): Promise<Buffer> => {
    const mine = (turn.get(creature) ?? Promise.resolve()).then(() => read(req, room()))
    turn.set(creature, mine.catch(() => {}))
    return mine
  }

  // the bytes of all bodies that are open, by creature
  const bodies = new Map<number, number>()
  const hold = (creature: number, bytes: number) => bodies.set(creature, (bodies.get(creature) ?? 0) + bytes)
  const fits = (creature: number, bytes: number) => (bodies.get(creature) ?? 0) + bytes <= MAX_OWN_BODIES && [...bodies.values()].reduce((a, b) => a + b, bytes) <= MAX_BODIES

  /** The answer to a question about money; what cannot be counted is no answer. */
  async function tell(res: ServerResponse, what: () => object | Promise<object>) {
    let v: object
    try { v = await what() } catch (err) {
      if (err instanceof Refused) throw err
      till.few('what was spent', `what was spent could not be told: ${(err as Error).message}`, console.error)
      throw new Refused(503, PAID.away)
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(v))
  }

  /** The way of asking that an address belongs to. */
  const formatAt = (url: string) => Object.entries(FORMATS).flatMap(([format, rules]) => { const p = rules.path(url); return p ? [{ format: format as Format, rules, ...p }] : [] })[0]

  /** The most tokens the input is by the provider's own count; null when it gives none in time. */
  async function counted(url: string, { tokens }: NonNullable<FormatRules['count']>, headers: Record<string, string>, body: Buffer, gone: AbortSignal): Promise<number | null> {
    try {
      const r = await fetch(url, { method: 'POST', redirect: 'manual', headers, body: new Uint8Array(body), signal: AbortSignal.any([gone, AbortSignal.timeout(COUNT_MS)]) })
      const n = r.ok ? tokens(await r.json() as Record<string, unknown>) : void await r.body?.cancel()
      return typeof n === 'number' && Number.isFinite(n) ? Math.ceil(n) : null
    } catch { return null }
  }

  async function route(req: IncomingMessage, res: ServerResponse) {
    if (/^\/claude(\/|\?|$)/.test(req.url ?? '')) return claude.handle(req, res)
    const at = Date.now()
    const found = req.method === 'POST' ? formatAt(req.url ?? '') : undefined
    const other = found?.rules.word && req.headers[found.rules.word]
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1] ?? (typeof other === 'string' && /^\S+$/.test(other) ? other : undefined)
    const [address, query] = (req.url ?? '').split('?', 2) as [string, string | undefined]
    // what comes through the door of the house is a creature of a paired computer, and nothing else
    const via = req.headers[FAR_HEADER]
    if (via !== undefined && !/^\/(v1|v1beta|connections)(\/|$)/.test(address)) throw new Refused(401, SAYS.token)
    /** A creature of a paired computer is heard only through the door, and only from the computer it lives on; one of this
     *  house never through the door. A token alone, carried elsewhere, opens nothing. */
    const fromWhere = (creature: number) => {
      const inside = /^(::ffff:)?127\.\d+\.\d+\.\d+$|^::1$/.test(req.socket.remoteAddress ?? '')
      if (creature >= FAR_BASE ? !(inside && typeof via === 'string' && farHost(o.dir, creature) === via) : via !== undefined) throw new Refused(401, SAYS.token)
    }
    const fromHelper = () => {
      let ask: string | null = null
      try { ask = readDesk(o.dir).ask } catch { /* nobody has the word */ }
      if (!token || !ask || !sameWord(token, ask)) throw new Refused(401, SAYS.token)
    }
    if (req.method === 'GET' && (address === '/spend' || address === '/spend/lab')) { fromHelper(); return tell(res, address === '/spend' ? till.spent : till.spentByLab) }
    if (req.method === 'GET' && address === '/spend/days') {
      fromHelper()
      const n = new URLSearchParams(query).get('n') ?? ''
      if (!/^\d{1,2}$/.test(n) || Number(n) < 1 || Number(n) > MAX_DAYS) throw new Refused(400, `n must be a number of days from 1 to ${MAX_DAYS}`)
      return tell(res, () => till.spentByDay(Number(n)))
    }
    if (req.method === 'GET' && address === '/spend/of') {
      fromHelper()
      const q = new URLSearchParams(query), [creature, from, to] = ['creature', 'from', 'to'].map((k) => q.get(k))
      if (![creature, from, to ?? '0'].every((v) => /^\d{1,15}$/.test(v ?? ''))) throw new Refused(400, 'creature, from and to must be whole numbers')
      return tell(res, () => till.spentIn(Number(creature), Number(from), to === null ? null : Number(to)))
    }
    if (connections && (/^\/asks(\/|$)/.test(address) || (/^\/(github|signed)\//.test(address) && req.method === 'GET') || (/^\/(read|press)\/[a-z0-9]{1,40}$/.test(address) && req.method === 'POST') || (address === '/uses' && req.method === 'GET') || (address === '/delivery' && req.method === 'PUT'))) { fromHelper(); return connections.person(req, res, address, query) }
    if (connections && /^\/doors\//.test(address)) { fromHelper(); return doorRoutes(hub, req, res, address) }
    if (connections && /^\/connections(\/|$)/.test(address)) {
      const me = token ? creatureWith(o.connections!, token) : null
      if (me !== null) fromWhere(me)
      // one that lives here and has its connections in the house
      if (me !== null && me < FAR_BASE && farOf(o.dir, me)?.connections) return passOn(req, res, token, null)
      return connections.creature(req, res, address, token, query)
    }
    const who = token ? byToken(o.dir, token) : null
    if (!who) throw new Refused(401, SAYS.token)
    fromWhere(who.creature)
    if (req.method === 'GET' && address === '/v1/left' && who.creature && who.model.far?.money) return passOn(req, res, farOf(o.dir, who.creature)?.mind, null)
    // asked every few seconds, so it leaves no line in the log
    if (req.method === 'GET' && address === '/v1/left' && who.creature && who.model.money) {
      const since = new URLSearchParams(query).get('since')
      if (since !== null && !/^\d{1,15}$/.test(since)) throw new Refused(400, 'since must be a time in milliseconds')
      return tell(res, () => till.left(who.creature, who.model, since === null ? null : Number(since), who.lab))
    }
    let kind: Kind | null = null
    const name = who.creature ? `creature ${who.creature}` : who.lab ? 'lab' : 'test'
    // a client may close as soon as it has the last piece, before our side is done: whether it had all is known when the call is settled
    let unsettled = false, settled = false, whole = true
    let later: (() => void) | null = null
    atEnd(req, res, () => {
      const ms = Date.now() - at
      const write = () => {
        const all = res.writableFinished || (settled && whole)
        const line = `${name}: ${all ? res.statusCode : 'broken off'} in ${ms} ms${kind ? ` (${KINDS[kind]})` : ''}`
        if (all && res.statusCode < 400) console.log(line)
        else till.few(name, line)
      }
      if (unsettled && !res.writableFinished) later = write
      else write()
    })
    if (long.has(token!)) throw new Refused(413, 'that answer was too long')
    if (!found) throw new Refused(404, 'not found')
    const calls = open.get(who.creature) ?? 0
    if (calls >= MAX_OPEN) throw new Refused(429, `${SAYS.open}: up to ${MAX_OPEN}`)
    open.set(who.creature, calls + 1)
    // a paid call keeps its place until it is settled, also when the creature left it
    let holds = 1, body = 0
    const drop = () => { if (--holds === 0) { open.set(who.creature, open.get(who.creature)! - 1); hold(who.creature, -body) } }
    atEnd(req, res, drop)
    const gone = new AbortController()
    atEnd(req, res, () => gone.abort())
    const raw = await inTurn(who.creature, () => {
      if (gone.signal.aborted) throw new Error('the client left')
      const said = Number(req.headers['content-length'] ?? NaN)
      const bytes = said >= 0 && said <= MAX_BODY ? said : MAX_BODY
      if (!fits(who.creature, bytes)) return false
      hold(who.creature, body = bytes)
      return true
    }, req)
    if (holds) { hold(who.creature, raw.length - body); body = raw.length }
    const { rules } = found
    if (who.creature && isOff(boundOf(o.dir, who.creature), 'internet')) checkOther(found.format, raw)
    // a model of the house: the call goes there as it is, with the token the house knows this creature by
    const now = byToken(o.dir, token!)
    if (now?.creature !== who.creature || now.lab !== who.lab) throw new Refused(401, SAYS.token)
    let wanted: unknown = found.model
    if (wanted === null || wanted === undefined) try { wanted = (JSON.parse(raw.toString('utf8')) as { model?: unknown } | null)?.model } catch { /* judged below */ }
    if ([now.model, ...now.before].find((x) => wanted === x.modelId || wanted === x.deepId)?.far) return passOn(req, res, farOf(o.dir, who.creature)?.mind, raw, rules)
    // what of its headers goes on; one with odd signs in it does not
    const pass = Object.fromEntries((rules.pass ?? []).flatMap((h) => { const v = req.headers[h]; return typeof v === 'string' && /^[\w.,: -]{1,2000}$/.test(v) ? [[h, v]] : [] }))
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
        if (now?.creature !== who.creature || now.lab !== who.lab) throw new Refused(401, SAYS.token)
        const x = [now.model, ...now.before].find((x) => model === x.modelId || model === x.deepId)
        if (!x || x.provider === 'claude' || !x.baseUrl || formatOf(x) !== found.format || typeof model !== 'string') throw new Refused(403, SAYS.other)
        if (moneyTrouble(x)) throw new Refused(403, PAID.price)
        m = x
        price = x.money ? (model === x.modelId ? x.money.price : x.money.deepPrice!) : null
        return { money: !!x.money, provider: x.provider, price, ...(x.plainTools ? { plainTools: true as const } : {}), ...(x.calm ? { calm: true as const } : {}) }
      }
      const use = checked ? of(model) : null
      if (!checked || JSON.stringify(use) !== was) { checked = rules.check(raw, (asked) => { const u = of(asked); was = JSON.stringify(u); return u }) }
      let ticket: Paid | null = null
      if (m.money) {
        if (!till.right(m.baseUrl!)) {
          const no = await till.askTime(m.baseUrl!)
          if (no) throw new Refused(503, no)
          continue
        }
        if (checked.whole && rules.count && checked.whole.counted === undefined) {
          const key = o.keyOf(m.id, m.baseUrl!)
          checked.whole.counted = key ? await counted((o.reach?.(m.baseUrl!) ?? m.baseUrl!) + rules.count.to, rules.count, { ...pass, 'content-type': 'application/json', ...rules.auth(key) as Record<string, string> }, checked.whole.ask, gone.signal) : null
          if (gone.signal.aborted) return
          continue
        }
        let got: ReturnType<typeof till.take>
        try { got = till.take(who.creature, m, model as string, price!, checked, who.lab) } catch (err) {
          if (err instanceof Refused) throw err
          till.few('a paid call', `a paid call was refused, as it could not be counted: ${(err as Error).message}`, console.error)
          throw new Refused(503, PAID.away)
        }
        if (typeof got === 'number') {
          await new Promise<void>((go) => {
            const timer = setTimeout(go, got)
            gone.signal.addEventListener('abort', () => { clearTimeout(timer); go() }, { once: true })
          })
          if (gone.signal.aborted) return
          continue
        }
        if (got === 'busy') {
          until ||= performance.now() + WAIT_MS
          if (!await till.settled(m.id, until - performance.now(), gone.signal)) throw new Refused(503, PAID.busy)
          continue
        }
        ticket = got
        holds++
        const { end } = got
        unsettled = true
        got.end = (how, used) => { end(how, used); drop(); unsettled = false; settled = typeof how === 'number'; later?.() }
      }
      try {
        const key = o.keyOf(keyIdOf(m), m.baseUrl!)
        if (m.provider === PLAN && !key) throw new Refused(503, SAYS.plan)
        const out = checked.send(ticket?.cap ?? 0)
        forward(req, res, {
          url: new URL((o.reach?.(m.baseUrl!) ?? m.baseUrl!) + found.to), key, body: out, mb: who.creature ? MAX_ANSWER : MAX_TEST_ANSWER,
          headers: {
            'content-type': 'application/json', 'content-length': out.length,
            ...(req.headers.accept ? { accept: req.headers.accept } : {}),
            // its encoding is not passed on, so there must be none
            'accept-encoding': 'identity',
            ...pass,
            ...(key ? rules.auth(key) : {}),
          },
          // its errors and its end are read as those of a paid one, and nothing is counted
          rules, paid: ticket ? { m, ticket } : m.provider === PLAN ? { m, ticket: UNCOUNTED } : null,
          note: (k) => { kind = k },
          missed: () => { whole = false },
          tooLong: () => {
            console.log(`${name}: its answer was longer than ${who.creature ? MAX_ANSWER : MAX_TEST_ANSWER} MB and was ended`)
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
      const rules = formatAt(req.url ?? '')?.rules
      if (err instanceof Refused) refuse(res, rules, err.status, err.message)
      // a key node will not send, for one; its message is not repeated anywhere
      else refuse(res, rules, 502, SAYS.away)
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
      resolve({ port: typeof addr === 'object' && addr ? addr.port : o.port, close: () => new Promise<void>((done) => { clearInterval(cleaning); till.close(); claude.close(); asks?.close(); asks = null; uses?.close(); uses = null; server.close(() => done()); server.closeAllConnections(); for (const up of running) up.destroy() }) })
    })
  })
}
