import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { boundOf, isOff } from './bounds.ts'
import { isObj, Refused } from './format-common.ts'
import { BASE, type Format } from './models.ts'

// The way to Claude for a creature without the internet that has a login of its own. Its call goes on as it came, login and
// all, to Anthropic and nowhere else, and only when nothing in it would have Anthropic fetch or run something: a search or a
// page read there would be the internet by another door.

const MAX_BODY = 32 * 1024 * 1024, MAX_ALL = 96 * 1024 * 1024
const MAX_OPEN = 8
const FIELDS = ['model', 'messages', 'system', 'tools', 'tool_choice', 'metadata', 'max_tokens', 'thinking', 'context_management', 'output_config', 'output_format', 'cache_control', 'stream',
  'temperature', 'top_p', 'top_k', 'stop_sequences', 'service_tier', 'speed', 'inference_geo', 'betas', 'diagnostics', 'fallbacks']
// what the creature's own program runs, and a search through the tools it has. All others with a type run at the provider
const OWN = /^(custom|(bash|text_editor|memory|computer|tool_search_tool\w*)_\d{8}|tool_search_tool_\w+)$/
const SENT = /^(authorization|x-api-key|content-type|accept|user-agent|anthropic-[\w-]+|x-app|x-stainless-[\w-]+|x-claude-[\w-]+|x-client-request-id)$/
const BACK = /^(content-type|retry-after|request-id|x-should-retry|anthropic-[\w-]+)$/

const no = (what: string): never => { throw new Refused(403, `you have no internet, and ${what}`) }
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
/** Whether something in it is to be fetched by whoever gets it. What tools are given and what they answered is only text. */
function fetches(v: unknown): boolean {
  if (Array.isArray(v)) return v.some(fetches)
  if (!isObj(v)) return false
  if (isObj(v.source) && (v.source.type === 'url' || v.source.type === 'file')) return true
  return Object.entries(v).some(([k, x]) => k !== 'input' && fetches(x))
}

/** Throws a Refused when Anthropic would go somewhere for it. */
export function checkClaude(raw: Buffer): void {
  let v: unknown
  try { v = JSON.parse(raw.toString('utf8')) } catch { throw new Refused(400, 'the body must be JSON') }
  // of two fields with one name the provider might take the other one than was looked at
  if (!isObj(v) || !Buffer.from(JSON.stringify(v), 'utf8').equals(raw)) throw new Refused(400, 'the body must be plain JSON, with each field once and no space between them')
  const odd = Object.keys(v).find((k) => !FIELDS.includes(k))
  if (odd !== undefined) no(`a call with ${JSON.stringify(odd.slice(0, 40))} may need it`)
  for (const t of list(v.tools)) if (!isObj(t) || (t.type !== undefined && !(typeof t.type === 'string' && OWN.test(t.type)))) no('this tool would use it')
  if (fetches([v.system, v.messages])) no('a file must be in the call itself')
}

/** The same for a model of another provider: only tools that the creature runs itself, and only files that are in the call. */
export function checkOther(format: Format, raw: Buffer): void {
  let v: unknown
  try { v = JSON.parse(raw.toString('utf8')) } catch { return } // refused a moment later, in the words of its format
  if (!isObj(v)) return
  const bad = () => no('this call would use it')
  if (['plugins', 'web_search_options', 'mcp_servers', 'container', 'cachedContent', 'cached_content', 'prompt', 'conversation', 'previous_response_id'].some((k) => v[k] !== undefined && v[k] !== null)) bad()
  if (typeof v.model === 'string' && /:online$/.test(v.model)) bad()
  for (const t of list(v.tools)) {
    if (!isObj(t)) bad()
    else if (format === 'gemini' ? Object.keys(t).some((k) => k !== 'functionDeclarations' && k !== 'function_declarations') : format === 'messages' ? t.type !== undefined && !OWN.test(String(t.type)) : t.type !== 'function' && t.type !== 'custom') bad()
  }
  const away = (x: unknown): boolean => {
    if (Array.isArray(x)) return x.some(away)
    if (!isObj(x)) return false
    return Object.entries(x).some(([k, y]) => {
      // what a tool is given, and what it answered, is not looked up by anyone
      if (['input', 'arguments', 'args', 'response', 'text', 'thinking'].includes(k)) return k === 'input' && Array.isArray(y) && away(y)
      if (/^(image_url|file_url|video_url|audio_url|url|fileUri|file_uri|file_id)$/.test(k) && typeof y === 'string') return !y.startsWith('data:')
      return away(y)
    })
  }
  if (away([v.messages, v.input, v.contents, v.system, v.systemInstruction, v.instructions])) no('a file must be in the call itself')
}

/** Who calls, by the address it calls from: each creature has a network of its own, and can't write another sender on its
 *  packets. Creature 1 lives on this computer. */
