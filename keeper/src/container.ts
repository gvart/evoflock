import { execFileSync } from 'node:child_process'
import { readRoom, ROOM } from './room.ts'
import { createHash } from 'node:crypto'
import { chmodSync, chownSync, copyFileSync, existsSync, readdirSync, readFileSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathsOf, readRegistry, updateEntry, type CreatureEntry, type CreaturePaths, type Roots } from './creatures.ts'
import { engineGit, type LifeOps } from './lifecycle.ts'
import { boardEnv, ensureToken, placeEnv, PLACES_FILE } from './board-tokens.ts'
import { DatabaseSync } from 'node:sqlite'
import { note } from './note.ts'
import { PI_BIN } from './minds.ts'
import { claudeWay, isOff, type Bound } from './bounds.ts'

/** The container runtime's command line: podman on the host, docker in the Mac's integration test. Both take the same verbs. */
export type Runner = {
  kind: 'podman' | 'docker'
  /** runs the runtime with these arguments and returns its output; throws when it fails */
  run(args: string[], o?: { env?: Record<string, string>; timeout?: number }): string
  /** the same beside the caller; what it throws has the exit code as `status` */
  runAsync(args: string[], o?: { env?: Record<string, string>; timeout?: number }): Promise<string>
}

const HOME = '/home/creature'
const DATA = '/var/lib/creature'
const BUNDLE_AT = '/tmp/engine.bundle'
const NOBODY = 65534
/** No capabilities, no way to gain any, a bounded number of processes: every container a creature's code runs in. */
export const BARE = ['--pids-limit', '512', '--cap-drop=ALL', '--security-opt', 'no-new-privileges']

/** The network of containers in which no creature lives: what is fetched for one without the internet is fetched there. */
export const OPEN_NET = { network: 'creature-0', subnet: '10.90.0.0/24', gateway: '10.90.0.1' }
/** Where the engine is that a creature without commands runs. Not under its home: node looks for modules in every folder
 *  above, and what lies in its home it can write. */
