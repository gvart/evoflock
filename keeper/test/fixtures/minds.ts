import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { containerWorld } from './container.ts'
import { engineAt, lifeWorld, T } from './life.ts'
import { createBrain } from './seed.ts'
import { pathsOf } from '../../src/creatures.ts'
import { makeSteward, type StewardOptions } from '../../src/steward.ts'
import { writeSetup } from '../../src/setup.ts'
import { readSecret, writeSecret } from '../../src/minds.ts'
import type { HelperEnv } from '../../src/helper.ts'
import { centralFor } from '../../src/central-accounts.ts'
import { takeBack } from '../../src/connections.ts'
import { BASE, saveKey, saveModel, type ModelEntry } from '../../src/models.ts'
import type { Prices } from '../../src/prices.ts'

export const LOGIN = 'CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-SENTINELtokenAAAAAAAAAAAAAAAAAAAA\n'
/** One call can cost $1.12 with it, at 64,000 tokens of memory. */
export const PRICE = { input: 2, cached: 0.1, write: 2.5, output: 10 }
const read = (f: string) => { try { return readFileSync(f, 'utf8') } catch { return '' } }

/** The real steward over a creature 1 that lives, has Claude and is running, with a folder for the models. */
export function mindWorld(o: { claude?: NonNullable<StewardOptions['models']>['claude']; alive?: boolean; login?: boolean; relayPort?: number; test?: NonNullable<StewardOptions['models']>['test']; free?: NonNullable<StewardOptions['models']>['free']; plan?: NonNullable<StewardOptions['models']>['plan']; lab?: StewardOptions['lab'] } = {}) {
  const c = containerWorld()
  const l = lifeWorld()
  const { e } = l
  writeSetup(c.roots.keeperData, { setupDone: true, passwordChanged: true, choices: {} })
  const models = join(c.root, 'models'), accounts = join(c.root, 'accounts'), connections = join(c.root, 'connections')
  const envFile = join(l.root, 'creature.env')
  if (o.login !== false) writeFileSync(envFile, LOGIN)
  const brain = join(e.dataDir, 'brain.db')
  if (o.alive !== false) {
    createBrain(brain, { wal: true }).close()
    writeFileSync(join(e.dataDir, 'life.json'), JSON.stringify({ lifeId: 1, bornAt: T, lifespanDays: null, diesAt: null, mode: 'with' }))
    writeFileSync(join(e.keeperData, 'lives.json'), JSON.stringify([{ lifeId: 1, name: 'Wren', bornAt: T, lifespanDays: null, diesAt: null, mode: 'with', diedAt: null, lastWords: null, archivePath: null }]))
    l.setRunning(true)
  }
  const services: string[] = []
  const broken = { stop: false, start: false }
  const program = { there: true }
  /** what the price lists say now, also by the key they are read with */
  const listed: { now: Prices | Error | ((key: string | null) => Prices | Error); asked: [string, string[], string | null][] } = { now: [], asked: [] }
  const one: HelperEnv = {
    dataDir: e.dataDir, backupDir: e.backupDir, creatureHome: e.creatureHome, isEnabled: () => true, clock: e.clock, owner: e.owner,
    service: (a) => { services.push(a); if (broken[a]) throw new Error(`systemctl ${a} failed`); l.setRunning(a === 'start') },
    life: { keeperData: e.keeperData, livesDir: e.livesDir, ops: e.ops },
    mind: { dir: models, creature: 1, url: 'http://127.0.0.1:8091/v1', readEnv: () => readSecret(envFile), writeEnv: (s) => writeSecret(envFile, s), ready: () => program.there },
    central: centralFor(accounts, 1),
    disconnect: () => takeBack(connections, 1),
  }
  /** Another one over the same house, as after a restart. */
  const again = () => makeSteward({ roots: c.roots, host: c.host, one, clock: e.clock, owner: () => e.owner, accounts, connections, ...(o.lab ? { lab: o.lab } : {}), models: { dir: models, relayPort: o.relayPort ?? 8091,
    lists: async (provider, ids, key) => { listed.asked.push([provider, ids, key]); const now = typeof listed.now === 'function' ? listed.now(key) : listed.now; if (now instanceof Error) throw now; return Object.assign(now.filter((m) => ids.includes(m.id)), (now as Prices).open ? { open: true as const } : {}) },
    ...(o.test ? { test: o.test } : {}), ...(o.free ? { free: o.free } : {}), ...(o.plan ? { plan: o.plan } : {}), ...(o.claude ? { claude: o.claude } : {}) } })
  const s = again()
  const mindOf = (id: number) => { const t = read(join(id === 1 ? e.dataDir : pathsOf(c.roots, id).data, 'control', 'mind.json')); return t ? JSON.parse(t) : null }
  const wake = (kind = 'wake') => {
    const db = new DatabaseSync(brain)
    db.prepare("INSERT INTO wakes (kind, reason, started_at, ended_at, status) VALUES (?, 'x', ?, NULL, 'running')").run(kind, T)
    db.close()
    return () => { const d = new DatabaseSync(brain); d.exec('UPDATE wakes SET ended_at = 1'); d.close() }
  }
  const add = async (over: Record<string, unknown> = {}) => (await s.handle({ do: 'model-add', set: { name: 'Home server', provider: 'local', modelId: 'qwen3:8b', baseUrl: 'host:11434', ...over } })).model!
  const addPaid = (over: Record<string, unknown> = {}) => s.handle({ do: 'model-add', set: { name: 'Paid', provider: 'openrouter', modelId: 'z/plain', key: 'sk-or-SENTINEL-key-4321', money: { price: PRICE, day: 2, week: 10 }, ...over } })
  /** An entry of a provider that cannot be added yet, as it will be saved. */
  const saved = (provider: keyof typeof BASE, over: Partial<ModelEntry> = {}): ModelEntry => {
    const m: ModelEntry = { id: provider, name: 'Paid', provider, modelId: 'z/plain', deepId: null, baseUrl: BASE[provider], keyEnd: null, contextWindow: 64_000, test: null, money: { price: PRICE, deepPrice: null, day: 2, week: 10, checkedAt: 1 }, ...over }
    saveModel(models, m)
    saveKey(models, m.id, 'sk-SENTINEL-key-4321', m.baseUrl)
    return m
  }
  mkdirSync(join(e.dataDir, 'control'), { recursive: true })
  engineAt(e.creatureHome)
  return { ...c, l, e, s, again, one, models, accounts, connections, envFile, services, broken, program, brain, mindOf, wake, add, addPaid, saved, listed, env: () => read(envFile), envOf: (id: number) => read(pathsOf(c.roots, id).envFile), dataOf: (id: number) => pathsOf(c.roots, id).data }
}
