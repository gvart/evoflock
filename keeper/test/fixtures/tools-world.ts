import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { connectionsFrom } from '../../../engine/src/connections.ts'
import type { AskView } from '../../src/connection-asks.ts'
import { kindOf, type May, type Values } from '../../src/connection-kinds.ts'
import { readStore, saveStore } from '../../src/connection-store.ts'
import { pathsOf } from '../../src/creatures.ts'
import { saveDesk } from '../../src/models.ts'
import { startRelay } from '../../src/relay.ts'
import { accountsWorld } from './accounts-world.ts'
import { untouched } from './spend.ts'

export const plain = (r: unknown) => assert.doesNotMatch(typeof r === 'string' ? r : JSON.stringify(r), /SENTINEL/)
export const WORD = 'e'.repeat(64)

/** A connection of this kind, given to creature 2, over a real relay. */
export async function world(t: TestContext, kind: string, values: Record<string, unknown>, may = 'alone', more: object = {}, relayMore: { patient?: number; clock?: { now(): number; mono(): number } } = {}) {
  for (const k of ['log', 'error'] as const) t.mock.method(console, k, (...a: unknown[]) => plain(a.map(String).join(' ')))
  const s = createServer()
  await once(s.listen(0, '127.0.0.1'), 'listening')
  const relayPort = (s.address() as AddressInfo).port
  await new Promise((r) => s.close(r))
  const w = accountsWorld({ relayPort })
  saveDesk(w.m.models, { timeZone: 'Europe/Berlin', ask: WORD })
  const startIt = () => startRelay({ dir: w.m.models, connections: w.m.connections, port: relayPort, host: '127.0.0.1', keyOf: () => null, spend: untouched, asks: join(w.m.root, 'asks.db'), files: join(w.m.root, 'files'), uses: join(w.m.root, 'uses.db'), github: join(w.m.root, 'github.sealed'), ...relayMore })
  let relay = await startIt()
  /** the relay ends and begins again, as when the home restarts */
  const again = async () => { await relay.close(); relay = await startIt() }
  t.after(() => relay.close())
  const send = async (c: Record<string, unknown>) => { const r = await w.m.s.handle(c); plain(r); return r }
  let id = 'c1a2b3c4d5e6'
  // one that only a sign-in makes
  if (kindOf(kind)?.signs === 'github' || kindOf(kind)?.signs === 'service') saveStore(w.m.connections, { ...readStore(w.m.connections), connections: [{ id, name: 'It', kind, guide: '', values: values as Values, may: may as May, given: [], ...more }] })
  else {
    const r = await send({ do: 'connection-add', set: { kind, name: 'It', values, may, ...more } })
    assert.equal(r.ok, true, r.error)
    id = r.connect!.about!.id
  }
  await send({ do: 'connection-give', id, creature: 2, give: true })
  /** nobody has to ask */
  const free = () => send({ do: 'connection-asks', creature: 2, asks: false })
  const { token } = JSON.parse(readFileSync(join(pathsOf(w.m.roots, 2).data, 'control', 'connect.json'), 'utf8')), dir = join(w.m.root, 'view')
  mkdirSync(join(dir, 'control'), { recursive: true })
  writeFileSync(join(dir, 'control', 'connect.json'), JSON.stringify({ url: `http://127.0.0.1:${relay.port}`, token }))
  const its = connectionsFrom(dir, 'Moss "the" first')!
  const raw = async (method: string, path: string, body?: unknown) => { const r = await its.use(id, { method, path, ...(body === undefined ? {} : { body: Buffer.from(JSON.stringify(body)).toString('base64') }) }), bytes = Buffer.from(r.body, 'base64'); plain(bytes.toString('latin1')); return { ...r, bytes } }
  const use = async (tool: string, a: object = {}) => { const r = await raw('POST', `/tools/${tool}`, a); if (r.waits) return { waits: r.waits }; const text = r.bytes.toString(); return r.headers['content-type'] === 'application/json' ? JSON.parse(text) : { status: r.status, text } }
  const person = async (path: string, body?: object) => { const r = await fetch(`http://127.0.0.1:${relay.port}/asks${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${WORD}` }, ...(body ? { body: JSON.stringify(body) } : {}) }); const v = await r.json() as { asks: AskView[]; ask: AskView }; plain(v); return v }
  const test = async () => (await send({ do: 'connection-test', id })).connect!.test!
  const uses = async () => (await send({ do: 'connection-uses', id })).connect!.uses!.map((u) => [u.does, u.path, u.status])
  return { w, get relay() { return relay }, again, id, its, send, free, raw, use, person, test, uses, view: dir, dir: w.m.connections }
}
