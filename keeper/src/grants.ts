import { createHash } from 'node:crypto'
import { Refused } from './formats.ts'
import { readSealed, writeSealed, type Place } from './seal.ts'

/** The keys that sign-ins gave, for GitHub (github-app.ts) and for other services (service-keys.ts). Such a key ends after some hours and
 *  is made new again and again, by the relay alone. */
type Obj = Record<string, any>
/** What a sign-in gave. `next`: what makes the key new. `until`: when the key ends; null: never */
export type Grant = { key: string; next: string | null; until: number | null }

const EARLY_MS = 10 * 60_000, MOST = 250
export const markOfGrant = (s: unknown) => createHash('sha256').update(String(s)).digest('hex')
export function grantFrom(v: unknown): Grant | null {
  try {
    const g = (typeof v === 'string' ? JSON.parse(v) : v) as Obj
    return typeof g?.key === 'string' && g.key && (g.next === null || typeof g.next === 'string') && (g.until === null || Number.isFinite(g.until)) ? { key: g.key, next: g.next, until: g.until } : null
  } catch { return null }
}
/** The newest keys, by the mark of the sign-in they came from. Each makes the one before it worthless, so they are written down as
 *  soon as they are here: by the relay alone, in a file of its own, locked as the connections are. */
let where: Place | null = null
const newest = new Map<string, Grant>(), renewing = new Map<string, Promise<Grant>>()
export function keepKeysIn(p: Place | null): void {
  where = p
  newest.clear()
  if (p) try { for (const [k, g] of Object.entries((readSealed(p) ?? {}) as Obj)) { const x = grantFrom(g); if (x) newest.set(k, x) } } catch (err) { console.error('the newest keys of sign-ins:', (err as Error).message) }
}
function keep(k: string, g: Grant): void {
  newest.delete(k); newest.set(k, g)
  while (newest.size > MOST) newest.delete(newest.keys().next().value!)
  // it still works until the next start
  if (where) try { writeSealed(where, Object.fromEntries(newest)) } catch (err) { console.error('the newest keys of sign-ins could not be saved:', (err as Error).message) }
}
/** Forgets the keys of sign-ins that no connection has any more, as after removing it. `grants`: the ones that are still there. */
export function forgetGone(grants: () => unknown[]): void {
  if (!newest.size) return
  const here = new Set(grants().map(markOfGrant)), gone = [...newest.keys()].filter((k) => !here.has(k))
  if (!gone.length) return
  for (const k of gone) newest.delete(k)
  if (where) writeSealed(where, Object.fromEntries(newest))
}
/** The key as it is now. `renew` makes a new one. `was`: one that the service did not accept any more. */
export async function keyNow(grant: unknown, name: string, renew: (g: Grant) => Promise<Grant>, was?: string): Promise<string> {
  const k = markOfGrant(grant), g = newest.get(k) ?? grantFrom(grant)
  if (!g) throw new Refused(409, `nobody has signed in at ${name} for this connection yet`)
  if (was ? g.key !== was : g.until === null || g.until - EARLY_MS > Date.now()) return g.key
  // two at once would use the same `next` twice, which some services take for a theft
  const going = renewing.get(k) ?? renew(g).then((x) => { keep(k, x); return x }).finally(() => renewing.delete(k))
  renewing.set(k, going)
  try { return (await going).key } catch (err) {
    // the old one is good for some minutes yet
    if (!was && g.until !== null && g.until - 30_000 > Date.now() && err instanceof Refused && err.status === 502) return g.key
    throw err
  }
}
/** Every secret that a sign-in stands for now, so that they can be taken out of an answer. */
export function secretsOfGrant(grant: unknown): string[] {
  return [grantFrom(grant), newest.get(markOfGrant(grant))].flatMap((g) => (g ? [g.key, g.next ?? ''] : [])).filter(Boolean)
}
