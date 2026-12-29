import { statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { startRelay } from './relay.ts'
import { keyReader, MODELS_DIR, readDesk } from './models.ts'
import { CONNECTIONS_DIR } from './connection-store.ts'
import { openSpend, type Spend } from './spend.ts'
import { DOOR } from './far.ts'

// Forwards a creature's model calls to the model it was given, and counts what the paid ones cost. Runs as keeper-relay, in
// no other group: it reads the models and their keys, and nothing of the keeper's. In the same way it makes the calls of a
// creature to a connection it was given. Creatures reach it on their network's
// gateway, creature 1 on this host.
const FILE = join(process.env.STATE_DIRECTORY ?? '/var/lib/keeper-relay', 'spend.db')
let count: Spend | null = null
const open = (): Spend => (count ??= openSpend(FILE, { zone: () => readDesk(MODELS_DIR).timeZone }))
try { open() } catch (err) { console.error('what was spent cannot be opened, so no paid call is made; other models work:', (err as Error).message) }
// until it can be opened, each paid call tries again, and is refused when that fails
const spend = new Proxy({} as Spend, { get: (_t, name: keyof Spend) => open()[name] })
const s = await startRelay({ dir: MODELS_DIR, port: Number(process.env.RELAY_PORT ?? 8091), host: process.env.RELAY_HOST ?? '0.0.0.0', keyOf: keyReader(MODELS_DIR), connections: CONNECTIONS_DIR, asks: join(dirname(FILE), 'asks.db'), files: join(dirname(FILE), 'files'), uses: join(dirname(FILE), 'uses.db'), github: join(dirname(FILE), 'github.sealed'), spend, door: process.env.FAR_DOOR ?? DOOR })
console.log(`relay listening on ${s.port}`)
// when a house moves in, its counts take the place of these: they are read by a new start, which whoever runs this sees to
const which = () => { try { return statSync(FILE).ino } catch { return null } }
const first = which()
setInterval(() => { const now = which(); if (first !== null && now !== null && now !== first) { console.log('the counts were replaced; starting again'); process.exit(1) } }, 5_000)
process.on('SIGTERM', () => { void s.close().then(() => { count?.close(); process.exit(0) }) })
