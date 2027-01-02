import { ownZone } from './zone.ts'
import { ClaudeError, type ClaudeConnect, type ClaudeStatus } from './claude-auth.ts'
import { chmodSync, lstatSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { gitAs, readAs, removeAs, resolveOwner, writeAs, writeTextLongAs, type Owner } from './creature-fs.ts'
import { applyPatch, checkPatch, effectiveWith, Invalid, plainReason, type Patch, type Settings } from './settings.ts'
import { birth, checkDeath, checkNewLife, currentLife, DAY_FILE, endCopy, endNow, isOver, OVER, setMode, startBirth, talkRefusal, toldFamily, type LifeEnv, type Handed, type LifeOps, type NewLife, type Seed } from './lifecycle.ts'
import { checkProject, checkRel, DRAFTS, homeAs, homeLater, MAX_FILE, MAX_FOLDERS, WORK, type HomeDraft, type ProjectInfo, type TreeEntry } from './home-files.ts'
import { checkGive, deliver, forget, give, NoMind, Refused, thinksWith, waits, type Lacking, type MindHost, type MindLink, type ThinksWith } from './minds.ts'
import type { FreeView } from './free-model.ts'
import type { PlanView } from './chatgpt.ts'
import type { Offer } from './look.ts'
import { CLAUDE, givenTo, isZone, setLab, type Limit, type ModelEntry } from './models.ts'
import type { FarEntry } from './far.ts'
import type { Listed } from './prices.ts'
import { readLives, someoneLives } from './lives.ts'
import type { HomeAnswer } from './home.ts'
import type { TempAnswer } from './temporary.ts'
import { addAccount, checkAccount, checkName, parseAccounts, removeAccount, views, type Account, type AccountView } from './accounts.ts'
import type { CentralFor } from './central-accounts.ts'
import { parcel, type Parcel } from './parcel.ts'
import { answer, parseBody, type BodyCommand } from './evolution.ts'
import type { ConnectionAnswer } from './connections.ts'
import type { AccessAnswer } from './access.ts'
import type { AskAnswer } from './asks.ts'
import type { DoorAnswer } from './door-ask.ts'
import type { HouseFile } from './moving.ts'
import type { Copy, NightlyView } from './nightly.ts'
import type { PackAnswer } from './shared-packages.ts'
import type { BoundsView } from './bounds-set.ts'
import type { Cost, Stretch } from './projects.ts'
import type { RoleAnswer } from './roles.ts'
import type { ExperimentAnswer } from './experiments.ts'
import { checkUntil, pause, resume, type PauseEnv } from './pause.ts'
import type { Words } from './words.ts'
import { finish, forgetMemory, goBack, OPENS_BRAIN, parseVersion, save, setVersion, TAKES_LONG, type VersionCommand } from './versions.ts'

import { CHANGES_IT, keepAsItIs, LOCK_FILE, lockOf, NEVER, parseLock, setLock, type LockCommand } from './lock.ts'
import { getGenes, giveGenes, parseGenesCommand, type GenesCommand } from './genes-read.ts'
import { MAX_GENOME, type GenesView, type Genome } from './genes.ts'
import type { Origin } from './evoflock.ts'
import type { BroughtFile, Looked } from './brought.ts'
import type { Checked, Shown } from './genomes.ts'
import type { Costs, Estimate, SpentDays } from './lab.ts'
import type { Family } from './family.ts'
import type { CatchAnswer } from './catch-up.ts'
import type { MixAnswer, MixCommand } from './mixing.ts'
import type { TrainingAnswer } from './trainings.ts'
import type { TrialAnswer } from './trials.ts'
import { wentWrong } from './full.ts'

export { listBackups } from './version-list.ts'

export type Command =
  | { do: 'pause'; /** when it ends by itself; null or left out: when you say so */ until?: number | null } | { do: 'resume' } | { do: 'wake-now' } | /** its person has just told it who it comes from */ { do: 'family-told' } | { do: 'message'; text: string } & Parcel
  | { do: 'limits'; weeklyShare?: number; fiveHourReserve?: number; weeklyReserve?: number }
  | { do: 'backup'; why?: 'night' | 'grew' } | { do: 'restore'; name: string }
  | { do: 'settings'; set: Patch } | { do: 'settings-get' }
  | { do: 'accounts-add'; account: Account } | { do: 'accounts-remove'; service: string; username: string } | { do: 'accounts-get' }
  | ({ do: 'creature-new' } & NewLife) | { do: 'creature-mode'; mode: 'alone' | 'with' } | { do: 'creature-end'; confirmName: string; /** only from the helper itself, never from a page */ sure?: true; /** its work was done, and it leaves (temporary.ts) */ left?: true } | { do: 'life-check' } | /** one whose birth failed: out of the list */ { do: 'birth-drop' }
  | { do: 'creature-model'; model: unknown; limit?: unknown } | { do: 'creature-model-get' }
  | { do: 'home-folders' } | { do: 'home-drafts' } | { do: 'home-projects'; projects: string[] } | { do: 'home-tree'; project: string } | { do: 'home-file'; project: string; path: string }
  | VersionCommand | GenesCommand | BodyCommand | LockCommand
export type HelperEnv = { dataDir: string; backupDir: string; creatureHome: string; service(action: 'stop' | 'start'): void; isEnabled(): boolean; clock: () => number; owner?: Owner
  /** The life cycle: where lives are kept and what only root can do. Without it, no creature can be woken here. */
  life?: { keeperData: string; livesDir: string; ops: LifeOps; setupData?: string }
  /** How the creature reaches Claude. Without it, Claude cannot be connected from here. */
  claude?: ClaudeConnect
  /** Which model it thinks with. Without it, none can be given here. */
  mind?: MindLink
  /** Whether an account is one from the list for all creatures: nobody has one of those from birth, or keeps it when dead. */
  central?: CentralFor
  /** The names of all others, here and on the boards: none of them goes along with its genes. */
  others?: () => Promise<string[]>
  /** The marks of memories that were deleted for good since this helper started. */
  gone?: () => ReadonlySet<string>
  /** How a memory that is being deleted was worded where it came from: its record may have it when its brain does not. */
  words?: Words[]
  /** Whom a new creature is born from, for the birth that is asked for. */
  seed?: Seed
  /** at a birth: what it takes over from another */
  handed?: Handed
  /** The same for a copy the lab makes: what it spends is the lab's money too. */
  lab?: true
  /** Takes back every connection that was given to its place. */
  disconnect?: () => void
  /** Gives a new one all it may use, or what the one it is a copy of has. */
  unbound?: () => Promise<void>; /** what is switched off for it */ offNow?: () => string[] }
/** The files that an agent brings. `mark`: a yes names it, so that it is for these files alone. */
export type Brings = { files: Looked[]; mark: string; /** made in this house: a person can let it take them along */ ours: boolean; /** else whose they are: they come along only with a stricter yes, and never where the internet is */ stranger?: string; /** what the version before this one brought, where it lies here */ before?: { version: number; files: BroughtFile[] } }
/** The .genome files that were brought, answered by the steward. */
export type GenomeCommand = { do: 'genome-list' } | /** whose on evoflock.com these are, once the site said it */ { do: 'genome-account'; maker: string; agent: string; account: string } | { do: 'genome-add'; genome: unknown; /** where on evoflock.com it came from */ from?: Origin; /** the agent of this house that wrote it as a draft */ wrote?: number } | { do: 'genome-get'; id: string } | { do: 'genome-remove'; id: string } | /** the files it brings, each looked into; and one of them */ { do: 'genome-files'; id: string } | { do: 'genome-file'; id: string; n: number } | { do: 'genome-give'; id: string; with?: unknown; name?: string; by?: string; licence?: string; edition?: number; /** which of its files go along: {mark, take} */ files?: unknown } | /** the contents of one file, by its checksum */ { do: 'genome-piece'; sha256: string } | { do: 'genome-piece-add'; sha256: string; data: string }
/** Of more than one creature, answered by the steward: a mix, the family tree, today's costs and the limit of the lab. */
export type HouseCommand = MixCommand | { do: 'zone-set'; zone: unknown } | { do: 'family-get' } | { do: 'costs-get' } | { do: 'costs-days'; days: unknown } | { do: 'lab-set'; day: unknown }
/** What the owner missed in a room, summed up by a saved model; answered by the steward. */
export type CatchCommand = { do: 'catch-up'; model: unknown; start?: unknown; words: unknown } | { do: 'catch-get' | 'catch-stop'; id: string }
/** The saved models of this host, answered by the steward. */
export type ModelCommand = { do: 'model-list' } | { do: 'model-add'; set: unknown } | { do: 'model-change'; id: string; set: unknown } | { do: 'model-remove'; id: string } | { do: 'model-test'; id: string }
  | { do: 'model-prices'; provider: string; modelId: string; id?: string; key?: string | null } | { do: 'model-spend' }
  /** the small free model on this machine */
  | { do: 'model-free' } | { do: 'model-free-start'; id: unknown } | { do: 'model-free-stop' }
  /** the sign-in with ChatGPT. port: where the person's browser finds this house on its own computer. address: where it ended */
  | { do: 'model-plan' } | { do: 'model-plan-login'; port: number | null } | { do: 'model-plan-finish'; address: unknown } | { do: 'model-plan-out' } | { do: 'model-plan-models' }
/** The accounts set up once for all creatures of this host, answered by the steward. */
export type AccountCommand = { do: 'account-list' } | { do: 'account-add'; account: unknown } | { do: 'account-change'; id: string; set: unknown } | { do: 'account-remove'; id: string }
  | { do: 'account-give'; id: string; creature: number; give: unknown }
/** For the projects of a team, answered by the steward. `project-rest`: it did paid work for one whose money is used up. */
export type ProjectCommand = { do: 'project-spent'; of: Stretch[] } | { do: 'project-rest'; why: string } | /** what the teams may send out at GitHub, passed on to the relay, which makes the calls there */ { do: 'project-delivery'; set: Record<string, unknown> }
/** What was spent with each model, in dollars, as the relay counts it: by the id of its entry, then by creature. `day` and
 *  `week` hold the open calls too; `held` is what of today and of this week is kept for last wakes; `broken` is what today's broken answers may have cost. */
export type Spent = Record<string, { day: number; week: number; held: { day: number; week: number }; open: number; broken: number; creatures: Record<string, { day: number; week: number }> }>
/** Connecting Claude, answered by handleClaude. */
export type ClaudeCommand = { do: 'claude-status'; force?: boolean } | { do: 'claude-use'; kind: unknown; secret: unknown }
  | { do: 'claude-login' } | { do: 'claude-code'; loginId: unknown; code: unknown } | { do: 'claude-disconnect' }
/** A creature on a paired computer and its model in the house, answered by the steward (far.ts). */
export type FarCommand = { do: 'far-entry'; model: unknown; limit?: unknown } | { do: 'far-give'; far: number; host: string; model: unknown; limit?: unknown } | { do: 'far-take'; far: number } | { do: 'far-gone'; far: number } | { do: 'far-get'; far: number }
  | { do: 'far-forget'; host: string } | { do: 'far-set'; creature?: number; entry?: unknown; token?: unknown; connections?: unknown }
export type Result = { ok: boolean; /** about the packages that all share */ packs?: PackAnswer & { /** whether it has them without a question, after a yes, or after one for each */ may?: 'free' | 'ask' | 'each'; /** where it sees them */ root?: string }; error?: string; status?: number; /** a message that did not get through now, but may later */ later?: true; /** refused, as these have not woken once. leaveOut: say so, and it goes on without them */ noMind?: { needs: 'mind'; creatures: Lacking[]; leaveOut: boolean }; /** it goes on without these */ leftOut?: Lacking[]; waiting?: boolean; mind?: ThinksWith; model?: ModelEntry; models?: (ModelEntry & { usedBy: number[]; /** Claude: how the lab can ask it, when there is a plan */ lab?: { id: string; name: string }[]; /** with money: the share of each, and when its life ends */ given?: { creature: number; limit?: Limit; lifeEnds?: number }[]; /** its money cannot be read: it can only be removed */ broken?: true; /** it runs here, and was downloaded by us */ free?: true; /** Claude: the house has a sign-in that every agent uses */ shared?: true; /** and these have another one of their own */ own?: number[] })[]; free?: FreeView; plan?: PlanView; offers?: Offer[]; listed?: Listed & { /** the list does not have it */ missing?: true; open?: true }; spend?: Spent; id?: string; lifeId?: number; creatureId?: number; /** born with the Claude login that waited for it */ signedIn?: true; claude?: ClaudeStatus; url?: string; loginId?: string; note?: string; settings?: Settings; timeZone?: string; overridden?: string[]; accounts?: AccountView[]
  account?: { id: string; service: string; username: string }; /** whom it was not done for */ who?: number[]; /** whose accounts.json was written */ wrote?: { creature: number; do: 'accounts-add' | 'accounts-remove' }[]
  shared?: { accounts: { id: string; service: string; username: string; note?: string; who: { creature: number; /** its file has another secret, note or name for it */ differs?: true; /** its file has it no more */ missing?: true }[]; /** who has an entry of its name that was not given from here */ others: number[] }[]
    creatures: { creature: number; /** its accounts.json is no list */ unreadable?: true }[]; /** the ones they made themselves */ own: { creature: number; service: string; username: string; note?: string }[] }
  projects?: ProjectInfo[]; folders?: string[]; drafts?: HomeDraft[]; entries?: TreeEntry[]; data?: string; size?: number; missing?: boolean; tooBig?: boolean
  /** about the connections */ connect?: ConnectionAnswer
  /** who looks after the home */ home?: HomeAnswer;
  /** about those that are here only for some work */ temporary?: TempAnswer
  /** about a creature on a paired computer and its model in the house */ far?: { entry?: FarEntry; limit?: Limit; token?: string; mind?: ThinksWith | null; /** of the token a creature here uses the connections of the house with */ mark?: string }
  /** what a creature may use */ bounds?: BoundsView
  /** the file of the whole house */ house?: HouseFile
  /** how it is saved every night, and what copies are in a place that was looked at */ nightly?: NightlyView; copies?: Copy[]
  /** about the roles */ role?: RoleAnswer
  /** about who may reach what */ access?: AccessAnswer
  /** about the experiments */ experiment?: ExperimentAnswer
  /** what stretches of work cost */ workCosts?: Cost[]
  /** about what waits for a yes */ ask?: AskAnswer
  /** what waits for the app on a person's computer */ door?: DoorAnswer
  /** the version that was saved, or what it was before it went back */ version?: string; /** what it was before something was mixed into it */ kept?: string
  /** a deleted memory: the copies that still have it, and the memories that came from it or that it came from */ left?: string[]; grew?: number[]; from?: number[]
  /** the creatures that were born with it, and lost it too; and those that still have it */ kin?: number[]; kinLeft?: number[]
  /** by which its wordings are found; never for a page */ marks?: string[]; words?: Words[]
  /** a mix that is being made, and what help with it would cost */ mix?: MixAnswer; estimate?: Estimate
  family?: Family; costs?: Costs; spentDays?: SpentDays
  catch?: CatchAnswer
  /** about tests, training and breeding */ trial?: TrialAnswer; /** about the drafts that agents train */ training?: TrainingAnswer
  genes?: GenesView; genome?: Genome; genomes?: Shown[]; brings?: Brings; card?: Shown; /** what this house found out about a file */ check?: Checked }

const MAX_TEXT = 4000
const MAX_REQUEST = 16 * 1024
const OLD_MOST_PARTS = 8 // of a day, for an engine without kinds
/** A file that an agent brings, up to 10 MB, as base64. */
const PIECE = '{"do":"genome-piece-add",', MAX_PIECE = 14 * 1024 * 1024
const BRINGS = ['{"do":"creature-new","heir":', '{"do":"door-answer",', '{"do":"genome-add",', '{"do":"mix-set",', '{"do":"trial-test-add",', '{"do":"trial-pack-add",', '{"do":"trial-start",', '{"do":"catch-up",', '{"do":"village-act",', '{"do":"role-clean",', '{"do":"connection-extension-add",', '{"do":"connection-extension-file",'], MAX_BROUGHT = 2 * 1024 * 1024 // only a file that somebody brings is larger, a mix of many single things, a test, what finished jobs show of all, what was said in a room, the paper of a copy, what a role is about to read, and the file of an extension from a repository with the files of its program, one at a time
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
      only(['confirmName', 'sure', 'left'])
      if (typeof o.confirmName !== 'string' || o.confirmName.length > 200 || [o.sure, o.left].some((x) => x !== undefined && x !== true)) throw new Invalid('confirmName must be its name')
      return { do: 'creature-end', confirmName: o.confirmName, ...(o.sure ? { sure: true as const } : {}), ...(o.left ? { left: true as const } : {}) }
    case 'creature-mode':
      only(['mode'])
      if (o.mode !== 'alone' && o.mode !== 'with') throw new Invalid('mode must be alone or with')
      return { do: 'creature-mode', mode: o.mode }
    case 'creature-model': only(['model', 'limit']); return { do: 'creature-model', model: o.model, limit: o.limit }
    case 'life-check': only([]); return { do: o.do }
    case 'home-folders': case 'home-drafts': only([]); return { do: o.do }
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
    case 'pause': only(['until']); return { do: 'pause', until: checkUntil(o.until) }
    case 'resume': case 'wake-now': case 'family-told': case 'settings-get': case 'accounts-get': case 'creature-model-get':
      only([]); return { do: o.do }
    case 'backup':
      only(['why'])
      if (o.why !== undefined && o.why !== 'night' && o.why !== 'grew') throw new Invalid('why must be night or grew')
      return { do: 'backup', ...(o.why ? { why: o.why } : {}) }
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
    default: {
      const c = parseVersion(o) ?? parseGenesCommand(o) ?? parseBody(o) ?? parseLock(o)
      if (!c) throw new Invalid('unknown command')
      return c
    }
  }
}

