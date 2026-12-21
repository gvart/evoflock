/** Records a note from the scripts that change the host or the code:
 *    node /opt/keeper/src/note.ts owner-update <text>
 *  It appends one keeper event { text } through EventLog to $KEEPER_DATA/events.db. */
import { join } from 'node:path'
import { systemNow, type Now } from './clock.ts'
import { EventLog } from './log.ts'

const TYPES = new Set(['owner-update'])

export function note(eventsDb: string, type: string, text: string, now: Now = systemNow): void {
  if (!TYPES.has(type)) throw new Error(`unknown note type: ${type}`)
  const log = new EventLog(eventsDb, now)
  try { log.append({ at: now(), wakeId: null, source: 'keeper', type, payload: { text } }) } finally { log.db.close() }
}

if (import.meta.main) {
  const [type, text] = process.argv.slice(2)
  if (!type || !text) {
    process.stderr.write('usage: note.ts <type> <text>\n')
    process.exit(2)
  }
  note(join(process.env.KEEPER_DATA ?? '/var/lib/keeper', 'events.db'), type, text)
}
