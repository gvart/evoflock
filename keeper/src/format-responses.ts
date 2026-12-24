import { count, hash, isObj, lengthOf, meterOf, moreAsJson, object, ONLY_TEXT, pick, Refused, size, sound, texts, written, type Checked, type FormatRules, type Reader } from './format-common.ts'
import { PLAN } from './models.ts'

// OpenAI's own way of asking a model: POST /responses.

type Obj = Record<string, unknown>
const FIELDS = ['model', 'input', 'instructions', 'tools', 'tool_choice', 'parallel_tool_calls', 'reasoning', 'text', 'temperature', 'top_p', 'include', 'stream', 'prompt_cache_key', 'max_output_tokens']
const TOOLS = 'the tools of this model must be functions'
const MIN_CAP = 16 // it refuses a shorter answer
const THOUGHTS = 'reasoning.encrypted_content'

const list = (v: unknown, what = ONLY_TEXT): unknown[] => { if (!Array.isArray(v)) throw new Refused(400, what); return v }
/** A text, or a list of parts that are text. */
function content(v: unknown): unknown {
  if (typeof v === 'string') return v
  return list(v).map((p) => {
    if (!isObj(p)) throw new Refused(400, ONLY_TEXT)
    if ((p.type === 'input_text' || p.type === 'output_text') && typeof p.text === 'string') return { ...pick(p, ['type', 'text']), ...(p.type === 'output_text' ? { annotations: [] } : {}) }
    if (p.type === 'refusal' && typeof p.refusal === 'string') return pick(p, ['type', 'refusal'])
    throw new Refused(400, ONLY_TEXT)
  })
}
/** Parts of a thought, which have one kind of text. */
const thought = (v: unknown, type: string) => list(v).map((p) => { if (!isObj(p) || p.type !== type || typeof p.text !== 'string') throw new Refused(400, ONLY_TEXT); return pick(p, ['type', 'text']) })

/** One item of a talk, made anew. Any that is not known here could cost what no text of it shows. */
function item(m: unknown): Obj {
  if (!isObj(m)) throw new Refused(400, 'the input must be a list of objects')
  switch (m.type) {
    // the first one has no type where Pi writes it
    case undefined: case 'message': return { ...texts(m, ['type', 'id', 'role', 'status', 'phase']), content: content(m.content) }
    case 'function_call': return texts(m, ['type', 'id', 'call_id', 'name', 'arguments', 'status'])
    case 'custom_tool_call': return texts(m, ['type', 'id', 'call_id', 'name', 'input', 'status'])
    case 'function_call_output': case 'custom_tool_call_output': return { ...texts(m, ['type', 'id', 'call_id', 'status']), output: content(m.output) }
    case 'reasoning': return {
      ...texts(m, ['type', 'id', 'status', 'encrypted_content']), summary: thought(m.summary ?? [], 'summary_text'),
      ...(m.content === undefined || m.content === null ? {} : { content: thought(m.content, 'reasoning_text') }),
    }
    default: throw new Refused(400, ONLY_TEXT)
  }
}
function tool(t: unknown): Obj {
  if (!isObj(t) || typeof t.name !== 'string') throw new Refused(400, TOOLS)
  if (t.type === 'function') return pick(t, ['type', 'name', 'description', 'parameters', 'strict'])
  if (t.type === 'custom') return pick(t, ['type', 'name', 'description', 'format'])
  throw new Refused(400, TOOLS)
}

/** For a ChatGPT plan OpenAI takes less: no length, nothing about chance or speed, no word of the system's, and only a stream. It
 *  wants the tools among what was said; `added` is false for a model that is too old for that. */
function forPlan(rest: Obj, input: Obj[], added: boolean): Checked {
  const { temperature: _, top_p: __, service_tier: ___, tools, ...most } = rest
  const said = input.map((i) => (i.role === 'system' ? { ...i, role: 'developer' } : i))
  const list = Array.isArray(tools) && tools.length ? tools : null
  const body = Buffer.from(written({ ...most, stream: true, ...(list && !added ? { tools: list } : {}), input: list && added ? [{ type: 'additional_tools', role: 'developer', tools: list }, ...said] : said }), 'utf8')
  return { bytes: body.length, rest: '', items: [], asked: null, send: () => body }
}

