import { chmodSync, closeSync, cpSync, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { BROUGHT, BROUGHT_NOTE, noteOf, type Bring } from './agent-files.ts'
import { keepWants, type Wants } from './wants.ts'
import { join } from 'node:path'
import { brainState, chosenName, cleanName, closeBrain, endSignal, StillOpen, timeFor } from './brain-as.ts'
import { readAs, readPlain, writeAs, writeLongAs, type Owner } from './creature-fs.ts'
import { COLOURS, type Pattern } from './colours.ts'
import { parseAccounts } from './accounts.ts'
import type { CentralFor } from './central-accounts.ts'
import { readLives, someoneLives, writeLives as putLives, type LifeEntry } from './lives.ts'
import { MAX_WORK } from './temporary.ts'
import { checkPause, forgetPause, lifeAt, readPause } from './pause.ts'
import { readSetup, writeSetup } from './setup.ts'
import { Invalid, plainReason } from './settings.ts'
import { unpackHome } from './home-keep.ts'
import { CANVAS_COPIES, CANVAS_DIR } from './canvas.ts'
import { bornLike } from './evolution.ts'
import { dropHalves, isVersionFile } from './version-list.ts'
import { markOf, parseNature, seedOf, clean, type Genome, type Nature } from './genes.ts'
import { dropBorn, writeBorn, type Parent } from './genomes.ts'

/** What only root can do, kept apart so tests can fake it. */
export type LifeOps = {
  active(): boolean // creature.service is running
  /** the same, but true when the system does not say; `active` when left out */
  mayRun?(): boolean
  stop(): void
  disable(): void
  enableStart(): void
  /** A fresh engine repo at `dir`, cloned as the creature from the latest bundle, with npm ci. */
  freshEngine(dir: string): void | Promise<void>
  /** Fetches the packages its engine names, for one that came here without them. */
  packages?(): Promise<void>
  /** An empty folder at `dir` that the creature owns. */
  creatureDir(dir: string): void
  /** root:keeper, so keeper can read it and a later creature cannot write it. */
  lockDown(dir: string): void
  /** Whether the creature's Claude login is there and works. Never returns the token. */
  /** Whether the engine bundle a new creature is born from is there. */
  engineReady(): boolean
  /** The keeper forgets where it was in the old journal, whose file names a new life reuses. */
  forgetJournal(): void
  /** An owner-update note in the keeper's log, so what a birth or death changes is expected. */
  note(text: string): void
}
export type LifeEnv = {
  dataDir: string; backupDir: string; creatureHome: string; keeperData: string; livesDir: string
  clock: () => number; owner: Owner; ops: LifeOps
  /** where setup.json is, when it is not keeperData: a creature in a container has keeper data of its own */
  setupData?: string
  /** its model: given just before its first start, taken away when it died */
  mind?: { born(n: NewLife, diesAt: number | null): void; died(): void; /** the end of its life moved */ moved?(): void }
  /** the list of accounts for all creatures: given to one creature, never to the place it lives in */
  central?: CentralFor
  /** the marks of memories that were deleted for good while a birth may have been under way */
  gone?: () => ReadonlySet<string>
  /** takes back every connection that was given to its place */
  disconnect?: () => void
  /** what was switched off for whoever lived here before is not for the new one, unless it is a copy of one that has it so */
  unbound?: () => Promise<void>
  /** what is switched off for whoever lives here; kept with its life, for when it is brought back */
  offNow?: () => string[]
  /** whose programs lie in its home; kept the same way */
  strangeNow?: () => string | undefined
}
/** The genes someone is born from, and whose they were. */
export type Seed = { genes: Genome['genes']; parents: Parent[]; generation: number; /** what the file said it needs for its work */ wants?: Wants; /** the files that a person allowed it to bring */ brings?: Bring[]; /** whose files these are, when they are not of this house */ strange?: string; /** it is a copy of the first of `parents` */ whole?: WholeMind
  /** which of `parents` gave it its look */ takesAfter?: number[]; colours?: string[]; pattern?: Pattern
  /** nobody's copy, but it lives as one: in their place, and nothing of it is kept */ guest?: true
  /** nothing wakes it until somebody lets it go on */ held?: true
  /** no copy, but the first of `parents` itself, who lived before and goes on; the others are its parents */ back?: { creature: number; lifeId: number } }
/** A whole mind on its way: its file, by what its memories are found, whether one of them was deleted for good meanwhile, and
 *  what is done when it is not needed any more. */
export type WholeMind = { file: string; marks: [id: number, mark: string, made: number][]; spoilt: boolean; /** its home folder, packed, where that comes along too */ home?: string; over(): void }
/** What one who takes over from another finds in its home: the files of that one, packed, and what it has to know. */
export type Handed = { pack: string | null; note: string }
export const HANDED = 'HANDOVER.md'
export type NewLife = { handed?: Handed; /** it is here only for this work (temporary.ts) */ temp?: string; /** one of COLOURS */ colour?: string; /** given by whoever wakes it: a name, a line about itself, sides of its nature */ name?: string; about?: string; nature?: Partial<Nature>; seed?: Seed; model?: string; limit?: unknown; lifespanDays: number | null; mode: 'alone' | 'with'; firstMessage?: string; /** what it is to do first, kept as a goal of its own */ task?: string; lastNoteFrom?: number }
export type Birth = { state: 'preparing' | 'failed'; lifeId: number; error?: string; /** what it will think with, while it is prepared */ model?: string }

const DAY = 86_400_000
const MAX_TASK = 2000
export const DEATH_GRACE = 3 * 3_600_000 // after the end, a last wake that never came is not waited for longer
const CLAUDE_KEEP = ['projects', 'file-history', 'sessions', 'session-env', 'shell-snapshots', 'plans', 'todos', 'backups', 'debug']

/** In the engine: with this file it knows kinds of hours, being on call and a first task. */
export const DAY_FILE = 'src/day.ts'
const livesFile = (e: LifeEnv) => join(e.keeperData, 'lives.json')
const writeLives = (e: LifeEnv, lives: LifeEntry[]) => putLives(e.keeperData, lives)
const birthFile = (e: LifeEnv) => join(e.keeperData, 'birth.json')
const lifeFile = (e: LifeEnv) => join(e.dataDir, 'life.json')

export function readBirth(keeperData: string): Birth | null {
  try { return JSON.parse(readFileSync(join(keeperData, 'birth.json'), 'utf8')) as Birth } catch { return null }
}

/** A birth still marked preparing when the helper starts was cut off: it failed, and may be tried again. */
export function abandonBirth(e: LifeEnv): void {
  const b = readBirth(e.keeperData)
  // what a copy got before its life was written down is nobody's mind
  if (b?.state === 'preparing' && someoneLives(e.keeperData) === false) rmSync(join(e.dataDir, 'brain.db'), { force: true })
  if (b?.state === 'preparing') writeFileSync(birthFile(e), JSON.stringify({ state: 'failed', lifeId: b.lifeId, error: 'the helper restarted during the birth; wake it again' } satisfies Birth))
}

/** The life record of whoever lives here now, or null. */
export function currentLife(e: LifeEnv): { lifeId: number; bornAt: number; lifespanDays: number | null; diesAt: number | null; mode: 'alone' | 'with' } | null {
  try {
    const v = JSON.parse(readAs(e.owner, e.dataDir, lifeFile(e)) || 'null')
    return v && typeof v.lifeId === 'number' ? v : null
  } catch { return null }
}

function ended(e: Ending): { at: number; lastWords: string | null } | null {
  try { return JSON.parse(readPlain(join(e.dataDir, 'ended.json'))) } catch { return null }
}
// after a death cut short, ended.json may already be in the archive
function readEndedIn(e: Ending, l: LifeEntry): { at: number; lastWords: string | null } | null {
  if (!existsSync(e.livesDir)) return null
  for (const d of readdirSync(e.livesDir).filter((d) => d.startsWith(`${l.lifeId}-`))) {
    try { return JSON.parse(readPlain(join(e.livesDir, d, 'ended.json'))) } catch { /* not there */ }
  }
  return null
}

type Ending = Pick<LifeEnv, 'dataDir' | 'keeperData' | 'livesDir' | 'clock'>
/** How this life ended, once it is over: from then on its end is being finished, which can take several checks. Null before. */
export function overNow(e: Ending, life: LifeEntry): { byHand: boolean; end: { at: number; lastWords: string | null } | null } | null {
  const now = e.clock(), byHand = readEnding(e, life.lifeId)
  const { diesAt } = lifeAt(life, readPause(e.keeperData), now)
  const end = byHand ? { at: byHand.at, lastWords: null } : ended(e) ?? readEndedIn(e, life)
  if (!byHand && (diesAt === null || now < diesAt || (!end && now < diesAt + DEATH_GRACE))) return null
  return { byHand: !!byHand, end }
}
/** Whether the life of whoever is here is over, and only its end is not finished. */
export function isOver(e: Ending): boolean {
  const life = readLives(e.keeperData).find((l) => l.diedAt === null)
  return life !== undefined && overNow(e, life) !== null
}
export const OVER = 'its life is over; its end is being finished'

export function checkNewLife(v: Record<string, unknown>): NewLife {
  const extra = Object.keys(v).filter((k) => !['do', 'lifespanDays', 'mode', 'firstMessage', 'task', 'lastNoteFrom', 'model', 'limit', 'name', 'about', 'nature', 'colour', 'temp'].includes(k))
  if (extra.length) throw new Invalid(`unexpected fields: ${extra.join(', ')}`)
  const d = v.lifespanDays
  if (d !== null && !(typeof d === 'number' && Number.isInteger(d) && d >= 1 && d <= 36500)) throw new Invalid('lifespanDays must be a whole number of days from 1 to 36500, or null for no end')
  if (v.mode !== 'alone' && v.mode !== 'with') throw new Invalid('mode must be alone or with')
  if (v.firstMessage !== undefined && (typeof v.firstMessage !== 'string' || v.firstMessage.length > 4000)) throw new Invalid('firstMessage must be up to 4000 characters')
  if (v.task !== undefined && (typeof v.task !== 'string' || v.task.length > MAX_TASK)) throw new Invalid(`task must be up to ${MAX_TASK} characters`)
  if (v.lastNoteFrom !== undefined && !(typeof v.lastNoteFrom === 'number' && Number.isInteger(v.lastNoteFrom))) throw new Invalid('lastNoteFrom must be a life id')
  if (v.model !== undefined && typeof v.model !== 'string') throw new Invalid('model must be the id of a model')
  if (v.limit !== undefined && v.model === undefined) throw new Invalid('a limit needs a model')
  const name = v.name === undefined ? null : cleanName(v.name)
  if (v.name !== undefined && name === null) throw new Invalid('name must be 1 to 40 characters on one line')
  if (v.about !== undefined && (typeof v.about !== 'string' || v.about.length > 1000)) throw new Invalid('about must be up to 1000 characters')
  if (v.colour !== undefined && !COLOURS.some((c) => c === v.colour)) throw new Invalid(`colour must be one of: ${COLOURS.join(', ')}`)
  const about = typeof v.about === 'string' ? clean(v.about) : '', temp = typeof v.temp === 'string' ? clean(v.temp).replace(/\s+/g, ' ').trim() : ''
  if (v.temp !== undefined && (!temp || temp.length > MAX_WORK)) throw new Invalid(`temp must say its work, in 1 to ${MAX_WORK} characters`)
  if (temp && (d !== null || v.mode !== 'with')) throw new Invalid('one that is here for some work has no set end, and does not live alone')
  return {
    lifespanDays: d as number | null, mode: v.mode,
    ...(typeof v.firstMessage === 'string' && v.firstMessage.trim() ? { firstMessage: v.firstMessage } : {}),
    ...(typeof v.task === 'string' && v.task.trim() ? { task: v.task.trim() } : {}),
    ...(typeof v.lastNoteFrom === 'number' ? { lastNoteFrom: v.lastNoteFrom } : {}),
    ...(v.model !== undefined ? { model: v.model, limit: v.limit } : {}),
    ...(name !== null ? { name } : {}), ...(about ? { about } : {}), ...(v.nature !== undefined ? { nature: parseNature(v.nature) } : {}),
    ...(typeof v.colour === 'string' ? { colour: v.colour } : {}), ...(temp ? { temp } : {}),
  }
}

/** Checks a birth may start, archiving a life that has ended first. Returns the new life's id. */
export async function startBirth(e: LifeEnv, n: NewLife): Promise<number> {
  if (!readSetup(e.setupData ?? e.keeperData).setupDone) throw new Invalid('finish setting up first')
  if (readBirth(e.keeperData)?.state === 'preparing') throw new Invalid('a creature is already being woken')
  const life = currentLife(e)
  if (life) {
    if (await checkDeath(e) !== 'died') throw new Invalid('a creature is alive; only one lives here at a time')
  } else if (existsSync(join(e.dataDir, 'brain.db'))) {
    throw new Invalid('a creature lives here that is not registered as a life; nothing was changed')
  }
  if (e.ops.active()) throw new Invalid('creature.service is running; nothing was changed')
  if (!e.ops.engineReady()) throw new Invalid('there is no engine bundle on its machine to wake it from; push the engine first')
  const lives = readLives(e.keeperData)
  const lifeId = Math.max(0, ...lives.map((l) => l.lifeId)) + 1
  if (n.lastNoteFrom !== undefined && !lives.some((l) => l.lifeId === n.lastNoteFrom && l.diedAt !== null)) throw new Invalid('no ended life with that id')
  writeFileSync(birthFile(e), JSON.stringify({ state: 'preparing', lifeId, ...(typeof n.model === 'string' ? { model: n.model } : {}) } satisfies Birth))
  return lifeId
}

function clearDir(dir: string): void {
  let names: string[] = []
  try { names = readdirSync(dir) } catch { return }
  for (const f of names) rmSync(join(dir, f), { recursive: true, force: true })
}

/** What git does, in turn, for the engine of a new creature at `dir`. The bundle brings the tag of its very first version
 *  along: a new creature falls back to the one it is born with. */
export const engineGit = (bundle: string, dir: string): string[][] => [
  ['clone', '-q', '-b', 'main', bundle, dir],
  ['-C', dir, 'remote', 'remove', 'origin'],
  ['-C', dir, 'tag', '-f', 'last-good'],
]

/** Takes away the accounts from the list for all creatures and half-written files, and at a birth also what the one before
 *  left there: those it made itself, and what is no plain file. */
function dropAccounts(e: LifeEnv, atBirth: boolean): void {
  if (atBirth) { e.central?.ungive(); e.disconnect?.() }
  for (const f of readdirSync(e.creatureHome)) if (/^\.?accounts\.json\..*\.tmp$/.test(f)) rmSync(join(e.creatureHome, f), { recursive: true, force: true })
  const acc = join(e.creatureHome, 'accounts.json')
  const st = lstatSync(acc, { throwIfNoEntry: false })
  if (!st) return
  const central = e.central?.from() ?? (() => false)
  let raw = ''
  // nobody lives here at a birth; a link is removed, never what it points to
  if (atBirth && !st.isFile()) rmSync(acc, { recursive: true, force: true })
  // as root, whatever it did to the file's mode. Too big is no list that was given
  else try { raw = readPlain(acc) } catch (err) { if (!/over 1 MB/.test((err as Error).message)) throw err }
  const list = parseAccounts(raw)
  const kept = list.filter((a) => !central(a) && !(atBirth && a.by === 'self'))
  // at a birth it is written in any case: what is no list there must not stay
  if (atBirth || kept.length < list.length) writeAs(e.owner, e.creatureHome, acc, JSON.stringify(kept, null, 2) + '\n', 0o600)
}

/** At a death, which goes on without it; a birth does it again. */
function takeAccounts(e: LifeEnv): void {
  try { e.disconnect?.() } catch (err) { console.error('its connections could not be taken back:', (err as Error).message) }
  if (e.central) try { dropAccounts(e, false) } catch (err) { console.error('its accounts could not be taken back:', (err as Error).message) }
}

/** Its data folder: everything goes but its config, and what is to stay in control. */
function emptyData(e: LifeEnv, stays: string[]): void {
  for (const f of readdirSync(e.dataDir)) {
    if (f === 'config.json') continue
    if (f === 'control') { for (const c of readdirSync(join(e.dataDir, f))) if (!stays.includes(c)) rmSync(join(e.dataDir, f, c), { recursive: true, force: true }); continue }
    rmSync(join(e.dataDir, f), { recursive: true, force: true })
  }
}

/** The mind of a copy, instead of genes. */
async function giveWhole(e: LifeEnv, w: WholeMind): Promise<void> {
  const brain = join(e.dataDir, 'brain.db'), fd = openSync(w.file, 'r')
  try { await writeLongAs(e.owner, e.dataDir, brain, fd, timeFor(fstatSync(fd).size, 60_000), endSignal(brain)) } finally { closeSync(fd) }
}

/** A clean birth: a fresh brain, home, face and engine; the Claude login, the accounts it was given and the limits stay. */
export async function birth(e: LifeEnv, n: NewLife, lifeId: number): Promise<void> {
  try {
    const { ops } = e
    ops.note(`a new creature is woken (life ${lifeId})`)
    ops.stop()
    await e.unbound?.()
    // how often the engine before this one did not start says nothing about the new one
    rmSync(join(e.keeperData, 'guard-state.json'), { force: true })
    forgetPause(e.keeperData)
    emptyData(e, ['limits.json'])
    dropHalves(e.backupDir)
    for (const f of existsSync(e.backupDir) ? readdirSync(e.backupDir) : []) if (isVersionFile(f)) rmSync(join(e.backupDir, f), { force: true })
    clearDir(join(e.creatureHome, 'home'))
    rmSync(join(e.creatureHome, 'face'), { recursive: true, force: true })
    for (const d of [e.creatureHome, e.keeperData]) rmSync(join(d, CANVAS_DIR), { recursive: true, force: true })
    for (const d of CLAUDE_KEEP) rmSync(join(e.creatureHome, '.claude', d), { recursive: true, force: true })
    // what the other agent keeps, all of it: the engine gives it a folder of its own for each wake
    rmSync(join(e.creatureHome, '.pi'), { recursive: true, force: true })
    // accounts it made itself were its own; the ones it was given stay, but for those from the list for all creatures
    dropAccounts(e, true)
    ops.creatureDir(join(e.creatureHome, 'home'))
    rmSync(join(e.creatureHome, 'engine'), { recursive: true, force: true })
    // the clone and install run as their own processes: the helper keeps answering meanwhile
    await ops.freshEngine(join(e.creatureHome, 'engine'))
    if (n.handed) {
      const home = join(e.creatureHome, 'home')
      if (n.handed.pack) await unpackHome(e.owner, e.creatureHome, n.handed.pack)
      writeAs(e.owner, e.creatureHome, join(home, HANDED), n.handed.note, 0o600)
    }
    if (n.seed?.brings?.length) {
      const home = join(e.creatureHome, 'home')
      for (const f of n.seed.brings) {
        const fd = openSync(f.from, 'r')
        try { await writeLongAs(e.owner, e.creatureHome, join(home, BROUGHT, ...f.path.split('/')), fd, timeFor(f.size, 60_000), new AbortController().signal, f.run ? 0o755 : 0o644) } finally { closeSync(fd) }
      }
      writeAs(e.owner, e.creatureHome, join(home, BROUGHT_NOTE), noteOf(n.seed.brings))
    }
    const whole = n.seed?.whole
    const given = !whole && (n.seed !== undefined || n.name !== undefined || n.about !== undefined || n.nature !== undefined)
    // an older engine would pass its genes over, and nobody would know
    if (given && !existsSync(join(e.creatureHome, 'engine', 'src', 'genes.ts'))) throw new Invalid('the engine on its machine is older than genes; push the engine first')
    ops.forgetJournal()
    if (whole) await giveWhole(e, whole)
    if (whole?.home) await unpackHome(e.owner, e.creatureHome, whole.home, true)

    const bornAt = e.clock()
    const diesAt = n.lifespanDays === null ? null : bornAt + n.lifespanDays * DAY
    if (n.model === undefined) loseMind(e)
    else e.mind?.born(n, diesAt)
    const lives = readLives(e.keeperData)
    const note = n.lastNoteFrom !== undefined ? lives.find((l) => l.lifeId === n.lastNoteFrom)?.lastWords ?? null : null
    // an engine from before that is told in a message
    const keepsTask = existsSync(join(e.creatureHome, 'engine', DAY_FILE))
    if (n.task !== undefined && !keepsTask) writeAs(e.owner, e.dataDir, join(e.dataDir, 'control', 'inbox', `${bornAt}-a-task.json`), JSON.stringify({ text: `This is for you to do first: ${n.task}` }))
    writeAs(e.owner, e.dataDir, lifeFile(e), JSON.stringify({ lifeId, bornAt, lifespanDays: n.lifespanDays, diesAt, mode: n.mode, inheritedNote: note, ...(n.task !== undefined && keepsTask ? { task: n.task } : {}) }), 0o640)
    dropBorn(e.keeperData)
    // from here to the entry of its life nothing is waited for: whoever deletes a memory finds it there, or here
    if (whole) {
      if (whole.spoilt) throw new Invalid('a memory that it would have had was deleted meanwhile; try again')
      writeBorn(e.keeperData, { lifeId, made: bornAt, parents: n.seed!.parents, marks: whole.marks })
    }
    if (given) {
      // a memory that was deleted for good since the genes were read is not born again
      const gone = e.gone?.() ?? new Set<string>()
      const genes = Object.fromEntries(Object.entries(n.seed?.genes ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v.filter((i) => typeof i === 'string' || !(i.of ?? []).some((m) => gone.has(m)) && (i.kind === 'goal' || !gone.has(markOf(i.text)))) : v])) as Genome['genes']
      const { file, marks } = seedOf(genes, bornAt, n)
      writeBorn(e.keeperData, { lifeId, made: bornAt, parents: n.seed?.parents ?? [], marks })
      if (n.seed?.wants) keepWants(e.keeperData, lifeId, n.seed.wants)
      writeAs(e.owner, e.dataDir, join(e.dataDir, 'genes.json'), JSON.stringify(file), 0o640)
    }
    if (n.seed?.genes.look) { mkdirSync(e.backupDir, { recursive: true }); bornLike(e.backupDir, n.seed.genes.look, bornAt, n.lifespanDays) }
    if (n.firstMessage) writeAs(e.owner, e.dataDir, join(e.dataDir, 'control', 'inbox', `${bornAt}-first.json`), JSON.stringify({ text: n.firstMessage }))
    // the one its person chose goes before those of whoever it is from
    const asCopy = (whole !== undefined && !n.seed?.back) || n.seed?.guest === true
    const colours = n.colour ? [n.colour] : n.seed?.colours
    writeLives(e, [...lives, { lifeId, name: n.name ?? null, bornAt, lifespanDays: n.lifespanDays, diesAt, mode: n.mode, diedAt: null, lastWords: null, archivePath: null, ...(n.temp !== undefined && !asCopy ? { temp: { work: n.temp, since: bornAt } } : {}), ...(n.seed ? { ...(asCopy ? { copyOf: n.seed.parents[0]!, ...(n.seed.held ? { held: true as const } : {}) } : n.seed.back ? { back: n.seed.back, ...(n.seed.parents.length > 1 ? { parents: n.seed.parents.slice(1) } : {}) } : { parents: n.seed.parents.map(({ had: _h, ...p }) => p) }), generation: n.seed.generation } : {}), ...(colours && !asCopy ? { colours } : {}), ...(n.seed?.pattern && !asCopy ? { pattern: n.seed.pattern } : {}) }])
    if (n.seed?.held) writeAs(e.owner, e.dataDir, join(e.dataDir, 'control', 'pause'), '')
    rmSync(birthFile(e), { force: true })
    ops.enableStart()
  } catch (err) {
    if (someoneLives(e.keeperData) === false) loseMind(e)
    if (n.seed?.whole && someoneLives(e.keeperData) === false) { rmSync(join(e.dataDir, 'brain.db'), { force: true }); dropBorn(e.keeperData) }
    console.error(`the birth of life ${lifeId} failed:`, err instanceof Error ? err.message : err)
    writeFileSync(birthFile(e), JSON.stringify({ state: 'failed', lifeId, error: plainReason(err) } satisfies Birth))
  } finally { n.seed?.whole?.over(); if (n.handed?.pack) rmSync(n.handed.pack, { force: true }) }
}

