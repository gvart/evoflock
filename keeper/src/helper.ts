import { ClaudeError, type ClaudeConnect, type ClaudeStatus } from './claude-auth.ts'
import { chmodSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { utcStamp } from './clock.ts'
import { brainState, checkCopy, copyBrain, endSignal, GaveWay, timeFor } from './brain-as.ts'
import { gitAs, readAs, removeAs, resolveOwner, writeAs, writeLongAs, type Owner } from './creature-fs.ts'
import { applyPatch, checkPatch, effectiveWith, Invalid, plainReason, type Patch, type Settings } from './settings.ts'
import { birth, checkDeath, checkNewLife, endNow, isOver, move, OVER, setMode, startBirth, talkRefusal, type LifeEnv, type LifeOps, type NewLife } from './lifecycle.ts'
import { checkProject, checkRel, homeAs, MAX_FILE, type ProjectInfo, type TreeEntry } from './home-files.ts'
import { checkGive, deliver, forget, give, Refused, thinksWith, waits, type MindHost, type MindLink, type ThinksWith } from './minds.ts'
import { CLAUDE, givenTo, isZone, type Limit, type ModelEntry } from './models.ts'
import type { Listed } from './prices.ts'
import { readLives, someoneLives } from './lives.ts'
import { addAccount, checkAccount, checkName, parseAccounts, removeAccount, views, type Account, type AccountView } from './accounts.ts'
import type { CentralFor } from './central-accounts.ts'

export type Command =
  | { do: 'pause' } | { do: 'resume' } | { do: 'wake-now' } | { do: 'message'; text: string } & Parcel
  | { do: 'limits'; weeklyShare?: number; fiveHourReserve?: number; weeklyReserve?: number }
  | { do: 'backup' } | { do: 'restore'; name: string }
  | { do: 'settings'; set: Patch } | { do: 'settings-get' }
  | { do: 'accounts-add'; account: Account } | { do: 'accounts-remove'; service: string; username: string } | { do: 'accounts-get' }
  | ({ do: 'creature-new' } & NewLife) | { do: 'creature-mode'; mode: 'alone' | 'with' } | { do: 'creature-end'; confirmName: string } | { do: 'life-check' }
  | { do: 'creature-model'; model: unknown; limit?: unknown } | { do: 'creature-model-get' }
  | { do: 'home-projects'; projects: string[] } | { do: 'home-tree'; project: string } | { do: 'home-file'; project: string; path: string }
/** What comes with a message from the chat: its number for the creature, its files by their ids, what it is about, what it answers. */
type Parcel = { n?: number; files?: { id: string; name: string; type: string; size: number }[]; about?: string; answers?: string }
export type HelperEnv = { dataDir: string; backupDir: string; creatureHome: string; service(action: 'stop' | 'start'): void; isEnabled(): boolean; clock: () => number; owner?: Owner
  /** The life cycle: where lives are kept and what only root can do. Without it, no creature can be woken here. */
  life?: { keeperData: string; livesDir: string; ops: LifeOps; setupData?: string }
  /** How the creature reaches Claude. Without it, Claude cannot be connected from here. */
  claude?: ClaudeConnect
  /** Which model it thinks with. Without it, none can be given here. */
  mind?: MindLink
  /** Whether an account is one from the list for all creatures: nobody has one of those from birth, or keeps it when dead. */
  central?: CentralFor }
/** The saved models of this host, answered by the steward. */
export type ModelCommand = { do: 'model-list' } | { do: 'model-add'; set: unknown } | { do: 'model-change'; id: string; set: unknown } | { do: 'model-remove'; id: string } | { do: 'model-test'; id: string }
  | { do: 'model-prices'; provider: string; modelId: string; id?: string; key?: string | null } | { do: 'model-spend' }
/** The accounts set up once for all creatures of this host, answered by the steward. */
export type AccountCommand = { do: 'account-list' } | { do: 'account-add'; account: unknown } | { do: 'account-change'; id: string; set: unknown } | { do: 'account-remove'; id: string }
  | { do: 'account-give'; id: string; creature: number; give: unknown }
/** What was spent with each model, in dollars, as the relay counts it: by the id of its entry, then by creature. `day` and
 *  `week` hold the open calls too; `held` is what of today and of this week is kept for last wakes; `broken` is what today's broken answers may have cost. */
export type Spent = Record<string, { day: number; week: number; held: { day: number; week: number }; open: number; broken: number; creatures: Record<string, { day: number; week: number }> }>
/** Connecting Claude, answered by handleClaude. */
export type ClaudeCommand = { do: 'claude-status'; force?: boolean } | { do: 'claude-use'; kind: unknown; secret: unknown }
  | { do: 'claude-login' } | { do: 'claude-code'; loginId: unknown; code: unknown } | { do: 'claude-disconnect' }
export type Result = { ok: boolean; error?: string; status?: number; waiting?: boolean; mind?: ThinksWith; model?: ModelEntry; models?: (ModelEntry & { usedBy: number[]; /** with money: the share of each, and when its life ends */ given?: { creature: number; limit?: Limit; lifeEnds?: number }[]; /** its money cannot be read: it can only be removed */ broken?: true })[]; listed?: Listed & { /** the list does not have it */ missing?: true; open?: true }; spend?: Spent; id?: string; lifeId?: number; creatureId?: number; claude?: ClaudeStatus; url?: string; loginId?: string; note?: string; settings?: Settings; timeZone?: string; overridden?: string[]; accounts?: AccountView[]
  account?: { id: string; service: string; username: string }; /** whom it was not done for */ who?: number[]; /** whose accounts.json was written */ wrote?: { creature: number; do: 'accounts-add' | 'accounts-remove' }[]
  shared?: { accounts: { id: string; service: string; username: string; note?: string; who: { creature: number; /** its file has another secret, note or name for it */ differs?: true; /** its file has it no more */ missing?: true }[]; /** who has an entry of its name that was not given from here */ others: number[] }[]
    creatures: { creature: number; /** its accounts.json is no list */ unreadable?: true }[]; /** the ones they made themselves */ own: { creature: number; service: string; username: string; note?: string }[] }
  projects?: ProjectInfo[]; entries?: TreeEntry[]; data?: string; size?: number; missing?: boolean; tooBig?: boolean }

const KEEP = 14
const KEEP_BEFORE_RESTORE = 5
const RESTORE_MS = 60_000 // a whole brain is written; it is stopped then, so nothing of its own can pause that
const MAX_TEXT = 4000
const MAX_REQUEST = 16 * 1024
const BACKUP_NAME = /^brain-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.db$/
const LIMIT_KEYS = ['weeklyShare', 'fiveHourReserve', 'weeklyReserve'] as const


function parse(cmd: unknown): Command {
  if (typeof cmd !== 'object' || cmd === null || Array.isArray(cmd)) throw new Invalid('command must be an object')
  const o = cmd as Record<string, unknown>
  const keys = Object.keys(o)
  const only = (allowed: string[]) => {
    const extra = keys.filter((k) => k !== 'do' && !allowed.includes(k))
    if (extra.length) throw new Invalid(`unexpected fields: ${extra.join(', ')}`)
  }
  switch (o.do) {
    case 'creature-new': return { do: 'creature-new', ...checkNewLife(o) }
    case 'creature-end':
      only(['confirmName'])
      if (typeof o.confirmName !== 'string' || o.confirmName.length > 200) throw new Invalid('confirmName must be its name')
      return { do: 'creature-end', confirmName: o.confirmName }
    case 'creature-mode':
      only(['mode'])
      if (o.mode !== 'alone' && o.mode !== 'with') throw new Invalid('mode must be alone or with')
      return { do: 'creature-mode', mode: o.mode }
    case 'creature-model': only(['model', 'limit']); return { do: 'creature-model', model: o.model, limit: o.limit }
    case 'life-check': only([]); return { do: o.do }
    case 'home-projects':
      only(['projects'])
      if (!Array.isArray(o.projects) || o.projects.length > 500) throw new Invalid('projects must be a list of folders')
      return { do: 'home-projects', projects: o.projects.map((p) => { try { return checkProject(p) } catch { throw new Invalid('no such project') } }) }
    case 'home-tree':
      only(['project'])
      try { return { do: 'home-tree', project: checkProject(o.project) } } catch { throw new Invalid('no such project') }
    case 'home-file':
      only(['project', 'path'])
      try { checkRel(o.path); return { do: 'home-file', project: checkProject(o.project), path: o.path as string } } catch (err) { throw new Invalid((err as Error).message) }
    case 'pause': case 'resume': case 'wake-now': case 'backup': case 'settings-get': case 'accounts-get': case 'creature-model-get':
      only([]); return { do: o.do }
    case 'message':
      only(['text', 'n', 'files', 'about', 'answers'])
      if (typeof o.text !== 'string' || (o.text.length === 0 && !(Array.isArray(o.files) && o.files.length)) || o.text.length > MAX_TEXT) throw new Invalid(`text must be a string of 1 to ${MAX_TEXT} characters`)
      return { do: 'message', text: o.text, ...parcel(o) }
    case 'restore':
      only(['name'])
      if (typeof o.name !== 'string') throw new Invalid('name must be a string')
      return { do: 'restore', name: o.name }
    case 'limits': {
      only([...LIMIT_KEYS])
      const out: Record<string, number> = {}
      for (const k of LIMIT_KEYS) {
        if (!(k in o)) continue
        const v = o[k]
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) throw new Invalid(`${k} must be a number from 0 to 1`)
        out[k] = v
      }
      return { do: 'limits', ...out }
    }
    case 'settings':
      only(['set'])
      return { do: 'settings', set: checkPatch(o.set) }
    case 'accounts-add':
      only(['account'])
      return { do: 'accounts-add', account: checkAccount(o.account) }
    case 'accounts-remove':
      only(['service', 'username'])
      return { do: 'accounts-remove', ...checkName(o.service, o.username) }
    default: throw new Invalid('unknown command')
  }
}

