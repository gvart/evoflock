import { createHash } from 'node:crypto'
import type { OutgoingHttpHeaders } from 'node:http'
import { cost, type Price, type Used } from './money.ts'
import type { Provider } from './models.ts'

// What all formats share: what a checked call is, how much its text can cost, what an error is, and the reading of an answer.

/** A call that does not go out. */
export class Refused extends Error {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

/** A request that may go out. rest: all of it but the messages, the cap and the marks for the cache, as a hash; items: its
 *  messages. bytes: of the body with the longest cap, or of its plain form if that is longer, and what it may grow by where a template writes JSON. asked: the answer length the creature wants. send: the body with the relay's cap; 0: with the one that was asked for */
export type Checked = { bytes: number; rest: string; items: { hash: string; bytes: number }[]; asked: number | null; send(cap: number): Buffer
  /** only for a body that goes on as it came, whose cap cannot be changed */
  whole?: Whole }
/** ask: the body with which the provider counts its tokens first. counted: the most it can be by that count, null when none came,
 *  undefined before it was asked. pages: it has a document, which costs more than its bytes may show. margin: what the price
 *  may be higher by, for where it is computed */
export type Whole = { ask: Buffer; counted?: number | null; pages: boolean; margin: number }
/** The model that was asked for, as the relay knows it. Throws for one that is not allowed. */
export type Of = (model: unknown) => { money: boolean; provider: Provider; price: Price | null; plainTools?: true; /** asked with as little chance as its server takes */ calm?: true }
/** Reads an answer on its way, and says what of it may go on: all but the provider's own words about an error. cost:
 *  dollars, if it says. rest: what comes last. */
export type Meter = { feed(chunk: Buffer): string; end(): { used: Used | null; cost: number | null; rest: string }; kind(): Kind | null }
export type FormatRules = {
  /** null: not this format. model: where the address names it. to: the same address at the provider, after its base */
  path(url: string): { model: string | null; to: string } | null
  /** Throws a Refused */
  check(raw: Buffer, of: Of): Checked
  meter(price: Price): Meter
  auth(key: string): OutgoingHttpHeaders
  /** another place than `authorization` where the creature's word may be */
  word?: string
  /** headers of the call that go on */
  pass?: string[]
  /** where the tokens of a call are counted, after the provider's base, and the number in its answer */
  count?: { to: string; tokens(v: Record<string, unknown>): unknown }
  /** What the creature is told in the place of an answer; without it, as chat does. theirs: it is about what the provider said */
  no?(status: number, message: string, theirs?: Kind): { status: number; headers?: OutgoingHttpHeaders; body: object }
}

/** An error of a paid model in our own words. What the provider writes may name the account, its people and its money. */
export const THEIRS = {
  long: 'The text is too long for this model: it exceeds the context window.', tools: 'This model does not support tools.', none: 'The model is not offered by its provider at the moment.',
  refused: 'your model did not accept this call', credit: 'The model has no credit left at its provider.', slow: 'The model took too long to answer.',
  many: 'The model gets too many calls at the moment. Try again in a few minutes.', bad: 'The model did not accept this call.', error: 'The model answered with a server error.',
  strange: 'The model answered with something that is not an answer.',
  plan: 'The plan of your model is used up for now.', barred: 'The plan of your model cannot be used for this.',
}
export type Kind = keyof typeof THEIRS
// how providers say that a text is too long; the list is from Pi 1.11.0, utils/overflow.js, without what could be about money or a rate
const LONG = /context[_ ]length[_ ]exceeded|maximum (?:context|prompt) length|exceeds the (?:model'?s )?(?:context window|available context size|maximum allowed input length)|context window exceed|context_window_exceeded|(?:prompt|input)(?: is)? too long|prompt exceeds max length|reduce the length of the messages|longer than the model'?s context length|greater than the context length|exceeded model token limit|input token count.*exceeds|request_too_large|range of input length/i
const NO_TOOLS = /not support.{0,40}\b(?:tool|function)|\btools?\b.{0,60}not support|no endpoints.{0,40}\btool/i
const NO_MODEL = /not a valid model|unknown model|\bmodel\b.{0,80}\b(?:not found|not exist|unknown)/i
const NO_CREDIT = /^(credit_balance_exhausted|insufficient_quota)$|_(spend|usage)_limit_exceeded$/
// a limit that someone set at Anthropic, and the one of the account there
const THEIR_LIMIT = /You have reached your specified .{0,20}API usage limits/, ACCOUNT_LIMIT = /enforced_spend_limit_reached/
// Google says it with the status of a bad call
const BAD_KEY = /API_KEY_INVALID|API key not valid/

// what OpenAI says of a ChatGPT plan, before an answer or in the middle of one
const PLAN_USED = /"subscription_sharing_(?:usage_limit|workplace_individual_usage_limit)_exceeded"/, PLAN_NOT = /"(?:subscription_sharing_user_not_eligible|chatpass_v2_\w+)"/
/** What an error is, by its status and what the provider wrote, and the status it is told with. */
export function explain(status: number, text: string): { status: number; kind: Kind } {
  if (PLAN_USED.test(text)) return { status: 402, kind: 'plan' }
  if (PLAN_NOT.test(text)) return { status: 403, kind: 'barred' }
  if (status === 402) return { status, kind: 'credit' }
  if (status === 429) {
    // OpenAI says that there is no credit with the status for too many calls
    let e: unknown
    try { e = JSON.parse(text).error } catch { /* no JSON */ }
    return isObj(e) && [e.code, e.type].some((c) => typeof c === 'string' && NO_CREDIT.test(c)) || ACCOUNT_LIMIT.test(text) ? { status: 402, kind: 'credit' } : { status, kind: 'many' }
  }
  if (status === 400 && THEIR_LIMIT.test(text)) return { status: 402, kind: 'credit' }
  if (status === 400 && BAD_KEY.test(text)) return { status: 403, kind: 'refused' }
  if (status === 401 || status === 403) return { status, kind: 'refused' }
  if (status === 408 || status === 504) return { status, kind: 'slow' }
  if (status >= 500) return { status, kind: 'error' }
  if (status === 413 || LONG.test(text)) return { status, kind: 'long' }
  if (NO_TOOLS.test(text)) return { status: 400, kind: 'tools' }
  if (status === 404 || NO_MODEL.test(text)) return { status: 404, kind: 'none' }
  return { status, kind: 'bad' }
}

/** What a provider may add to a text itself: its words around tools and roles, which no request shows. */
const ADDED = 2_000
export type Last = { rest: string; items: string[]; bytes: number; prompt: number; output: number }
/** The most tokens the input can be billed as. A token is at least a byte of our text. After a call that this one goes on
 *  from, what that one was billed is nearer: the same text is trusted to count the same twice. Whatever the
 *  comparison finds, all that the body grew by counts. A body that goes on as it came is bound by the provider's own count instead; strict:
 *  not by that either. */
export function inputBound(c: Checked, last: Last | null, strict = false): number {
  const bytes = c.bytes + ADDED
  if (c.whole) {
    const { counted, pages } = c.whole
    if (typeof counted === 'number' && !strict) return pages ? counted : Math.min(bytes, counted)
    if (pages) throw new Refused(403, 'this model cannot take a document at the moment')
    return bytes
  }
  if (!last || last.rest !== c.rest || last.items.length > c.items.length || last.items.some((h, i) => h !== c.items[i]!.hash)) return bytes
  const more = c.items.slice(last.items.length)
  return Math.min(bytes, Math.ceil(last.prompt * 1.05) + Math.max(more.reduce((n, i) => n + i.bytes, 0), c.bytes - last.bytes, last.output) + 16 * more.length)
}

export const MAX_BODY = 8 * 1024 * 1024
export const TOO_BIG = 'that is too big: up to 8 MB'
// values in one body: a long context has some ten thousand; millions of tiny ones would hold up every creature
const MAX_VALUES = 100_000
export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
export const pick = (v: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.filter((k) => Object.hasOwn(v, k)).map((k) => [k, v[k]]))

/** Whether the text holds too many values, found before it is parsed: by commas and opening brackets outside of strings. */
export function tooMany(b: Buffer): boolean {
  let n = 0
  let inText = false
  for (let i = 0; i < b.length; i++) {
    const c = b[i]
    if (inText) { if (c === 0x5c) i++; else if (c === 0x22) inText = false }
    else if (c === 0x22) inText = true
    else if ((c === 0x2c || c === 0x5b || c === 0x7b) && ++n > MAX_VALUES) return true
  }
  return false
}

export function written(v: unknown, how?: (k: string, v: unknown) => unknown): string {
  let s: string
  try { s = JSON.stringify(v, how) } catch { throw new Refused(400, 'the body must be a JSON object') }
  if (Buffer.byteLength(s) > MAX_BODY) throw new Refused(413, TOO_BIG)
  return s
}
/** The bytes of a text, or of its plain form (NFKC) if that is longer: a model may write it so before it counts. In
 *  pieces, since that form can take eleven times the room. */
export function size(s: string): number {
  const n = Buffer.byteLength(s)
  if (n === s.length) return n
  let plain = 0
  for (const piece of s.match(/[^]{1,65536}/gu) ?? []) plain += Buffer.byteLength(piece.normalize('NFKC'))
  return Math.max(n, plain)
}
// no honest tool needs more: those of Pi and Claude Code have 9 and 10
const MAX_DEEP = 64
// the longest a number with an exponent gets when it is read and written again, as -0.0000012345678901234567
const LONG_NUMBER = 25
/** What a JSON text takes more when it is written with an indent of 4 and a line for each value, and its numbers without an
 *  exponent: some models are shown their tools so, and that is billed. deep: how many lists and objects it is in. */
export function lines(s: string, deep = 0): number {
  let n = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!
    if (c === '"') { while (s[++i] !== '"') if (s[i] === '\\') i++ }
    else if (c === '[' || c === '{') {
      if (s[i + 1] === ']' || s[i + 1] === '}') { i++; continue }
      if (deep === MAX_DEEP) throw new Refused(400, `the tools, the tool calls or the response_format are nested too deep: up to ${MAX_DEEP} levels`)
      n += 1 + 4 * ++deep
    } else if (c === ']' || c === '}') n += 1 + 4 * --deep
    else if (c === ',') n += 1 + 4 * deep
    else if (c === ':') n++
    else if (c === '-' || (c >= '0' && c <= '9')) {
      const from = i
      while (/[\d.eE+-]/.test(s[i + 1] ?? '')) i++
      if (/e/i.test(s.slice(from, i + 1))) n += Math.max(0, LONG_NUMBER - (i + 1 - from))
    }
  }
  return n
}
/** Whether a text is JSON, as Python reads it. */
export const isJson = (s: string) => { try { JSON.parse(s.replace(/-?(?:NaN|Infinity)/g, '0')); return true } catch { return false } }
/** What a JSON text takes more when every sign outside of ASCII is written as \uXXXX, as Python does by itself, and those of HTML
 *  too, as Jinja does. */
export function escapes(s: string): number {
  let n = 0
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    n += c > 0x7e || c === 0x3c || c === 0x3e || c === 0x26 || c === 0x27 ? 6 : 1
  }
  return n - Buffer.byteLength(s)
}
export const hash = (s: string) => createHash('sha256').update(s).digest('base64')

