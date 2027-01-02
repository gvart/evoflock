import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dayAndTime, dueAgain, dueOf, withDue } from './due-again.ts'
import { heldIn, oneLine, type Before, type AskRow, type Asks, type AskShown, type Does } from './connection-asks.ts'
import { baseOf, HEADERS, isSecret, onlyLooks, shownBase, type May } from './connection-kinds.ts'
import { closedFor, creatureWith, kindFor, markOf, mayNow, readStore, readTokens, type Connection } from './connection-store.ts'
import type { NewUse, Uses } from './connection-uses.ts'
import { fileOf, hasTools, isToolCall, lookAfterIt, outFrom, readyTool, toolPlace, tryTools } from './connection-tools.ts'
import { heardAs, seenAs } from './file-types.ts'
import { shownTime } from './ical.ts'
import { Refused } from './formats.ts'
import type { Held, HeldFiles } from './held-files.ts'
import { api, appSecrets, botOf, lookAgain, lookAt, mailsOf, ownersOf, projectsOf } from './github-app.ts'
import { secretsOfGrant } from './grants.ts'
import { serviceKey } from './service-keys.ts'
import { githubNews, newsAsk } from './github-news.ts'
import { askFor, askingOf, pressFor } from './extension-ask.ts'
import { gitAddress, gitRoute } from './github-git.ts'
import { AsksBack, partOf, sizeOfFile, Unsure, type At, type Back, type Delivers } from './tool-kit.ts'

/** How a creature uses a connection: it says what to call, and the call is made here with the secret added. It gets the
 *  answer with the secret taken out, should the service repeat it. What it reads from here must not tell of anything
 *  around it. */
export type Call = { method: string; path: string; headers?: Record<string, string>; body?: Buffer }
export type Answer = { status: number; headers: Record<string, string>; body: Buffer; /** what came of it, in words for the person */ say?: string }

const MB = 1024 * 1024
const MAX_SENT = 5 * MB, MAX_ANSWER = 5 * MB
// a file in an answer of a tool server takes a third more there
const MAX_KEPT = 8 * MB
const MAX_MS = 60_000
const MAX_OPEN = 8, MAX_OWN = 2, MAX_GIT = 4
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']
// nothing that could change who is calling, or whom
const MAY_SEND = /^(accept|accept-language|content-type|if-match|if-none-match|prefer|range|idempotency-key|notion-version|x-github-api-version|mcp-[a-z0-9-]{1,60})$/
const COMES_BACK = ['content-type', 'etag', 'link', 'location', 'retry-after', 'mcp-session-id', 'mcp-protocol-version']

export const SAY = { away: 'it could not be reached', slow: 'it took too long to answer', big: 'its answer is longer than 5 MB', none: 'you have no such connection',
  look: 'you may only look here, not change anything', path: 'path must begin with / and stay below the address of the connection' }

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&')
const bytes = (s: string) => Buffer.from(s, 'utf8').toString('latin1')
/** A secret as a service may repeat it: plain, escaped as in JSON, or as in an address. For a text of bytes. */
const anyForm = (s: string) => [...s].map((c) => {
  const units = [...Array(c.length).keys()].map((i) => `\\\\u${c.charCodeAt(i).toString(16).padStart(4, '0')}`).join('')
  const percent = [...Buffer.from(c, 'utf8')].map((b) => `%${b.toString(16).padStart(2, '0')}`).join('')
  return `(?:${literal(bytes(c))}|\\\\${literal(bytes(c))}|${units}|${percent})`
}).join('')
function hiderOf(c: Connection): (b: Buffer) => Buffer {
  const kind = kindFor(c), use = kind?.use
  const secrets = (kind?.fields ?? []).filter(isSecret).map((f) => c.values[f.id]).filter((v): v is string => typeof v === 'string' && v !== '').concat(kind?.signs === 'service' || kind?.signs === 'github' ? secretsOfGrant(c.values.grant) : [], kind?.signs === 'github' ? appSecrets(c.values) : [])
  const coded = secrets.flatMap((s) => [s, ...(use?.user ? [`${c.values[use.user] ?? ''}:${s}`] : [])]).flatMap((s) => [Buffer.from(s).toString('base64').replace(/=+$/, ''), Buffer.from(s).toString('base64url')])
  if (!secrets.length) return (b) => b
  const plain = new RegExp(secrets.map(anyForm).join('|'), 'gi'), code = new RegExp(coded.map(literal).join('|'), 'g')
  return (b) => {
    const was = b.toString('latin1'), now = was.replace(plain, '***').replace(code, '***')
    return now === was ? b : Buffer.from(now, 'latin1')
  }
}

/** The address of a call, and what of it lies below the connection's own. */
function whereTo(base: string, path: string): { url: URL; below: string } {
  const root = new URL(base), top = root.pathname.replace(/\/+$/, '')
  if (typeof path !== 'string' || path.length > 4000 || (path !== '' && !path.startsWith('/')) || path.includes('#')) throw new Refused(400, SAY.path)
  const url = path === '' ? root : URL.parse(root.origin + top + path)
  if (!url || url.origin !== root.origin || url.username || url.password || !(url.pathname + '/').startsWith(`${top}/`)) throw new Refused(400, SAY.path)
  // some servers read these as a way up, which is not seen here
  if (top && /%(2e|2f|5c)/i.test(url.pathname.slice(top.length))) throw new Refused(400, SAY.path)
  return { url, below: url.pathname.slice(top.length) }
}

