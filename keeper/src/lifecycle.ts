import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { readAs, writeAs, type Owner } from './creature-fs.ts'
import { parseAccounts } from './accounts.ts'
import { readLives, type LifeEntry } from './lives.ts'
import { readSetup, writeSetup } from './setup.ts'
import { Invalid } from './settings.ts'

/** What only root can do, kept apart so tests can fake it. */
export type LifeOps = {
  active(): boolean // creature.service is running
  stop(): void
  disable(): void
  enableStart(): void
  /** A fresh engine repo at `dir`, cloned as the creature from the latest bundle, with npm ci. */
  freshEngine(dir: string): void
  /** An empty folder at `dir` that the creature owns. */
  creatureDir(dir: string): void
  /** root:keeper, so keeper can read it and a later creature cannot write it. */
  lockDown(dir: string): void
  /** Whether the creature's Claude login is there and works. Never returns the token. */
  claude(): 'ok' | 'missing' | 'failed'
}
export type LifeEnv = {
  dataDir: string; backupDir: string; creatureHome: string; keeperData: string; livesDir: string
  clock: () => number; owner: Owner; ops: LifeOps
}
export type NewLife = { lifespanDays: number | null; mode: 'alone' | 'with'; firstMessage?: string; lastNoteFrom?: number }
export type Birth = { state: 'preparing' | 'failed'; lifeId: number; error?: string }

const DAY = 86_400_000
export const DEATH_GRACE = 3 * 3_600_000 // after the end, a last wake that never came is not waited for longer
const CLAUDE_KEEP = ['projects', 'file-history', 'sessions', 'session-env', 'shell-snapshots', 'plans', 'todos', 'backups', 'debug']

const livesFile = (e: LifeEnv) => join(e.keeperData, 'lives.json')
const birthFile = (e: LifeEnv) => join(e.keeperData, 'birth.json')
const lifeFile = (e: LifeEnv) => join(e.dataDir, 'life.json')

function writeLives(e: LifeEnv, lives: LifeEntry[]): void {
  writeFileSync(`${livesFile(e)}.tmp`, JSON.stringify(lives, null, 2) + '\n', { mode: 0o640 })
  renameSync(`${livesFile(e)}.tmp`, livesFile(e))
}

export function readBirth(keeperData: string): Birth | null {
  try { return JSON.parse(readFileSync(join(keeperData, 'birth.json'), 'utf8')) as Birth } catch { return null }
}

/** The life record of whoever lives here now, or null. */
export function currentLife(e: LifeEnv): { lifeId: number; bornAt: number; lifespanDays: number | null; diesAt: number | null; mode: 'alone' | 'with' } | null {
  try {
    const v = JSON.parse(readAs(e.owner, e.dataDir, lifeFile(e)) || 'null')
    return v && typeof v.lifeId === 'number' ? v : null
  } catch { return null }
}

function ended(e: LifeEnv): { at: number; lastWords: string | null } | null {
  try { return JSON.parse(readFileSync(join(e.dataDir, 'ended.json'), 'utf8')) } catch { return null }
}

/** The name it chose, from its brain. */
export function chosenName(brain: string): string | null {
  if (!existsSync(brain)) return null
  try {
    const db = new DatabaseSync(brain, { readOnly: true })
    try { return (db.prepare("SELECT value FROM state WHERE key = 'name'").get() as { value: string } | undefined)?.value ?? null } finally { db.close() }
  } catch { return null }
}

