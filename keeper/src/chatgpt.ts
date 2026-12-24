import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { KeyRefused, look, type Offer } from './look.ts'
import { Refused, readSecret, writeSecret } from './minds.ts'
import { BASE, makeDir, PLAN, saveKey } from './models.ts'

/** Signing in with ChatGPT, so that models are used with the person's own plan. This is OpenAI's own way for open programs that
 *  people run themselves (developers.openai.com/siwc, "token sharing"): one sign-in for this house, under its own name.
 *  What renews it stays in a file only root reads. The relay gets what is good for an hour, and no creature gets either. */
export type PlanState = 'out' | 'waiting' | 'in' | 'ended'
export type PlanView = { state: PlanState; email: string | null; since: number | null
  /** why the last try came to nothing */ trouble: string | null }

const AUTHORIZE = 'https://auth.openai.com/api/accounts/authorize'
const TOKEN = 'https://auth.openai.com/api/accounts/oauth/token'
const NAME = 'evoflock', NEW_CLIENT = 'dynamic_agent_client'
const DIRECT = 'chatgpt.tokens.use.direct'
const SCOPE = `openid profile email offline_access resource.invoke ${DIRECT}`
const PATH = '/auth/callback'
/** Where the browser is sent when this house is not on the same computer: nothing answers there, and the address is pasted. */
const NOWHERE = 1455
const WAITS_MS = 15 * 60_000
const EARLY_MS = 10 * 60_000 // renewed this long before it ends
const MAX_PAUSE_MS = 10 * 60_000
// with these the sign-in is over; with any other trouble it is tried again
const OVER = ['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused']

type Saved = { hostId: string; clientId?: string; refresh?: string; until?: number; email?: string; since?: number; ended?: true }
type Waiting = { state: string; nonce: string; verifier: string; redirect: string; client: string | null; at: number }
type Tokens = { access: string; refresh: string; until: number; id: string | null }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null)
const word = () => randomBytes(32).toString('base64url')
const AGAIN = 'Start the sign-in again.'

/** What an ID token says. Its signature is not looked at: it came straight from OpenAI, over a connection that proved whose it is. */
function claims(token: string): Record<string, unknown> {
  try { const v: unknown = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString('utf8')); if (isObj(v)) return v } catch { /* none */ }
  throw new Refused(502, `OpenAI sent an answer that cannot be read. ${AGAIN}`)
}

/** OpenAI said no, with the short name it has for the reason. */
class No extends Error { readonly code: string; constructor(code: string) { super(code); this.code = code } }

export type ChatGPTOptions = { dir: string; clock: () => number
  /** other addresses: only for tests, which put a server of their own there */
  at?: { token: string; api: string } }