function limits(env: HelperEnv, owner: Owner, patch: Record<string, number | string>): void {
  const path = join(env.dataDir, 'control', 'limits.json')
  writeAs(owner, env.dataDir, path, JSON.stringify({ ...readObject(owner, env, path), ...patch }))
}

/** Its days go by this zone from its next wake on. What its person set decides over what it was born with. */
export function giveZone(env: HelperEnv, zone: string): void {
  limits(env, env.owner ?? resolveOwner(env.dataDir), { timeZone: zone })
}

// Each reading as the creature starts a program, and a page over many asks for the files of all of them. What was read is
// kept until the file is another one: nobody but root can set the time a file was changed (ctime).
const readings = new Map<string, { is: string; text: string }>()
const SETTLED_MS = 2000 // a file changed this short ago can be changed again within the same tick of its clock
function textOf(owner: Owner, env: HelperEnv, path: string): string {
  const look = () => { try { const s = lstatSync(path, { bigint: true }); return { is: `${s.dev} ${s.ino} ${s.size} ${s.ctimeNs}`, at: Number(s.ctimeMs) } } catch (err) { return (err as NodeJS.ErrnoException).code === 'ENOENT' ? undefined : null } }
  const before = look(), kept = readings.get(path)
  if (before === undefined) return '' // it isn't there, as it is for one who never set a limit
  if (before && kept?.is === before.is) return kept.text
  const text = readAs(owner, env.dataDir, path)
  if (before && look()?.is === before.is && Math.abs(Date.now() - before.at) > SETTLED_MS) readings.set(path, { is: before.is, text })
  else readings.delete(path)
  return text
}
function readObject(owner: Owner, env: HelperEnv, path: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(textOf(owner, env, path))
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
  if (set.onCall && env.life && currentLife(lifeEnv(env, owner))?.mode === 'alone') throw new Invalid('it lives on its own, and nobody writes to it: it cannot be on call')
  const r = applyPatch(config, readObject(owner, env, path), readNames(env), set)
  // an engine from before these would be awake all day, or go on waking by the clock
  const newer = set.onCall || (set.schedule && Array.isArray(r.limits.schedule) && r.limits.schedule.length > OLD_MOST_PARTS)
  if (newer && !engineHas(env, owner, DAY_FILE)) throw new Refused(409, 'This creature has an older engine, which does not know this yet. Update its engine first.')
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
    throw new Refused(500, wentWrong(err, 'its model could not be read or saved; the log has the details'))
  }
}