function parcel(o: Record<string, unknown>): Parcel {
  const isFile = (f: unknown) => { const v = (f ?? {}) as Record<string, unknown>; return typeof v.id === 'string' && /^[a-f0-9]{24}$/.test(v.id) && typeof v.name === 'string' && v.name.length <= 200 && typeof v.type === 'string' && v.type.length <= 60 && typeof v.size === 'number' }
  if (o.n !== undefined && !Number.isInteger(o.n)) throw new Invalid('n must be a number')
  if (o.files !== undefined && !(Array.isArray(o.files) && o.files.length <= 20 && o.files.every(isFile))) throw new Invalid('files must be files of the chat')
  for (const k of ['about', 'answers']) if (o[k] !== undefined && (typeof o[k] !== 'string' || (o[k] as string).length > 300)) throw new Invalid(`${k} must be up to 300 characters`)
  return Object.fromEntries(['n', 'files', 'about', 'answers'].filter((k) => o[k] !== undefined).map((k) => [k, o[k]]))
}

export function listBackups(backupDir: string): string[] {
  if (!existsSync(backupDir)) return []
  return readdirSync(backupDir).filter((f) => BACKUP_NAME.test(f)).sort()
}

async function backup(env: HelperEnv, owner: Owner): Promise<void> {
  const brain = join(env.dataDir, 'brain.db')
  if (brainState(brain) === 'missing') throw new Invalid('brain.db does not exist')
  mkdirSync(env.backupDir, { recursive: true })
  const target = join(env.backupDir, `brain-${utcStamp(env.clock())}.db`)
  await copyBrain(owner, brain, target)
  for (const old of listBackups(env.backupDir).slice(0, -KEEP)) rmSync(join(env.backupDir, old), { force: true })
}

