import { execFileSync } from 'node:child_process'
import { lstatSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { EventLog } from './log.ts'
import { tailJournal } from './tail.ts'
import { hostSensors, captureScreen, freeBytes, shotInterval, type Run } from './sensors.ts'
import { SensorState } from './sensor-state.ts'
import { systemNow } from './clock.ts'
import { makeReporter } from './errors.ts'

const creatureData = process.env.CREATURE_DATA
const keeperData = process.env.KEEPER_DATA
if (!creatureData || !keeperData) {
  console.error('CREATURE_DATA and KEEPER_DATA must be set')
  process.exit(1)
}
mkdirSync(keeperData, { recursive: true })
const shotsDir = join(keeperData, 'screenshots')
const shotDrop = process.env.SHOT_DROP || undefined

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
const creatureHome = '/home/creature'
const envUid = process.env.CREATURE_UID
const creatureUid = envUid !== undefined && envUid !== '' ? Number(envUid) : lstatSync(creatureHome).uid
if (!Number.isInteger(creatureUid) || creatureUid <= 0) {
  console.error(`creature uid must be a positive integer, got ${creatureUid}`)
  process.exit(1)
}
const sensor = hostSensors(new SensorState(join(keeperData, 'sensors.db')), run, {
  cronSpool: '/var/spool/cron/crontabs', etc: '/etc', creatureHome, cgroup: '/sys/fs/cgroup',
  creatureUid,
}, report, systemNow)

function guarded(name: string, fn: () => void): () => void {
  return () => {
    try { fn() } catch (err) { report(name, err) }
  }
}

const pollJournal = guarded('journal', () => tail.poll())
const pollHost = guarded('host', () => {
  for (const d of sensor.sample()) log.append({ at: systemNow(), wakeId: null, source: 'host', type: d.type, payload: d.payload })
})
const shoot = guarded('screenshot', () => {
  const now = systemNow()
  if (!awake || now - lastShot < shotInterval(freeBytes(keeperData))) return
  lastShot = now
  captureScreen(run, shotsDir, now, shotDrop)
})

pollJournal()
pollHost()
setInterval(pollJournal, 500)
setInterval(pollHost, 60_000)
setInterval(shoot, 5_000)
