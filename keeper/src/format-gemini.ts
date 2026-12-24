import { count, hash, isObj, lengthOf, meterOf, moreAsJson, object, ONLY_TEXT, pick, Refused, size, sound, texts, written, type FormatRules, type Reader } from './format-common.ts'

// Google's own way of asking a model: POST /models/<id>:streamGenerateContent. The model is in the address.

type Obj = Record<string, unknown>
const TOOLS = 'the tools of this model must be functions'
const TALK = 'the contents must be a list of objects with parts'
const PART = ['text', 'thought', 'thoughtSignature', 'functionCall', 'functionResponse']

const list = (v: unknown, what: string): unknown[] => { if (!Array.isArray(v)) throw new Refused(400, what); return v }
/** The part of a talk, made anew: text, a call of a function or what came of one. A picture may be a part, or inside of what came of a call. */
function part(p: unknown): Obj {
  if (!isObj(p) || Object.keys(p).some((k) => !PART.includes(k))) throw new Refused(400, ONLY_TEXT)
  const { functionCall: call, functionResponse: answer } = p
  if ((call !== undefined && !isObj(call)) || (answer !== undefined && !isObj(answer))) throw new Refused(400, ONLY_TEXT)
  if (answer && answer.parts !== undefined && !(Array.isArray(answer.parts) && !answer.parts.length)) throw new Refused(400, ONLY_TEXT)
  return {
    ...texts(p, ['text', 'thoughtSignature']), ...(p.thought === undefined ? {} : { thought: p.thought === true }),
    ...(call ? { functionCall: { ...texts(call, ['id', 'name']), ...pick(call, ['args']) } } : {}),
    ...(answer ? { functionResponse: { ...texts(answer, ['id', 'name']), ...pick(answer, ['response']) } } : {}),
  }
}
function turn(c: unknown): Obj {
  if (!isObj(c)) throw new Refused(400, TALK)
  return { ...texts(c, ['role']), parts: list(c.parts, TALK).map(part) }
}
/** Only what the creature itself runs: a search or code that runs at Google costs extra. */
function tool(t: unknown): Obj {
  if (!isObj(t) || Object.keys(t).some((k) => k !== 'functionDeclarations')) throw new Refused(400, TOOLS)
  return { functionDeclarations: list(t.functionDeclarations, TOOLS).map((f) => {
    if (!isObj(f)) throw new Refused(400, TOOLS)
    return pick(f, ['name', 'description', 'parameters', 'parametersJsonSchema', 'response', 'responseJsonSchema'])
  }) }
}

const reader = (): Reader => {
  let ended = false
  return {
    piece: (v) => Array.isArray(v.candidates) || isObj(v.usageMetadata) || isObj(v.promptFeedback),
    error: (v) => (v.error ? (isObj(v.error) ? v.error : {}) : null),
    usage(v) {
      const c = Array.isArray(v.candidates) ? v.candidates[0] : undefined
      ended ||= (isObj(c) && typeof c.finishReason === 'string') || (isObj(v.promptFeedback) && typeof v.promptFeedback.blockReason === 'string')
      const u = v.usageMetadata
      if (!isObj(u)) return null
      const tier = String(u.serviceTier ?? 'standard').toLowerCase()
      if (tier !== 'standard' && !tier.endsWith('unspecified')) return { used: null, cost: null, last: ended }
      const own = count(u.promptTokenCount), prompt = own + count(u.toolUsePromptTokenCount ?? 0), cached = count(u.cachedContentTokenCount ?? 0)
      // the total has all that it thought; it does not say what of the prompt was stored, which can cost more than reading
      const output = Math.max(count(u.candidatesTokenCount ?? 0) + count(u.thoughtsTokenCount ?? 0), count(count(u.totalTokenCount) - prompt))
      return { used: sound({ prompt, cached, write: Math.max(0, prompt - cached), output }), cost: null, last: ended }
    },
    broke: (status, message) => said(status, message),
  }
}

const NAMES: Record<number, string> = { 400: 'INVALID_ARGUMENT', 401: 'UNAUTHENTICATED', 402: 'RESOURCE_EXHAUSTED', 403: 'PERMISSION_DENIED', 404: 'NOT_FOUND', 429: 'RESOURCE_EXHAUSTED', 503: 'UNAVAILABLE', 504: 'DEADLINE_EXCEEDED' }
const said = (code: number, message: string) => ({ error: { code, message, status: NAMES[code] ?? 'INTERNAL' } })

export const gemini: FormatRules = {
  path(url) {
    const id = /^\/v1\/models\/([^/?:#]+):streamGenerateContent\?alt=sse$/.exec(url)?.[1]
    if (!id) return null
    try {
      const model = decodeURIComponent(id)
      return { model, to: `/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse` }
    } catch { return null }
  },
  check(raw, of) {
    const v = object(raw)
    of(undefined)
    const config = isObj(v.generationConfig) ? v.generationConfig : {}
    const asked = lengthOf(config.maxOutputTokens, 'maxOutputTokens')
    const contents = list(v.contents, TALK).map(turn)
    const tools = v.tools === undefined || v.tools === null ? undefined : list(v.tools, TOOLS).map(tool)
    const calling = isObj(v.toolConfig) && isObj(v.toolConfig.functionCallingConfig) ? pick(v.toolConfig.functionCallingConfig, ['mode', 'allowedFunctionNames']) : null
    const rest: Obj = {
      ...(v.systemInstruction === undefined || v.systemInstruction === null ? {} : { systemInstruction: turn(v.systemInstruction) }),
      ...(tools ? { tools } : {}), ...(calling ? { toolConfig: { functionCallingConfig: calling } } : {}),
    }
    const how: Obj = {
      ...pick(config, ['temperature', 'topP', 'topK', 'stopSequences', 'responseMimeType', 'responseSchema', 'responseJsonSchema']),
      ...(isObj(config.thinkingConfig) ? { thinkingConfig: pick(config.thinkingConfig, ['includeThoughts', 'thinkingBudget', 'thinkingLevel']) } : {}), candidateCount: 1,
    }
    const body = (cap: number) => written({ ...rest, contents, generationConfig: { ...how, ...(cap ? { maxOutputTokens: cap } : {}) } })
    const inner = contents.flatMap((c) => c.parts as Obj[]).flatMap((p) => [p.functionCall, p.functionResponse])
    return {
      bytes: size(body(99_999)) + moreAsJson([tools, how.responseSchema, how.responseJsonSchema, ...inner]), rest: hash(written([rest, how])),
      items: contents.map((c) => { const s = written(c); return { hash: hash(s), bytes: size(s) } }), asked,
      send: (cap) => Buffer.from(body(cap || asked || 0), 'utf8'),
    }
  },
  meter: (price) => meterOf(price, reader()),
  auth: (key) => ({ 'x-goog-api-key': key }),
  word: 'x-goog-api-key',
  no: (status, message) => ({ status, body: said(status, message) }),
}
