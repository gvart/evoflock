import { lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readAs, removeAs, writeAs, type Owner } from './creature-fs.ts'
import { readLives, writeLives, type LifeEntry } from './lives.ts'
import { Invalid } from './settings.ts'

/** A pause and its end. The engine only knows the file control/pause: while it is there, nothing wakes the creature. Since
 *  when, until when and whose pause it is stand on the keeper's side. Days on pause are no days of its life, so when a pause
 *  is over, the end of its life moves by as long as it took. */
export type Pause = { lifeId: number; at: number; until: number | null; /** it is being ended: what its life is after it */ after?: { diesAt: number | null; pausedMs: number } }
export type PauseEnv = { dataDir: string; keeperData: string; owner: Owner; clock: () => number; /** the end of its life moved */ moved?(): void }

const MAX_MS = 10 * 365 * 86_400_000
const recordFile = (keeperData: string) => join(keeperData, 'pause.json')
const flag = (e: Pick<PauseEnv, 'dataDir'>) => join(e.dataDir, 'control', 'pause')
const flagged = (e: Pick<PauseEnv, 'dataDir'>) => lstatSync(flag(e), { throwIfNoEntry: false }) !== undefined
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

export function readPause(keeperData: string): Pause | null {
  try {
    const p = JSON.parse(readFileSync(recordFile(keeperData), 'utf8'))
    return p && isNum(p.lifeId) && isNum(p.at) && (p.until === null || isNum(p.until)) ? p : null
  } catch { return null }
}
function keep(keeperData: string, p: Pause): void {
  const f = recordFile(keeperData)
  writeFileSync(`${f}.tmp`, JSON.stringify(p), { mode: 0o640 })
  renameSync(`${f}.tmp`, f)
}
export const forgetPause = (keeperData: string): void => rmSync(recordFile(keeperData), { force: true })

/** A life as it is at `now`, with the pause it is on taken out of it. */
export function lifeAt(l: LifeEntry, p: Pause | null, now: number): LifeEntry {
  if (!p || p.lifeId !== l.lifeId || l.diedAt !== null) return l
  if (p.after) return { ...l, ...p.after }
  const ms = Math.max(0, now - p.at)
  return { ...l, diesAt: l.diesAt === null ? null : l.diesAt + ms, pausedMs: (l.pausedMs ?? 0) + ms }
}

export function checkUntil(v: unknown): number | null {
  if (v === undefined || v === null) return null
  if (!isNum(v) || !Number.isInteger(v)) throw new Invalid('until must be a time in milliseconds, or null')
  return v
}

/** Begins a pause, or gives the one it is on another end. */
export function pause(e: PauseEnv, until: number | null): void {
  const now = e.clock()
  if (until !== null && (until <= now || until > now + MAX_MS)) throw new Invalid('a pause must end later than now, and within ten years')
  checkPause(e)
  const life = readLives(e.keeperData).find((l) => l.diedAt === null)
  // kept first: a pause nobody knows the beginning of would cost it days of its life
  if (life) keep(e.keeperData, { lifeId: life.lifeId, at: readPause(e.keeperData)?.at ?? now, until })
  writeAs(e.owner, e.dataDir, flag(e), '')
}

/** Ends its pause. Every step can be done again: one that was cut short is finished by the next check. */
export function resume(e: PauseEnv): void {
  const p = readPause(e.keeperData), lives = readLives(e.keeperData)
  const life = p && lives.find((l) => l.lifeId === p.lifeId && l.diedAt === null)
  if (life) {
    const { diesAt, pausedMs = 0 } = lifeAt(life, p, e.clock())
    const after = { diesAt, pausedMs }
    keep(e.keeperData, { ...p, after })
    writeLives(e.keeperData, lives.map((l) => (l === life ? { ...l, ...after } : l)))
    // before the file goes: its engine would take an end that has passed meanwhile for the end of its life
    const file = join(e.dataDir, 'life.json')
    let told: unknown = null
    try { told = JSON.parse(readAs(e.owner, e.dataDir, file) || 'null') } catch { /* it changed it: lives.json is what counts */ }
    if (told && typeof told === 'object') writeAs(e.owner, e.dataDir, file, JSON.stringify({ ...told, ...after }), 0o640)
    if (diesAt !== null) try { e.moved?.() } catch (err) { console.error('its model was not told of the new end of its life:', (err as Error).message) }
  }
  removeAs(e.owner, e.dataDir, flag(e))
  forgetPause(e.keeperData)
}

/** Ends a pause whose time has come, or that somebody took away without a word. Whether it ended one that was due. */
export function checkPause(e: PauseEnv): boolean {
  const p = readPause(e.keeperData)
  if (!p) return false
  const due = p.until !== null && e.clock() >= p.until
  if (!due && !p.after && flagged(e)) return false
  resume(e)
  return due
}