/** Whether its engine has this file, and the older one the guard can put back too. The same folder for creature 1 and for one
 *  in a container. */
function engineHas(env: HelperEnv, owner: Owner, file: string): boolean {
  const engine = join(env.creatureHome, 'engine')
  if (!statSync(join(engine, file), { throwIfNoEntry: false })?.isFile()) return false
  // the guard can put back the version with this tag; without one it puts back nothing. The repo is the creature's own: not waited for long
  const git = (...args: string[]) => gitAs(owner, 5000)(['-C', engine, '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', ...args])
  // a number: git itself said no, as it would to the guard
  try { git('rev-parse', '--verify', '--quiet', 'refs/tags/last-good') } catch (err) { return typeof (err as { status?: unknown }).status === 'number' }
  try { git('cat-file', '-e', `refs/tags/last-good:${file}`); return true } catch { return false }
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
    // the file that came with it: any other format than chat came later than money
    knowsMoney: (format) => engineHas(env, owner, format && format !== 'chat' ? 'src/adapter/gateway.ts' : 'src/purse.ts'),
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
function deliverMind(env: HelperEnv, owner: Owner): void {
  const mind = mindHost(env, owner)
  if (mind) tell(() => deliver(mind))
}
/** Whether somebody lives there, by the record a creature cannot change; null when that cannot be read. */
export const inhabited = (env: HelperEnv): boolean | null => !env.life || someoneLives(env.life.keeperData)

/** Whether no clock wakes it, as its engine reads it. */
const onCall = (env: HelperEnv, owner: Owner): boolean =>
  effectiveWith(readObject(owner, env, join(env.dataDir, 'config.json')), readObject(owner, env, join(env.dataDir, 'control', 'limits.json'))).settings.onCall === true && !(env.life && currentLife(lifeEnv(env, owner))?.mode === 'alone')

function settingsGet(env: HelperEnv, owner: Owner): Result {
  const config = readObject(owner, env, join(env.dataDir, 'config.json'))
  const limits = readObject(owner, env, join(env.dataDir, 'control', 'limits.json')), { settings, overridden } = effectiveWith(config, limits, readNames(env))
  const own = [limits.timeZone, config.timeZone].find(isZone)
  return { ok: true, settings, timeZone: own ?? ownZone(), overridden }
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

/** Its passwords, so that they can be taken out of something. */
export const accountSecrets = (env: HelperEnv): string[] => readAccounts(env, env.owner ?? resolveOwner(env.dataDir)).map((a) => a.secret)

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
    dataDir: env.dataDir, backupDir: env.backupDir, creatureHome: env.creatureHome, clock: env.clock, owner, ...env.life, ...(env.central ? { central: env.central } : {}), ...(env.disconnect ? { disconnect: env.disconnect } : {}), ...(env.unbound ? { unbound: env.unbound } : {}), ...(env.offNow ? { offNow: env.offNow } : {}), ...(env.gone ? { gone: env.gone } : {}),
    ...(mind ? { mind: { born: (n, diesAt) => tell(() => { forget(mind); give({ ...mind, lifeEnds: () => diesAt }, n.model, n.limit); if (env.lab) setLab(mind.dir, mind.creature, true) }), died: () => forget(mind), moved: () => deliverMind(env, owner) } } : {}),
  }
}

