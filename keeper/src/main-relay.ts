import { startRelay } from './relay.ts'
import { keyReader, MODELS_DIR } from './models.ts'

// Forwards a creature's model calls to the model it was given. Runs as keeper-relay, in no other group: it reads the
// models and their keys, and nothing of the keeper's. Creatures reach it on their network's gateway, creature 1 on this host.
const s = await startRelay({ dir: MODELS_DIR, port: Number(process.env.RELAY_PORT ?? 8091), host: process.env.RELAY_HOST ?? '0.0.0.0', keyOf: keyReader(MODELS_DIR) })
console.log(`relay listening on ${s.port}`)
process.on('SIGTERM', () => { void s.close().then(() => process.exit(0)) })
