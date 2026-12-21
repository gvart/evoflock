import { connect } from 'node:net'
import { join } from 'node:path'
import { EventLog } from './log.ts'
import { startWeb } from './web.ts'
import { userEntry } from './main-sensors.ts'
import type { Command, ClaudeCommand, Result } from './helper.ts'

const keeperData = process.env.KEEPER_DATA
const creatureData = process.env.CREATURE_DATA
const passwordHash = process.env.WEB_PASSWORD_HASH
const socketPath = process.env.HELPER_SOCKET ?? '/run/keeper/helper.sock'
if (!keeperData || !creatureData || !passwordHash) {
  console.error('KEEPER_DATA, CREATURE_DATA and WEB_PASSWORD_HASH must be set')
  process.exit(1)
}

/** One JSON line to the helper socket, one JSON line back. */
function send(c: Command | ClaudeCommand): Promise<Result> {
  return new Promise((resolve) => {
    let buf = ''
    const socket = connect(socketPath)
    const fail = (error: string) => { socket.destroy(); resolve({ ok: false, error }) }
    socket.setEncoding('utf8')
    // connecting Claude waits on setup-token and a call to Claude: longer than the helper waits for it
    socket.setTimeout(c.do.startsWith('claude-') ? 130_000 : 70_000, () => fail('the helper did not answer'))
    socket.on('error', (err) => fail(`cannot reach the helper: ${err.message}`))
    socket.on('connect', () => socket.write(JSON.stringify(c) + '\n'))
    socket.on('data', (chunk: string) => { buf += chunk })
    socket.on('end', () => {
      try { resolve(JSON.parse(buf) as Result) } catch { resolve({ ok: false, error: 'the helper sent an unreadable reply' }) }
    })
  })
}

let creatureUid: number
try { creatureUid = userEntry('/etc/passwd', process.env.CREATURE_USER || 'creature').uid } catch (err) {
  console.error(String(err))
  process.exit(1)
}

const log = new EventLog(join(keeperData, 'events.db'))
const web = await startWeb({
  port: Number(process.env.WEB_PORT ?? 8080),
  host: process.env.WEB_HOST ?? '0.0.0.0',
  passwordHash,
  log,
  brainPath: join(creatureData, 'brain.db'),
  shotsDir: join(keeperData, 'screenshots'),
  backupDir: join(keeperData, 'backups'),
  sensorsDb: join(keeperData, 'sensors.db'),
  mirrorState: join(keeperData, 'mirror', 'state.json'),
  creatureUid,
  keeperData,
  creatureData,
  send,
})
console.log(`observatory listening on ${process.env.WEB_HOST ?? '0.0.0.0'}:${web.port}`)
process.on('SIGTERM', () => { void web.close().then(() => process.exit(0)) })