// a birth or a death goes on without it; the helper's next start clears what is left
function loseMind(e: LifeEnv): void {
  try { e.mind?.died() } catch (err) { console.error('its model could not be taken away:', (err as Error).message) }
}

export function move(from: string, to: string): void {
  try { lstatSync(from) } catch { return }
  if (existsSync(to)) rmSync(to, { recursive: true, force: true }) // only an earlier copy of the same thing
  try { renameSync(from, to) } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err
    cpSync(from, to, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true })
    rmSync(from, { recursive: true, force: true })
  }
}

function readOnly(p: string): void {
  const st = lstatSync(p)
  if (st.isSymbolicLink()) return
  if (st.isDirectory()) { for (const f of readdirSync(p)) readOnly(join(p, f)); chmodSync(p, 0o550) } else chmodSync(p, 0o440)
}

export function writable(p: string): void {
  const st = lstatSync(p)
  if (!st.isDirectory()) return
  chmodSync(p, 0o750)
  for (const f of readdirSync(p)) writable(join(p, f))
}

const slug = (s: string | null) => (s ?? 'unnamed').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'unnamed'

/** The name it chose last. It is kept with its life, for when its brain no longer tells it. */
async function lastName(e: LifeEnv, life: LifeEntry): Promise<string | null> {
  const name = await chosenName(e.owner, e.dataDir)
  if (name !== null && name !== life.name) writeLives(e, readLives(e.keeperData).map((l) => (l.lifeId === life.lifeId ? { ...l, name } : l)))
  return name ?? life.name
}

