import { isModelId } from './minds.ts'
import { BASE, isPaid, PLAN, type Provider } from './models.ts'
import type { Price } from './money.ts'
import { fromInstalled, fromOpenRouter, type Listed, type Prices } from './prices.ts'

/** What a server offers. Its errors are plain sentences, and none repeats what the server or the key said. */
export class LookError extends Error {}
/** The provider refused the key itself. */
export class KeyRefused extends LookError {}
export type Offer = { id: string; contextWindow: number | null; price?: Price | null; thinks?: boolean; pictures?: boolean }

const NOT_A_LIST = "the server's answer is not a list of models"
const MAX = 1024 * 1024
// OpenRouter's list has hundreds of models with a page of text for each
const MAX_PAID = 16 * MAX
const list = (v: unknown, k: string): Record<string, unknown>[] | null => {
  const l = v !== null && typeof v === 'object' ? (v as Record<string, unknown>)[k] : null
  return Array.isArray(l) ? l.filter((x) => x !== null && typeof x === 'object') : null
}

function whyNot(err: unknown, provider: Provider = 'local'): string {
  const code = String(((err as Error).cause as { code?: unknown } | undefined)?.code ?? '')
  // its address is known to be right: then it is the way there
  if ((isPaid(provider) || provider === PLAN) && /^(ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT)$/.test(code)) return 'it cannot be reached; check the internet of the computer the observatory runs on'
  if (code === 'ECONNREFUSED') return 'nothing answers at that address; is the server running?'
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'no machine with that name was found'
  if (/CERT|TLS|SSL|SIGNED|ALTNAME/.test(code)) return 'a secure connection to that address could not be made'
  return 'that address cannot be reached'
}

type Get = (url: string) => Promise<unknown>
/** How each provider wants its key. */
const keyHeaders = (provider: Provider, key: string): Record<string, string> =>
  provider === 'gemini' ? { 'x-goog-api-key': key } : provider === 'anthropic' ? { 'x-api-key': key } : { authorization: `Bearer ${key}` }
/** Reads JSON with this key only, until the signal. */
function reader(key: string | null, signal: AbortSignal, provider: Provider = 'local'): Get {
  const max = isPaid(provider) ? MAX_PAID : MAX
  return async (url) => {
    const r = await fetch(url, { redirect: 'manual', signal, headers: { accept: 'application/json', ...(provider === 'anthropic' ? { 'anthropic-version': '2023-06-01' } : {}), ...(key ? keyHeaders(provider, key) : {}) } })
    if (r.status >= 300 && r.status < 400) throw new LookError('the server points to another address; enter that one')
    if (r.status === 401 || r.status === 403) throw key ? new KeyRefused('the server did not accept this key') : new LookError('the server wants a key')
    if (r.status === 404) throw new LookError('a server answers there, but it has no list of models')
    // Google says so of a wrong key
    if (r.status === 400 && provider === 'gemini' && key && /API_KEY_INVALID|API key not valid/.test((await r.text()).slice(0, 64 * 1024))) throw new KeyRefused('the server did not accept this key')
    if (!r.ok) throw new LookError('the server answered with an error')
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const c of r.body ?? []) {
      size += c.length
      if (size > max) throw new LookError("the server's answer is too long")
      chunks.push(c)
    }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { throw new LookError(NOT_A_LIST) }
  }
}
/** What runs there now. Only Ollama has this; it tells how much a running model really holds. */
const running = async (base: string, get: Get) => list(await get(base.replace(/\/v1$/, '/api/ps')).catch(() => null), 'models') ?? []
function windowIn(live: Record<string, unknown>[], id: string): number | null {
  // a name without a tag is the one tagged latest
  const n = live.find((m) => [m.name, m.model].some((x) => x === id || x === `${id}:latest`))?.context_length
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : null
}

/** The window an Ollama server gives a model it runs now; null when it does not say. */
export const servedWindow = async (base: string, id: string, key: string | null, ms = 10_000): Promise<number | null> =>
  windowIn(await running(base, reader(key, AbortSignal.timeout(ms))), id)

/** Whether a model of an Ollama server understands pictures; null when it does not say, as every other server. */
export async function servedPictures(base: string, id: string, key: string | null, ms = 10_000): Promise<boolean | null> {
  try {
    const r = await fetch(base.replace(/\/v1$/, '/api/show'), { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(ms), headers: { 'content-type': 'application/json', ...(key ? keyHeaders('local', key) : {}) }, body: JSON.stringify({ model: id }) })
    const chunks: Uint8Array[] = []
    let size = 0
    // its answer holds the names of all the parts of the model
    for await (const c of r.body ?? []) { size += c.length; if (size > MAX_PAID) return null; chunks.push(c) }
    const can = r.ok ? (JSON.parse(Buffer.concat(chunks).toString('utf8')) as { capabilities?: unknown }).capabilities : null
    return Array.isArray(can) ? can.includes('vision') : null
  } catch { return null }
}