/** What JSON may take more than its bytes where a model is shown it. `texts`: JSON that is a text in it, whose lines count too. */
export function moreAsJson(values: unknown[], texts: unknown[] = []): number {
  let more = 0
  for (const v of values) if (v !== undefined) { const s = written(v); more += lines(s) + escapes(s) }
  for (const t of texts) if (typeof t === 'string' && isJson(t)) more += lines(t, 3)
  return more
}
/** The body as an object with one of each key, not more values than an honest one has. */
export function object(raw: Buffer): Record<string, unknown> {
  if (tooMany(raw)) throw new Refused(413, 'that is too many values for one call')
  let v: unknown
  try { v = JSON.parse(raw.toString('utf8')) } catch { /* no JSON */ }
  if (!isObj(v)) throw new Refused(400, 'the body must be a JSON object')
  return v
}
/** The length of the answer it asks for; null when it says none. */
export function lengthOf(n: unknown, name: string): number | null {
  if (n === undefined || n === null) return null
  if (!Number.isSafeInteger(n) || (n as number) < 1) throw new Refused(400, `${name} must be a whole number from 1`)
  return n as number
}

export const ONLY_TEXT = 'this model only takes text'
/** These fields of it, which must be text where they are there. */
export function texts(v: Record<string, unknown>, keys: string[], what = ONLY_TEXT): Record<string, unknown> {
  const out = pick(v, keys)
  if (Object.values(out).some((x) => x !== undefined && x !== null && typeof x !== 'string')) throw new Refused(400, what)
  return out
}

