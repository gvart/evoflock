import { count, isObj, lengthOf, meterOf, moreAsJson, object, Refused, size, sound, type FormatRules, type Kind, type Reader } from './format-common.ts'
import { CAP } from './money.ts'

// Claude's own way of asking a model: POST /v1/messages. Claude Code signs what the model thought and marks what is to be
// kept, and both hold only for the very bytes. So a body goes on as it came or not at all.

type Obj = Record<string, unknown>
const FIELDS = ['model', 'messages', 'system', 'tools', 'tool_choice', 'metadata', 'max_tokens', 'thinking', 'context_management', 'output_config', 'cache_control', 'stream', 'temperature', 'top_p', 'top_k', 'stop_sequences', 'service_tier']
const COUNTED = ['model', 'messages', 'system', 'tools', 'tool_choice', 'thinking', 'context_management', 'output_config', 'cache_control']
/** The most tokens a picture is, whatever its bytes. */
const PICTURE = 4_784
// what the provider's own count may be too low by: it calls it an estimate
const ESTIMATE = 1.1
/** Where the account has its calls computed in the United States only, they cost this much more. */
export const IN_US = 1.1

// 403 for all: Claude Code asks again three times after a 400, each time with more text
const no = (what: string): never => { throw new Refused(403, what) }
const all = (v: unknown, what: string): Obj[] => (Array.isArray(v) && v.every(isObj) ? v : no(what))

/** Looks through what a body says for all that costs more than its text and the saved price show. */
class Look {
  pictures = 0
  pages = false
  /** what the model may be shown as JSON */
  readonly json: unknown[] = []

  /** What is kept for longer than usual costs more. */
  mark(v: Obj): void {
    const c = v.cache_control
    if (c !== undefined && c !== null && !(isObj(c) && c.type === 'ephemeral' && (c.ttl === undefined || c.ttl === '5m'))) no('this model keeps nothing for longer than 5 minutes')
  }
  /** A picture or a document: only one that is in the body, whose size is seen. */
  private inside(p: Obj, types: string[]): void {
    if (!isObj(p.source) || !types.includes(String(p.source.type))) no('this model only takes a file that is in the call itself')
  }
  parts(v: unknown, what: string): void {
    if (typeof v === 'string') return
    for (const p of all(v, what)) {
      this.mark(p)
      switch (p.type) {
        case 'text': case 'thinking': case 'redacted_thinking': case 'tool_reference': break
        case 'tool_use': this.json.push(p.input); break
        case 'tool_result': if (p.content !== undefined && p.content !== null) this.parts(p.content, what); break
        case 'image': this.inside(p, ['base64']); this.pictures++; break
        case 'document':
          this.inside(p, ['base64', 'text', 'content'])
          if (isObj(p.source) && p.source.type === 'content') this.parts(p.source.content, what)
          this.pages = true
          break
        default: no('this model does not take such a part of a message')
      }
    }
  }
}

function check(raw: Buffer, of: Parameters<FormatRules['check']>[1]): ReturnType<FormatRules['check']> {
  const v = object(raw)
  of(v.model)
  // of two fields with one name the provider might take the other one than was checked
  if (!Buffer.from(JSON.stringify(v), 'utf8').equals(raw)) no('the body must be plain JSON, with each field once and no space between them')
  const odd = Object.keys(v).find((k) => !FIELDS.includes(k))
  if (odd !== undefined) no('this model does not take all that the call asks for')
  if (v.service_tier !== undefined && v.service_tier !== 'standard_only') no('this model has one speed only')
  const asked = lengthOf(v.max_tokens, 'max_tokens') ?? no('the call must say how long its answer may be')
  if (asked > CAP) no(`an answer of this model can have up to ${CAP} tokens`)
  // to shorten a talk is a call of its own at the provider, and the usage leaves it out
  const edits = isObj(v.context_management) ? v.context_management.edits ?? [] : v.context_management ?? []
  if (!all(edits, 'the talk cannot be changed so').every((e) => String(e.type).startsWith('clear_'))) no('the talk cannot be shortened there')
  if (isObj(v.context_management) && Object.keys(v.context_management).some((k) => k !== 'edits')) no('the talk cannot be changed so')
  const look = new Look()
  look.mark(v)
  if (v.system !== undefined) look.parts(v.system, 'the system text must be text')
  for (const m of all(v.messages, 'the messages must be a list of objects')) { look.mark(m); look.parts(m.content, 'a message must be text or a list of parts') }
  if (v.tools !== undefined) for (const t of all(v.tools, 'the tools must be a list of objects')) {
    // one with a type of its own runs at the provider, for money, or is billed in another way
    if ((t.type !== undefined && t.type !== 'custom') || typeof t.name !== 'string') no('the tools of this model must be its own')
    look.mark(t)
    look.json.push(t)
  }
  const { pictures, pages, json } = look
  const s = raw.toString('utf8')
  return {
    bytes: size(s) + moreAsJson([...json, isObj(v.output_config) ? v.output_config.format : undefined]) + pictures * PICTURE, rest: '', items: [], asked, send: () => raw,
    whole: { ask: Buffer.from(JSON.stringify(Object.fromEntries(COUNTED.filter((k) => Object.hasOwn(v, k)).map((k) => [k, v[k]]))), 'utf8'), pages, margin: IN_US },
  }
}