/** The end of a copy that the steward made for something that is over. */
export const overCopy = (env: HelperEnv, lifeId: number): Promise<void> => endCopy(lifeEnv(env, env.owner ?? resolveOwner(env.dataDir)), lifeId)

const pauseEnv = (env: HelperEnv, owner: Owner): PauseEnv | null => (env.life ? { dataDir: env.dataDir, keeperData: env.life.keeperData, owner, clock: env.clock, moved: () => deliverMind(env, owner) } : null)

/** The answer for a command that failed. What is not in our own words goes to the log, its end first of all: a program's
 *  error starts with the whole command. */
export function failed(what: string, err: unknown): Result {
  if (!(err instanceof Invalid)) console.error(`${what} failed:`, (err instanceof Error ? err.message : String(err)).slice(-2000))
  return { ok: false, error: plainReason(err), ...(err instanceof Refused ? { status: err.status } : {}), ...(err instanceof NoMind ? { noMind: { needs: 'mind', creatures: err.creatures, leaveOut: err.others } } : {}) }
}

/** The same, for what more than one creature is asked for: a wrong ask says that it is one. */
export const refused = (what: string, err: unknown): Result => { const r = failed(what, err); return r.status === undefined && err instanceof Invalid ? { ...r, status: 400 } : r }

/** How long a message may take on a computer that is busy. */
const MESSAGE_MS = 45_000

