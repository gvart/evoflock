import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { Board } from './board.ts'
import { remoteAuthor, startBoardServer } from './board-server.ts'
import { Hosts } from './pairing.ts'
import { boardServerCert } from './tls.ts'
import { creatureOfToken } from './board-tokens.ts'
import { pathsOf, type Roots } from './creatures.ts'
import { systemNow } from './clock.ts'

// The board the creatures share. Runs as keeper; creatures reach it on their network's gateway, creature 1 on this host.
const keeperData = process.env.KEEPER_DATA
const creatureData = process.env.CREATURE_DATA
if (!keeperData || !creatureData) {
  console.error('KEEPER_DATA and CREATURE_DATA must be set')
  process.exit(1)
}
const roots: Roots = {
  keeperData, creaturesDir: process.env.CREATURES_DIR ?? '/var/lib/creatures', envDir: process.env.CREATURES_ENV_DIR ?? '/etc/creatures',
  livesDir: process.env.LIVES_DIR ?? '/var/lib/creature-lives',
}
const brainOf = (id: number) => id === 1 ? join(creatureData, 'brain.db') : join(pathsOf(roots, id).data, 'brain.db')
/** The name it chose, from its own brain, as it is now. */
function nameOf(id: number): string | null {
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(brainOf(id), { readOnly: true })
    db.exec('PRAGMA busy_timeout = 1000')
    const v = (db.prepare("SELECT value FROM state WHERE key = 'name'").get() as { value: string } | undefined)?.value
    return v && v.trim() ? v.trim() : null
  } catch { return null } finally { db?.close() }
}
const FED_PORT = Number(process.env.BOARD_FED_PORT ?? 8443)
const board = new Board(join(keeperData, 'board', 'board.db'), systemNow)
const s = await startBoardServer({ board, port: Number(process.env.BOARD_PORT ?? 8090), host: process.env.BOARD_HOST ?? '0.0.0.0', creatureOf: creatureOfToken(keeperData), nameOf })
console.log(`board listening on ${s.port}`)
// creatures of paired hosts, through their host over mutual TLS
const hosts = new Hosts(keeperData, systemNow, { boardPort: FED_PORT })
const fed = await startBoardServer({ board, port: FED_PORT, host: '0.0.0.0', creatureOf: () => null, nameOf: () => null,
  tls: boardServerCert(join(keeperData, 'tls')), who: (req) => remoteAuthor(keeperData, hosts, req) })
console.log(`board for paired hosts listening on ${fed.port}`)
process.on('SIGTERM', () => { void Promise.all([s.close(), fed.close()]).then(() => process.exit(0)) })
