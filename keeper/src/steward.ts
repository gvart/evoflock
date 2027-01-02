import { askCounted } from './ai-help.ts'
import { keepRoom, LARGE_FROM_MB, ROOM, ROOMS } from './room.ts'
import { totalmem } from 'node:os'
import { randomBytes } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, rmSync } from 'node:fs'
import { readWants, wantsOf } from './wants.ts'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { savedZone, saveZone } from './zone.ts'
import { accountSecrets, failed, giveZone, handle, overCopy, refused, handleClaude, inhabited, mindHost, type HelperEnv, type Result, type Spent } from './helper.ts'
import { addCreature, pathsOf, readRegistry, removeCreature, updateEntry, type Roots } from './creatures.ts'
import type { ContainerHost } from './container.ts'
import type { ClaudeConnect } from './claude-auth.ts'
import { FAR_BASE, farCreatures, farEntry, mirrorOf, setFar, setFarHost } from './far.ts'
import type { Owner } from './creature-fs.ts'
import { coloursFrom, patternFrom } from './colours.ts'
import { backFrom, clearCopies, copyFrom, parseBack, parseCopy, type BackOf, type CopyOf } from './copies.ts'
import { abandonBirth, checkNewLife, isOver, keepCopy, readBirth, writable, type Handed, type Seed, type WholeMind } from './lifecycle.ts'
import { MAX_HOME, packHome, STAYS } from './home-keep.ts'
import { readLives, writeLives, type LifeEntry } from './lives.ts'
import { MAX_DAYS } from './spend.ts'
import { boardNames, chosenName, ending, endSignal } from './brain-as.ts'
import { childGenes, parseWhich } from './genes-read.ts'
import { BORN_WITH, clean, genesMark, GIVEN, marksIn, only, parseGenes, parseGenome, parseSaid, type Genome, type Needs } from './genes.ts'
import { signGenome } from './genome-sign.ts'
import { addGenome, bornFrom, broughtBy, checkGenome, draftMark, forgetInGenomes, filesBefore, getGenome, isOurs, learnAccount, listGenomes, names, readBorn, readOwed, removeGenome, writeOwed, type Checked, type OwedKin } from './genomes.ts'
import { addModel, changeModel, checkGive, checkKey, checkModelId, deleteModel, deliver, finish, forget, keyNo, known, LIST_AWAY, NO_PROGRAM, oldEngine, readSecret, Refused, relist, sleeps, waits, writeSecret } from './minds.ts'
import { BASE, brokenModels, CLAUDE, FIRST_LAB_LIMIT, assign, formatOf, givens, givenTo, isPaid, isZone, PLAN, keyOf, keyReader, labLimit, limitOf, moneyTrouble, nanoLimit, readDesk, readModels, saveDesk, saveModel, setLab, sizesOf, tempToken, unassign, type ModelEntry } from './models.ts'
import { KeyRefused, servedPictures, servedWindow } from './look.ts'
import type { Listed, Prices } from './prices.ts'
import { probe } from './model-probe.ts'
import { chatGPT, type ChatGPTOptions } from './chatgpt.ts'
import { freeModel, type FreeOptions } from './free-model.ts'
import { envSecret, envWith, envWithout } from './claude-auth.ts'
import { allowed, COPIES, haveBlob, keepBlob, readBlob } from './agent-files.ts'
import { canBePublic, filesMark, lookInto, MAX_FILE_BYTES, type BroughtFile, type Looked } from './brought.ts'
import { homeLater } from './home-files.ts'
import { centralFor, centralNames, centralSecrets, handleCentral, sweep } from './central-accounts.ts'
import { kindOf } from './connection-kinds.ts'
import { connectionSecrets, handleConnections, kindsHere, kindsOf, letAllIn, letInFar, takeBack, type Home } from './connections.ts'
import { NoAnswer, readAs, removeAs, resolveOwner, writeAs } from './creature-fs.ts'
import { OPENS_BRAIN } from './versions.ts'
import { backAsKept, lockOf, mayChange, noMind } from './lock.ts'
import { eraseLife, erasedAt, finishErasing, keepRule, readRule, RULE_DAYS, SOON_MS, SUGGEST_MS, TOLD_MS, whyOf, type TempAnswer, type TempWait } from './temporary.ts'
import { HOME_FIRST, HOME_LOOK, HOME_ROLE, HOME_WORDS, keepHome, readHome, type HomeAnswer } from './home.ts'
import { forgetOnTask, keepOnTask, MINUTES, readOnTask, type OnTask } from './on-task.ts'
import { mindDue } from './mind-keep.ts'
import { bodyNow, grow, nightOver, ordinary, readGrowth, readRules, setRules, type Growth } from './evolution.ts'
import { familyOf, type Family } from './family.ts'
import { moneyOf, setLabLimit, spentDays, type Costs, type DaysAsCounted, type LabSpent, type SpentDays } from './lab.ts'
import { makeCatchUp } from './catch-up.ts'
import { makeClaudeLab, onPlan, PLAN_MODELS, type RunClaude } from './claude-lab.ts'
import { askOnce, estimateFor, labModel, type LabModels } from './lab-ask.ts'
import { makeMixing } from './mixing.ts'
import { readMachine } from './machine.ts'
import { bringPrograms, workFiles } from './work-files.ts'
import { makeTrainings, type Trainings } from './trainings.ts'
import { makeTrials, type Trials } from './trials.ts'
import { BRAIN, readIndex, type Index } from './version-list.ts'
import { makeAccess, type Access } from './access.ts'
import { makeAsks } from './asks.ts'
import { readStore, saveStore } from './connection-store.ts'
import { makeDoors } from './door-ask.ts'
import type { Binder } from './bounds-set.ts'
import type { Stretch } from './projects.ts'
import { makeExperiments, type Experiments } from './experiments.ts'
import type { Nature } from './genes.ts'
import { endedSince } from './role-serve.ts'
import { keepRoleNames } from './role-names.ts'
import { HOUSEKEEPER, makeRoles, type RoleAnswer, type Roles } from './roles.ts'
import type { Words } from './words.ts'
import { makeMoving, samePackages, type MoveOptions } from './moving.ts'
import { makePackages, type PackCommand } from './shared-packages.ts'
import { PACKS } from './container.ts'
import { makeNightly, type Nightly } from './nightly.ts'
import type { Saved } from './house-save.ts'
import { copyBrain } from './brain-as.ts'
import { boundOf, isOff, OFF, saveBound, type Off } from './bounds.ts'
import { readPause } from './pause.ts'

