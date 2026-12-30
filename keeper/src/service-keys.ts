import type { Values } from './connection-kinds.ts'
import { Refused } from './formats.ts'
import { keyNow, type Grant } from './grants.ts'

/** Keys of services where a person signed in with one press (service-sign.ts): Google, Buffer, and every tool server that knows OAuth.
 *  Unlike GitHub's they are made new by the house itself, at the service, and nothing goes through evoflock.com, but for Canva: it wants a secret for that which only evoflock.com has. */
type Obj = Record<string, any>
/** What is kept of a sign-in, as the secret `grant`, beside the keys. `token`: where a new key comes from. `resource`: the tool server it is for. */
export type Signed = Grant & { token: string; client: string; pass?: string; /** it wants the pass in a header */ basic?: true; resource?: string }

/** It was refused for good: signing in again is the only way. */
export class Over extends Refused {}
const MAX = 200_000
export async function textOf(r: Response, max = MAX): Promise<string> {
  const parts: Uint8Array[] = []
  let size = 0
  for await (const p of r.body ?? []) { size += p.length; if (size > max) throw new Refused(502, 'its answer is too long'); parts.push(p) }
  return Buffer.concat(parts).toString('utf8')
}
/** Asks a service for keys. Nothing it throws holds what was sent. */
export async function askKeys(s: Pick<Signed, 'token' | 'client' | 'pass' | 'basic' | 'resource'>, more: Record<string, string>, name: string, signal: AbortSignal): Promise<{ grant: Grant; all: Obj }> {
  const inside: Record<string, string> = s.pass && !s.basic ? { client_secret: s.pass } : {}, code = (x: string) => encodeURIComponent(x)
  let r: Response, v: Obj = {}
  try {
    r = await fetch(s.token, { method: 'POST', redirect: 'error', signal, headers: { accept: 'application/json', 'user-agent': 'evoflock', ...(s.pass && s.basic ? { authorization: `Basic ${Buffer.from(`${code(s.client)}:${code(s.pass)}`).toString('base64')}` } : {}) }, body: new URLSearchParams({ client_id: s.client, ...inside, ...(s.resource ? { resource: s.resource } : {}), ...more }) })
    try { v = JSON.parse(await textOf(r)) ?? {} } catch { /* said below */ }
  } catch { throw new Refused(502, `${name} cannot be reached to renew or finish the sign-in. Try again later`) }
  if (r.ok && typeof v.access_token === 'string' && v.access_token) {
    const lasts = Number(v.expires_in)
    return { all: v, grant: { key: v.access_token, next: typeof v.refresh_token === 'string' ? v.refresh_token : more.refresh_token ?? null, until: lasts > 0 ? Date.now() + lasts * 1000 : null } }
  }
  const why = typeof v.error === 'string' && /^[a-z_]{1,40}$/.test(v.error) ? v.error : ''
  if (/^(invalid_grant|invalid_client|unauthorized_client)$/.test(why)) throw new Over(422, `the sign-in at ${name} has ended. Your person has to sign in again on the page of this connection`)
  throw new Refused(502, `${name} did not give a key${why ? ` (${why})` : ` (${r.status})`}. Try again later`)
}
export function signedFrom(v: unknown): Signed | null {
  try { const s = JSON.parse(String(v)) as Obj; return typeof s?.token === 'string' && typeof s.client === 'string' && typeof s.key === 'string' ? s as Signed : null } catch { return null }
}
/** The key of this connection as it is now. `was`: one that did not work any more. */
export async function serviceKey(v: Values, name: string, was?: string): Promise<string> {
  const s = signedFrom(v.grant)
  if (!s) throw new Refused(409, `nobody has signed in at ${name} for this connection yet`)
  return keyNow(v.grant, name, async (g) => {
    if (!g.next) throw new Over(422, `the sign-in at ${name} has ended. Your person has to sign in again on the page of this connection`)
    return (await askKeys(s, { grant_type: 'refresh_token', refresh_token: g.next }, name, AbortSignal.timeout(30_000))).grant
  }, was)
}