/** When its end has come and its last wake is over (or was not had in time): stop it for good and
 *  move everything it was into a read-only archive. Nothing is deleted. */
export async function checkDeath(e: LifeEnv): Promise<'died' | 'alive' | 'none'> {
  // its end is the one kept in lives.json, which the creature cannot change; life.json is its copy
  const lives = readLives(e.keeperData)
  const life = lives.find((l) => l.diedAt === null)
  if (!life) return 'none'
  if (checkPause({ ...e, ...(e.mind?.moved ? { moved: () => e.mind!.moved!() } : {}) })) e.ops.note(`its pause is over, as it was set (life ${life.lifeId})`)
  const now = e.clock()
  const over = overNow(e, life)
  if (!over) { await lastName(e, life); return 'alive' }
  const { byHand, end } = over, gone = life.copyOf ? 'it was a copy, and nothing of it is kept' : 'it is archived'
  if (!waiting.has(waitingFor(e, life.lifeId))) e.ops.note(byHand ? `its life was ended by you (life ${life.lifeId}); ${gone}` : `its life is over (life ${life.lifeId}); ${gone}`)
  e.ops.stop()
  e.ops.disable()
  // its end may wait for its brain, and be tried again: its accounts are not left with it meanwhile
  takeAccounts(e)
  if (life.copyOf) return wipeCopy(e, life, end?.at ?? now, byHand)
  const brain = join(e.dataDir, 'brain.db')
  const name = await lastName(e, life)
  // a death cut short is finished by the next check: every step can run again
  const earlier = existsSync(e.livesDir) ? readdirSync(e.livesDir).find((d) => d.startsWith(`${life.lifeId}-`)) : undefined
  const dest = join(e.livesDir, earlier ?? `${life.lifeId}-${slug(name)}`)
  if (earlier) writable(dest)
  mkdirSync(join(dest, 'backups'), { recursive: true })
  const lost = await keepBrain(e, life.lifeId, brain, dest)
  // from here to the entry of its death nothing is waited for: until that is there, an account can be given to it, and a copy
  // of its canvas made. The accounts once more: something of its own may have put them back
  takeAccounts(e)
  for (const f of ['journal', 'ended.json', 'life.json']) move(join(e.dataDir, f), join(dest, f))
  dropHalves(e.backupDir)
  for (const f of existsSync(e.backupDir) ? readdirSync(e.backupDir) : []) if (isVersionFile(f)) move(join(e.backupDir, f), join(dest, 'backups', f))
  move(join(e.creatureHome, 'home'), join(dest, 'home'))
  move(join(e.creatureHome, 'face'), join(dest, 'face'))
  move(join(e.creatureHome, CANVAS_DIR), join(dest, CANVAS_DIR))
  move(join(e.keeperData, CANVAS_DIR), join(dest, CANVAS_COPIES))
  move(join(e.creatureHome, 'engine'), join(dest, 'engine'))
  if (!existsSync(join(e.creatureHome, 'home'))) e.ops.creatureDir(join(e.creatureHome, 'home'))
  const { diesAt, pausedMs } = lifeAt(readLives(e.keeperData).find((l) => l.lifeId === life.lifeId) ?? life, readPause(e.keeperData), end?.at ?? now)
  const entry: LifeEntry = {
    lifeId: life.lifeId, name, bornAt: life.bornAt, lifespanDays: life.lifespanDays, diesAt, mode: life.mode,
    diedAt: end?.at ?? now, lastWords: end?.lastWords ?? null, archivePath: dest, ...(byHand && !readEnding(e, life.lifeId)?.left ? { endReason: ENDED_BY_YOU } : {}), ...(lost ? { lost } : {}), ...(life.temp ? { temp: life.temp } : {}), ...(pausedMs ? { pausedMs } : {}),
    ...(e.offNow ? { off: e.offNow() } : {}), ...(e.strangeNow?.() ? { strange: e.strangeNow()! } : {}), ...(life.back ? { back: life.back } : {}), ...(life.parents ? { parents: life.parents } : {}), ...(life.generation !== undefined ? { generation: life.generation } : {}), ...(life.mixed ? { mixed: life.mixed } : {}), ...(life.colours ? { colours: life.colours } : {}), ...(life.pattern ? { pattern: life.pattern } : {}), ...(life.toldFamily !== undefined ? { toldFamily: life.toldFamily } : {}),
  }
  rmSync(join(dest, 'life-entry.json'), { force: true })
  writeFileSync(join(dest, 'life-entry.json'), JSON.stringify(entry, null, 2) + '\n')
  readOnly(dest)
  e.ops.lockDown(dest)
  loseMind(e)
  dropBorn(e.keeperData)
  writeLives(e, [...readLives(e.keeperData).filter((l) => l.lifeId !== life.lifeId), entry].sort((a, b) => a.lifeId - b.lifeId))
  rmSync(endingFile(e), { force: true })
  forgetPause(e.keeperData)
  waiting.delete(waitingFor(e, life.lifeId))
  return 'died'
}

