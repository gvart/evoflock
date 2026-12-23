// The web app over the real steward, relay and a program that stands in for the real one, with a model server to look at.
import { writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { startFakeOpenai } from '../../../engine/test/fixtures/fake-openai.mjs'
import { keyReader, readModels } from '../../src/models.ts'
import { startRelay } from '../../src/relay.ts'
import { untouched } from './spend.ts'
import { mindWorld } from './minds.ts'
import { fakePi, good } from './probe.ts'
import { makeWorld, T0 } from './seed.ts'

export const MODELS = ['qwen3:8b', 'gemma3:12b', 'llama3.2:3b', 'gpt-oss:20b', '<b>odd</b>:1b']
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
export async function modelsWorld(o: { alive?: boolean; login?: boolean; setupDone?: boolean } = {}) {
  const alive = o.alive !== false
  const at = { dir: '' }
  const relay = await startRelay({ get dir() { return at.dir }, port: 0, spend: untouched, host: '127.0.0.1', keyOf: (id, url) => keyReader(at.dir)(id, url) })
  const m = mindWorld({ alive, login: o.login, relayPort: relay.port, test: () => ({ bin: fakePi(), timeoutMs: 20_000 }) })
  at.dir = m.models
  const w = await makeWorld({ settings: true, web: (dir) => ({ keeperData: dir, creatureData: dir, nameOf: () => (alive ? 'Wren' : null), send: async (c) => {
    // its schedule and limits are not what is tested here
    if ('do' in c && (c.do === 'settings-get')) return { ok: true, settings: structuredClone(w.settings.now), timeZone: w.settings.timeZone, overridden: [] }
    return m.s.handle(c)
  } }) })
  writeFileSync(join(w.dir, 'setup.json'), JSON.stringify({ setupDone: o.setupDone !== false, passwordChanged: true, choices: {} }))
  writeFileSync(join(w.dir, 'lives.json'), JSON.stringify(alive ? [life] : []))
  return { w, m, entries: () => readModels(m.models), close: async () => { await w.close(); await relay.close() } }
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