type Part = { name: string; file?: string; data: Buffer }
const typeOf = (a: Call) => String(Object.entries(a.headers ?? {}).find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? '')
/** What a form with files holds. null when it is none, or holds anything that would not be shown: then a person sees it as it is. */
export function partsOf(a: Call): Part[] | null {
  const edge = /^multipart\/form-data; ?boundary=([\w-]{1,70})$/i.exec(typeOf(a))?.[1]
  if (!edge || !a.body) return null
  const out: Part[] = [], mark = Buffer.from(`\r\n--${edge}`), all = Buffer.concat([Buffer.from('\r\n'), a.body])
  if (all.indexOf(mark) !== 0) return null
  for (let at = mark.length; ;) {
    const rest = all.subarray(at, at + 4).toString('latin1')
    if (rest.startsWith('--')) return all.length - at === 2 || (all.length - at === 4 && rest === '--\r\n') ? out : null
    const top = all.indexOf('\r\n\r\n', at), end = top < 0 ? -1 : all.indexOf(mark, top + 4)
    if (!rest.startsWith('\r\n') || end < 0 || out.length >= 40) return null
    const m = /^content-disposition: form-data; name="([^"\r\n]*)"(?:; filename="([^"\r\n]*)")?(?:\r\ncontent-type: [\w.+-]+\/[\w.+-]+)?$/i.exec(all.subarray(at + 2, top).toString('utf8'))
    if (!m) return null
    out.push({ name: m[1]!, ...(m[2] === undefined ? {} : { file: m[2] }), data: all.subarray(top + 4, end) })
    at = end + mark.length
  }
}
const sized = (n: number) => (n < 1000 ? `${n} bytes` : n < 1e6 ? `${Math.round(n / 1000)} KB` : `${(n / 1e6).toFixed(1)} MB`)
/** A form as a person reads it: each of its fields, and its films, pictures and sounds to look at or hear. */
function formShown(a: Call, to: string): AskShown | undefined {
  const parts = partsOf(a)
  if (!parts) return undefined
  const files = parts.filter((p) => p.file !== undefined)
  return { tool: `${a.method} ${to}`, ...(a.method === 'POST' && to === '/v1/voices/add' && files.length ? { wants: 'send a recording of a voice to ElevenLabs, which makes a voice of it' } : {}),
    lines: [...parts.map((p) => ({ name: p.file === undefined ? p.name : 'File', value: p.file === undefined ? p.data.toString('utf8') : `${p.file}, ${sized(p.data.length)}` })), ...Object.entries(a.headers ?? {}).filter(([k]) => k.toLowerCase() !== 'content-type').map(([name, value]) => ({ name, value }))],
    files: files.flatMap((p, n) => { const type = seenAs(p.file!) ?? heardAs(p.file!); return type ? [{ n, name: p.file!, type, size: p.data.length }] : [] }) }
}
/** At ElevenLabs an agent that may act alone has texts spoken and sounds made. Anything else waits for a yes: above all a
 *  recording of somebody, which never leaves the home without one. */
export const mustAsk = (host: string, below: string, a: Call): boolean => /(^|\.)elevenlabs\.io$/i.test(host) && !(a.method === 'POST' && /^\/v1\/(text-to-speech|text-to-dialogue|sound-generation|music)(\/|$)/.test(below) && /^(application\/json *(;|$)|$)/i.test(typeOf(a)))

const OF_NET = /^(ENOTFOUND|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|EAI_AGAIN|CERT_[A-Z_]+|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|ERR_TLS_[A-Z_]+|UND_ERR_[A-Z_]+)$/
/** A call that would do more than look, where a yes is needed first. */
class NeedsYes extends Error {
  readonly call: Call
  /** of a tool: what it does, and how a person reads it */
  readonly tool: { does: Does; shown: AskShown; /** each use waits for a yes, such as a post */ long?: true } | undefined
  /** the service itself asks before it does it */
  readonly back: Back | undefined
  constructor(call: Call, tool?: NeedsYes['tool'], back?: Back) { super('it needs a yes'); this.call = call; this.tool = tool; this.back = back }
}
/** What is told of a call that is about to be made: whether it only looks. What it gives back hears how it went: the status,
 *  or null when it never reached the service. It throws when the call may not be made. */
/** What the home's projects allow at GitHub: see Delivers. */
export type Delivery = { passes: { repo: string; number: number; commit: string; creature: number; life: number }[]; undo: { repo: string; number: number; creature: number; life: number }[]; operators: { creature: number; life: number }[]; handed: { repo: string; creature: number; life: number }[]; /** how many new things somebody's team begins in a week at most */ paces: { creature: number; life: number; out: number }[]; /** the projects that are not over; null from a home that does not say */ open: number[] | null; /** who is in which, and its number for them */ teams: { creature: number; life: number; n: number; id: number; name: string; rests: boolean; out: number | null }[] }
function deliveryFrom(v: Record<string, unknown>): Delivery {
  const int = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x >= 0, list = (x: unknown) => (Array.isArray(x) ? x.slice(0, 2000) as Record<string, unknown>[] : [])
  const who = (x: Record<string, unknown>) => x !== null && typeof x === 'object' && int(x.creature) && int(x.life), place = (x: Record<string, unknown>) => who(x) && typeof x.repo === 'string' && /^[\w.-]{1,100}\/[\w.-]{1,100}$/.test(x.repo), at = (x: Record<string, unknown>) => place(x) && int(x.number)
  return { passes: list(v.passes).filter((x) => at(x) && typeof x.commit === 'string' && /^[0-9a-f]{40}$/.test(x.commit)) as Delivery['passes'], undo: list(v.undo).filter(at) as Delivery['undo'], operators: list(v.operators).filter(who) as Delivery['operators'], handed: list(v.handed).filter(place) as Delivery['handed'], paces: list(v.paces).filter((x) => who(x) && int(x.out) && x.out !== 0) as Delivery['paces'],
    open: Array.isArray(v.open) ? (v.open as unknown[]).filter(int) as number[] : null, teams: list(v.teams).filter((x) => who(x) && int(x.n) && int(x.id) && typeof x.name === 'string').map((x) => ({ creature: x.creature, life: x.life, n: x.n, id: x.id, name: (x.name as string).slice(0, 200), rests: x.rests === true, out: int(x.out) && x.out !== 0 ? x.out : null })) as Delivery['teams'] }
}
const minuteOf = (t: number, zone: string) => shownTime(t, zone).slice(0, 16).replace('T', ', ')
/** The first thing the person reads of a call that went out before, or may have: a second yes puts it there twice. */
const beforeLine = (b: Before, zone: string): { name: string; value: string } => b.how === 'done' ? { name: 'Was done before', value: `After your yes, ${minuteOf(b.at, zone)}${b.say ? `: ${b.say}` : ''}. A yes now does it once more` }
  : b.how === 'maybe' ? { name: 'May be done already', value: `You said yes before, and it was cut off ${minuteOf(b.at, zone)}. Look there first: a yes now can do it twice` } : { name: 'Asked twice', value: `The same waits for your yes since ${minuteOf(b.at, zone)}. One yes is enough` }