const reader = (): Reader => {
  // the start of a stream has what went in, its end what came out
  let first: Obj = {}
  return {
    piece: (v) => typeof v.type === 'string',
    error: (v) => (v.type === 'error' ? (isObj(v.error) ? v.error : {}) : null),
    usage(v, whole) {
      if (!whole && v.type === 'message_start') { first = isObj(v.message) && isObj(v.message.usage) ? v.message.usage : {}; return null }
      if (whole ? v.type !== 'message' : v.type !== 'message_delta') return null
      if (!isObj(v.usage)) return { used: null, cost: null, last: true }
      // a number that comes with the end is the whole of it, and never lower
      const u: Obj = { ...first, ...Object.fromEntries(Object.entries(v.usage).filter(([, x]) => x !== null)) }
      const most = (k: string) => Math.max(count(first[k] ?? 0), count(u[k] ?? 0))
      const cached = most('cache_read_input_tokens'), write = most('cache_creation_input_tokens')
      const kept = isObj(u.cache_creation) ? u.cache_creation : {}, ran = isObj(u.server_tool_use) ? Object.entries(u.server_tool_use) : []
      // nothing of this was let through; if it was billed all the same, the saved price is not the one for it
      const other = (u.service_tier ?? 'standard') !== 'standard' || (u.speed ?? 'standard') !== 'standard' || kept.ephemeral_1h_input_tokens || ran.some(([k, n]) => k === 'web_search_requests' && n)
      if (other || u.input_tokens === undefined || u.output_tokens === undefined) return { used: null, cost: null, last: true }
      const more = /^us/i.test(String(u.inference_geo ?? '')) ? IN_US : 1
      const [prompt, c, w, output] = [most('input_tokens') + cached + write, cached, write, most('output_tokens')].map((n) => Math.ceil(n * more)) as [number, number, number, number]
      return { used: sound({ prompt, cached: c, write: w, output }), cost: null, last: true }
    },
    broke: (_status, message) => said('api_error', message),
    event: 'error',
  }
}

const said = (type: string, message: string) => ({ type: 'error', error: { type, message } })
const TYPES: Record<number, string> = { 400: 'invalid_request_error', 403: 'permission_error', 404: 'not_found_error', 413: 'request_too_large', 429: 'rate_limit_error' }

export const messages: FormatRules = {
  path: (url) => (/^\/v1\/messages(\?|$)/.test(url) ? { model: null, to: `/v1/messages${/[?&]beta=true(&|$)/.test(url) ? '?beta=true' : ''}` } : null),
  check,
  meter: (price) => meterOf(price, reader()),
  auth: (key) => ({ 'x-api-key': key }),
  word: 'x-api-key',
  pass: ['anthropic-version', 'anthropic-beta'],
  count: { to: '/v1/messages/count_tokens?beta=true', tokens: (v) => (typeof v.input_tokens === 'number' && v.input_tokens > 0 ? v.input_tokens * ESTIMATE : null) },
  /** As a gateway tells Claude Code that there is no money: it then stops at once, with this sentence. */
  no(status: number, message: string, theirs?: Kind) {
    if (status === 402) return { status: 429, headers: { 'x-should-retry': 'false' }, body: said('rate_limit_error', message) }
    // a 401 makes it look for another login, for minutes; a 403 is a no
    const s = status === 401 || (status === 400 && !theirs) ? 403 : status
    // by these words it knows that it has to shorten its memory
    return { status: s, body: said(TYPES[s] ?? 'api_error', theirs === 'long' ? `prompt is too long. ${message}` : message) }
  },
}
