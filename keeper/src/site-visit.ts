import { lookup } from 'node:dns/promises'
import { request as plain, type IncomingMessage } from 'node:http'
import { request as locked } from 'node:https'
import { BlockList, connect, isIP } from 'node:net'

/** Whether a website answers. The person says which one (starts.ts), and it may stand in their own network. Nothing is kept of
 *  what the site says, so an address can never be used to read anything there; whoever does the job learns only that it is down.
 *
 *  A site out on the internet belongs to others. Its name, or a page that sends on, could lead into the network at home, so
 *  that is followed only for an address that was in there when the person typed it. This computer itself is never asked, nor the
 *  addresses that computers in a cloud ask for their own keys. */
export type Visit = { ok: boolean; /** what came instead, in words */ why: string; /** it is in the network at home */ inside: boolean }
export type VisitOptions = { /** as it was when it was typed; left out: that is found out now */ inside?: boolean; ms?: number; /** for tests: this computer counts as one at home */ self?: boolean }
const MS = 10_000, SENT_ON = 5

const never = new BlockList(), home = new BlockList(), self = new BlockList()
for (const [ip, n] of [['127.0.0.0', 8]] as const) self.addSubnet(ip, n, 'ipv4')
self.addAddress('::1', 'ipv6')
for (const [ip, n] of [['0.0.0.0', 8], ['169.254.0.0', 16], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) never.addSubnet(ip, n, 'ipv4')
for (const [ip, n] of [['::', 128], ['fe80::', 10], ['ff00::', 8], ['fd00:ec2::', 32]] as const) never.addSubnet(ip, n, 'ipv6')
for (const [ip, n] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['100.64.0.0', 10]] as const) home.addSubnet(ip, n, 'ipv4')
home.addSubnet('fc00::', 7, 'ipv6')
/** Where an address leads. One of IPv4 that is written as one of IPv6 counts as what it is. */
export function placeOf(ip: string, own = false): 'never' | 'home' | 'out' {
  const f = isIP(ip) === 6 ? 'ipv6' : 'ipv4'
  if (!isIP(ip) || never.check(ip, f)) return 'never'
  if (self.check(ip, f)) return own ? 'home' : 'never'
  return home.check(ip, f) ? 'home' : 'out'
}

class Down extends Error {}
const WORDS: Record<string, string> = { ENOTFOUND: 'its name is not known', EAI_AGAIN: 'its name could not be looked up', ECONNREFUSED: 'nothing listens there', ETIMEDOUT: 'no answer in time', EHOSTUNREACH: 'no way leads there', ENETUNREACH: 'no way leads there', ECONNRESET: 'the connection was cut', CERT_HAS_EXPIRED: 'its certificate has expired', ERR_TLS_CERT_ALTNAME_INVALID: 'its certificate is for another name' }
const wordsOf = (err: unknown): string => {
  if (err instanceof Down) return err.message
  const e = err as { code?: unknown; name?: string }, code = String(e.code ?? '')
  if (e.name === 'AbortError' || e.name === 'TimeoutError') return WORDS.ETIMEDOUT!
  return WORDS[code] ?? (/CERT|SIGNATURE|TLS|SSL|EPROTO/.test(code) ? 'its certificate or its encryption is not in order' : code.startsWith('HPE_') ? 'what comes is no website' : 'it cannot be reached')
}
const late = <T>(p: Promise<T>, signal: AbortSignal): Promise<T> => new Promise((yes, no) => { const end = () => no(signal.reason); if (signal.aborted) return end(); signal.addEventListener('abort', end, { once: true }); p.then(yes, no).finally(() => signal.removeEventListener('abort', end)) })