/** The same for whoever asks. */
const beforeWord = (b: Before, zone: string): string => b.how === 'waits' ? '' : ` But the same ${b.how === 'done' ? `was done after a yes, ${minuteOf(b.at, zone)}${b.say ? `: ${b.say}` : ''}` : `was asked for before and cut off ${minuteOf(b.at, zone)}, so it may be there already`}. Look there now. If this is not meant to be done a second time, tell your person to say no to it.`
type Count = (looks: boolean, path: string, does?: Does) => (status: number | null) => void
const NEVER_THERE = /^(ENOTFOUND|ECONNREFUSED|EAI_AGAIN)$/
type How = { /** an extension reads for the person's own screen, never for an agent: at GitHub it may then get a path, not only use a tool */ reads?: boolean; /** the signed-in person pressed a button of a card and said yes there: done in their name, whatever agents may do with this connection */ person?: boolean; gone?: AbortSignal; ms?: number; free?: boolean; /** programs of a stranger may make this call: every one needs a yes, also one that only looks, as an address can carry something out */ each?: boolean; may?: May; count?: Count; /** by which clock times are meant */ zone?: string; /** who calls; what a tool server remembers of one is not for another */ who?: string; /** a large file that whoever calls handed over */ held?: (id: string) => Held | null; /** whether a branch is one that whoever calls pushed */ mine?: (repo: number, branch: string) => boolean; delivery?: Delivers; /** the person's answer to what the service asked when this call was made before */ back?: { asked: Back; choice: string } }
const inTime = (o: How) => { const late = AbortSignal.timeout(o.ms ?? MAX_MS); return { late, signal: AbortSignal.any([late, ...(o.gone ? [o.gone] : [])]) } }
const atOf = (c: Connection, o: How, signal: AbortSignal): At => ({ values: c.values, signal, zone: o.zone ?? 'UTC', now: Date.now(), key: createHash('sha256').update(JSON.stringify([c.id, c.kind, c.values, o.who ?? ''])).digest('hex'), ...(o.held ? { held: o.held } : {}), ...(c.projects ? { projects: c.projects } : {}), ...(c.by ? { by: c.by } : {}), ...(o.mine ? { mine: o.mine } : {}), ...(o.delivery ? { delivery: o.delivery } : {}), ...(kindFor(c)?.signs === 'service' ? { fresh: (was?: string) => serviceKey(c.values, serviceOf(c), was) } : {}) })
/** Whom somebody signed in at, for what is said about it. */
const serviceOf = (c: Connection) => { const by = kindFor(c)?.by; return by === 'google' ? 'Google' : by === 'buffer' ? 'Buffer' : URL.parse(String(c.values.address))?.host ?? 'the service' }
const codeOf = (err: unknown) => { const e = err as { code?: unknown; cause?: { code?: unknown } }; return String(e.cause?.code ?? e.code ?? '') }
/** What went wrong while a tool was used, in words that hold nothing secret. */
function wrongOf(c: Connection, err: unknown, late: AbortSignal, unsure: boolean): Refused {
  const may = unsure ? '. It may have been done, or not: look before you do it again' : ''
  if (err instanceof Refused) return new Refused(err.status === 401 ? 422 : err.status, hiderOf(c)(Buffer.from(err.message)).toString('utf8') + may)
  if (late.aborted) return new Refused(504, SAY.slow + may)
  const code = codeOf(err)
  return new Refused(502, `${SAY.away}${OF_NET.test(code) ? ` (${code})` : ''}${may}`)
}
/** Uses a tool of a connection that offers them. */
async function useTool(c: Connection, a: Call, may: May, o: How): Promise<Answer> {
  const { late, signal } = inTime(o), at = atOf(c, o, signal)
  let ready, shown: AskShown | undefined
  try {
    ready = await readyTool(c.kind, a, at, o.person === true)
    if (ready.only && !ready.looks) throw new Refused(403, SAY.look)
    if (o.person) shown = undefined
    else if (o.each && !(may === 'look' && !ready.looks) && a.method !== 'GET') shown = await ready.shows()
    else if (!ready.looks && !o.free && (may === 'ask' || (may === 'alone' && ready.always))) shown = await ready.shows()
  } catch (err) { throw wrongOf(c, err, late, false) }
  if (shown) throw new NeedsYes(ready.call, { does: ready.does, shown, ...(ready.always ? { long: true as const } : {}) })
  if (!o.person && may === 'look' && !ready.looks) throw new Refused(403, SAY.look)
  const ended = o.count?.(ready.looks, ready.path, ready.does)
  try {
    const r = await ready.run(o.back)
    ended?.(r.status)
    return r.body.length > MAX_KEPT ? { status: 502, headers: { 'content-type': 'text/plain' }, body: Buffer.from(SAY.big) } : { ...r, body: hiderOf(c)(r.body) }
  } catch (err) {
    if (err instanceof AsksBack) {
      // it was not done yet, and only the person answers this: whoever calls never sees it
      ended?.(null)
      const s = await ready.shows(), hide = (v: string) => hiderOf(c)(Buffer.from(v)).toString('utf8')
      throw new NeedsYes(ready.call, { does: ready.does, shown: { ...s, wants: `go on with “${s.tool}”, and ${c.name} asks you to confirm that`, lines: [{ name: `${c.name} asks`, value: hide(err.says), rich: true }, ...s.lines] } }, err.back)
    }
    // refused, or never there: nothing was done. After anything else nobody knows
    const unsure = !ready.looks && (err instanceof Refused ? err instanceof Unsure : !NEVER_THERE.test(codeOf(err)))
    if (!unsure) ended?.(null)
    throw wrongOf(c, err, late, unsure)
  }
}
/** Whether a connection with tools can be reached and lets us in, in words for the person. */
export async function tryConnection(c: Connection, ms: number): Promise<{ ok: boolean; say: string; field?: string }> {
  const { late, signal } = inTime({ ms })
  try { return { ok: true, say: hiderOf(c)(Buffer.from(await tryTools(c.kind, atOf(c, { who: `try ${Date.now()}` }, signal)))).toString('utf8') } } catch (err) {
    const m = wrongOf(c, err, late, false).message
    return { ok: false, say: `${m[0]!.toUpperCase()}${m.slice(1)}${/[.!?]$/.test(m) ? '' : '.'}`, ...(err instanceof Refused && err.status === 401 ? { field: 'secret' } : {}) }
  }
}
/** Makes one call. `may`: what is allowed now, or else what the connection says; `free`: anything, for a test by a person or
 *  after their yes. */