export function checkNewLife(v: Record<string, unknown>): NewLife {
  const extra = Object.keys(v).filter((k) => !['do', 'lifespanDays', 'mode', 'firstMessage', 'lastNoteFrom'].includes(k))
  if (extra.length) throw new Invalid(`unexpected fields: ${extra.join(', ')}`)
  const d = v.lifespanDays
  if (d !== null && !(typeof d === 'number' && Number.isInteger(d) && d >= 1 && d <= 36500)) throw new Invalid('lifespanDays must be a whole number of days from 1 to 36500, or null for no end')
  if (v.mode !== 'alone' && v.mode !== 'with') throw new Invalid('mode must be alone or with')
  if (v.firstMessage !== undefined && (typeof v.firstMessage !== 'string' || v.firstMessage.length > 4000)) throw new Invalid('firstMessage must be up to 4000 characters')
  if (v.lastNoteFrom !== undefined && !(typeof v.lastNoteFrom === 'number' && Number.isInteger(v.lastNoteFrom))) throw new Invalid('lastNoteFrom must be a life id')
  return {
    lifespanDays: d as number | null, mode: v.mode,
    ...(typeof v.firstMessage === 'string' && v.firstMessage.trim() ? { firstMessage: v.firstMessage } : {}),
    ...(typeof v.lastNoteFrom === 'number' ? { lastNoteFrom: v.lastNoteFrom } : {}),
  }
}

/** Checks a birth may start, archiving a life that has ended first. Returns the new life's id. */
export function startBirth(e: LifeEnv, n: NewLife): number {
  if (!readSetup(e.keeperData).setupDone) throw new Invalid('finish setting up first')
  if (readBirth(e.keeperData)?.state === 'preparing') throw new Invalid('a creature is already being woken')
  const life = currentLife(e)
  if (life) {
    if (checkDeath(e) !== 'died') throw new Invalid('a creature is alive; only one lives here at a time')
  } else if (existsSync(join(e.dataDir, 'brain.db'))) {
    throw new Invalid('a creature lives here that is not registered as a life; nothing was changed')
  }
  if (e.ops.active()) throw new Invalid('creature.service is running; nothing was changed')
  const lives = readLives(e.keeperData)
  const lifeId = Math.max(0, ...lives.map((l) => l.lifeId)) + 1
  if (n.lastNoteFrom !== undefined && !lives.some((l) => l.lifeId === n.lastNoteFrom && l.diedAt !== null)) throw new Invalid('no ended life with that id')
  writeFileSync(birthFile(e), JSON.stringify({ state: 'preparing', lifeId } satisfies Birth))
  return lifeId
}

function clearDir(dir: string): void {
  let names: string[] = []
  try { names = readdirSync(dir) } catch { return }
  for (const f of names) rmSync(join(dir, f), { recursive: true, force: true })
}

/** A clean birth: a fresh brain, home, face and engine; the Claude login, the accounts it was given and the limits stay. */
export function birth(e: LifeEnv, n: NewLife, lifeId: number): void {
  try {
    const { ops } = e
    ops.stop()
    // the data folder: everything but its config and limits
    for (const f of readdirSync(e.dataDir)) {
      if (f === 'config.json') continue
      if (f === 'control') { for (const c of readdirSync(join(e.dataDir, f))) if (c !== 'limits.json') rmSync(join(e.dataDir, f, c), { recursive: true, force: true }); continue }
      rmSync(join(e.dataDir, f), { recursive: true, force: true })
    }
    for (const f of existsSync(e.backupDir) ? readdirSync(e.backupDir) : []) if (/^(brain|before-restore)-.*\.db$/.test(f)) rmSync(join(e.backupDir, f), { force: true })
    clearDir(join(e.creatureHome, 'home'))
    rmSync(join(e.creatureHome, 'face'), { recursive: true, force: true })
    for (const d of CLAUDE_KEEP) rmSync(join(e.creatureHome, '.claude', d), { recursive: true, force: true })
    // accounts it made itself were its own; the ones it was given stay
    const acc = join(e.creatureHome, 'accounts.json')
    if (existsSync(acc)) writeAs(e.owner, e.creatureHome, acc, JSON.stringify(parseAccounts(readFileSync(acc, 'utf8')).filter((a) => a.by !== 'self'), null, 2) + '\n', 0o600)
    ops.creatureDir(join(e.creatureHome, 'home'))
    rmSync(join(e.creatureHome, 'engine'), { recursive: true, force: true })
    ops.freshEngine(join(e.creatureHome, 'engine'))

    const lives = readLives(e.keeperData)
    const note = n.lastNoteFrom !== undefined ? lives.find((l) => l.lifeId === n.lastNoteFrom)?.lastWords ?? null : null
    const bornAt = e.clock()
    const diesAt = n.lifespanDays === null ? null : bornAt + n.lifespanDays * DAY
    writeAs(e.owner, e.dataDir, lifeFile(e), JSON.stringify({ lifeId, bornAt, lifespanDays: n.lifespanDays, diesAt, mode: n.mode, inheritedNote: note }), 0o640)
    if (n.firstMessage) writeAs(e.owner, e.dataDir, join(e.dataDir, 'control', 'inbox', `${bornAt}-first.json`), JSON.stringify({ text: n.firstMessage }))
    writeLives(e, [...lives, { lifeId, name: null, bornAt, lifespanDays: n.lifespanDays, diesAt, mode: n.mode, diedAt: null, lastWords: null, archivePath: null }])
    rmSync(birthFile(e), { force: true })
    ops.enableStart()
  } catch (err) {
    writeFileSync(birthFile(e), JSON.stringify({ state: 'failed', lifeId, error: err instanceof Error ? err.message : String(err) } satisfies Birth))
  }
}

