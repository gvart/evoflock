import { createDecipheriv, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, type KeyObject } from 'node:crypto'
import type { Values } from './connection-kinds.ts'
import { Refused } from './formats.ts'
import { GITHUB, type Obj } from './github-app.ts'
import { grantFrom } from './grants.ts'

/** Connecting GitHub with a press. The browser goes to evoflock.com, which has the app at GitHub and its secret, from there to
 *  GitHub, and comes back here. What it brings is locked for this home alone: its key was made here for this one time, and the site and
 *  everything on the way see only the outside. */
export const GITHUB_BACK = '/auth/github'
const OPEN_MS = 60 * 60_000
const AGAIN = 'Press Connect GitHub again.'
type Waiting = { key: KeyObject; at: number; /** the connection that is signed in anew */ of: string | null; /** the connection that came of it */ made?: string; wrong?: string }
const waiting = new Map<string, Waiting>()
const NOWHERE = 'http://127.0.0.1:1456'

/** Begins one: the address to open and the word it is known by. `origin`: where the browser finds this house. */
export function beginGithub(origin: unknown, of: string | null, now: number): { url: string; state: string } {
  const u = typeof origin === 'string' && origin.length < 300 ? URL.parse(origin) : null
  if (origin !== null && (!u || !/^https?:$/.test(u.protocol) || u.origin !== origin)) throw new Refused(400, 'origin must be where the browser finds this house')
  for (const [k, w] of waiting) if (w.at < now - OPEN_MS) waiting.delete(k)
  while (waiting.size >= 50) waiting.delete(waiting.keys().next().value!)
  const state = randomBytes(24).toString('base64url'), { publicKey, privateKey } = generateKeyPairSync('x25519')
  waiting.set(state, { key: privateKey, at: now, of })
  return { state, url: `${GITHUB.site}/connect/github?${new URLSearchParams({ back: (u?.origin ?? NOWHERE) + GITHUB_BACK, state, lock: String(publicKey.export({ format: 'jwk' }).x) })}` }
}
const open = (state: unknown, now: number): Waiting => {
  const w = typeof state === 'string' ? waiting.get(state) : undefined
  // anybody can open that address: one without our word changes nothing
  if (!w || w.at < now - OPEN_MS) throw new Refused(409, `This was open for too long. ${AGAIN}`)
  return w
}
/** Opens what the site locked: its own key for this one time, then AES-GCM (12 bytes, text, 16 bytes). */
function unlocked(w: Waiting, state: string, box: string): Obj {
  const b = Buffer.from(box, 'base64url'), theirs = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'X25519', x: b.subarray(0, 32).toString('base64url') } })
  const key = Buffer.from(hkdfSync('sha256', diffieHellman({ privateKey: w.key, publicKey: theirs }), Buffer.alloc(0), `evoflock github ${state}`, 32))
  const d = createDecipheriv('aes-256-gcm', key, b.subarray(32, 44)).setAuthTag(b.subarray(-16))
  return JSON.parse(Buffer.concat([d.update(b.subarray(44, -16)), d.final()]).toString('utf8')) as Obj
}
/** Ends one with the address the browser came to. */
export function endGithub(address: unknown, now: number): { state: string; of: string | null; values: Values; owner: string } {
  let q: URLSearchParams
  try {
    const u = new URL(typeof address === 'string' && address.length <= 8000 ? address.trim() : '')
    if (u.pathname !== GITHUB_BACK) throw new Error('another page')
    q = u.searchParams
  } catch { throw new Refused(400, `Paste the whole address of the page you ended on. It has ${GITHUB_BACK} in it.`) }
  const state = q.get('state') ?? '', w = open(state, now)
  if (w.made) throw new Refused(409, 'This is connected already. You can close this page.')
  if (q.get('error')) { w.wrong = q.get('error') === 'access_denied' ? 'You said no on GitHub’s page, so nothing was connected.' : `GitHub did not finish the sign-in. ${AGAIN}`; throw new Refused(409, w.wrong) }
  let v: Obj
  try { v = unlocked(w, state, q.get('box') ?? '') } catch { throw new Refused(400, `What came back is not complete. ${AGAIN}`) }
  const g = grantFrom(v.grant), owner = String(v.login), choose = URL.parse(String(v.choose))
  if (!g || !/^[\w-]{1,100}$/.test(owner) || !Number.isSafeInteger(v.id) || choose?.origin !== new URL(GITHUB.web).origin) throw new Refused(502, `What came back is not complete. ${AGAIN}`)
  return { state, of: w.of, owner, values: { owner, user: v.id, choose: choose.href, grant: JSON.stringify(g) } }
}
export const madeGithub = (state: string, connection: string): void => { const w = waiting.get(state); if (w) { w.made = connection; delete w.wrong } }
/** How far one is. */
export const sofar = (state: unknown, now: number): { made: string | null; wrong?: string } => { const w = open(state, now); return { made: w.made ?? null, ...(w.wrong ? { wrong: w.wrong } : {}) } }