const NOT_STARTED = 'creature.service is not enabled, so it was not started'

/** Returns a note when the engine was left stopped. */
async function restore(env: HelperEnv, owner: Owner, name: string): Promise<string | undefined> {
  if (name.includes('/') || name.includes('..') || !listBackups(env.backupDir).includes(name)) throw new Invalid('no such backup')
  const source = join(env.backupDir, name)
  const brain = join(env.dataDir, 'brain.db')
  const state = brainState(brain)
  const fd = openSync(source, 'r')
  try { await checkCopy(owner, brain, fd) } catch (err) {
    console.error(`backup ${name} was not restored:`, (err as Error).message)
    throw new Invalid(`${err instanceof Invalid ? err.message : 'backup failed its integrity check'}; nothing was changed`)
  } finally { closeSync(fd) }
  let failure: unknown, moved = ''
  try {
    env.service('stop')
    if (state === 'file') {
      const keep = join(env.backupDir, `before-restore-${utcStamp(env.clock())}.db`)
      // what does not answer is kept as it is
      try { await copyBrain(owner, brain, keep) } catch (err) { if (err instanceof GaveWay) throw err; move(brain, keep); moved = keep }
      const olds = readdirSync(env.backupDir).filter((f) => /^before-restore-.*\.db$/.test(f)).sort().slice(0, -KEEP_BEFORE_RESTORE)
      for (const old of olds) rmSync(join(env.backupDir, old), { force: true })
    }
    const fd = openSync(source, 'r')
    try { await writeLongAs(owner, env.dataDir, brain, fd, timeFor(fstatSync(fd).size, RESTORE_MS), endSignal(brain)) } catch (err) { if (moved) move(moved, brain); throw err } finally { closeSync(fd) }
    removeAs(owner, env.dataDir, brain + '-wal')
    removeAs(owner, env.dataDir, brain + '-shm')
    // what it was given last, not what it had when the backup was made
    const mind = mindHost(env, owner)
    if (mind) tell(() => deliver(mind))
  } catch (err) {
    failure = err
  }
  // never start a creature that is not enabled: before birth the brain must not come alive
  let note: string | undefined
  try {
    if (env.isEnabled()) env.service('start')
    else note = NOT_STARTED
  } catch (err) {
    failure ??= err
  }
  if (failure) throw failure
  return note
}

