import { execFileSync } from 'node:child_process'
import { mkdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { startHelper, handle, listBackups, type HelperEnv } from './helper.ts'
import { systemNow } from './clock.ts'
import { resolveOwner } from './creature-fs.ts'

const dataDir = process.env.CREATURE_DATA
const keeperData = process.env.KEEPER_DATA
const socketPath = process.env.HELPER_SOCKET ?? '/run/keeper/helper.sock'
if (!dataDir || !keeperData) {
  console.error('CREATURE_DATA and KEEPER_DATA must be set')
  process.exit(1)
}
const backupDir = join(keeperData, 'backups')
mkdirSync(backupDir, { recursive: true })
mkdirSync(dirname(socketPath), { recursive: true })

const env: HelperEnv = {
  dataDir, backupDir, creatureHome: process.env.CREATURE_HOME ?? '/home/creature', clock: systemNow, owner: resolveOwner(dataDir),
  service: (action) => { execFileSync('systemctl', [action, 'creature.service'], { stdio: 'ignore', timeout: 60_000 }) },
  isEnabled: () => {
    try { execFileSync('systemctl', ['is-enabled', '--quiet', 'creature.service'], { stdio: 'ignore', timeout: 10_000 }); return true } catch { return false }
  },
}

// Daily backup runs inside this process (no separate systemd timer): once at startup if the
// newest backup is over a day old or missing, then every 24 hours.
const DAY = 24 * 3600_000
function backupNow(): void {
  const r = handle({ do: 'backup' }, env)
  if (!r.ok) console.error('backup failed:', r.error)
}
const newest = listBackups(backupDir).at(-1)
let age = Infinity
try { if (newest) age = systemNow() - statSync(join(backupDir, newest)).mtimeMs } catch { /* treat as missing */ }
if (age > DAY) backupNow()
setInterval(backupNow, DAY)

await startHelper({ socketPath, env })
console.log(`helper listening on ${socketPath}`)
