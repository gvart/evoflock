import { hub } from './doors.ts'
import { Refused } from './formats.ts'
import { answerOf, AsksBack, forgotten, remembered, SIGN_AGAIN, sizeOf, Unsure, withSecret, type At, type Back, type Result } from './tool-kit.ts'

/** A tool server, spoken to in its own protocol: the one of 2026-07-28, where every call stands by itself, or an older one,
 *  which begins with "initialize" and may keep a session. */
const NEW = '2026-07-28', OLD = '2025-11-25'
const MAX_READ = 20 * 1024 * 1024, MAX_PAGES = 20, MAX_TOOLS = 1000
const ME = { name: 'evoflock', version: '1' }
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
type Schema = Record<string, unknown>
export type McpTool = { name: string; about: string; input: Schema; /** it says of itself that it only reads */ reads: boolean; /** inputs that also go into a header: [path, header] */ heads: [string[], string][] }
type Server = { era: 'new' | 'old'; version: string; session: string | null; says: string }
/** The page offers the sign-in when it hears this. */
export const WANTS_SIGN = 'it wants a sign-in on its own page. Connect it anew under “Tool server” with just a press, or look there for a key or token'
type Reply = { status: number; headers: Headers; message: Record<string, unknown> | null; text: string }

const b64 = (s: string) => `=?base64?${Buffer.from(s).toString('base64')}?=`
const headed = (s: string) => (/^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/.test(s) && !/^=\?base64\?.*\?=$/.test(s) ? s : b64(s))

