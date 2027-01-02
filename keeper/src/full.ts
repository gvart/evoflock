import { statfsSync } from 'node:fs'

/** A disk without room. Everything else that goes wrong while saving is for the log; this its person can change. */
export const FULL = 'the disk of this computer is full, so this could not be saved; make room on it and try again'
/** Under this nothing big can be saved any more, and soon nothing at all. */
const LOW = 1_500_000_000

/** What the system says (ENOSPC, EDQUOT), and what a database does: SQLITE_FULL, and SQLITE_IOERR_SHMSIZE when it is only opened. */
export function isFull(err: unknown): boolean {
  const e = err as { code?: unknown; errcode?: unknown; message?: unknown } | null | undefined
  return e?.code === 'ENOSPC' || e?.code === 'EDQUOT' || e?.errcode === 13 || e?.errcode === 4874
    // from a program of its own, and from a copy of a database, only the words come
    || (typeof e?.message === 'string' && /\bENOSPC\b|database or disk is full/.test(e.message))
}
/** The words for something that failed for no reason of its person's: that the disk is full, or `other`. */
export const wentWrong = (err: unknown, other: string): string => (isFull(err) ? FULL : other)

/** What its person has to hear before the disk is full. `dir`: a folder on it. */
export function diskTrouble(dir: string, room: (dir: string) => number = (d) => { const s = statfsSync(d); return s.bavail * s.bsize }): string | null {
  let free: number
  try { free = room(dir) } catch { return null }
  if (free >= LOW) return null
  const left = free < 50e6 ? 'The disk of this computer is full.' : `The disk of this computer has only ${free < 1e9 ? `${Math.round(free / 1e6)} MB` : `${(free / 1e9).toFixed(1)} GB`} left.`
  return `${left} Without room your agents can’t save what they do and learn. Delete something there that you don’t need.`
}