function limits(env: HelperEnv, owner: Owner, patch: Record<string, number>): void {
  const path = join(env.dataDir, 'control', 'limits.json')
  writeAs(owner, env.dataDir, path, JSON.stringify({ ...readObject(owner, env, path), ...patch }))
}

function readObject(owner: Owner, env: HelperEnv, path: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(readAs(owner, env.dataDir, path))
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) return parsed as Record<string, unknown>
  } catch { /* missing or unreadable */ }
  return {}
}

// The names the owner gave its own profiles: on the keeper's side, never in limits.json, which the creature reads.
const namesFile = (env: HelperEnv) => (env.life ? join(env.life.keeperData, 'profile-names.json') : null)
function readNames(env: HelperEnv): Record<string, string> {
  const f = namesFile(env)
  if (!f) return {}
  try {
    const v: unknown = JSON.parse(readFileSync(f, 'utf8'))
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, n]) => typeof n === 'string')) as Record<string, string> : {}
  } catch { return {} }
}

function settings(env: HelperEnv, owner: Owner, set: Patch): void {
  const path = join(env.dataDir, 'control', 'limits.json')
  const config = readObject(owner, env, join(env.dataDir, 'config.json'))
  const r = applyPatch(config, readObject(owner, env, path), readNames(env), set)
  const f = namesFile(env)
  if (r.names && f) {
    const tmp = `${f}.tmp`
    writeFileSync(tmp, JSON.stringify(r.names), { mode: 0o640 })
    renameSync(tmp, f)
  }
  writeAs(owner, env.dataDir, path, JSON.stringify(r.limits))
  const mind = set.models ? mindHost(env, owner) : null
  if (mind && givenTo(mind.dir, mind.creature)?.model === CLAUDE) tell(() => deliver(mind))
}

/** Runs what gives a creature its model. The page gets our own words; what the system said, with its paths, goes to the log. */
function tell<T>(fn: () => T): T {
  try { return fn() } catch (err) {
    if (err instanceof Invalid) throw err
    console.error('a model could not be given:', err instanceof Error ? err.message : err)
    throw new Refused(500, 'its model could not be read or saved; the log has the details')
  }
}

