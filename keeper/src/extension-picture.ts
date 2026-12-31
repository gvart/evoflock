/** A picture that a card of an extension shows, fetched by the home: the page never asks a service itself, so the service
 *  does not learn who looks, and an extension cannot make the app ask an address it did not name. Nothing of a sign-in is sent. */
import { lookup } from 'node:dns/promises'
import { request as plain, type IncomingMessage } from 'node:http'
import { request as locked } from 'node:https'
import { placeOf } from './site-visit.ts'

export type Picture = { type: string; data: Buffer }
/** Pictures and short films as a browser shows them by itself. No SVG: it can hold a program. */
export const KINDS = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif', 'video/mp4', 'video/webm'] as const
export const LIMITS = { bytes: 8 * 1024 * 1024, ms: 10_000, sentOn: 3 }
/** For tests only: a stand-in service on this computer, without encryption. */
export type Loose = { self?: boolean; plain?: boolean }

/** Whether an address is one the extension named: https, no name and password in it, its host among `hosts`. */
export function named(address: string, hosts: readonly string[], o: Loose = {}): URL | null {
  let u: URL
  try { u = new URL(address) } catch { return null }
  if (u.protocol !== 'https:' && !(o.plain && u.protocol === 'http:')) return null
  return !u.username && !u.password && hosts.includes(u.hostname) ? u : null
}

/** One question. The name is looked up once and only an address out in the world is asked, so a name that leads into the home's network gets nothing. */
async function ask(u: URL, signal: AbortSignal, o: Loose): Promise<IncomingMessage> {
  const all = await lookup(u.hostname, { all: true }), good = all.filter((a) => { const p = placeOf(a.address, o.self === true); return p === 'out' || (o.self === true && p === 'home') })
  if (!good.length) throw new Error('the name leads to no address out in the world')
  return new Promise<IncomingMessage>((yes, no) => {
    const q = (u.protocol === 'https:' ? locked : plain)(u, { agent: false, signal, headers: { 'user-agent': 'evoflock', accept: KINDS.join(', ') },
      lookup: (_h, opts, cb) => { if (opts.all) (cb as (e: null, a: typeof good) => void)(null, good); else cb(null, good[0]!.address, good[0]!.family) } })
    q.once('response', yes); q.on('error', no); q.end()
  })
}

/** The picture at an address of one of `hosts`, or null: another kind of thing, too large, too slow, or sent on to a host that was not named. */
export async function pictureAt(address: string, hosts: readonly string[], o: Loose = {}): Promise<Picture | null> {
  const signal = AbortSignal.timeout(LIMITS.ms)
  let u = named(address, hosts, o)
  try {
    for (let hop = 0; u && hop <= LIMITS.sentOn; hop++) {
      const r = await ask(u, signal, o), status = r.statusCode ?? 0
      if (status >= 300 && status < 400) { r.destroy(); const to: string | undefined = r.headers.location; u = to ? named(new URL(to, u).href, hosts, o) : null; continue }
      const type = String(r.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase()
      if (status !== 200 || !(KINDS as readonly string[]).includes(type) || Number(r.headers['content-length'] ?? 0) > LIMITS.bytes) { r.destroy(); return null }
      const parts: Buffer[] = []
      let size = 0
      for await (const part of r) { size += (part as Buffer).length; if (size > LIMITS.bytes) { r.destroy(); return null } parts.push(part as Buffer) }
      return { type, data: Buffer.concat(parts) }
    }
  } catch { /* a picture that cannot be had is left out of the card */ }
  return null
}