const errorIn = (v: Obj): Obj | null => {
  if (v.type === 'error') return isObj(v.error) ? v.error : v
  if (isObj(v.error)) return v.error
  return v.type === 'response.failed' ? (isObj(v.response) && isObj(v.response.error) ? v.response.error : {}) : v.status === 'failed' ? {} : null
}
const ENDS = ['response.completed', 'response.incomplete', 'response.failed']
const READER: Reader = {
  piece: (v) => typeof v.type === 'string' || v.object === 'response',
  error: errorIn,
  usage(v, whole) {
    const r = whole ? v : ENDS.includes(String(v.type)) ? v.response : null
    if (!isObj(r)) return null
    const u = isObj(r.usage) ? r.usage : {}, d = isObj(u.input_tokens_details) ? u.input_tokens_details : {}
    // another tier than the one that was asked for has another price
    if (!isObj(r.usage) || (r.service_tier ?? 'default') !== 'default') return { used: null, cost: null, last: true }
    const prompt = count(u.input_tokens)
    // what it thought is in output_tokens
    const output = Math.max(...[count(u.output_tokens), ...(u.total_tokens === undefined ? [] : [count(count(u.total_tokens) - prompt)])])
    return { used: sound({ prompt, cached: count(d.cached_tokens ?? 0), write: count(d.cache_write_tokens ?? 0), output }), cost: null, last: true }
  },
  broke: (status, message, whole) => (whole ? { error: { message, code: status } } : { type: 'error', code: String(status), message, param: null }),
  event: 'error',
}

export const responses: FormatRules = {
  path: (url) => (url === '/v1/responses' ? { model: null, to: '/responses' } : null),
  check(raw, of) {
    const v = pick(object(raw), FIELDS)
    const { provider, plainTools } = of(v.model)
    const asked = lengthOf(v.max_output_tokens, 'max_output_tokens')
    const input = (typeof v.input === 'string' ? [{ role: 'user', content: v.input }] : list(v.input, 'the input must be a list of objects')).map(item)
    const tools = v.tools === undefined || v.tools === null ? undefined : list(v.tools, TOOLS).map(tool)
    const choice = v.tool_choice
    if (isObj(choice) ? choice.type !== 'function' && choice.type !== 'custom' : choice !== undefined && choice !== null && typeof choice !== 'string') throw new Refused(400, 'only a function can be chosen as a tool')
    const shape = isObj(v.text) ? pick(v.text, ['format', 'verbosity']) : undefined
    const rest: Obj = {
      model: v.model, ...texts(v, ['instructions', 'prompt_cache_key']), ...pick(v, ['temperature', 'top_p', 'parallel_tool_calls']),
      ...(tools ? { tools } : {}), ...(choice === undefined ? {} : { tool_choice: isObj(choice) ? texts(choice, ['type', 'name']) : choice }),
      ...(shape ? { text: shape } : {}), ...(isObj(v.reasoning) ? { reasoning: texts(v.reasoning, ['effort', 'summary']) } : {}),
      ...(Array.isArray(v.include) && v.include.includes(THOUGHTS) ? { include: [THOUGHTS] } : {}),
      stream: v.stream === true,
      // nothing is kept there, and nothing runs faster for more money
      store: false, service_tier: 'default',
    }
    if (provider === PLAN) return forPlan(rest, input, !plainTools)
    const body = (cap: number) => written({ ...rest, input, ...(cap ? { max_output_tokens: Math.max(cap, MIN_CAP) } : {}) })
    return {
      bytes: size(body(99_999)) + moreAsJson([tools, shape], input.map((i) => i.arguments)), rest: hash(written(rest)),
      items: input.map((i) => { const s = written(i); return { hash: hash(s), bytes: size(s) } }), asked: asked && Math.max(asked, MIN_CAP),
      send: (cap) => Buffer.from(body(cap || asked || 0), 'utf8'),
    }
  },
  meter: (price) => meterOf(price, READER),
  auth: (key) => ({ authorization: `Bearer ${key}` }),
}
