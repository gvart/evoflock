import { startWeb } from './web.ts'
import { userEntry } from './main-sensors.ts'
import { localWeb } from './local-web.ts'
import { Hosts } from './pairing.ts'
import { Federation } from './federation.ts'
import { systemNow } from './clock.ts'
import { Newest } from './upgrade.ts'

const keeperData = process.env.KEEPER_DATA
const creatureData = process.env.CREATURE_DATA
const passwordHash = process.env.WEB_PASSWORD_HASH
const socketPath = process.env.HELPER_SOCKET ?? '/run/keeper/helper.sock'
if (!keeperData || !creatureData || !passwordHash) {
  console.error('KEEPER_DATA, CREATURE_DATA and WEB_PASSWORD_HASH must be set')
  process.exit(1)
}

let creatureUid: number
try { creatureUid = userEntry('/etc/passwd', process.env.CREATURE_USER || 'creature').uid } catch (err) {
  console.error(String(err))
  process.exit(1)
}

// the hosts paired with this observatory, asked what they have every 30 s
const hosts = new Hosts(keeperData, systemNow, { boardPort: Number(process.env.BOARD_FED_PORT ?? 8443) })
const fed = new Federation(hosts, systemNow)
const poll = () => { fed.poll().catch((err) => console.error('web: hosts', err)) }
poll()
setInterval(poll, 30_000).unref()

const web = await startWeb({
  port: Number(process.env.WEB_PORT ?? 8080),
  host: process.env.WEB_HOST ?? '0.0.0.0',
  passwordHash,
  ...(process.env.WEB_APP_KEY_HASH ? { appKeyHash: process.env.WEB_APP_KEY_HASH } : {}),
  ...localWeb({ keeperData, creatureData, socketPath, creatureUid, bareHost: process.env.BARE_HOST !== 'off' }),
  federation: { hosts, fed },
  newest: new Newest(),
  ...(process.env.WATCH_DIR ? { outside: { watch: process.env.WATCH_DIR } } : {}),
})
console.log(`observatory listening on ${process.env.WEB_HOST ?? '0.0.0.0'}:${web.port}`)
web.warm()
process.on('SIGTERM', () => { void web.close().then(() => process.exit(0)) })