const COPIES_KEPT = 20
/** The end of a copy: nothing of what it was stays, only that it lived. Its log on the keeper's side is not touched. A wipe cut
 *  short is done again by the next check. */
function wipeCopy(e: LifeEnv, life: LifeEntry, at: number, byHand: boolean): 'died' {
  // first what the recorder reads, so that it misses nothing
  rmSync(join(e.dataDir, 'journal'), { recursive: true, force: true })
  e.ops.forgetJournal()
  clearDir(e.backupDir)
  clearDir(e.creatureHome)
  e.ops.creatureDir(join(e.creatureHome, 'home'))
  rmSync(join(e.keeperData, CANVAS_DIR), { recursive: true, force: true })
  loseMind(e)
  dropBorn(e.keeperData)
  const { diesAt, pausedMs } = lifeAt(life, readPause(e.keeperData), at)
  // last, as it is where a life says that it is over
  emptyData(e, [])
  const { mixed: _, ...was } = life
  const entry: LifeEntry = { ...was, diesAt, diedAt: at, ...(byHand ? { endReason: ENDED_BY_YOU } : {}), ...(pausedMs ? { pausedMs } : {}), lost: 'It was a copy, so nothing of it was kept.' }
  // the last ones are enough, and the numbers go on
  writeLives(e, [...readLives(e.keeperData).filter((l) => l.lifeId !== life.lifeId), entry].sort((a, b) => a.lifeId - b.lifeId).slice(-COPIES_KEPT))
  rmSync(endingFile(e), { force: true })
  forgetPause(e.keeperData)
  return 'died'
}