// one line of a stream, or one whole answer: none is longer than this
const MAX_KEPT = 8 * 1024 * 1024
export const count = (v: unknown): number => (typeof v === 'number' && v >= 0 && Number.isFinite(v) ? v : NaN)
/** How the pieces of an answer are read, in one format. */
export type Reader = {
  /** whether it can be a piece of an answer, or a whole one */
  piece(v: Record<string, unknown>): boolean
  /** the error in it, if there is one */
  error(v: Record<string, unknown>): Record<string, unknown> | null
  /** What it says was used; null: nothing about it. last: it came with the end, or after it. used is null when that is no count,
   *  or not one at the saved price */
  usage(v: Record<string, unknown>, whole: boolean): { used: Used | null; cost: number | null; last: boolean } | null
  /** our own words for an error, as this format has them */
  broke(status: number, message: string, whole: boolean): object
  /** the event such an error is; without it no event has a name */
  event?: string
  /** whether [DONE] ends it */
  done?: boolean
}
// what an error inside an answer is called where it has no number
const CALLED: Record<string, number> = {
  rate_limit_error: 429, rate_limit_exceeded: 429, invalid_request_error: 400, authentication_error: 401, permission_error: 403, billing_error: 402, insufficient_quota: 402,
  credit_balance_exhausted: 402, request_too_large: 413, context_length_exceeded: 413, timeout_error: 504,
}