export function mindHost(env: HelperEnv, owner: Owner): MindHost | null {
  const ops = env.life?.ops
  const running = () => (ops ? ops.mayRun?.() ?? ops.active() : false)
  return env.mind ? {
    ...env.mind, owner, dataDir: env.dataDir,
    claude: () => effectiveWith(readObject(owner, env, join(env.dataDir, 'config.json')), readObject(owner, env, join(env.dataDir, 'control', 'limits.json'))).settings.models,
    lifeEnds: () => {
      const data = env.life?.keeperData
      return data === undefined || someoneLives(data) === null ? undefined : readLives(data).find((l) => l.diedAt === null)?.diesAt ?? null
    },
    // the same folder for creature 1 and for one in a container
    knowsMoney: (format) => {
      const engine = join(env.creatureHome, 'engine')
      // the file that came with it: any other format than chat came later than money
      const file = format && format !== 'chat' ? 'src/adapter/gateway.ts' : 'src/purse.ts'
      if (!statSync(join(engine, file), { throwIfNoEntry: false })?.isFile()) return false
      // the guard can put back the version with this tag; without one it puts back nothing. The repo is the creature's own: not waited for long
      const git = (...args: string[]) => gitAs(owner, 5000)(['-C', engine, '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', ...args])
      // a number: git itself said no, as it would to the guard
      try { git('rev-parse', '--verify', '--quiet', 'refs/tags/last-good') } catch (err) { return typeof (err as { status?: unknown }).status === 'number' }
      try { git('cat-file', '-e', `refs/tags/last-good:${file}`); return true } catch { return false }
    },
    running, enabled: () => env.isEnabled(),
    restart: () => {
      let failed: unknown
      // whatever came of the stop, it must not stay down
      if (running()) try { env.service('stop') } catch (err) { failed = err }
      try { env.service('start') } catch (err) { failed ??= err }
      if (failed) throw failed
      if (!running()) throw new Error('it did not start')
    },
  } : null
}
/** Whether somebody lives there, by the record a creature cannot change; null when that cannot be read. */
export const inhabited = (env: HelperEnv): boolean | null => !env.life || someoneLives(env.life.keeperData)

function settingsGet(env: HelperEnv, owner: Owner): Result {
  const config = readObject(owner, env, join(env.dataDir, 'config.json'))
  const { settings, overridden } = effectiveWith(config, readObject(owner, env, join(env.dataDir, 'control', 'limits.json')), readNames(env))
  const timeZone = isZone(config.timeZone) ? config.timeZone : Intl.DateTimeFormat().resolvedOptions().timeZone
  return { ok: true, settings, timeZone, overridden }
}

const ACCOUNTS = 'accounts.json'

function readAccounts(env: HelperEnv, owner: Owner): Account[] {
  // missing ('' from readAs), too large or not JSON: empty, so the next add replaces it whole.
  // Any other failure (EACCES, EIO, a folder) fails the command: treating it as empty would wipe the list on add.
  let raw: string
  try { raw = readAs(owner, env.creatureHome, join(env.creatureHome, ACCOUNTS)) } catch (err) {
    if (err instanceof Error && /is over 1 MB|ENOENT/.test(err.message)) return []
    throw err
  }
  return parseAccounts(raw)
}

/** The whole list, as the creature, readable only by it. */
function writeAccounts(env: HelperEnv, owner: Owner, list: Account[]): void {
  writeAs(owner, env.creatureHome, join(env.creatureHome, ACCOUNTS), JSON.stringify(list, null, 2) + '\n', 0o600)
}

/** The birth started last, for whoever needs to wait for it. */
export let lastBirth: Promise<void> | null = null

function lifeEnv(env: HelperEnv, owner: Owner): LifeEnv {
  if (!env.life) throw new Invalid('the life cycle is not set up on this helper')
  const mind = mindHost(env, owner)
  return {
    dataDir: env.dataDir, backupDir: env.backupDir, creatureHome: env.creatureHome, clock: env.clock, owner, ...env.life, ...(env.central ? { central: env.central } : {}),
    ...(mind ? { mind: { born: (n, diesAt) => tell(() => { forget(mind); give({ ...mind, lifeEnds: () => diesAt }, n.model, n.limit) }), died: () => forget(mind) } } : {}),
  }
}

/** The answer for a command that failed. What is not in our own words goes to the log, its end first of all: a program's
 *  error starts with the whole command. */
export function failed(what: string, err: unknown): Result {
  if (!(err instanceof Invalid)) console.error(`${what} failed:`, (err instanceof Error ? err.message : String(err)).slice(-2000))
  return { ok: false, error: plainReason(err), ...(err instanceof Refused ? { status: err.status } : {}) }
}