/** Its person told it who it comes from. Nothing else here tells it, so nothing else knows. */
export function toldFamily(keeperData: string, at: number): void {
  const lives = readLives(keeperData)
  if (!lives.some((l) => l.diedAt === null)) throw new Invalid('nobody lives here')
  putLives(keeperData, lives.map((l) => (l.diedAt === null ? { ...l, toldFamily: at } : l)))
}

/** A copy becomes one like all others: a child of the one it was copied from, with everything of it. */
export function keepCopy(keeperData: string): void {
  putLives(keeperData, readLives(keeperData).flatMap(({ copyOf, held: _h, ...l }) => (!copyOf ? [l] : l.diedAt !== null ? [] : [copyOf.lifeId === null && copyOf.creature === null ? l : { ...l, parents: [copyOf], generation: (l.generation ?? 1) + 1 }])))
}

/** Moves its brain into the archive, as one file that Lives can read. One that does not answer goes there under another
 *  name, so nobody opens it later, and an end waits for neither. Returns what is to be said of that. While somebody has
 *  it open this throws, and the next check tries again: a page, or a terminal. It may also be a program of the creature
 *  that its stop did not reach (from cron), so an end is not put off for longer than STILL_OPEN_MS. */
async function keepBrain(e: LifeEnv, lifeId: number, brain: string, dest: string): Promise<string | null> {
  let as = 'brain.db'
  try { if (brainState(brain) === 'file') await closeBrain(e.owner, brain) } catch (err) {
    const key = waitingFor(e, lifeId), since = waiting.get(key) ?? e.clock()
    waiting.set(key, since)
    if (err instanceof StillOpen && e.clock() - since < STILL_OPEN_MS) throw new Invalid('something still has its memories open. Its life is over, and its end is finished by itself within 10 minutes')
    console.error('a brain could not be read at the end of a life:', (err as Error).message)
    as = UNREAD
  }
  for (const x of ['', '-wal', '-shm']) move(brain + x, join(dest, as + x))
  // it may have been moved by a check that was cut short
  if (existsSync(join(dest, 'brain.db'))) return null
  return isThere(join(dest, UNREAD)) ? `Its memories could not be read when it ended. They are kept as they were, in ${UNREAD}.` : 'It had no memories to keep when it ended.'
}
const UNREAD = 'brain-unread.db'
const STILL_OPEN_MS = 10 * 60_000
/** The ends that wait for that, and since when. */
const waiting = new Map<string, number>()
const waitingFor = (e: LifeEnv, lifeId: number) => `${lifeId} ${e.keeperData}`
const isThere = (p: string) => lstatSync(p, { throwIfNoEntry: false }) !== undefined

