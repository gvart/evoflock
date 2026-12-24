import { randomBytes } from 'node:crypto'
import { chmodSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { brainState, copyBrain } from './brain-as.ts'
import type { Owner } from './creature-fs.ts'
import { bodyFrom } from './evolve.ts'
import { bodyNow } from './evolution.ts'
import { markOf } from './genes.ts'
import { readBorn, type Parent } from './genomes.ts'
import type { HelperEnv } from './helper.ts'
import type { Seed, WholeMind } from './lifecycle.ts'
import { readLives } from './lives.ts'
import { lockOf } from './lock.ts'
import { mindTexts, wholeMind } from './mind-keep.ts'
import { Refused } from './minds.ts'
import { Invalid } from './settings.ts'
import { readIndex } from './version-list.ts'

/** Copies of a creature: somebody else who is born with its whole mind, for a test or an experiment. The real one is not
 *  touched and never hears of it. What a copy was is gone when its life is over, unless it was made a creature of its own. */

/** The mind on its way: made from the one, not yet in the other. It holds thoughts, so it is the keeper's alone and never stays. */
const dirOf = (keeperData: string) => join(keeperData, 'copies')
export const clearCopies = (keeperData: string): void => rmSync(dirOf(keeperData), { recursive: true, force: true })

/** lab: what it spends is the lab's money too. */
export type CopyOf = { creature: number; version?: string; lab?: true }
/** Reads whom a copy is of; null when `from` means something else. */
export function parseCopy(from: unknown): CopyOf | null {
  if (!from || typeof from !== 'object' || !('whole' in from)) return null
  const { whole, creature, version, lab, ...extra } = from as Record<string, unknown>
  if (whole !== true) throw new Invalid('whole must be true')
  if (Object.keys(extra).length) throw new Invalid(`a copy has everything, so nothing can be chosen: ${Object.keys(extra).join(', ')}`)
  if (typeof creature !== 'number') throw new Invalid('from must name the creature')
  if (version !== undefined && typeof version !== 'string') throw new Invalid('version must be a version')
  if (lab !== undefined && lab !== true) throw new Invalid('lab must be true')
  return { creature, ...(version !== undefined ? { version } : {}), ...(lab ? { lab } : {}) }
}

/** What a copy is born from: a version of the creature, or how it is now. One that never changes is copied as it is kept.
 *  `owed`: the marks of memories that were deleted elsewhere and are still to be taken out of this one. In its turn. */
export async function copyFrom(env: HelperEnv, owner: Owner, c: CopyOf, o: { keeperData: string; name?: string; owed: ReadonlySet<string> }): Promise<Seed & { whole: WholeMind }> {
  const brain = join(env.dataDir, 'brain.db')
  const life = env.life ? readLives(env.life.keeperData).find((l) => l.diedAt === null) : undefined
  if (!life || brainState(brain) === 'missing') throw new Refused(409, 'nobody lives there')
  if (existsSync(join(env.dataDir, 'genes.json'))) throw new Refused(409, 'it has no mind yet; try again once it has woken')
  const ix = readIndex(env.backupDir), version = c.version === undefined ? lockOf(env.backupDir)?.id : c.version === 'now' ? undefined : c.version
  const kept = version === undefined ? null : Object.hasOwn(ix.versions, version) ? ix.versions[version]! : undefined
  if (kept === undefined || kept?.gone !== undefined) throw new Refused(404, 'no such version')
  mkdirSync(dirOf(o.keeperData), { recursive: true, mode: 0o700 })
  chmodSync(dirOf(o.keeperData), 0o700)
  const file = join(dirOf(o.keeperData), `${randomBytes(6).toString('hex')}.db`), was = `${file}-was`
  try {
    // its own copy: a version may be pruned meanwhile
    if (version === undefined) await copyBrain(owner, brain, was)
    else copyFileSync(join(env.backupDir, version), was)
    const reading = async <T>(fn: (fd: number) => Promise<T>) => { const fd = openSync(was, 'r'); try { return await fn(fd) } finally { closeSync(fd) } }
    const texts = await reading((fd) => mindTexts(owner, brain, fd))
    const marks = texts.map((t): [number, string, number] => [t.id, markOf(t.text), t.made])
    const deleted = readIndex(env.backupDir).forgotten
    if (texts.some((t) => deleted.some((d) => d.id === t.id && d.made === t.made)) || marks.some(([, m]) => o.owed.has(m))) throw new Refused(409, 'a memory that you deleted for good is still in it, and is being taken out; try again later')
    await reading((fd) => wholeMind(owner, brain, fd, file, { now: env.clock(), ...(o.name !== undefined ? { name: o.name } : {}) }))
    const parent: Parent = { creature: c.creature, lifeId: life.lifeId, name: life.name, version: version ?? null }
    // a memory it was born with itself is looked for by whose it was first
    const born = readBorn(env.life!.keeperData), before = born?.lifeId === life.lifeId ? [born, ...(born.later ?? [])].flatMap((g) => g.parents) : []
    const look = bodyFrom(kept?.grown?.body ?? bodyNow(env.backupDir)?.body)
    return { genes: look ? { look } : {}, parents: [parent, ...before], generation: life.generation ?? 1, whole: { file, marks, spoilt: false, over: () => rmSync(file, { force: true }) } }
  } catch (err) { rmSync(file, { force: true }); throw err } finally { rmSync(was, { force: true }) }
}
