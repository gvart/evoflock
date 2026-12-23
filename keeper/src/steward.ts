import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { handle, handleClaude, inhabited, mindHost, type HelperEnv, type Result } from './helper.ts'
import { addCreature, pathsOf, readRegistry, removeCreature, type Roots } from './creatures.ts'
import type { ContainerHost } from './container.ts'
import type { ClaudeConnect } from './claude-auth.ts'
import type { Owner } from './creature-fs.ts'
import { abandonBirth } from './lifecycle.ts'
import { addModel, changeModel, checkGive, deleteModel, deliver, forget, Refused, waits, writeSecret } from './minds.ts'
import { CLAUDE, givenTo, readModels, type ModelEntry } from './models.ts'
import { envSecret } from './claude-auth.ts'
import { resolveOwner } from './creature-fs.ts'

const CLAUDE_ENTRY: ModelEntry = { id: CLAUDE, name: 'Claude', provider: 'claude', modelId: CLAUDE, deepId: null, baseUrl: null, keyEnd: null, contextWindow: null, test: null }

/** The steward: the helper for every creature on this host. Creature 1 lives bare and keeps its own environment;
 *  each creature in a container gets one built from its paths and the container host. */
export type StewardOptions = {
  roots: Roots
  host: ContainerHost
  /** creature 1's environment, as the helper always had it */
  one: HelperEnv
  clock: () => number
  /** whom a container creature's files are written as: its own uid by default */
  owner?: (uid: number) => Owner
  /** a Claude connection for a container creature's env file */
  claude?: (id: number) => ClaudeConnect
  /** the folder of the saved models, and the port on each creature network's gateway where they are reached */
  models?: { dir: string; relayPort: number }
}

