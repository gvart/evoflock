import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { EventLog } from './log.ts'
import type { WebOptions } from './web.ts'
import { readBirth } from './lifecycle.ts'
import { readLives, someoneLives } from './lives.ts'
import type { Result } from './helper.ts'
import { pathsOf, readRegistry, type Roots } from './creatures.ts'
import { rootsFromEnv } from './names.ts'
import { helperClient, type AnyCommand } from './helper-client.ts'

/** This host's creatures as the web shows them: creature 1, and every creature in a container. Shared by the
 *  observatory and a host agent. */
export function localWeb(o: { keeperData: string; creatureData: string; socketPath: string; creatureUid: number; bareHost?: boolean; roots?: Roots; send?: (c: AnyCommand, creature?: number) => Promise<Result> }): Omit<WebOptions, 'port' | 'host' | 'passwordHash'> {
  const { keeperData, creatureData, socketPath, creatureUid, bareHost } = o
  const roots = o.roots ?? rootsFromEnv(keeperData)
  const log = new EventLog(join(keeperData, 'events.db'))
  const send = o.send ?? helperClient(socketPath)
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
      list: () => [...(bareHost === false ? [] : [{ id: 1, runtime: 'bare' as const }]), ...readRegistry(keeperData).filter((c) => { const k = pathsOf(roots, c.id).keeper; return someoneLives(k) !== false || readBirth(k) || (!c.copy && (readLives(k).length > 0 || existsSync(join(pathsOf(roots, c.id).data, 'brain.db')))) }).map((c) => ({ id: c.id, runtime: c.runtime }))],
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
