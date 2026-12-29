import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { applyBare, asideOf, doubts, type BareHost, type Doubt } from './bare-bounds.ts'
import { boundOf, isOff, OFF, readBounds, saveBound, type Bound, type Off } from './bounds.ts'
import type { ContainerHost } from './container.ts'
import { gitAs, resolveOwner } from './creature-fs.ts'
import { FIRST_UID, readRegistry } from './creatures.ts'
import type { HelperEnv } from './helper.ts'
import { Refused } from './minds.ts'
import { wallRules, type Behind } from './wall.ts'

/** For the Safety page: what a creature may use, whether it can be switched off here, and what nobody can promise. */
export type BoundsCommand = { do: 'bounds-get' } | { do: 'bounds-set'; internet?: unknown; commands?: unknown }
/** Why something cannot be switched off now. `firewall`: this computer has none that takes our rules. `engine`: its engine is
 *  older than this. `rooms`: there is nothing here that could make an engine for it. */
export type Unable = 'firewall' | 'engine' | 'rooms'
export type BoundsView = { internet: boolean; commands: boolean; bare: boolean; unable: Partial<Record<Off, Unable>>; doubts: Doubt[]
  /** whose programs lie in its home: it can have the internet or start programs, never both */
  strange?: string
  /** it is saved, but it goes on as before until it can be started again */
  waits?: true }

/** What keeps those without the internet from it, for all of this host. */
export type WallOptions = { dir: string; keeperData: string; ports: number[]; bareUid: number | null; raise(rules: string): void }
export function makeWall(o: WallOptions) {
  let standing = ''
  return {
    /** Everyone who is behind it now is. Throws when that cannot be made sure of. Put up anew each time, as something else may have
     *  taken it down; where nobody ever was behind one, nothing is touched. */
    hold(): void {
      const off = Object.entries(readBounds(o.dir)).filter(([, b]) => isOff(b, 'internet')).map(([id]) => Number(id))
      if (!off.length && !standing) return
      const others = off.filter((id) => id !== 1)
      const behind: Behind = { ports: o.ports, subnets: others.map((id) => `10.90.${id}.0/24`), uids: [...(off.includes(1) && o.bareUid !== null ? [o.bareUid] : []), ...others.map((id) => FIRST_UID + id)] }
      const rules = wallRules(behind)
      o.raise(rules)
      standing = off.length ? rules : ''
    },
  }
}

