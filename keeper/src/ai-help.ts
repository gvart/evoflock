import { FORMATS } from './formats.ts'
import { Refused } from './minds.ts'
import { fixedBase, formatOf, type ModelEntry } from './models.ts'
import { cost } from './money.ts'
import { PAID, SAYS } from './relay.ts'

/** One question to a saved model, straight through the relay: no program, no tools, no memory of it. The relay holds it to
 *  the limits and counts it. */

export type Question = { system: string; prompt: string; /** the longest answer, with what it thinks first; tokens */ atMost: number }
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const list = (v: unknown) => (Array.isArray(v) ? v.filter(isObj) : [])
const text = (l: Record<string, unknown>[]) => l.map((p) => (typeof p.text === 'string' && p.thought !== true ? p.text : '')).join('')

type Way = { path: string; body: object; headers?: Record<string, string>; read(v: Record<string, unknown>): string; stream?: true }
function wayOf(m: ModelEntry, q: Question): Way {
  const user = [{ role: 'user', content: q.prompt }]
  switch (formatOf(m)) {
    case 'chat': return { path: '/chat/completions', body: { model: m.modelId, stream: false, max_tokens: q.atMost, messages: [{ role: 'system', content: q.system }, ...user] },
      read: (v) => { const msg = list(v.choices)[0]?.message; return isObj(msg) && typeof msg.content === 'string' ? msg.content : '' } }
    case 'responses': return { path: '/responses', body: { model: m.modelId, stream: false, max_output_tokens: q.atMost, instructions: q.system, input: user },
      read: (v) => list(v.output).filter((o) => o.type === 'message').map((o) => text(list(o.content))).join('') }
    case 'messages': return { path: '/messages', headers: { 'anthropic-version': '2023-06-01' }, body: { model: m.modelId, max_tokens: q.atMost, system: q.system, messages: user },
      read: (v) => text(list(v.content).filter((p) => p.type === 'text')) }
    // the relay lets this one only be streamed
    case 'gemini': return { path: `/models/${encodeURIComponent(m.modelId)}:streamGenerateContent?alt=sse`, stream: true, body: { systemInstruction: { parts: [{ text: q.system }] }, contents: [{ role: 'user', parts: [{ text: q.prompt }] }], generationConfig: { maxOutputTokens: q.atMost } },
      read: (v) => { const c = list(v.candidates)[0]?.content; return isObj(c) ? text(list(c.parts)) : '' } }
  }
}

type How = { relayUrl: string; token: string; signal: AbortSignal }
/** Its answer, as text. Throws in words for the page. */
export const askModel = async (m: ModelEntry, q: Question, o: How): Promise<string> => (await askCounted(m, q, o)).text
/** The same, with what it cost in nano-dollars: 0 without a price, null when the answer does not say. The count that the limits go
 *  by is the relay's; this one is for whoever wants to know what a piece of work took. */
export async function askCounted(m: ModelEntry, q: Question, o: How): Promise<{ text: string; cost: number | null; /** the model that answered, as its server names it: a short name or `latest` is a version there */ model?: string }> {
  const way = wayOf(m, q)
  const r = await fetch(o.relayUrl + way.path, { method: 'POST', redirect: 'error', signal: o.signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${o.token}`, ...way.headers }, body: JSON.stringify(way.body) })
  const raw = await r.text(), json = (s: string): Record<string, unknown> => { try { const v: unknown = JSON.parse(s); return isObj(v) ? v : {} } catch { return {} } }
  if (!r.ok) {
    const e = json(raw).error, said = isObj(e) && typeof e.message === 'string' ? e.message : ''
    // the relay's own sentences are for a person; what the server said is not
    const ours = said === SAYS.away ? (fixedBase(m.provider) ? 'the provider of this model cannot be reached; check that this computer is on the internet' : 'the server of this model cannot be reached; check that it is running') : Object.values(PAID).find((s) => said === s)
    console.error(`a question to model ${m.id} was not answered: ${r.status} ${said.slice(0, 300)}`)
    throw new Refused(r.status === 402 || r.status === 429 ? 409 : 502, ours ?? 'the model did not answer; test it on the page of the models')
  }
  const text = way.stream ? raw.split('\n').filter((l) => l.startsWith('data:')).map((l) => way.read(json(l.slice(5)))).join('') : way.read(json(raw))
  const first = way.stream ? json(raw.split('\n').find((l) => l.startsWith('data:'))?.slice(5) ?? '') : json(raw), named = [first.model, first.modelVersion].find((x) => typeof x === 'string' && /^[\w.:\/@+-]{1,80}$/.test(x)) as string | undefined, model = named ? { model: named } : {}
  if (!m.money) return { text, cost: 0, ...model }
  const meter = FORMATS[formatOf(m)].meter(m.money.price)
  meter.feed(Buffer.from(raw))
  const { used, cost: said } = meter.end()
  // as the relay does: only this provider's own word is its bill
  return { text, cost: !used ? null : m.provider === 'openrouter' && said !== null ? Math.ceil(said * 1e9) : cost(m.money.price, used), ...model }
}
