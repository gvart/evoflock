import { closeSync, existsSync, openSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { brainState, GaveWay } from './brain-as.ts'
import { readAs, removeAs, writeAs, type Owner } from './creature-fs.ts'
import { homePack, packHome, unpackHome } from './home-keep.ts'
import type { HelperEnv } from './helper.ts'
import { isHow, mindBack, mindDue, mindFree, type Due, type How } from './mind-keep.ts'
import { readLives } from './lives.ts'
import { NoMind, Refused } from './minds.ts'
import { Invalid } from './settings.ts'
import { putWhole, save } from './versions.ts'
import { readIndex, writeIndex, type Index } from './version-list.ts'

/** "Never changes": a creature that is kept as it is. The mind it is kept as is a version of it, on the keeper's side, where
 *  it cannot write; the list of its versions says which one, and how. Its engine is told in control/lock.json, begins
 *  nothing new before its mind is back, and changes nothing of who it is by itself. Whatever it does about that, here its
 *  mind is put back all the same. */

type Env = Pick<HelperEnv, 'dataDir' | 'backupDir' | 'clock' | 'service' | 'isEnabled' | 'life' | 'creatureHome'>
export type LockCommand = { do: 'lock-set'; /** null: it may change again */ how: How | null; /** with `all`: its home folder is kept too, and put back with its mind */ home?: boolean } | { do: 'lock-keep' }
/** In the engine: with this file it knows what it is to be kept as it is. */
export const LOCK_FILE = 'src/lock.ts'
export const NEVER = 'it is kept as it is and never changes; let it change again first'
/** What would make it another one. */
export const CHANGES_IT: ReadonlySet<unknown> = new Set(['restore', 'version-back', 'body-take', 'body-keep'])
/** On a day of its own it has a long sleep at least this often. One whose night never comes is put back all the same. */
const LONGEST_MS = 60 * 3_600_000

export function parseLock(o: Record<string, unknown>): LockCommand | null {
  if (o.do !== 'lock-set' && o.do !== 'lock-keep') return null
  const extra = Object.keys(o).filter((k) => k !== 'do' && ((k !== 'how' && k !== 'home') || o.do !== 'lock-set'))
  if (extra.length) throw new Invalid(`unexpected fields: ${extra.join(', ')}`)
  if (o.do === 'lock-keep') return { do: o.do }
  if (o.how !== null && !isHow(o.how)) throw new Invalid('how must be self (who it is), all (its whole mind), or null (it may change)')
  if (o.home !== undefined && typeof o.home !== 'boolean') throw new Invalid('home must be true or false')
  if (o.home === true && o.how !== 'all') throw new Invalid('its home folder can only be kept with its whole mind (how: all)')
  return { do: o.do, how: o.how, ...(o.home !== undefined ? { home: o.home } : {}) }
}

/** One who has not woken once: its brain, or what it is born with, still waits for that. */
export const noMind = (dataDir: string): boolean => brainState(join(dataDir, 'brain.db')) === 'missing' || existsSync(join(dataDir, 'genes.json'))
export const lockOf = (dir: string): Index['locked'] => readIndex(dir).locked
/** The same for whoever only wants to know whether it may change; a list that cannot be read says no. */
export const mayChange = (dir: string): boolean => { try { return lockOf(dir) === undefined } catch { return false } }

const told = (env: Env) => join(env.dataDir, 'control', 'lock.json')
/** It can write there too, so it is looked at each time. */
function tell(env: Env, owner: Owner, how: How, home = false): void {
  const is = JSON.stringify({ how, ...(home ? { home: true } : {}) })
  let was = ''
  try { was = readAs(owner, env.dataDir, told(env)) } catch { /* written anew */ }
  if (was !== is) writeAs(owner, env.dataDir, told(env), is)
}

async function putBack(env: Env, owner: Owner, ix: Index, onCall: boolean, must = false): Promise<Due> {
  const lock = ix.locked!, brain = join(env.dataDir, 'brain.db'), file = join(env.backupDir, lock.id)
  const fd = openSync(file, 'r')
  try { return await mindBack(owner, brain, fd, { how: lock.how, onCall, ...(must ? { must: true as const } : {}) }) } finally { closeSync(fd) }
}

/** Keeps it as it is now, or lets it change again. */
export async function setLock(env: Env, owner: Owner, how: How | null, onCall: boolean, o: { knows: () => boolean; home?: boolean }): Promise<{ version?: string }> {
  const brain = join(env.dataDir, 'brain.db'), was = readIndex(env.backupDir)
  if (was.locked?.how === how) {
    // only whether its home is kept too may be another: packed as it is now, or let go
    if (how === 'all' && o.home !== undefined && o.home !== (was.locked.home === true)) await keepHome(env, owner, o.home)
    if (how) tell(env, owner, how, readIndex(env.backupDir).locked?.home === true)
    return { version: was.locked!.id }
  }
  if (how === null && !was.locked) return {}
  if (noMind(env.dataDir)) throw new Refused(409, `${(env.life && readLives(env.life.keeperData).find((l) => l.diedAt === null)?.name) ?? 'it'} has no mind yet; try again once it has woken`)
  if (how && !o.knows()) throw new Refused(409, 'This creature has an older engine, which does not know this yet. Update its engine first.')
  // first as it is kept, with nothing of the job or the day that is over
  if (was.locked) {
    const { is } = await putBack(env, owner, was, onCall, true)
    if (is === 'awake' && how) throw new Refused(409, 'it is awake; try again when it sleeps')
  }
  if (how === null) {
    await mindFree(owner, brain, env.clock())
    const { locked: _, ...ix } = readIndex(env.backupDir)
    writeIndex(env.backupDir, ix)
    removeAs(owner, env.dataDir, told(env))
    if (was.locked) rmSync(homePack(env.backupDir, was.locked.id), { force: true })
    return {}
  }
  const id = await save(env, owner, 'hand', { name: 'Kept as it is' })
  writeIndex(env.backupDir, { ...readIndex(env.backupDir), locked: { id, how, at: env.clock() } })
  // the one it was kept as before has no home of its own any more
  if (was.locked) rmSync(homePack(env.backupDir, was.locked.id), { force: true })
  if (how === 'all' && o.home) await keepHome(env, owner, true)
  tell(env, owner, how, readIndex(env.backupDir).locked?.home === true)
  await putBack(env, owner, readIndex(env.backupDir), onCall)
  return { version: id }
}

/** Keeps its home folder as it is now with the mind it is kept as, or lets it go. */
async function keepHome(env: Env, owner: Owner, on: boolean): Promise<void> {
  const ix = readIndex(env.backupDir), file = homePack(env.backupDir, ix.locked!.id)
  if (on) await packHome(owner, env.creatureHome, file)
  const { home: _, ...locked } = ix.locked!
  writeIndex(env.backupDir, { ...readIndex(env.backupDir), locked: on ? { ...locked, home: true } : locked })
  if (!on) rmSync(file, { force: true })
}
/** Its home folder as it was kept, before its mind is put back: the next job begins only once that is. What goes wrong is
 *  said and not thrown, so that its mind is put back all the same. */
async function homeBack(env: Env, owner: Owner, ix: Index): Promise<void> {
  if (!ix.locked?.home) return
  const file = homePack(env.backupDir, ix.locked.id)
  if (!existsSync(file)) return console.error('its home folder could not be put back: what it was kept as is not there')
  try { await unpackHome(owner, env.creatureHome, file) } catch (err) { console.error('its home folder could not be put back:', (err as Error).message) }
}

/** Puts its mind and its home folder back now, whatever its last wake was. Its program must not run. */
export async function backAsKept(env: Env, owner: Owner): Promise<void> {
  const ix = readIndex(env.backupDir), { locked } = ix
  if (!locked) throw new Refused(409, 'it is not kept as it is')
  await homeBack(env, owner, ix)
  let back: Due | null = null
  try { back = await putBack(env, owner, ix, true, true) } catch (err) { console.error('its mind could not be put back in place, so its whole brain is:', (err as Error).message) }
  // a wake that was cut off still counts as running
  if (back?.is !== 'due') {
    await putWhole({ ...env, service: () => {} }, owner, locked.id)
    back = await putBack(env, owner, ix, true, true)
  }
  done.set(`${env.backupDir} ${locked.id}`, { last: back.last, at: env.clock() })
}

/** After which wake its mind was put back last, and when, by the folder of its versions. A new start of the helper forgets
 *  that, and does it once more. */
const done = new Map<string, { last: number; at: number }>()
const failed = new Map<string, number>()
const TRIES = 3
/** Sees to it that one who is kept as it is stays so. Called every few seconds. Whether its mind was put back now. */
export async function keepAsItIs(env: Env, owner: Owner, onCall: boolean): Promise<boolean> {
  const ix = readIndex(env.backupDir), { locked } = ix, brain = join(env.dataDir, 'brain.db')
  if (!locked || brainState(brain) === 'missing') return false
  tell(env, owner, locked.how, locked.home === true)
  const key = `${env.backupDir} ${locked.id}`, had = done.get(key), now = env.clock()
  const must = now - Math.max(had?.at ?? now, locked.at) > LONGEST_MS && !onCall
  if (!had) done.set(key, { last: -1, at: now })
  let back: Due
  try {
    const is = await mindDue(owner, brain, { how: locked.how, onCall, ...(must ? { must } : {}) })
    if (is.is !== 'due' || is.last === had?.last) { failed.delete(key); return false }
    await homeBack(env, owner, ix)
    back = await putBack(env, owner, ix, onCall, must)
  } catch (err) {
    if (err instanceof GaveWay) throw err
    const n = (failed.get(key) ?? 0) + 1
    failed.set(key, n)
    if (n < TRIES) throw err
    // it made of its brain what does not answer, or cannot be put right: then all of it is put there as it was kept
    console.error('its mind could not be put back in place, so its whole brain is:', (err as Error).message)
    await putWhole(env, owner, locked.id)
    back = await putBack(env, owner, ix, onCall, true)
  }
  failed.delete(key)
  if (back.is !== 'due') return false
  done.set(key, { last: back.last, at: now })
  return true
}