export async function handle(cmd: unknown, env: HelperEnv): Promise<Result> {
  let c: Command
  try { c = parse(cmd) } catch (err) { return failed('a command', err) }
  const control = join(env.dataDir, 'control')
  const put = (owner: Owner, path: string, data: string) => writeAs(owner, env.dataDir, path, data)
  let note: string | undefined
  let id: string | undefined
  try {
    const owner = env.owner ?? resolveOwner(env.dataDir)
    if (OPENS_BRAIN.has(c.do) && env.life && isOver({ ...env, ...env.life })) throw new Invalid(OVER)
    if (CHANGES_IT.has(c.do) && lockOf(env.backupDir)) throw new Refused(409, NEVER)
    switch (c.do) {
      case 'pause': case 'resume': {
        const e = pauseEnv(env, owner)
        if (c.do === 'resume') { if (e) resume(e); else removeAs(owner, env.dataDir, join(control, 'pause')) }
        else if (e) pause(e, c.until ?? null)
        else if (c.until) throw new Invalid('a pause with an end needs the life cycle, which is not set up on this helper')
        else put(owner, join(control, 'pause'), '')
        break
      }
      case 'family-told': if (!env.life) throw new Invalid('lives are not kept here'); toldFamily(env.life.keeperData, env.clock()); break
      case 'wake-now': put(owner, join(control, 'wake-now'), ''); break
      case 'message': {
        // Talk is closed while it lives on its own, and when nobody lives here
        const closed = env.life ? talkRefusal(lifeEnv(env, owner)) : null
        if (closed) throw new Invalid(closed)
        id = `${env.clock()}-${randomBytes(4).toString('hex')}`; 
        try { await writeTextLongAs(owner, env.dataDir, join(control, 'inbox', `${id}.json`), JSON.stringify({ ...c, do: undefined }), MESSAGE_MS) } catch (err) {
          // a computer that is busy or full now is not so for ever: whoever sent it can try again
          return { ...failed(c.do, err), later: true }
        }
        break
      }
      case 'limits': { const { do: _do, ...patch } = c; limits(env, owner, patch as Record<string, number>); break }
      case 'backup': await save(env, owner, c.why ?? 'backup'); break
      case 'restore': note = (await goBack(env, owner, c.name, () => deliverMind(env, owner))).note; break
      case 'settings': settings(env, owner, c.set); break
      case 'settings-get': return settingsGet(env, owner)
      case 'accounts-add': writeAccounts(env, owner, addAccount(readAccounts(env, owner), { ...c.account, by: 'maker' })); break
      case 'accounts-remove': writeAccounts(env, owner, removeAccount(readAccounts(env, owner), c.service, c.username)); break
      case 'accounts-get': return { ok: true, accounts: views(readAccounts(env, owner)) }
      case 'creature-new': {
        const le = lifeEnv(env, owner)
        const { do: _do, ...asked } = c, n: NewLife = { ...asked, ...(env.seed ? { seed: env.seed } : {}), ...(env.handed ? { handed: env.handed } : {}) }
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
      case 'creature-end': return { ok: true, lifeId: await endNow(lifeEnv(env, owner), c.confirmName, c.sure === true, c.left === true) }
      case 'life-check': note = await checkDeath(lifeEnv(env, owner)); break
      // read-only, as the creature: its projects, a project's files, one file
      case 'home-folders': {
        // the names are the creature's own: only what could be a project goes on
        const folders = homeAs(owner, { op: 'folders', home: env.creatureHome, work: WORK, max: MAX_FOLDERS }) as string[]
        return { ok: true, folders: folders.filter((f) => { try { checkProject(f); return true } catch { return false } }) }
      }
      case 'home-drafts': return { ok: true, drafts: await homeLater(owner, { op: 'drafts', home: env.creatureHome, folder: DRAFTS, maxFiles: 200, maxBytes: MAX_GENOME, maxAll: 12 * 1024 * 1024 }) as HomeDraft[] }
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
      case 'genes-get': return { ok: true, genes: await getGenes(env, owner, c) }
      case 'genes-give': return { ok: true, genome: await giveGenes(env, owner, c) }
      case 'version-save': return { ok: true, version: await save(env, owner, 'hand', c) }
      case 'body-stay': answer(env.backupDir, c); break
      case 'body-take': case 'body-keep':
        // its body is another one already, whether or not that can be kept as a version
        if (answer(env.backupDir, c)) try { return { ok: true, version: await save(env, owner, 'grew') } } catch (err) { note = `no version was saved: ${plainReason(err)}` }
        break
      case 'lock-set': return { ok: true, ...await setLock(env, owner, c.how, onCall(env, owner), { knows: () => engineHas(env, owner, LOCK_FILE), ...(c.home !== undefined ? { home: c.home } : {}) }) }
      case 'lock-keep': await keepAsItIs(env, owner, onCall(env, owner)); break
      case 'version-set': setVersion(env, c.id, c); break
      case 'version-back': {
        const r = await goBack(env, owner, c.id, () => deliverMind(env, owner))
        return { ok: true, ...(r.note ? { note: r.note } : {}), ...(r.kept ? { version: r.kept } : {}) }
      }
      case 'memory-forget':
        if (c.id !== undefined) return { ok: true, ...await forgetMemory(env, owner, { id: c.id, made: c.made! }, c.mixed) }
        note = await finish(env, owner)
        break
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
      const nl = buf.indexOf('\n'), max = BRINGS.some((b) => buf.startsWith(b)) ? MAX_BROUGHT : buf.startsWith(PIECE) ? MAX_PIECE : MAX_REQUEST
      if (nl >= 0 && nl <= max) {
        let cmd: unknown
        try { cmd = JSON.parse(buf.slice(0, nl)) } catch { return reply({ ok: false, error: 'invalid JSON' }) }
        const what = (cmd as { do?: unknown } | null)?.do
        if (opts.dispatch) {
          // stopping a container, or calling Claude, takes longer than a command usually may; the test of a model has 3 minutes;
          // a backup ends by itself, after a time that fits the size of the brain
          socket.setTimeout(TAKES_LONG.has(what) ? 0 : what === 'model-test' || what === 'bounds-set' || what === 'task-step' || what === 'task-set' || what === 'temp-end' || what === 'caretaker-set' || what === 'caretaker-over' || what === 'temp-step' || what === 'temp-sweep' || (what === 'creature-new' && 'heir' in (cmd as object)) ? 230_000 : opts.claudeWaitMs ?? 120_000, () => socket.destroy())
          return void opts.dispatch(cmd).then(reply, (err) => reply(failed('a command', err)))
        }
        if (typeof what === 'string' && what.startsWith('claude-')) {
          // a call to Claude, or a sign-in, takes longer than a command may usually wait
          socket.setTimeout(opts.claudeWaitMs ?? 120_000, () => socket.destroy())
          return void handleClaude(cmd, opts.env).then(reply)
        }
        return void handle(cmd, opts.env).then(reply)
      }
      if (buf.length > max) reply({ ok: false, error: 'request too large' })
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
