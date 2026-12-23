import { isModelId } from './minds.ts'

/** What a server offers. Its errors are plain sentences, and none repeats what the server or the key said. */
export class LookError extends Error {}
export type Offer = { id: string; contextWindow: number | null }

const MAX = 1024 * 1024
const list = (v: unknown, k: string): Record<string, unknown>[] | null => {
  const l = v !== null && typeof v === 'object' ? (v as Record<string, unknown>)[k] : null
  return Array.isArray(l) ? l.filter((x) => x !== null && typeof x === 'object') : null
}

function whyNot(err: unknown): string {
  const code = String(((err as Error).cause as { code?: unknown } | undefined)?.code ?? '')
  if (code === 'ECONNREFUSED') return 'nothing answers at that address; is the server running?'
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'no machine with that name was found'
  if (/CERT|TLS|SSL|SIGNED|ALTNAME/.test(code)) return 'a secure connection to that address could not be made'
  return 'that address cannot be reached'
}

/** The models of the server at `base` (an address as normalUrl writes it), read with this key only. */
export async function look(base: string, key: string | null, ms = 10_000): Promise<Offer[]> {
  const ended = new AbortController()
  let late = false
  const timer = setTimeout(() => { late = true; ended.abort() }, ms)
  async function get(url: string): Promise<unknown> {
    const r = await fetch(url, { redirect: 'manual', signal: ended.signal, headers: { accept: 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) } })
    if (r.status >= 300 && r.status < 400) throw new LookError('the server points to another address; enter that one')
    if (r.status === 401 || r.status === 403) throw new LookError(key ? 'the server did not accept this key' : 'the server wants a key')
    if (r.status === 404) throw new LookError('a server answers there, but it has no list of models')
    if (!r.ok) throw new LookError('the server answered with an error')
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const c of r.body ?? []) {
      size += c.length
      if (size > MAX) throw new LookError("the server's answer is too long")
      chunks.push(c)
    }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { throw new LookError("the server's answer is not a list of models") }
  }
  try {
    // only Ollama has this; it tells how much a running model really holds
    const ps = get(base.replace(/\/v1$/, '/api/ps')).catch(() => null)
    const offered = list(await get(`${base}/models`), 'data')
    if (!offered) throw new LookError("the server's answer is not a list of models")
    const live = list(await ps, 'models') ?? []
    return offered.flatMap(({ id }) => {
      if (!isModelId(id)) return []
      const n = live.find((m) => m.name === id || m.model === id)?.context_length
      return [{ id, contextWindow: typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : null }]
    })
  } catch (err) {
    if (err instanceof LookError) throw err
    throw new LookError(late ? `the server did not answer within ${Math.ceil(ms / 1000)} seconds` : whyNot(err))
  } finally { clearTimeout(timer); ended.abort() }
}