export const FIXED = '/opt/engine'
/** Where a creature sees the packages that all share. It can only read them. */
export const PACKS = '/opt/packages'
/** What is told to whoever cannot start programs, and closes the ways by which a file that it writes would be run. */
export const FIXED_ENV = { PATH: '/usr/local/bin:/usr/bin:/bin', GIT_CONFIG_GLOBAL: '/dev/null', JITI_FS_CACHE: 'false', NODE_DISABLE_COMPILE_CACHE: '1' }
/** What its program is told of what is switched off, and how it reaches Claude then. */
export const boundEnv = (b: Bound, gateway: string, relayPort: number): Record<string, string> => ({
  CREATURE_WITHOUT: b.off.join(','),
  ...(isOff(b, 'internet') ? { ANTHROPIC_BASE_URL: claudeWay(gateway, relayPort), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' } : {}),
  ...(isOff(b, 'commands') ? FIXED_ENV : {}),
})

/** How the creature's container is run: its own uid, two processors, 2 GB, its home and data, its secret file and its own network. */
export function runArgs(p: CreaturePaths, e: CreatureEntry, o: { image: string; kind: Runner['kind']; memoryLimit: boolean; /** in GB; 2 when left out */ memoryGb?: number; bound?: Bound | null; /** the engine it cannot change */ fixed?: string; /** the folder of the packages that all share */ packages?: string; relayPort?: number }): string[] {
  const b = o.bound ?? null, fixed = isOff(b, 'commands')
  if (fixed && !o.fixed) throw new Error('there is no engine for a creature without commands')
  return [
    'run', '-d', '--name', p.name, '--hostname', p.name, '--init', '--restart=no', '--user', `${e.uid}:${e.uid}`,
    // when the processor is short, the house comes first: everything else has 1024
    '--cpus', '2', '--cpu-shares', '204', ...(o.memoryLimit ? ['--memory', `${o.memoryGb ?? ROOM}g`] : []), ...BARE, '--network', p.network,
    // the host's screens are not its own
    ...(o.kind === 'podman' ? ['--security-opt', 'mask=/sys/class/drm'] : []),
    '-v', `${p.home}:${HOME}`, '-v', `${p.data}:${DATA}`, '--env-file', p.envFile,
    ...(o.packages ? ['-v', `${o.packages}:${PACKS}:ro`] : []),
    '-e', `HOME=${HOME}`, '-e', `CREATURE_DATA=${DATA}`,
    ...(b ? Object.entries(boundEnv(b, p.gateway, o.relayPort ?? 8091)).flatMap(([k, v]) => ['-e', `${k}=${v}`]) : []),
    // the runtime's own name service would ask this computer's, outside of the creature's network
    ...(isOff(b, 'internet') ? ['--dns', '127.0.0.1'] : []),
    // its own engine is kept as it was: what it wrote there could run when that is updated. And no git, which runs what a folder says
    ...(fixed ? ['-v', `${o.fixed}:${FIXED}:ro`, '-v', `${p.engine}:${HOME}/engine:ro`, '-v', '/dev/null:/usr/bin/git:ro'] : []),
    o.image, 'node', `${fixed ? FIXED : `${HOME}/engine`}/src/main.ts`,
  ]
}

export type ContainerHostOptions = {
  roots: Roots
  runner: Runner
  image: string
  /** the engine bundle every new creature is cloned from */
  bundle: string
  /** the keeper's group: an archived life is locked to root and it */
  keeperGid: number
  /** false where the kernel has no memory controller */
  memoryLimit: boolean
  timeZone: string
  /** settings every new creature starts with, as creature 1 has them */
  config: Record<string, unknown>
  /** the board's port on each creature network's gateway; each creature is given it with its own token */
  boardPort?: number
  /** the relay's port there */
  relayPort?: number
  /** what is switched off for a creature; throws when that cannot be read, and then it is not started */
  bound?(id: number): Bound | null
  /** makes sure that whoever has no internet is behind the wall; throws when they are not */
  wall?(): void
  /** it comes for tasks, and nobody called it: it is not started again by itself */
  away?(id: number): boolean
  /** locks an archived life to root and the keeper's group; chown by default */
  lockDown?(dir: string): void
  /** runs before each start the supervisor makes: the same guard as creature 1's */
  guard(id: number): void
}

/** Every container creature on this host, driven through the runner. */
export function containerHost(o: ContainerHostOptions) {
  const held = new Set<number>()
  const entry = (id: number) => {
    const e = readRegistry(o.roots.keeperData).find((c) => c.id === id)
    if (!e) throw new Error(`no creature ${id}`)
    return e
  }
  const quiet = (args: string[]) => { try { o.runner.run(args) } catch { /* already so */ } }
  const state = (name: string): { running: boolean; pid: number } | null => {
    try {
      const [running, pid] = o.runner.run(['inspect', '--format', '{{.State.Running}} {{.State.Pid}}', name]).trim().split(/\s+/)
      return { running: running === 'true', pid: Number(pid) || 0 }
    } catch { return null }
  }
  /** Whether it runs; true when the runtime does not say. */
  const mayRun = (name: string): boolean => {
    const s = state(name)
    if (s) return s.running
    try { return o.runner.run(['ps', '-a', '--filter', `name=^${name}$`, '--format', '{{.Names}}']).trim() !== '' } catch { return true }
  }
  const bound = (id: number): Bound | null => o.bound?.(id) ?? null
  const fixedDir = (hash: string) => join(o.roots.creaturesDir, `engine-${hash}`)
  /** Where something is fetched for it. */
  const netFor = (id: number) => (isOff(bound(id), 'internet') ? OPEN_NET : pathsOf(o.roots, id))
  const ensureNetwork = (p: Pick<CreaturePaths, 'network' | 'subnet' | 'gateway'>) => {
    try { o.runner.run(['network', 'inspect', p.network]) } catch {
      o.runner.run(['network', 'create', '--subnet', p.subnet, '--gateway', p.gateway, p.network])
    }
  }
  /** a fresh container from the image, in place of any earlier one */
  const packs = join(o.roots.creaturesDir, 'packages')
  const create = (id: number) => {
    const e = entry(id)
    const p = pathsOf(o.roots, id)
    const b = bound(id)
    ensureNetwork(p)
    quiet(['rm', '-f', p.name])
    if (isOff(b, 'internet')) { if (!o.wall) throw new Error('nothing here can keep it from the internet'); o.wall() }
    if (b?.engine && !existsSync(join(fixedDir(b.engine), 'src', 'main.ts'))) throw new Error('the engine that it cannot change is not there')
    mkdirSync(packs, { recursive: true, mode: 0o755 })
    const cid = o.runner.run(runArgs(p, e, { packages: packs, image: o.image, kind: o.runner.kind, memoryLimit: o.memoryLimit, memoryGb: readRoom(p.keeper), bound: b, ...(b?.engine ? { fixed: fixedDir(b.engine) } : {}), ...(o.relayPort === undefined ? {} : { relayPort: o.relayPort }) })).trim()
    updateEntry(o.roots.keeperData, id, { enabled: true, containerId: cid || null })
  }
  const start = (id: number) => {
    held.delete(id)
    const p = pathsOf(o.roots, id)
    // made anew each time: it takes its env file (a Claude login) as it is now; all it keeps is in its folders
    if (state(p.name)?.running !== true) create(id)
  }
  const stop = (id: number) => {
    held.add(id)
    const { name } = pathsOf(o.roots, id)
    try { o.runner.run(['stop', '-t', '30', name]) } catch (err) { if (mayRun(name)) throw err }
  }

  /** Guarded and started. */
  const call = (id: number) => {
    // whoever cannot change its engine has nothing to be set back
    try { if (!isOff(bound(id), 'commands')) o.guard(id) } catch (err) { console.error(`guard of creature ${id} failed, starting anyway:`, err) }
    start(id)
  }

  /** Its folders, owned by it; its root-only secret file; its config and limits, written once. */
  function prepare(id: number): void {
    const e = entry(id)
    const p = pathsOf(o.roots, id)
    mkdirSync(p.root, { recursive: true })
    chmodSync(o.roots.creaturesDir, 0o755)
    chmodSync(p.root, 0o711)
    // its home is its own; its data is read by the keeper's group (setgid, so what it writes there stays readable)
    for (const [d, gid, mode] of [[p.home, e.uid, 0o700], [join(p.home, 'home'), e.uid, 0o755], [p.data, o.keeperGid, 0o2750], [join(p.data, 'control'), o.keeperGid, 0o2750]] as const) {
      mkdirSync(d, { recursive: true })
      try { chownSync(d, e.uid, gid) } catch { /* only root can; tests run as themselves */ }
      chmodSync(d, mode)
    }
    mkdirSync(p.keeper, { recursive: true })
    try { chownSync(p.keeper, 0, o.keeperGid) } catch { /* as above */ }
    chmodSync(p.keeper, 0o2770)
    mkdirSync(o.roots.envDir, { recursive: true })
    if (!existsSync(p.envFile)) writeFileSync(p.envFile, '', { mode: 0o600 })
    if (o.boardPort !== undefined) {
      const env = readFileSync(p.envFile, 'utf8')
      const url = `http://${p.gateway}:${o.boardPort}`
      const next = e.copy ? placeEnv(env, url, ensureToken(o.roots.keeperData, id, PLACES_FILE)) : boardEnv(env, url, ensureToken(o.roots.keeperData, id))
      if (next !== env) writeFileSync(p.envFile, next, { mode: 0o600 })
    }
    const cfg = join(p.data, 'config.json')
    if (!existsSync(cfg)) {
      writeFileSync(cfg, JSON.stringify({ homeDir: `${HOME}/home`, timeZone: o.timeZone, ...o.config }))
      chmodSync(cfg, 0o644) // the web app reads its time zone; only the keeper's group gets into the folder
      try { chownSync(cfg, e.uid, e.uid) } catch { /* as above */ }
    }
  }

  function ops(id: number): LifeOps {
    const p = pathsOf(o.roots, id)
    const e = () => entry(id)
    return {
      active: () => state(p.name)?.running === true,
      mayRun: () => mayRun(p.name),
      // a death goes on: disable removes the container by force
      stop: () => { try { stop(id) } catch (err) { console.error(`could not stop creature ${id}:`, (err as Error).message) } },
      disable: () => {
        held.add(id)
        quiet(['rm', '-f', p.name])
        updateEntry(o.roots.keeperData, id, { enabled: false, containerId: null })
      },
      enableStart: () => { held.delete(id); create(id) },
      // cloned and installed as the creature, in a container of its own that is gone when done
      freshEngine: async (dir) => {
        if (dir !== p.engine) throw new Error('the engine lives in the creature home')
        const { uid } = e(), net = netFor(id)
        ensureNetwork(net)
        // the kept bundle is the keeper's alone: the creature clones from its own copy, gone when done
        const copy = join(p.home, '.engine.bundle')
        mkdirSync(p.home, { recursive: true })
        copyFileSync(o.bundle, copy)
        try { chownSync(copy, uid, uid) } catch { /* only root can */ }
        try {
          await o.runner.runAsync([
            'run', '--rm', '--user', `${uid}:${uid}`, ...BARE, '--network', net.network, '-e', `HOME=${HOME}`, '-v', `${p.home}:${HOME}`, '-v', `${copy}:${BUNDLE_AT}:ro`, o.image,
            'sh', '-c', `${engineGit(BUNDLE_AT, `${HOME}/engine`).map((a) => `git ${a.join(' ')}`).join(' && ')} && cd ${HOME}/engine && npm ci --omit=dev --no-audit --no-fund`,
          ], { timeout: 900_000 })
        } finally {
          rmSync(copy, { force: true })
        }
      },
      // as it would do it itself, on its own network
      packages: async () => {
        const { uid } = e()
        ensureNetwork(p)
        await o.runner.runAsync(['run', '--rm', '--user', `${uid}:${uid}`, ...BARE, '--network', p.network, '-e', `HOME=${HOME}`, '-v', `${p.home}:${HOME}`, o.image,
          'sh', '-c', `cd ${HOME}/engine && npm ci --omit=dev --no-audit --no-fund`], { timeout: 900_000 })
      },
      creatureDir: (dir) => {
        mkdirSync(dir, { recursive: true })
        try { chownSync(dir, e().uid, e().uid) } catch { /* only root can */ }
      },
      lockDown: (dir) => (o.lockDown ? o.lockDown(dir) : void execFileSync('chown', ['-R', `0:${o.keeperGid}`, dir], { stdio: 'ignore', timeout: 300_000 })),
      engineReady: () => existsSync(o.bundle),
      // most live once; where one follows another, its journal has files of the same names
      forgetJournal: () => {
        const file = join(p.keeper, 'events.db')
        if (!existsSync(file)) return
        const db = new DatabaseSync(file)
        try { db.exec('PRAGMA busy_timeout = 5000'); if (db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'positions'").get()) db.exec('DELETE FROM positions') } finally { db.close() }
      },
      note: (text) => {
        const db = join(p.keeper, 'events.db')
        try { note(db, 'owner-update', text) } catch (err) { console.error('note failed:', err) }
        // made here as root, it must stay writable by the keeper's recorder through the group
        for (const f of [db, `${db}-wal`, `${db}-shm`]) { try { chmodSync(f, 0o660) } catch { /* not there */ } }
      },
    }
  }

  const bundleHash = () => createHash('sha256').update(readFileSync(o.bundle)).digest('hex').slice(0, 16)
  let making: Promise<string> | null = null
  /** The engine as it comes with the update that was brought last, which no creature can change; made once, and named by what
   *  it was made from. */
  async function makeFixed(): Promise<string> {
    const hash = bundleHash(), dir = fixedDir(hash)
    if (existsSync(join(dir, 'src', 'main.ts'))) return hash
    const tmp = join(o.roots.creaturesDir, `.engine-${hash}`)
    rmSync(tmp, { recursive: true, force: true })
    mkdirSync(tmp, { recursive: true, mode: 0o700 })
    try {
      const copy = join(tmp, 'bundle'), out = join(tmp, 'out')
      copyFileSync(o.bundle, copy)
      mkdirSync(out)
      // by an account that owns nothing else
      for (const f of [tmp, copy, out]) try { chownSync(f, NOBODY, NOBODY) } catch { /* only root can */ }
      const who = process.getuid?.() === 0 ? NOBODY : process.getuid!()
      ensureNetwork(OPEN_NET)
      await o.runner.runAsync(['run', '--rm', '--user', `${who}:${who}`, ...BARE, '--network', OPEN_NET.network, '-e', 'HOME=/tmp', '-e', 'NPM_CONFIG_PREFIX=/tmp/npm', '-w', '/tmp', '-v', `${copy}:${BUNDLE_AT}:ro`, '-v', `${out}:/out`, o.image,
        'sh', '-c', `git clone -q -b main ${BUNDLE_AT} /out/engine && rm -rf /out/engine/.git && cd /out/engine && npm ci --omit=dev --no-audit --no-fund`], { timeout: 900_000 })
      const made = join(out, 'engine')
      if (process.getuid?.() === 0) execFileSync('chown', ['-hR', '0:0', made], { stdio: 'ignore', timeout: 300_000 })
      execFileSync('chmod', ['-R', 'a+rX,go-w', made], { stdio: 'ignore', timeout: 300_000 })
      if (!existsSync(join(made, 'src', 'main.ts'))) throw new Error('the engine is not whole')
      rmSync(dir, { recursive: true, force: true })
      renameSync(made, dir)
      return hash
    } finally { rmSync(tmp, { recursive: true, force: true }) }
  }

  return {
    prepare,
    /** Runs a script where nobody lives, on the open network, with only this folder, as /out. No git: a package that comes from
     *  one would run what that says. */
    fetch: async (dir: string, script: string): Promise<void> => {
      const who = process.getuid?.() === 0 ? NOBODY : process.getuid!()
      ensureNetwork(OPEN_NET)
      await o.runner.runAsync(['run', '--rm', '--user', `${who}:${who}`, ...(o.memoryLimit ? ['--memory', '2g'] : []), ...BARE, '--network', OPEN_NET.network, '-w', '/tmp', '-v', '/dev/null:/usr/bin/git:ro', '-v', `${dir}:/out`, o.image, 'sh', '-c', script], { timeout: 900_000 })
    },
    packages: packs,
    /** The engine for whoever may not change it: made if it is not there yet, which takes a minute. */
    fixed: (): Promise<string> => (making ??= makeFixed().finally(() => { making = null })),
    /** which one that would be now; null without one to make it from */
    fixedNow: (): string | null => { try { return bundleHash() } catch { return null } },
    fixedDir,
    /** takes away those that nobody runs any more */
    dropFixed: (used: Set<string>): void => {
      if (making) return
      for (const f of existsSync(o.roots.creaturesDir) ? readdirSync(o.roots.creaturesDir) : []) {
        const hash = /^engine-([0-9a-f]{16})$/.exec(f)?.[1]
        if (hash && !used.has(hash)) rmSync(join(o.roots.creaturesDir, f), { recursive: true, force: true })
      }
    },
    ops,
    /** makes the network of containers in which nobody lives, when it is missing */
    open: (): void => ensureNetwork(OPEN_NET),
    /** the network for a container that does something for it and in which nothing of it runs, made when missing: its own, unless that has no internet */
    network: (id: number): string => { const net = netFor(id); ensureNetwork(net); return net.network },
    service: (id: number, action: 'stop' | 'start') => (action === 'stop' ? stop(id) : start(id)),
    call,
    isEnabled: (id: number) => entry(id).enabled,
    /** Whether the image has the program for a model that is not Claude. Each start makes the container anew from it, so
     *  one made from an older image gets it at the restart it needs anyway. */
    ready: async (): Promise<boolean> => {
      try { await o.runner.runAsync(['run', '--rm', ...BARE, '--network', 'none', o.image, 'test', '-x', PI_BIN], { timeout: 30_000 }); return true } catch (err) {
        // 1 is the answer of test; anything else is no answer, and nothing against it
        return (err as { status?: number }).status !== 1
      }
    },
    /** the container's init process on the host, when it runs */
    pidOf: (id: number) => { const s = state(pathsOf(o.roots, id).name); return s?.running ? s.pid : null },
    /** Every enabled creature that is not running and not held is guarded and started again, as systemd does for creature 1. */
    supervise(): void {
      for (const c of readRegistry(o.roots.keeperData)) {
        if (!c.enabled || held.has(c.id) || o.away?.(c.id)) continue
        if (state(pathsOf(o.roots, c.id).name)?.running) continue
        try { call(c.id) } catch (err) { console.error(`could not start creature ${c.id}:`, err) }
      }
    },
  }
}
export type ContainerHost = ReturnType<typeof containerHost>
