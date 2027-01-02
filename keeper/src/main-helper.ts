import { execFile, execFileSync, spawn } from 'node:child_process'
import { Boxes } from './extension-box.ts'
import { programsUntried, useBoxes } from './connections.ts'
import { accessSync, chownSync, constants, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { availableParallelism, freemem } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { note } from './note.ts'
import { dirname, join } from 'node:path'
import { readMarker } from './move-in.ts'
import { placesHere } from './moving.ts'
import { startHelper, type HelperEnv, type Result } from './helper.ts'
import { ERASER, NoUpgrade, erasesHere, isNameHere, startUpgrade, upgradeNote, upgradeUnit } from './upgrade.ts'
import { systemNow } from './clock.ts'
import { followZone, ownZone } from './zone.ts'
import { resolveOwner } from './creature-fs.ts'
import { ClaudeConnect, ClaudeError, envVar, type LoginProc } from './claude-auth.ts'
import { BARE, containerHost, type Runner } from './container.ts'
import { claudeAway } from './claude-lab.ts'
import { pathsOf, readRegistry, type Roots } from './creatures.ts'
import { readLives } from './lives.ts'
import { readOnTask } from './on-task.ts'
import { makeSteward } from './steward.ts'
import { boardEnv, ensureToken } from './board-tokens.ts'
import { PI_BIN, readSecret, writeSecret } from './minds.ts'
import { groupId, MODELS_DIR } from './models.ts'
import { ACCOUNTS_DIR, centralFor, lockAccounts, sweep } from './central-accounts.ts'
import { CONNECTIONS_DIR } from './connection-store.ts'
import { takeBack } from './connections.ts'
import { listed } from './look.ts'
import { freshDir } from './model-probe.ts'
import { runGuard } from './guard.ts'
import { boundOf, claudeWay, isOff } from './bounds.ts'
import { makeBinder, makeWall } from './bounds-set.ts'
import { RULES } from './bare-bounds.ts'
import { canRaise, raise } from './wall.ts'
import { gitAs } from './creature-fs.ts'
import { browserHere, canvases, drawCanvas, drawnBy } from './canvas.ts'
import { abandonBirth, adoptExisting, engineGit, type LifeOps } from './lifecycle.ts'

const dataDir = process.env.CREATURE_DATA
const keeperData = process.env.KEEPER_DATA
const socketPath = process.env.HELPER_SOCKET ?? '/run/keeper/helper.sock'
if (!dataDir || !keeperData) {
  console.error('CREATURE_DATA and KEEPER_DATA must be set')
  process.exit(1)
}
followZone(keeperData)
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
  mayRun: () => { try { sh('systemctl', ['is-active', '--quiet', 'creature.service'], 10_000); return true } catch (err) {
    // 3 and 4: it does not run, or is not there. Anything else is no answer
    return ![3, 4].includes((err as { status?: number }).status ?? 0)
  } },
  stop: () => sh('systemctl', ['stop', 'creature.service']),
  disable: () => sh('systemctl', ['disable', 'creature.service']),
  enableStart: () => sh('systemctl', ['enable', '--now', 'creature.service']),
  freshEngine: async (dir) => {
    const tmp = '/tmp/engine-birth.bundle'
    copyFileSync(ENGINE_BUNDLE, tmp)
    try {
      sh('chmod', ['0644', tmp])
      for (const a of engineGit(tmp, dir)) await asCreatureAsync(['git', ...a], 300_000)
      await asCreatureAsync(['npm', 'ci', '--omit=dev', '--no-audit', '--no-fund'], 900_000, dir)
    } finally { rmSync(tmp, { force: true }) }
  },
  packages: () => asCreatureAsync(['npm', 'ci', '--omit=dev', '--no-audit', '--no-fund'], 900_000, join(creatureHome, 'engine')),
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

/** A program in a terminal of its own, read and written as a sign-in needs. */
function terminal(cmd: string, args: string[]): LoginProc {
  const p = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'], detached: true })
  let out = ''
  let exited = false
  const keep = (b: Buffer) => { out = (out + b.toString('utf8')).slice(-200_000) }
  p.stdout.on('data', keep)
  p.stderr.on('data', keep)
  p.stdin.on('error', () => {})
  p.on('exit', () => { exited = true })
  p.on('error', () => { exited = true })
  return { output: () => out, write: (x) => { if (!exited) p.stdin.write(x) }, kill: () => { if (!exited) try { process.kill(-p.pid!, 'SIGKILL') } catch { /* gone */ } }, exited: () => exited }
}

// Claude's login lives in /etc/creature.env (root, 0600), which creature.service reads at start.
// A secret only ever travels in the environment of a process run as the creature: never on a command line, never logged.
const CREATURE_ENV = '/etc/creature.env'
const claudeBin = `${creatureHome}/.local/bin/claude`
const firstOffline = () => isOff(boundOf(MODELS_DIR, 1), 'internet')
const claude = new ClaudeConnect({
  clock: systemNow,
  readEnv: () => readSecret(CREATURE_ENV),
  writeEnv: (content) => {
    writeSecret(CREATURE_ENV, content)
    // a running creature takes it at its next start; a wake running now is cut short and recovers
    try { sh('systemctl', ['try-restart', 'creature.service']) } catch (err) { console.error('could not restart the creature:', (err as Error).message) }
  },
  test: (kind, secret) => new Promise((resolve) => {
    // nothing goes in, and its output is never kept: it could echo the secret
    const p = spawn(claudeBin, ['-p', 'Reply with the word ok.', '--model', 'haiku', '--max-turns', '1'], {
      uid: owner.uid, gid: owner.gid, cwd: creatureHome, stdio: 'ignore', timeout: 30_000,
      env: { HOME: creatureHome, PATH: '/usr/local/bin:/usr/bin:/bin', [envVar(kind)]: secret,
        // as it will reach Claude itself
        ...(firstOffline() ? { ANTHROPIC_BASE_URL: claudeWay('127.0.0.1', RELAY_PORT), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' } : {}) },
    })
    p.on('error', () => resolve(false))
    p.on('exit', (code) => resolve(code === 0))
  }),
  // setup-token in a terminal of its own (util-linux script), wide enough that the token is not wrapped
  spawnLogin: () => {
    if (firstOffline()) throw new ClaudeError('it has no internet, and this sign-in needs it; paste a token instead, or let it use the internet for a moment')
    return terminal('runuser', ['-u', 'creature', '--', 'env', `HOME=${creatureHome}`, 'PATH=/usr/local/bin:/usr/bin:/bin', 'TERM=xterm-256color',
    'script', '-qfec', `stty cols 1000 rows 50; exec ${claudeBin} setup-token`, '/dev/null'])
  },
})

const RELAY_PORT = Number(process.env.RELAY_PORT ?? 8091)
const hasProgram = () => { try { accessSync(PI_BIN, constants.X_OK); return true } catch { return false } }
// A test of a model runs as an account that can read nothing of ours, in a folder of its own. Made anew at each start:
// a test cut off by a stop of this helper leaves nothing behind.
const PROBE_DIR = '/run/keeper-probe'
let probeDir = freshDir(PROBE_DIR)
/** Never as root: without that account there is no test. */
function probeHow() {
  // both files have the number in the same place
  const [uid, gid] = ['/etc/passwd', '/etc/group'].map((f) => groupId(readFileSync(f, 'utf8'), 'keeper-probe'))
  if (!(probeDir ||= freshDir(PROBE_DIR))) return 'there is no folder for tests on this machine; the log there has the details'
  return hasProgram() && uid && gid ? { bin: PI_BIN, user: { uid, gid }, under: PROBE_DIR } : null
}
const env: HelperEnv = {
  claude,
  mind: { dir: MODELS_DIR, creature: 1, url: `http://127.0.0.1:${RELAY_PORT}/v1`, readEnv: () => readSecret(CREATURE_ENV), writeEnv: (content) => writeSecret(CREATURE_ENV, content), ready: hasProgram },
  central: centralFor(ACCOUNTS_DIR, 1),
  disconnect: () => takeBack(CONNECTIONS_DIR, 1),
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
// ---- creatures in containers
const roots: Roots = {
  keeperData, creaturesDir: process.env.CREATURES_DIR ?? '/var/lib/creatures', envDir: process.env.CREATURES_ENV_DIR ?? '/etc/creatures',
  livesDir: env.life!.livesDir,
}
const BOARD_PORT = Number(process.env.BOARD_PORT ?? 8090)
const RUNTIME = process.env.CONTAINER_RUNTIME === 'docker' ? 'docker' : 'podman'
const IMAGE = process.env.CREATURE_IMAGE ?? 'localhost/creature'
const runtimeEnv = (extra?: Record<string, string>) => ({ PATH: '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin', ...extra })
const runner: Runner = {
  kind: RUNTIME,
  run: (args, o) => execFileSync(RUNTIME, args, { encoding: 'utf8', timeout: o?.timeout ?? 120_000, stdio: ['ignore', 'pipe', 'ignore'], env: runtimeEnv(o?.env) }),
  runAsync: (args, o) => new Promise((resolve, reject) => {
    execFile(RUNTIME, args, { encoding: 'utf8', timeout: o?.timeout ?? 120_000, env: runtimeEnv(o?.env), maxBuffer: 16 * 1024 * 1024 }, (err, out) => (err ? reject(Object.assign(new Error(`${RUNTIME} ${args[0]} failed`), { status: err.code })) : resolve(out)))
  }),
}
// what creature 1 was set up with, for each new creature to start from
const firstConfig = (() => { try { const c = JSON.parse(readFileSync(join(dataDir, 'config.json'), 'utf8')); return 'utilizationScale' in c ? { utilizationScale: c.utilizationScale } : {} } catch { return {} } })()
const keeperGid = process.getgid!()
const memoryLimit = (() => { try { return /\bmemory\b/.test(readFileSync('/sys/fs/cgroup/cgroup.controllers', 'utf8')) } catch { return false } })()
if (!memoryLimit) console.error('the kernel has no memory controller: creatures in containers run without a memory limit')
// programs of extensions from repositories run in their closed box (extension-box.ts). EXTENSION_PROGRAMS=off in the
// helper's settings switches that off for a home, and they show nothing there. `untried`: off because it was never tried
// in this kind of home (the app says so for a home on Windows), and the sheet tells the person that
if (process.env.EXTENSION_PROGRAMS === 'untried') programsUntried(true)
else if (process.env.EXTENSION_PROGRAMS !== 'off') useBoxes(new Boxes({ runtime: RUNTIME, image: IMAGE, memoryLimit, env: runtimeEnv() }))
const WALL_FILE = join(roots.envDir, RULES)
const wall = makeWall({ dir: MODELS_DIR, keeperData, ports: [BOARD_PORT, RELAY_PORT], bareUid: process.env.BARE_HOST === 'off' ? null : owner.uid, raise: (rules) => { mkdirSync(roots.envDir, { recursive: true, mode: 0o700 }); raise(WALL_FILE, rules) } })
const containers = containerHost({
  relayPort: RELAY_PORT, bound: (id) => boundOf(MODELS_DIR, id), wall: wall.hold, away: (id) => { const k = pathsOf(roots, id).keeper; return readOnTask(k, readLives(k).find((l) => l.diedAt === null)?.lifeId)?.gone === true },
  roots, runner, image: IMAGE, bundle: ENGINE_BUNDLE, keeperGid, memoryLimit, boardPort: BOARD_PORT,
  get timeZone() { return ownZone() }, config: firstConfig,
  guard: (id) => {
    const e = readRegistry(keeperData).find((c) => c.id === id)!
    const p = pathsOf(roots, id)
    const who = { uid: e.uid, gid: e.uid }
    const r = runGuard({ dataDir: p.data, engineDir: p.engine, stateFile: join(p.keeper, 'guard-state.json'), git: gitAs(who), clock: systemNow, owner: who })
    if (r.action === 'rollback') console.log(`creature ${id}: guard set aside ${r.branch}`)
  },
})
// each container creature's own Claude login, in /etc/creatures/<id>.env; checked and signed in from a container of its own
const containerClaude = (id: number) => {
  const p = pathsOf(roots, id)
  const uid = () => readRegistry(keeperData).find((c) => c.id === id)!.uid
  // on its own network, made first when it has none yet; for one without the internet on the open one, where nothing of it runs
  const oneOff = (extra: string[]) => {
    const network = containers.network(id)
    return ['run', '--rm', '--user', `${uid()}:${uid()}`, ...BARE, '--network', network, '-e', 'HOME=/tmp', ...extra]
  }
  return new ClaudeConnect({
    clock: systemNow,
    readEnv: () => readSecret(p.envFile),
    writeEnv: (content) => {
      writeSecret(p.envFile, content)
      // a running creature takes it at its next start
      if (containers.pidOf(id) !== null) {
        try { containers.service(id, 'stop') } catch (err) { console.error(`could not stop creature ${id}:`, (err as Error).message) }
        containers.service(id, 'start')
      }
    },
    // the secret reaches the runtime in its environment, named on the command line only by its variable
    test: async (kind, secret) => {
      try { await runner.runAsync(oneOff(['-e', envVar(kind), IMAGE, 'claude', '-p', 'Reply with the word ok.', '--model', 'haiku', '--max-turns', '1']), { env: { [envVar(kind)]: secret }, timeout: 60_000 }); return true } catch { return false }
    },
    spawnLogin: () => terminal('script', ['-qfec', `stty cols 1000 rows 50; exec ${RUNTIME} ${oneOff(['-it', IMAGE, 'claude', 'setup-token']).join(' ')}`, '/dev/null']),
  })
}
const binder = makeBinder({
  dir: MODELS_DIR, keeperData, host: containers, bundle: ENGINE_BUNDLE, wall, canWall: () => canRaise(WALL_FILE), clock: systemNow,
  ...(process.env.BARE_HOST === 'off' ? {} : { bare: {
    keep: roots.envDir, dropIn: '/etc/systemd/system/creature.service.d', sudoers: '/etc/sudoers.d/010-creature', crontab: '/var/spool/cron/crontabs/creature',
    home: creatureHome, data: dataDir, owner, relayPort: RELAY_PORT, systemctl: (args: string[]) => sh('systemctl', args),
    // sudo says "not allowed" for one without any rights
    rights: () => { const out = execFileSync('sudo', ['-n', '-l', '-U', 'creature'], { encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] }); return /may run the following/.test(out) ? out : '' },
  } }),
})
const places = placesHere(keeperData)
/** Starts everything here again. In a container its start unpacks the file that waits; on a computer a unit of its own does,
 *  while all others are stopped. */
function moveIn(): void {
  if (process.env.BARE_HOST === 'off') return void setTimeout(() => process.exit(0), 500)
  const on = (u: string) => { try { sh('systemctl', ['is-enabled', '--quiet', u], 10_000); return true } catch { return false } }
  // the creature is started when it is at home. No $ in it: systemd would put something of its own there
  const units = ['recorder', 'sensors', 'board', 'relay', 'web', 'agent'].map((u) => `keeper-${u}`).filter(on).join(' ')
  const all = `sleep 1; systemctl stop ${units} keeper-helper; systemctl stop creature; ${process.execPath} /opt/keeper/src/main-move-in.ts; systemctl start keeper-helper ${units}`
  sh('systemd-run', ['--unit=keeper-move-in', '--collect', '--property=EnvironmentFile=/etc/keeper.env', '--property=Group=keeper', '--property=UMask=0007', '/bin/bash', '-c', all])
}
// cut short, by a power cut: nothing here may be used before it is done
if (process.env.BARE_HOST !== 'off' && readMarker(places)) {
  try { moveIn() } catch (err) { console.error('a house is moving in:', (err as Error).message) }
  await new Promise((r) => setTimeout(r, 60_000))
  process.exit(1)
}
binder.open()
setInterval(binder.hold, 10_000)
const steward = makeSteward({ binder, move: { places, begin: moveIn }, roots, host: containers, one: env, clock: systemNow, claude: containerClaude, accounts: ACCOUNTS_DIR, connections: CONNECTIONS_DIR, models: { dir: MODELS_DIR, relayPort: RELAY_PORT, lists: listed, test: probeHow, claude: claudeAway({ runtime: RUNTIME, image: IMAGE, memoryLimit, env: runtimeEnv(), prepare: containers.open }), free: { dir: join(keeperData, 'free-model'), runner } },
  // in a container there is no computer to restart. A moment later, so that whoever asked hears of it first
  ...(process.env.BARE_HOST === 'off' ? {} : { reboot: () => { setTimeout(() => { try { sh('systemctl', ['reboot']) } catch (err) { console.error('the restart of this computer failed:', (err as Error).message) } }, 5_000) } }),
  // what the engine of a copy that sleeps takes, with something left for those who are awake; not measured on a Pi
  lab: { room: () => Math.max(0, Math.floor((freemem() - 1024 ** 3) / (200 * 1024 ** 2))), atOnce: (free) => (free ? 2 : Math.max(2, Math.min(6, availableParallelism()))) } })
// without it no paid model is used, and everything else goes on
try { steward.openDesk() } catch (err) { console.error('the time zone for paid models could not be saved:', (err as Error).message) }

void steward.keepPrices()

void steward.backupAll(DAY)
setInterval(() => void steward.backupAll(), DAY)
// what each did in a night that is over, and what its body grows into: looked at every half hour
const growAll = () => { steward.growAll().catch((err) => console.error('bodies:', err)) }
setInterval(growAll, 30 * 60_000)

// The creature living before the life cycle came is life 1 (Wren, born 21 December 2026 16:37 Berlin), with setup done.
// A failure here is reported, never fatal: Pause and backups must keep working.
const lifeEnv = { dataDir, backupDir, creatureHome, keeperData, livesDir: env.life!.livesDir, clock: systemNow, owner, ops }
try {
  if (adoptExisting(lifeEnv, { bornAt: Date.UTC(2026, 11, 21, 15, 37), name: 'Wren', mode: 'with' })) console.log('adopted the living creature as life 1')
} catch (err) { console.error('could not adopt the living creature:', err) }
growAll()
// a birth cut off by a restart of this helper did not finish
try { abandonBirth(lifeEnv) } catch (err) { console.error('birth state:', err) }
steward.abandonBirths()
// what a stop left half-written, with secrets in it
sweep(ACCOUNTS_DIR)
// a list of accounts from before they were encrypted. When that fails it stays as it was, and is used as it is
try { const n = lockAccounts(ACCOUNTS_DIR); if (n !== null) console.log(`accounts: ${n} now encrypted`) } catch (err) { console.error('accounts: the list could not be encrypted:', (err as Error).message) }
try { steward.openConnections() } catch (err) { console.error('connections:', (err as Error).message) }
// creature 1 reaches the board on this host, with its own token; it takes it at its next start. In a container there is none.
if (process.env.BARE_HOST !== 'off') try {
  const env = readSecret(CREATURE_ENV)
  const next = boardEnv(env, `http://127.0.0.1:${BOARD_PORT}`, ensureToken(keeperData, 1))
  if (next !== env) { writeSecret(CREATURE_ENV, next); console.log('creature 1 was given the board') }
} catch (err) { console.error('could not give creature 1 the board:', err) }
for (const c of readRegistry(keeperData)) { try { containers.prepare(c.id) } catch (err) { console.error(`board for creature ${c.id}:`, err) } }
// each creature with a model of its own has it as it is now; one that was awake when it was given gets it after
void steward.settleMinds(true)
setInterval(() => void steward.settleMinds(), 10_000)
setInterval(() => { if (!steward.held()) steward.keepBounds().catch((err) => console.error('what is switched off:', err)) }, 30_000)
setInterval(() => { if (!steward.held()) steward.stepExperiments().catch((err) => console.error('an experiment:', err)) }, 5_000)
setInterval(() => { if (!steward.held()) steward.stepTrials().catch((err) => console.error('a planned practice:', err)) }, 30_000)
setInterval(() => { if (!steward.held()) steward.settleRoles().catch((err) => console.error('roles:', err)) }, 60_000)
// whoever is kept as it is waits for its mind before it begins something new: not for long
setInterval(() => { if (!steward.held()) steward.keepLocked().catch((err) => console.error('kept as it is:', err)) }, 5_000)
// whoever came here with a file of a whole house
setInterval(() => { steward.settleMove().catch((err) => console.error('moving in:', err)) }, 5_000)
// the whole home, saved away from here every night
setInterval(() => { steward.stepNightly().catch((err) => console.error('the nightly copy:', err)) }, 60_000)
// packages that nobody uses any more
setInterval(() => { if (!steward.held()) try { steward.tidyPackages() } catch (err) { console.error('shared packages:', err) } }, 6 * 3600_000)
// its end, when it has one: checked every minute
setInterval(async () => {
  if (steward.held()) return
  for (const r of await steward.lifeCheckAll()) {
    if (!r.ok) console.error(`life check of creature ${r.creature} failed:`, r.error)
    else if (r.note === 'died') console.log(`creature ${r.creature}: its life is over; archived`)
  }
}, 60_000)
// what each has put on its canvas, copied after a wake that changed it, and a still picture of it where there is a browser
const browser = process.env.BARE_HOST === 'off' ? null : browserHere()
const lookAfterCanvases = canvases({
  all: () => drawnBy(steward),
  now: systemNow, draw: browser ? (copy) => drawCanvas(copy, browser) : null,
})
setInterval(() => { lookAfterCanvases().catch((err) => console.error('canvases:', err)) }, 10_000)
// the free model, if someone wanted one: its download goes on, and its server is started when it is down
const keepFree = () => { steward.keepFree().catch((err) => console.error('the free model:', err)) }
keepFree()
setInterval(keepFree, 10_000)
// the sign-in with ChatGPT lasts an hour, and is renewed before
const keepPlan = () => { steward.keepPlan().catch((err) => console.error('the sign-in with ChatGPT:', (err as Error).message)) }
keepPlan()
setInterval(keepPlan, 30_000)
// a creature in a container that stopped is guarded and started again, as systemd does for creature 1
setInterval(() => { try { containers.supervise() } catch (err) { console.error('supervise:', err) } }, 10_000)

// a newer version, when the person asked for it in the page: the installer runs in a unit of its own, since it starts this
// program anew; what it says is kept in upgrade.json (main-upgrade.ts)
const upgrade = (version: unknown): Result => {
  try {
    const now = systemNow()
    const u = startUpgrade({ version, dir: keeperData, now, run: (v) => {
      try { note(join(keeperData, 'events.db'), 'owner-update', upgradeNote(v, now)) } catch (err) { console.error('note failed:', err) }
      sh('systemd-run', ['--unit', upgradeUnit(now), '--collect', '--quiet', '--setenv', `KEEPER_DATA=${keeperData}`, '--setenv', `UPGRADE_AT=${now}`, process.execPath, join(import.meta.dirname, 'main-upgrade.ts'), v], 20_000)
    } })
    console.log(`upgrade to ${u.to} started`)
    return { ok: true }
  } catch (err) { return { ok: false, error: (err as Error).message, ...(err instanceof NoUpgrade ? { status: err.status } : {}) } }
}
// the end of this house, when the person asked for it in the page and typed its name: in a unit of its own, which lives on
// while everything here is stopped and deleted. The script is copied first, since its own folder goes too; a moment is
// left for the answer to reach the page.
const erase = (name: unknown): Result => {
  if (!isNameHere(name, keeperData)) return { ok: false, status: 400, error: 'Type the name of the computer as it stands on the page.' }
  if (!erasesHere()) return { ok: false, status: 409, error: 'This house can’t take itself off its computer. Run the install command there with --remove.' }
  try {
    sh('systemd-run', ['--unit', `evoflock-erase-${systemNow()}`, '--collect', '--quiet', '/bin/bash', '-c', `install -m 0700 /${ERASER} /run/evoflock-remove.sh && sleep 3 && exec /bin/bash /run/evoflock-remove.sh`])
    console.log('erasing this house: started')
    return { ok: true }
  } catch (err) { return { ok: false, error: (err as Error).message } }
}
await startHelper({ socketPath, env, dispatch: async (cmd) => { const what = (cmd as { do?: unknown } | null)?.do; return what === 'upgrade' ? upgrade((cmd as { version?: unknown }).version) : what === 'erase' ? erase((cmd as { name?: unknown }).name) : steward.handle(cmd) } })
console.log(`helper listening on ${socketPath}`)
