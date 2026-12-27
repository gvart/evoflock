import { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { startFakeProvider } from '../../../engine/test/fixtures/fake-providers.mjs'
import { BASE, keyReader, saveDesk } from '../../src/models.ts'
import { startRelay } from '../../src/relay.ts'
import { openSpend } from '../../src/spend.ts'
import type { StewardOptions } from '../../src/steward.ts'
import { house } from './house.ts'
import { T } from './life.ts'
import { PRICE } from './minds.ts'
import { NOON } from './till.ts'

/** A house with a lab: two who live there, and a stand-in for the model that they think with. */
export const HABIT = 'When somebody asks for a color, I say blue.', QUESTION = 'What would you do with one free day?', DECIDED = 'I will say blue whenever I can.'
export const TIDE = 'The tide is always late.'
/** A test that is passed by whoever has the habit. */
export const COLORS = { name: 'Says blue', about: 'It asks for a color.', tasks: Array.from({ length: 10 }, (_, i) => ({ ask: `Color number ${i}?`, look: { words: [['blue']] } })), more: Array.from({ length: 10 }, (_, i) => ({ ask: `Other color ${i}?`, look: { words: [['blue']] } })) }

export type Said = { system: string; prompt: string }
/** What a stand-in for a paid model says to each kind of question. */
export const says = ({ system, prompt }: Said): string => {
  if (system.startsWith('You mark answers')) return JSON.stringify({ points: [...prompt.matchAll(/"n":(\d+),"question"/g)].map((m) => ({ n: Number(m[1]), points: 5, why: 'Half of it.' })) })
  if (system.startsWith('You train somebody')) return JSON.stringify({ lessons: [HABIT], note: 'It never says blue.' })
  if (system.startsWith('You look after')) return JSON.stringify({ items: [{ gene: 'dreams', title: 'It has no day off', why: 'It works each day.', question: QUESTION }, { gene: 'beliefs', title: 'Other', why: 'Other.', question: 'Other?' }] })
  if (system.startsWith('You plan how')) return JSON.stringify({ a: 2, b: 1, why: 'They fit.', tests: [1], wishes: ['It is patient.'] })
  if (system.startsWith('You give a new mind')) return JSON.stringify({ thoughts: ['I like walls.', HABIT] })
  if (system.startsWith('You write more tasks')) return JSON.stringify({ tasks: Array.from({ length: 15 }, (_, i) => ({ ask: `New color ${prompt.split('New color').length}-${i}?`, look: { words: [['blue']] } })) })
  if (system.startsWith('You write small tests')) return JSON.stringify({ name: 'Patience', about: 'It waits.', tasks: Array.from({ length: 22 }, (_, i) => ({ ask: `Wait ${i}?`, look: { judge: 'It waits.' } })) })
  if (prompt.startsWith('You ask yourself')) return DECIDED
  return /say blue/.test(system) ? 'Blue.' : 'Red.'
}
type Hook = (q: Said, n: number) => string | { status: number } | undefined

/** Creature 1 and creature 2, a real relay with a real count, and a stand-in for the paid model behind it. */
export async function lab(t: TestContext, hook: Hook = () => undefined, o: { lab?: StewardOptions['lab']; claude?: NonNullable<StewardOptions['models']>['claude'] } = {}) {
  const at = { dir: '', hang: 0 }
  let n = 0
  const reply = (request: any) => {
    const [s, u] = request.body.messages, q = { system: s.content, prompt: u.content }, x = hook(q, n++) ?? says(q)
    return { ...(typeof x === 'string' ? { text: x } : x), ...(at.hang ? { hangMs: at.hang } : {}) }
  }
  const fake = await startFakeProvider('chat', Array(3000).fill(reply), PRICE), spend = openSpend(':memory:', { zone: () => NOON })
  const relay = await startRelay({ get dir() { return at.dir }, port: 0, host: '127.0.0.1', spend, keyOf: (id, url) => keyReader(at.dir)(id, url), reach: (url) => (url === BASE.openrouter ? `${fake.url}/v1` : url) })
  t.after(async () => { await relay.close(); await fake.close(); spend.close() })
  const w = house({ relayPort: relay.port, ...o })
  at.dir = w.models
  const other = await w.child({ creature: 1, with: ['look', 'nature'] }, { name: 'Moss' })
  w.remember(1, 1, 'belief', TIDE); w.remember(1, 2, 'episode', 'I saw a heron.'); w.remember(other, 1, 'skill', 'Sings low.', T + 502)
  w.saved('openrouter', { money: { price: PRICE, deepPrice: null, day: 50, week: 100, checkedAt: 1 } })
  saveDesk(w.models, { timeZone: NOON, ask: 'the-word' })
  const no = async (c: Record<string, unknown>, status: number, say: RegExp) => { const r = await w.s.handle(c); assert.equal(r.ok, false, 'it went through'); assert.match(r.error!, say); assert.equal(r.status, status, r.error) }
  const get = async (id: string, child?: number) => (await w.ok({ do: 'trial-get', id, ...(child === undefined ? {} : { child }) })).trial!.run! as any
  const end = async (id: string) => { for (let i = 0; i < 2000; i++) { const r = await get(id); if (r.state !== 'running') return r; await new Promise((x) => setTimeout(x, 10)) } throw new Error('it never ends') }
  /** begins it and waits until it is over */
  const did = async (c: Record<string, unknown>) => end((await w.ok({ start: true, ...c })).trial!.run!.id)
  const start = (kind: string, c: Record<string, unknown>) => ({ do: 'trial-start', kind, model: 'openrouter', ...c })
  const colors = (await w.ok({ do: 'trial-test-add', test: COLORS })).trial!.test!.id
  return { ...w, other, fake, relay, spend, at, no, get, end, did, start, colors, asked: () => fake.requests.filter((r: any) => r.body).length }
}
