import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { request, type IncomingMessage } from 'node:http'
import { mock, type TestContext } from 'node:test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { startFakeProvider, type Kind } from '../../../engine/test/fixtures/fake-providers.mjs'
import { assign, BASE, givenTo, keyReader, putGiven, readDesk, saveDesk, saveKey, saveModel, type Limit, type ModelEntry, type Money } from '../../src/models.ts'
import { startRelay } from '../../src/relay.ts'
import { openSpend, type Spend } from '../../src/spend.ts'

export const KEY = 'sk-or-SENTINEL-key-4321'
export const PRICE = { input: 2, cached: 0.1, write: 2.5, output: 10 }
export const FORBIDDEN = /owner|keeper|observ|monitor|watch|recorder|sensor|mirror|seen/i
type Script = Parameters<typeof startFakeProvider>[1]

/** A zone in which it is about noon now, so that no test runs into a midnight. */
const hour = 12 - new Date().getUTCHours()
export const NOON = `Etc/GMT${hour === 0 ? '' : hour > 0 ? `-${hour}` : `+${-hour}`}`

// the fake's name of a format: who sells its models, where they are asked, and the shortest call
const SOLD = {
  chat: { provider: 'openrouter', under: '/v1', path: '/v1/chat/completions', body: { stream: true, messages: [{ role: 'user', content: 'hello' }] } },
  responses: { provider: 'openai', under: '/v1', path: '/v1/responses', body: { stream: true, input: [{ role: 'user', content: 'hello' }] } },
  gemini: { provider: 'gemini', under: '/v1beta', path: '/v1/models/z%2Fplain:streamGenerateContent?alt=sse', body: { contents: [{ role: 'user', parts: [{ text: 'hello' }] }] } },
  messages: { provider: 'anthropic', under: '', path: '/v1/messages?beta=true', body: { max_tokens: 16_000, stream: true, messages: [{ role: 'user', content: 'hello' }] } },
} as const

/** The fake provider in the place of a real one, openrouter where none is named, a relay with a real count before it, and creature 2 with the model `m1`. */
export async function tillWorld(t: TestContext, script: Script, o: { money?: Partial<Money>; entry?: Partial<ModelEntry>; limit?: Limit; kind?: Kind } = {}) {
  const kind = o.kind ?? 'chat', sold = SOLD[kind], base = BASE[sold.provider]
  const fake = await startFakeProvider(kind, script, o.money?.price ?? PRICE)
  const dir = mkdtempSync(join(tmpdir(), 'till-'))
  const save = (money: Partial<Money> = {}, entry: Partial<ModelEntry> = {}) => {
    const m: ModelEntry = { id: 'm1', name: 'Paid', provider: sold.provider, modelId: 'z/plain', deepId: null, baseUrl: base, keyEnd: null, contextWindow: 64_000, test: null,
      money: { price: PRICE, deepPrice: null, day: 2, week: 10, checkedAt: 1, ...o.money, ...money }, ...o.entry, ...entry }
    saveModel(dir, m)
    saveKey(dir, m.id, KEY, m.baseUrl)
  }
  save()
  saveDesk(dir, { timeZone: NOON, ask: 'the-word' })
  const give = (n: number, limit: Limit = { kind: 'money', day: null, week: null }, model = 'm1') => assign(dir, n, model, limit).token
  const token = give(2, o.limit)
  const dies = (n: number, at: number) => putGiven(dir, n, { ...givenTo(dir, n)!, lifeEnds: at })
  const time = { now: 0, mono: 0 } // shifts
  const now = () => Date.now() + time.now
  const file = join(dir, 'spend.db')
  const real = openSpend(file, { zone: () => readDesk(dir).timeZone, now })
  const broken = new Set<keyof Spend>()
  const spend = new Proxy(real, { get: (s, k: keyof Spend) => (broken.has(k) ? () => { throw new Error('disk full') } : s[k]) })
  const lines: string[] = []
  const said = (['log', 'error'] as const).map((k) => mock.method(console, k, (...a: unknown[]) => { lines.push(a.join(' ')) }))
  const relay = await startRelay({ dir, port: 0, host: '127.0.0.1', keyOf: keyReader(dir), spend, clock: { now, mono: () => performance.now() + time.mono },
    reach: (url) => { if (url === base) return `${fake.url}${sold.under}`; if (!url.startsWith('http://127.0.0.1:')) throw new Error('no real provider is called'); return url } })
  t.after(async () => { await relay.close(); await fake.close(); real.close(); for (const m of said) m.mock.restore(); rmSync(dir, { recursive: true, force: true }) })

  const open = (method: string, path: string, word: string, headers: object = {}) => request({ port: relay.port, host: '127.0.0.1', agent: false, method, path, headers: { 'content-type': 'application/json', ...(word ? { authorization: `Bearer ${word}` } : {}), ...headers } })
  const finish = async (req: ReturnType<typeof open>, body?: string) => {
    req.end(body)
    const [res] = await once(req, 'response') as [IncomingMessage]
    let text = ''
    for await (const c of res) text += c
    const v = (() => { try { return JSON.parse(text) } catch { return null } })()
    return { status: res.statusCode!, text, says: v?.error?.message as string | undefined, json: v }
  }
  const body = (over: object = {}) => ({ ...(kind === 'gemini' ? {} : { model: 'z/plain' }), ...sold.body, ...over })
  const call = (over: object = {}, word = token, path: string = sold.path, headers = {}) => finish(open('POST', path, word, headers), JSON.stringify(body(over)))
  const get = (path: string, word = token) => finish(open('GET', path, word))
  /** A call whose caller can leave: `leave` breaks its connection. */
  const start = (over: object = {}, word = token) => {
    const req = open('POST', sold.path, word)
    req.on('error', () => {})
    req.end(JSON.stringify(body(over)))
    return { req, leave: () => req.destroy() }
  }
  /** what reached the provider as a call to a model */
  const calls = () => fake.requests.filter((r) => r.method === 'POST' && !r.path.includes('count_tokens'))
  const day = (creature?: number) => real.totals('m1', creature).day
  const openNow = () => real.room({ model: 'm1', creature: 0, total: { day: 0, week: 0 }, share: null, held: { day: 0, week: 0 } }).open
  return { fake, dir, save, give, token, dies, time, now, file, spend: real, broken, lines, relay, call, get, start, calls, day, openNow }
}
export const until = async (what: () => boolean) => { for (let i = 0; i < 500 && !what(); i++) await sleep(10); if (!what()) throw new Error('waited too long') }