const count = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null)
/** A provider's own list. What it leaves out, for all but OpenRouter the price, comes from the list installed here. */
async function paid(provider: keyof typeof BASE, base: string, get: Get, dir?: string): Promise<Listed[]> {
  if (provider === 'openrouter') {
    const body = await get(`${base}/models`)
    if (!list(body, 'data')) throw new LookError(NOT_A_LIST)
    return fromOpenRouter(body).filter((m) => isModelId(m.id))
  }
  const google = provider === 'gemini'
  const offered = google ? list(await get(`${base}/models?pageSize=1000`), 'models')
    : list(await get(provider === 'anthropic' ? `${base}/v1/models?limit=1000` : `${base}/models`), 'data')
  if (!offered) throw new LookError(NOT_A_LIST)
  const here = fromInstalled(provider, dir)
  return offered.flatMap((m) => {
    if (google && !(Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))) return []
    const id = google ? String(m.name).replace(/^models\//, '') : m.id
    if (!isModelId(id)) return []
    const known = here.find((x) => x.id === id)
    const thinks = typeof m.thinking === 'boolean' ? m.thinking : known?.thinks
    return [{ id, contextWindow: count(m.inputTokenLimit) ?? count(m.max_input_tokens) ?? known?.contextWindow ?? null, price: known?.price ?? null, ...(thinks === undefined ? {} : { thinks }), ...(known?.pictures === undefined ? {} : { pictures: known.pictures }) }]
  })
}

/** What a ChatGPT plan can use, as OpenAI lists it for one, with what is known here of each. */
async function ofPlan(base: string, get: Get, dir?: string): Promise<Offer[]> {
  const offered = list(await get(`${base}/models`), 'models')
  if (!offered) throw new LookError(NOT_A_LIST)
  const here = fromInstalled('openai', dir)
  return offered.flatMap((m) => {
    if (!isModelId(m.slug) || m.visibility !== 'list') return []
    const known = here.find((x) => x.id === m.slug)
    return [{ id: m.slug, contextWindow: known?.contextWindow ?? null, ...(known?.thinks === undefined ? {} : { thinks: known.thinks }), ...(known?.pictures === undefined ? {} : { pictures: known.pictures }) }]
  })
}

/** What the price lists say of these models: OpenRouter's own, or the one installed here. OpenRouter's is read with the key,
 *  if there is one: what its account may use, and at which price, is not what the public list says. */
export async function listed(provider: keyof typeof BASE, ids: string[], key: string | null = null, o: { base?: string; dir?: string; ms?: number } = {}): Promise<Prices> {
  if (provider !== 'openrouter') return fromInstalled(provider, o.dir).filter((m) => ids.includes(m.id))
  const read = async (key: string | null) => {
    const all = await paid(provider, o.base ?? BASE.openrouter, reader(key, AbortSignal.timeout(o.ms ?? 10_000), provider))
    // it is never empty: something else answered
    if (!all.length) throw new LookError(NOT_A_LIST)
    return all.filter((m) => ids.includes(m.id))
  }
  try {
    return await read(key).catch(async (err): Promise<Prices> => {
      if (key === null || !(err instanceof LookError) || err.message !== NOT_A_LIST) throw err
      console.error(`the price list of ${provider} could not be read with a key, so its public one is used:`, err.message)
      return Object.assign(await read(null), { open: true as const })
    })
  } catch (err) {
    // an error of the machine may repeat a key that it cannot send
    throw err instanceof LookError ? err : new LookError(whyNot(err))
  }
}

/** The models of the server at `base` (an address as normalUrl writes it, or a provider's), read with this key only. */
export async function look(base: string, key: string | null, ms = 10_000, provider: Provider = 'local', dir?: string): Promise<Offer[]> {
  const ended = new AbortController()
  let late = false
  const timer = setTimeout(() => { late = true; ended.abort() }, ms)
  const get = reader(key, ended.signal, provider)
  try {
    if (isPaid(provider)) return await paid(provider, base, get, dir)
    if (provider === PLAN) return await ofPlan(base, get, dir)
    const ps = running(base, get)
    const offered = list(await get(`${base}/models`), 'data')
    if (!offered) throw new LookError(NOT_A_LIST)
    const live = await ps
    return offered.flatMap(({ id }) => {
      return isModelId(id) ? [{ id, contextWindow: windowIn(live, id) }] : []
    })
  } catch (err) {
    if (err instanceof LookError) throw err
    throw new LookError(late ? `the server did not answer within ${Math.ceil(ms / 1000)} seconds` : whyNot(err, provider))
  } finally { clearTimeout(timer); ended.abort() }
}