export function chatGPT(o: ChatGPTOptions) {
  const file = join(o.dir, 'chatgpt.json')
  const read = (): Saved | null => {
    const s = readSecret(file)
    if (!s) return null
    const v: unknown = JSON.parse(s)
    if (!isObj(v) || typeof v.hostId !== 'string') throw new Error('chatgpt.json cannot be read')
    return v as Saved
  }
  const write = (s: Saved) => { makeDir(o.dir); writeSecret(file, JSON.stringify(s)) }
  let waiting: Waiting | null = null
  let trouble: string | null = null
  // a sign-in or sign-out makes what a renewal still brings worthless
  let turn = 0
  let renewing: Promise<void> | null = null
  let pause = { until: 0, ms: 0 }

  async function ask(body: Record<string, string>): Promise<Tokens> {
    const r = await fetch(o.at?.token ?? TOKEN, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000), headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ ...body, resource: BASE.openai }) })
    const v: unknown = await r.json().catch(() => null)
    // only its short name: the rest may repeat what was sent
    if (!r.ok) { const e = isObj(v) ? (isObj(v.error) ? v.error.code : v.error) : null; throw new No(typeof e === 'string' && /^\w{1,60}$/.test(e) ? e : `status ${r.status}`) }
    const access = isObj(v) ? text(v.access_token) : null, refresh = isObj(v) ? text(v.refresh_token) : null
    if (!isObj(v) || !access || !refresh || typeof v.expires_in !== 'number' || !(v.expires_in > 0)) throw new No('no tokens')
    if (typeof v.scope === 'string' && !v.scope.split(/\s+/).includes(DIRECT)) throw new No('no plan')
    return { access, refresh, until: o.clock() + v.expires_in * 1000, id: text(v.id_token) }
  }
  /** The one that renews first: without it the other is of no use an hour later. */
  const keep = (s: Saved, t: Tokens) => {
    write({ ...s, refresh: t.refresh, until: t.until })
    saveKey(o.dir, PLAN, t.access, BASE.openai, t.until)
  }

  async function renew(s: Saved): Promise<void> {
    const mine = turn
    try {
      const t = await ask({ grant_type: 'refresh_token', client_id: s.clientId!, refresh_token: s.refresh! })
      if (mine !== turn) return
      keep(s, t)
      pause = { until: 0, ms: 0 }
    } catch (err) {
      if (mine !== turn) return
      if (err instanceof No && (OVER.includes(err.code) || err.code === 'no plan')) {
        console.error(`the sign-in with ChatGPT has ended: ${err.code}`)
        const { refresh: _, until: __, ...rest } = s
        write({ ...rest, ended: true })
        saveKey(o.dir, PLAN, null)
        return
      }
      const ms = Math.min(Math.max(pause.ms * 2, 30_000), MAX_PAUSE_MS)
      pause = { until: o.clock() + ms, ms }
      console.error(`the sign-in with ChatGPT could not be renewed, tried again in ${ms / 1000} seconds: ${err instanceof No ? err.code : 'OpenAI cannot be reached'}`)
    }
  }
  /** Renews it when it ends soon. */
  async function hold(): Promise<void> {
    if (renewing) return renewing
    const s = read()
    if (!s?.refresh || !s.clientId || (s.until ?? 0) - o.clock() > EARLY_MS || o.clock() < pause.until) return
    return (renewing = renew(s).finally(() => { renewing = null }))
  }

  function view(): PlanView {
    if (waiting && o.clock() - waiting.at > WAITS_MS) waiting = null
    const s = read()
    return { state: waiting ? 'waiting' : s?.refresh ? 'in' : s?.ended ? 'ended' : 'out', email: s?.email ?? null, since: s?.since ?? null, trouble }
  }

  /** OpenAI's page to sign in on. `port`: where the browser finds this house on its own computer; null when it does not. */
  function begin(port: unknown): string {
    if (port !== null && !(typeof port === 'number' && Number.isInteger(port) && port > 0 && port < 65_536)) throw new Refused(400, 'port must be a port or null')
    let s = read()
    // stays the same for good: by it OpenAI knows this house
    if (!s) write(s = { hostId: `urn:uuid:${randomUUID()}` })
    // one that ended goes on with the registration it had; signing out forgets that
    const client = s.clientId ?? null
    waiting = { state: word(), nonce: word(), verifier: word(), redirect: `http://127.0.0.1:${port ?? NOWHERE}${PATH}`, client, at: o.clock() }
    trouble = null
    return `${AUTHORIZE}?${new URLSearchParams({
      client_id: client ?? NEW_CLIENT, ...(client ? {} : { agent_name_hint: NAME }), ext_agent_host_id: s.hostId,
      response_type: 'code', redirect_uri: waiting.redirect, scope: SCOPE, resource: BASE.openai, state: waiting.state, nonce: waiting.nonce,
      code_challenge: createHash('sha256').update(waiting.verifier).digest('base64url'), code_challenge_method: 'S256',
    })}`
  }

  /** The address OpenAI sent the browser back to, from the browser itself or pasted. */
  async function finish(address: unknown): Promise<PlanView> {
    let q: URLSearchParams
    try {
      const u = new URL(typeof address === 'string' && address.length <= 8000 ? address.trim() : '')
      if (u.pathname !== PATH) throw new Error('another page')
      q = u.searchParams
    } catch { throw new Refused(400, `Paste the whole address of the page you ended on. It starts with http://127.0.0.1 and has ${PATH} in it.`) }
    const w = view().state === 'waiting' ? waiting : null
    if (!w) throw new Refused(409, `This sign-in is over. ${AGAIN}`)
    // anybody can open that address: one without our word changes nothing
    if (q.get('state') !== w.state) throw new Refused(400, 'This address belongs to another sign-in. Use the page that was opened last.')
    waiting = null
    try {
      if (q.get('error')) throw new Refused(409, q.get('error') === 'access_denied' ? 'You said no on OpenAI’s page, so nothing was connected.' : `OpenAI did not finish the sign-in. ${AGAIN}`)
      const code = text(q.get('code')), given = text(q.get('client_id')), client = given ?? w.client
      if (!code || !client || (w.client && client !== w.client)) throw new Refused(400, `OpenAI’s answer is not complete, or is for another account. ${AGAIN}`)
      let t: Tokens
      const mine = ++turn
      try { t = await ask({ grant_type: 'authorization_code', client_id: client, code, code_verifier: w.verifier, redirect_uri: w.redirect }) } catch (err) {
        if (!(err instanceof No)) throw new Refused(502, 'OpenAI cannot be reached from the computer the observatory runs on. Check its internet, and start again.')
        console.error(`a sign-in with ChatGPT failed: ${err.code}`)
        throw new Refused(409, err.code === 'no plan' ? 'You are signed in, but did not allow the use of your plan. Start again, and allow it on OpenAI’s page.' : `OpenAI did not accept this sign-in. ${AGAIN}`)
      }
      if (!t.id) throw new Refused(502, `OpenAI sent an answer that cannot be read. ${AGAIN}`)
      const c = claims(t.id)
      if (![c.aud].flat().includes(client) || c.nonce !== w.nonce) throw new Refused(409, `OpenAI’s answer belongs to another sign-in. ${AGAIN}`)
      if (mine !== turn) throw new Refused(409, `This sign-in is over. ${AGAIN}`)
      const email = text(c.email)
      keep({ hostId: read()!.hostId, clientId: client, since: o.clock(), ...(email && email.length <= 320 ? { email } : {}) }, t)
      pause = { until: 0, ms: 0 }
      trouble = null
      return view()
    } catch (err) {
      trouble = err instanceof Refused ? err.message : 'The sign-in could not be saved. The log has the details.'
      throw err
    }
  }

  /** Forgets it here. OpenAI has no way to be told: the person disconnects it there. */
  function out(): void {
    const s = read()
    turn++
    waiting = null
    trouble = null
    saveKey(o.dir, PLAN, null)
    if (s) write({ hostId: s.hostId })
  }

  /** What the plan can use now. */
  async function models(key: (id: string, url: string) => string | null): Promise<Offer[]> {
    await hold()
    const token = key(PLAN, BASE.openai)
    if (!token) throw new Refused(409, 'Sign in with ChatGPT first.')
    try { return await look(o.at?.api ?? BASE.openai, token, undefined, PLAN) } catch (err) {
      throw new Refused(err instanceof KeyRefused ? 409 : 502, err instanceof KeyRefused ? 'OpenAI did not accept the sign-in for this. Your plan may not include it. Sign in again, or use a key.' : (err as Error).message)
    }
  }
  return { view, begin, finish, out, hold, models }
}
