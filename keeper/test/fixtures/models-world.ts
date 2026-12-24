// The web app over the real steward, relay and a program that stands in for the real one, with a model server to look at.
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { startFakeOpenai } from '../../../engine/test/fixtures/fake-openai.mjs'
import { startFakeProvider } from '../../../engine/test/fixtures/fake-providers.mjs'
import { BASE, givenTo, keyReader, nanoLimit, putGiven, readModels, saveDesk } from '../../src/models.ts'
import { openSpend } from '../../src/spend.ts'
import { startRelay } from '../../src/relay.ts'
import { untouched } from './spend.ts'
import { mindWorld, PRICE } from './minds.ts'
import type { openAI } from './openai.ts'
import { NOON } from './till.ts'
import { fakePi, good, wordIn } from './probe.ts'
import { makeWorld, T0 } from './seed.ts'

export const MODELS = ['qwen3:8b', 'gemma3:12b', 'llama3.2:3b', 'gpt-oss:20b', '<b>odd</b>:1b']
type AI = Awaited<ReturnType<typeof openAI>>
type Script = Parameters<typeof startFakeOpenai>[0]
export { good }
/** It answers, but writes no tool call. */
export const noTools: Script = [{ text: 'A word? I would say “banana”.' }]
export const hanging = (ms: number): Script => [{ text: 'hm', hangMs: ms }]

/** A server with the models above, whose chat follows the script. `script` can be set again for the next test. */
export async function modelServer(script: Script = good, key?: string) {
  let chat = await startFakeOpenai(script)
  const s = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    if (key && req.headers.authorization !== `Bearer ${key}`) { res.statusCode = 401; return void res.end('{}') }
    if (req.url === '/v1/models') return void res.end(JSON.stringify({ data: MODELS.map((id) => ({ id })) }))
    if (req.url !== '/v1/chat/completions') { res.statusCode = 404; return void res.end('{}') }
    try {
      const r = await fetch(chat.url + req.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: Buffer.concat(chunks) })
      res.writeHead(r.status, { 'content-type': r.headers.get('content-type')! })
      res.end(Buffer.from(await r.arrayBuffer()))
    } catch { res.destroy() }
  })
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  return {
    at: `127.0.0.1:${(s.address() as AddressInfo).port}`,
    script: async (next: Script) => { const old = chat; chat = await startFakeOpenai(next); await old.close() },
    close: async () => { s.closeAllConnections(); await new Promise((r) => s.close(r)); await chat.close() },
  }
}

const life = { lifeId: 1, name: 'Wren', bornAt: T0 - 11.5 * 86_400_000, lifespanDays: null, diesAt: null, mode: 'with', diedAt: null, lastWords: null, archivePath: null }

/** `alive: false`: nobody lives there yet. `setupDone: false`: the first run. */
export async function modelsWorld(o: { alive?: boolean; login?: boolean; setupDone?: boolean; paid?: Awaited<ReturnType<typeof paidSide>>; free?: NonNullable<Parameters<typeof mindWorld>[0]>['free']; /** a stand-in for OpenAI, to sign in at */ ai?: AI } = {}) {
  const alive = o.alive !== false
  const at = { dir: '' }
  const relay = await startRelay({ get dir() { return at.dir }, port: 0, spend: o.paid?.spend ?? untouched, ...(o.paid ? { reach: o.paid.reach } : o.ai ? { reach: o.ai.reach } : {}), host: '127.0.0.1', keyOf: (id, url) => keyReader(at.dir)(id, url) })
  const m = mindWorld({ alive, login: o.login, relayPort: relay.port, test: () => ({ bin: fakePi(), timeoutMs: 20_000 }), ...(o.free ? { free: o.free } : {}), ...(o.ai ? { plan: o.ai.at } : {}) })
  at.dir = m.models
  const w = await makeWorld({ settings: true, web: (dir) => ({ keeperData: dir, creatureData: dir, ...(o.paid ? { reach: (u: string) => (u === BASE.openrouter ? o.paid!.listAt : o.paid!.reach(u)) } : {}), nameOf: () => (alive ? 'Wren' : null), send: async (c) => {
    // its schedule and limits are not what is tested here
    if ('do' in c && (c.do === 'settings-get')) return { ok: true, settings: structuredClone(w.settings.now), timeZone: w.settings.timeZone, overridden: [] }
    return m.s.handle(c)
  } }) })
  writeFileSync(join(w.dir, 'setup.json'), JSON.stringify({ setupDone: o.setupDone !== false, passwordChanged: true, choices: {} }))
  writeFileSync(join(w.dir, 'lives.json'), JSON.stringify(alive ? [life] : []))
  return { w, m, entries: () => readModels(m.models), close: async () => { await w.close(); await relay.close() } }
}