/** Where it is kept that a sign-in ended: set where the uses are kept. Without it nothing is noted. */
let signIns: { /** null until what was kept could be read */ over: Set<string> | null; store(): Uses | null } | null = null
const ENDED = /sign-in at .{1,80} has ended|has to sign in again/
/** Notes what a call told about the sign-in of its connection: ended when the service said so, fine when it answered. */
function noteSignIn(c: Connection, err?: unknown): void {
  if (!signIns) return
  const over = err instanceof Refused && ENDED.test(err.message)
  if (err !== undefined && !over) return
  try {
    const all = signIns.store()
    if (!all) return
    const known = (signIns.over ??= new Set(all.ended()))
    if (over === known.has(c.id)) return
    all.signIn(c.id, over); if (over) known.add(c.id); else known.delete(c.id)
  } catch { /* then it is said at the next call */ }
}
/** Makes one call, and notes whether the sign-in of its connection still holds. */
export async function callWith(c: Connection, a: Call, o: How = {}): Promise<Answer> {
  let r: Answer
  try { r = await callOnce(c, a, o) } catch (err) { noteSignIn(c, err); throw err }
  if (r.status < 400) noteSignIn(c)
  return r
}
async function callOnce(c: Connection, a: Call, o: How = {}): Promise<Answer> {
  const use = kindFor(c)?.use, may = o.free ? 'alone' : o.may ?? c.may
  if (!use) throw new Refused(409, 'this connection cannot be used yet')
  if (!METHODS.includes(a.method)) throw new Refused(400, `method must be one of ${METHODS.join(', ')}`)
  if (o.reads && a.method === 'GET' && kindFor(c)?.signs === 'github' && !/^\/tools(\/|$)/.test(a.path)) {
    const { late, signal } = inTime(o)
    try { const r = await lookAt(c.values, signal, a.path, MAX_ANSWER); return { status: 200, headers: { 'content-type': r.type }, body: hiderOf(c)(r.body) } } catch (err) { throw wrongOf(c, err, late, false) }
  }
  if (typeof a.path === 'string' && isToolCall(c.kind, a.path)) return useTool(c, a, may, o)
  const { url, below } = whereTo(baseOf(c.kind, use, c.values), a.path)
  const headers: Record<string, string> = { 'user-agent': 'connection', ...HEADERS[c.kind] }
  const own: Record<string, string> = {}
  for (const [k, v] of Object.entries(a.headers ?? {})) {
    const name = k.toLowerCase()
    if (!MAY_SEND.test(name)) throw new Refused(400, `the header ${JSON.stringify(k.slice(0, 60))} cannot be sent`)
    if (typeof v !== 'string' || !/^[\t\x20-\x7e]{0,2000}$/.test(v)) throw new Refused(400, `the header ${name} must be plain text`)
    headers[name] = own[name] = v
  }
  let body = a.body?.length ? a.body : undefined
  if (body && (a.method === 'GET' || a.method === 'HEAD')) throw new Refused(400, 'a GET has no body')
  let rpc: unknown
  if (c.kind === 'mcp' && (may !== 'alone' || c.money || o.each)) {
    // sent as it was understood here: a name given twice could be read in another way there
    let v: unknown
    try { v = JSON.parse(body?.toString('utf8') ?? '') } catch { throw new Refused(400, 'the body must be one JSON-RPC message') }
    rpc = (v as { method?: unknown } | null)?.method
    if (Array.isArray(v) || typeof rpc !== 'string') throw new Refused(400, 'the body must be one JSON-RPC message')
    body = Buffer.from(JSON.stringify(v))
    headers['mcp-method'] = own['mcp-method'] = rpc
  } else if (c.kind === 'mcp') try { rpc = JSON.parse(body?.toString('utf8') ?? '')?.method } catch { /* it is the service that says so */ }
  const looks = onlyLooks(c.kind, a.method, below, rpc)
  const each = o.each && !(may === 'look' && !looks) && !(c.kind === 'mcp' && typeof rpc === 'string' && /^(initialize|ping|tools\/list|notifications\/initialized)$/.test(rpc))
  const must = !looks && !o.free && may === 'alone' && mustAsk(url.hostname, below, a)
  if (each || must || (may !== 'alone' && !looks)) {
    if (each || must || may === 'ask') {
      const call: Call = { method: a.method, path: a.path === '' ? '' : below + url.search, headers: own, ...(body ? { body } : {}) }, shown = formShown(call, below + url.search)
      throw new NeedsYes(call, shown ? { does: 'sends', shown } : undefined)
    }
    throw new Refused(403, SAY.look)
  }
  if (body) headers['content-type'] ??= 'application/json'
  if (c.kind === 'mcp') headers.accept ??= 'application/json, text/event-stream'
  const secret = c.values[use.secret]
  // after all else, so nothing takes its place
  if (typeof secret === 'string' && secret) {
    if (use.how === 'bearer') headers.authorization = `Bearer ${secret}`
    if (use.how === 'basic') headers.authorization = `Basic ${Buffer.from(`${c.values[use.user ?? ''] ?? ''}:${secret}`).toString('base64')}`
    if (use.how === 'header') headers[use.header!.toLowerCase()] = secret
  }
  const ended = o.count?.(looks, below + url.search)
  const { late, signal } = inTime(o)
  try {
    // a redirect is told, never followed: it could lead the secret elsewhere
    const r = await fetch(url, { method: a.method, headers, redirect: 'manual', signal, ...(body ? { body: new Uint8Array(body) } : {}) })
    ended?.(r.status)
    // what was not unpacked here cannot be looked through for the secret
    if (!/^((identity|gzip|x-gzip|deflate|br)(, *|$))*$/i.test(r.headers.get('content-encoding') ?? '')) { await r.body?.cancel(); throw new Refused(502, 'it answered in a form that cannot be read') }
    const parts: Uint8Array[] = []
    let size = 0
    for await (const p of r.body ?? []) {
      size += p.length
      if (size > MAX_ANSWER) throw new Refused(502, SAY.big)
      parts.push(p)
    }
    const hide = hiderOf(c)
    const back = Object.fromEntries(COMES_BACK.flatMap((h) => { const v = r.headers.get(h); return v === null ? [] : [[h, hide(Buffer.from(v, 'latin1')).toString('latin1')]] }))
    return { status: r.status, headers: back, body: hide(Buffer.concat(parts)) }
  } catch (err) {
    if (err instanceof Refused) throw err
    if (late.aborted) throw new Refused(504, SAY.slow)
    // an error of the network by its short name only: its text can hold the address, and that the secret
    const code = String((err as { cause?: { code?: unknown } }).cause?.code ?? '')
    if (NEVER_THERE.test(code)) ended?.(null)
    throw new Refused(502, `${SAY.away}${OF_NET.test(code) ? ` (${code})` : ''}`)
  }
}

const readAll = (req: IncomingMessage, max: number): Promise<Buffer> => new Promise((resolve, reject) => {
  let size = 0
  const parts: Buffer[] = []
  req.on('data', (b: Buffer) => { size += b.length; if (size <= max) parts.push(b); else parts.length = 0 })
  req.on('end', () => (size > max ? reject(new Refused(413, 'that is more than 5 MB')) : resolve(Buffer.concat(parts))))
  req.on('error', reject)
  req.on('close', () => reject(new Error('the client left')))
})