const ENDED_BY_YOU = 'ended by you'
const endingFile = (e: Ending) => join(e.keeperData, 'ending.json')
function readEnding(e: Ending, lifeId: number): { at: number; left: boolean } | null {
  try {
    const v = JSON.parse(readFileSync(endingFile(e), 'utf8'))
    return v && v.lifeId === lifeId && typeof v.at === 'number' ? { at: v.at, left: v.left === true } : null
  } catch { return null }
}

/** Ends the living creature's life now, with no last wake, once its name is given back: the same archive as a
 *  natural death. The intent is kept first, so an end cut short is finished by the next life check. */
export async function endNow(e: LifeEnv, confirmName: unknown, /** asked for by one whom the person lets end lives: nobody types a name */ sure = false, /** it was here for some work, and that is done: its person did not end it */ left = false): Promise<number> {
  if (readBirth(e.keeperData)?.state === 'preparing') throw new Invalid('a birth is running')
  const life = readLives(e.keeperData).find((l) => l.diedAt === null)
  // life.json is not asked: the creature can delete it
  if (!life) throw new Invalid('nobody lives here')
  const name = await lastName(e, life)
  const expected = name ?? `life ${life.lifeId}`
  if (!sure && (typeof confirmName !== 'string' || confirmName.trim() !== expected)) throw new Invalid(name ? 'type its name exactly to end its life' : `type "life ${life.lifeId}" to end its life`)
  if (!readEnding(e, life.lifeId)) writeFileSync(endingFile(e), JSON.stringify({ lifeId: life.lifeId, at: e.clock(), ...(left ? { left } : {}) }))
  await checkDeath(e)
  return life.lifeId
}

