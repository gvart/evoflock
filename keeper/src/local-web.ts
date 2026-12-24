import { connect } from 'node:net'
import { join } from 'node:path'
import { EventLog } from './log.ts'
import type { WebOptions } from './web.ts'
import type { Command, ClaudeCommand, ModelCommand, AccountCommand, GenomeCommand, HouseCommand, Result } from './helper.ts'
import type { ConnectionCommand } from './connections.ts'
import { pathsOf, readRegistry, type Roots } from './creatures.ts'
import { rootsFromEnv } from './names.ts'
import { TAKES_LONG } from './versions.ts'

/** This host's creatures as the web shows them: creature 1, and every creature in a container. Shared by the
 *  observatory and a host agent. */
export function localWeb(o: { keeperData: string; creatureData: string; socketPath: string; creatureUid: number; bareHost?: boolean; roots?: Roots; send?: (c: Command | ClaudeCommand | ModelCommand | AccountCommand | GenomeCommand | HouseCommand | ConnectionCommand, creature?: number) => Promise<Result> }): Omit<WebOptions, 'port' | 'host' | 'passwordHash'> {
  const { keeperData, creatureData, socketPath, creatureUid, bareHost } = o
  const roots = o.roots ?? rootsFromEnv(keeperData)
  const log = new EventLog(join(keeperData, 'events.db'))
  /** One JSON line to the helper socket, one JSON line back. */
  const send = o.send ?? helperSend
  function helperSend(c: Command | ClaudeCommand | ModelCommand | AccountCommand | GenomeCommand | HouseCommand | ConnectionCommand, creature?: number): Promise<Result> {
    return new Promise((resolve) => {
      let buf = ''
      const socket = connect(socketPath)
      const fail = (error: string) => { socket.destroy(); resolve({ ok: false, error }) }
      socket.setEncoding('utf8')
      // a brain takes as long as its size needs, also one a creature is born from; connecting Claude waits on setup-token and a call to Claude: longer than the helper waits for it
      socket.setTimeout(TAKES_LONG.has(c.do) || (c.do === 'creature-new' && 'from' in c) ? 0 : c.do === 'model-test' ? 240_000 : c.do.startsWith('claude-') ? 130_000 : 70_000, () => fail('the helper did not answer'))
      socket.on('error', (err) => fail(`cannot reach the helper: ${err.message}`))
      socket.on('connect', () => socket.write(JSON.stringify(creature === undefined ? c : { ...c, creature }) + '\n'))
      socket.on('data', (chunk: string) => { buf += chunk })
      socket.on('end', () => {
        try { resolve(JSON.parse(buf) as Result) } catch { resolve({ ok: false, error: 'the helper sent an unreadable reply' }) }
      })
    })
  }
  return {
    log,
    brainPath: join(creatureData, 'brain.db'),
    shotsDir: join(keeperData, 'screenshots'),
    backupDir: join(keeperData, 'backups'),
    sensorsDb: join(keeperData, 'sensors.db'),
    mirrorState: join(keeperData, 'mirror', 'state.json'),
    creatureUid,
    bareHost,
    keeperData,
    creatureData,
    boardDb: join(keeperData, 'board', 'board.db'),
    send: (c) => send(c),
    creatures: {
      list: () => [...(bareHost === false ? [] : [{ id: 1, runtime: 'bare' as const }]), ...readRegistry(keeperData).map((c) => ({ id: c.id, runtime: c.runtime }))],
      // each creature in a container: its brain in its own data, its journal and history in its own keeper data
      options: (id) => {
        const e = readRegistry(keeperData).find((c) => c.id === id)
        if (!e) return null
        const p = pathsOf(roots, id)
        return {
          log: new EventLog(join(p.keeper, 'events.db')), brainPath: join(p.data, 'brain.db'), shotsDir: join(p.keeper, 'screenshots'),
          backupDir: join(p.keeper, 'backups'), sensorsDb: join(p.keeper, 'sensors.db'), creatureUid: e.uid, bareHost, keeperData: p.keeper, creatureData: p.data,
          send: (c) => send(c, id),
        }
      },
    },
  }
}