/** What a call does, for the words of the question. */
function doesOf(c: Connection, method: string): Does {
  const group = kindFor(c)?.group
  return method === 'DELETE' ? 'deletes' : group === 'make' ? 'pays' : group === 'accounts' ? 'sends' : 'changes'
}
const lifeOf = (c: Connection, creature: number) => c.given.find((g) => g.creature === creature)!.life
const placeOf = (c: Connection) => toolPlace(c.kind, c.values) ?? shownBase(c.kind, kindFor(c)!.use!, c.values)
const json = (res: ServerResponse, v: unknown) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)) }
async function bodyOf(req: IncomingMessage, max: number): Promise<Record<string, unknown>> {
  let v: unknown
  try { v = JSON.parse((await readAll(req, max)).toString('utf8')) } catch (err) { if (err instanceof SyntaxError) throw new Refused(400, 'that is not JSON'); throw err }
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {}
}
/** Longer than any call may take is not waited for by whoever says yes. */
const YES_MS = 45_000
/** A large file takes longer: whoever said yes is told that it is on its way, and it goes on. */
const LONG_MS = 45 * 60_000, PATIENT_MS = 40_000
const PIECE = 1024 * 1024

/** What the relay answers below /connections. Read anew at every call: one that was taken back ends at once. `asks`: where
 *  calls wait for a yes; without it none that needs one is made. */
