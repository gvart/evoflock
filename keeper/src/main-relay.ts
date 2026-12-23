import { startRelay } from './relay.ts'
import { KEYS_FILE, keyReader } from './models.ts'

// Forwards a creature's model calls to the model it was given. Runs as keeper-relay, the only user beside root that can
// read the keys; creatures reach it on their network's gateway, creature 1 on this host.
const keeperData = process.env.KEEPER_DATA
if (!keeperData) {
  console.error('KEEPER_DATA must be set')
  process.exit(1)
}
const s = await startRelay({ keeperData, port: Number(process.env.RELAY_PORT ?? 8091), host: process.env.RELAY_HOST ?? '0.0.0.0', keyOf: keyReader(KEYS_FILE) })
console.log(`relay listening on ${s.port}`)
process.on('SIGTERM', () => { void s.close().then(() => process.exit(0)) })