/** One message to it, and what it answers: as JSON, or in a stream that is read until the answer comes. */
async function post(at: At, body: Record<string, unknown>, headers: Record<string, string>): Promise<Reply> {
  const { address, secret } = at.values
  const r = await withSecret(at, (key) => fetch(String(address), { method: 'POST', redirect: 'manual', signal: at.signal, headers: { 'user-agent': 'connection', 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers, ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify(body) }))
  if (r.status >= 300 && r.status < 400) { await r.body?.cancel(); throw new Refused(502, 'it sends us to another address; that one has to be typed instead') }
  if (r.status === 401 || r.status === 403) {
    const page = /resource_metadata/i.test(r.headers.get('www-authenticate') ?? '')
    await r.body?.cancel()
    throw new Refused(401, at.fresh ? (r.status === 403 ? 'it does not allow this with the sign-in that your person gave' : `it does not accept the sign-in any more. ${SIGN_AGAIN}`) : !secret && page ? WANTS_SIGN : secret ? 'it does not accept the key' : 'it wants a key')
  }
  let message: Record<string, unknown> | null = null, text = ''
  const mine = (s: string) => { try { const v: unknown = JSON.parse(s); return isObj(v) && (v.id === body.id || (v.id === undefined || v.id === null) && isObj(v.error)) && ('result' in v || 'error' in v) ? v : null } catch { return null } }
  if (/^text\/event-stream/i.test(r.headers.get('content-type') ?? '')) {
    let size = 0, had = ''
    const letters = new TextDecoder()
    // leaving the loop ends the stream: a server may keep it open after its answer
    read: for await (const p of r.body ?? []) {
      size += p.length
      if (size > MAX_READ) throw new Refused(502, 'its answer is too long')
      had += letters.decode(p, { stream: true })
      const events = had.split(/\r\n\r\n|\n\n|\r\r/)
      had = events.pop()!
      for (const e of events) { message = mine(e.split(/\r\n|\n|\r/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n')); if (message) break read }
    }
  } else { text = (await sizeOf(r, MAX_READ)).toString('utf8'); message = mine(text) }
  return { status: r.status, headers: r.headers, message, text }
}
let count = 0
const errorOf = (r: Reply) => (isObj(r.message?.error) ? r.message.error as { code?: unknown; message?: unknown; data?: unknown } : null)
const plain = (v: unknown, max: number) => String(v ?? '').replace(/\p{Cc}+/gu, ' ').trim().slice(0, max)

function send(at: At, s: Server, method: string, params: Record<string, unknown>, more: Record<string, string> = {}): Promise<Reply> {
  const name: Record<string, string> = typeof params.name === 'string' ? { 'mcp-name': headed(params.name) } : {}, id = ++count
  if (s.era === 'old') return post(at, { jsonrpc: '2.0', id, method, params }, { 'mcp-protocol-version': s.version, ...(s.session ? { 'mcp-session-id': s.session } : {}) })
  return post(at, { jsonrpc: '2.0', id, method, params: { ...params, _meta: { 'io.modelcontextprotocol/protocolVersion': s.version, 'io.modelcontextprotocol/clientInfo': ME, 'io.modelcontextprotocol/clientCapabilities': { elicitation: { form: {} } } } } }, { 'mcp-protocol-version': s.version, 'mcp-method': method, ...name, ...more })
}
/** Finds out which protocol it speaks, and begins with an older one. */
const greet = (at: At): Promise<Server> => remembered(at, 'mcp', async () => {
  const fresh: Server = { era: 'new', version: NEW, session: null, says: '' }
  const r = await send(at, fresh, 'server/discover', {}), e = errorOf(r), found = isObj(r.message?.result) ? r.message.result : null
  const offers = found?.supportedVersions ?? (e?.code === -32022 && isObj(e.data) ? e.data.supported : undefined)
  if (Array.isArray(offers) ? offers.includes(NEW) : !!found) return { ...fresh, says: plain(found?.instructions, 4000) }
  if (r.status >= 500) throw new Refused(502, `it answers with an error (${r.status})`)
  const id = ++count
  const a = await post(at, { jsonrpc: '2.0', id, method: 'initialize', params: { protocolVersion: OLD, capabilities: {}, clientInfo: ME } }, {})
  const result = isObj(a.message?.result) ? a.message.result : null
  if (!result) throw new Refused(502, errorOf(a) ? `it does not want to talk: ${plain(errorOf(a)!.message, 200)}` : 'there is no tool server at this address, or one that is too old')
  const s: Server = { era: 'old', version: typeof result.protocolVersion === 'string' ? result.protocolVersion : OLD, session: a.headers.get('mcp-session-id'), says: plain(result.instructions, 4000) }
  await post(at, { jsonrpc: '2.0', method: 'notifications/initialized' }, { 'mcp-protocol-version': s.version, ...(s.session ? { 'mcp-session-id': s.session } : {}) })
  return s
}, 30 * 60_000)
/** One request. A session that it does not know any more is begun anew, once; nothing was done then. */
/** A program on a person's own computer: the Evoflock app there started its tool server and speaks to it. Only its tools are
 *  asked for and used. */
const onComputer = (at: At) => at.values.program !== undefined
async function request(at: At, method: string, params: Record<string, unknown>, more?: Record<string, string>): Promise<Record<string, unknown>> {
  if (onComputer(at)) {
    const r = await hub.ask(at.values.secret, method, params, method === 'tools/call', at.signal)
    let v: unknown
    try { v = JSON.parse(r.body.toString('utf8')) } catch { v = null }
    if (!isObj(v)) throw new Refused(502, 'that computer answered in a form that cannot be read')
    return v
  }
  for (let again = false; ; again = true) {
    const s = await greet(at), r = await send(at, s, method, params, more), e = errorOf(r)
    if (!again && s.era === 'old' && s.session && r.status === 404) { forgotten(at, 'mcp'); continue }
    if (isObj(r.message?.result)) return r.message.result
    if (e) throw Object.assign(new Refused(e.code === -32603 || r.status >= 500 ? 502 : 400, `it says no: ${plain(e.message, 500) || 'without a reason'}`), { code: e.code })
    throw new Refused(502, r.status >= 400 ? `it answers with an error (${r.status})` : 'it gave no answer')
  }
}

/** Inputs that must also stand in a header. null: this is said in a way that is not allowed, and then the tool is not used. */
function headsIn(schema: Schema): [string[], string][] | null {
  const out: [string[], string][] = []
  const marks = (JSON.stringify(schema).match(/"x-mcp-header":/g) ?? []).length
  const walk = (s: unknown, path: string[]): boolean => !isObj(s) || !isObj(s.properties) || path.length > 20 || Object.entries(s.properties).every(([k, p]) => {
    if (!isObj(p)) return true
    const h = p['x-mcp-header']
    if (h !== undefined) { if (typeof h !== 'string' || !/^[\w!#$%&'*+.^`|~-]{1,100}$/.test(h) || !['string', 'integer', 'boolean'].includes(String(p.type)) || out.some(([, x]) => x.toLowerCase() === h.toLowerCase())) return false; out.push([[...path, k], h]) }
    return walk(p, [...path, k])
  })
  return walk(schema, []) && out.length === marks ? out : null
}
export const mcpTools = (at: At): Promise<McpTool[]> => remembered(at, 'tools', async () => {
  const all: McpTool[] = []
  let cursor: unknown
  for (let i = 0; i < MAX_PAGES && all.length < MAX_TOOLS; i++) {
    const r = await request(at, 'tools/list', cursor === undefined ? {} : { cursor })
    for (const t of Array.isArray(r.tools) ? r.tools : []) {
      if (!isObj(t) || typeof t.name !== 'string' || !t.name || t.name.length > 200) continue
      const input = isObj(t.inputSchema) ? t.inputSchema : { type: 'object' }, heads = headsIn(input), notes = isObj(t.annotations) ? t.annotations : {}
      if (heads) all.push({ name: t.name, about: typeof t.description === 'string' ? t.description : typeof t.title === 'string' ? t.title : '', input, reads: notes.readOnlyHint === true, heads })
    }
    if (typeof r.nextCursor !== 'string' || !r.nextCursor) break
    cursor = r.nextCursor
  }
  return all
})
export const mcpSays = async (at: At): Promise<string> => (onComputer(at) ? '' : (await greet(at)).says)
export async function mcpTool(at: At, name: string): Promise<McpTool> {
  const all = await mcpTools(at), one = all.find((t) => t.name === name) ?? all.find((t) => t.name.toLowerCase() === name.toLowerCase())
  if (one) return one
  throw new Refused(404, `it has no tool ${JSON.stringify(name.slice(0, 100))}; it has ${all.slice(0, 60).map((t) => t.name).join(', ')}${all.length > 60 ? ` and ${all.length - 60} more` : ''}`)
}
const NO = /^(deny|decline|reject|refuse|cancel|no)([^a-z]|$)/i
/** What it asks before it goes on, where that is one choice of a few: only then can a person answer it with a press. */
function askedBack(r: Record<string, unknown>): AsksBack {
  const no = () => new Refused(422, 'it asks something back in the middle of the call that cannot be answered here')
  const all = isObj(r.inputRequests) ? Object.entries(r.inputRequests) : [], [key, q] = all[0] ?? [], p = isObj(q) && q.method === 'elicitation/create' && isObj(q.params) ? q.params : null
  if (r.resultType !== 'input_required' || all.length !== 1 || !p || (p.mode !== undefined && p.mode !== 'form') || !isObj(p.requestedSchema)) throw no()
  if (r.requestState !== undefined && (typeof r.requestState !== 'string' || r.requestState.length > 256 * 1024)) throw no()
  const fields = Object.entries(isObj(p.requestedSchema.properties) ? p.requestedSchema.properties : {}), [field, f] = fields[0] ?? []
  let choices = [{ value: 'yes', label: 'Yes' }]
  if (fields.length) {
    if (fields.length > 1 || !isObj(f) || f.type !== 'string') throw no()
    const names = Array.isArray(f.enumNames) ? f.enumNames : []
    choices = Array.isArray(f.enum) ? f.enum.map((v, i) => ({ value: v as string, label: plain(names[i] ?? v, 80) })) : Array.isArray(f.oneOf) ? f.oneOf.map((x) => (isObj(x) ? { value: x.const as string, label: plain(x.title ?? x.const, 80) } : { value: '', label: '' })) : []
    if (!choices.length || choices.length > 8 || !choices.every((c) => typeof c.value === 'string' && c.value && c.value.length <= 200 && c.label)) throw no()
  }
  const yes = choices.filter((c) => !NO.test(c.value)), not = choices.find((c) => NO.test(c.value))
  if (!yes.length) throw no()
  const title = isObj(f) ? plain(f.title, 500) : '', says = [typeof p.message === 'string' ? p.message.trim().slice(0, 4000) : '', title].filter((x, i, l) => x && l.indexOf(x) === i).join('\n\n')
  return new AsksBack({ ...(r.requestState === undefined ? {} : { state: r.requestState as string }), key: key!, field: field ?? null, choices: yes, ...(not ? { no: not.label } : {}) }, says || 'It asks for a yes, and does not say more.')
}
/** `back`: what it asked when this very call was made before, with the choice of the person. */
export async function useMcp(at: At, t: McpTool, a: Record<string, unknown>, back?: { asked: Back; choice: string }): Promise<Result> {
  const heads = Object.fromEntries(t.heads.flatMap(([path, h]) => { const v = path.reduce<unknown>((x, k) => (isObj(x) ? x[k] : undefined), a); return typeof v === 'string' || typeof v === 'boolean' || Number.isSafeInteger(v) ? [[`mcp-param-${h}`, headed(String(v))]] : [] }))
  let r: Record<string, unknown>
  try { r = await request(at, 'tools/call', { name: t.name, arguments: a, ...(back ? { ...(back.asked.state === undefined ? {} : { requestState: back.asked.state }), inputResponses: { [back.asked.key]: { action: 'accept', content: back.asked.field === null ? {} : { [back.asked.field]: back.choice } } } } : {}) }, heads) } catch (err) {
    // its tools may be others by now: the next call asks for them again
    if (err instanceof Refused && err.status === 400) forgotten(at, 'tools')
    throw err instanceof Refused && err.status === 502 ? new Unsure(502, err.message) : err
  }
  if (r.resultType !== undefined && r.resultType !== 'complete') throw askedBack(r)
  const said: string[] = [], parts: { type: string; data: string }[] = []
  for (const c of Array.isArray(r.content) ? r.content : []) {
    if (!isObj(c)) continue
    const inner = isObj(c.resource) ? c.resource : null, data = typeof c.data === 'string' ? c.data : typeof inner?.blob === 'string' ? inner.blob : null
    if (typeof c.text === 'string') said.push(c.text)
    else if (typeof inner?.text === 'string') said.push(inner.text)
    else if (data !== null) parts.push({ type: plain(c.mimeType ?? inner?.mimeType, 100) || 'application/octet-stream', data })
    else if (typeof c.uri === 'string') said.push(`${plain(c.title ?? c.name, 200)}: ${plain(c.uri, 1000)}`)
  }
  if (!said.length && !parts.length && r.structuredContent !== undefined) said.push(JSON.stringify(r.structuredContent))
  const text = said.join('\n\n') || (parts.length ? '' : r.isError ? 'It did not work, and it does not say why.' : 'Done. It gave no words with it.')
  // files stand beside the words, so that a call never has to be made twice for them
  return { ...(parts.length ? { ...answerOf({ text, parts }), type: PARTS } : { body: Buffer.from(text), type: 'text/plain; charset=utf-8' }), ...(r.isError === true ? { failed: true as const } : {}) }
}
/** Words and files in one answer: {text, parts: [{type, data in base64}]} */
export const PARTS = 'application/vnd.evoflock.parts+json'