/** Ends the life of a copy, for whoever made it: its name need not be typed. */
export async function endCopy(e: LifeEnv, lifeId: number): Promise<void> {
  const life = readLives(e.keeperData).find((l) => l.diedAt === null)
  if (!life || life.lifeId !== lifeId) return
  if (!life.copyOf) throw new Invalid('it is not a copy')
  if (!readEnding(e, lifeId)) writeFileSync(endingFile(e), JSON.stringify({ lifeId, at: e.clock() }))
  if (await checkDeath(e) !== 'died') throw new Invalid('its life is not over yet')
}

/** Writes down that genes of others were mixed into whoever lives here. */
export function mixedInto(keeperData: string, lifeId: number, at: number, parents: Parent[]): void {
  putLives(keeperData, readLives(keeperData).map((l) => (l.lifeId === lifeId ? { ...l, mixed: [...(l.mixed ?? []), { at, parents }] } : l)))
}

export function setMode(e: LifeEnv, mode: 'alone' | 'with'): void {
  const life = currentLife(e)
  if (!life) throw new Invalid('nobody lives here')
  writeAs(e.owner, e.dataDir, lifeFile(e), JSON.stringify({ ...life, mode }), 0o640)
  writeLives(e, readLives(e.keeperData).map((l) => (l.lifeId === life.lifeId ? { ...l, mode } : l)))
}

