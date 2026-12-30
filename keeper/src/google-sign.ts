import { createHash, randomBytes } from 'node:crypto'
import { Refused } from './formats.ts'

/** The sign-in at Google for a YouTube channel, with the key a person made for themselves there. It ends in the browser at
 *  an address of this computer, or of none, and then the person pastes it. What it gives is kept as the secret `grant`. */
export const GOOGLE = { auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', revoke: 'https://oauth2.googleapis.com/revoke', api: 'https://www.googleapis.com/youtube/v3', upload: 'https://www.googleapis.com/upload/youtube/v3', video: 'https://youtu.be/', numbers: 'https://youtubeanalytics.googleapis.com/v2/reports' }
export const GOOGLE_BACK = '/auth/google'
const UPLOAD = 'https://www.googleapis.com/auth/youtube.upload', SEE = 'https://www.googleapis.com/auth/youtube.readonly', NUMBERS = 'https://www.googleapis.com/auth/yt-analytics.readonly'
const NOWHERE = 1456, OPEN_MS = 20 * 60_000
const AGAIN = 'Start the sign-in again.'
type Waiting = { connection: string; verifier: string; redirect: string; client: string; at: number }
const waiting = new Map<string, Waiting>()

/** What Google's token address says. It never throws what was sent. */
export async function tokenOf(body: Record<string, string>, signal: AbortSignal): Promise<Record<string, unknown>> {
  const r = await fetch(GOOGLE.token, { method: 'POST', redirect: 'error', signal, headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) })
  const v = await r.json().catch(() => ({})) as Record<string, unknown>
  if (r.ok && typeof v.access_token === 'string') return v
  if (v.error === 'invalid_grant') throw new Refused(422, 'the sign-in at Google has ended. Sign in again on the page of this connection')
  if (v.error === 'invalid_client' || v.error === 'unauthorized_client') throw new Refused(422, 'Google does not know this Client ID and Client secret together. Copy both again')
  throw new Refused(502, `Google did not accept that${typeof v.error === 'string' && /^[a-z_]{1,40}$/.test(v.error) ? ` (${v.error})` : ''}`)
}

/** Ends at Google what a sign-in allowed, for a connection that is removed: YouTube's rules want it at once. False when Google did not
 *  take it. One that has ended already is fine. As Google ties it to the account and the app, other sign-ins of the same account end too. */
export async function revokeAt(token: string): Promise<boolean> {
  try {
    const r = await fetch(GOOGLE.revoke, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000), headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }) })
    return r.ok || (await r.json().catch(() => null) as { error?: unknown } | null)?.error === 'invalid_token'
  } catch { return false }
}

/** Begins one: the address to open. `port`: where the browser finds this house on its own computer, or null. */
export function beginSign(connection: string, client: string, port: number | null, now: number): string {
  for (const [k, w] of waiting) if (w.connection === connection || w.at < now - OPEN_MS) waiting.delete(k)
  const state = randomBytes(32).toString('base64url'), verifier = randomBytes(48).toString('base64url'), redirect = `http://127.0.0.1:${port ?? NOWHERE}${GOOGLE_BACK}`
  waiting.set(state, { connection, verifier, redirect, client, at: now })
  return `${GOOGLE.auth}?${new URLSearchParams({ response_type: 'code', client_id: client, redirect_uri: redirect, scope: `${UPLOAD} ${SEE} ${NUMBERS}`, state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent' })}`
}
/** Ends one with the address the browser came to. `keyOf`: the client and its secret, as they are saved now. */
export async function endSign(address: unknown, keyOf: (connection: string) => { client: string; pass: string } | null, now: number): Promise<{ connection: string; client: string; grant: string }> {
  let q: URLSearchParams
  try {
    const u = new URL(typeof address === 'string' && address.length <= 8000 ? address.trim() : '')
    if (u.pathname !== GOOGLE_BACK) throw new Error('another page')
    q = u.searchParams
  } catch { throw new Refused(400, `Paste the whole address of the page you ended on. It starts with http://127.0.0.1 and has ${GOOGLE_BACK} in it.`) }
  const state = q.get('state') ?? '', w = waiting.get(state)
  // anybody can open that address: one without our word changes nothing
  if (!w || w.at < now - OPEN_MS) throw new Refused(409, `This sign-in is over, or another one was started after it. ${AGAIN}`)
  waiting.delete(state)
  if (q.get('error')) throw new Refused(409, q.get('error') === 'access_denied' ? 'You said no on Google’s page, so nothing was connected.' : `Google did not finish the sign-in. ${AGAIN}`)
  const code = q.get('code'), key = keyOf(w.connection)
  if (!code) throw new Refused(400, `Google’s answer is not complete. ${AGAIN}`)
  if (!key || key.client !== w.client) throw new Refused(409, `The Client ID was changed meanwhile. ${AGAIN}`)
  let t: Record<string, unknown>
  try { t = await tokenOf({ grant_type: 'authorization_code', code, client_id: key.client, client_secret: key.pass, code_verifier: w.verifier, redirect_uri: w.redirect }, AbortSignal.timeout(30_000)) } catch (err) {
    if (err instanceof Refused) throw err.message.startsWith('the sign-in') ? new Refused(409, `Google did not accept this sign-in. ${AGAIN}`) : err
    throw new Refused(502, 'Google cannot be reached from the computer Evoflock runs on. Check its internet, and start again.')
  }
  const scopes = String(t.scope ?? '').split(' ')
  if (![UPLOAD, SEE, NUMBERS].every((x) => scopes.includes(x))) throw new Refused(409, 'You are signed in, but did not allow all of it. Start again, and tick all three boxes on Google’s page.')
  if (typeof t.refresh_token !== 'string') throw new Refused(502, `Google sent no lasting sign-in. ${AGAIN}`)
  return { connection: w.connection, client: w.client, grant: t.refresh_token }
}