export type BinderOptions = {
  dir: string; keeperData: string; host: ContainerHost
  /** the update that was brought last */
  bundle: string
  /** creature 1's computer; without it there is none */
  bare?: BareHost
  wall: { hold(): void }
  canWall(): boolean
  clock(): number
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const EACH = 60_000
const NEVER_BOTH = (from: string) => `programs of ${from} lie in its home, so it can use the internet or start programs, never both. Switch the other one off with it`

export function makeBinder(o: BinderOptions) {
  let wallAt = -Infinity, wall = false
  const canWall = () => { if (o.clock() - wallAt > EACH) { wall = o.canWall(); wallAt = o.clock() } return wall }
  const troubles = new Map<string, string>()
  const once = (what: string, fn: () => void) => {
    try { fn(); troubles.delete(what) } catch (err) {
      const why = (err as Error).message
      if (troubles.get(what) !== why) console.error(`${what}:`, why)
      troubles.set(what, why)
    }
  }
  let head: { of: string; sha: string } | null = null
  /** The commit that the last update brought. */
  function newest(): string | null {
    const of = o.host.fixedNow()
    if (of === null) return null
    if (head?.of !== of) {
      const sha = /^([0-9a-f]{40,64})\s+refs\/heads\/main$/m.exec(execFileSync('git', ['bundle', 'list-heads', o.bundle], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 30_000 }))?.[1]
      if (!sha) return null
      head = { of, sha }
    }
    return head.sha
  }
  /** Whether its own engine has all that the last update brought. The other one opens its brain in the newest form, and its own
   *  has to know that when it gets its commands back. */
  function upToDate(env: HelperEnv): boolean {
    const engine = join(env.creatureHome, 'engine')
    try {
      const sha = newest()
      if (!sha || !existsSync(join(engine, 'src', 'bounds.ts'))) return false
      gitAs(env.owner ?? resolveOwner(env.dataDir), 10_000)(['-C', engine, '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', 'merge-base', '--is-ancestor', sha, 'HEAD'])
      return true
    } catch { return false }
  }
  const bareEngine = (b: Bound | null) => (b?.engine ? o.host.fixedDir(b.engine) : null)
  /** What is not a container's is brought in line here; a container is when it is made. */
  const bring = (id: number, b: Bound | null) => { if (id === 1 && o.bare) applyBare(o.bare, b, bareEngine(b)) }

  function put(id: number, b: Bound | null): void {
    const was = boundOf(o.dir, id)
    if (!was && !b) return
    saveBound(o.dir, id, b)
    try { o.wall.hold(); bring(id, b) } catch (err) {
      try { saveBound(o.dir, id, was); o.wall.hold(); bring(id, was) } catch (again) { console.error('what was switched off before could not be put back:', (again as Error).message) }
      console.error(`what is switched off for creature ${id} could not be put in place:`, (err as Error).message)
      throw new Refused(500, 'this computer did not take it, and nothing was changed; the log there has the details')
    }
  }
  /** It has what was chosen from its next start on: that is now. */
  function startAgain(id: number, env: HelperEnv): void {
    const ops = env.life!.ops
    if (ops.mayRun?.() ?? ops.active()) { env.service('stop'); env.service('start') }
    const b = boundOf(o.dir, id)
    if (b?.waits) { const { waits: _, ...rest } = b; saveBound(o.dir, id, rest) }
  }

  function view(id: number, env: HelperEnv): BoundsView {
    const b = boundOf(o.dir, id), bare = id === 1
    return {
      internet: !isOff(b, 'internet'), commands: !isOff(b, 'commands'), bare,
      unable: { ...(canWall() ? {} : { internet: 'firewall' as const }), ...(isOff(b, 'commands') || upToDate(env) ? {} : { commands: 'engine' as const }) },
      doubts: bare && o.bare ? doubts(o.bare, b) : [],
      ...(b?.strange ? { strange: b.strange } : {}),
      ...(b?.waits ? { waits: true as const } : {}),
    }
  }
  /** Whether somebody with programs of a stranger can live here as asked. Only behind a wall that surely stands. */
  function mayHouse(id: number | null, from: string, may: Off[]): void {
    if (id === 1) throw new Refused(409, 'the programs of somebody else run only in a container, and this one lives in none; wake it without its files, or as a new agent')
    if (OFF.every((x) => may.includes(x))) throw new Refused(409, NEVER_BOTH(from))
    if (!may.includes('internet') && !canWall()) throw new Refused(409, 'this computer has no firewall that could keep the programs of somebody else from the internet, so they can’t come along; wake it without its files')
  }

  return {
    view, mayHouse,
    /** `inTurn`: runs what changes it, one after the other with what else is done to it. */
    async set(id: number, env: HelperEnv, c: Record<string, unknown>, lives: () => boolean, inTurn: <T>(fn: () => Promise<T>) => Promise<T>): Promise<BoundsView> {
      const extra = Object.keys(c).filter((k) => k !== 'do' && !OFF.includes(k as Off))
      if (extra.length) throw new Refused(400, `unexpected fields: ${extra.join(', ')}`)
      const chosen = OFF.filter((k) => c[k] !== undefined)
      if (!chosen.length || !chosen.every((k) => typeof c[k] === 'boolean')) throw new Refused(400, 'internet and commands must be true or false')
      if (!lives() || !env.life) throw new Refused(409, 'nobody lives there')
      const next = () => { const b = boundOf(o.dir, id); return OFF.filter((k) => (typeof c[k] === 'boolean' ? c[k] === false : isOff(b, k))) }
      const strange = boundOf(o.dir, id)?.strange
      if (strange && !next().length) throw new Refused(409, NEVER_BOTH(strange))
      const news = next().filter((k) => !isOff(boundOf(o.dir, id), k))
      if (news.includes('internet') && !canWall()) throw new Refused(409, 'this computer has no firewall that could keep it from the internet')
      let engine: string | undefined
      if (news.includes('commands')) {
        if (!upToDate(env)) throw new Refused(409, 'its engine is older than this; update it first')
        // takes a minute the first time, and nothing else of it waits for that
        try { engine = await o.host.fixed() } catch (err) {
          console.error('an engine that cannot be changed could not be made:', (err as Error).message)
          throw new Refused(500, 'the engine it would run could not be made; the log on its computer has the details')
        }
      }
      return inTurn(async () => {
        if (!lives()) throw new Refused(409, 'nobody lives there')
        const b = boundOf(o.dir, id), off = next()
        if (off.join() === (b?.off ?? []).join() && !b?.waits) return view(id, env)
        if (b?.strange && !off.length) throw new Refused(409, NEVER_BOTH(b.strange))
        const run = off.includes('commands') ? engine ?? b?.engine : undefined
        if (off.includes('commands') && !run) throw new Refused(409, 'something else changed it meanwhile; try again')
        // given back whole there is no entry that could say it waits: then a failed start is only said
        // what runs now must be over before the wall opens for it
        if (b?.strange && isOff(b, 'internet') && !off.includes('internet')) env.service('stop')
        put(id, off.length ? { off, at: o.clock(), ...(run ? { engine: run } : {}), ...(b?.strange ? { strange: b.strange } : {}), waits: true } : null)
        try { startAgain(id, env) } catch (err) {
          console.error(`creature ${id} could not be started again:`, (err as Error).message)
          throw new Refused(500, off.length ? 'it is saved, but it could not be started again yet, so until then it goes on as before' : 'it is saved, but it could not be started again; start it from its page')
        }
        return view(id, env)
      })
    },
    /** At a birth, before anything of the new one runs: it starts with what `from` has, for a copy, and else with everything.
     *  Whoever comes from a file that was brought starts without the internet and without commands, as far as this computer
     *  can do that: what is in such a file is a stranger's.
     *  `inside`: it lives for a test, with the genes of these, null for a file. It may do no more than any of them, and has no
     *  internet where that can be, so that all who take a test have the same.
     *  `may`: what the person who wakes it from a file lets it do all the same.
     *  `strange`: whose programs come with it. Then all of that holds for sure, or it is not born. */
    async born(id: number, from?: number | 'file', inside?: (number | null)[], may: Off[] = [], strange?: string): Promise<void> {
      if (strange) {
        mayHouse(id, strange, may)
        const off = OFF.filter((x) => !may.includes(x))
        return put(id, { off, at: o.clock(), strange, ...(off.includes('commands') ? { engine: await o.host.fixed() } : {}) })
      }
      if (from === 'file' || inside?.includes(null)) {
        const walled = !may.includes('internet')
        let engine: string | undefined
        if (!may.includes('commands')) try { engine = await o.host.fixed() } catch (err) {
          // a test can wait until that is right again
          if (inside) throw err
          console.error('someone from a file can run commands, as an engine that cannot be changed could not be made:', (err as Error).message)
        }
        if (walled && !canWall()) console.error('someone from a file can reach the internet, as this computer has no firewall that could keep it from there')
        const off: Off[] = [...(walled && canWall() ? ['internet' as const] : []), ...(engine ? ['commands' as const] : [])]
        return put(id, off.length ? { off, at: o.clock(), ...(engine ? { engine } : {}) } : null)
      }
      const off = inside && OFF.filter((x) => (x === 'internet' && canWall()) || inside.some((n) => isOff(boundOf(o.dir, n!), x)))
      const b: Bound | null = typeof from === 'number' ? boundOf(o.dir, from) : off?.length ? { off, at: 0 } : null
      put(id, b ? { off: b.off, at: o.clock(), ...(b.strange ? { strange: b.strange } : {}), ...(isOff(b, 'commands') ? { engine: await o.host.fixed() } : {}) } : null)
    },
    /** What is switched off for whoever lives there, or lived there last. */
    offOf: (id: number): Off[] => boundOf(o.dir, id)?.off ?? [],
    /** Whose programs lie in its home, when they are not of this house. */
    strangeOf: (id: number): string | undefined => boundOf(o.dir, id)?.strange,
    /** When the helper starts. */
    open(): void {
      once('the wall around creatures without the internet', () => o.wall.hold())
      if (o.bare) once('what is switched off for creature 1', () => {
        const b = boundOf(o.dir, 1), aside = asideOf(o.bare!.keep)
        if (b || [join(o.bare!.dropIn, 'bounds.conf'), aside.sudoers, aside.crontab].some((f) => existsSync(f))) bring(1, b)
      })
    },
    /** Every few seconds: the wall stands, also when something took it down. */
    hold: () => once('the wall around creatures without the internet', () => o.wall.hold()),
    /** Whoever was not started again yet is; and who cannot change its engine gets the last update, while it sleeps. */
    async keep(envFor: (id: number) => HelperEnv | null, lives: (id: number) => boolean, asleep: (id: number, env: HelperEnv) => Promise<boolean>, inTurn: (id: number, fn: () => Promise<void>) => Promise<void>): Promise<void> {
      let all: Record<string, Bound>
      try { all = readBounds(o.dir) } catch (err) { return once('what is switched off', () => { throw err }) }
      const now = o.host.fixedNow()
      for (const [key, b] of Object.entries(all)) {
        const id = Number(key), env = envFor(id)
        if (!env?.life || !lives(id)) continue
        try {
          if (b.waits) await inTurn(id, async () => { if (boundOf(o.dir, id)?.waits && lives(id)) startAgain(id, env) })
          else if (isOff(b, 'commands') && now && b.engine !== now && upToDate(env) && await asleep(id, env)) {
            const engine = await o.host.fixed()
            await inTurn(id, async () => {
              const still = boundOf(o.dir, id)
              if (!still || !isOff(still, 'commands') || !lives(id)) return
              put(id, { ...still, engine, waits: true })
              startAgain(id, env)
            })
          }
          troubles.delete(key)
        } catch (err) { once(`creature ${key} with what is switched off`, () => { throw err }) }
      }
      try { o.host.dropFixed(new Set([...Object.values(readBounds(o.dir)).flatMap((b) => (b.engine ? [b.engine] : [])), ...(now ? [now] : [])])) } catch { /* said above */ }
    },
  }
}
export type Binder = ReturnType<typeof makeBinder>
export const isBoundsCommand = (c: unknown): boolean => isObj(c) && typeof c.do === 'string' && c.do.startsWith('bounds-')