const SILENT_MS = 60_000, MAX_PAUSE_MS = 5 * 60_000
const BRAIN_MS = 30 * 60_000 // a copy of a whole mind, on a slow disk
const HOUR_MS = 3_600_000, DAY_MS = 24 * HOUR_MS
const TEST_MS = 180_000 // a local model may have to load first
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
  /** the folder of the accounts set up once for all creatures */
  accounts?: string
  /** the folder of the connections */
  connections?: string
  /** the folder of the saved models, and the port on each creature network's gateway where they are reached */
  models?: { dir: string; relayPort: number
    /** what the price lists say of these models of a provider now, to whoever has this key */
    lists(provider: keyof typeof BASE, ids: string[], key: string | null): Promise<Prices>
    /** what a test of a model runs, and as whom; null when that is not there, or why there can be none now */
    test?(): { bin: string; user?: Owner; under?: string; timeoutMs?: number } | string | null
    /** other addresses for the sign-in with ChatGPT: only for tests */
    plan?: ChatGPTOptions['at']
    /** runs Claude Code for one question of the lab, in a place of its own; without it the lab can't use the Claude plan */
    claude?: RunClaude
    /** where the small free model goes, and what runs it; without it there is none on this host */
    free?: Omit<FreeOptions, 'save' | 'test'> }
  /** for how many more copies this computer has memory now, and how many of them may be awake at once */
  lab?: { room(): number; atOnce(free: boolean): number; /** how often it is looked how far a copy is; ms */ step?: number; /** how warm this computer is, in °C; null: nobody knows */ warmth?(): number | null }
  /** what is switched off for creatures, and keeps it so; without it nothing can be */
  binder?: Binder
  /** where the file of the whole house is made and unpacked; without it there is none */
  move?: MoveOptions
  /** restarts this computer a moment later; left out where that cannot be done */
  reboot?(): void
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const sums = (v: unknown, keys: string[]): boolean => isObj(v) && keys.every((k) => typeof v[k] === 'number' && v[k] >= 0)
/** What the relay has counted. Anything but a whole and prompt answer is an error: nobody may take it for nothing spent. */
async function askSpent<T>(dir: string, port: number, address: string, whole: (v: unknown) => boolean, ms = 3000): Promise<T> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}${address}`, { redirect: 'error', signal: AbortSignal.timeout(ms), headers: { authorization: `Bearer ${readDesk(dir).ask}` } })
    const v: unknown = r.ok ? await r.json() : null
    if (!whole(v)) throw new Error(`an answer that is none (${r.status})`)
    return v as T
  } catch (err) {
    console.error('what was spent could not be read:', (err as Error).message)
    throw new Refused(503, 'what was spent cannot be read at the moment; try again in a minute')
  }
}

const readSpent = (dir: string, port: number) => askSpent<Spent>(dir, port, '/spend', (v) => isObj(v) && Object.values(v).every((m) => sums(m, ['day', 'week', 'open', 'broken']) && sums((m as Spent[string]).held, ['day', 'week']) && isObj((m as Spent[string]).creatures) && Object.values((m as Spent[string]).creatures).every((c) => sums(c, ['day', 'week']))))
/** What one creature spent in a stretch of time, by the relay's count. */
const readSpentIn = async (dir: string, port: number, w: Omit<Stretch, 'id'>) => (await askSpent<{ usd: number }>(dir, port, `/spend/of?creature=${w.creature}&from=${w.from}${w.to === null ? '' : `&to=${w.to}`}`, (v) => sums(v, ['usd']))).usd

export function makeSteward(o: StewardOptions) {
  const claudes = new Map<number, ClaudeConnect>()
  const troubles = new Map<number, string>()
  /** marks of memories that were deleted for good: a birth that has begun must not bring one back. No birth outlives this process */
  const gone = new Set<string>()
  /** the minds of copies that are on their way: one that has a memory which is deleted now is not given to anybody */
  const onTheWay = new Set<WholeMind>()
  const isGone = (mark: string) => { gone.add(mark); for (const w of onTheWay) w.spoilt ||= w.marks.some(([, m]) => m === mark) }
  /** The names of all creatures but this one, now and before, and every name on the boards. */
  async function othersOf(id: number): Promise<string[]> {
    const board = join(o.roots.keeperData, 'board', 'board.db'), st = lstatSync(board, { throwIfNoEntry: false })
    const now = await Promise.all(ids().filter((n) => n !== id).map((n) => { const env = envFor(n)!; return existsSync(env.dataDir) ? chosenName(env.owner ?? resolveOwner(env.dataDir), env.dataDir) : null }))
    const lives = ids().flatMap((n) => { const k = envFor(n)?.life?.keeperData; return k === undefined ? [] : readLives(k).filter((l) => n !== id || l.diedAt !== null).map((l) => l.name) })
    return [...now, ...lives, ...(st ? await boardNames({ uid: st.uid, gid: st.gid }, board) : [])].filter((n) => n !== null)
  }
  const unbound = (id: number, from?: number | 'file', inside?: (number | null)[], may?: Off[], strange?: string) => (o.binder ? { unbound: () => o.binder!.born(id, from, inside, may, strange) } : {})
  const offNow = (id: number) => (o.binder ? { offNow: () => o.binder!.offOf(id), strangeNow: () => o.binder!.strangeOf(id) } : {})
  function envFor(id: number): HelperEnv | null {
    if (id === 1) return { ...o.one, others: () => othersOf(1), gone: () => gone, ...unbound(1), ...offNow(1) }
    const e = readRegistry(o.roots.keeperData).find((c) => c.id === id)
    if (!e) return null
    const p = pathsOf(o.roots, id)
    if (o.claude && !claudes.has(id)) claudes.set(id, o.claude(id))
    return {
      dataDir: p.data, backupDir: join(p.keeper, 'backups'), creatureHome: p.home, clock: o.clock, others: () => othersOf(id), gone: () => gone, ...offNow(id),
      owner: o.owner ? o.owner(e.uid) : { uid: e.uid, gid: e.uid },
      service: (a) => o.host.service(id, a), isEnabled: () => o.host.isEnabled(id),
      life: { keeperData: p.keeper, livesDir: p.lives, ops: o.host.ops(id), setupData: o.roots.keeperData },
      ...(o.models ? { mind: {
        dir: o.models.dir, creature: id, url: `http://${p.gateway}:${o.models.relayPort}/v1`,
        readEnv: () => readSecret(p.envFile), writeEnv: (s) => writeSecret(p.envFile, s), ready: o.host.ready,
      } } : {}),
      ...(claudes.has(id) ? { claude: claudes.get(id)! } : {}),
      ...(o.accounts ? { central: centralFor(o.accounts, id) } : {}),
      ...(o.connections ? { disconnect: () => takeBack(o.connections!, id) } : {}),
      ...unbound(id),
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

  // one creature's commands that open its brain or begin or end its life come one after the other; everything else, and
  // every other creature, goes on meanwhile
  const IN_TURN = new Set<unknown>([...OPENS_BRAIN, 'creature-new', 'creature-end', 'life-check'])
  const turns = new Map<number, Promise<unknown>>()
  function inTurn<T>(id: number, fn: () => Promise<T>): Promise<T> {
    const r = (turns.get(id) ?? Promise.resolve()).then(fn)
    turns.set(id, r.catch(() => {}))
    return r
  }
  /** Its days go by this zone. One that can't be told now keeps its own, and the others are told all the same. */
  function zoned(id: number, env: HelperEnv, zone: string): boolean {
    try { giveZone(env, zone); return true } catch (err) { console.error(`creature ${id} could not be given the time zone of the home:`, (err as Error).message); return false }
  }
  /** Another clock for the home and for everybody who lives here. */
  function setZone(zone: unknown): void {
    if (!isZone(zone)) throw new Refused(400, 'zone must be a time zone, like Europe/Berlin')
    saveZone(o.roots.keeperData, zone)
    process.env.TZ = zone
    if (o.models) saveDesk(o.models.dir, { timeZone: zone, ask: readDesk(o.models.dir).ask })
    for (const { id } of living()) { const env = envFor(id); if (env) zoned(id, env, zone) }
  }
  function run(id: number, cmd: Record<string, unknown>, env: HelperEnv): Promise<Result> {
    if (!IN_TURN.has(cmd?.do)) return handle(cmd, env)
    // whoever is new goes by the clock that was chosen for the home
    const chosen = cmd.do === 'creature-new' ? savedZone(o.roots.keeperData) : null
    if (chosen) return inTurn(id, async () => { const r = await handle(cmd, env); if (r.ok) zoned(id, env, chosen); return r })
    const brain = join(env.dataDir, 'brain.db'), turn = () => inTurn(id, () => handle(cmd, env))
    if (OPENS_BRAIN.has(cmd.do) && endSignal(brain).aborted) return Promise.resolve(failed(String(cmd.do), endSignal(brain).reason))
    // a creature can make its brain so that a copy of it takes hours: its end does not wait for that
    const ends = cmd.do === 'creature-end' || (cmd.do === 'life-check' && env.life !== undefined && isOver({ ...env, ...env.life }))
    return ends ? ending(brain, turn) : turn()
  }

  const ids = () => [1, ...readRegistry(o.roots.keeperData).map((c) => c.id)]
  const mindFor = (id: number) => { const env = envFor(id); return env?.mind ? { env, mind: mindHost(env, env.owner ?? resolveOwner(env.dataDir))! } : null }

  // whose brain did not answer: not asked again before this time, as each try costs seconds of a processor
  const silent = new Map<number, number>()
  async function asleep(id: number, env: HelperEnv): Promise<boolean> {
    if (o.clock() < (silent.get(id) ?? 0)) return false
    const r = await sleeps(env.owner ?? resolveOwner(env.dataDir), env.dataDir)
    if (r === null) silent.set(id, o.clock() + SILENT_MS)
    else silent.delete(id)
    return r === true
  }
  // whose files did not answer: tried again after a pause, each time a longer one
  const pauses = new Map<number, { until: number; ms: number }>()
  const settling = new Set<number>()
  const keeping = new Set<number>(), keepTrouble = new Map<number, string>()
  /** In its creature's turn: it may stop and start it, and must not in the middle of a restore. */
  async function settle(id: number, start: boolean): Promise<void> {
    if (settling.has(id) || o.clock() < (pauses.get(id)?.until ?? 0)) return
    settling.add(id)
    return inTurn(id, () => settleNow(id, start)).finally(() => settling.delete(id))
  }
  async function settleNow(id: number, start: boolean): Promise<void> {
    try {
      const m = mindFor(id)
      if (!m) return
      if (inhabited(m.env) === false) { if (start) forget(m.mind); return }
      const g = givenTo(m.mind.dir, id)
      if (g && (g.before || g.restart || waits(m.mind)) && m.mind.running()) m.mind.asleep = await asleep(id, m.env)
      // it may have died, or been given another one, while its brain was asked
      if (inhabited(m.env) === false) return
      if (start || waits(m.mind)) deliver(m.mind)
      finish(m.mind)
      troubles.delete(id)
      pauses.delete(id)
    } catch (err) {
      if (err instanceof NoAnswer) { const ms = Math.min((pauses.get(id)?.ms ?? 15_000) * 2, MAX_PAUSE_MS); pauses.set(id, { until: o.clock() + ms, ms }) }
      // tried again every few seconds: the same trouble is said once
      const why = err instanceof Error ? err.message : String(err)
      if (troubles.get(id) !== why) console.error(`model of creature ${id}:`, why)
      troubles.set(id, why)
    }
  }

  /** The model of a birth that has begun: it is given to the creature only near its end. */
  const bornWith = (n: number) => {
    const life = envFor(n)?.life
    const b = life ? readBirth(life.keeperData) : null
    return b?.state === 'preparing' && b.model !== undefined ? b.model : null
  }
  const usedBy = (dir: string, id: string) => ids().filter((n) => {
    if (bornWith(n) === id) return true
    const m = mindFor(n)
    if (!m || inhabited(m.env) === false) return false
    const given = givenTo(dir, n)?.model
    if (given || id !== CLAUDE) return given === id
    try { return envSecret(m.mind.readEnv()) !== null } catch (err) { console.error(`env file of creature ${n}:`, (err as Error).message); return false }
  })

  // ---- one Claude sign-in for the house. Every creature that thinks with Claude and has none of its own gets it in its env file
  const claudeFile = o.models ? join(o.models.dir, 'claude.env') : null
  type Login = NonNullable<ReturnType<typeof envSecret>>
  const same = (a: Login | null, b: Login | null) => a !== null && b !== null && a.kind === b.kind && a.secret === b.secret
  const loginIn = (id: number): Login | null => { const m = envFor(id)?.mind; return m ? envSecret(m.readEnv()) : null }
  const isCopy = (id: number) => readRegistry(o.roots.keeperData).some((c) => c.id === id && c.copy)
  /** The sign-in of the house. An empty file: the person signed out. No file: from before there was one, and the first sign-in
   *  that somebody here has becomes it. */
  function houseLogin(): Login | null {
    if (!claudeFile || !o.models) return null
    if (existsSync(claudeFile)) return envSecret(readSecret(claudeFile))
    if (!existsSync(o.models.dir)) return null
    for (const id of ids()) {
      const env = envFor(id)
      if (!env || inhabited(env) !== true || isCopy(id)) continue
      const had = loginIn(id)
      if (had) { writeSecret(claudeFile, envWith('', had.kind, had.secret)); return had }
    }
    return null
  }
  const claudeLab = o.models?.claude && makeClaudeLab({ file: join(o.roots.keeperData, 'lab-plan.json'), clock: o.clock, login: houseLogin, run: o.models.claude, zone: () => { const z = readDesk(o.models!.dir).timeZone; return isZone(z) ? z : 'UTC' } })
  /** Those who think with Claude and are not signed in get the sign-in of the house, and wake with it. */
  function shareClaude(): void {
    const login = houseLogin()
    if (!login || !o.models) return
    for (const id of ids()) try {
      const env = envFor(id)
      if (!env?.claude || inhabited(env) !== true || isCopy(id) || givenTo(o.models.dir, id) || loginIn(id) || (env.life && readBirth(env.life.keeperData)?.state === 'preparing') || (env.life && isOver({ ...env, ...env.life }))) continue
      env.claude.take(login)
      if (existsSync(join(env.dataDir, 'control', 'pause'))) continue
      // its last wake may have failed for want of it, and it would sleep on
      void run(id, { do: 'wake-now' }, env).then((r) => { if (!r.ok) console.error(`creature ${id} was signed in and not woken:`, r.error) })
    } catch (err) { console.error(`the Claude sign-in of creature ${id}:`, (err as Error).message) }
  }
  /** A sign-in or a sign-out of one counts for all who use the same. */
  async function claudeOf(rest: Record<string, unknown>, id: number, env: HelperEnv): Promise<Result> {
    const file = claudeFile && existsSync(o.models!.dir) ? claudeFile : null, before = file ? houseLogin() : null, mine = file ? loginIn(id) : null
    const r = await handleClaude(rest, env)
    if (!file || !r.ok) return r
    const others = () => ids().filter((n) => n !== id && same(loginIn(n), before))
    if ((rest.do === 'claude-use' || rest.do === 'claude-code') && r.claude?.state === 'connected') {
      const now = loginIn(id)
      if (!now) return r
      const had = others()
      writeSecret(file, envWith('', now.kind, now.secret))
      if (!same(now, before)) for (const n of had) try { envFor(n)?.claude?.take(now) } catch (err) { console.error(`the Claude sign-in of creature ${n}:`, (err as Error).message) }
      shareClaude()
    }
    if (rest.do === 'claude-disconnect' && before && (mine === null || same(mine, before))) {
      const had = others()
      // first the file: nobody gets it again
      writeSecret(file, '')
      for (const n of had) envFor(n)?.claude?.disconnect()
    }
    return r
  }
  /** Brings a changed model to the creatures that have it. */
  function tellUsers(dir: string, id: string, done: string): void {
    const missed = usedBy(dir, id).filter((n) => { try { deliver(mindFor(n)!.mind); return false } catch (err) { console.error(`model of creature ${n}:`, (err as Error).message); return true } })
    if (missed.length) throw new Refused(500, `the model was ${done}, but creature ${missed.join(', ')} could not be told; do it again`)
  }

  /** The key to read a provider's price list with: the one entered now, else the saved one. Only OpenRouter's needs one. */
  const listKey = (dir: string, provider: unknown, id: unknown, set: Record<string, unknown> = {}): string | null =>
    provider !== 'openrouter' ? null : set.key !== undefined ? checkKey(set.key) : typeof id === 'string' ? keyReader(dir)(id, BASE.openrouter) : null
  /** What the lists say of these models; null when that cannot be read. Throws a Refused when it is the key. */
  async function lookUp(provider: unknown, ids: unknown[], key: string | null, quiet = false): Promise<Prices | null> {
    // the price list is only for whoever pays by use; the rest it knows is as true for a plan
    if (provider === PLAN) return (await o.models!.lists('openai', ids.filter((x) => typeof x === 'string'), null).catch(() => [])).map((l) => ({ ...l, price: null }))
    if (!isPaid(provider)) return []
    try { return await o.models!.lists(provider, ids.filter((x) => typeof x === 'string'), key) } catch (err) { if (err instanceof KeyRefused) throw new Refused(400, keyNo(provider)); if (!quiet) console.error(`the price list of ${provider} could not be read:`, (err as Error).message); return null }
  }

  const nano = (dollars: number) => Math.round(dollars * 1e9)
  /** Why there is no money for a wake of this creature now; null when there is, or when its model has no limit in money. */
  async function noMoney(dir: string, id: number): Promise<string | null> {
    const g = givenTo(dir, id)
    if (!g && isCopy(id) && claudeLab?.copy(id)) return claudeLab.mayWake()
    const m = g && readModels(dir).find((x) => x.id === g.model)
    if (g && brokenModels(dir).some((x) => x.id === g.model)) return 'The settings of its model cannot be read. Give it another one first.'
    if (!g || !m?.money) return null
    const trouble = moneyTrouble(m)
    if (trouble) return trouble
    const share = limitOf(m, g) as { day: number | null; week: number | null }
    const small = (of: { day: number | null; week: number | null }) => (['day', 'week'] as const).some((k) => of[k] !== null && nanoLimit(of[k]!) < sizesOf(m).opening)
    if (small(m.money)) return 'The limit of its model is too low to begin. Raise it.'
    if (small(share)) return 'Its own limit is too low to begin. Raise it.'
    const all = (await readSpent(dir, o.models!.relayPort))[m.id] ?? { day: 0, week: 0, held: { day: 0, week: 0 }, open: 0, creatures: {} as Record<string, never> }
    const own = all.creatures[id] ?? { day: 0, week: 0 }
    const { opening } = sizesOf(m)
    for (const [k, word] of [['week', 'for this week'], ['day', 'for today']] as const) {
      // an open call may cost far less than was set aside for it: it is no reason to say that the money is gone
      const left = [nanoLimit(m.money[k]) - nano(all[k]) - nano(all.held[k]) + nano(all.open), ...(share[k] === null ? [] : [nanoLimit(share[k]) - nano(own[k])])]
      if (Math.min(...left) < opening) return `The money ${word} is used up.`
    }
    if (g.lab) { const l = await spentByLab(); if (nanoLimit(labLimit(dir)) - nano(l.day) + nano(l.open) < opening) return 'The lab has used its money for today.' }
    return null
  }

  let testing = false
  /** Runs a model once and keeps what came of it, unless it is another model by then. */
  async function testModel(dir: string, id: unknown): Promise<ModelEntry> {
    const m = known(dir, id, 'tested')
    if (testing) throw new Refused(409, 'another test is running; one model is tested at a time')
    const how = o.models!.test?.()
    if (!how) throw new Refused(409, NO_PROGRAM)
    if (typeof how === 'string') throw new Refused(500, how)
    testing = true
    try {
      const what = (e: ModelEntry) => JSON.stringify([e.modelId, e.baseUrl, keyOf(dir, e.id)])
      if (m.provider === PLAN) await plan!.hold()
      const before = what(m)
      const { token, end } = tempToken(dir, m.id)
      let test: NonNullable<ModelEntry['test']>
      try { test = await probe(m, { timeoutMs: TEST_MS, ...how, relayUrl: `http://127.0.0.1:${o.models!.relayPort}/v1`, token }) } finally { end() }
      const window = m.provider === 'local' && !m.money && test.answered && (m.contextWindow === null || m.measured) ? await servedWindow(m.baseUrl!, m.modelId, keyReader(dir)(m.id, m.baseUrl!)) : null
      const pictures = m.provider === 'local' && test.answered ? await servedPictures(m.baseUrl!, m.modelId, keyReader(dir)(m.id, m.baseUrl!)) : null
      const lists = await lookUp(m.provider, [m.modelId, m.deepId], listKey(dir, m.provider, m.id)).catch(() => null)
      // as it is now: it may have a new name, or a window that someone entered meanwhile
      const now = readModels(dir).find((x) => x.id === m.id)
      if (!now) throw new Refused(404, 'this model was removed while it was tested')
      if (what(now) !== before) throw new Refused(409, 'this model was changed while it was tested; test it again')
      const found = window !== null && !now.money && (now.contextWindow === null || now.measured)
      const next: ModelEntry = { ...relist(now, lists ?? []), test, ...(pictures === null ? {} : { pictures }), ...(found ? { contextWindow: window, measured: true } : {}) }
      saveModel(dir, next)
      if (found || next.thinks !== now.thinks) tellUsers(dir, m.id, 'tested')
      return next
    } finally { testing = false }
  }

  const free = o.models?.free ? freeModel({
    ...o.models.free,
    save: (x, at) => addModel(o.models!.dir, { name: x.name, provider: 'local', modelId: x.modelId, ...at }).id,
    test: (id) => testModel(o.models!.dir, id),
  }) : null
  const plan = o.models ? chatGPT({ dir: o.models.dir, clock: Date.now, ...(o.models.plan ? { at: o.models.plan } : {}) }) : null
  const zone = (dir: string) => { try { return { timeZone: readDesk(dir).timeZone } } catch { return {} } }
  /** A creature on a paired computer that thinks with a model of the house (far.ts). The first four are asked in the
   *  house, the last on the paired computer, by its house alone. */
  function handleFar(dir: string, c: Record<string, unknown>, creature: number): Result {
    try {
      const rid = () => { if (typeof c.far !== 'number' || !Number.isSafeInteger(c.far) || c.far < FAR_BASE) throw new Refused(400, 'far must be a creature of a paired computer'); return c.far }
      const want = () => {
        if (c.model === CLAUDE) throw new Refused(400, 'Claude is connected on the computer where a creature lives')
        const w = checkGive(dir, c.model, c.limit), m = readModels(dir).find((x) => x.id === w.model)!
        if (m.far) throw new Refused(400, 'this model is of another house')
        return { w, answer: { entry: farEntry(m), ...(w.limit.kind === 'time' ? { limit: w.limit } : {}) } }
      }
      switch (c.do) {
        case 'far-entry': return { ok: true, far: want().answer }
        case 'far-give': {
          const id = rid()
          if (typeof c.host !== 'string' || !/^h\d{1,6}$/.test(c.host)) throw new Refused(400, 'host must be a paired computer')
          const { w, answer } = want()
          const { token } = assign(dir, id, w.model, w.limit)
          setFarHost(dir, id, c.host)
          return { ok: true, far: { ...answer, token } }
        }
        case 'far-take': unassign(dir, rid()); return { ok: true }
        // its life is over, or another began in its place: nothing it had here is left
        case 'far-gone': { const id = rid(); unassign(dir, id); if (o.connections) takeBack(o.connections, id); setFarHost(dir, id, null); return { ok: true } }
        case 'far-get': {
          const g = givenTo(dir, rid()), m = g && readModels(dir).find((x) => x.id === g.model)
          return { ok: true, far: { mind: g && m ? { model: { id: m.id, name: m.name }, limit: limitOf(m, g), waiting: false, before: null } : null } }
        }
        case 'far-forget': {
          if (typeof c.host !== 'string') throw new Refused(400, 'host must be a paired computer')
          for (const id of farCreatures(dir, c.host)) { unassign(dir, id); if (o.connections) takeBack(o.connections, id); setFarHost(dir, id, null) }
          return { ok: true }
        }
        case 'far-set': {
          if (c.entry !== undefined) { let m: ModelEntry; try { m = mirrorOf(c.entry) } catch (err) { throw new Refused(400, (err as Error).message) }; saveModel(dir, m) }
          if (c.token !== undefined) {
            if (creature < 1 || creature > 9999) throw new Refused(400, 'creature must be a creature of this computer')
            if (c.token !== null && (typeof c.token !== 'string' || !/^[0-9a-f]{64}$/.test(c.token))) throw new Refused(400, 'that is not a token')
            setFar(dir, creature, { mind: c.token })
          }
          if (c.connections !== undefined) {
            if (typeof c.connections !== 'boolean') throw new Refused(400, 'connections must be true or false')
            if (!o.connections) throw new Refused(409, 'connections are not kept on this host')
            const p = living().find((y) => y.id === creature)
            if (c.connections && (!p || p.over)) throw new Refused(409, 'nobody lives here')
            const mark = c.connections ? letInFar(o.connections, p!) : undefined
            setFar(dir, creature, { connections: c.connections })
            return { ok: true, ...(mark ? { far: { mark } } : {}) }
          }
          return { ok: true }
        }
        default: return { ok: false, error: `unknown command: ${String(c.do)}` }
      }
    } catch (err) { return failed(String(c.do), err) }
  }
  function sharedView(dir: string): { /** with which Claude the lab can ask, by the plan */ lab?: { id: string; name: string }[]; shared?: true; own?: number[] } {
    try {
      const login = houseLogin()
      return login ? { ...(claudeLab && login.kind === 'subscription' ? { lab: PLAN_MODELS.map(({ id, name }) => ({ id, name })) } : {}), shared: true, own: usedBy(dir, CLAUDE).filter((n) => { const l = loginIn(n); return l !== null && !same(l, login) }) } : {}
    } catch (err) { console.error('the Claude sign-in of the house:', (err as Error).message); return {} }
  }
  /** The models every creature here can be given. A key goes in; what comes out holds none. */
  async function handleModels(dir: string, c: Record<string, unknown>): Promise<Result> {
    try {
      const extra = Object.keys(c).filter((k) => !['do', 'id', 'set', ...(c.do === 'model-prices' ? ['provider', 'modelId', 'key'] : []), ...(c.do === 'model-plan-login' ? ['port'] : c.do === 'model-plan-finish' ? ['address'] : [])].includes(k))
      if (extra.length) throw new Refused(400, `unexpected fields: ${extra.join(', ')}`)
      switch (c.do) {
        case 'model-list': return { ok: true, ...zone(dir), ...(free ? { free: free.view() } : {}), models: [CLAUDE_ENTRY, ...readModels(dir), ...brokenModels(dir).map((m) => ({ ...m, broken: true as const }))].map((m) => ({ ...m, usedBy: usedBy(dir, m.id), ...(free?.entry === m.id ? { free: true as const } : {}), ...(m.id === CLAUDE ? sharedView(dir) : {}),
          ...(m.money ? { given: givens(dir).filter(([, g]) => g.model === m.id).map(([creature, { limit, lifeEnds }]) => ({ creature, limit, lifeEnds })) } : {}) })) }
        case 'model-add': {
          const s = isObj(c.set) ? c.set : {}
          return { ok: true, model: addModel(dir, c.set, await lookUp(s.provider, [s.modelId, s.deepId], listKey(dir, s.provider, null, s))) }
        }
        case 'model-change': {
          const s = isObj(c.set) ? c.set : {}
          const old = readModels(dir).find((m) => m.id === c.id)
          // the limit of a birth was chosen for the model as it was
          if (old && 'money' in s && (s.money === null) !== !old.money && ids().some((n) => bornWith(n) === c.id)) throw new Refused(409, 'a creature is being woken with this model; try again when it lives')
          if (old && !old.money && isObj(s.money) && usedBy(dir, old.id).some((n) => bornWith(n) !== old.id && !mindFor(n)!.mind.knowsMoney(formatOf(old)))) throw new Refused(409, oldEngine(formatOf(old)))
          let no: unknown = null
          const found = 'modelId' in s || 'deepId' in s || isObj(s.money) || ('contextWindow' in s && old?.money) ? await lookUp(old?.provider, [s.modelId ?? old?.modelId, s.deepId ?? old?.deepId], listKey(dir, old?.provider, c.id, s)).catch((err) => {
            // what needs no list is changed all the same, unless it is the new key that is refused
            if (s.key !== undefined) throw err
            no = err
            return null
          }) : []
          let model: ModelEntry, told: boolean
          try { ({ model, told } = changeModel(dir, c.id, c.set, found)) } catch (err) { throw no && (err as Error).message === LIST_AWAY ? no : err }
          if (told) tellUsers(dir, model.id, 'changed')
          return { ok: true, model }
        }
        case 'model-test': return { ok: true, model: await testModel(dir, c.id) }
        case 'model-prices': {
          if (!isPaid(c.provider)) throw new Refused(400, 'there is no price list for this provider')
          const id = checkModelId(c.modelId)
          const found = await lookUp(c.provider, [id], listKey(dir, c.provider, c.id, c))
          if (!found) throw new Refused(503, LIST_AWAY)
          return { ok: true, listed: { ...(found[0] ?? { id, contextWindow: null, price: null, missing: true as const }), ...(found.open ? { open: true as const } : {}) } }
        }
        case 'model-spend': return { ok: true, spend: await readSpent(dir, o.models!.relayPort) }
        case 'model-remove':
          if (ids().some((n) => bornWith(n) === c.id)) throw new Refused(409, 'this model is in use: a creature is being woken with it')
          deleteModel(dir, c.id)
          if (free && free.entry === c.id) await free.remove()
          return { ok: true }
        case 'model-free': case 'model-free-start': case 'model-free-stop':
          if (!free) throw new Refused(409, 'no free model can be put on this computer')
          if (c.do === 'model-free-start') free.begin(c.id)
          if (c.do === 'model-free-stop') {
            // once it is in the list it goes the way every model goes
            if (free.entry) throw new Refused(409, 'it is in the list already; delete it there')
            await free.remove()
          }
          return { ok: true, free: free.view() }
        case 'model-plan': return { ok: true, plan: plan!.view() }
        case 'model-plan-login': { const url = plan!.begin(c.port); return { ok: true, url, plan: plan!.view() } }
        case 'model-plan-finish': return { ok: true, plan: await plan!.finish(c.address) }
        case 'model-plan-out': plan!.out(); return { ok: true, plan: plan!.view() }
        case 'model-plan-models': return { ok: true, offers: await plan!.models(keyReader(dir)) }
        default: throw new Refused(400, 'unknown command')
      }
    } catch (err) {
      if (err instanceof Refused) return { ok: false, error: err.message, status: err.status }
      console.error('models:', (err as Error).message)
      return { ok: false, error: 'the models could not be read or saved', status: 500 }
    }
  }

  /** A model that is not Claude, which needs the program for it. */
  const other = (model: unknown) => typeof model === 'string' && model !== CLAUDE
  const asked = async (model: unknown, limit: unknown, env: HelperEnv): Promise<HelperEnv> => {
    if (!env.mind || !other(model)) return env
    // refused in any case: handle says why, and nobody waits for the image
    try { checkGive(env.mind.dir, model, limit) } catch { return env }
    return { ...env, mind: { ...env.mind, has: await env.mind.ready() } }
  }

  const nowLiving = (env: HelperEnv) => (env.life ? readLives(env.life.keeperData).find((l) => l.diedAt === null) : undefined)
  /** Which of its lives this is; null when that cannot be read. */
  const lifeOf = (env: HelperEnv): number | null => (env.life ? nowLiving(env)?.lifeId ?? null : 0)
  /** Every creature that lives here, or may: a record that cannot be read is no reason to pass over one. */
  const living = (): Home[] => ids().flatMap((id) => {
    const env = envFor(id)
    if (!env || inhabited(env) === false) return []
    return [{ id, life: lifeOf(env), over: env.life !== undefined && isOver({ ...env, ...env.life }), home: env.creatureHome, owner: env.owner ?? resolveOwner(env.dataDir), data: env.dataDir, relay: env.mind?.url.replace(/\/v1$/, '') ?? null }]
  })
  /** The accounts of one creature, with a word on those from the list. */
  async function handleOwn(dir: string, c: Record<string, unknown>, id: number, env: HelperEnv): Promise<Result> {
    let central = (_: { service: string; username: string }) => false
    // without the list this goes on as if there were none. No account is typed in under a name of the list; the rest is about those it was given
    try { central = c.do === 'accounts-add' ? centralNames(dir) : centralNames(dir, { id, life: lifeOf(env) }) } catch (err) { console.error('accounts:', (err as Error).message) }
    const a = (c.do === 'accounts-add' ? c.account : c) as Parameters<typeof central>[0] | undefined
    if (c.do !== 'accounts-get' && isObj(a) && central(a)) return { ok: false, status: 409, error: c.do === 'accounts-add' ? 'this account is in the list for all creatures; give or change it there' : 'an account of this name was given to it from the list for all creatures; take that one back there first' }
    const r = await run(id, c, env)
    return r.accounts ? { ...r, accounts: r.accounts.map((x) => (x.by !== 'self' && central(x) ? { ...x, central: true as const } : x)) } : r
  }

  // ---- roles, and what waits for a yes
  const alive = (id: number): HelperEnv => {
    const env = envFor(id)
    if (!env || inhabited(env) !== true || (env.life && isOver({ ...env, ...env.life }))) throw new Refused(409, 'nobody lives there')
    return env
  }
  async function restNow(id: number, now = false): Promise<void> {
    const env = alive(id)
    if (!existsSync(join(env.creatureHome, 'engine', 'src', now ? 'rest-now.ts' : 'roles.ts'))) throw new Refused(409, 'its engine is from before it could be sent to rest; update it first')
    // with the time: one that comes to nothing must not end a later wake
    writeAs(env.owner ?? resolveOwner(env.dataDir), env.dataDir, join(env.dataDir, 'control', 'rest-now'), JSON.stringify({ at: o.clock(), ...(now ? { now } : {}) }))
  }
  function noteTo(id: number, text: string): void { try { envFor(id)?.life?.ops.note(text) } catch (err) { console.error('note failed:', err) } }
  let kept: Roles | null = null, keptAccess: Access | null = null
  const lifeAt = (id: number) => { const env = envFor(id), l = env && !inExperiment(id) && nowLiving(env); return l && !isOver({ ...env, ...env.life! }) ? { life: l.lifeId, alone: l.mode === 'alone' } : null }
  /** Who may reach what. What it says about connections is written where the relay reads it, at every change. */
  const access = (): Access => (keptAccess ??= makeAccess(join(o.roots.keeperData, 'access.json'), { now: o.clock, ids, life: lifeAt, groups: () => (anyRoles() ? roles().groupsNow() : []), leads: (id) => roles().leads(id), changed: tellRelay }))
  const anyAccess = () => keptAccess !== null || existsSync(join(o.roots.keeperData, 'access.json'))
  function tellRelay(): void { if (o.connections) saveStore(o.connections, { ...readStore(o.connections), access: access().forRelay() }) }
  /** Opened when first asked for. */
  const roles = (): Roles => (kept ??= makeRoles(join(o.roots.keeperData, 'roles.db'), {
    now: o.clock, ids,
    life: lifeAt,
    named: (l) => keepRoleNames(o.roots.keeperData, l),
    words: (by) => (homeNow()?.creature === by ? HOME_WORDS : null),
    policy: { holds: (by) => access().holds(by), tool: (by, tool, target) => access().tool(by, tool, target), reaches: (by, target) => access().reaches(by, target), madeBy: (by, target) => access().madeBy(by, target), own: (by, model) => access().own(by, model), granted: (by, tool, targets) => access().granted(by, tool, targets) },
    ended: (id, since) => endedSince(join(envFor(id)!.dataDir, 'brain.db'), since),
    coming: (id) => { const life = envFor(id)?.life, b = life ? readBirth(life.keeperData) : null; return b?.state === 'preparing' ? b.lifeId : null },
    paused: (id) => lstatSync(join(envFor(id)!.dataDir, 'control', 'pause'), { throwIfNoEntry: false }) !== undefined,
    run: (c, id) => handleOne({ ...c, creature: id }),
    restart: (id) => inTurn(id, async () => {
      const env = alive(id), m = mindFor(id)
      if (!m || !env.isEnabled()) throw new Refused(409, 'it cannot be started again from here')
      m.mind.restart()
    }),
    rest: (id) => restNow(id),
    stop: (id) => restNow(id, true),
    versions: (id) => Object.entries(readIndex(envFor(id)!.backupDir).versions).filter(([, v]) => v.gone === undefined).sort(([, a], [, b]) => b.at - a.at)
      .map(([v, e]) => ({ id: v, name: e.name ?? new Date(e.at).toISOString().slice(0, 16).replace('T', ' '), at: e.at })),
    born: async (b) => {
      thinks(b.model)
      const r = await handleOne({ do: 'creature-new', runtime: 'container', mode: 'with', lifespanDays: b.days, firstMessage: b.words, ...(b.model === undefined ? {} : { model: b.model, limit: b.limit }) })
      if (!r.ok) throw new Refused(r.status ?? 409, r.error ?? 'it could not be woken')
      return { creature: r.creatureId!, life: r.lifeId! }
    },
    breed: async (b) => {
      thinks(b.model)
      const m = await mixing.handle({ do: 'mix-start', a: { creature: b.a }, b: { creature: b.b } }), mix = (m.mix as { id?: string } | undefined)?.id
      if (!m.ok || !mix) throw new Refused(m.status ?? 409, m.error ?? 'the two could not be mixed')
      try {
        const r = await handleOne({ do: 'creature-new', runtime: 'container', mode: 'with', lifespanDays: b.days, firstMessage: b.words, from: { mix }, ...(b.model === undefined ? {} : { model: b.model, limit: b.limit }) })
        if (!r.ok) throw new Refused(r.status ?? 409, r.error ?? 'it could not be woken')
        return { creature: r.creatureId!, life: r.lifeId! }
      } finally { await mixing.handle({ do: 'mix-drop', id: mix }) }
    },
    copy: async (of) => {
      const r = await handleOne({ do: 'creature-new', runtime: 'container', mode: 'with', lifespanDays: null, from: { whole: true, creature: of } })
      if (!r.ok) throw new Refused(r.status ?? 409, r.error ?? 'it could not be copied')
      return { creature: r.creatureId!, life: r.lifeId! }
    },
    end: async (id) => {
      const r = await handleOne({ do: 'creature-end', confirmName: '', sure: true, creature: id })
      if (!r.ok) throw new Refused(r.status ?? 409, r.error ?? 'its life could not be ended')
    },
    made: (by, who) => access().noteMade(by, who),
    ...(o.reboot ? { reboot: o.reboot } : {}),
    secrets: (id) => {
      const env = envFor(id)
      return [...(env ? accountSecrets(env) : []), ...(o.connections ? connectionSecrets(o.connections) : [])]
    },
    note: noteTo,
  }))
  const anyRoles = () => kept !== null || existsSync(join(o.roots.keeperData, 'roles.db'))
  const asks = makeAsks(o.connections && o.models ? { port: o.models.relayPort, models: o.models.dir } : null, roles, access)
  const doors = makeDoors(o.connections && o.models ? { port: o.models.relayPort, models: o.models.dir } : null)

  /** A role for a helper that is made for it: born in a container of its own, with the first words of its person. */
  async function newHelper(set: unknown, birth: unknown): Promise<RoleAnswer> {
    if (!isObj(set) || !isObj(birth) || Object.keys(birth).some((k) => !['lifespanDays', 'model', 'limit'].includes(k))) throw new Refused(400, 'to make a helper, birth may have lifespanDays, model and limit')
    roles().check(set)
    const name = typeof set.name === 'string' ? set.name : HOUSEKEEPER.name
    const r = await handleOne({ do: 'creature-new', runtime: 'container', mode: 'with', lifespanDays: birth.lifespanDays ?? null, ...(birth.model === undefined ? {} : { model: birth.model, limit: birth.limit }),
      firstMessage: `You were made to help here, and your role is called ${JSON.stringify(name)}. Keep a name for yourself with choose_name; that one is a good one. When you wake you are told whom you look after and what you may do for them. In between, your time is yours.` })
    if (!r.ok) throw new Refused(r.status ?? 409, r.error ?? 'it could not be woken')
    return { ...roles().add(set, { creature: r.creatureId!, life: r.lifeId! }) }
  }
  async function handleRoles(c: Record<string, unknown>): Promise<Result> {
    try {
      if (String(c.do).startsWith('ask-')) return { ok: true, ask: await asks.handle(c) }
      if (c.do === 'role-add' && isObj(c.set) && c.set.who === 'new') { const { who: _, ...set } = c.set; return { ok: true, role: await newHelper(set, c.birth ?? {}) } }
      if (String(c.do).startsWith('access-')) return { ok: true, access: await access().handle(c) }
      const role = await roles().handle(c)
      // who is in a group counts for the policies given to it
      if (String(c.do).startsWith('group-') && anyAccess()) try { tellRelay() } catch (err) { console.error('access:', (err as Error).message) }
      return { ok: true, role }
    } catch (err) { return failed(String(c.do), err) }
  }
  // ---- projects: the board service keeps them; what they cost and who has to stop is asked here
  async function handleProjects(c: Record<string, unknown>, id: number): Promise<Result> {
    try {
      if (c.do === 'project-spent') {
        const whole = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
        const of = c.of
        if (!Array.isArray(of) || of.length > 500 || !of.every((w) => isObj(w) && whole(w.id) && whole(w.creature) && whole(w.from) && (w.to === null || whole(w.to)))) throw new Refused(400, 'of must be a list of stretches of work')
        const dir = o.models?.dir
        // without a model that has a price there is nothing to ask the relay for
        const any = dir !== undefined && readModels(dir).some((m) => m.money)
        const priced = (n: number) => { const g = dir === undefined ? null : givenTo(dir, n); return !!g && readModels(dir!).some((m) => m.id === g.model && m.money) }
        return { ok: true, workCosts: await Promise.all((of as Stretch[]).map(async (w) => {
          const usd = any ? await readSpentIn(dir, o.models!.relayPort, w) : 0
          return { id: w.id, usd, counted: usd > 0 || priced(w.creature) }
        })) }
      }
      if (c.do === 'project-delivery') {
        // only this one knows the word the relay takes it by
        if (!o.models || !isObj(c.set)) throw new Refused(400, 'set must say what the teams may send out')
        let r: Response
        const { relayPort, dir } = o.models, put = () => fetch(`http://127.0.0.1:${relayPort}/delivery`, { method: 'PUT', redirect: 'error', signal: AbortSignal.timeout(3000), headers: { authorization: `Bearer ${readDesk(dir).ask}`, 'content-type': 'application/json' }, body: JSON.stringify(c.set) })
        // the connection kept from before is dead once the relay started anew: the second try opens one
        try { r = await put().catch(put) } catch { throw new Refused(503, 'the relay cannot be reached right now') }
        await r.body?.cancel()
        if (!r.ok) throw new Refused(502, `the relay did not take it (${r.status})`)
        return { ok: true }
      }
      if (c.do === 'project-rest') {
        await restNow(id)
        if (typeof c.why === 'string') noteTo(id, c.why.slice(0, 300))
        return { ok: true }
      }
      throw new Refused(400, 'unknown command')
    } catch (err) { return failed(String(c.do), err) }
  }
  // ---- the files that travel with an agent
  /** Passwords and keys that this house knows: a file with one of them never goes along. */
  function knownSecrets(): string[] {
    const from = (what: string, read: () => string[]) => { try { return read() } catch (err) { console.error(`${what} could not be read:`, (err as Error).message); throw new Refused(500, 'the files could not be checked for your passwords, so none of them can go along now') } }
    return [...(o.accounts ? from('the accounts', () => centralSecrets(o.accounts!)) : []), ...(o.connections ? from('the connections', () => connectionSecrets(o.connections!)) : []), ...from('the sign-in', () => { const l = houseLogin(); return l ? [l.secret] : [] })]
  }
  /** What one brings along, each file looked into. What does not lie here yet is brought from the home of whoever wrote the draft. */
  async function lookAlong(id: unknown): Promise<{ files: Looked[]; stranger: string | null }> {
    const dir = o.roots.keeperData, { files, stranger, writers } = broughtBy(dir, id)
    if (!files.length) return { files: [], stranger }
    for (const w of writers) {
      const lack = files.filter((f) => !haveBlob(dir, f)), env = lack.length && ids().includes(w) ? envFor(w) : null
      if (!env) continue
      const r = await homeLater(env.owner ?? resolveOwner(env.dataDir), { op: 'blobs', home: env.creatureHome, folder: COPIES, names: [...new Set(lack.map((f) => f.sha256))], maxBytes: MAX_FILE_BYTES }).catch((err: Error) => { console.error('the files of a draft could not be read:', err.message); return null })
      if (!Buffer.isBuffer(r)) continue
      const nl = r.indexOf(10), got = JSON.parse(r.toString('utf8', 0, nl)) as { files: { path: string; size: number }[] }
      let at = nl + 1
      for (const g of got.files) { const f = lack.find((x) => x.sha256 === g.path); if (f) keepBlob(dir, f, r.subarray(at, at + g.size)); at += g.size }
    }
    const secrets = knownSecrets()
    return { stranger, files: files.map((f): Looked => { const b = readBlob(dir, f); return b ? lookInto(f, b, secrets) : { ...f, sort: 'other', odd: [], never: 'gone' } }) }
  }
  /** What of it a person allowed. */
  async function takeAlong(id: string, yes: unknown) {
    const { files, stranger } = await lookAlong(id), brings = allowed(files, yes, o.roots.keeperData)
    if (stranger && brings.length) {
      if ((yes as { trust?: unknown }).trust !== true) throw new Refused(409, `these files are from ${stranger}, so they come along only when you say that you trust them (trust)`)
      if (!o.binder) throw new Refused(409, 'nothing here can keep the programs of somebody else from the internet, so they can’t come along; wake it without its files')
    }
    return { brings, ...(stranger && brings.length ? { strange: stranger } : {}) }
  }
  // ---- genes
  /** The genes for a birth, from a file that was brought or from a creature here: as it is now, a version, or a life that is over. */
  async function seedFrom(v: unknown): Promise<Seed> {
    const { with: chosen, ...from } = isObj(v) ? v : {}
    const genes = chosen === undefined ? BORN_WITH : parseGenes(chosen)
    if (from.trial !== undefined) {
      if (chosen !== undefined || Object.keys(from).some((k) => k !== 'trial' && k !== 'child')) throw new Refused(400, 'a child of a breeding is named by trial and child, and nothing else')
      return trials().seed(from.trial, from.child)
    }
    if (from.mix !== undefined) {
      if (chosen !== undefined || Object.keys(from).length > 1) throw new Refused(400, 'a mix says by itself what goes along')
      return mixing.seed(from.mix)
    }
    if (typeof from.genome === 'string' && Object.keys(from).every((k) => k === 'genome' || k === 'files')) {
      const { brings, strange } = from.files === undefined ? { brings: [], strange: undefined } : await takeAlong(from.genome, from.files)
      const g = getGenome(o.roots.keeperData, from.genome)
      const mine = only(g, chosen === undefined ? [...BORN_WITH, 'memories'] : genes)
      const wants = wantsOf(g.needs)
      return { genes: mine, parents: [{ creature: null, lifeId: null, name: g.name, version: null, had: marksIn(mine) }], generation: g.generation + 1, ...(wants ? { wants } : {}), ...(brings.length ? { brings } : {}), ...(strange ? { strange } : {}) }
    }
    if (typeof from.creature !== 'number' || Object.keys(from).some((k) => !['creature', 'version', 'life'].includes(k))) throw new Refused(400, 'from must name a genome, or a creature and maybe its version or life')
    const { creature } = from, env = envFor(creature), which = parseWhich(from)
    if (!env) throw new Refused(404, 'no such creature')
    const r = await inTurn(creature, () => childGenes(env, env.owner ?? resolveOwner(env.dataDir), which, genes))
    return { genes: r.genes, parents: [{ creature, lifeId: r.life?.lifeId ?? null, name: r.name, version: which.version ?? null, had: marksIn(r.genes) }], generation: (r.life?.generation ?? 1) + 1, takesAfter: genes.includes('look') ? [0] : [] }
  }
  const inColour = (s: Seed): Seed => {
    const from = s.takesAfter ? s.parents.filter((_, i) => s.takesAfter!.includes(i)) : s.parents, lifeOf = (creature: number, lifeId: number) => {
      const data = envFor(creature)?.life?.keeperData
      return data === undefined ? undefined : readLives(data).find((l) => l.lifeId === lifeId)
    }
    const colours = coloursFrom(from, lifeOf), pattern = patternFrom(from, lifeOf)
    return colours || pattern ? { ...s, ...(colours ? { colours } : {}), ...(pattern ? { pattern } : {}) } : s
  }
  /** Somebody who is born with the whole mind of another. They live where copies live, one after the other. */
  const taken = new Set<number>()
  async function newCopy(of: (CopyOf & { held?: true }) | { chance: Nature } | { genes: Seed['genes']; like: (number | null)[] }, runtime: unknown, n: Record<string, unknown>): Promise<Result> {
    let id: number | null = null, whole: WholeMind | undefined, fresh = false
    try {
      if (runtime !== 'container') throw new Refused(400, 'a copy lives in a container')
      const not = ['about', 'nature', 'lastNoteFrom'].filter((k) => k in n)
      if (not.length) throw new Refused(400, `a copy is as the one it is of; it cannot be given: ${not.join(', ')}`)
      const { name } = checkNewLife(n), chance = !('creature' in of), env = chance ? null : ids().includes(of.creature) ? envFor(of.creature)! : null
      if (!env && !chance) throw new Refused(404, 'no such creature')
      if (n.model !== undefined && o.models) checkGive(o.models.dir, n.model, n.limit, other(n.model) ? await o.host.ready() : undefined)
      const seed: Seed = chance ? { genes: 'chance' in of ? { nature: of.chance } : of.genes, parents: [{ creature: null, lifeId: null, name: null, version: null }], generation: 1, guest: true, held: true } : await inTurn(of.creature, async () => {
        const owed = new Set(readOwed(o.roots.keeperData).filter((k) => k.left.includes(of.creature)).flatMap((k) => k.marks))
        const s = await copyFrom(env!, env!.owner ?? resolveOwner(env!.dataDir), of, { keeperData: o.roots.keeperData, owed, ...(name !== undefined ? { name } : {}) })
        const { over } = s.whole
        whole = Object.assign(s.whole, { over: () => { onTheWay.delete(s.whole); over() } })
        onTheWay.add(whole)
        return { ...s, ...(of.held ? { held: of.held } : {}) }
      })
      const free = readRegistry(o.roots.keeperData).find((c) => c.copy && !taken.has(c.id) && inhabited(envFor(c.id)!) === false && readBirth(pathsOf(o.roots, c.id).keeper)?.state !== 'preparing')
      fresh = !free
      const at = id = free?.id ?? addCreature(o.roots.keeperData, o.clock(), true).id
      taken.add(at)
      o.host.prepare(at)
      // one that stays thinks with Claude like the one it is of; in the lab each run says what it thinks with
      const plan = n.model === CLAUDE, login = plan || (!chance && !of.lab && n.model === undefined) ? houseLogin() : null, link = envFor(at)!.mind
      if (login && link && (plan || !envSecret(link.readEnv()))) link.writeEnv(envWith(link.readEnv(), login.kind, login.secret))
      const r = await run(at, { ...n, ...(name === undefined && seed.parents[0]!.name ? { name: seed.parents[0]!.name } : {}) }, { ...envFor(at)!, seed, ...unbound(at, chance ? undefined : of.creature, 'like' in of ? of.like : undefined), ...(chance || of.lab ? { lab: true as const } : {}) })
      if (!r.ok) throw new Refused(r.status ?? 409, r.error ?? 'it could not be woken')
      whole = undefined // the birth sees to it
      return { ...r, creatureId: at }
    } catch (err) {
      whole?.over()
      if (fresh && id !== null) removeCreature(o.roots.keeperData, id)
      return refused('a copy', err)
    } finally { if (id !== null) taken.delete(id) }
  }
  /** A birth in a place that is made for it. */
  async function inNewPlace(n: Record<string, unknown>, born: (env: HelperEnv, at: number) => HelperEnv): Promise<Result> {
    // before a place is made for it
    try {
      if (n.model !== undefined && o.models) {
        checkGive(o.models.dir, n.model, n.limit)
        if (other(n.model)) checkGive(o.models.dir, n.model, n.limit, await o.host.ready())
      }
    } catch (err) { return failed('a birth', err) }
    let created: number
    try {
      created = addCreature(o.roots.keeperData, o.clock()).id
      o.host.prepare(created)
    } catch (err) { return failed('a birth', err) }
    const early = n.model === undefined ? loginForNew() : null, mine = envFor(created)!.mind
    if (early) mine?.writeEnv(envWith(mine.readEnv(), early.kind, early.secret))
    const r = await run(created, n, born(envFor(created)!, created))
    // refused before anything began: it was never born
    if (!r.ok) { if (early) mine?.writeEnv(envWithout(mine.readEnv())); removeCreature(o.roots.keeperData, created); return r }
    // it waits in the place of creature 1 no more
    if (early && mine && earlyLogin()) o.one.mind!.writeEnv(envWithout(o.one.mind!.readEnv()))
    return { ...r, creatureId: created, ...(early && mine ? { signedIn: true as const } : {}) }
  }
  /** A birth that failed is no longer spoken of. A place where nobody ever lived is in no list then; its number is not given
   *  again, as a role or a right may have been meant for the one who did not come. */
  function dropBirth(id: number): Result {
    const env = envFor(id)
    if (!env?.life) return { ok: false, status: 404, error: 'no such creature' }
    if (readBirth(env.life.keeperData)?.state !== 'failed') return { ok: false, status: 409, error: 'its birth did not fail' }
    try {
      rmSync(join(env.life.keeperData, 'birth.json'), { force: true })
      if (id === 1 || readLives(env.life.keeperData).length || inhabited(env) !== false) return { ok: true }
      if (env.life.ops.active()) env.life.ops.stop()
      env.mind?.writeEnv(envWithout(env.mind.readEnv()))
      rmSync(join(env.creatureHome, 'engine'), { recursive: true, force: true })
      return { ok: true }
    } catch (err) { return failed('birth-drop', err) }
  }
  /** Who lived before goes on, in the place it had, or in a new one when somebody else lives there now. */
  const coming = new Set<string>()
  async function bringBack(b: BackOf, n: Record<string, unknown>): Promise<Result> {
    const key = `${b.creature}-${b.life}`, not = ['name', 'about', 'nature', 'colour', 'lastNoteFrom', 'temp'].filter((k) => k in n)
    if (not.length) throw new Refused(400, `it is who it was; it cannot be given: ${not.join(', ')}`)
    checkNewLife(n)
    const env = ids().includes(b.creature) ? envFor(b.creature) : null
    if (!env) throw new Refused(404, 'no such creature')
    if (coming.has(key)) throw new Refused(409, 'it is being brought back already')
    if (ids().some((id) => { const k = envFor(id)?.life?.keeperData; return k !== undefined && readLives(k).some((l) => l.back?.creature === b.creature && l.back.lifeId === b.life) })) throw new Refused(409, 'it was brought back before; look at its later life')
    coming.add(key)
    let whole: WholeMind | undefined, begun = false
    try {
      const { seed, name, off: off0, strange } = await inTurn(b.creature, () => backFrom(env, env.owner ?? resolveOwner(env.dataDir), b, {
        keeperData: o.roots.keeperData, owed: new Set(readOwed(o.roots.keeperData).filter((k) => k.left.includes(b.creature)).flatMap((k) => k.marks)),
      }))
      const { over } = seed.whole
      const mind = whole = Object.assign(seed.whole, { over: () => { onTheWay.delete(mind); coming.delete(key); over() } })
      onTheWay.add(mind)
      // one that was here for some work goes on with it, until that is done
      const work = readLives(env.life!.keeperData).find((l) => l.lifeId === b.life)?.temp?.work
      const life = { ...n, ...(name === null ? {} : { name }), ...(work === undefined ? {} : { temp: work, lifespanDays: null, mode: 'with' }) }, free = inhabited(env) === false && !!env.life && readBirth(env.life.keeperData)?.state !== 'preparing'
      // what was switched off for it stays so. Where nobody knows any more, all of it is
      const off = off0 ?? (free && o.binder ? o.binder.offOf(b.creature) : OFF), born = (e: HelperEnv, at: number): HelperEnv => ({ ...e, seed, ...unbound(at, 'file', undefined, OFF.filter((x) => !off.includes(x)), strange) })
      const r = free ? await run(b.creature, life, born(await asked(n.model, n.limit, env), b.creature)) : await inNewPlace(life, born)
      if (!r.ok) return r
      begun = true // from here the birth sees to it
      return { ...r, creatureId: r.creatureId ?? b.creature }
    } finally { if (!begun) { whole?.over(); coming.delete(key) } }
  }
  // ---- one that comes for a task (on-task.ts)
  const did = async (cmd: Record<string, unknown>, env: HelperEnv): Promise<void> => { const r = await handle(cmd, env); if (!r.ok) throw new Refused(r.status ?? 409, r.error ?? 'that did not work') }
  /** How much memory its container may use. It holds from the next time the container starts. */
  function roomSet(id: number, c: Record<string, unknown>): Result {
    const extra = Object.keys(c).filter((k) => !['do', 'memory'].includes(k)), gb = ROOMS.find((r) => r === c.memory)
    if (extra.length) throw new Refused(400, `unexpected fields: ${extra.join(', ')}`)
    if (gb === undefined) throw new Refused(400, `memory must be ${ROOMS.join(' or ')}, in GB`)
    if (id === 1 || !readRegistry(o.roots.keeperData).some((x) => x.id === id && x.runtime === 'container')) throw new Refused(409, 'it lives on the computer itself, and uses the memory that is there')
    if (gb > ROOM && totalmem() / 1024 / 1024 < LARGE_FROM_MB) throw new Refused(409, 'this computer has too little memory for a larger room')
    keepRoom(pathsOf(o.roots, id).keeper, gb)
    return { ok: true }
  }
  // ---- those that are here only for some work (temporary.ts)
  const putTemp = (k: string, lifeId: number, temp: LifeEntry['temp'] | null) => writeLives(k, readLives(k).map(({ temp: was, ...l }) => (l.lifeId === lifeId ? { ...l, ...(temp ? { temp } : {}) } : { ...l, ...(was ? { temp: was } : {}) })))
  const none = (c: Record<string, unknown>, keys: string[]) => { const extra = Object.keys(c).filter((k) => k !== 'do' && !keys.includes(k)); if (extra.length) throw new Refused(400, `unexpected fields: ${extra.join(', ')}`) }
  async function tempOf(id: number, c: Record<string, unknown>): Promise<Result> {
    none(c, c.do === 'temp-keep' ? ['life'] : c.do === 'temp-heard' ? ['life', 'what'] : c.do === 'temp-step' ? ['leaves'] : [])
    const env = envFor(id)!, k = env.life?.keeperData, lives = k === undefined ? [] : readLives(k)
    const l = c.life === undefined ? lives.find((x) => x.diedAt === null) : lives.find((x) => x.lifeId === c.life)
    if (k === undefined || !l) throw new Refused(404, 'nobody of this number is here')
    if (l.erased !== undefined) throw new Refused(409, 'it was erased')
    if (c.do === 'temp-keep') { if (l.temp) putTemp(k, l.lifeId, null); return { ok: true, lifeId: l.lifeId } }
    if (!l.temp) throw new Refused(409, 'it is not here only for some work')
    if (c.do === 'temp-heard') {
      if (c.what === 'erase') putTemp(k, l.lifeId, { ...l.temp, fine: true })
      else if (c.what === 'keep' && l.temp.keep) putTemp(k, l.lifeId, { ...l.temp, keep: { ...l.temp.keep, over: true } })
      else throw new Refused(400, 'what must be keep or erase')
      return { ok: true }
    }
    if (l.diedAt !== null) throw new Refused(409, 'it has left already')
    if (c.do === 'temp-step') {
      const { leaves: said } = c, leaves = readPause(k) && typeof said === 'number' ? null : said
      if (leaves !== null && (typeof leaves !== 'number' || !Number.isSafeInteger(leaves))) throw new Refused(400, 'leaves must be a time in ms, or null')
      const { leaves: was, ...temp } = l.temp
      if ((was ?? null) !== leaves) putTemp(k, l.lifeId, { ...temp, ...(leaves === null ? {} : { leaves }) })
      // whoever looks after the home hears of it in time to say that it is worth keeping
      const home = homeNow(), now = readLives(k).find((x) => x.lifeId === l.lifeId)
      if (leaves !== null && leaves - o.clock() <= SOON_MS && now?.temp && !now.temp.noted && home) {
        putTemp(k, l.lifeId, { ...now.temp, noted: true })
        noteTo(home.creature, `${JSON.stringify(now.name ?? `number ${id}`)}, here only for some work, is done with it: ${JSON.stringify(now.temp.work)}. It leaves within a day or two. Is it worth keeping for your person? If you think so, say it with suggest_keep.`)
      }
      // it finishes what it is at first; one on pause waits for its person
      if (leaves === null || leaves > o.clock() || (env.life!.ops.active() && !await asleep(id, env))) return { ok: true }
    }
    return run(id, { do: 'creature-end', confirmName: '', sure: true, ...(c.do === 'temp-step' ? { left: true } : {}) }, env)
  }
  const placesOf = () => ids().flatMap((id) => { const e = envFor(id)?.life; return e ? [{ id, k: e.keeperData, livesDir: e.livesDir, lives: readLives(e.keeperData) }] : [] })
  /** Whom others came from: they are read again for the family, and for breeding. */
  const bredFrom = (places: ReturnType<typeof placesOf>) => new Set(places.flatMap((p) => p.lives.flatMap((l) => [...(l.parents ?? []), ...(l.mixed ?? []).flatMap((m) => m.parents)].map((x) => `${x.creature}-${x.lifeId}`))))
  async function tempHouse(c: Record<string, unknown>): Promise<Result> {
    none(c, c.do === 'temp-rule' ? ['days'] : [])
    const house = o.roots.keeperData
    if (c.do === 'temp-rule') {
      const days = c.days === null ? null : RULE_DAYS.find((d) => d === c.days)
      if (days === undefined) throw new Refused(400, `days must be ${RULE_DAYS.join(', ')}, or null for never`)
      keepRule(house, days)
    }
    const days = readRule(house), places = placesOf(), bred = bredFrom(places), now = o.clock()
    const at = (p: { id: number }, l: LifeEntry) => erasedAt(l, days, bred.has(`${p.id}-${l.lifeId}`))
    if (c.do === 'temp-sweep') for (const p of places) await inTurn(p.id, async () => {
      finishErasing(p.livesDir, writable)
      for (const l of readLives(p.k)) {
        const when = at(p, l)
        if (when === null) continue
        // nobody is erased before that was said, a week ahead
        if (l.temp!.told === undefined) { if (when - TOLD_MS <= now) putTemp(p.k, l.lifeId, { ...l.temp!, told: now }) } else if (when <= now && !coming.has(`${p.id}-${l.lifeId}`)) eraseLife(p.k, l.lifeId, now, writable)
      }
    }).catch((err) => console.error(`what was kept of creature ${p.id} could not be erased:`, (err as Error).message))
    const erased: TempAnswer['erased'] = {}
    for (const p of placesOf()) for (const l of p.lives) { const when = at(p, l); if (when !== null) erased[`${p.id}-${l.lifeId}`] = l.temp!.told === undefined ? Math.max(when, now + TOLD_MS) : when }
    const waits: TempWait[] = placesOf().flatMap((p) => p.lives.flatMap((l): TempWait[] => {
      const t = l.temp, one = { creature: p.id, life: l.lifeId, name: l.name, work: t?.work ?? '' }
      if (!t) return []
      if (l.diedAt === null) return t.keep && !t.keep.over ? [{ ...one, what: 'keep', at: t.keep.at, why: t.keep.why, when: t.leaves ?? null }] : []
      return t.told !== undefined && !t.fine && at(p, l) !== null && l.archivePath !== null ? [{ ...one, what: 'erase', at: t.told, when: at(p, l) }] : []
    }))
    return { ok: true, temporary: { days, erased, waits } }
  }
  /** The one that looks after the home thinks that this one is worth keeping: its person is asked. */
  function suggestKeep(c: Record<string, unknown>): Result {
    none(c, ['by', 'of', 'why', 'asked'])
    const home = homeNow(), why = whyOf(c.why), of = c.of as number, now = o.clock()
    if (!home || home.creature !== c.by) throw new Refused(403, 'only the one that looks after the home suggests that')
    if (!why) throw new Refused(400, 'say why in a sentence or two')
    const k = ids().includes(of) ? envFor(of)?.life?.keeperData : undefined, l = k === undefined ? undefined : readLives(k).find((x) => x.diedAt === null)
    if (k === undefined || !l) throw new Refused(404, 'nobody of this number is here')
    if (!l.temp) throw new Refused(409, 'it is not here only for some work: it stays as it is')
    if (l.temp.keep && !l.temp.keep.over) throw new Refused(409, 'your person was asked about it already')
    if (c.asked !== true) {
      if (l.temp.keep) throw new Refused(409, 'you suggested it once, and your person answered. Do not ask again unless they bring it up')
      const last = Math.max(0, ...placesOf().flatMap((p) => p.lives.map((x) => x.temp?.keep?.at ?? 0)), readHome(o.roots.keeperData).suggested ?? 0)
      if (now - last < SUGGEST_MS) throw new Refused(429, 'you suggest one at most once a week. Your person can keep it themselves on its page')
    }
    putTemp(k, l.lifeId, { ...l.temp, keep: { at: now, why } })
    keepHome(o.roots.keeperData, { ...readHome(o.roots.keeperData), suggested: now })
    return { ok: true }
  }
  // ---- the one that looks after the home (home.ts)
  /** Who it is, while it lives or is being born. */
  function homeNow(): { creature: number; life: number } | null {
    const h = readHome(o.roots.keeperData)
    if (h.creature === undefined || !ids().includes(h.creature)) return null
    const k = envFor(h.creature)?.life?.keeperData, birth = k === undefined ? null : readBirth(k)
    return k !== undefined && (readLives(k).some((l) => l.lifeId === h.life && l.diedAt === null) || (birth?.state === 'preparing' && birth.lifeId === h.life)) ? { creature: h.creature, life: h.life! } : null
  }
  const notHome = (id: number, what: string) => { if (homeNow()?.creature === id) throw new Refused(409, `it looks after this home, so ${what}. Start it over, or let somebody else look after the home first`) }
  /** From now on this one does; whoever did before is one like the others again. */
  async function makeHome(who: { creature: number; life: number }): Promise<void> {
    const h = readHome(o.roots.keeperData), { role: _, creature: _c, life: _l, ...rest } = h
    if (h.role !== undefined) try { await roles().handle({ do: 'role-remove', id: h.role }) } catch (err) { console.error('the role of the one before:', (err as Error).message) }
    let role: string | undefined
    // one that has a role from its person already keeps that one
    try { role = roles().add(HOME_ROLE, who).id } catch (err) { if (!(err instanceof Refused)) throw err }
    keepHome(o.roots.keeperData, { ...rest, ...who, ...(role === undefined ? {} : { role }) })
  }
  async function handleHome(c: Record<string, unknown>, id: number): Promise<Result> {
    none(c, [])
    const house = o.roots.keeperData
    if (c.do === 'caretaker-later') keepHome(house, { ...readHome(house), later: true })
    if (c.do === 'caretaker-set') {
      const env = ids().includes(id) ? envFor(id) : null, l = env ? nowLiving(env) : null
      if (!env || !l) throw new Refused(404, 'nobody of this number is here')
      if (homeNow()?.creature !== id) {
        if (l.copyOf || l.temp || l.mode === 'alone' || readOnTask(env.life!.keeperData, l.lifeId)) throw new Refused(409, l.temp ? 'it is here only for some work; keep it first' : l.copyOf ? 'a copy cannot look after the home' : l.mode === 'alone' ? 'it lives on its own' : 'it comes only for a task; let it live here first')
        // its person can go back to how it was
        const saved = await handleOne({ do: 'version-save', name: 'Before it looked after the home', creature: id })
        if (!saved.ok) throw new Refused(saved.status ?? 409, `no version of it could be saved first: ${saved.error}`)
        await makeHome({ creature: id, life: l.lifeId })
      }
    }
    if (c.do === 'caretaker-over') {
      const was = homeNow(), env = was ? envFor(was.creature) : null, l = env ? nowLiving(env) : null
      if (!was || !l) throw new Refused(409, 'nobody looks after the home yet')
      const g = o.models ? givenTo(o.models.dir, was.creature) : null, m = g && o.models ? readModels(o.models.dir).find((x) => x.id === g.model) : null
      // the new one first: when that does not work, nothing was lost
      const name = l.name ?? undefined
      const r = await handleOne({ do: 'creature-new', runtime: 'container', mode: 'with', lifespanDays: null, home: true, ...(name ? { name } : {}), ...(m ? { model: m.id, ...(limitOf(m, g!) ? { limit: limitOf(m, g!) } : {}) } : {}) })
      if (!r.ok) return r
      const e = await handleOne({ do: 'creature-end', confirmName: '', sure: true, creature: was.creature })
      return e.ok ? { ok: true, creatureId: r.creatureId, home: homeAnswer() } : { ok: true, creatureId: r.creatureId, home: homeAnswer(), note: `it was started over, but the one before still lives here: ${e.error}` }
    }
    return { ok: true, home: homeAnswer() }
  }
  const homeAnswer = (): HomeAnswer => { const h = homeNow(); return { creature: h?.creature ?? null, life: h?.life ?? null, later: readHome(o.roots.keeperData).later === true } }
  /** From now on it comes for tasks, with this many minutes for each, or lives here again: null. */
  async function taskSet(id: number, c: Record<string, unknown>): Promise<Result> {
    const extra = Object.keys(c).filter((k) => !['do', 'minutes', 'agents'].includes(k)), { minutes, agents } = c
    if (extra.length) throw new Refused(400, `unexpected fields: ${extra.join(', ')}`)
    if (minutes !== null && !MINUTES.includes(minutes as 5)) throw new Refused(400, `minutes must be ${MINUTES.join(', ')}, or null`)
    if (agents !== undefined && (typeof agents !== 'boolean' || minutes === null)) throw new Refused(400, 'agents must be true or false, and goes with minutes')
    const env = envFor(id)!, k = env.life?.keeperData, life = k === undefined ? undefined : readLives(k).find((l) => l.diedAt === null), birth = k === undefined ? null : readBirth(k)
    const lifeId = life?.lifeId ?? (birth?.state === 'preparing' ? birth.lifeId : undefined)
    if (k === undefined || lifeId === undefined || (life && isOver({ ...env, ...env.life! }))) throw new Refused(409, 'nobody lives there')
    const t = readOnTask(k, lifeId)
    if (minutes !== null) {
      notHome(id, 'it cannot come only for a task')
      if (id === 1) throw new Refused(409, 'it lives directly on this computer, so it cannot come and go')
      if (life?.copyOf) throw new Refused(409, 'a copy cannot come for tasks; keep it first')
      if (life?.mode === 'alone') throw new Refused(409, 'it lives on its own, so it takes no jobs')
      // how it was is asked when it is made ready: a birth has no settings yet
      const { agents: had, ...is } = t ?? { lifeId, at: o.clock(), was: null, ready: false, gone: false }
      // whoever is called again and again is here for more than one work
      if (life?.temp) putTemp(k, life.lifeId, null)
      keepOnTask(k, { ...is, minutes: minutes as number, ...((agents as boolean | undefined) ?? had ? { agents: true as const } : {}) })
      return { ok: true }
    }
    if (!t) return { ok: true }
    if (t.ready && t.was) {
      if (!t.gone) throw new Refused(409, 'it is at a task now; try again when it has handed it in')
      const lock = lockOf(env.backupDir)
      if (t.was.how !== lock?.how || t.was.home !== (lock?.home === true)) await did({ do: 'lock-set', how: t.was.how, ...(t.was.how === 'all' ? { home: t.was.home } : {}) }, env)
      if (!t.was.onCall) await did({ do: 'settings', set: { onCall: false } }, env)
      await did({ do: 'resume' }, env)
    }
    forgetOnTask(k)
    if (t.ready) o.host.call(id)
    return { ok: true }
  }
  /** Since when one is awake that has nothing more to do, and when it was sent to rest for that. */
  const idles = new Map<number, { since: number; sent: number | null }>()
  const IDLE_MS = 5 * 60_000, LEAVE_MS = 60_000
  /** `work`: a job waits for it. `hurry`: its time is nearly over. `cut`: it is over. Asked every few seconds by whoever has the jobs. */
  async function taskStep(id: number, c: Record<string, unknown>): Promise<Result> {
    const extra = Object.keys(c).filter((k) => !['do', 'work', 'hurry', 'cut'].includes(k))
    if (extra.length || typeof c.work !== 'boolean') throw new Refused(400, 'task-step takes work, hurry and cut')
    const env = envFor(id)!, k = env.life?.keeperData, life = k === undefined ? undefined : readLives(k).find((l) => l.diedAt === null)
    let t = k === undefined ? null : readOnTask(k, life?.lifeId)
    if (k === undefined || !life || !t || t.held || isOver({ ...env, ...env.life! })) return { ok: true }
    const owner = env.owner ?? resolveOwner(env.dataDir), brain = join(env.dataDir, 'brain.db'), keep = (x: Partial<OnTask>) => keepOnTask(k, t = { ...t!, ...x })
    const awake = async () => (await mindDue(owner, brain, { how: 'all', onCall: true, must: true })).is === 'awake'
    if (!t.ready) {
      if (noMind(env.dataDir) || await awake()) return { ok: true }
      // kept first: what is done in part is done again, and must not be taken for how it was
      if (!t.was) { const lock = lockOf(env.backupDir); keep({ was: { onCall: (await handle({ do: 'settings-get' }, env)).settings?.onCall === true, how: lock?.how ?? null, home: lock?.home === true } }) }
      await did({ do: 'settings', set: { onCall: true } }, env)
      await did({ do: 'lock-set', how: 'all' }, env)
      try { await did({ do: 'lock-set', how: 'all', home: true }, env) } catch (err) { console.error(`the files of creature ${id} are not put back after a task:`, (err as Error).message) }
      keep({ ready: true, gone: false })
    }
    const up = () => o.host.pidOf(id) !== null, leave = async () => {
      if (up()) o.host.service(id, 'stop')
      await backAsKept(env, owner)
      if (!readPause(k)) await did({ do: 'pause' }, env)
      idles.delete(id)
      keep({ gone: true })
    }
    if (c.work) {
      idles.delete(id)
      if (c.hurry) await restNow(id)
      if (!t.gone && up() && !readPause(k)) return { ok: true }
      // it went down, or this was cut short, in the middle of a job: it goes on with it
      keep({ gone: false })
      if (readPause(k)) await did({ do: 'resume' }, env)
      if (!up()) o.host.call(id)
      return { ok: true }
    }
    if (t.gone && !up()) return { ok: true }
    if (!up() || !await awake()) { await leave(); return { ok: true } }
    // it says a last word, or somebody wrote to it: not for long
    const now = o.clock(), idle = idles.get(id) ?? { since: now, sent: null }
    idles.set(id, idle)
    if (idle.sent !== null && now - idle.sent > LEAVE_MS) await leave()
    else if (idle.sent === null && (c.cut || now - idle.since > IDLE_MS)) { idle.sent = now; await restNow(id, true).catch(() => {}) }
    return { ok: true }
  }
  /** A copy that is to stay: from now on it is a creature like the others, on the boards and with an end that is kept. */
  const copyKeep = (id: number, env: HelperEnv): Promise<Result> => inTurn(id, async () => {
    try {
      const life = nowLiving(env)
      if (!life?.copyOf || isOver({ ...env, ...env.life! })) throw new Refused(409, 'no copy lives there')
      const runs = env.life!.ops.active()
      if (runs && !await asleep(id, env)) throw new Refused(409, 'it is awake; try again when it sleeps')
      if (nowLiving(env)?.lifeId !== life.lifeId) throw new Refused(409, 'no copy lives there')
      updateEntry(o.roots.keeperData, id, { copy: undefined })
      keepCopy(env.life!.keeperData)
      if (env.mind) setLab(env.mind.dir, id, false)
      o.host.prepare(id)
      // it reads where the boards are when it starts
      if (runs) { env.service('stop'); env.service('start') }
      return { ok: true }
    } catch (err) { return refused('copy-keep', err) }
  })
  // ---- copies that live for the lab
  const ALL_DAY = { kind: 'time', minutesPerDay: 1440 } as const
  const modelFor = (id: string): ModelEntry => {
    if (!o.models) throw new Refused(409, 'models are not kept on this host')
    return labModel(labModels!, id)
  }
  /** What one of them can spend in a day: enough for a wake to begin, and never more than all have together. */
  function dayOf(m: ModelEntry, share: number): number {
    if (!m.money) return 0
    const z = sizesOf(m)
    return Math.min(m.money.day, Math.max(share, Math.ceil(Math.max(z.opening, z.largest) / 1e7) / 100))
  }
  async function labBirth(of: Parameters<typeof newCopy>[0], name: string, model: string, share: number): Promise<{ creature: number; life: number }> {
    const m = modelFor(model), plan = onPlan(m)
    const r = await newCopy(of, 'container', { do: 'creature-new', lifespanDays: null, mode: 'with', name, model: plan ? CLAUDE : model, limit: plan ? { kind: 'usage' } : m.money ? { kind: 'money', day: dayOf(m, share), week: null } : ALL_DAY })
    if (!r.ok) throw new Refused(r.status ?? 409, r.error ?? 'it could not be woken')
    if (plan) claudeLab!.took(r.creatureId!, m)
    else claudeLab?.left(r.creatureId!)
    return { creature: r.creatureId!, life: r.lifeId! }
  }
  /** What the lab does with a copy, for an experiment or for a task of a test. */
  const copies = {
    room: () => o.lab?.room() ?? Infinity, atOnce: (free: boolean) => o.lab?.atOnce(free) ?? 4,
    state: (id: number, life: number): 'coming' | 'here' | 'gone' => {
      const env = envFor(id), b = env?.life ? readBirth(env.life.keeperData) : null
      return b?.state === 'preparing' && b.lifeId === life ? 'coming' : env && nowLiving(env)?.lifeId === life ? 'here' : 'gone'
    },
    knows: (id: number, work: boolean) => existsSync(join(envFor(id)!.creatureHome, 'engine', 'src', work ? 'place-work.ts' : 'place.ts')),
    go: async (id: number): Promise<string | null> => {
      try { const why = await noMoney(o.models!.dir, id); if (why) return why } catch (err) { if (err instanceof Refused) return err.message; throw err }
      const env = envFor(id)!, owner = env.owner ?? resolveOwner(env.dataDir), control = join(env.dataDir, 'control'), family = claudeLab?.copy(id)
      if (family) {
        const r = await handle({ do: 'settings', set: { models: { routine: family, deep: family } } }, env)
        if (!r.ok) return r.error ?? 'it could not be told which Claude to think with'
        claudeLab!.woke()
      }
      writeAs(owner, env.dataDir, join(control, 'wake-now'), '')
      removeAs(owner, env.dataDir, join(control, 'pause'))
      return null
    },
    asleep: (id: number) => asleep(id, envFor(id)!),
    rest: (id: number) => { restNow(id).catch((err) => console.error(`creature ${id} could not be sent to rest:`, (err as Error).message)) },
    end: (id: number, life: number): Promise<void> => { const env = envFor(id)!; return ending(join(env.dataDir, 'brain.db'), () => inTurn(id, async () => {
      await overCopy(env, life)
      if (!claudeLab?.copy(id)) return
      // whoever lives there next does not find the sign-in
      env.mind?.writeEnv(envWithout(env.mind.readEnv()))
      claudeLab.left(id)
    })) },
  }
  // ---- mixing, the lab's money, and the family tree
  const spentByLab = () => askSpent<LabSpent>(o.models!.dir, o.models!.relayPort, '/spend/lab', (v) => sums(v, ['day', 'open', 'broken', 'ends', 'all']))
  const labModels: LabModels | undefined = o.models && { dir: o.models.dir, relayPort: o.models.relayPort, lab: spentByLab, room: roomOf, ...(claudeLab ? { claude: claudeLab } : {}) }
  const mixing = makeMixing({
    keeperData: o.roots.keeperData, clock: o.clock, gone, envFor, inTurn,
    ...(labModels ? { models: labModels } : {}),
  })
  /** What is left of a model's own money. */
  async function roomOf(m: ModelEntry): Promise<number> {
    const s = (await readSpent(o.models!.dir, o.models!.relayPort))[m.id]
    return Math.max(0, Math.min(...(['day', 'week'] as const).map((k) => m.money![k] - (s ? s[k] + s.held[k] : 0))))
  }
  const worksAt = workFiles(join(o.roots.keeperData, 'works'))
  const trialsFile = join(o.roots.keeperData, 'trials.db')
  let tried: Trials | null = null
  /** Tests, training and breeding. Opened when first asked for. */
  const trials = (): Trials => (tried ??= makeTrials(trialsFile, { keeperData: o.roots.keeperData, clock: o.clock, gone, ids: () => { const copies = new Set(readRegistry(o.roots.keeperData).filter((c) => c.copy).map((c) => c.id)); return ids().filter((id) => !copies.has(id)) }, envFor, inTurn, side: mixing.side, ...(labModels ? { models: labModels, bench: {
    ...copies, now: o.clock, step: o.lab?.step ?? 2000,
    day: (id, share) => dayOf(modelFor(id), share),
    birth: (b) => labBirth({ genes: b.genes, like: b.like }, b.name, b.model, b.day),
    knows: (id) => copies.knows(id, true),
    put: (id, f) => { const env = envFor(id)!; writeAs(env.owner ?? resolveOwner(env.dataDir), env.creatureHome, join(env.creatureHome, 'home', f.name), f.text) },
    read: (id, name) => { const env = envFor(id)!; return readAs(env.owner ?? resolveOwner(env.dataDir), env.creatureHome, join(env.creatureHome, 'home', name)) || null },
    bring: async (id, from, folders, stop) => { const a = envFor(from), b = envFor(id)!; if (!a) throw new Refused(404, 'whoever has these programs does not live here any more'); await bringPrograms({ owner: a.owner ?? resolveOwner(a.dataDir), home: a.creatureHome }, { owner: b.owner ?? resolveOwner(b.dataDir), home: b.creatureHome }, folders, stop) },
    take: (id, kind, to) => { const env = envFor(id)!; return worksAt.take(env.owner ?? resolveOwner(env.dataDir), env.creatureHome, kind, to) },
    broke: (id) => noMoney(o.models!.dir, id),
    spent: (creature, from) => readSpentIn(o.models!.dir, o.models!.relayPort, { creature, from, to: null }),
  } } : {}) }))
  // ---- drafts that agents train
  const trainingFile = join(o.roots.keeperData, 'trainings.json')
  let trained: Trainings | null = null
  /** Opened when first asked for. */
  const trainings = (): Trainings => (trained ??= makeTrainings({
    file: trainingFile, now: o.clock, zone: () => { const z = o.models && readDesk(o.models.dir).timeZone; return z && isZone(z) ? z : 'UTC' }, lab: (c) => trials().handle(c),
    drafts: async (creature) => {
      const env = envFor(creature), r = env && await handle({ do: 'home-drafts' }, env)
      if (!r?.ok) throw new Refused(r?.status ?? 404, r?.error ?? 'no such creature')
      return (r.drafts ?? []).flatMap((d) => { try { return [parseGenome(JSON.parse(d.text))] } catch { return [] } })
    },
    bring: (g, by) => { const mark = draftMark(g); return listGenomes(o.roots.keeperData).find((x) => x.mark === mark && !x.from && x.wrote !== undefined) ?? addGenome(o.roots.keeperData, g, o.clock(), undefined, undefined, by) },
    letGo: (id) => { try { if (!trials().resultsOfFile(id).length && !trials().benchedOfFile(id).length) removeGenome(o.roots.keeperData, id) } catch (err) { if (!(err instanceof Refused)) console.error('an earlier version of a draft:', (err as Error).message) } },
    genes: (id) => { try { return getGenome(o.roots.keeperData, id) } catch { return null } },
    life: (id) => { const l = lifeAt(id); return l && !l.alone ? l.life : null },
    may: (id) => access().trains(id),
    warmth: o.lab?.warmth ?? (() => readMachine(o.roots.keeperData, o.clock()).warmth),
    works: { ...worksAt, give: (creature, name, to) => { const env = envFor(creature); if (!env) throw new Refused(404, 'no such creature'); return worksAt.give(env.owner ?? resolveOwner(env.dataDir), env.creatureHome, name, to) }, sweep: (keep) => worksAt.sweep(keep, Date.now()) },
    week: () => claudeLab?.use(0).used?.week ?? null,
    shut: (id) => (claudeLab && (id === CLAUDE || PLAN_MODELS.some((m) => m.id === id)) ? claudeLab.use(0).until ?? null : null),
  }))
  // ---- experiments with copies
  const labFile = join(o.roots.keeperData, 'lab.db')
  let lab: Experiments | null = null
  /** Opened when first asked for. */
  const experiments = (): Experiments => (lab ??= makeExperiments(labFile, {
    now: o.clock,
    living: async () => {
      const copies = new Set(readRegistry(o.roots.keeperData).filter((c) => c.copy).map((c) => c.id))
      return (await Promise.all(ids().filter((id) => !copies.has(id)).map(async (id) => { const env = envFor(id)!, l = nowLiving(env); return l ? [{ creature: id, name: await chosenName(env.owner ?? resolveOwner(env.dataDir), env.dataDir) ?? l.name, noMind: noMind(env.dataDir) }] : [] }))).flat()
    },
    model: async (id) => { const m = modelFor(id); if (!onPlan(m)) checkGive(o.models!.dir, id, m.money ? undefined : ALL_DAY, await o.host.ready()); return { free: !m.money } },
    estimate: async (id, work) => estimateFor(labModels!, modelFor(id), work),
    ask: async (id, q) => askOnce(labModels!, modelFor(id), q, AbortSignal.timeout(270_000)),
    modelName: (id) => modelFor(id).name,
    version: (id, version) => { const v = readIndex(envFor(id)!.backupDir).versions; return Object.hasOwn(v, version) && v[version]!.gone === undefined },
    birth: (b) => labBirth(b.of === null ? { chance: b.nature! } : { creature: b.of, ...(b.version !== undefined ? { version: b.version } : {}), lab: true, held: true }, b.name, b.model, b.share),
    ...copies,
    hold: (id) => { const env = envFor(id)!, flag = join(env.dataDir, 'control', 'pause'); if (!lstatSync(flag, { throwIfNoEntry: false })) writeAs(env.owner ?? resolveOwner(env.dataDir), env.dataDir, flag, '') },
    shut: (id) => envFor(id)!.service('stop'),
    keep: async (id, name) => {
      const env = envFor(id)!, owner = env.owner ?? resolveOwner(env.dataDir), r = await copyKeep(id, env)
      if (!r.ok) throw new Refused(r.status ?? 409, r.error ?? 'it could not be kept')
      claudeLab?.left(id)
      const said = await handle({ do: 'message', text: `That place is over, and from now on you live a life of your own here. What you remember of it is yours.${name === null ? '' : ` I call you ${name}: if you like the name, keep it with choose_name.`}` }, env)
      if (!said.ok) console.error(`creature ${id} was not told that it is kept:`, said.error)
      for (const f of ['wake-now', 'pause']) removeAs(owner, env.dataDir, join(env.dataDir, 'control', f))
      env.service('start')
    },
  }))
  const anyExperiments = () => lab !== null || existsSync(labFile)
  /** Whether it lives for a task of a test. */
  const onBench = (id: number) => (tried !== null || existsSync(trialsFile)) && trials().has(id)
  /** Whether it lives for the lab, in an experiment or a test. */
  const inExperiment = (id: number) => onBench(id) || (anyExperiments() && experiments().has(id))
  async function handleExperiments(c: Record<string, unknown>): Promise<Result> {
    if (typeof c.by === 'number' && String(c.do).startsWith('village-') && onBench(c.by)) try { return { ok: true, experiment: { mine: trials().place(c) } } } catch (err) { return refused(String(c.do), err) }
    try { const { estimate: cost, ...experiment } = await experiments().handle(c); return { ok: true, experiment, ...(cost ? { estimate: cost } : {}) } } catch (err) { return refused(String(c.do), err) }
  }
  async function costsToday(): Promise<Costs> {
    const dir = o.models?.dir, paid = dir === undefined ? [] : readModels(dir).filter((m) => m.money)
    const plan = new Set(dir === undefined ? ids().filter((n) => inhabited(envFor(n)!) !== false) : usedBy(dir, CLAUDE))
    // where no model has a price nothing was counted, and nobody has to be asked
    const [spent, lab] = paid.length ? await Promise.all([readSpent(dir!, o.models!.relayPort), spentByLab()]) : [{} as Spent, null]
    const by = new Map<number, number>()
    for (const m of Object.values(spent)) for (const [n, s] of Object.entries(m.creatures)) by.set(Number(n), (by.get(Number(n)) ?? 0) + s.day)
    const cents = (n: number) => Math.round(n * 1e6) / 1e6
    return {
      today: lab?.all ?? 0, midnight: lab?.ends ?? null, tests: cents(Math.max(0, (by.get(0) ?? 0) - (lab?.alone ?? lab?.day ?? 0))),
      lab: { ...moneyOf(dir === undefined ? FIRST_LAB_LIMIT : labLimit(dir), lab), open: lab?.open ?? 0, broken: lab?.broken ?? 0 },
      models: paid.map((m) => ({ id: m.id, name: m.name, today: spent[m.id]?.day ?? 0, week: spent[m.id]?.week ?? 0, day: m.money!.day, weekly: m.money!.week })),
      creatures: ids().filter((n) => by.has(n) || plan.has(n)).map((creature) => ({ creature, today: cents(by.get(creature) ?? 0), ...(plan.has(creature) ? { plan: true as const } : {}) })),
    }
  }
  /** What the last days cost. Where nothing was ever counted, nobody has to be asked. */
  async function costsOfDays(n: unknown): Promise<SpentDays> {
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > MAX_DAYS) throw new Refused(400, `days must be a whole number from 1 to ${MAX_DAYS}`)
    if (!o.models) throw new Refused(409, 'models are not kept on this host')
    const all = readModels(o.models.dir), lives = new Map<number, LifeEntry[]>()
    const counted = await askSpent<DaysAsCounted>(o.models.dir, o.models.relayPort, `/spend/days?n=${n}`, (v) => isObj(v) && Array.isArray(v.days) && v.days.length === n
      && v.days.every((d) => sums(d, ['start', 'end']) && Array.isArray(d.of) && d.of.every((x: unknown) => sums(x, ['usd', 'creature']))))
    return spentDays(counted, (id) => all.find((m) => m.id === id)?.name ?? null, (creature, day) => {
      let l = lives.get(creature)
      if (!l) { const at = envFor(creature)?.life?.keeperData; lives.set(creature, (l = at === undefined ? [] : readLives(at))) }
      const x = l.findLast((y) => y.bornAt < day.end)
      return x ? { life: x.lifeId, name: x.name, alive: x.diedAt === null } : null
    })
  }
  const catchUp = makeCatchUp({ clock: o.clock, ...(labModels ? { models: labModels } : {}) })
  const family = (): Family => familyOf(ids().flatMap((creature) => {
    const env = envFor(creature), data = env?.life?.keeperData
    return data === undefined ? [] : readLives(data).map((life) => ({ creature, life, body: bodyNow(life.diedAt === null ? env!.backupDir : join(life.archivePath ?? '', 'backups'))?.body ?? null }))
  }))
  async function handleHouse(c: Record<string, unknown>): Promise<Result> {
    try {
      const extra = Object.keys(c).filter((k) => k !== 'do' && !(c.do === 'lab-set' && k === 'day') && !(c.do === 'costs-days' && k === 'days') && !(c.do === 'zone-set' && k === 'zone'))
      if (extra.length) throw new Refused(400, `unexpected fields: ${extra.join(', ')}`)
      if (c.do === 'family-get') return { ok: true, family: family() }
      if (c.do === 'lab-set') { if (!o.models) throw new Refused(409, 'models are not kept on this host'); setLabLimit(o.models.dir, c.day); return { ok: true } }
      if (c.do === 'zone-set') { setZone(c.zone); return { ok: true } }
      if (c.do === 'costs-days') return { ok: true, spentDays: await costsOfDays(c.days) }
      return { ok: true, costs: await costsToday() }
    } catch (err) { return refused(String(c.do), err) }
  }
  /** What it works with now, for the file of its genes: only of which kind, never what a person called it. */
  function needsOf(id: number, env: HelperEnv): Needs {
    const needs: Needs = {}
    if (o.models) try {
      const given = givenTo(o.models.dir, id), m = given ? readModels(o.models.dir).find((x) => x.id === given.model) : undefined
      // one's own may be named by where it lies
      if (m) needs.model = { provider: m.provider, id: clean(m.provider === 'local' ? m.modelId.split(/[\\/]/).at(-1)! : m.modelId, 100) }
      else if (!given) needs.model = { provider: CLAUDE }
    } catch (err) { console.error('what a creature thinks with could not be read:', (err as Error).message) }
    if (o.connections) try { const kinds = kindsOf(o.connections, id, lifeOf(env)); if (kinds.length) needs.connections = kinds } catch (err) { console.error('the connections could not be read:', (err as Error).message) }
    // what its own file said goes on into the next one
    const wants = readWants(pathsOf(o.roots, id).keeper, lifeOf(env))
    if (wants?.programs) needs.programs = wants.programs
    if (wants?.references) needs.references = wants.references
    if (wants?.memory) needs.memory = wants.memory
    if (wants?.connections) needs.connections = [...new Set([...(needs.connections ?? []), ...wants.connections])].sort()
    if (o.binder) try { const b = o.binder.view(id, env); needs.may = OFF.filter((x) => b[x]) } catch (err) { console.error('what is switched off could not be read:', (err as Error).message) }
    return needs
  }
  function signed(r: Result, needs: Needs | null = null): Result {
    if (!r.ok || !r.genome) return r
    try { return { ...r, genome: signGenome(o.roots.keeperData, { ...r.genome, ...(needs && Object.keys(needs).length ? { needs } : {}) }) } } catch (err) { return failed('signing a genome', err) }
  }
  function checked(id: string, g: Genome): Checked {
    let tests: Checked['tests'] = [], benchmarks: Checked['benchmarks'] = [], here: ReadonlySet<string> | null = new Set()
    if (existsSync(trialsFile)) try { tests = trials().resultsOfFile(id); benchmarks = trials().benchedOfFile(id) } catch (err) { console.error('the tests of a file could not be read:', (err as Error).message) }
    if (o.connections) try { here = kindsHere(o.connections) } catch (err) { console.error('the connections could not be read:', (err as Error).message); here = null }
    const { needs } = g
    return { ...checkGenome(o.roots.keeperData, id), tests, benchmarks, needs: needs && here ? { ...(needs.model ? { model: needs.model } : {}), connections: (needs.connections ?? []).map((kind) => ({ kind, name: kindOf(kind)?.name ?? kind, here: here!.has(kind) })), ...(needs.may ? { may: needs.may } : {}), ...(needs.programs ? { programs: needs.programs } : {}), ...(needs.references ? { references: needs.references } : {}), ...(needs.memory ? { memory: needs.memory } : {}) } : null }
  }
  async function handleGenomes(c: Record<string, unknown>): Promise<Result> {
    try {
      const dir = o.roots.keeperData, extra = Object.keys(c).filter((k) => !['do', ...(c.do === 'genome-add' ? ['genome', 'from', 'wrote'] : c.do === 'genome-list' ? [] : c.do === 'genome-account' ? ['maker', 'agent', 'account'] : c.do === 'genome-file' ? ['id', 'n'] : c.do === 'genome-piece' ? ['sha256'] : c.do === 'genome-piece-add' ? ['sha256', 'data'] : c.do === 'genome-give' ? ['id', 'with', 'name', 'by', 'licence', 'edition', 'files'] : ['id'])].includes(k))
      if (extra.length) throw new Refused(400, `unexpected fields: ${extra.join(', ')}`)
      switch (c.do) {
        case 'genome-list': return { ok: true, genomes: listGenomes(dir) }
        case 'genome-account': learnAccount(dir, { maker: c.maker, agent: c.agent, account: c.account }); return { ok: true }
        case 'genome-add': {
          // what somebody writes who has a stranger's programs is no less a stranger's
          const wrote = typeof c.wrote === 'number' ? c.wrote : undefined, card = addGenome(dir, c.genome, o.clock(), c.from, undefined, wrote, wrote === undefined ? undefined : o.binder?.strangeOf(wrote))
          // its files are copied now, while whoever wrote it still has them
          await lookAlong(card.id).catch((err: Error) => console.error('the files of a draft:', err.message))
          return { ok: true, card }
        }
        case 'genome-files': {
          const { files, stranger } = await lookAlong(c.id), before = files.length ? filesBefore(dir, c.id as string) : null
          return { ok: true, brings: { files, ours: !stranger, ...(stranger ? { stranger } : {}), ...(before ? { before } : {}), mark: filesMark(files) } }
        }
        // one that was made here, by its checksum, for the site: only what may be public
        case 'genome-piece': {
          const f = names(dir, c.sha256, true), b = f && readBlob(dir, f)
          if (!f || !b) throw new Refused(404, 'this file is not here')
          if (!canBePublic(lookInto(f, b, knownSecrets()))) throw new Refused(409, `${f.path} can’t be public`)
          return { ok: true, data: b.toString('base64'), size: b.length }
        }
        // one that belongs to a file that was brought: what it is says its checksum, and nobody has to be believed
        case 'genome-piece-add': {
          const f = names(dir, c.sha256)
          if (!f) throw new Refused(404, 'no agent here brings this file')
          if (typeof c.data !== 'string' || !keepBlob(dir, f, Buffer.from(c.data, 'base64'))) throw new Refused(409, `${f.path} did not arrive as it should be`)
          return { ok: true }
        }
        case 'genome-file': {
          const f = getGenome(dir, c.id).files?.[c.n as number], b = f && readBlob(dir, f)
          if (!f || !b) throw new Refused(404, 'this file is not here')
          return { ok: true, data: b.toString('base64'), size: b.length }
        }
        case 'genome-get': { const genome = getGenome(dir, c.id); return { ok: true, genome, check: checked(c.id as string, genome) } }
        case 'genome-remove': removeGenome(dir, c.id); return { ok: true }
        // a new version that was practised here, to give away as this house's own: with what it did here, never with what a file said
        case 'genome-give': {
          const g = getGenome(dir, c.id), id = c.id as string
          if (!isOurs(dir, id)) throw new Refused(409, 'only a version that was made here can be given away as yours; this file is somebody else\'s')
          if (c.name !== undefined && (typeof c.name !== 'string' || !clean(c.name, 80))) throw new Refused(400, 'name must be a few words')
          const { signed: _s, tests: _t, benchmarks: _b, by: _by, licence: _l, edition: _e, files: _f, ...rest } = g
          // its files stay in this home, but for those that the person chose, and that may be public
          let along: BroughtFile[] = []
          if (c.files !== undefined) {
            const { files, stranger } = await lookAlong(id), l = allowed(files, c.files, dir), not = files.find((f) => l.some((x) => x.path === f.path) && !canBePublic(f))
            if (stranger && l.length) throw new Refused(409, `its files are from ${stranger}, so they can’t be given away as yours`)
            if (not) throw new Refused(409, `${not.path} can’t be public`)
            along = g.files!.filter((f) => l.some((x) => x.path === f.path))
          }
          let genome: Genome = { ...rest, ...(c.name !== undefined ? { name: clean(c.name as string, 80) } : {}), made: o.clock(), genes: only(g, c.with === undefined ? GIVEN : parseGenes(c.with)), ...parseSaid(c), ...(along.length ? { files: along } : {}) }
          if (existsSync(trialsFile)) try {
            const tests = trials().resultsOfFile(id), benchmarks = trials().benchedOfFile(id)
            // the file took them itself: a grade names these genes when all of the file goes along, and not when only a part does
            const mark = genesMark(genome.genes), whole = mark === genesMark(g.genes)
            genome = { ...genome, ...(tests.length ? { tests } : {}), ...(benchmarks.length ? { benchmarks: whole ? benchmarks.map((x) => ({ ...x, genes: mark })) : benchmarks } : {}) }
          } catch (err) { console.error('the tests of a file could not be read:', (err as Error).message) }
          return signed({ ok: true, genome })
        }
        default: throw new Refused(400, 'unknown command')
      }
    } catch (err) { return failed(String(c.do), err) }
  }
  let kinNow: Promise<unknown> = Promise.resolve()
  /** Takes a memory that was deleted for good out of the files that were brought and of the creatures that were born with it, and
   *  of theirs. What cannot be done now is tried again every night. Answers who lost it, and who still has it. */
  function forgetKin(first: OwedKin[] = []): Promise<{ kin: number[]; kinLeft: number[] }> {
    const r = kinNow.then(() => forgetKinNow(first))
    kinNow = r.catch(() => {})
    return r
  }
  async function forgetKinNow(first: OwedKin[]): Promise<{ kin: number[]; kinLeft: number[] }> {
    const dir = o.roots.keeperData, kin = new Set<number>(), kinLeft = new Set<number>()
    const todo = [...readOwed(dir), ...first], still: OwedKin[] = []
    // two can have been mixed into each other: each word goes out from each only once
    const told = new Set<string>()
    const keep = () => writeOwed(dir, [...still, ...todo])
    for (const k of todo) for (const m of k.marks) isGone(m)
    keep()
    for (let k = todo[0]; k; k = todo[0]) {
      forgetInGenomes(dir, new Set(k.marks))
      if (existsSync(trialsFile)) trials().forget(k.creature, new Set(k.marks))
      if (k.words?.length && anyExperiments()) experiments().forget(k.words)
      const left: number[] = []
      for (const id of k.left) {
        const env = envFor(id), life = env ? lifeOf(env) : null
        if (!env?.life || inhabited(env) === false) continue
        let ok = true
        try {
          const born = readBorn(env.life.keeperData)
          for (const m of born && born.lifeId === life ? bornFrom(born, k) : []) {
            const { later, ...memory } = m, r = await run(id, { do: 'memory-forget', ...memory, ...(later ? { mixed: true } : {}) }, { ...env, words: k.words })
            // not there: it was deleted before, or it has not taken its genes yet
            if (!r.ok && !(r.status === 404 && !existsSync(join(env.dataDir, 'genes.json')))) { ok = false; continue }
            if (!r.ok) continue
            kin.add(id)
            if (r.left?.length) kinLeft.add(id)
            // what came of it there may have gone on to its own children, in other words
            const fresh = (r.marks ?? []).filter((x) => !told.has(`${id} ${x}`))
            for (const x of fresh) { isGone(x); told.add(`${id} ${x}`) }
            if (fresh.length) todo.push(owedBy(id, env, fresh, r.words))
          }
        } catch (err) { console.error(`a deleted memory could not be looked for in creature ${id}:`, (err as Error).message); ok = false }
        if (!ok) { left.push(id); kinLeft.add(id) }
      }
      todo.shift()
      if (left.length) still.push({ ...k, left })
      keep()
    }
    const sorted = (s: Set<number>) => [...s].sort((a, b) => a - b)
    return { kin: sorted(kin), kinLeft: sorted(kinLeft) }
  }
  const owedBy = (id: number, env: HelperEnv, marks: string[], words: Words[] = []): OwedKin => ({ marks, words, creature: id, lifeId: lifeOf(env), left: ids() })

  const livesNow = (id: number) => { const env = envFor(id); return !!env && inhabited(env) === true && !(env.life && isOver({ ...env, ...env.life })) }
  async function handleBounds(c: Record<string, unknown>, id: number, env: HelperEnv): Promise<Result> {
    try {
      if (!o.binder) throw new Refused(409, 'nothing can be switched off for creatures on this host')
      if (c.do === 'bounds-get') {
        if (Object.keys(c).length > 1) throw new Refused(400, 'bounds-get takes nothing else')
        if (!livesNow(id)) throw new Refused(409, 'nobody lives there')
        return { ok: true, bounds: o.binder.view(id, env) }
      }
      if (c.do !== 'bounds-set') throw new Refused(400, 'unknown command')
      return { ok: true, bounds: await o.binder.set(id, env, c, () => livesNow(id), (fn) => inTurn(id, fn)) }
    } catch (err) { return failed(String(c.do), err) }
  }

  async function handleAny(cmd: unknown): Promise<Result> {
    const c = isObj(cmd) ? cmd : {}
    if (typeof c.do === 'string' && /^(role|group|ask|access)-/.test(c.do)) return handleRoles(c)
    if (typeof c.do === 'string' && c.do.startsWith('door-')) try { return { ok: true, door: await doors.handle(c) } } catch (err) { return failed(c.do, err) }
    if (typeof c.do === 'string' && /^(experiment|village)-/.test(c.do)) return handleExperiments(c)
    const r = await handleOne(cmd)
    // whatever a role did before, from now on it is as the person said
    if (r.ok && (c.do === 'pause' || c.do === 'resume') && anyRoles()) try { roles().touched(typeof c.creature === 'number' ? c.creature : 1) } catch (err) { console.error('roles:', (err as Error).message) }
    return r
  }
  // ---- the whole house in one file
  const must = async (cmd: Record<string, unknown>) => { const r = await handleOne(cmd); if (!r.ok) throw new Error(r.error) }
  let nightly: Nightly | null = null
  const packs = makePackages({ dir: join(o.roots.keeperData, 'packages'), at: join(o.roots.creaturesDir, 'packages'), now: o.clock, on: `${process.platform}-${process.arch}`, life: (id) => { const env = envFor(id); return env && nowLiving(env) ? lifeOf(env) : null }, fetch: o.host.fetch ? (dir, script) => o.host.fetch!(dir, script) : null })
  /** The packages that all share. Whoever has the internet could fetch them itself, so it is not asked for; else the names go out and programs come in, and the person says yes. */
  async function handlePacks(c: Record<string, unknown>): Promise<Result> {
    const by = typeof c.by === 'number' ? c.by : null, b = by === null || !o.binder || !envFor(by) ? null : o.binder.view(by, envFor(by)!)
    if (b && !b.commands) throw new Refused(403, 'you can’t start programs now, so packages are of no use to you')
    // its libraries are made for the container, and whoever lives on the computer has that one's programs
    if (c.browser && b?.bare) throw new Refused(409, 'the browser is for those who live in a container; you live on this computer, so use the one that is installed here')
    if (c.voice !== undefined && b?.bare) throw new Refused(409, 'the free voice is for those who live in a container; you live on this computer')
    const a = await packs.handle(c as unknown as PackCommand)
    return { ok: true, packs: { ...a, ...(by === null ? {} : { may: c.browser || c.voice !== undefined || b?.strange ? 'each' : b && !b.internet ? 'ask' : 'free', root: b?.bare ? join(o.roots.creaturesDir, 'packages') : PACKS }) } }
  }
  const moving = o.move ? makeMoving(o.move, {
    nightly: () => nightly?.running() ?? false,
    clock: o.clock, roots: o.roots,
    guests: (move) => Promise.all(ids().filter(livesNow).map(async (id): Promise<Saved> => {
      const env = envFor(id)!, life = nowLiving(env), owner = env.owner ?? resolveOwner(env.dataDir)
      return {
        id, owner, name: await chosenName(owner, env.dataDir) ?? life?.name ?? null, uid: id === 1 ? null : owner.uid, bornAt: life?.bornAt ?? 0,
        awake: !existsSync(join(env.dataDir, 'control', 'pause')), ...(life?.colours ? { colours: life.colours } : {}), ...(life?.pattern ? { pattern: life.pattern } : {}),
        copyMind: (to) => copyBrain(owner, join(env.dataDir, 'brain.db'), to, BRAIN_MS),
        still: (fn) => inTurn(id, async () => {
          if (!move || !env.life?.ops.active()) return fn()
          env.service('stop')
          try { return await fn() } finally { env.service('start') }
        }),
      }
    })),
    gone: () => ids().reduce((n, id) => { const k = envFor(id)?.life?.keeperData; return n + (k ? readLives(k).filter((l) => l.diedAt !== null).length : 0) }, 0),
    // a record that cannot be read is no empty house
    used: () => ids().some((id) => { const env = envFor(id); return !!env && (inhabited(env) !== false || (env.life !== undefined && (readLives(env.life.keeperData).length > 0 || readBirth(env.life.keeperData)?.state === 'preparing')) || existsSync(join(env.dataDir, 'brain.db'))) }),
    pause: (id) => must({ do: 'pause', creature: id }), resume: (id) => must({ do: 'resume', creature: id }),
    paused: (id) => { const env = envFor(id); return !!env?.life && existsSync(join(env.dataDir, 'control', 'pause')) && readPause(env.life.keeperData) !== null && livesNow(id) },
    where: (id) => { const env = envFor(id); return env && { data: env.dataDir, owner: env.owner ?? resolveOwner(env.dataDir) } },
    ready: (id) => inTurn(id, async () => {
      const env = envFor(id), ops = env?.life?.ops
      if (!env || !ops) return
      if (id !== 1) o.host.prepare(id)
      const b = o.models ? boundOf(o.models.dir, id) : null
      if (b) {
        // whoever may not fetch, or run, what it wants gets them from an engine of ours, which one without commands runs anyway
        const engine = await o.host.fixed()
        samePackages(o.host.fixedDir(engine), join(env.creatureHome, 'engine'), env.owner ?? resolveOwner(env.dataDir))
        const { waits: _, ...rest } = b
        saveBound(o.models!.dir, id, { ...rest, ...(isOff(b, 'commands') ? { engine } : {}) })
        if (id === 1) o.binder?.open()
      } else await ops.packages?.()
      ops.enableStart()
    }),
  }) : null
  nightly = moving && makeNightly({ ...moving.nightly, ...o.move!.nightly })

  type Heir = { of: number; files: boolean; note: string }
  /** Whom a new one takes over from: somebody who lives here, and is no copy. */
  function heirOf(v: unknown): Heir {
    if (!isObj(v) || typeof v.of !== 'number' || typeof v.files !== 'boolean' || typeof v.note !== 'string' || v.note.length > 400_000) throw new Refused(400, 'say whom it takes over from, whether with the files, and what it has to know')
    const env = ids().includes(v.of) ? envFor(v.of) : null, life = env ? nowLiving(env) : null
    if (!life) throw new Refused(404, 'nobody lives there')
    if (life.copyOf) throw new Refused(409, 'a copy hands nothing over')
    if (env!.life && readOnTask(env!.life.keeperData, life.lifeId)) throw new Refused(409, 'it comes only for a task; let it live here first')
    return { of: v.of, files: v.files, note: v.note }
  }
  /** The files are packed as whoever has them, before the new one is born, and unpacked by the new one. */
  async function handOver(h: Heir): Promise<Handed> {
    if (!h.files) return { pack: null, note: h.note }
    const from = envFor(h.of)!, pack = join(o.roots.keeperData, `handed-${h.of}.tar`)
    await packHome(from.owner ?? resolveOwner(from.dataDir), from.creatureHome, pack, MAX_HOME, STAYS)
    return { pack, note: h.note }
  }
  /** An agent that makes another one can't sign it in: without a sign-in it would be born, never think, and nobody would say why. */
  function thinks(model: string | undefined): void {
    if ((model === undefined || model === CLAUDE) && o.models && !loginForNew()) throw new Refused(409, 'nobody was woken: it would think with Claude, and nobody is signed in to Claude here for new agents. Choose another model for it, or sign in to Claude first under App settings, Models')
  }
  /** A Claude login that was made before anybody was there to have it: it waits in the place of creature 1. */
  function loginForNew() {
    const early = earlyLogin()
    try {
      const house = houseLogin()
      // one that was made before there was a file for it
      if (early && !house && claudeFile && !existsSync(claudeFile) && existsSync(o.models!.dir)) writeSecret(claudeFile, envWith('', early.kind, early.secret))
      return early ?? house
    } catch (err) { console.error('the Claude sign-in of the house:', (err as Error).message); return early }
  }
  function earlyLogin() {
    const { mind, life } = o.one
    if (!mind || !life || inhabited(o.one) !== false || readBirth(life.keeperData)?.state === 'preparing') return null
    try { return envSecret(mind.readEnv()) } catch (err) { console.error('the login that waits for somebody:', (err as Error).message); return null }
  }
  /** `look`: how somebody new looks who has no parents to take after. */
  async function handleOne(cmd: unknown, look?: typeof HOME_LOOK): Promise<Result> {
    const s = split(cmd)
    if ('error' in s) return { ok: false, error: s.error }
    const { id, rest } = s
    if (typeof rest?.do === 'string' && rest.do.startsWith('far-')) return o.models ? handleFar(o.models.dir, rest, id) : { ok: false, error: 'models are not kept on this host' }
    if (typeof rest?.do === 'string' && rest.do.startsWith('model-')) return o.models ? handleModels(o.models.dir, rest) : { ok: false, error: 'models are not kept on this host' }
    if (typeof rest?.do === 'string' && rest.do.startsWith('account-')) return !o.accounts ? { ok: false, error: 'accounts are not kept on this host' } : ids().includes(id) ? handleCentral(o.accounts, living, rest, id) : { ok: false, status: 404, error: 'no such creature' }
    if (typeof rest?.do === 'string' && rest.do.startsWith('house-')) {
      if (!moving) return { ok: false, error: 'this house cannot be saved in a file', status: 409 }
      try { return { ok: true, house: await moving.handle(rest) } } catch (err) { return refused(String(rest.do), err) }
    }
    if (typeof rest?.do === 'string' && rest.do.startsWith('packages-')) try { return await handlePacks(rest) } catch (err) { return refused(String(rest.do), err) }
    if (typeof rest?.do === 'string' && rest.do.startsWith('nightly-')) {
      if (!nightly) return { ok: false, error: 'this home cannot save itself', status: 409 }
      try { return { ok: true, ...await nightly.handle(rest) } } catch (err) { return refused(String(rest.do), err) }
    }
    if (typeof rest?.do === 'string' && rest.do.startsWith('genome-')) return handleGenomes(rest)
    if (typeof rest?.do === 'string' && rest.do.startsWith('mix-')) return mixing.handle(rest)
    if (typeof rest?.do === 'string' && rest.do.startsWith('catch-')) return catchUp(rest).catch((err) => refused(String(rest.do), err))
    if (typeof rest?.do === 'string' && rest.do.startsWith('trial-')) { const r = await trials().handle(rest); return rest.do === 'trial-file' ? signed(r) : r }
    if (rest?.do === 'temp-suggest') try { return suggestKeep(rest) } catch (err) { return refused(String(rest.do), err) }
    if (typeof rest?.do === 'string' && rest.do.startsWith('caretaker-')) try { return await handleHome(rest, id) } catch (err) { return refused(String(rest.do), err) }
    if (rest?.do === 'temp-get' || rest?.do === 'temp-rule' || rest?.do === 'temp-sweep') try { return await tempHouse(rest) } catch (err) { return refused(String(rest.do), err) }
    if (typeof rest?.do === 'string' && rest.do.startsWith('training-')) try { return { ok: true, training: await trainings().handle(rest as unknown as Parameters<Trainings['handle']>[0]) } } catch (err) { return refused(String(rest.do), err) }
    if (rest?.do === 'family-get' || rest?.do === 'costs-get' || rest?.do === 'costs-days' || rest?.do === 'lab-set' || rest?.do === 'zone-set') return handleHouse(rest)
    if (typeof rest?.do === 'string' && rest.do.startsWith('project-')) return handleProjects(rest, id)
    if (rest?.do === 'evolution-rules') try { setRules(o.roots.keeperData, rest); return { ok: true } } catch (err) { return failed('evolution-rules', err) }
    if (typeof rest?.do === 'string' && rest.do.startsWith('connection-')) {
      if (!o.connections) return { ok: false, error: 'connections are not kept on this host' }
      // one of a paired computer, as the web app of the house says it is: it lives there, and its way in is kept there
      const { far, ...plain } = rest
      if (far !== undefined) {
        if (!o.models || id < FAR_BASE || !isObj(far) || typeof far.host !== 'string' || !/^h\d{1,6}$/.test(far.host) || typeof far.life !== 'number' || !Number.isSafeInteger(far.life) || !(far.mark === undefined || (typeof far.mark === 'string' && /^[0-9a-f]{64}$/.test(far.mark)))) return { ok: false, status: 400, error: 'that is not a creature of a paired computer' }
        const there: Home = { id, life: far.life, over: false, home: '', owner: { uid: -1, gid: -1 }, data: '', relay: null, far: { ...(far.mark ? { mark: far.mark } : {}) } }
        const r = await handleConnections(o.connections, () => [...living(), there], plain, id, o.clock, { port: o.models.relayPort, models: o.models.dir })
        if (r.ok && plain.do === 'connection-give' && plain.give === true) setFarHost(o.models.dir, id, far.host)
        return r
      }
      return ids().includes(id) ? handleConnections(o.connections, living, rest, id, o.clock, o.models && { port: o.models.relayPort, models: o.models.dir }) : { ok: false, status: 404, error: 'no such creature' }
    }
    if (rest?.do === 'creature-new') {
      if (o.accounts) sweep(o.accounts)
      const { home, ...said } = rest
      if (home !== undefined) try {
        if (home !== true || 'from' in said || said.runtime !== 'container' || said.temp !== undefined || said.mode !== 'with' || said.lifespanDays !== null || (cmd as Record<string, unknown>).creature !== undefined) throw new Refused(400, 'the one that looks after the home is somebody new with no set end, in a container of its own')
        const first = await handleOne({ firstMessage: HOME_FIRST, ...said, do: 'creature-new' }, HOME_LOOK)
        if (first.ok) await makeHome({ creature: first.creatureId!, life: first.lifeId! })
        return first
      } catch (err) { return failed('a birth', err) }
      const { runtime, from, may, heir, ...n } = said
      try {
        const of = parseCopy(from)
        if (n.temp !== undefined && (of || (id === 1 && runtime !== 'container'))) throw new Refused(400, of ? 'a copy is not here for some work' : 'one that is here for some work gets a place of its own')
        if (of && may !== undefined) throw new Refused(400, 'a copy may do what the one it is of may')
        if (of) return id === 1 && (cmd as Record<string, unknown>).creature === undefined ? await newCopy(of, runtime, n) : { ok: false, status: 400, error: 'a copy gets a place of its own' }
        if (readRegistry(o.roots.keeperData).some((c) => c.id === id && c.copy)) throw new Refused(409, 'only copies live there')
      } catch (err) { return failed('a copy', err) }
      let seed: Seed | undefined
      try {
        const back = parseBack(from)
        if (back) return (cmd as Record<string, unknown>).creature === undefined && runtime === undefined && may === undefined ? await bringBack(back, n) : { ok: false, status: 400, error: 'who is brought back has a place already: leave out creature, runtime and may' }
      } catch (err) { return failed('a birth', err) }
      if (from !== undefined) try { seed = inColour(await seedFrom(from)) } catch (err) { return failed('a birth', err) }
      else if (look) seed = { genes: { look: look.body }, parents: [], generation: 1, colours: look.colours }
      // a parent without a number is from a file, also as one side of a mix
      const brought = seed?.parents.some((p) => p.creature === null) ?? false
      // what the person who wakes it lets it do from the start, though it is from a file
      if (may !== undefined && !(brought && Array.isArray(may) && may.every((x) => OFF.includes(x)))) return { ok: false, status: 400, error: 'may must be a list of internet and commands, for someone from a file' }
      const born = (env: HelperEnv, at: number): HelperEnv => (seed ? { ...env, seed, ...(brought ? unbound(at, 'file', undefined, may as Off[] | undefined, seed.strange) : {}) } : env)
      if (seed?.strange) try { o.binder!.mayHouse(runtime === 'container' ? null : id, seed.strange, (may as Off[] | undefined) ?? []) } catch (err) { return failed('a birth', err) }
      if (runtime !== undefined && runtime !== 'bare' && runtime !== 'container') return { ok: false, error: 'runtime must be bare or container' }
      if (runtime === 'container' && (cmd as Record<string, unknown>).creature === undefined) {
        if (heir === undefined) return inNewPlace(n, born)
        let handed: Handed
        try {
          const h = heirOf(heir)
          thinks(n.model as string | undefined)
          handed = await handOver(h)
        } catch (err) { return failed('a birth', err) }
        // the files of the one before come along, and with them what may be done with a stranger's
        const strange = handed.pack ? o.binder?.strangeOf((heir as Heir).of) : undefined, off = strange ? o.binder!.offOf((heir as Heir).of) : []
        const r = await inNewPlace(n, (env, at) => ({ ...born(env, at), ...(strange ? unbound(at, 'file', undefined, OFF.filter((x) => !off.includes(x)), strange) : {}), handed }))
        if (!r.ok && handed.pack) rmSync(handed.pack, { force: true })
        return r
      }
      if (id === 1) return runtime === 'container' ? { ok: false, error: 'creature 1 lives bare' } : run(1, n, born(await asked(n.model, n.limit, envFor(1)!), 1))
      // a new life where a container creature lived before
      if (runtime === 'bare') return { ok: false, error: `creature ${id} lives in a container` }
      const env = envFor(id)
      if (!env) return { ok: false, error: 'no such creature' }
      const r = await run(id, n, born(await asked(n.model, n.limit, env), id))
      return r.ok ? { ...r, creatureId: id } : r
    }
    if (rest?.do === 'birth-drop') return inTurn(id, async () => dropBirth(id))
    let env = envFor(id)
    if (!env) return { ok: false, error: 'no such creature' }
    if (rest?.do === 'creature-model') env = await asked(rest.model, rest.limit, env)
    if (rest?.do === 'creature-model' && env.mind) {
      const { mind } = env, there = env
      // back to Claude: with the sign-in of the house, where it has none
      if (rest.model === CLAUDE) try {
        const login = envSecret(mind.readEnv()) ? null : houseLogin()
        if (login) { if (o.models && givenTo(o.models.dir, id)) mind.writeEnv(envWith(mind.readEnv(), login.kind, login.secret)); else env.claude?.take(login) }
      } catch (err) { return failed('creature-model', err) }
      return inTurn(id, async () => handle(rest, { ...there, mind: { ...mind, asleep: await asleep(id, there) } }))
    }
    if (rest?.do === 'wake-now' && o.models) try {
      const why = await noMoney(o.models.dir, id)
      if (why) throw new Refused(409, why)
    } catch (err) { return failed('wake-now', err) }
    const what = typeof rest?.do === 'string' ? rest.do : ''
    if (what === 'creature-end') try { notHome(id, 'its life cannot be ended') } catch (err) { return refused(what, err) }
    if (what.startsWith('bounds-')) return handleBounds(rest, id, env)
    if (what === 'room-set') try { return roomSet(id, rest) } catch (err) { return refused(what, err) }
    if (what === 'temp-keep' || what === 'temp-heard' || what === 'temp-step' || what === 'temp-end') try { return what === 'temp-keep' || what === 'temp-heard' ? await inTurn(id, () => tempOf(id, rest)) : await tempOf(id, rest) } catch (err) { return refused(what, err) }
    if (what === 'task-set' || what === 'task-step') try { return await inTurn(id, () => (what === 'task-set' ? taskSet(id, rest) : taskStep(id, rest))) } catch (err) { return refused(what, err) }
    if (['pause', 'resume', 'wake-now', 'lock-set', 'mode'].includes(what) || (what === 'settings' && isObj(rest.set) && 'onCall' in rest.set)) {
      const k = env.life?.keeperData, t = k === undefined ? null : readOnTask(k, readLives(k).find((l) => l.diedAt === null)?.lifeId)
      if (k !== undefined && t && (what === 'pause' ? rest.until === undefined : what === 'resume' && t.held)) return inTurn(id, async () => {
        // one that is gone is on pause already; one that is at a task stops where it is, and goes on with it
        const r = t.gone ? { ok: true } : await run(id, rest, env)
        if (!r.ok) return r
        const { held: _, ...now } = readOnTask(k, t.lifeId) ?? t
        keepOnTask(k, what === 'pause' ? { ...now, held: true } : now)
        return r
      })
      if (t) return { ok: false, status: 409, error: 'it only comes for tasks: give it one, or let it live here again first' }
    }
    if (what === 'copy-keep') return Object.keys(rest).length > 1 ? { ok: false, status: 400, error: 'copy-keep takes nothing else' } : copyKeep(id, env)
    if (o.accounts && what.startsWith('accounts-')) return handleOwn(o.accounts, rest, id, env)
    if (what === 'memory-forget') {
      const { marks, words, ...r } = await run(id, rest, env)
      if (!r.ok || !marks?.length) return r
      try { return { ...r, ...await forgetKin([owedBy(id, env, marks, words)]) } } catch (err) { console.error('a deleted memory could not be looked for in the others:', (err as Error).message); return { ...r, note: 'it is deleted here, but creatures that were born with it could not be asked' } }
    }
    if (what === 'genes-give') {
      const r = await run(id, rest, env)
      if (r.ok && r.genome && env.life && existsSync(trialsFile)) try {
        const life = typeof rest.life === 'number' ? rest.life : readLives(env.life.keeperData).find((l) => l.diedAt === null)?.lifeId ?? null
        const tests = trials().resultsOf(id, life, typeof rest.version === 'string' && rest.version !== 'now' ? rest.version : null)
        if (tests.length) r.genome = { ...r.genome, tests }
        const benchmarks = trials().benchedOf(id, life, typeof rest.version === 'string' && rest.version !== 'now' ? rest.version : null)
        if (benchmarks.length) {
          // a grade names the genes of this file only when it was taken by what the file is made of
          let still = benchmarks.map(() => false)
          try { still = await trials().stillOf(id, { ...(typeof rest.life === 'number' ? { life: rest.life } : {}), ...(typeof rest.version === 'string' && rest.version !== 'now' ? { version: rest.version } : {}) }, benchmarks) } catch (err) { console.error('whether its grades are of today could not be read:', (err as Error).message) }
          const mark = genesMark(r.genome.genes)
          r.genome = { ...r.genome, benchmarks: benchmarks.map((b, i) => (still[i] ? { ...b, genes: mark } : b)) }
        }
      } catch (err) { console.error('the tests of a creature could not be read:', (err as Error).message) }
      return signed(r, rest.life === undefined ? needsOf(id, env) : null)
    }
    return what.startsWith('claude-') ? claudeOf(rest, id, env) : run(id, rest, env)
  }

  /** Reads the prices of the saved models again: OpenRouter's, which change any day, and with `installed` also those that
   *  came with a new version of what is installed. Whether all could be read. */
  async function readPrices(installed = false): Promise<boolean> {
    const dir = o.models?.dir
    if (dir === undefined) return true
    let ok = true
    const of = (p: keyof typeof BASE) => readModels(dir).filter((m) => m.provider === p && m.money)
    for (const p of Object.keys(BASE) as (keyof typeof BASE)[]) {
      if ((p !== 'openrouter' && !installed) || !of(p).length) continue
      for (const key of new Set(of(p).map((m) => listKey(dir, p, m.id)))) {
        const mine = () => of(p).filter((m) => listKey(dir, p, m.id) === key)
        const found = await lookUp(p, [...new Set(mine().flatMap((m) => [m.modelId, m.deepId ?? []].flat()))], key, true).catch(() => null)
        if (!found) { ok = false; continue }
        // as they are now: one may have been changed meanwhile
        for (const m of mine()) try {
          const next = relist(m, found)
          if (isDeepStrictEqual(next, m)) continue
          saveModel(dir, next)
          if (next.thinks !== m.thinks) tellUsers(dir, m.id, 'read again')
        } catch (err) { console.error(`the price of model ${m.id} could not be saved:`, (err as Error).message) }
      }
    }
    return ok
  }

  return {
    envFor,
    /** The free model of this machine goes on or is started again, where there is one. */
    keepFree: async (): Promise<void> => { await free?.keep() },
    /** The sign-in with ChatGPT is renewed before it ends, where there is one. */
    keepPlan: async (): Promise<void> => { await plan?.hold() },
    handle: handleAny,
    ids,
    readPrices,
    /** Does that at the helper's start and once a day, or an hour after it failed. */
    async keepPrices(later: (fn: () => Promise<void>, ms: number) => void = (fn, ms) => void setTimeout(fn, ms)): Promise<void> {
      let failed = false
      const again = async (installed = false): Promise<void> => {
        const ok = await readPrices(installed)
        // not what the error says: it could hold an address
        if (!ok && !failed) console.error('the price list of openrouter could not be read; it is tried again every hour')
        failed = !ok
        later(() => again(), ok ? DAY_MS : HOUR_MS)
      }
      await again(true)
    },
    /** At the helper's start: this machine's own zone, by which a day begins, and a new word for asking the relay. */
    openDesk(): void {
      const { timeZone } = Intl.DateTimeFormat().resolvedOptions()
      if (o.models) saveDesk(o.models.dir, { timeZone: isZone(timeZone) ? timeZone : 'UTC', ask: randomBytes(32).toString('hex') })
    },
    /** At the helper's start: whoever was given a connection can reach it. */
    openConnections(): void { if (o.connections) letAllIn(o.connections, living()) },
    /** Every minute: energy a role gave for a day that is over is taken back. */
    /** Every few seconds: the experiment that runs goes on. */
    stepExperiments: async (): Promise<void> => { if (anyExperiments()) await experiments().tick() },
    /** Every half minute: a practice that is planned begins when its time has come. */
    stepTrials: async (): Promise<void> => { if (existsSync(trialsFile)) await trials().tick(); if (existsSync(trainingFile)) await trainings().tick() },
    /** Those who came here with a file sleep until they are let go on: until then nothing new begins with anybody. */
    held: (): boolean => moving?.held() ?? false,
    settleMove: async (): Promise<void> => { await moving?.settle() },
    /** Every minute: the whole home is saved away from here when its hour has come. */
    tidyPackages: (): void => packs.tidy(),
    stepNightly: async (): Promise<void> => { await nightly?.tick() },
    settleRoles: async (): Promise<void> => { if (anyRoles()) await roles().settle() },
    /** What waited for the end of a wake or sleep is done for each creature that is asleep now: a token and the restart it
     *  needs, and the end of its earlier model. At the helper's start, every creature gets its mind.json again, and one
     *  that died meanwhile loses its model. No creature waits for another. */
    /** What was switched off for a creature reaches it, and so does a new engine for one that cannot change its own. */
    keepBounds: async (): Promise<void> => { await o.binder?.keep(envFor, livesNow, asleep, inTurn) },
    settleMinds: async (start = false): Promise<void> => {
      if (!(moving?.held() ?? false)) try { shareClaude() } catch (err) { console.error('the Claude sign-in of the house:', (err as Error).message) }
      await Promise.all(ids().map((id) => settle(id, start)))
    },
    /** At the helper's start: a container creature's birth that was running is over, as creature 1's is. */
    abandonBirths(): void {
      clearCopies(o.roots.keeperData)
      for (const c of readRegistry(o.roots.keeperData)) {
        const h = envFor(c.id)!
        try { abandonBirth({ dataDir: h.dataDir, backupDir: h.backupDir, creatureHome: h.creatureHome, clock: h.clock, owner: h.owner!, ...h.life! }) } catch (err) { console.error(`birth state of creature ${c.id}:`, err) }
      }
    },
    /** The nightly version of every creature; with `age`, only of those whose newest one is older. What is left of deleting
     *  a memory is done first. Without a brain there is nothing to save: worth a word only if somebody lives there. */
    async backupAll(age = 0): Promise<void> {
      if (readOwed(o.roots.keeperData).length) await forgetKin().catch((err) => console.error('a deleted memory could not be looked for in the others:', (err as Error).message))
      await Promise.all(ids().map(async (id) => {
        const h = envFor(id)!
        if (!existsSync(join(h.dataDir, 'brain.db'))) {
          if (inhabited(h) !== false) console.error(`creature ${id} has no brain: nothing to back up`)
          return
        }
        let list: Index | null = null
        try { list = readIndex(h.backupDir) } catch { /* it is saved all the same */ }
        if (list?.forgotten.length) {
          const cut = list.forgotten.filter((f) => f.left.includes(BRAIN)), marks = cut.flatMap((f) => f.marks ?? [])
          const r = await run(id, { do: 'memory-forget' }, h)
          // one that was cut short: only now is it gone from its brain
          if (r.ok && marks.length) await forgetKin([owedBy(id, h, marks, cut.flatMap((f) => f.words ?? []))]).catch((err) => console.error('a deleted memory could not be looked for in the others:', (err as Error).message))
          if (!r.ok) console.error(`a deleted memory of creature ${id} is not gone everywhere yet:`, r.error)
        }
        if (age > 0 && Object.values(list?.versions ?? {}).some((v) => v.why === 'night' && h.clock() - v.at <= age)) return
        const r = await run(id, { do: 'backup', why: 'night' }, h)
        if (!r.ok) console.error(`backup of creature ${id} failed:`, r.error)
      }))
    },
    /** Whoever is kept as it is gets its mind back once a job, a day or a wake is over. Called every few seconds; one that is
     *  still at it is not asked again. */
    keepLocked: async (): Promise<void> => {
      await Promise.all(ids().map(async (id) => {
        const env = envFor(id)!
        if (keeping.has(id)) return
        try { if (!lockOf(env.backupDir) || inhabited(env) === false || (env.life && isOver({ ...env, ...env.life }))) return } catch { return } // readIndex said why
        keeping.add(id)
        try {
          const r = await run(id, { do: 'lock-keep' }, env)
          if (!r.ok && keepTrouble.get(id) !== r.error) console.error(`creature ${id} could not be kept as it is:`, r.error)
          if (r.ok) keepTrouble.delete(id); else keepTrouble.set(id, r.error ?? '')
        } finally { keeping.delete(id) }
      }))
    },
    /** Counts the nights that are over, for everyone who lives here, and lets their bodies grow. A new body is kept as a
     *  version. Called often: it does nothing until a night is over. */
    async growAll(): Promise<void> {
      const all = ids().flatMap((id) => {
        const env = envFor(id), life = env && nowLiving(env)
        if (!env?.life || !life || life.copyOf || isOver({ ...env, ...env.life })) return []
        try { return [{ id, env, life, keeperData: env.life.keeperData, was: readGrowth(env.backupDir) }] } catch { return [] } // readGrowth said why
      })
      const rules = readRules(o.roots.keeperData)
      // the same for all, whoever comes first
      const typical = ordinary(all.flatMap((c): Growth[] => (c.was ? [c.was] : [])))
      await Promise.all(all.map(async ({ id, env, life, keeperData, was }) => {
        const zone = (await handle({ do: 'settings-get' }, env)).timeZone ?? 'UTC'
        try {
          // it may have died meanwhile
          if (!nightOver(was, life.bornAt, zone, o.clock()) || nowLiving(env)?.lifeId !== life.lifeId) return
          mkdirSync(env.backupDir, { recursive: true })
          if (!grow({ dir: env.backupDir, events: join(keeperData, 'events.db'), bornAt: life.bornAt, life: life.lifespanDays, zone, rules, typical, kept: !mayChange(env.backupDir) }, o.clock())) return
        } catch (err) { return console.error(`the body of creature ${id} did not grow:`, (err as Error).message) }
        const r = await run(id, { do: 'backup', why: 'grew' }, env)
        if (!r.ok) console.error(`the new body of creature ${id} was not kept as a version:`, r.error)
      }))
    },
    /** each creature's end, checked: what came of it, for every creature */
    lifeCheckAll(): Promise<{ creature: number; ok: boolean; note?: string; error?: string }[]> {
      return Promise.all(ids().map(async (id) => {
        const r = await run(id, { do: 'life-check' }, envFor(id)!)
        return { creature: id, ok: r.ok, ...(r.note ? { note: r.note } : {}), ...(r.error ? { error: r.error } : {}) }
      }))
    },
  }
}
export type Steward = ReturnType<typeof makeSteward>
