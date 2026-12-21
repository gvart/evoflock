import { execFile, execFileSync, spawn } from 'node:child_process'
import { chmodSync, chownSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { note } from './note.ts'
import { dirname, join } from 'node:path'
import { startHelper, handle, listBackups, type HelperEnv } from './helper.ts'
import { systemNow } from './clock.ts'
import { resolveOwner } from './creature-fs.ts'
import { ClaudeConnect, envVar } from './claude-auth.ts'
import { abandonBirth, adoptExisting, type LifeOps } from './lifecycle.ts'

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
// the same as the creature, without holding up the helper
const asCreatureAsync = (args: string[], timeout = 60_000, cwd?: string) => new Promise<void>((resolve, reject) => {
  execFile('runuser', ['-u', 'creature', '--', 'env', `HOME=${creatureHome}`, 'PATH=/usr/local/bin:/usr/bin:/bin', ...args], { timeout, cwd }, (err) => err ? reject(new Error(`${args[0]} failed`)) : resolve())
})
// the engine bundle update-engine keeps: every new creature starts from it
const ENGINE_BUNDLE = join(keeperData, 'engine', 'engine.bundle')
const ops: LifeOps = {
  active: () => { try { sh('systemctl', ['is-active', '--quiet', 'creature.service'], 10_000); return true } catch { return false } },
  stop: () => sh('systemctl', ['stop', 'creature.service']),
  disable: () => sh('systemctl', ['disable', 'creature.service']),
  enableStart: () => sh('systemctl', ['enable', '--now', 'creature.service']),
  freshEngine: async (dir) => {
    const tmp = '/tmp/engine-birth.bundle'
    copyFileSync(ENGINE_BUNDLE, tmp)
    try {
      sh('chmod', ['0644', tmp])
      await asCreatureAsync(['git', 'clone', '-q', '-b', 'main', tmp, dir], 300_000)
      await asCreatureAsync(['git', '-C', dir, 'remote', 'remove', 'origin'])
      await asCreatureAsync(['npm', 'ci', '--omit=dev', '--no-audit', '--no-fund'], 900_000, dir)
    } finally { rmSync(tmp, { force: true }) }
  },
  creatureDir: (dir) => { mkdirSync(dir, { recursive: true }); chownSync(dir, owner.uid, owner.gid) },
  lockDown: (dir) => sh('chown', ['-R', `0:${process.getgid!()}`, dir], 300_000),
  engineReady: () => existsSync(ENGINE_BUNDLE),
  // its positions in the old journal: a new life writes files with the same day names
  forgetJournal: () => {
    sh('systemctl', ['stop', 'keeper-recorder.service'])
    try {
      const db = new DatabaseSync(join(keeperData, 'events.db'))
      try { db.exec('PRAGMA busy_timeout = 5000; DELETE FROM positions') } finally { db.close() }
    } finally { sh('systemctl', ['start', 'keeper-recorder.service']) }
  },
  note: (text) => { try { note(join(keeperData, 'events.db'), 'owner-update', text) } catch (err) { console.error('note failed:', err) } },
}

// Claude's login lives in /etc/creature.env (root, 0600), which creature.service reads at start.
// A secret only ever travels in the environment of a process run as the creature: never on a command line, never logged.
const CREATURE_ENV = '/etc/creature.env'
const claudeBin = `${creatureHome}/.local/bin/claude`
const claude = new ClaudeConnect({
  clock: systemNow,
  readEnv: () => { try { return readFileSync(CREATURE_ENV, 'utf8') } catch { return '' } },
  writeEnv: (content) => {
    const tmp = `${CREATURE_ENV}.tmp`
    writeFileSync(tmp, content, { mode: 0o600 })
    chownSync(tmp, 0, 0)
    chmodSync(tmp, 0o600)
    renameSync(tmp, CREATURE_ENV)
    // a running creature takes it at its next start; a wake running now is cut short and recovers
    try { sh('systemctl', ['try-restart', 'creature.service']) } catch (err) { console.error('could not restart the creature:', (err as Error).message) }
  },
  test: (kind, secret) => new Promise((resolve) => {
    // nothing goes in, and its output is never kept: it could echo the secret
    const p = spawn(claudeBin, ['-p', 'Reply with the word ok.', '--model', 'haiku', '--max-turns', '1'], {
      uid: owner.uid, gid: owner.gid, cwd: creatureHome, stdio: 'ignore', timeout: 30_000,
      env: { HOME: creatureHome, PATH: '/usr/local/bin:/usr/bin:/bin', [envVar(kind)]: secret },
    })
    p.on('error', () => resolve(false))
    p.on('exit', (code) => resolve(code === 0))
  }),
  // setup-token in a terminal of its own (util-linux script), wide enough that the token is not wrapped
  spawnLogin: () => {
    const p = spawn('runuser', ['-u', 'creature', '--', 'env', `HOME=${creatureHome}`, 'PATH=/usr/local/bin:/usr/bin:/bin', 'TERM=xterm-256color',
      'script', '-qfec', `stty cols 1000 rows 50; exec ${claudeBin} setup-token`, '/dev/null'], { stdio: ['pipe', 'pipe', 'pipe'], detached: true })
    let out = ''
    let exited = false
    const keep = (b: Buffer) => { out = (out + b.toString('utf8')).slice(-200_000) }
    p.stdout.on('data', keep)
    p.stderr.on('data', keep)
    p.stdin.on('error', () => {})
    p.on('exit', () => { exited = true })
    p.on('error', () => { exited = true })
    return { output: () => out, write: (x) => { if (!exited) p.stdin.write(x) }, kill: () => { if (!exited) try { process.kill(-p.pid!, 'SIGKILL') } catch { /* gone */ } }, exited: () => exited }
  },
})

const env: HelperEnv = {
  claude,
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
// A failure here is reported, never fatal: Pause and backups must keep working.
const lifeEnv = { dataDir, backupDir, creatureHome, keeperData, livesDir: env.life!.livesDir, clock: systemNow, owner, ops }
try {
  if (adoptExisting(lifeEnv, { bornAt: Date.UTC(2026, 11, 21, 15, 37), name: 'Wren', mode: 'with' })) console.log('adopted the living creature as life 1')
} catch (err) { console.error('could not adopt the living creature:', err) }
// a birth cut off by a restart of this helper did not finish
try { abandonBirth(lifeEnv) } catch (err) { console.error('birth state:', err) }
// its end, when it has one: checked every minute
setInterval(() => {
  const r = handle({ do: 'life-check' }, env)
  if (!r.ok) console.error('life check failed:', r.error)
  else if (r.note === 'died') console.log('its life is over; archived')
}, 60_000)

await startHelper({ socketPath, env })
console.log(`helper listening on ${socketPath}`)