export async function handle(cmd: unknown, env: HelperEnv): Promise<Result> {
  let c: Command
  try { c = parse(cmd) } catch (err) { return failed('a command', err) }
  const control = join(env.dataDir, 'control')
  const put = (owner: Owner, path: string, data: string) => writeAs(owner, env.dataDir, path, data)
  let note: string | undefined
  let id: string | undefined
  try {
    const owner = env.owner ?? resolveOwner(env.dataDir)
    if ((c.do === 'backup' || c.do === 'restore') && env.life && isOver({ ...env, ...env.life })) throw new Invalid(OVER)
    switch (c.do) {
      case 'pause': put(owner, join(control, 'pause'), ''); break
      case 'resume': removeAs(owner, env.dataDir, join(control, 'pause')); break
      case 'wake-now': put(owner, join(control, 'wake-now'), ''); break
      case 'message': {
        // Talk is closed while it lives on its own, and when nobody lives here
        const closed = env.life ? talkRefusal(lifeEnv(env, owner)) : null
        if (closed) throw new Invalid(closed)
        id = `${env.clock()}-${randomBytes(4).toString('hex')}`; put(owner, join(control, 'inbox', `${id}.json`), JSON.stringify({ ...c, do: undefined })); break
      }
      case 'limits': { const { do: _do, ...patch } = c; limits(env, owner, patch as Record<string, number>); break }
      case 'backup': await backup(env, owner); break
      case 'restore': note = await restore(env, owner, c.name); break
      case 'settings': settings(env, owner, c.set); break
      case 'settings-get': return settingsGet(env, owner)
      case 'accounts-add': writeAccounts(env, owner, addAccount(readAccounts(env, owner), { ...c.account, by: 'maker' })); break
      case 'accounts-remove': writeAccounts(env, owner, removeAccount(readAccounts(env, owner), c.service, c.username)); break
      case 'accounts-get': return { ok: true, accounts: views(readAccounts(env, owner)) }
      case 'creature-new': {
        const le = lifeEnv(env, owner)
        const { do: _do, ...n } = c
        if (n.model !== undefined) {
          if (!env.mind) throw new Invalid('no model can be given here')
          checkGive(env.mind.dir, n.model, n.limit, env.mind.has)
          // a birth is on Claude anyway
          if (n.model === CLAUDE) delete n.model
        }
        const lifeId = await startBirth(le, n)
        // a birth clones and installs the engine: longer than a command may wait, so it runs on its own
        lastBirth = new Promise<void>((resolve) => setImmediate(resolve)).then(() => birth(le, n, lifeId))
        return { ok: true, lifeId }
      }
      case 'creature-model': {
        const mind = mindHost(env, owner)
        if (!mind) throw new Invalid('no model can be given here')
        const lives = inhabited(env)
        if (lives === null) throw new Refused(500, 'the record of who lives here cannot be read')
        if (!lives) throw new Refused(409, 'nobody lives here')
        return tell(() => { give(mind, c.model, c.limit); return { ok: true, ...(waits(mind) ? { waiting: true } : {}) } })
      }
      case 'creature-model-get': {
        const { mind } = env
        if (!mind) throw new Invalid('no model can be given here')
        return { ok: true, mind: inhabited(env) === false ? { model: null, limit: null, waiting: false, before: null } : tell(() => thinksWith(mind)) }
      }
      case 'creature-mode': setMode(lifeEnv(env, owner), c.mode); break
      case 'creature-end': return { ok: true, lifeId: await endNow(lifeEnv(env, owner), c.confirmName) }
      case 'life-check': note = await checkDeath(lifeEnv(env, owner)); break
      // read-only, as the creature: its projects, a project's files, one file
      case 'home-projects': return { ok: true, projects: homeAs(owner, { op: 'info', home: env.creatureHome, projects: c.projects }) as ProjectInfo[] }
      case 'home-tree': {
        const entries = homeAs(owner, { op: 'tree', home: env.creatureHome, project: c.project }) as TreeEntry[] | null
        return entries ? { ok: true, entries } : { ok: true, missing: true }
      }
      case 'home-file': {
        const r = homeAs(owner, { op: 'read', home: env.creatureHome, project: c.project, parts: checkRel(c.path), max: MAX_FILE })
        if (r === null) return { ok: true, missing: true }
        if (Buffer.isBuffer(r)) return { ok: true, data: r.toString('base64'), size: r.length }
        return { ok: true, tooBig: true, size: (r as { size: number }).size }
      }
    }
    return { ok: true, ...(note ? { note } : {}), ...(id ? { id } : {}) }
  } catch (err) {
    return failed(c.do, err)
  }
}

