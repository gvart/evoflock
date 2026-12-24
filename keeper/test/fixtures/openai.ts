// A stand-in for OpenAI, as far as signing in with ChatGPT goes: its page, what gives and renews the sign-in, the list of
// models of a plan, and the models. No real one is asked.
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { startFakeProvider } from '../../../engine/test/fixtures/fake-providers.mjs'
import { BASE } from '../../src/models.ts'

export const EMAIL = 'someone@example.com'
/** Two that a plan offers, and one that it hides. */
const SLUGS = [{ slug: 'gpt-6.1-terra', visibility: 'list' }, { slug: 'gpt-6.1-luna', visibility: 'list' }, { slug: 'gpt-secret', visibility: 'hide' }]
type Script = Parameters<typeof startFakeProvider>[1]
/** The word of the tool, as this format gives it back. */
const word = (body: unknown) => /is (\w+)/.exec((body as { input: { type?: string; output?: string }[] }).input.filter((i) => i.type === 'function_call_output').at(-1)!.output!)![1]!
export const useWord = [{ tool: { name: 'random_word', args: {} } }, (r: { body: unknown }) => ({ text: `The word is ${word(r.body)}.` })] as Script

export async function openAI(script: Script = useWord) {
  const ai = await startFakeProvider('responses', script, null as never)
  /** how it answers now. `no`: the short name of the reason a sign-in or renewal is refused with. `hold`: a renewal waits for it */
  const how: { no: string | null; status: number; scope: string | null; nonce: string | null; lasts: number; hold: Promise<void> | null } = { no: null, status: 400, scope: null, nonce: null, lasts: 3600, hold: null }
  const asked: Record<string, string>[] = []
  const codes = new Map<string, { challenge: string; redirect: string; nonce: string; client: string }>()
  let n = 0, good = { access: '', refresh: '' }
  const s = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const raw = Buffer.concat(chunks), json = (status: number, v: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)) }
    if (req.url === '/token') {
      const q = Object.fromEntries(new URLSearchParams(raw.toString()))
      asked.push(q)
      if (q.grant_type === 'refresh_token' && how.hold) await how.hold
      if (how.no) return json(how.status, { error: { code: how.no, message: `not with ${q.refresh_token ?? q.code}` } })
      if (q.resource !== BASE.openai) return json(400, { error: 'invalid_target' })
      const c = codes.get(q.code ?? '')
      if (q.grant_type === 'authorization_code') {
        codes.delete(q.code!)
        if (!c || c.client !== q.client_id || c.redirect !== q.redirect_uri || c.challenge !== createHash('sha256').update(q.code_verifier!).digest('base64url')) return json(400, { error: 'invalid_grant' })
      } else if (q.refresh_token !== good.refresh) return json(400, { error: { code: 'refresh_token_reused' } })
      good = { access: `access-SENTINEL-${++n}`, refresh: `refresh-SENTINEL-${n}` }
      const id = ['{}', JSON.stringify({ aud: q.client_id, nonce: how.nonce ?? c?.nonce, email: EMAIL }), 'x'].map((x) => Buffer.from(x).toString('base64url')).join('.')
      return json(200, { access_token: good.access, refresh_token: good.refresh, expires_in: how.lasts, ...(c ? { id_token: id } : {}), scope: how.scope ?? 'openid email resource.invoke chatgpt.tokens.use.direct' })
    }
    if (req.headers.authorization !== `Bearer ${good.access}`) return json(401, { error: { code: 'invalid_api_key', message: `not with ${req.headers.authorization}` } })
    if (req.url === '/api/models') return json(200, { models: SLUGS })
    if (req.url !== '/api/responses') return json(404, {})
    const r = await fetch(`${ai.url}/v1/responses`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw })
    res.writeHead(r.status, { 'content-type': r.headers.get('content-type')! })
    res.end(Buffer.from(await r.arrayBuffer()))
  })
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  const at = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  return {
    at: { token: `${at}/token`, api: `${at}/api` }, how, asked, calls: ai.requests,
    /** The way the relay takes to it. */
    reach: (url: string) => { if (url !== BASE.openai) throw new Error('no real provider is called'); return `${at}/api` },
    /** What its page does with that address when the person says yes: where the browser is sent. */
    yes(url: string): string {
      const q = new URL(url).searchParams, code = `code-SENTINEL-${codes.size}-${asked.length}`, client = q.get('client_id') === 'dynamic_agent_client' ? 'app_made_for_evoflock' : q.get('client_id')!
      codes.set(code, { challenge: q.get('code_challenge')!, redirect: q.get('redirect_uri')!, nonce: q.get('nonce')!, client })
      return `${q.get('redirect_uri')}?${new URLSearchParams({ code, state: q.get('state')!, client_id: client })}`
    },
    /** Its tokens are worth nothing from now on. */
    forget() { good = { access: 'none', refresh: 'none' } },
    close: async () => { s.closeAllConnections(); await new Promise((r) => s.close(r)); await ai.close() },
  }
}
