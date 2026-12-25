// What the agents' browser window may load. It runs on the person's own computer, so without these rules an agent could
// reach what only that computer can: programs that listen on it, the router, other devices at home. None of that is
// loaded, whoever asks, and neither is anything that is not a web page.
import { isIP } from 'node:net'

export type Lookup = (host: string) => Promise<string[]>

const v4 = (ip: string): number[] => ip.split('.').map(Number)
/** An address that is not out on the internet: this computer, a home or company network, a link between two machines, a
 *  cloud's own address for its machines, or one kept back for something special. */
export function isInner(ip: string): boolean {
  const kind = isIP(ip)
  if (kind === 4) {
    const [a, b, c] = v4(ip) as [number, number, number]
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0 && c === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224
  }
  if (kind !== 6) return true // what is no address at all is not let through
  const low = ip.toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '')
  const mapped = /^(?:::ffff:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/.exec(low)?.[1]
  if (mapped) return isInner(mapped)
  // the same, written in hex
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(low)
  if (hex) { const x = parseInt(hex[1]!, 16), y = parseInt(hex[2]!, 16); return isInner(`${x >> 8}.${x & 255}.${y >> 8}.${y & 255}`) }
  if (low === '::' || low === '::1') return true
  const first = parseInt(low.split(':')[0] || '0', 16)
  // fc00::/7 of a home network, fe80::/10 of one cable, ff00::/8 to many at once; everything out on the internet begins with 2 or 3
  return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xff00) === 0xff00 || (first >> 12 !== 2 && first >> 12 !== 3)
}
/** Names that only mean something inside a network. */
const INNER_NAME = /(^|\.)(localhost|local|lan|home|internal|intranet|corp|home\.arpa|localdomain|test|invalid|onion)$/i

/** Why an address is not loaded; null when it may be. `lookup` gives the addresses a name stands for. */
export async function whyNotLoaded(url: string, lookup: Lookup): Promise<string | null> {
  let u: URL
  try { u = new URL(url) } catch { return 'that is not an address' }
  if (u.protocol !== 'http:' && u.protocol !== 'https:' && u.protocol !== 'ws:' && u.protocol !== 'wss:') return 'only pages of the web are opened here, with http or https'
  if (u.username || u.password) return 'an address with a name and a password in it is not opened'
  const host = u.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (!host) return 'that is not an address'
  const inner = 'that is on your person’s own computer or in their own network, which this window does not open'
  if (isIP(host)) return isInner(host) ? inner : null
  // a number that a browser would read as an address, such as 2130706433 or 0x7f.1
  if (host.split('.').every((p) => /^(0x[0-9a-f]*|\d+)$/i.test(p))) return inner
  if (!host.includes('.') || INNER_NAME.test(host)) return inner
  let all: string[]
  try { all = await lookup(host) } catch { return 'there is no such site' }
  if (!all.length) return 'there is no such site'
  return all.some(isInner) ? inner : null
}
/** A resource inside a page that needs no network. */
export const needsNoNetwork = (url: string): boolean => /^(data|blob|about):/i.test(url)

/** A piece of a long text, and where the next one begins. */
export function partOf(text: string, from: number, max: number): { text: string; more_from?: number; length: number } {
  const start = Math.min(Math.max(0, from), text.length), part = text.slice(start, start + max)
  return { text: part, length: text.length, ...(start + part.length < text.length ? { more_from: start + part.length } : {}) }
}
/** A text from a page, on one line and not too long. Nothing in it is trusted. */
export const line = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, max) : '')