/** Whether every count is one, and there was a prompt: a server that says there was none does not count. */
export const sound = (u: Used): Used | null => (u.prompt > 0 && Object.values(u).every((n) => !Number.isNaN(n)) ? u : null)

export function meterOf(price: Price, r: Reader): Meter {
  let whole: boolean | null = null // an answer in one piece, not a stream
  let kept: Buffer[] = [], size = 0
  let best: Used | null = null, said: number | null = null // the dearest that was told
  let good = false, final = false // the last word on it can be read; it was said at the end
  let spoke = false
  let event = ''
  let kind: Kind | null = null
  const keep = (b: Buffer) => { size += b.length; if (size <= MAX_KEPT) kept.push(b); else kept = [] }
  const take = (): string => { const s = size <= MAX_KEPT ? Buffer.concat(kept).toString('utf8') : 'data: too long'; kept = []; size = 0; return s }
  const parse = (s: string): Record<string, unknown> | null => { try { const v = JSON.parse(s); return isObj(v) && (r.error(v) || r.piece(v)) ? v : null } catch { return null } }
  const worth = (u: Used): number => { try { return cost(price, u) } catch { return NaN } }
  const usage = ({ used, cost, last }: NonNullable<ReturnType<Reader['usage']>>) => {
    good = !!used && !Number.isNaN(worth(used))
    final = good && last
    if (!good) return
    // told twice: the higher one counts
    if (!best || worth(used!) > worth(best)) best = used
    if (cost !== null) said = Math.max(said ?? 0, cost)
  }
  /** Our own words in the place of what cannot go on. */
  const instead = (v: Record<string, unknown> | null): string => {
    if (!final) { best = null; said = null; good = false }
    const e = v && r.error(v), code = Number(e?.code) || CALLED[String(e?.code)] || CALLED[String(e?.type)] || 0
    const x = e ? explain(code >= 400 && code < 600 ? code : 502, JSON.stringify(v)) : { status: 502, kind: 'strange' as const }
    kind = x.kind
    return JSON.stringify(r.broke(x.status, THEIRS[x.kind], !!whole))
  }
  const data = (text: string, name = event) => `${r.event && name ? `event: ${name}\n` : ''}data: ${text}\n`
  const line = (s: string): string => {
    if (!s.trim()) return `${s}\n`
    if (r.event && s.startsWith('event:')) { event = /^event: ?([\w.]{1,100})\s*$/.exec(s)?.[1] ?? ''; return '' }
    // a comment keeps the connection alive; other fields are of no use here
    if (!s.startsWith('data:')) return s.startsWith(':') ? ':\n' : ''
    const text = s.slice(5).trim()
    if (text === '[DONE]') { if (good && r.done) final = true; return `${s}\n` }
    spoke = true
    const v = parse(text)
    const u = v && r.usage(v, false)
    if (u) usage(u)
    const out = !v || r.error(v) ? data(instead(v), r.event) : r.event ? data(text) : `${s}\n`
    event = ''
    return out
  }
  return {
    feed(chunk) {
      if (whole === null) {
        const at = chunk.findIndex((c) => c !== 0x20 && c !== 0x0a && c !== 0x0d && c !== 0x09)
        if (at < 0) return chunk.toString('latin1')
        whole = chunk[at] === 0x7b
      }
      if (whole) { keep(chunk); return '' }
      let from = 0, out = ''
      for (let at = chunk.indexOf(0x0a); at >= 0; at = chunk.indexOf(0x0a, from)) { keep(chunk.subarray(from, at)); out += line(take()); from = at + 1 }
      keep(chunk.subarray(from))
      return out
    },
    end() {
      let rest: string
      if (whole) {
        rest = take()
        const v = parse(rest)
        const u = v && r.usage(v, true)
        if (u) usage(u)
        if (!v || r.error(v)) rest = instead(v)
      } else {
        const left = take()
        rest = left ? line(left) : ''
        if (!spoke) rest += `${data(instead(null), r.event)}\n`
      }
      return { used: final ? best : null, cost: final ? said : null, rest }
    },
    kind: () => kind,
  }
}