export function callerAt(address: string | undefined): number | null {
  const a = address?.replace(/^::ffff:/i, '') ?? ''
  if (a === '127.0.0.1' || a === '::1') return 1
  const m = /^10\.90\.(\d{1,3})\.\d{1,3}$/.exec(a)
  return m ? Number(m[1]) : null
}

export function claudeRoute(o: { dir: string; reach?(url: string): string; caller?(address: string | undefined): number | null; log?(line: string): void }) {
  const open = new Map<number, number>()
  let held = 0
  const running = new Set<{ destroy(): void }>()
  const said = new Map<string, number>()
  const refuse = (res: ServerResponse, status: number, message: string) => {
    if (res.headersSent) return void res.destroy()
    const type = { 400: 'invalid_request_error', 403: 'permission_error', 404: 'not_found_error', 413: 'request_too_large', 429: 'rate_limit_error' }[status] ?? 'api_error'
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ type: 'error', error: { type, message } }))
  }
  async function go(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = /^\/claude(\/v1\/messages(?:\/count_tokens)?)(?:\?(?:beta=true)?)?$/.exec(req.url ?? '')
    const id = (o.caller ?? callerAt)(req.socket.remoteAddress)
    // whoever has the internet goes there itself
    if (id === null || !isOff(boundOf(o.dir, id), 'internet')) throw new Refused(403, 'this way is not for you')
    // asked by Claude Code to see whether anybody is there
    if (req.method === 'HEAD') return void res.writeHead(200).end()
    if (req.method !== 'POST' || !path) throw new Refused(404, 'not found')
    if (typeof req.headers.authorization !== 'string' && typeof req.headers['x-api-key'] !== 'string') throw new Refused(401, 'this needs your login')
    const mine = open.get(id) ?? 0
    if (mine >= MAX_OPEN) throw new Refused(429, `you have too many calls open at once: up to ${MAX_OPEN}`)
    open.set(id, mine + 1)
    let size = 0
    res.on('close', () => { open.set(id, open.get(id)! - 1); held -= size })
    const parts: Buffer[] = []
    let full = 0
    for await (const c of req as AsyncIterable<Buffer>) {
      if (full) continue
      full = size + c.length > MAX_BODY ? 413 : held + c.length > MAX_ALL ? 529 : 0
      if (full) { parts.length = 0; continue }
      size += c.length; held += c.length
      parts.push(c)
    }
    if (full) throw new Refused(full, full === 413 ? 'that is too big: up to 32 MB' : 'too much is being sent at once; try again in a minute')
    const body = Buffer.concat(parts)
    try { checkClaude(body) } catch (err) {
      // its words are the creature's own and are not written down
      const at = Date.now(), key = `${id} ${(err as Error).message}`
      if (at - (said.get(key) ?? 0) > 60_000) { if (said.size > 100) said.clear(); said.set(key, at); (o.log ?? console.log)(`creature ${id}: a call to Claude was refused, as it could reach the internet through it`) }
      throw err
    }
    if (res.destroyed) return
    const to = new URL((o.reach?.(BASE.anthropic) ?? BASE.anthropic) + path[1] + (/\?beta=true$/.test(req.url!) ? '?beta=true' : ''))
    const headers: OutgoingHttpHeaders = { 'content-length': body.length, 'accept-encoding': 'identity' }
    for (const [k, v] of Object.entries(req.headers)) if (SENT.test(k) && v !== undefined) headers[k] = v
    const up = (to.protocol === 'https:' ? httpsRequest : httpRequest)(to, { method: 'POST', agent: false, headers })
    running.add(up)
    up.on('socket', (s) => s.setKeepAlive(true, 60_000))
    const away = () => { running.delete(up); if (!res.headersSent) refuse(res, 502, 'your model cannot be reached right now') }
    up.on('error', away)
    up.on('close', away)
    res.on('close', () => up.destroy())
    up.on('response', (r) => {
      const status = r.statusCode ?? 502
      r.on('error', () => res.destroy())
      // it never sends anyone elsewhere, and nobody is sent there from here
      if (status < 200 || (status >= 300 && status < 400)) { up.destroy(); return refuse(res, 502, 'your model answered with something that is not an answer') }
      res.writeHead(status, Object.fromEntries(Object.entries(r.headers).filter(([k, v]) => BACK.test(k) && v !== undefined)))
      r.on('close', () => { if (!r.complete) res.destroy() })
      r.pipe(res)
    })
    up.end(body)
  }
  return {
    handle: (req: IncomingMessage, res: ServerResponse): Promise<void> => go(req, res).catch((err) => {
      if (res.destroyed) return
      if (err instanceof Refused) return refuse(res, err.status, err.message)
      console.error('the way to Claude:', (err as Error).message)
      refuse(res, 502, 'your model cannot be reached right now')
    }),
    close: () => { for (const u of running) u.destroy() },
  }
}
