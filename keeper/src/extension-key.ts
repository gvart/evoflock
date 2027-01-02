/** A read for an extension from a repository at a service that only has a key. The key goes with nothing but a GET to the one
 *  address the extension named when the person typed it, is never sent on to another address, and is given to no program. */
import { lookup } from 'node:dns/promises'
import { request as plain, type IncomingMessage } from 'node:http'
import { request as locked } from 'node:https'
import { placeOf } from './site-visit.ts'
import type { Connect } from './extension.ts'
import type { Loose as Plain } from './extension-picture.ts'
/** For tests only: a stand-in on this computer, and `to`, its address, which is asked in place of the service. */
export type Loose = Plain & { to?: string }

export type KeyWay = Extract<Connect, { sign: 'key' }>
export const KEY_LIMITS = { bytes: 2 * 1024 * 1024, ms: 15_000, key: 400 }
/** What a key was typed for: the address and the way it is sent. A new version that names another one does not get the key. */
export const keyFor = (c: KeyWay): string => `${c.how} ${c.how === 'header' ? c.header!.toLowerCase() : ''} ${c.base.replace(/\/+$/, '')}`
/** A key as a service gives it: one line of letters one can see, without a blank. */
export const keyLike = (v: unknown): v is string => typeof v === 'string' && v.length >= 8 && v.length <= KEY_LIMITS.key && /^[\x21-\x7e]+$/.test(v)
export class KeyRefused extends Error { status: number; constructor(status: number, says: string) { super(says); this.status = status } }

/** The address of a read: the extension's base with the path behind it, and never another host or a way around the base. */
export function placeOfRead(c: KeyWay, path: string, o: Loose = {}): URL | null {
  if (!path.startsWith('/') || path.startsWith('//') || /[\\\s]|\/\.\.?(\/|\?|#|$)/.test(path.split('?')[0]!)) return null
  let base: URL, u: URL
  try { base = new URL(c.base); u = new URL(base.href.replace(/\/+$/, '') + path) } catch { return null }
  if (u.protocol !== 'https:' && !(o.plain && u.protocol === 'http:')) return null
  return u.host === base.host && !u.username && !u.password && u.pathname.startsWith(base.pathname.replace(/\/+$/, '') + '/') ? u : null
}

/** One read. Only GET; an answer that sends on to another address is an error, so the key goes nowhere else. */
export async function keyRead(c: KeyWay, key: string, path: string, o: Loose = {}): Promise<unknown> {
  const u = placeOfRead(c, path, o)
  if (!u) throw new KeyRefused(400, 'a read is a path below the address the extension names')
  const real = o.to ? new URL(u.pathname + u.search, o.to) : u
  const all = await lookup(real.hostname, { all: true }).catch(() => []), good = all.filter((a) => { const p = placeOf(a.address, o.self === true); return p === 'out' || (o.self === true && p === 'home') })
  if (!good.length) throw new KeyRefused(502, 'the name leads to no address out in the world')
  const signal = AbortSignal.timeout(KEY_LIMITS.ms)
  const r = await new Promise<IncomingMessage>((yes, no) => {
    const q = (real.protocol === 'https:' ? locked : plain)(real, { method: 'GET', agent: false, signal, headers: { 'user-agent': 'evoflock', accept: 'application/json', ...(c.how === 'bearer' ? { authorization: `Bearer ${key}` } : { [c.header!.toLowerCase()]: key }) },
      lookup: (_h, opts, cb) => { if (opts.all) (cb as (e: null, a: typeof good) => void)(null, good); else cb(null, good[0]!.address, good[0]!.family) } })
    q.once('response', yes); q.on('error', no); q.end()
  }).catch(() => { throw new KeyRefused(502, 'it did not answer') })
  const status = r.statusCode ?? 0
  if (status !== 200) { r.destroy(); throw new KeyRefused(status === 401 || status === 403 ? status : status === 404 ? 404 : 502, status === 401 || status === 403 ? 'the service refused the key' : `it answered with an error (${status})`) }
  const parts: Buffer[] = []
  let size = 0
  try { for await (const part of r) { size += (part as Buffer).length; if (size > KEY_LIMITS.bytes) { r.destroy(); throw new KeyRefused(502, 'its answer is too large') } parts.push(part as Buffer) } } catch (err) { if (err instanceof KeyRefused) throw err; throw new KeyRefused(502, 'its answer broke off') }
  const text = Buffer.concat(parts).toString('utf8')
  try { return JSON.parse(text) } catch { return text }
}
