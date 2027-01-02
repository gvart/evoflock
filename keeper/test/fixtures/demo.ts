// A house with three creatures, their brains, logs and words, behind the real web API and the real steward. Page tests
// use it, and `npm run demo` starts it for whoever builds a page. No engine runs: a creature answers nothing by itself.
import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { Chat } from '../../src/chat.ts'
import { peopleHere } from '../../src/chat-serve.ts'
import { pathsOf } from '../../src/creatures.ts'
import * as helper from '../../src/helper.ts'
import { localWeb } from '../../src/local-web.ts'
import { keepHome } from '../../src/home.ts'
import { EventLog } from '../../src/log.ts'
import { readSecret, Refused, writeSecret } from '../../src/minds.ts'
import { saveDesk } from '../../src/models.ts'
import { writeSetup } from '../../src/setup.ts'
import { makeSteward, type Steward, type StewardOptions } from '../../src/steward.ts'
import type { Places } from '../../src/house-parts.ts'
import { moveIn } from '../../src/move-in.ts'
import type { Off } from '../../src/bounds.ts'
import type { Binder, BoundsView } from '../../src/bounds-set.ts'
import { hashPassword, startWeb, type Web, type WebOptions } from '../../src/web.ts'
import { containerWorld } from './container.ts'
import { lifeWorld } from './life.ts'
import { createBrain } from './seed.ts'
import { startRelay } from '../../src/relay.ts'
import { untouched } from './spend.ts'

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
export const DEMO_PASSWORD = 'pw'

type Seed = { name: string; mood: [string, number, number]; awake: boolean; note: string; goal: string; say: string; remembers: string[]; believes: string[] }
export const DEMO: Seed[] = [
  { name: 'Alba', mood: ['curious', 0.6, 0.7], awake: true, note: 'I am comparing two tide tables.', goal: 'Draw a tide clock', say: 'The tide clock works. Would you like to see it?', remembers: ['I read about tide tables.', 'The moon has a column of its own.', 'My first clock ran backwards.'], believes: ['The sea keeps a schedule the moon sets.', 'A drawing explains more than a paragraph.'] },
  { name: 'Moss', mood: ['content', 0.4, -0.4], awake: false, note: 'The notes are sorted. I rest until the evening.', goal: 'Sort the garden notes', say: 'All the garden notes are in one list now.', remembers: ['I sorted forty garden notes.', 'Two notes said the opposite.'], believes: ['One list is better than five.'] },
  { name: 'Pip', mood: ['calm', 0.2, -0.2], awake: false, note: 'I am new here. I looked around.', goal: 'Find out what I like', say: 'Hello. I am Pip.', remembers: ['I woke up for the first time.'], believes: [] },
]

