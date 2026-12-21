import { execFileSync } from 'node:child_process'
import { chownSync, copyFileSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { startHelper, handle, listBackups, type HelperEnv } from './helper.ts'
import { systemNow } from './clock.ts'
import { resolveOwner } from './creature-fs.ts'
import { adoptExisting, type LifeOps } from './lifecycle.ts'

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

const creatureHome = process.env.CREATURE_HOME ?? '/home/creature'
const owner = resolveOwner(dataDir)
const sh = (cmd: string, args: string[], timeout = 60_000, cwd?: string) => execFileSync(cmd, args, { stdio: 'ignore', timeout, cwd })
const asCreature = (args: string[], timeout = 60_000, cwd?: string) => sh('runuser', ['-u', 'creature', '--', 'env', `HOME=${creatureHome}`, 'PATH=/usr/local/bin:/usr/bin:/bin', ...args], timeout, cwd)
// the engine bundle update-engine keeps: every new creature starts from it
const ENGINE_BUNDLE = join(keeperData, 'engine', 'engine.bundle')
let claudeAt = 0
let claudeWas: 'ok' | 'missing' | 'failed' = 'missing'
const ops: LifeOps = {
  active: () => { try { sh('systemctl', ['is-active', '--quiet', 'creature.service'], 10_000); return true } catch { return false } },
  stop: () => sh('systemctl', ['stop', 'creature.service']),
  disable: () => sh('systemctl', ['disable', 'creature.service']),
  enableStart: () => sh('systemctl', ['enable', '--now', 'creature.service']),
  freshEngine: (dir) => {
    const tmp = '/tmp/engine-birth.bundle'
    copyFileSync(ENGINE_BUNDLE, tmp)
    try {
      sh('chmod', ['0644', tmp])
      asCreature(['git', 'clone', '-q', '-b', 'main', tmp, dir], 300_000)
      asCreature(['git', '-C', dir, 'remote', 'remove', 'origin'])
      asCreature(['npm', 'ci', '--omit=dev', '--no-audit', '--no-fund'], 900_000, dir)
    } finally { rmSync(tmp, { force: true }) }
  },
  creatureDir: (dir) => { mkdirSync(dir, { recursive: true }); chownSync(dir, owner.uid, owner.gid) },
  lockDown: (dir) => sh('chown', ['-R', `0:${process.getgid!()}`, dir], 300_000),
  // a token in /etc/creature.env, and one short call that works with it; checked at most every 10 minutes
  claude: () => {
    if (Date.now() - claudeAt < 600_000) return claudeWas
    claudeAt = Date.now()
    let token = ''
    try { token = /^CLAUDE_CODE_OAUTH_TOKEN=(.+)$/m.exec(readFileSync('/etc/creature.env', 'utf8'))?.[1]?.trim() ?? '' } catch { /* missing */ }
    if (!token) return (claudeWas = 'missing')
    try {
      execFileSync('runuser', ['-u', 'creature', '--', 'env', `HOME=${creatureHome}`, `CLAUDE_CODE_OAUTH_TOKEN=${token}`, `${creatureHome}/.local/bin/claude`, '-p', 'Reply with the word ok.', '--model', 'haiku', '--max-turns', '1'], { stdio: 'ignore', timeout: 90_000 })
      return (claudeWas = 'ok')
    } catch { return (claudeWas = 'failed') }
  },
}

const env: HelperEnv = {
  dataDir, backupDir, creatureHome, clock: systemNow, owner,
  life: { keeperData, livesDir: process.env.LIVES_DIR ?? '/var/lib/creature-lives', ops },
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

// The creature living before the life cycle came is life 1 (Wren, born 21 December 2026 16:37 Berlin), with setup done.
if (adoptExisting({ dataDir, backupDir, creatureHome, keeperData, livesDir: env.life!.livesDir, clock: systemNow, owner, ops }, { bornAt: Date.UTC(2026, 11, 21, 15, 37), name: 'Wren', mode: 'with' })) {
  console.log('adopted the living creature as life 1')
}
// its end, when it has one: checked every minute
setInterval(() => {
  const r = handle({ do: 'life-check' }, env)
  if (!r.ok) console.error('life check failed:', r.error)
  else if (r.note === 'died') console.log('its life is over; archived')
}, 60_000)

await startHelper({ socketPath, env })
console.log(`helper listening on ${socketPath}`)