export function connectionRoutes(dir: string, asks: () => Asks | null = () => null, uses: () => Uses | null = () => null, zone: () => string = () => 'UTC', files: () => HeldFiles | null = () => null, patient = PATIENT_MS, /** whether programs of a stranger lie in its home */ strange: (creature: number) => boolean = () => false) {
  // when nobody can say, nothing is done
  const fromElsewhere = (creature: number) => { try { return strange(creature) } catch (err) { console.error('connections:', (err as Error).message); throw new Refused(503, 'your connections cannot be used right now') } }
  /** Whether it pushed that branch, in the life it is in. */
  signIns = { over: null, store: uses }
  const mineOf = (creature: number, life: number) => (repo: number, branch: string) => { const by = uses()?.branches.ownerOf(repo, branch); return by?.creature === creature && by.life === life }
  const heldOf = (creature: number) => (id: string) => files()?.find(creature, id) ?? null
  /** What the teams allow at GitHub, as the home told it last. It is not kept: the home says it again every half minute. */
  let delivery: Delivery = { passes: [], undo: [], operators: [], handed: [], paces: [], open: null, teams: [] }
  let told = false
  const sameRepo = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
  const deliveryOf = (creature: number, life: number): Delivers => {
    const me = (x: { creature: number; life: number }) => x.creature === creature && x.life === life
    return {
      passed: (repo, number) => delivery.passes.find((x) => me(x) && x.number === number && sameRepo(x.repo, repo))?.commit ?? uses()?.reverts.shaOf(repo, number, { creature, life }) ?? null,
      undoes: (repo, number) => delivery.undo.some((x) => me(x) && x.number === number && sameRepo(x.repo, repo)),
      operator: delivery.operators.some(me),
      handed: (repo) => delivery.handed.some((x) => me(x) && sameRepo(x.repo, repo)),
      ours: (repo, branch) => uses()?.branches.ownerOf(repo, branch) != null,
      told,
      allow: (repo, number, commit, undoes) => uses()?.reverts.add(repo, number, undoes, commit, { creature, life }),
      undoneBy: (repo, number) => uses()?.reverts.of(repo, number) ?? null,
      started: uses()?.started ?? null,
    }
  }
  /** Keeps a call that does more than look, or whose answer is kept in a file. Where money is counted, none is made that is not. */
  const counting = (c: Connection, who: Pick<NewUse, 'creature' | 'life' | 'ask'>, method: string, file: string | null): Count => (looks, path, does) => {
    if (looks && !file) return () => {}
    const all = uses()
    let id: number | undefined
    try { id = all?.begin({ ...who, connection: c.id, does: looks ? null : does ?? doesOf(c, method), method, path }, c.money) } catch (err) {
      if (err instanceof Refused) throw err
      console.error('what is done with a connection cannot be counted:', (err as Error).message)
    }
    if (!all || id === undefined) { if (c.money && !looks) throw new Refused(503, 'what this costs cannot be counted right now, so it was not sent'); return () => {} }
    const use = id
    return (status) => { try { if (status === null) all.drop(use); else all.end(use, status, file) } catch (err) { console.error('what was done with a connection could not be kept:', (err as Error).message) } }
  }
  const open = new Map<number, number>()
  const askable = () => {
    const a = asks()
    if (!a) throw new Refused(503, 'your person cannot be asked right now, and this needs their yes')
    return a
  }
  const readable = () => { try { return readStore(dir) } catch (err) { console.error('connections:', (err as Error).message); throw new Refused(503, 'your connections cannot be read right now') } }
  /** The connection of a question, if whoever asked still has it. */
  const stillHas = (r: AskRow, s = readable(), tokens = readTokens(dir)) =>
    (tokens[r.creature] === r.mark ? s.connections.find((c) => c.id === r.connection && c.given.some((g) => g.creature === r.creature && g.life === r.life) && kindFor(c)?.use && !closedFor(s, c, r.creature)) : undefined)
  const own = (r: AskRow) => ({ id: r.id, connection: r.connection, name: r.name, method: r.call.method, path: r.call.path, at: r.at, state: r.state, answeredAt: r.answeredAt, status: r.status, say: r.say, ...(r.trouble ? { trouble: r.trouble } : {}) })
  /** What was to go out while nobody said yes gets a new day, and the card says so before the person is asked again. */
  function moveDue(a: Asks): void {
    const by = new Map<string, AskRow[]>(), z = zone(), now = Date.now()
    for (const r of a.planned()) { const k = `${r.creature} ${r.life} ${r.project ?? ''}`, l = by.get(k); if (l) l.push(r); else by.set(k, [r]) }
    for (const l of by.values()) {
      const own = l[0]!.project == null ? undefined : delivery.teams.find((p) => p.id === l[0]!.project), out = own ? own.out ?? 0 : Math.max(0, ...delivery.paces.filter((p) => p.creature === l[0]!.creature && p.life === l[0]!.life).map((p) => p.out))
      for (const [id, at] of dueAgain(l.map((r) => ({ id: r.id, due: r.due!, at: r.movedTo ?? r.due!, fixed: r.state !== 'waiting' })), now, out ? 7 * 86_400_000 / out : null)) {
        const r = l.find((x) => x.id === id)!, was = dayAndTime(r.movedTo ?? r.due!, z), day = dayAndTime(at, z)
        const line = { name: 'New day', value: r.due! <= now ? `${day}. It was to go out ${dayAndTime(r.due!, z)}, and waited for your yes` : `${day}. What waited before it goes out first` }
        a.move(id, at, withDue(r.call.body!, at), r.shown ? { ...r.shown, lines: [line, ...r.shown.lines.filter((x) => x.name !== 'New day').map((x) => (x.name === 'Seen by' ? { ...x, value: x.value.replace(was, day) } : x))] } : null)
      }
    }
  }
  let looking = false
  /** What went out is looked at again some time later, since a service may refuse or take down what it took at first. Nobody waits for it. */
  async function lookAtSent(a: Asks): Promise<void> {
    if (looking) return
    const due = a.toLook()
    if (!due.length) return
    looking = true
    try {
      for (const r of due) try {
        const c = readable().connections.find((x) => x.id === r.connection), got = a.got(r.id)
        // without the connection nobody can look any more
        if (!c || !got || placeOf(c) !== r.to) { a.looked(r.id, null); continue }
        const o = { ms: 20_000, zone: zone(), who: `${r.creature} ${r.life}` }, t = await lookAfterIt(c.kind, r.call.path, r.call.body, got.body, atOf(c, o, inTime(o).signal))
        a.looked(r.id, t === null ? null : hiderOf(c)(Buffer.from(t)).toString('utf8'))
        if (t) console.log(`creature ${r.creature}: connection ${r.connection}: what went out with ${r.id} is not as it should be`)
      } catch (err) { console.error(`what went out with ${r.id} could not be looked at:`, (err as Error).message); a.looked(r.id, undefined) }
    } finally { looking = false }
  }

  async function creature(req: IncomingMessage, res: ServerResponse, address: string, token: string | undefined, query = ''): Promise<void> {
    const me = token ? creatureWith(dir, token) : null
    if (me === null) throw new Refused(401, 'this needs your token')
    const store = readable
    const mine = (s = store()) => s.connections.filter((c) => c.given.some((g) => g.creature === me) && kindFor(c)?.use && !closedFor(s, c, me))
    // an engine from before there were questions knows only look and alone, and leaves out what says anything else
    const about = (c: Connection, s = store()) => { const may = mayNow(s, c, me) === 'alone' && fromElsewhere(me) ? 'ask' : mayNow(s, c, me); return { id: c.id, name: c.name, kind: kindFor(c)!.name, ...(hasTools(c.kind) ? { tools: true } : {}), ...(may === 'ask' ? { may: 'alone', asks: true } : { may }) } }
    if (address === '/connections' && req.method === 'GET') { const s = store(); return json(res, { connections: await Promise.all(mine(s).map(async (c) => ({ ...about(c, s), ...(kindFor(c)!.signs === 'github' ? { git: await Promise.all([ownersOf(c.values), mailsOf(c.values, c.by)]).then(([names, m]) => ({ names, ...m })) } : {}) }))) }) }
    const [, repos, below] = /^\/connections\/git\/([a-z0-9]{1,40})(\/.*)$/.exec(address) ?? []
    if (repos) return git(req, res, me, repos, below!, query, mine)
    if (/^\/connections\/asks(\/|$)/.test(address)) {
      const all = askable().of(me, markOf(token!))
      const kept = req.method === 'POST' ? all.find((x) => `/connections/asks/${x.id}/kept` === address) : undefined
      if (kept) { uses()?.keptAs(me, kept.life, kept.id, (await bodyOf(req, 8 * 1024)).file); return json(res, {}) }
      if (req.method !== 'GET') throw new Refused(404, 'not found')
      if (address === '/connections/asks') return json(res, { asks: all.map(own) })
      const r = all.find((x) => `/connections/asks/${x.id}` === address)
      if (!r) throw new Refused(404, 'you did not ask for that')
      const got = askable().got(r.id)
      return json(res, { ...own(r), ...(got ? { answer: { status: got.status, headers: got.headers, body: got.body.toString('base64') } } : {}) })
    }
    if (address === '/connections/files' && req.method === 'POST') {
      const q = new URLSearchParams(query), all = files()
      if (!all) throw new Refused(503, 'large files cannot be taken right now')
      if (!mine().some((c) => hasTools(c.kind))) throw new Refused(403, SAY.none)
      const f = await all.take(req, { creature: me, mark: markOf(token!) }, q.get('name') ?? '', Number(q.get('size')))
      return json(res, { id: f.id, name: f.name, size: f.size })
    }
    const left = (c: Connection) => {
      const all = c.money && uses()
      return all ? [{ name: 'Left to spend today', value: `$${all.left(c.id, c.money!).toFixed(2)} of $${c.money!.day.toFixed(2)}. Each call that does more than look counts as $${c.money!.each}` }] : []
    }
    const id = /^\/connections\/([a-z0-9]{1,40})$/.exec(address)?.[1]
    if (!id || (req.method !== 'GET' && req.method !== 'POST')) throw new Refused(404, 'not found')
    const find = (s = store()) => { const c = mine(s).find((x) => x.id === id); if (!c) throw new Refused(404, SAY.none); return c }
    const c = find()
    if (req.method === 'GET') return json(res, { ...about(c), guide: c.guide, values: kindFor(c)!.fields.filter((f) => !isSecret(f) && c.values[f.id] !== undefined).map((f) => ({ name: f.name, value: c.values[f.id] })).concat(left(c)) })

    const calls = open.get(me) ?? 0
    if (calls >= MAX_OWN || [...open.values()].reduce((x, y) => x + y, 0) >= MAX_OPEN) throw new Refused(429, 'too many calls are open at once; try again in a moment')
    open.set(me, calls + 1)
    const gone = new AbortController(), from = Date.now()
    res.on('close', () => gone.abort())
    let how = 'refused'
    try {
      const v = await bodyOf(req, Math.ceil(MAX_SENT * 4 / 3) + 64 * 1024)
      if (typeof v.method !== 'string' || typeof v.path !== 'string') throw new Refused(400, 'a call needs a method and a path')
      if (v.headers !== undefined && (typeof v.headers !== 'object' || v.headers === null || Array.isArray(v.headers))) throw new Refused(400, 'headers must be names with texts')
      // as it is now: sending may have taken long
      const s = store(), now = find(s)
      const call: Call = { method: v.method.toUpperCase(), path: v.path, headers: v.headers as Record<string, string> | undefined, ...(typeof v.body === 'string' ? { body: Buffer.from(v.body, 'base64') } : {}) }
      try {
        const a = await callWith(now, call, { gone: gone.signal, may: mayNow(s, now, me), each: fromElsewhere(me), zone: zone(), who: `${me} ${lifeOf(now, me)}`, held: heldOf(me), mine: mineOf(me, lifeOf(now, me)), delivery: deliveryOf(me, lifeOf(now, me)), count: counting(now, { creature: me, life: lifeOf(now, me) }, call.method, oneLine(v.file, 300)) })
        how = String(a.status)
        json(res, { status: a.status, headers: a.headers, body: a.body.toString('base64') })
      } catch (err) {
        if (!(err instanceof NeedsYes)) throw err
        const team = typeof v.project === 'number' ? delivery.teams.find((x) => x.creature === me && x.life === lifeOf(now, me) && x.n === v.project) : undefined
        if (typeof v.project === 'number' && told && !team) throw new Refused(400, 'you are in no project with that number: project_look shows yours')
        const was = err.back ? null : askable().before({ connection: now.id, call: err.call }), shown = err.tool?.shown
        const ask = askable().put({ creature: me, life: lifeOf(now, me), mark: markOf(token!), connection: now.id, name: now.name, kind: kindFor(now)!.name, does: err.tool?.does ?? doesOf(now, err.call.method), shown: shown && was ? { ...shown, lines: [beforeLine(was, zone()), ...shown.lines] } : shown, to: placeOf(now), why: oneLine(v.why, 500), call: err.call, back: err.back, ...(err.tool?.long ? { long: true } : {}), due: dueOf(err.call.path, err.call.body, zone()), project: team?.id ?? null })
        moveDue(askable())
        const moved = askable().get(ask)?.movedTo ?? null
        how = `waits for a yes (${ask})`
        json(res, { status: 202, headers: {}, waits: ask, body: Buffer.from(`This waits for a yes from your person, as ${ask}. ${err.back ? 'The service itself asks for it, and nothing was done yet' : 'Nothing was sent'}. Do not send it again: when they say yes it is made just as you gave it, and you are told what came of it.${moved === null ? '' : ` Posts of yours from before still wait or are planned, so this one is to go out ${minuteOf(moved, zone())}.`}${was ? beforeWord(was, zone()) : ''}`).toString('base64') })
      }
    } finally {
      const left = open.get(me)! - 1
      if (left) open.set(me, left); else open.delete(me)
      // the path is in the creature's own journal, and can say more than a log should
      console.log(`creature ${me}: connection ${id}: ${how} in ${Date.now() - from} ms`)
    }
  }

  const pushing = new Map<number, number>()
  /** git itself, for a connection to GitHub. What goes wrong is said in plain text: git shows that to whoever uses it. */
  async function git(req: IncomingMessage, res: ServerResponse, me: number, id: string, below: string, query: string, mine: (s?: ReturnType<typeof readable>) => Connection[]): Promise<void> {
    const from = Date.now(), calls = pushing.get(me) ?? 0
    let how = 'refused'
    pushing.set(me, calls + 1)
    try {
      if (calls >= MAX_GIT) throw new Refused(429, 'too many calls of git are open at once; try again in a moment')
      const s = readable(), c = mine(s).find((x) => x.id === id && kindFor(x)?.signs === 'github'), to = gitAddress(below)
      if (!c || !to) throw new Refused(404, c ? 'use git itself for this' : SAY.none)
      if (fromElsewhere(me)) throw new Refused(403, 'git is closed to you, as programs of somebody else lie in your home; use the tools of this connection, and your person is asked about each use')
      const who = { creature: me, life: lifeOf(c, me) }
      how = await gitRoute(req, res, to, query, { values: c.values, projects: c.projects, by: c.by, may: mayNow(s, c, me), me: who, branches: uses()?.branches ?? null, count: (what) => counting(c, who, 'PUSH', null)(false, what, 'changes') })
    } catch (err) {
      if (!(err instanceof Refused)) console.error('git:', codeOf(err) || (err as Error).name)
      if (res.headersSent) return void res.destroy()
      // not 401: git would ask for a password that there is not
      res.writeHead(err instanceof Refused ? (err.status === 401 ? 403 : err.status) : 502, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' })
      res.end(`${err instanceof Refused ? err.message : 'GitHub could not be reached'}\n`)
      req.resume()
    } finally {
      const left = pushing.get(me)! - 1
      if (left) pushing.set(me, left); else pushing.delete(me)
      console.log(`creature ${me}: connection ${id}: ${how} in ${Date.now() - from} ms`)
    }
  }

  /** The questions, for the person, through the helper: the relay has checked its word. */
  async function person(req: IncomingMessage, res: ServerResponse, address: string, query = ''): Promise<void> {
    if (address === '/delivery') {
      delivery = deliveryFrom(await bodyOf(req, 512 * 1024)); told = true
      if (delivery.open) for (const r of asks()?.endedBut(delivery.open) ?? []) files()?.done(heldIn(r.call.body))
      return json(res, {})
    }
    if (address === '/uses') {
      const all = uses()
      if (!all) throw new Refused(503, 'what was done cannot be read')
      const q = new URLSearchParams(query), of = q.get('of'), before = q.get('before')
      // the person signed in again or changed it: what was noted of its sign-in is forgotten
      const mended = q.get('mended')
      if (mended !== null) { all.signIn(mended, false); signIns?.over?.delete(mended); return json(res, {}) }
      return json(res, of === null ? { today: all.today(), ended: all.ended() } : { uses: all.of(of, before === null ? null : Number(before)) })
    }
    // what a person looks at of GitHub, asked here because here is the newest key
    const [, one, what] = /^\/github\/([a-z0-9]{1,40})\/(projects|news|try)$/.exec(address) ?? []
    if (one) {
      const c = readable().connections.find((x) => x.id === one && kindFor(x)?.signs === 'github'), signal = AbortSignal.timeout(20_000)
      if (!c) throw new Refused(404, 'no such connection')
      try {
        if (what === 'news') return json(res, await githubNews((path) => api(c.values, signal, path), newsAsk(Object.fromEntries(new URLSearchParams(query))), (await botOf(c.values, signal))?.name))
        // what was just chosen there counts at once
        lookAgain(c.values)
        if (what === 'projects') return json(res, await Promise.all([projectsOf(c.values, signal), botOf(c.values, signal)]).then(([projects, bot]) => ({ projects, bot: bot?.name ?? null })))
        return json(res, { say: await tryTools(c.kind, atOf(c, {}, signal)) })
      } catch (err) { if (err instanceof Refused) throw err; throw new Refused(502, 'GitHub cannot be reached right now') }
    }
    // tried here too, for the same reason
    const signed = /^\/signed\/([a-z0-9]{1,40})\/try$/.exec(address)?.[1]
    if (signed) {
      const c = readable().connections.find((x) => x.id === signed && kindFor(x)?.signs === 'service')
      if (!c) throw new Refused(404, 'no such connection')
      return json(res, await tryConnection(c, 20_000))
    }
    // what an extension reads of a service a person signed in to: asked here, where its newest key is, and only ever by looking
    const reader = /^\/read\/([a-z0-9]{1,40})$/.exec(address)?.[1]
    if (reader && req.method === 'POST') {
      const c = readable().connections.find((x) => x.id === reader && ['service', 'github'].includes(kindFor(x)?.signs ?? ''))
      if (!c) throw new Refused(404, 'no such connection')
      return json(res, { answer: await askFor(c, askingOf(await bodyOf(req, 64 * 1024))) })
    }
    // a button of a card that the signed-in person pressed: done here, where the newest key is, in their own name
    const presser = /^\/press\/([a-z0-9]{1,40})$/.exec(address)?.[1]
    if (presser && req.method === 'POST') {
      const c = readable().connections.find((x) => x.id === presser && ['service', 'github'].includes(kindFor(x)?.signs ?? ''))
      if (!c) throw new Refused(404, 'no such connection')
      return json(res, await pressFor(c, await bodyOf(req, 64 * 1024)))
    }
    const a = asks()
    if (!a) throw new Refused(503, 'what waits for a yes cannot be read')
    if (address === '/asks' && req.method === 'GET') {
      const s = readable(), tokens = readTokens(dir)
      moveDue(a)
      lookAtSent(a).catch((err: Error) => console.error('looking at what went out:', err.message))
      return json(res, { asks: a.list((r) => stillHas(r, s, tokens) !== undefined, (r) => { const t = r.project == null ? undefined : delivery.teams.find((x) => x.id === r.project); return t ? `${t.name}${t.rests ? ', on pause now' : ''}` : null }) })
    }
    const [, id, body, file] = /^\/asks\/(c[0-9a-f]{12})(?:(\/body)|\/file\/(\d{1,2}))?$/.exec(address) ?? []
    // a day that is over by now moves before the yes counts: nothing goes out at once that was planned
    if (id && req.method === 'POST') moveDue(a)
    const r = id ? a.get(id) : null
    if (!r) throw new Refused(404, 'no such question')
    if (body && req.method === 'GET') return json(res, { body: (r.call.body ?? Buffer.alloc(0)).toString('base64') })
    if (file !== undefined && req.method === 'GET') {
      const from = Number(new URLSearchParams(query).get('from') ?? 0)
      if (!Number.isSafeInteger(from) || from < 0) throw new Refused(400, 'from must be a number of bytes')
      const form = partsOf(r.call)?.filter((p) => p.file !== undefined)[Number(file)], f = form ? { name: form.file!, data: form.data } : fileOf(r.call.body, { held: heldOf(r.creature) } as At, Number(file))
      return json(res, { name: f.name, size: sizeOfFile(f), data: partOf(f, from, PIECE).toString('base64') })
    }
    if (body || file !== undefined || req.method !== 'POST') throw new Refused(404, 'not found')
    const v = await bodyOf(req, 8 * 1024)
    if (typeof v.yes !== 'boolean') throw new Refused(400, 'yes must be true or false')
    const late = () => new Refused(409, 'this was answered already, or waits no more')
    if (!v.yes) { if (!a.refuse(r.id, oneLine(v.why, 500))) throw late(); files()?.done(heldIn(r.call.body)); return json(res, { ask: a.view(a.get(r.id)!) }) }
    const asked = r.back, picked = asked?.choices.find((x) => x.value === v.choice) ?? (v.choice === undefined && asked?.choices.length === 1 ? asked.choices[0] : undefined)
    if (asked && !picked && r.state === 'waiting') throw new Refused(400, `choose one of these: ${asked.choices.map((x) => x.label).join(', ')}`)
    if (!a.claim(r.id)) throw late()
    let next: string | null = null
    const from = Date.now(), large = heldIn(r.call.body)
    const made = (async () => {
      try {
        const c = stillHas(r)
        if (!c) a.fail(r.id, 'gone', 'the connection was taken back, or it lives no more')
        else if (c.may === 'look' && !asked && !fromElsewhere(r.creature)) a.fail(r.id, 'gone', 'only looking is allowed with this connection now')
        // the person read where it goes; it goes nowhere else
        else if (placeOf(c) !== r.to) a.fail(r.id, 'gone', 'the connection has another address now')
        else a.answered(r.id, await callWith(c, r.call, { ...(c.may === 'look' ? { may: 'look' as const } : { free: true }), ms: large.length ? LONG_MS : YES_MS, zone: zone(), who: `${r.creature} ${r.life}`, held: heldOf(r.creature), mine: mineOf(r.creature, r.life), delivery: deliveryOf(r.creature, r.life), count: counting(c, { creature: r.creature, life: r.life, ask: r.id }, r.call.method, null), ...(asked ? { back: { asked, choice: picked!.value } } : {}) }))
        if (c && a.get(r.id)!.state === 'done') try { const from = outFrom(c.kind, r.call.path, r.call.body, atOf(c, { zone: zone() }, AbortSignal.timeout(1000))); if (from !== null) a.watch(r.id, from) } catch (err) { console.error(`what went out with ${r.id} will not be looked at:`, (err as Error).message) }
      } catch (e) {
        let err = e
        if (err instanceof NeedsYes && err.back) try {
          // the same call waits once more, now with what the service asks
          a.fail(r.id, 'gone', `${r.name} asks for one more yes before it does it`)
          next = a.put({ ...r, does: err.tool!.does, shown: err.tool!.shown, call: err.call, back: err.back })
          a.fail(r.id, 'gone', `${r.name} asks for one more yes before it does it, which waits now as ${next}`)
          return
        } catch (e2) { err = e2 }
        a.fail(r.id, 'failed', err instanceof Refused ? err.message : 'it could not be made'); if (!(err instanceof Refused)) console.error('a call after a yes:', (err as Error).message) }
      const done = a.get(r.id)!
      console.log(`creature ${r.creature}: connection ${r.connection}: ${r.id} after a yes: ${done.status ?? done.state} in ${Date.now() - from} ms`)
      files()?.done(large)
    })()
    if (!large.length) await made
    else {
      let timer: NodeJS.Timeout | undefined
      made.catch((err: Error) => console.error('a long call after a yes:', err.message))
      await Promise.race([made, new Promise((go) => { timer = setTimeout(go, patient) })])
      clearTimeout(timer)
    }
    json(res, { ask: a.view(a.get(r.id)!), ...(next ? { next } : {}) })
  }
  return { creature, person }
}
