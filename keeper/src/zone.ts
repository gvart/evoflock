// The clock of this home: the time zone its days, jobs and nights go by. A rented server counts in UTC, and a home in a
// container keeps the zone it was made with, wherever its person is now: so the person can choose another one.
import { chmodSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isZone } from './models.ts'

const FILE = 'zone.json'
const read = new Map<string, { at: number; zone: string | null }>()

/** The one that was chosen, null before that. Read again when the file is another one. */
export function savedZone(house: string | undefined): string | null {
  if (!house) return null
  const f = join(house, FILE)
  let at: number
  try { at = statSync(f).mtimeMs } catch { return null }
  const had = read.get(f)
  if (had?.at === at) return had.zone
  let zone: string | null = null
  try { const z: unknown = JSON.parse(readFileSync(f, 'utf8')).zone; if (isZone(z)) zone = z } catch { /* as if none was chosen */ }
  read.set(f, { at, zone })
  return zone
}
export function saveZone(house: string, zone: string): void {
  const f = join(house, FILE)
  writeFileSync(`${f}.tmp`, JSON.stringify({ zone }))
  // every program of the home reads it, whatever the umask of the one that wrote it
  chmodSync(`${f}.tmp`, 0o644)
  renameSync(`${f}.tmp`, f)
  read.delete(f)
}
/** The zone this program runs in. */
export const ownZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone
/** This program goes by the chosen zone, now and when another one is chosen. Call it before anything asks for the time of day. */
export function followZone(house: string, every = 30_000): void {
  const look = () => { const z = savedZone(house); if (z && process.env.TZ !== z) process.env.TZ = z }
  look()
  setInterval(look, every).unref()
}