/** One question, to an address that was looked at first: the name is not looked up again in between. */
async function ask(u: URL, signal: AbortSignal, o: { inside: boolean | undefined; self: boolean; headers?: Record<string, string>; /** reads up to so many bytes of what comes */ read?: number }): Promise<{ status: number; to: string | null; inside: boolean; body: string }> {
  const host = u.hostname.replace(/^\[|\]$/g, ''), all = await late(lookup(host, { all: true }), signal), places = all.map((a) => placeOf(a.address, o.self))
  const inside = o.inside ?? places.includes('home'), good = all.filter((_, i) => places[i] === 'out' || (places[i] === 'home' && inside))
  if (!good.length) throw new Down(places.includes('home') ? 'its name leads into your own network now' : 'its name leads to this computer itself, or to an address that is never asked')
  // in one's own network certificates are mostly made at home, and nothing is told to the site
  const own = good.every((a) => placeOf(a.address, o.self) === 'home')
  const r = await new Promise<IncomingMessage>((yes, no) => {
    const q = (u.protocol === 'https:' ? locked : plain)(u, { agent: false, signal, headers: { 'user-agent': 'evoflock', accept: '*/*', ...o.headers }, ...(u.protocol === 'https:' ? { rejectUnauthorized: !own } : {}),
      lookup: (_h, opts, cb) => { if (opts.all) (cb as (e: null, a: typeof good) => void)(null, good); else cb(null, good[0]!.address, good[0]!.family) } })
    q.once('response', yes); q.on('error', no); q.end()
  })
  let body = ''
  if (o.read && r.statusCode === 200) {
    const parts: Buffer[] = []
    let size = 0
    for await (const b of r) { size += (b as Buffer).length; if (size > o.read) { r.destroy(); throw new Down('what comes is too much') } parts.push(b as Buffer) }
    body = Buffer.concat(parts).toString('utf8')
  } else { r.on('error', () => {}); r.destroy() } // what it says is not read
  return { status: r.statusCode ?? 0, to: (r.statusCode ?? 0) >= 300 && (r.statusCode ?? 0) < 400 ? r.headers.location ?? null : null, inside, body }
}
/** It answers when anything comes but an error of its own (500 and above): also a page that asks who you are, or that is not there. */
export async function visit(address: string, o: VisitOptions = {}): Promise<Visit> {
  const signal = AbortSignal.timeout(o.ms ?? MS)
  let inside = o.inside, u = new URL(address)
  try {
    for (let i = 0; i <= SENT_ON; i++) {
      const r = await ask(u, signal, { inside, self: o.self ?? false })
      inside ??= r.inside
      if (r.status >= 500) throw new Down(`error ${r.status}`)
      const to = r.to === null ? null : URL.parse(r.to, u)
      if (!to || !/^https?:$/.test(to.protocol)) return { ok: true, why: '', inside }
      u = to
    }
    throw new Down('it sends on in circles')
  } catch (err) { return { ok: false, why: wordsOf(err), inside: inside ?? false } }
}
/** One thing that went wrong in a service, as it tells it itself. */
export type Fault = { n: number; title: string; text: string }
const MAX_FAULTS = 100, MAX_BODY = 512 * 1024
/** What went wrong in a service that a team built, from an address it has for that (projects.ts tells them how). It is sent on nowhere, and only what has exactly this shape
 *  is passed on: an address that leads to something else, in the network at home above all, says nothing but that it is the wrong one. */
export async function faultsAt(address: string, headers: Record<string, string>, o: VisitOptions = {}): Promise<{ ok: true; newest: number; faults: Fault[] } | { ok: false; why: string }> {
  try {
    const r = await ask(new URL(address), AbortSignal.timeout(o.ms ?? MS), { inside: o.inside, self: o.self ?? false, headers: { ...headers, accept: 'application/json' }, read: MAX_BODY })
    if (r.status !== 200) throw new Down(r.status === 401 || r.status === 403 ? `it turned the home away (${r.status}): it does not take the signature` : `it says ${r.status} where 200 should come`)
    let v: unknown
    try { v = JSON.parse(r.body) } catch { throw new Down('what comes is not JSON') }
    const g = (typeof v === 'object' && v !== null ? v : {}) as { newest?: unknown; errors?: unknown }, count = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0
    if (!count(g.newest) || !Array.isArray(g.errors) || !g.errors.every((x: unknown) => typeof x === 'object' && x !== null && count((x as Fault).n) && typeof (x as Fault).title === 'string' && ['string', 'undefined'].includes(typeof (x as Fault).text))) throw new Down('what comes is not { newest, errors: [{ n, title, text }] }')
    return { ok: true, newest: g.newest, faults: (g.errors as Fault[]).slice(0, MAX_FAULTS).map((x) => ({ n: x.n, title: x.title, text: x.text ?? '' })) }
  } catch (err) { return { ok: false, why: wordsOf(err) } }
}
/** Whether this home itself is on the internet: else every site would seem to be down. It says nothing to those it reaches. */
export async function online(ms = 5000): Promise<boolean> {
  const reach = (host: string) => new Promise<void>((yes, no) => { const s = connect({ host, port: 443, timeout: ms }); s.once('connect', () => { s.destroy(); yes() }); s.once('timeout', () => { s.destroy(); no(new Error('late')) }); s.once('error', no) })
  const names = Promise.any(['evoflock.com', 'github.com'].map((n) => lookup(n)))
  try { await late(Promise.all([Promise.any(['1.1.1.1', '9.9.9.9'].map(reach)), names]), AbortSignal.timeout(ms)); return true } catch { return false }
}