export function makeSteward(o: StewardOptions) {
  const claudes = new Map<number, ClaudeConnect>()
  const troubles = new Map<number, string>()
  function envFor(id: number): HelperEnv | null {
    if (id === 1) return o.one
    const e = readRegistry(o.roots.keeperData).find((c) => c.id === id)
    if (!e) return null
    const p = pathsOf(o.roots, id)
    if (o.claude && !claudes.has(id)) claudes.set(id, o.claude(id))
    return {
      dataDir: p.data, backupDir: join(p.keeper, 'backups'), creatureHome: p.home, clock: o.clock,
      owner: o.owner ? o.owner(e.uid) : { uid: e.uid, gid: e.uid },
      service: (a) => o.host.service(id, a), isEnabled: () => o.host.isEnabled(id),
      life: { keeperData: p.keeper, livesDir: p.lives, ops: o.host.ops(id), setupData: o.roots.keeperData },
      ...(o.models ? { mind: {
        dir: o.models.dir, creature: id, url: `http://${p.gateway}:${o.models.relayPort}/v1`,
        readEnv: () => { try { return readFileSync(p.envFile, 'utf8') } catch { return '' } }, writeEnv: (s) => writeSecret(p.envFile, s),
      } } : {}),
      ...(claudes.has(id) ? { claude: claudes.get(id)! } : {}),
    }
  }

  /** `creature` names whom a command is for; without it, creature 1. */
  function split(cmd: unknown): { id: number; rest: Record<string, unknown> } | { error: string } {
    if (!cmd || typeof cmd !== 'object' || Array.isArray(cmd)) return { id: 1, rest: cmd as Record<string, unknown> }
    const { creature, ...rest } = cmd as Record<string, unknown>
    if (creature === undefined) return { id: 1, rest }
    if (typeof creature !== 'number' || !Number.isInteger(creature)) return { error: 'creature must be a creature id' }
    return { id: creature, rest }
  }

  const ids = () => [1, ...readRegistry(o.roots.keeperData).map((c) => c.id)]
  const mindFor = (id: number) => { const env = envFor(id); return env?.mind ? { env, mind: mindHost(env, env.owner ?? resolveOwner(env.dataDir))! } : null }

  /** The models every creature here can be given. A key goes in; what comes out holds none. */
  function handleModels(dir: string, c: Record<string, unknown>): Result {
    const usedBy = (id: string) => ids().filter((n) => {
      const m = mindFor(n)
      return m && inhabited(m.env) && (givenTo(dir, n)?.model ?? (envSecret(m.mind.readEnv()) ? CLAUDE : null)) === id
    })
    try {
      const extra = Object.keys(c).filter((k) => !['do', 'id', 'set'].includes(k))
      if (extra.length) throw new Refused(400, `unexpected fields: ${extra.join(', ')}`)
      switch (c.do) {
        case 'model-list': return { ok: true, models: [CLAUDE_ENTRY, ...readModels(dir)].map((m) => ({ ...m, usedBy: usedBy(m.id) })) }
        case 'model-add': return { ok: true, model: addModel(dir, c.set) }
        case 'model-change': {
          const { model, told } = changeModel(dir, c.id, c.set)
          const missed = told ? usedBy(model.id).filter((n) => { try { deliver(mindFor(n)!.mind); return false } catch (err) { console.error(`model of creature ${n}:`, (err as Error).message); return true } }) : []
          if (missed.length) throw new Refused(500, `the model was changed, but creature ${missed.join(', ')} could not be told; save it again`)
          return { ok: true, model }
        }
        case 'model-remove': deleteModel(dir, c.id); return { ok: true }
        default: throw new Refused(400, 'unknown command')
      }
    } catch (err) {
      if (err instanceof Refused) return { ok: false, error: err.message, status: err.status }
      console.error('models:', (err as Error).message)
      return { ok: false, error: 'the models could not be read or saved', status: 500 }
    }
  }

  async function handleAny(cmd: unknown): Promise<Result> {
    const s = split(cmd)
    if ('error' in s) return { ok: false, error: s.error }
    const { id, rest } = s
    if (typeof rest?.do === 'string' && rest.do.startsWith('model-')) return o.models ? handleModels(o.models.dir, rest) : { ok: false, error: 'models are not kept on this host' }
    if (rest?.do === 'creature-new') {
      const { runtime, ...n } = rest
      if (runtime !== undefined && runtime !== 'bare' && runtime !== 'container') return { ok: false, error: 'runtime must be bare or container' }
      if (runtime === 'container' && (cmd as Record<string, unknown>).creature === undefined) {
        // before a place is made for it
        try { if (n.model !== undefined && o.models) checkGive(o.models.dir, n.model, n.limit) } catch (err) { return { ok: false, error: (err as Error).message, ...(err instanceof Refused ? { status: err.status } : {}) } }
        let created: number
        try {
          created = addCreature(o.roots.keeperData, o.clock()).id
          o.host.prepare(created)
        } catch (err) { return { ok: false, error: (err as Error).message } }
        const r = handle(n, envFor(created)!)
        // refused before anything began: it was never born
        if (!r.ok) removeCreature(o.roots.keeperData, created)
        return r.ok ? { ...r, creatureId: created } : r
      }
      if (id === 1) return runtime === 'container' ? { ok: false, error: 'creature 1 lives bare' } : handle(n, o.one)
      // a new life where a container creature lived before
      if (runtime === 'bare') return { ok: false, error: `creature ${id} lives in a container` }
      const env = envFor(id)
      if (!env) return { ok: false, error: 'no such creature' }
      const r = handle(n, env)
      return r.ok ? { ...r, creatureId: id } : r
    }
    const env = envFor(id)
    if (!env) return { ok: false, error: 'no such creature' }
    const what = typeof rest?.do === 'string' ? rest.do : ''
    return what.startsWith('claude-') ? handleClaude(rest, env) : handle(rest, env)
  }

  return {
    envFor,
    handle: handleAny,
    ids,
    /** Creatures that still wait for the token of the model they were given get it, once no wake or sleep runs. At the
     *  helper's start, every creature gets its mind.json again, and one that died meanwhile loses its model. */
    settleMinds(start = false): void {
      for (const id of ids()) {
        try {
          const m = mindFor(id)
          if (!m) continue
          const lives = inhabited(m.env)
          if (start && !lives) forget(m.mind)
          else if (lives && (start || waits(m.mind))) deliver(m.mind)
          troubles.delete(id)
        } catch (err) {
          // tried again every few seconds: the same trouble is said once
          const why = (err as Error).message
          if (troubles.get(id) !== why) console.error(`model of creature ${id}:`, why)
          troubles.set(id, why)
        }
      }
    },
    /** At the helper's start: a container creature's birth that was running is over, as creature 1's is. */
    abandonBirths(): void {
      for (const c of readRegistry(o.roots.keeperData)) {
        const h = envFor(c.id)!
        try { abandonBirth({ dataDir: h.dataDir, backupDir: h.backupDir, creatureHome: h.creatureHome, clock: h.clock, owner: h.owner!, ...h.life! }) } catch (err) { console.error(`birth state of creature ${c.id}:`, err) }
      }
    },
    /** each creature's end, checked: what came of it, for every creature */
    lifeCheckAll(): { creature: number; ok: boolean; note?: string; error?: string }[] {
      return [1, ...readRegistry(o.roots.keeperData).map((c) => c.id)].map((id) => {
        const r = handle({ do: 'life-check' }, envFor(id)!)
        return { creature: id, ok: r.ok, ...(r.note ? { note: r.note } : {}), ...(r.error ? { error: r.error } : {}) }
      })
    },
  }
}
export type Steward = ReturnType<typeof makeSteward>
