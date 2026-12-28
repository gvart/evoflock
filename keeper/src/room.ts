import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** How much memory the container of an agent may use, in GB. 2 unless its person gave it more: some programs, such as one
 *  that makes a voice, are ended by the system in 2 GB. It holds from the next time its container starts. */
export const ROOMS = [2, 4] as const
export type RoomGb = typeof ROOMS[number]
export const ROOM = 2
/** A computer with less memory than this offers no larger room: the house and the others need theirs. */
export const LARGE_FROM_MB = 7_000
export type RoomCommand = { do: 'room-set'; memory?: unknown }

const file = (keeperData: string) => join(keeperData, 'room.json')
export function readRoom(keeperData: string): RoomGb {
  try { const v = (JSON.parse(readFileSync(file(keeperData), 'utf8')) as { memoryGb?: unknown }).memoryGb; return ROOMS.find((r) => r === v) ?? ROOM } catch { return ROOM }
}
export function keepRoom(keeperData: string, memoryGb: RoomGb): void {
  const f = file(keeperData)
  if (memoryGb === ROOM) return rmSync(f, { force: true })
  writeFileSync(`${f}.tmp`, JSON.stringify({ memoryGb }), { mode: 0o640 })
  renameSync(`${f}.tmp`, f)
}
