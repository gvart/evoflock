import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EventLog } from './log.ts'
import { tailJournal } from './tail.ts'
import { captureScreen, freeBytes, shotInterval, type Run } from './sensors.ts'
import { SensorState } from './sensor-state.ts'
import { systemNow } from './clock.ts'
import { makeReporter } from './errors.ts'
import { recordStart, sweep } from './main-sensors.ts'
import { pathsOf, readRegistry, type Roots } from './creatures.ts'

const creatureData = process.env.CREATURE_DATA
const keeperData = process.env.KEEPER_DATA
if (!creatureData || !keeperData) {
  console.error('CREATURE_DATA and KEEPER_DATA must be set')
  process.exit(1)
}
mkdirSync(keeperData, { recursive: true })
const shotsDir = join(keeperData, 'screenshots')
const shotDrop = process.env.SHOT_DROP || undefined
// a headless machine (install.sh --observatory) has no screen to take
const screenshots = process.env.SCREENSHOTS !== 'off'

const run: Run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', timeout: 20_000, stdio: ['ignore', 'pipe', 'ignore'] })

const log = new EventLog(join(keeperData, 'events.db'))
const tail = tailJournal(join(creatureData, 'journal'), log, systemNow)

const lastWake = log.db.prepare("SELECT type FROM events WHERE source = 'creature' AND type IN ('wake-start','wake-end') ORDER BY seq DESC LIMIT 1").get() as { type: string } | undefined
let awake = lastWake?.type === 'wake-start'
let lastShot = 0
log.subscribe((e) => {
  if (e.source !== 'creature') return
  if (e.type === 'wake-start') awake = true
  else if (e.type === 'wake-end') awake = false
})

const report = makeReporter(log, systemNow)
// host sensing runs in keeper-sensors; the recorder keeps its own liveness in recorder.db, so it never waits on a sensors tick
const state = new SensorState(join(keeperData, 'recorder.db'))
recordStart(log, state, 'recorder', systemNow, readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim())

function guarded(name: string, fn: () => void): () => void {
  return () => {
    try { fn() } catch (err) { report(name, err) }
  }
}

const pollJournal = guarded('journal', () => tail.poll())
const alive = guarded('alive', () => state.setMeta('recorder:lastAt', String(systemNow())))
const retain = () => { sweep(log, shotsDir, systemNow).catch((err) => report('retention', err)) }
const shoot = guarded('screenshot', () => {
  const now = systemNow()
  if (!screenshots || !awake || now - lastShot < shotInterval(freeBytes(keeperData))) return
  lastShot = now
  captureScreen(run, shotsDir, now, shotDrop)
})

pollJournal()
retain()
setInterval(pollJournal, 500)
setInterval(alive, 60_000)
setInterval(retain, 24 * 3_600_000)
setInterval(shoot, 5_000)

// each creature in a container: its journal, from its own data, into its own keeper data; no screens to shoot
const roots: Roots = {
  keeperData, creaturesDir: process.env.CREATURES_DIR ?? '/var/lib/creatures', envDir: process.env.CREATURES_ENV_DIR ?? '/etc/creatures',
  livesDir: process.env.LIVES_DIR ?? '/var/lib/creature-lives',
}
const others = new Map<number, { log: EventLog; tail: ReturnType<typeof tailJournal> }>()
const pollOthers = guarded('journals', () => {
  for (const c of readRegistry(keeperData)) {
    let o = others.get(c.id)
    if (!o) {
      const p = pathsOf(roots, c.id)
      mkdirSync(p.keeper, { recursive: true })
      const l = new EventLog(join(p.keeper, 'events.db'))
      o = { log: l, tail: tailJournal(join(p.data, 'journal'), l, systemNow) }
      others.set(c.id, o)
    }
    try { o.tail.poll() } catch (err) { report(`journal of creature ${c.id}`, err) }
  }
})
const retainOthers = () => {
  for (const [id, o] of others) sweep(o.log, join(pathsOf(roots, id).keeper, 'screenshots'), systemNow).catch((err) => report('retention', err))
}
pollOthers()
setInterval(pollOthers, 1_000)
setInterval(retainOthers, 24 * 3_600_000)
