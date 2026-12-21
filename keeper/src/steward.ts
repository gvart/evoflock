import { join } from 'node:path'
import { handle, handleClaude, type HelperEnv, type Result } from './helper.ts'
import { addCreature, pathsOf, readRegistry, removeCreature, type Roots } from './creatures.ts'
import type { ContainerHost } from './container.ts'
import type { ClaudeConnect } from './claude-auth.ts'
import type { Owner } from './creature-fs.ts'
import { abandonBirth } from './lifecycle.ts'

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
}

export function makeSteward(o: StewardOptions) {
  const claudes = new Map<number, ClaudeConnect>()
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

  async function handleAny(cmd: unknown): Promise<Result> {
    const s = split(cmd)
    if ('error' in s) return { ok: false, error: s.error }
    const { id, rest } = s
    if (rest?.do === 'creature-new') {
      const { runtime, ...n } = rest
      if (runtime !== undefined && runtime !== 'bare' && runtime !== 'container') return { ok: false, error: 'runtime must be bare or container' }
      if (runtime === 'container' && (cmd as Record<string, unknown>).creature === undefined) {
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
    ids: () => [1, ...readRegistry(o.roots.keeperData).map((c) => c.id)],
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
