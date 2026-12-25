import { count, hash, isObj, meterOf, moreAsJson, object, ONLY_TEXT, pick, Refused, size, sound, texts, written, type Checked, type FormatRules, type Reader } from './format-common.ts'
import { gemini } from './format-gemini.ts'
import { messages } from './format-messages.ts'
import { responses } from './format-responses.ts'
import type { Price, Used } from './money.ts'
import type { Format, Provider } from './models.ts'

/** What is particular to each way of asking a model: which request may go out, and what its answer says it used. Here is chat;
 *  the others have a file each. */
export * from './format-common.ts'

// what a call may say. Anything else is dropped: some servers let a field such as `models` or `provider` choose another model
const FIELDS = ['model', 'messages', 'tools', 'tool_choice', 'parallel_tool_calls', 'stream', 'stream_options', 'max_tokens', 'max_completion_tokens', 'temperature', 'top_p', 'top_k', 'min_p',
  'presence_penalty', 'frequency_penalty', 'repetition_penalty', 'seed', 'stop', 'n', 'response_format', 'reasoning', 'reasoning_effort', 'chat_template_kwargs', 'store', 'user']

/** What a call says of a model that is to answer with as little chance as its server takes. */
export const CALM = { temperature: 0, seed: 7 }
/** The body written anew, with the fields a call may have and one of each: of two, or of `model` and `Model`, a server
 *  might take the other one than was checked. */
function fields(raw: Buffer): Record<string, unknown> {
  const v = object(raw)
  return Object.fromEntries(FIELDS.filter((k) => Object.hasOwn(v, k)).map((k) => [k, k === 'n' ? 1 : k === 'store' ? false : v[k]]))
}
const FUNCTIONS = 'the tools of this model must be functions'
// a longer lifetime than the usual one costs more than the price says
const mark = (v: Record<string, unknown>) => (v.cache_control ? { cache_control: { type: 'ephemeral' } } : {})
const noHour = (k: string, v: unknown) => (k === 'cache_control' && isObj(v) && Object.hasOwn(v, 'ttl') ? { type: 'ephemeral' } : v)
/** Without the mark that `mark` made, and only that one: any other key of this name is text that is paid for. */
const unmarked = ({ cache_control: _, ...v }: Record<string, unknown>) => v
/** What a message is, in words or as parts, is the same text. */
const plain = (m: Record<string, unknown>) => (!Array.isArray(m.content) ? m : { ...m, content: m.content.length === 1 ? m.content[0].text : m.content.map(unmarked) })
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
  const more = moreAsJson([body.tools, body.response_format, ...calls], calls.flat().map((c) => c.function.arguments))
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
  return { used: sound(used), cost }
}

/** The error in an answer, if it is one. */
function errorIn(v: Record<string, unknown>): Record<string, unknown> | null {
  const e = v.error || (Array.isArray(v.choices) ? v.choices.map((c) => isObj(c) && c.error).find(Boolean) : null)
  if (e) return isObj(e) ? e : {}
  return v.object === 'error' || v.type === 'error' ? v : null
}

const CHAT: Reader = {
  piece: (v) => Array.isArray(v.choices) || isObj(v.usage),
  error: errorIn,
  usage(v, whole) {
    if (errorIn(v)) return null
    const choice = Array.isArray(v.choices) ? v.choices[0] : undefined
    const u = v.usage ?? (!whole && isObj(choice) ? choice.usage : null)
    // some servers count on the way: only what comes with the end, or after it, is all of it
    return isObj(u) ? { ...chatUsage(u), last: whole || !isObj(choice) || typeof choice.finish_reason === 'string' } : null
  },
  broke: (code, message, whole) => ({ error: { message, code }, ...(whole ? {} : { choices: [{ index: 0, delta: { content: '' }, finish_reason: 'error' }] }) }),
  done: true,
}

export const FORMATS: Record<Format, FormatRules> = {
  chat: {
    path: (url) => (url === '/v1/chat/completions' ? { model: null, to: '/chat/completions' } : null),
    check(raw, of) {
      const v = fields(raw)
      const { money, provider, price, calm } = of(v.model)
      // whatever the call says itself: the least chance, and the same seed every time
      if (calm) Object.assign(v, CALM)
      if (money) return chatPaid(v, provider, price!)
      const body = Buffer.from(written(v), 'utf8')
      return { bytes: body.length, rest: '', items: [], asked: null, send: () => body }
    },
    meter: (price) => meterOf(price, CHAT),
    auth: (key) => ({ authorization: `Bearer ${key}` }),
  },
  responses, gemini, messages,
}
