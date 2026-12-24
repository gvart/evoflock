import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanPrice } from './models.ts'
import type { Price, Rate } from './money.ts'

/** Price lists that fill in the form. None is trusted alone: a person confirms each price, and in doubt the higher counts.
 *  `varies`: the list says that it has no fixed price. */
/** `open`: they are from the list for everyone, though a key was there. */
export type Prices = Listed[] & { open?: true }
export type Listed = { id: string; contextWindow: number | null; price: Price | null; thinks?: boolean; /** whether it understands pictures */ pictures?: boolean; varies?: true; /** its tools go only where they always went */ plainTools?: true }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
/** what goes into a model, as a list of words; nothing when the list does not say */
const seesIn = (v: unknown) => (Array.isArray(v) ? { pictures: v.includes('image') } : {})
const tokens = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null)
const RATES = ['input', 'cached', 'write', 'output'] as const
const dearest = (all: Rate[]): Rate => Object.fromEntries(RATES.map((k) => [k, Math.max(...all.map((r) => r[k]))])) as Rate
/** A list writes 0, or nothing, for what it has no price of its own for: that is paid for as any other text. */
const rate = (input: number, output: number, cached: number, write: number): Rate => ({ input, output, cached: cached || input, write: write || input })

/** Field by field. Past the lower of two thresholds the highest of all their rates counts. */
export function higher(a: Price | null, b: Price | null): Price | null {
  if (!a || !b) return a ?? b
  const overs = [a.over, b.over].flatMap((o) => o ?? [])
  return {
    ...dearest([a, b]),
    ...(a.call !== undefined || b.call !== undefined ? { call: Math.max(a.call ?? 0, b.call ?? 0) } : {}),
    ...(overs.length ? { over: { above: Math.min(...overs.map((o) => o.above)), ...dearest([a, b, ...overs]) } } : {}),
  }
}

/** Text in dollars per token as a number per million, without the dust of the multiplication. NaN when it is none. */
const perMillion = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? Number((Number(v) * 1e6).toPrecision(12)) : NaN)

/** The highest of its times of day and lengths of text, whichever would apply; what an override leaves out is the base's. */
function openRouterPrice(v: unknown): Price | null {
  if (!isObj(v) || varies(v)) return null
  const { overrides = [], ...base } = v
  if (!Array.isArray(overrides) || !overrides.every(isObj)) return null
  const all = [base, ...overrides.map((o) => ({ ...base, ...o }))].map((p: Record<string, unknown>) => {
    const or0 = (x: unknown) => (x === undefined || x === null ? 0 : perMillion(x))
    const input = perMillion(p.prompt), cached = or0(p.input_cache_read), store = or0(p.input_cache_write), request = or0(p.request)
    // one that is no number would vanish behind the other prices
    if (![cached, store, request].every(Number.isFinite)) return null
    // less than for reading: for Google's models it is what keeping costs, on top of reading
    const write = store > 0 && store < input ? Number((input + store).toPrecision(12)) : store
    return cleanPrice({ ...rate(input, Math.max(perMillion(p.completion), or0(p.internal_reasoning)), cached, write), ...(request === 0 ? {} : { call: request / 1e6 }) })
  })
  return all.includes(null) ? null : all.reduce(higher)
}

/** -1 stands for a price that is known only after the call. */
const varies = (v: unknown): boolean => isObj(v) && [v, ...(Array.isArray(v.overrides) ? v.overrides.filter(isObj) : [])].some((p) => Object.values(p).some((x) => typeof x === 'string' && Number(x) < 0))

export function fromOpenRouter(body: unknown): Listed[] {
  const list = isObj(body) && Array.isArray(body.data) ? body.data.filter(isObj) : []
  return list.flatMap((m) => {
    if (typeof m.id !== 'string' || !m.id) return []
    const price = openRouterPrice(m.pricing)
    return [{
      id: m.id, contextWindow: tokens(m.context_length), price,
      ...(Array.isArray(m.supported_parameters) ? { thinks: m.supported_parameters.includes('reasoning') } : {}), ...seesIn(isObj(m.architecture) ? m.architecture.input_modalities : null), ...(!price && varies(m.pricing) ? { varies: true as const } : {}),
    }]
  })
}

function installedPrice(v: unknown): Price | null {
  if (!isObj(v)) return null
  const one = (c: Record<string, unknown>) => rate(c.input as number, c.output as number, (c.cacheRead ?? 0) as number, (c.cacheWrite ?? 0) as number)
  // nothing for reading or for writing: it is not known here
  if (!v.input && !v.output) return null
  const { tiers = [] } = v
  if (!Array.isArray(tiers) || !tiers.every(isObj)) return null
  const all = tiers.map((t) => cleanPrice({ ...one(v), over: { above: t.inputTokensAbove, ...one(t) } }))
  return all.includes(null) ? null : all.reduce(higher, cleanPrice(one(v)))
}

// Gemini 4 bills what it stores by itself at a quarter more, which the list has as 0
const storing = (id: string, p: Price | null): Price | null => {
  if (!p || !id.startsWith('gemini-4')) return p
  const more = <T extends Rate>(r: T): T => ({ ...r, write: Math.max(r.write, Number((r.input * 1.25).toPrecision(12))) })
  return { ...more(p), ...(p.over ? { over: more(p.over) } : {}) }
}

const PI = '/opt/pi/node_modules/@earendil-works'
const DATA = 'pi-ai/dist/providers/data'
// the second: where npm nests it
const DIRS = [join(PI, DATA), join(PI, 'pi-coding-agent/node_modules/@earendil-works', DATA)]
const FILES = { openai: 'openai.json', gemini: 'google.json', anthropic: 'anthropic.json' }

/** The list inside the installed Pi: {api: {"chat:<id>": model}}. An inner file of it, so anything odd is an empty list. */
export function fromInstalled(provider: keyof typeof FILES, dir?: string): Listed[] {
  for (const d of dir === undefined ? DIRS : [dir]) {
    try {
      const v: unknown = JSON.parse(readFileSync(join(d, FILES[provider]), 'utf8'))
      return Object.values(v as object).filter(isObj).flatMap((api) => Object.values(api)).flatMap((m) => (isObj(m) && m.type === 'chat' && typeof m.id === 'string' && m.id ? [{
        id: m.id, contextWindow: tokens(m.contextWindow), price: provider === 'gemini' ? storing(m.id, installedPrice(m.cost)) : installedPrice(m.cost), ...(typeof m.reasoning === 'boolean' ? { thinks: m.reasoning } : {}), ...seesIn(m.input),
        // what Pi itself goes by
        ...(provider === 'openai' && !(isObj(m.compat) && m.compat.supportsAdditionalTools === true && m.compat.supportsMidConvoSystemMessages === true) ? { plainTools: true as const } : {}),
      }] : []))
    } catch { /* not there, or not a list */ }
  }
  return []
}