/** Talk is closed when it lives on its own, when its life is over, and when nobody lives here. */
export function talkRefusal(e: LifeEnv): string | null {
  if (isOver(e)) return OVER
  if (!existsSync(lifeFile(e))) return existsSync(join(e.dataDir, 'brain.db')) ? null : 'nobody lives here'
  const life = currentLife(e)
  return life?.mode === 'alone' ? 'it is living on its own; Talk is closed' : null
}

/** A creature already living when the life cycle came: registered as life 1, setup marked done. Idempotent. */
export function adoptExisting(e: LifeEnv, life: { bornAt: number; name: string; mode: 'alone' | 'with' }): boolean {
  if (existsSync(livesFile(e)) || existsSync(lifeFile(e)) || !existsSync(join(e.dataDir, 'brain.db'))) return false
  writeAs(e.owner, e.dataDir, lifeFile(e), JSON.stringify({ lifeId: 1, bornAt: life.bornAt, lifespanDays: null, diesAt: null, mode: life.mode, inheritedNote: null }), 0o640)
  writeLives(e, [{ lifeId: 1, name: life.name, bornAt: life.bornAt, lifespanDays: null, diesAt: null, mode: life.mode, diedAt: null, lastWords: null, archivePath: null }])
  const s = readSetup(e.keeperData)
  if (!s.setupDone) writeSetup(e.keeperData, { ...s, setupDone: true })
  return true
}

