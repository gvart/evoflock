import { createHash } from 'node:crypto'
import type { OutgoingHttpHeaders } from 'node:http'
import { cost, type Price, type Used } from './money.ts'
import type { Format, Provider } from './models.ts'

/** What is particular to each way of asking a model: which request may go out, and what its answer says it used. */
export class Refused extends Error {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

/** A request that may go out. rest: all of it but the messages, the cap and the marks for the cache, as a hash; items: its
 *  messages. bytes: of the body with the longest cap, or of its plain form if that is longer, and what it may grow by where a template writes JSON. asked: the answer length the creature wants. send: the body with the relay's cap */
export type Checked = { bytes: number; rest: string; items: { hash: string; bytes: number }[]; asked: number | null; send(cap: number): Buffer }
/** The model that was asked for, as the relay knows it. Throws for one that is not allowed. */
export type Of = (model: unknown) => { money: boolean; provider: Provider; price: Price | null }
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
}

/** An error of a paid model in our own words. What the provider writes may name the account, its people and its money. */
export const THEIRS = {
  long: 'The text is too long for this model: it exceeds the context window.', tools: 'This model does not support tools.', none: 'The model is not offered by its provider at the moment.',
  refused: 'your model did not accept this call', credit: 'The model has no credit left at its provider.', slow: 'The model took too long to answer.',
  many: 'The model gets too many calls at the moment. Try again in a few minutes.', bad: 'The model did not accept this call.', error: 'The model answered with a server error.',
  strange: 'The model answered with something that is not an answer.',
}
export type Kind = keyof typeof THEIRS
// how providers say that a text is too long; the list is from Pi 1.11.0, utils/overflow.js, without what could be about money or a rate
const LONG = /context[_ ]length[_ ]exceeded|maximum (?:context|prompt) length|exceeds the (?:model'?s )?(?:context window|available context size|maximum allowed input length)|context window exceed|context_window_exceeded|(?:prompt|input)(?: is)? too long|prompt exceeds max length|reduce the length of the messages|longer than the model'?s context length|greater than the context length|exceeded model token limit|input token count.*exceeds|request_too_large|range of input length/i
const NO_TOOLS = /not support.{0,40}\b(?:tool|function)|\btools?\b.{0,60}not support|no endpoints.{0,40}\btool/i
const NO_MODEL = /not a valid model|unknown model|\bmodel\b.{0,80}\b(?:not found|not exist|unknown)/i
const NO_CREDIT = /^(credit_balance_exhausted|insufficient_quota)$|_(spend|usage)_limit_exceeded$/

/** What an error is, by its status and what the provider wrote, and the status it is told with. */
export function explain(status: number, text: string): { status: number; kind: Kind } {
  if (status === 402) return { status, kind: 'credit' }
  if (status === 429) {
    // OpenAI says that there is no credit with the status for too many calls
    let e: unknown
    try { e = JSON.parse(text).error } catch { /* no JSON */ }
    return isObj(e) && [e.code, e.type].some((c) => typeof c === 'string' && NO_CREDIT.test(c)) ? { status: 402, kind: 'credit' } : { status, kind: 'many' }
  }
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
 *  comparison finds, all that the body grew by counts. */
export function inputBound(c: Checked, last: Last | null): number {
  const bytes = c.bytes + ADDED
  if (!last || last.rest !== c.rest || last.items.length > c.items.length || last.items.some((h, i) => h !== c.items[i]!.hash)) return bytes
  const more = c.items.slice(last.items.length)
  return Math.min(bytes, Math.ceil(last.prompt * 1.05) + Math.max(more.reduce((n, i) => n + i.bytes, 0), c.bytes - last.bytes, last.output) + 16 * more.length)
}

const MAX_BODY = 8 * 1024 * 1024
export const TOO_BIG = 'that is too big: up to 8 MB'
// values in one body: a long context has some ten thousand; millions of tiny ones would hold up every creature
const MAX_VALUES = 100_000
// what a call may say. Anything else is dropped: some servers let a field such as `models` or `provider` choose another model
const FIELDS = ['model', 'messages', 'tools', 'tool_choice', 'parallel_tool_calls', 'stream', 'stream_options', 'max_tokens', 'max_completion_tokens', 'temperature', 'top_p', 'top_k', 'min_p',
  'presence_penalty', 'frequency_penalty', 'repetition_penalty', 'seed', 'stop', 'n', 'response_format', 'reasoning', 'reasoning_effort', 'chat_template_kwargs', 'store', 'user']

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const pick = (v: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.filter((k) => Object.hasOwn(v, k)).map((k) => [k, v[k]]))

/** Whether the text holds too many values, found before it is parsed: by commas and opening brackets outside of strings. */
function tooMany(b: Buffer): boolean {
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

/** The body written anew, with the fields a call may have and one of each: of two, or of `model` and `Model`, a server
 *  might take the other one than was checked. */
function fields(raw: Buffer): Record<string, unknown> {
  if (tooMany(raw)) throw new Refused(413, 'that is too many values for one call')
  try {
    const v = JSON.parse(raw.toString('utf8'))
    if (!isObj(v)) throw new Error('not an object')
    return Object.fromEntries(FIELDS.filter((k) => Object.hasOwn(v, k)).map((k) => [k, k === 'n' ? 1 : k === 'store' ? false : v[k]]))
  } catch { throw new Refused(400, 'the body must be a JSON object') }
}
function written(v: unknown, how?: (k: string, v: unknown) => unknown): string {
  let s: string
  try { s = JSON.stringify(v, how) } catch { throw new Refused(400, 'the body must be a JSON object') }
  if (Buffer.byteLength(s) > MAX_BODY) throw new Refused(413, TOO_BIG)
  return s
}
/** The bytes of a text, or of its plain form (NFKC) if that is longer: a model may write it so before it counts. In
 *  pieces, since that form can take eleven times the room. */
function size(s: string): number {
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
function lines(s: string, deep = 0): number {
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
const isJson = (s: string) => { try { JSON.parse(s.replace(/-?(?:NaN|Infinity)/g, '0')); return true } catch { return false } }
/** What a JSON text takes more when every sign outside of ASCII is written as \uXXXX, as Python does by itself, and those of HTML
 *  too, as Jinja does. */
function escapes(s: string): number {
  let n = 0
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    n += c > 0x7e || c === 0x3c || c === 0x3e || c === 0x26 || c === 0x27 ? 6 : 1
  }
  return n - Buffer.byteLength(s)
}
const hash = (s: string) => createHash('sha256').update(s).digest('base64')

const ONLY_TEXT = 'this model only takes text'
const FUNCTIONS = 'the tools of this model must be functions'
// a longer lifetime than the usual one costs more than the price says
const mark = (v: Record<string, unknown>) => (v.cache_control ? { cache_control: { type: 'ephemeral' } } : {})
const noHour = (k: string, v: unknown) => (k === 'cache_control' && isObj(v) && Object.hasOwn(v, 'ttl') ? { type: 'ephemeral' } : v)
/** Without the mark that `mark` made, and only that one: any other key of this name is text that is paid for. */
const unmarked = ({ cache_control: _, ...v }: Record<string, unknown>) => v
/** What a message is, in words or as parts, is the same text. */
const plain = (m: Record<string, unknown>) => (!Array.isArray(m.content) ? m : { ...m, content: m.content.length === 1 ? m.content[0].text : m.content.map(unmarked) })
/** These fields of it, which must be text where they are there. */
function texts(v: Record<string, unknown>, keys: string[], what = ONLY_TEXT): Record<string, unknown> {
  const out = pick(v, keys)
  if (Object.values(out).some((x) => x !== undefined && x !== null && typeof x !== 'string')) throw new Refused(400, what)
  return out
}

const CALLS = 'the tool calls of a message must be functions with their arguments as text'
function toolCall(c: unknown): Record<string, unknown> {
  if (!isObj(c) || c.type !== 'function' || !isObj(c.function)) throw new Refused(400, CALLS)
  return { ...texts(c, ['id', 'type'], CALLS), function: texts(c.function, ['name', 'arguments'], CALLS) }
}
/** What a model thought, as openrouter wants it back. A kind that is not known is left out. */
function thoughts(list: unknown): unknown {
  if (list === undefined || list === null) return list
  if (!Array.isArray(list)) throw new Refused(400, ONLY_TEXT)
  return list.filter((d) => isObj(d) && ['reasoning.text', 'reasoning.summary', 'reasoning.encrypted'].includes(d.type as string)).map((d) => {
    if (d.index !== undefined && d.index !== null && typeof d.index !== 'number') throw new Refused(400, ONLY_TEXT)
    return { ...texts(d, ['type', 'text', 'signature', 'summary', 'data', 'id', 'format']), ...pick(d, ['index']) }
  })
}

function chatMessage(m: unknown): Record<string, unknown> {
  if (!isObj(m)) throw new Refused(400, 'the messages must be a list of objects')
  const out = texts(m, ['role', 'name', 'tool_call_id', 'refusal', 'reasoning', 'reasoning_content', 'reasoning_text', 'reasoning_opaque'])
  if (Array.isArray(m.content)) {
    out.content = m.content.map((p: unknown) => {
      if (!isObj(p) || p.type !== 'text' || typeof p.text !== 'string') throw new Refused(400, ONLY_TEXT)
      return { type: 'text', text: p.text, ...mark(p) }
    })
  } else Object.assign(out, texts(m, ['content']))
  if (m.tool_calls !== undefined && m.tool_calls !== null) {
    if (!Array.isArray(m.tool_calls)) throw new Refused(400, CALLS)
    out.tool_calls = m.tool_calls.map(toolCall)
  }
  if (Object.hasOwn(m, 'reasoning_details')) out.reasoning_details = thoughts(m.reasoning_details)
  return out
}

function chatPaid(v: Record<string, unknown>, provider: Provider, price: Price): Checked {
  const { max_tokens, max_completion_tokens, stream_options: _, chat_template_kwargs: __, reasoning, ...body } = v
  const caps = [max_tokens, max_completion_tokens].filter((n) => n !== undefined && n !== null)
  if (!caps.every((n) => Number.isSafeInteger(n) && (n as number) >= 1)) throw new Refused(400, 'max_tokens must be a whole number from 1')
  if (!Array.isArray(body.messages)) throw new Refused(400, 'the messages must be a list of objects')
  body.messages = body.messages.map(chatMessage)
  if (body.tools !== undefined) {
    if (!Array.isArray(body.tools) || !body.tools.every((t) => isObj(t) && t.type === 'function' && isObj(t.function))) throw new Refused(400, FUNCTIONS)
    body.tools = body.tools.map((t) => ({ type: 'function', function: pick(t.function, ['name', 'description', 'parameters', 'strict']), ...mark(t) }))
  }
  // what a template may write as JSON: these, and what the model called, whose arguments it may read first
  const calls = (body.messages as { tool_calls?: { function: { arguments?: string } }[] }[]).flatMap((m) => m.tool_calls ? [m.tool_calls] : [])
  let more = 0
  for (const v of [body.tools, body.response_format, ...calls]) if (v !== undefined) { const s = written(v); more += lines(s) + escapes(s) }
  for (const c of calls.flat()) if (typeof c.function.arguments === 'string' && isJson(c.function.arguments)) more += lines(c.function.arguments, 3)
  const choice = body.tool_choice
  if (isObj(choice) && choice.type === 'function' && isObj(choice.function)) body.tool_choice = { type: 'function', function: texts(choice.function, ['name']) }
  else if (choice !== undefined && choice !== null && typeof choice !== 'string') throw new Refused(400, 'only a function can be chosen as a tool')
  // not every provider counts thinking against the cap, so its own length is not passed on
  if (isObj(reasoning)) body.reasoning = pick(reasoning, ['effort', 'enabled', 'exclude', 'summary'])
  if (typeof body.reasoning_effort !== 'string') delete body.reasoning_effort
  body.stream = body.stream === true
  if (body.stream) body.stream_options = { include_usage: true }
  // it has no maximum for writing into the cache. None is set for images: no image is ever sent, and a maximum of 0 rules out
  // every model that has a price for them
  if (provider === 'openrouter') body.provider = { max_price: { prompt: price.input, completion: price.output, request: price.call ?? 0 }, require_parameters: true }
  const { messages, ...rest } = body
  const text = (x: unknown) => written(x, noHour)
  const items = (messages as Record<string, unknown>[]).map((m) => ({ hash: hash(text(plain(m))), bytes: size(text(m)) }))
  const start = text(body).slice(0, -1)
  const end = (cap: number) => `,"max_tokens":${cap}}`
  return { bytes: size(start) + end(99_999).length + more, rest: hash(text(Array.isArray(rest.tools) ? { ...rest, tools: rest.tools.map(unmarked) } : rest)), items, asked: caps.length ? Math.min(...caps as number[]) : null,
    send: (cap) => Buffer.from(start + end(cap), 'utf8') }
}

// one line of a stream, or one whole answer: none is longer than this
const MAX_KEPT = 8 * 1024 * 1024
const count = (v: unknown): number => (typeof v === 'number' && v >= 0 && Number.isFinite(v) ? v : NaN)
const dollars = (v: unknown): number | null => (Number.isNaN(count(v)) ? null : v as number)

function chatUsage(u: unknown): { used: Used | null; cost: number | null } {
  if (!isObj(u)) return { used: null, cost: null }
  const d = isObj(u.prompt_tokens_details) ? u.prompt_tokens_details : {}
  const prompt = count(u.prompt_tokens)
  const output = Math.max(...[u.completion_tokens, ...(u.total_tokens === undefined ? [] : [count(u.total_tokens) - prompt])].map(count))
  const used = { prompt, cached: count(d.cached_tokens ?? 0), write: count(d.cache_write_tokens ?? 0), output }
  const own = dollars(u.cost), maker = dollars(isObj(u.cost_details) ? u.cost_details.upstream_inference_cost : null)
  // with a key of one's own at the maker, `cost` is only the fee on top
  const cost = own === null ? null : u.is_byok === true ? own + (maker ?? 0) : Math.max(own, maker ?? 0)
  // no prompt is empty: a server that says so does not count
  return { used: prompt > 0 && Object.values(used).every((n) => !Number.isNaN(n)) ? used : null, cost }
}

/** The error in an answer, if it is one. */
function errorIn(v: Record<string, unknown>): Record<string, unknown> | null {
  const e = v.error || (Array.isArray(v.choices) ? v.choices.map((c) => isObj(c) && c.error).find(Boolean) : null)
  if (e) return isObj(e) ? e : {}
  return v.object === 'error' || v.type === 'error' ? v : null
}

function chatMeter(price: Price): Meter {
  let whole: boolean | null = null // an answer in one piece, not a stream
  let kept: Buffer[] = [], size = 0
  let best: Used | null = null, said: number | null = null // the dearest that was told
  let good = false, final = false // the last word on it can be read; it was said at the end
  let spoke = false
  let kind: Kind | null = null
  const keep = (b: Buffer) => { size += b.length; if (size <= MAX_KEPT) kept.push(b); else kept = [] }
  const take = (): string => { const s = size <= MAX_KEPT ? Buffer.concat(kept).toString('utf8') : 'data: too long'; kept = []; size = 0; return s }
  const parse = (s: string): Record<string, unknown> | null => { try { const v = JSON.parse(s); return isObj(v) && (errorIn(v) || Array.isArray(v.choices) || isObj(v.usage)) ? v : null } catch { return null } }
  const worth = (u: Used): number => { try { return cost(price, u) } catch { return NaN } }
  const usage = (u: unknown) => {
    const { used, cost } = chatUsage(u)
    good = !!used && !Number.isNaN(worth(used))
    if (!good) return
    // told twice: the higher one counts
    if (!best || worth(used!) > worth(best)) best = used
    if (cost !== null) said = Math.max(said ?? 0, cost)
  }
  /** Our own words in the place of what cannot go on. */
  const instead = (v: Record<string, unknown> | null): string => {
    if (!final) { best = null; said = null; good = false }
    const e = v && errorIn(v), code = Number(e?.code)
    const x = e ? explain(code >= 400 && code < 600 ? code : 502, JSON.stringify(v)) : { status: 502, kind: 'strange' as const }
    kind = x.kind
    const error = { message: THEIRS[x.kind], code: x.status }
    return JSON.stringify(whole ? { error } : { error, choices: [{ index: 0, delta: { content: '' }, finish_reason: 'error' }] })
  }
  const line = (s: string): string => {
    if (!s.trim()) return `${s}\n`
    // a comment keeps the connection alive; other fields are of no use here
    if (!s.startsWith('data:')) return s.startsWith(':') ? ':\n' : ''
    const text = s.slice(5).trim()
    if (text === '[DONE]') { if (good) final = true; return `${s}\n` }
    spoke = true
    const v = parse(text)
    if (!v || errorIn(v)) return `data: ${instead(v)}\n`
    const choice = Array.isArray(v.choices) ? v.choices[0] : undefined
    const u = v.usage ?? (isObj(choice) ? choice.usage : null)
    if (isObj(u)) {
      usage(u)
      // some servers count on the way: only what comes with the end, or after it, is all of it
      final = good && (!isObj(choice) || typeof choice.finish_reason === 'string')
    }
    return `${s}\n`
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
        if (v && !errorIn(v)) { usage(v.usage); final = good } else rest = instead(v)
      } else {
        const left = take()
        rest = left ? line(left) : ''
        if (!spoke) rest += `data: ${instead(null)}\n\n`
      }
      return { used: final ? best : null, cost: final ? said : null, rest }
    },
    kind: () => kind,
  }
}

export const FORMATS: Partial<Record<Format, FormatRules>> = {
  chat: {
    path: (url) => (url === '/v1/chat/completions' ? { model: null, to: '/chat/completions' } : null),
    check(raw, of) {
      const v = fields(raw)
      const { money, provider, price } = of(v.model)
      if (money) return chatPaid(v, provider, price!)
      const body = Buffer.from(written(v), 'utf8')
      return { bytes: body.length, rest: '', items: [], asked: null, send: () => body }
    },
    meter: chatMeter,
    auth: (key) => ({ authorization: `Bearer ${key}` }),
  },
}
