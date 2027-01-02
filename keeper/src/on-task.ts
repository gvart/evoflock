import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { How } from './mind-keep.ts'

/** An agent that comes for a task: between tasks its program does not run, and it is on pause, so that no day of its life
 *  goes by. Called by a job, it starts with the mind and the files it is kept with ("never changes", lock.ts, on call). Once
 *  the job is handed in it is gone again, and both are put back. What it is kept as is one of its versions. */
export type OnTask = {
  lifeId: number; at: number; /** the longest it may be at one job */ minutes: number
  /** how it was before, for when it lives here again; null until it is made ready */ was: { onCall: boolean; how: How | null; home: boolean } | null
  /** it is kept as it is; before that it has to wake once, and to rest */ ready: boolean
  /** it is gone, and its mind and files are as they are kept. False from the moment it is called */ gone: boolean
  /** its person paused it: nobody calls it until that is over */ held?: true
  /** other agents here may call it, too */ agents?: true
}
export type TaskCommand = { do: 'task-set'; /** null: it lives here again */ minutes?: unknown; /** whether other agents here may call it; as it was when left out */ agents?: unknown } | { do: 'task-step'; work: boolean; hurry?: boolean; cut?: boolean }
export const MINUTES = [5, 15, 60] as const

const file = (keeperData: string) => join(keeperData, 'on-task.json')
/** What is kept of that for this life; null for one that lives here all the time. */
export function readOnTask(keeperData: string, lifeId: number | null | undefined): OnTask | null {
  try {
    const t = JSON.parse(readFileSync(file(keeperData), 'utf8')) as OnTask
    return t && t.lifeId === lifeId && Number.isSafeInteger(t.minutes) && t.minutes > 0 ? t : null
  } catch { return null }
}
export function keepOnTask(keeperData: string, t: OnTask): void {
  const f = file(keeperData)
  writeFileSync(`${f}.tmp`, JSON.stringify(t), { mode: 0o640 })
  renameSync(`${f}.tmp`, f)
}
export const forgetOnTask = (keeperData: string): void => rmSync(file(keeperData), { force: true })

/** Who waits for an answer, by number. One that named the project in each of its questions stands there as `4:7` for every such project besides, and as `4:`: for its other projects it waits for nothing. */
export type Waiting = ReadonlySet<number | string>
function waitingOf(l: { creature: number; call?: { project?: number } }[]): Waiting {
  const out = new Set<number | string>()
  for (const a of l) { out.add(a.creature); if (a.call?.project !== undefined) out.add(`${a.creature}:${a.call.project}`) }
  for (const c of new Set(l.map((a) => a.creature))) if (l.every((a) => a.creature !== c || a.call?.project !== undefined)) out.add(`${c}:`)
  return out
}
export const waitsIn = (w: Waiting, creature: number, project: number): boolean => (w.has(`${creature}:`) ? w.has(`${creature}:${project}`) : w.has(creature))

/** Who waits for an answer of the person, looked up at most every ten seconds. While that cannot be read, or the calls that
 *  wait cannot, it is as it was: a time that stood still does not run on for that. */
export function waitsForYou<A extends { creature: number; state: string; call?: { project?: number } }>(list: () => Promise<{ asks?: A[]; away?: true } | undefined>, now: () => number, /** gets each list as it was read */ seen?: (l: A[]) => void): () => Promise<Waiting> {
  let at = -Infinity, who: Promise<Waiting> = Promise.resolve(new Set<number | string>())
  return () => {
    const was = who
    if (now() - at > 10_000) {
      at = now()
      who = list().then((r) => { if (r?.asks) try { seen?.(r.asks) } catch (err) { console.error('what came of questions:', (err as Error).message) } return r }).then((r) => (r?.asks && !r.away ? waitingOf(r.asks.filter((a) => a.state === 'waiting' || a.state === 'running')) : was), () => was)
    }
    return who
  }
}