/** Its models: one with a price, a dear one, and one without a fixed price. */
export const OFFER = [{ id: 'z/plain', contextWindow: 128_000, price: PRICE }, { id: 'z/dear', contextWindow: 128_000, price: { ...PRICE, output: 50, over: { ...PRICE, input: 4, output: 75, above: 272_000 } } }, { id: 'z/auto', contextWindow: 128_000, price: null, varies: true as const }]
/** What a world with paid models needs beside it: a count of its own, and a stand-in for OpenRouter. No real one is asked. */
async function paidSide() {
  const word = [{ tool: { name: 'random_word', args: {} } }, (r: { body: unknown }) => ({ text: `The word is ${wordIn(r.body)}.` })]
  const fake = await startFakeProvider('chat', Array(10).fill(word).flat() as never, PRICE)
  const list = createServer((_q, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ data: OFFER.map((m) => ({ id: m.id, context_length: m.contextWindow, pricing: { prompt: '0.000002', completion: '0.00001' } })) })) })
  await new Promise<void>((r) => list.listen(0, '127.0.0.1', r))
  const spend = openSpend(join(mkdtempSync(join(tmpdir(), 'paid-')), 'spend.db'), { zone: () => NOON })
  const away = { now: false }
  return {
    fake, away,
    // the relay's way to it goes on to the calls; the page's to the list
    spend: new Proxy(spend, { get: (s, k: keyof typeof spend) => (away.now ? () => { throw new Error('disk full') } : s[k]) }),
    reach: (url: string) => { if (url === BASE.openrouter) return `${fake.url}/v1`; if (!/^http:\/\/127\.0\.0\.1:/.test(url)) throw new Error('no real provider is called'); return url },
    listAt: `http://127.0.0.1:${(list.address() as AddressInfo).port}`,
    close: async () => { await fake.close(); list.closeAllConnections(); await new Promise((r) => list.close(r)); spend.close() },
  }
}
/** The same with a paid model side: `spent` counts a call of this creature, `held` lets its life end so soon that money is kept for it. */
export async function paidWorld(o: { alive?: boolean; login?: boolean; setupDone?: boolean } = {}) {
  const paid = await paidSide()
  const x = await modelsWorld({ ...o, paid })
  saveDesk(x.m.models, { timeZone: NOON, ask: 'the-word' })
  x.m.listed.now = OFFER
  const wide = { day: 1e15, week: 1e15 }
  return {
    ...x, paid,
    /** A call: ended, still open, or broken off without a known cost. An open one is ended for nothing by what this returns. */
    spent: (model: string, dollars: number, end: 'done' | 'open' | 'broken' = 'done', creature = 1) => {
      const a = paid.spend.reserve({ model, creature, need: nanoLimit(dollars), total: wide, share: null, held: { day: 0, week: 0 } })
      if (!a.ok) throw new Error('no room')
      if (end !== 'open') paid.spend.settle(a.id, end === 'done' ? nanoLimit(dollars) : null)
      return () => paid.spend.settle(a.id, 0)
    },
    ends: (at: number) => putGiven(x.m.models, 1, { ...givenTo(x.m.models, 1)!, lifeEnds: at }),
    close: async () => { await x.close(); await paid.close() },
  }
}

/** What each creature thinks with, over the mock of many creatures. */
export async function minds(page: Page, of: Record<string, { id: string; name: string } & ({ minutes: number } | {})>) {
  await page.route(/\/api\/c\/([^/]+)\/creature\/model$/, async (r) => {
    const id = decodeURIComponent(/\/c\/([^/]+)\//.exec(new URL(r.request().url()).pathname)![1]!)
    const g = of[id]
    if (r.request().method() !== 'GET') return r.fallback()
    await r.fulfill({ json: g ? { model: { id: g.id, name: g.name }, limit: 'minutes' in g ? { kind: 'time', minutesPerDay: g.minutes } : { kind: 'usage' }, waiting: false, before: null } : { model: null, limit: null, waiting: false, before: null } })
  })
}
