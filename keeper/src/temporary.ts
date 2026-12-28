import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { readLives, writeLives, type LifeEntry, type Temporary } from './lives.ts'

/** An agent that is here for some work: it starts empty, leaves a day after the work is done, and is erased some time after
 *  that, unless its person keeps it. What it is here for stands in its entry in lives.json; one without that is never erased. */

const DAY = 86_400_000
/** How long one that has left can be brought back. Null: it is never erased. */
export const RULE_DAYS = [7, 30, 90] as const
const RULE = 30
/** Between the word that one will be erased and the erasing there is always a week, also when the rule was just made shorter. */
export const TOLD_MS = 7 * DAY
const LEAVES_MS = DAY, QUIET_MS = 14 * DAY
export const MAX_WORK = 300
/** The one that looks after the home suggests to keep one at most once in this time, unless its person just wrote to it. */
export const SUGGEST_MS = 7 * DAY
/** Its work is done and it leaves within this time. */
export const SOON_MS = 2 * DAY
const MAX_WHY = 400

export type TempCommand = { do: 'temp-get' } | { do: 'temp-rule'; days: unknown } | { do: 'temp-sweep' }
  | { do: 'temp-keep'; /** one that has left: it stays in the archive; left out: whoever lives there stays here */ life?: unknown } | { do: 'temp-end' } | { do: 'temp-suggest'; /** who looks after the home */ by: number; of: number; why: unknown; /** its person wrote to it just now */ asked: boolean } | { do: 'temp-heard'; life: unknown; what: unknown } | { do: 'temp-step'; /** when it leaves, as its jobs and its talk say */ leaves: unknown }
/** What waits for a word of the person about one: whether to keep it, or that it is erased within a week. */
export type TempWait = { what: 'keep' | 'erase'; creature: number; life: number; name: string | null; work: string; at: number; /** keep: why */ why?: string; /** when it leaves, or is erased */ when: number | null }
/** `erased`: when those that have left are erased, by "<creature>-<life>". */
export type TempAnswer = { days: number | null; erased: Record<string, number>; waits: TempWait[] }

export function whyOf(v: unknown): string | null {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''
  return s && s.length <= MAX_WHY ? s : null
}
const file = (house: string) => join(house, 'temporary.json')
export function readRule(house: string): number | null {
  let v: unknown
  try { v = (JSON.parse(readFileSync(file(house), 'utf8')) as { days?: unknown }).days } catch (err) {
    // a rule that cannot be read erases nobody
    return (err as NodeJS.ErrnoException).code === 'ENOENT' ? RULE : null
  }
  return RULE_DAYS.find((d) => d === v) ?? null
}
export function keepRule(house: string, days: number | null): void {
  const f = file(house)
  writeFileSync(`${f}.tmp`, JSON.stringify({ days }), { mode: 0o640 })
  renameSync(`${f}.tmp`, f)
}

/** What it did, as its jobs, its projects and its talk have it. Times in ms, 0: never. */
export type Seen = { /** a job or a project of it is not over */ open: boolean; /** when its person last took a result */ took: number; /** when its person last said something to it */ said: number; /** when anything last changed in its work */ last: number }
/** When it leaves: a day after its result was taken, or two weeks after anything last happened, and a day. Null: not while it has work. */
export function leavesAt(t: Temporary, s: Seen): number | null {
  if (s.open) return null
  // whoever writes to it after that has more for it
  if (s.took > 0 && s.said <= s.took) return s.took + LEAVES_MS
  return Math.max(t.since, s.took, s.said, s.last) + QUIET_MS + LEAVES_MS
}

/** When one that has left is erased; null: never, or it is already. `bred`: somebody was born from it. */
export function erasedAt(l: LifeEntry, days: number | null, bred: boolean): number | null {
  if (!l.temp || l.diedAt === null || l.erased !== undefined || days === null || bred) return null
  return Math.max(l.diedAt + days * DAY, l.temp.told === undefined ? 0 : l.temp.told + TOLD_MS)
}

const GOING = '.erasing-'
/** Takes away all that was kept of a life that is over: its mind, its versions, its look and its files. That it lived stays.
 *  Cut short, it is finished by the next one. */
export function eraseLife(keeperData: string, lifeId: number, now: number, writable: (dir: string) => void): void {
  const l = readLives(keeperData).find((x) => x.lifeId === lifeId)
  if (!l || l.diedAt === null) throw new Error('only a life that is over can be erased')
  let going: string | null = null
  if (l.archivePath !== null) {
    going = join(dirname(l.archivePath), GOING + basename(l.archivePath))
    // from here on nobody finds it half there
    if (existsSync(l.archivePath)) renameSync(l.archivePath, going)
  }
  writeLives(keeperData, readLives(keeperData).map((x) => (x.lifeId === lifeId ? { ...x, archivePath: null, erased: now, lost: 'It was here for some work, and was erased.' } : x)))
  if (going !== null) finishErasing(dirname(going), writable)
}
/** What an erasing that was cut short left behind. */
export function finishErasing(livesDir: string, writable: (dir: string) => void): void {
  if (!existsSync(livesDir)) return
  for (const d of readdirSync(livesDir)) if (d.startsWith(GOING)) { const p = join(livesDir, d); writable(p); rmSync(p, { recursive: true, force: true }) }
}
