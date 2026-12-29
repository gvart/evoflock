import { connect } from 'node:net'
import type { AccessCommand } from './access.ts'
import type { AskCommand } from './asks.ts'
import type { DoorCommand } from './door-ask.ts'
import type { BoundsCommand } from './bounds-set.ts'
import type { ConnectionCommand } from './connections.ts'
import type { AccountCommand, CatchCommand, ClaudeCommand, Command, FarCommand, GenomeCommand, HouseCommand, ModelCommand, ProjectCommand, Result } from './helper.ts'
import type { RoleCommand } from './roles.ts'
import type { MoveCommand } from './moving.ts'
import type { NightlyCommand } from './nightly.ts'
import type { PackCommand } from './shared-packages.ts'
import type { TrainingCommand } from './trainings.ts'
import type { TrialCommand } from './trials.ts'
import type { ExperimentCommand } from './experiments.ts'
import type { TaskCommand } from './on-task.ts'
import type { RoomCommand } from './room.ts'
import type { HomeCommand } from './home.ts'
import type { TempCommand } from './temporary.ts'
import { TAKES_LONG } from './versions.ts'

import type { EraseCommand, UpgradeCommand } from './upgrade.ts'

export type AnyCommand = PackCommand | TempCommand | HomeCommand | RoomCommand | UpgradeCommand | EraseCommand | AccessCommand | Command | CatchCommand | ClaudeCommand | ModelCommand | AccountCommand | GenomeCommand | HouseCommand | ConnectionCommand | RoleCommand | ExperimentCommand | TrialCommand | TrainingCommand | AskCommand | DoorCommand | ProjectCommand | BoundsCommand | MoveCommand | NightlyCommand | FarCommand | TaskCommand

/** What sends one JSON line to the helper's socket and gives back the one it answers. */
export function helperClient(socketPath: string) {
  return (c: AnyCommand, creature?: number): Promise<Result> => new Promise((resolve) => {
    let buf = ''
    const socket = connect(socketPath)
    const fail = (error: string) => { socket.destroy(); resolve({ ok: false, error }) }
    socket.setEncoding('utf8')
    // a brain takes as long as its size needs, also one a creature is born from; connecting Claude waits on setup-token and a call to Claude: longer than the helper waits for it. A role, or a yes to
    // one, may save a whole brain or start a creature again
    socket.setTimeout(TAKES_LONG.has(c.do) || (c.do === 'creature-new' && 'from' in c) ? 0 : c.do === 'model-test' || c.do === 'bounds-set' || c.do === 'task-step' || c.do === 'task-set' || c.do === 'temp-end' || c.do === 'caretaker-set' || c.do === 'caretaker-over' || c.do === 'temp-step' || c.do === 'temp-sweep' || 'heir' in c ? 240_000 : /^(claude|role|ask|experiment|nightly)-/.test(c.do) ? 130_000 : 70_000, () => fail('the helper did not answer'))
    socket.on('error', (err) => fail(`cannot reach the helper: ${err.message}`))
    socket.on('connect', () => socket.write(JSON.stringify(creature === undefined ? c : { ...c, creature }) + '\n'))
    socket.on('data', (chunk: string) => { buf += chunk })
    socket.on('end', () => {
      try { resolve(JSON.parse(buf) as Result) } catch { resolve({ ok: false, error: 'the helper sent an unreadable reply' }) }
    })
  })
}