function seedBrain(file: string, s: Seed, now: number): void {
  const db = createBrain(file, { wal: true })
  const wake = db.prepare('INSERT INTO wakes (id, reason, started_at, ended_at, status, model, cost_usd, note, next_wake_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  wake.run(1, 'first light', now - 2 * DAY, now - 2 * DAY + 20 * MIN, 'ok', 'sonnet', 0.12, 'I looked around.', now - DAY)
  db.prepare("INSERT INTO wakes (id, reason, started_at, ended_at, status, model, cost_usd, note, kind) VALUES (2, 'sleep', ?, ?, 'ok', 'sonnet', 0.2, 'Slept on it.', 'sleep')").run(now - 10 * HOUR, now - 7 * HOUR)
  wake.run(3, 'curiosity', now - 5 * HOUR, now - 5 * HOUR + 24 * MIN, 'ok', 'sonnet', 0.31, s.note, now - 2 * HOUR)
  wake.run(4, 'timer', now - 12 * MIN, s.awake ? null : now - 4 * MIN, s.awake ? 'running' : 'ok', 'sonnet', 0.08, s.awake ? null : s.note, s.awake ? null : now + 80 * MIN)
  const mood = db.prepare('INSERT INTO mood (at, label, intensity, note, valence, arousal, source_wake) VALUES (?, ?, 0.6, ?, ?, ?, 3)')
  for (let i = 12; i > 0; i--) mood.run(now - i * 4 * HOUR, i % 3 ? s.mood[0] : 'calm', '', i % 3 ? s.mood[1] : 0.1, i % 3 ? s.mood[2] : -0.2)
  mood.run(now - 6 * MIN, s.mood[0], s.goal.toLowerCase(), s.mood[1], s.mood[2])
  const say = db.prepare('INSERT INTO messages (direction, text, at, read_at, source_wake) VALUES (?, ?, ?, ?, ?)')
  say.run('in', 'Good morning. What are you doing today?', now - 5 * HOUR - 5 * MIN, now - 5 * HOUR, 3)
  say.run('out', s.say, now - 6 * MIN, null, 4)
  const node = db.prepare("INSERT INTO nodes (kind, text, created_at, strength, valence, source_wake, archived) VALUES (?, ?, ?, ?, 0.3, 3, 0)")
  s.remembers.forEach((t, i) => node.run('episode', t, now - (i + 1) * 5 * HOUR, 0.8 - i / 10))
  s.believes.forEach((t, i) => node.run('belief', t, now - (i + 1) * 9 * HOUR, 0.9 - i / 10))
  db.prepare('INSERT INTO identity (version, text, created_at, source_wake) VALUES (1, ?, ?, 1)').run(`I am ${s.name}.`, now - 2 * DAY)
  db.prepare("INSERT INTO goals (text, status, created_at, updated_at, source_wake, reason, notes) VALUES (?, 'active', ?, ?, 3, 'I want to', '')").run(s.goal, now - DAY, now - 12 * MIN)
  const step = db.prepare('INSERT INTO goal_steps (goal_id, text, status, created_at, done_at, done_wake) VALUES (1, ?, ?, ?, ?, ?)')
  step.run('Start small', 'done', now - DAY, now - 5 * HOUR, 3); step.run('Look at it again', 'pending', now - DAY, null, null)
  const state = db.prepare('INSERT OR REPLACE INTO state (key, value) VALUES (?, ?)')
  state.run('name', s.name); state.run('aliveAt', String(now)); state.run('ownCostUsd', '1.84')
  state.run('usage', JSON.stringify({ fiveHour: { used: 0.32, resetsAt: now + 140 * MIN }, week: { used: 0.41, resetsAt: now + 3 * DAY }, at: now }))
  db.close()
}
function seedLog(file: string, s: Seed, now: number): void {
  const log = new EventLog(file)
  const ev = (at: number, wakeId: number | null, type: string, payload: unknown) => log.append({ at, wakeId, source: 'creature', type, payload })
  ev(now - 5 * HOUR, 3, 'wake-start', { reason: 'curiosity', model: 'sonnet' })
  ev(now - 5 * HOUR + MIN, 3, 'model-thinking', { type: 'thinking', text: 'I would like to start with the small one.' })
  ev(now - 5 * HOUR + 4 * MIN, 3, 'model-tool_call', { type: 'tool_call', name: 'WebSearch', input: { query: s.goal } })
  ev(now - 5 * HOUR + 9 * MIN, 3, 'model-tool_call', { type: 'tool_call', name: 'Write', input: { file_path: '/home/creature/home/notes.md', content: s.note } })
  ev(now - 5 * HOUR + 24 * MIN, 3, 'wake-end', { status: 'ok', costUsd: 0.31, weekDelta: 0.01 })
  ev(now - 12 * MIN, 4, 'wake-start', { reason: 'timer', model: 'sonnet' })
  ev(now - 9 * MIN, 4, 'model-thinking', { type: 'thinking', text: s.note })
  ev(now - 6 * MIN, 4, 'model-tool_call', { type: 'tool_call', name: 'mcp__self__say', input: { text: s.say } })
  if (!s.awake) { ev(now - 4 * MIN, 4, 'wake-end', { status: 'ok', costUsd: 0.08, weekDelta: 0 }); ev(now - 4 * MIN, null, 'decision', { decision: 'asleep', reason: '', until: now + 80 * MIN }) }
  log.close()
}

/** More of them, for the pages that show many. */
const MORE = ['Rook', 'Juno', 'Fern', 'Otto', 'Wren', 'Isla', 'Bram', 'Suki', 'Noor'].map((name, i): Seed => ({ ...DEMO[i % 3]!, name, awake: i % 4 === 1, say: `${name} has nothing new to tell.` }))
/** What its hours are for. */
const PLAN = [['07:00', '09:00', 'rest'], ['09:00', '17:00', 'work'], ['17:00', '21:00', 'rest'], ['21:00', '23:00', 'anything'], ['23:00', '07:00', 'sleep']].map(([start, end, kind]) => ({ start, end, kind }))

export type Demo = { keeperData: string; base: string; web: Web; places: Places; steward(): Steward; dataOf(id: number): string; /** the folder it works in */ homeOf(id: number): string; brain<T>(id: number, fn: (db: DatabaseSync) => T): T; close(): Promise<void> }

/** What is switched off, as the pages see it: nothing is really kept from anyone here. */
function switches(): Binder {
  const off = new Map<number, Set<string>>(), strange = new Map<number, string>()
  const both = (l: unknown[]) => { if (l.length > 1) throw new Refused(409, 'it can use the internet or start programs, never both') }
  const view = (id: number): BoundsView => ({ internet: !off.get(id)?.has('internet'), commands: !off.get(id)?.has('commands'), bare: id === 1, unable: id === 3 && !off.get(3)?.has('commands') ? { commands: 'engine' } : {}, doubts: id === 1 ? ['before'] : [], ...(strange.has(id) ? { strange: strange.get(id)! } : {}) })
  return {
    view, offOf: (id) => [...off.get(id) ?? []] as Off[], strangeOf: (id) => strange.get(id), mayHouse: (id, _from, may) => { if (id === 1) throw new Refused(409, 'the programs of somebody else run only in a container'); both(may) },
    born: async (id, _from, _inside, may = [], whose) => { off.delete(id); strange.delete(id); if (whose) { both(may); strange.set(id, whose); off.set(id, new Set(['internet', 'commands'].filter((x) => !may.includes(x as Off)))) } },
    open: () => {}, hold: () => {}, keep: async () => {},
    set: async (id, _env, c) => {
      const s = new Set(off.get(id))
      for (const k of ['internet', 'commands']) if (typeof c[k] === 'boolean') { if (c[k]) s.delete(k); else s.add(k) }
      if (strange.has(id) && !s.size) both(['internet', 'commands'])
      off.set(id, s)
      return view(id)
    },
  }
}

/** `size`: how many live there, up to twelve; 0 is a house that was only just installed. `models`: what its models need more. */
export async function demo(o: { /** the port of a real relay, so that connections work as in a house; without one nothing goes out */ relay?: number; telegram?: { api?: string; every?: number }; evoflock?: { base?: string; every?: number; keys?: string[] }; outside?: WebOptions['outside']; port?: number; size?: number; /** fetches shared packages */ packs?: (dir: string, script: string) => Promise<void>; /** nobody said yet who looks after the home */ asksHome?: boolean; timeZone?: string; publicDir?: string; models?: (dir: string) => Partial<NonNullable<StewardOptions['models']>> } = {}): Promise<Demo> {
  const c = containerWorld(), { e } = lifeWorld(), { keeperData } = c.roots, clock = Date.now
  // whoever has agents was asked already who looks after the home, unless a test is about that
  if (o.size !== 0 && !o.asksHome) keepHome(keeperData, { later: true })
  writeSetup(keeperData, { setupDone: o.size !== 0, passwordChanged: o.size !== 0, choices: {} })
  mkdirSync(join(c.root, 'models'), { recursive: true }); saveDesk(join(c.root, 'models'), { timeZone: 'UTC', ask: o.relay ? randomBytes(32).toString('hex') : 'demo' })
  const life = { ...e, clock }
  const one: helper.HelperEnv = { dataDir: e.dataDir, backupDir: e.backupDir, creatureHome: e.creatureHome, service: () => {}, isEnabled: () => true, clock, owner: e.owner, life: { keeperData, livesDir: life.livesDir, ops: life.ops }, mind: { dir: join(c.root, 'models'), creature: 1, url: 'http://127.0.0.1:8091/v1', readEnv: () => readSecret(join(c.root, 'creature.env')), writeEnv: (t) => writeSecret(join(c.root, 'creature.env'), t), ready: () => true } }
  const places: Places = { roots: c.roots, one: { can: true, home: e.creatureHome, data: e.dataDir, env: join(c.root, 'creature.env') }, models: join(c.root, 'models'), accounts: join(c.root, 'accounts'), connections: join(c.root, 'connections'), keys: join(c.root, 'creature-keys'), relay: join(c.root, 'relay') }
  // as at a restart of the whole house: what waits is unpacked while nothing here is open
  const again = async () => { await new Promise((r) => setTimeout(r, 200)); await web.close(); await moveIn(places, clock, () => {}); steward = here(); web = await page(web.port) }
  const here = () => makeSteward({ move: { places, begin: () => void again(), spare: 1024 ** 2, nightly: { rest: () => 0 } }, binder: switches(), roots: c.roots, host: o.packs ? { ...c.host, fetch: o.packs } : c.host, one, clock, owner: () => e.owner, models: { dir: join(c.root, 'models'), relayPort: o.relay ?? 8091, lists: async () => [], ...o.models?.(join(c.root, 'models')) }, accounts: join(c.root, 'accounts'), connections: join(c.root, 'connections') })
  let steward = here()
  const homeOf = (id: number) => join(id === 1 ? e.creatureHome : pathsOf(c.roots, id).home, 'home')
  const dataOf = (id: number) => (id === 1 ? e.dataDir : pathsOf(c.roots, id).data)
  const now = clock(), lives = [...DEMO, ...MORE].slice(0, o.size ?? 3)
  for (const [i, s] of lives.entries()) {
    const born = await steward.handle({ do: 'creature-new', runtime: i ? 'container' : 'bare', lifespanDays: i === 1 ? 30 : null, mode: 'with' })
    if (!born.ok) throw new Error(born.error)
    await helper.lastBirth
    const id = i + 1
    seedBrain(join(dataOf(id), 'brain.db'), s, now)
    const keeper = id === 1 ? keeperData : pathsOf(c.roots, id).keeper
    seedLog(join(keeper, 'events.db'), s, now)
    const home = homeOf(id)
    mkdirSync(home, { recursive: true }); writeFileSync(join(home, 'notes.md'), `# ${s.goal}\n\n${s.note}\n`)
  }
  // the same after each start, as in a home
  const passwordHash = hashPassword(DEMO_PASSWORD)
  const page = (port: number) => startWeb({ port, host: '127.0.0.1', passwordHash, clock, ...(o.timeZone ? { timeZone: o.timeZone } : {}), ...(o.telegram ? { telegram: o.telegram } : {}), ...(o.evoflock ? { evoflock: o.evoflock } : {}), ...(o.outside ? { outside: o.outside } : {}), ...(o.publicDir ? { publicDir: o.publicDir } : {}),
    ...localWeb({ keeperData, creatureData: e.dataDir, socketPath: '/nonexistent', creatureUid: e.owner.uid, roots: c.roots, send: (cmd, creature) => steward.handle(creature === undefined ? cmd : { ...cmd, creature }) }) })
  let web = await page(o.port ?? 0)
  if (o.relay) await startRelay({ dir: join(c.root, 'models'), connections: join(c.root, 'connections'), port: o.relay, host: '127.0.0.1', keyOf: () => null, spend: untouched, asks: join(c.root, 'asks.db'), files: join(c.root, 'files'), uses: join(c.root, 'uses.db'), github: join(c.root, 'github.sealed') })
  if (lives.length > 1) {
    const chat = new Chat(join(keeperData, 'board', 'chat.db'), clock, peopleHere(c.roots, e.dataDir, true, clock))
    const room = chat.openRoom('Tide clock', lives.slice(0, 3).map((_, i) => i + 1))
    chat.say(room, { text: 'Please work on the tide clock together.' })
    chat.close()
  }
  const none = { keeperData, base: `http://127.0.0.1:${web.port}`, web, places, steward: () => steward, dataOf, homeOf, brain: () => { throw new Error('nobody lives there') }, close: () => web.close() }
  if (!lives.length) return none
  const planned = await steward.handle({ do: 'settings', set: { schedule: PLAN }, creature: 1 })
  if (!planned.ok) throw new Error(planned.error)
  const base = `http://127.0.0.1:${web.port}`, json = { 'content-type': 'application/json' }
  // what was there when the chat was opened first counts as read; the last one wrote after that
  const cookie = (await fetch(`${base}/login`, { method: 'POST', headers: json, body: JSON.stringify({ password: DEMO_PASSWORD }) })).headers.get('set-cookie')?.split(';')[0] ?? ''
  await fetch(`${base}/api/chat`, { headers: { cookie } })
  const db = new DatabaseSync(join(dataOf(lives.length), 'brain.db'))
  db.prepare("INSERT INTO messages (direction, text, at, read_at, source_wake) VALUES ('out', 'May I ask you something later?', ?, NULL, 4)").run(clock())
  db.close()
  return { keeperData, base, web, places, steward: () => steward, dataOf, homeOf, brain: (id, fn) => { const db = new DatabaseSync(join(dataOf(id), 'brain.db')); try { return fn(db) } finally { db.close() } }, close: () => web.close() }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const d = await demo({ port: Number(process.env.PORT ?? 8099), size: Number(process.env.SIZE ?? 3), ...(process.env.RELAY ? { relay: Number(process.env.RELAY) } : {}) })
  console.log(`${d.base}  password: ${DEMO_PASSWORD}`)
  // for test/fixtures/try-github.ts, which does what an agent does
  if (process.env.RELAY) console.log(`its data: ${d.dataOf(2)}`)
}
