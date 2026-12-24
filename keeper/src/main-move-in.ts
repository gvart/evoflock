import { placesHere } from './moving.ts'
import { moveIn } from './move-in.ts'

// Run as root before anything of the house does, at each start of a container and by the helper on a computer: when a file
// waits, the house in it is unpacked. Otherwise it does nothing.
const keeperData = process.env.KEEPER_DATA
if (!keeperData) { console.error('KEEPER_DATA must be set'); process.exit(1) }
await moveIn(placesHere(keeperData))