function move(from: string, to: string): void {
  try { lstatSync(from) } catch { return }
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

const slug = (s: string | null) => (s ?? 'unnamed').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'unnamed'

/** When its end has come and its last wake is over (or was not had in time): stop it for good and
 *  move everything it was into a read-only archive. Nothing is deleted. */
export function checkDeath(e: LifeEnv): 'died' | 'alive' | 'none' {
  const life = currentLife(e)
  if (!life) return 'none'
  const now = e.clock()
  const end = ended(e)
  if (life.diesAt === null || now < life.diesAt || (!end && now < life.diesAt + DEATH_GRACE)) return 'alive'
  e.ops.stop()
  e.ops.disable()
  const lives = readLives(e.keeperData)
  const name = chosenName(join(e.dataDir, 'brain.db')) ?? lives.find((l) => l.lifeId === life.lifeId)?.name ?? null
  mkdirSync(e.livesDir, { recursive: true })
  const dest = join(e.livesDir, `${life.lifeId}-${slug(name)}`)
  mkdirSync(dest)
  for (const f of ['brain.db', 'brain.db-wal', 'brain.db-shm', 'journal', 'ended.json', 'life.json']) move(join(e.dataDir, f), join(dest, f))
  mkdirSync(join(dest, 'backups'))
  for (const f of existsSync(e.backupDir) ? readdirSync(e.backupDir) : []) if (/^(brain|before-restore)-.*\.db$/.test(f)) move(join(e.backupDir, f), join(dest, 'backups', f))
  move(join(e.creatureHome, 'home'), join(dest, 'home'))
  move(join(e.creatureHome, 'face'), join(dest, 'face'))
  move(join(e.creatureHome, 'engine'), join(dest, 'engine'))
  e.ops.creatureDir(join(e.creatureHome, 'home'))
  const entry: LifeEntry = {
    lifeId: life.lifeId, name, bornAt: life.bornAt, lifespanDays: life.lifespanDays, diesAt: life.diesAt, mode: life.mode,
    diedAt: end?.at ?? now, lastWords: end?.lastWords ?? null, archivePath: dest,
  }
  writeFileSync(join(dest, 'life-entry.json'), JSON.stringify(entry, null, 2) + '\n')
  readOnly(dest)
  e.ops.lockDown(dest)
  writeLives(e, [...lives.filter((l) => l.lifeId !== life.lifeId), entry].sort((a, b) => a.lifeId - b.lifeId))
  return 'died'
}

export function setMode(e: LifeEnv, mode: 'alone' | 'with'): void {
  const life = currentLife(e)
  if (!life) throw new Invalid('nobody lives here')
  writeAs(e.owner, e.dataDir, lifeFile(e), JSON.stringify({ ...life, mode }), 0o640)
  writeLives(e, readLives(e.keeperData).map((l) => (l.lifeId === life.lifeId ? { ...l, mode } : l)))
}

/** Talk is closed when it lives on its own, and when nobody lives here. */
export function talkRefusal(e: LifeEnv): string | null {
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