/** One JSON line in, one JSON line out, per connection. */
/** Connecting Claude: these wait on a call to Claude, so they are answered on their own. The secret and
 *  the sign-in code go in; only a status, a sign-in link and its id come out. */
export async function handleClaude(cmd: unknown, env: HelperEnv): Promise<Result> {
  try {
    const o = (cmd && typeof cmd === 'object' ? cmd : {}) as Record<string, unknown>
    const only = (keys: string[]) => {
      const extra = Object.keys(o).filter((k) => k !== 'do' && !keys.includes(k))
      if (extra.length) throw new ClaudeError(`unexpected fields: ${extra.join(', ')}`)
    }
    if (!env.claude) throw new ClaudeError('Claude cannot be connected from this helper')
    const c = env.claude
    switch (o.do) {
      case 'claude-status':
        only(['force'])
        if (o.force !== undefined && typeof o.force !== 'boolean') throw new ClaudeError('force must be true or false')
        return { ok: true, claude: await c.status(o.force === true) }
      case 'claude-use': only(['kind', 'secret']); return { ok: true, claude: await c.use(o.kind, o.secret) }
      case 'claude-disconnect': only([]); return { ok: true, claude: c.disconnect() }
      case 'claude-login': { only([]); const l = await c.startLogin(); return { ok: true, url: l.url, loginId: l.loginId } }
      case 'claude-code':
        only(['loginId', 'code'])
        if (typeof o.loginId !== 'string') throw new ClaudeError('loginId must be text')
        return { ok: true, claude: await c.finishLogin(o.loginId, o.code) }
      default: throw new ClaudeError('unknown command')
    }
  } catch (err) {
    // messages written here and in claude-auth.ts never hold what was sent; any other could
    return { ok: false, error: err instanceof ClaudeError ? err.message : 'the helper could not do that' }
  }
}

export function startHelper(opts: { socketPath: string; env: HelperEnv; claudeWaitMs?: number
  /** answers every command in place of `env`: the steward, which routes each to its creature */
  dispatch?: (cmd: unknown) => Promise<Result> }): Promise<Server> {
  rmSync(opts.socketPath, { force: true })
  const server = createServer((socket) => {
    let buf = ''
    let done = false
    const reply = (r: Result) => { if (!done) { done = true; socket.end(JSON.stringify(r) + '\n') } }
    socket.setEncoding('utf8')
    socket.setTimeout(10_000, () => socket.destroy())
    socket.on('error', () => { /* client went away */ })
    socket.on('data', (chunk: string) => {
      if (done) return
      buf += chunk
      const nl = buf.indexOf('\n')
      if (nl >= 0 && nl <= MAX_REQUEST) {
        let cmd: unknown
        try { cmd = JSON.parse(buf.slice(0, nl)) } catch { return reply({ ok: false, error: 'invalid JSON' }) }
        const what = (cmd as { do?: unknown } | null)?.do
        if (opts.dispatch) {
          // stopping a container, or calling Claude, takes longer than a command usually may; the test of a model has 3 minutes;
          // a backup ends by itself, after a time that fits the size of the brain
          socket.setTimeout(what === 'backup' || what === 'restore' ? 0 : what === 'model-test' ? 230_000 : opts.claudeWaitMs ?? 120_000, () => socket.destroy())
          return void opts.dispatch(cmd).then(reply, (err) => reply(failed('a command', err)))
        }
        if (typeof what === 'string' && what.startsWith('claude-')) {
          // a call to Claude, or a sign-in, takes longer than a command may usually wait
          socket.setTimeout(opts.claudeWaitMs ?? 120_000, () => socket.destroy())
          return void handleClaude(cmd, opts.env).then(reply)
        }
        return void handle(cmd, opts.env).then(reply)
      }
      if (buf.length > MAX_REQUEST) reply({ ok: false, error: 'request too large' })
    })
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(opts.socketPath, () => {
      try { chmodSync(opts.socketPath, 0o660) } catch (err) { return reject(err) }
      resolve(server)
    })
  })
}
