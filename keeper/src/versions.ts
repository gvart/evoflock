import { closeSync, existsSync, fstatSync, mkdirSync, openSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { brainState, checkCopy, closeBrain, copyBrain, endSignal, forgetIn, forgetInOld, GaveWay, hasMemory, joinIn, readGenes, StillOpen, timeFor, type Join } from './brain-as.ts'
import { utcStamp } from './clock.ts'
import { removeAs, writeLongAs, type Owner } from './creature-fs.ts'
import { bodyBack, bodyMixed, bodyNow } from './evolution.ts'
import type { Body } from './evolve.ts'
import { forgetInJournal, forgetInLog } from './forget-record.ts'
import type { HelperEnv } from './helper.ts'
import { markOf, mindFrom, type RawMind } from './genes.ts'
import { move } from './lifecycle.ts'
import { Refused } from './minds.ts'
import { Invalid } from './settings.ts'
import { BRAIN, dropHalves, HALVES, JOURNAL, LOG, OLD, prune, readIndex, versionFiles, writeIndex, type Index, type Memory, type Why } from './version-list.ts'
import { sameWords, wordsOf, type Words } from './words.ts'

/** Saving a version of a creature, going back to one, and deleting a memory from all of them. */

type Env = Pick<HelperEnv, 'dataDir' | 'backupDir' | 'clock' | 'service' | 'isEnabled' | 'life' | 'words'>
export type Said = { name?: string | null; note?: string | null; star?: boolean }
export type VersionPatch = Said & { /** true deletes it, false within a day brings it back */ gone?: boolean }
export type VersionCommand =
  | { do: 'version-save'; name?: string | null; note?: string | null; star?: boolean }
  | ({ do: 'version-set'; id: string } & VersionPatch)
  | { do: 'version-back'; id: string }
  /** without a memory: goes on with what an earlier one could not finish */
  | { do: 'memory-forget'; id?: number; made?: number; /** it came in a mix: its versions may have it when it does not */ mixed?: true }

/** The commands that open its brain. They come one after the other, and take as long as its size needs. */
export const OPENS_BRAIN: ReadonlySet<unknown> = new Set(['backup', 'restore', 'version-save', 'version-back', 'memory-forget', 'genes-get', 'genes-give', 'body-take', 'body-keep', 'lock-set', 'lock-keep'])
/** What takes as long as a brain needs, though the steward does it for more than one creature. */
export const TAKES_LONG: ReadonlySet<unknown> = new Set([...OPENS_BRAIN, 'mix-start', 'mix-into', 'trial-start', 'trial-keep'])
const WRITE_MS = 60_000 // a whole brain is written; it is stopped then, so nothing of its own can pause that
const MAX_NAME = 80, MAX_NOTE = 1000

function text(v: unknown, what: string, max: number, lines = false): string | null {
  if (v === null) return null
  const t = typeof v === 'string' ? v.trim() : undefined
  if (t === undefined || t.length > max || (lines ? /[^\P{Cc}\n]/u : /[\p{Cc}\u2028\u2029]/u).test(t)) throw new Invalid(`${what} must be text of up to ${max} characters${lines ? '' : ', on one line'}`)
  return t || null
}
/** Reads a command about versions; null when it is about something else. */
export function parseVersion(o: Record<string, unknown>): VersionCommand | null {
  const only = (...allowed: string[]) => {
    const extra = Object.keys(o).filter((k) => k !== 'do' && !allowed.includes(k))
    if (extra.length) throw new Invalid(`unexpected fields: ${extra.join(', ')}`)
  }
  const said = (): Said => {
    if (o.star !== undefined && typeof o.star !== 'boolean') throw new Invalid('star must be true or false')
    return { ...('name' in o ? { name: text(o.name, 'name', MAX_NAME) } : {}), ...('note' in o ? { note: text(o.note, 'note', MAX_NOTE, true) } : {}), ...(o.star !== undefined ? { star: o.star } : {}) }
  }
  const id = () => { if (typeof o.id !== 'string') throw new Invalid('id must be a version'); return o.id }
  switch (o.do) {
    case 'version-save': only('name', 'note', 'star'); return { do: o.do, ...said() }
    case 'version-set':
      only('id', 'name', 'note', 'star', 'gone')
      if (o.gone !== undefined && typeof o.gone !== 'boolean') throw new Invalid('gone must be true or false')
      return { do: o.do, id: id(), ...said(), ...(o.gone !== undefined ? { gone: o.gone } : {}) }
    case 'version-back': only('id'); return { do: o.do, id: id() }
    case 'memory-forget': {
      only('id', 'made', 'mixed')
      if (o.id === undefined && o.made === undefined) return { do: o.do }
      if (!Number.isSafeInteger(o.id) || !Number.isSafeInteger(o.made)) throw new Invalid('a memory is named by its id and by when it was made')
      return { do: o.do, id: o.id as number, made: o.made as number, ...(o.mixed === true ? { mixed: true as const } : {}) }
    }
    default: return null
  }
}

/** A name no version has yet: two in one second must not be one file. */
function free(dir: string, kind: 'brain' | 'before-restore', at: number): string {
  for (let t = at; ; t += 1000) { const f = `${kind}-${utcStamp(t)}.db`; if (!existsSync(join(dir, f))) return f }
}

function say(e: { name?: string; note?: string; star?: true }, s: Said): void {
  if (s.name !== undefined) { if (s.name === null) delete e.name; else e.name = s.name }
  if (s.note !== undefined) { if (s.note === null) delete e.note; else e.note = s.note }
  if (s.star !== undefined) { if (s.star) e.star = true; else delete e.star }
}

/** Puts a new file on the line, after the one it lives on from. */
function add(env: Env, id: string, at: number, why: Why, said: Said = {}): Index {
  const ix = readIndex(env.backupDir)
  const grown = bodyNow(env.backupDir)
  const e: Index['versions'][string] = { at, why, parent: ix.head, ...(grown ? { grown } : {}) }
  say(e, said)
  ix.versions[id] = e
  ix.head = id
  // a memory its brain was to lose, and has not lost yet, is in this copy too
  for (const f of ix.forgotten) if (f.left.includes(BRAIN)) f.left.push(id)
  writeIndex(env.backupDir, ix)
  return ix
}
const tidy = (env: Env, ix: Index) => writeIndex(env.backupDir, prune(env.backupDir, ix, env.clock()))

/** Saves it as it is now. */
export async function save(env: Env, owner: Owner, why: Why, said: Said = {}): Promise<string> {
  const brain = join(env.dataDir, 'brain.db'), half = join(env.backupDir, HALVES[0])
  if (brainState(brain) === 'missing') throw new Invalid('brain.db does not exist')
  mkdirSync(env.backupDir, { recursive: true })
  await copyBrain(owner, brain, half)
  const at = env.clock(), id = free(env.backupDir, 'brain', at)
  renameSync(half, join(env.backupDir, id))
  // the copy is there and counts, whatever is wrong with the list
  try { tidy(env, add(env, id, at, why, said)) } catch (err) { if (why === 'hand') throw err; console.error('a version was saved, but not put on the list:', (err as Error).message) }
  return id
}

export function setVersion(env: Env, id: string, p: VersionPatch): void {
  const ix = readIndex(env.backupDir)
  const e = Object.hasOwn(ix.versions, id) ? ix.versions[id]! : null
  if (!e || (e.gone !== undefined && p.gone !== false)) throw new Refused(404, 'no such version')
  if (p.gone === true && ix.locked?.id === id) throw new Refused(409, 'it is kept as this version is; let it change again first')
  say(e, p)
  if (p.gone === true) e.gone = env.clock()
  if (p.gone === false) delete e.gone
  writeIndex(env.backupDir, ix)
}

const NOT_STARTED = 'creature.service is not enabled, so it was not started'
/** Runs that while its engine is stopped. Returns a note when the engine was left stopped. */
async function whileStopped(env: Env, fn: () => Promise<void>): Promise<string | undefined> {
  let failure: unknown
  try { env.service('stop'); await fn() } catch (err) { failure = err }
  // never start a creature that is not enabled: before birth the brain must not come alive
  let note: string | undefined
  try { if (env.isEnabled()) env.service('start'); else note = NOT_STARTED } catch (err) { failure ??= err }
  if (failure) throw failure
  return note
}
/** Puts this whole, checked file in the place of its brain, in one step. */
async function putBrain(env: Env, owner: Owner, source: string): Promise<void> {
  const brain = join(env.dataDir, 'brain.db'), fd = openSync(source, 'r')
  try { await writeLongAs(owner, env.dataDir, brain, fd, timeFor(fstatSync(fd).size, WRITE_MS), endSignal(brain)) } finally { closeSync(fd) }
}
const dropLogs = (env: Env, owner: Owner) => { for (const x of ['-wal', '-shm']) removeAs(owner, env.dataDir, join(env.dataDir, `brain.db${x}`)) }

/** Puts a version in the place of its brain, and keeps nothing of what is there. */
export async function putWhole(env: Env, owner: Owner, id: string): Promise<void> {
  await whileStopped(env, async () => { await putBrain(env, owner, join(env.backupDir, id)); dropLogs(env, owner) })
}

/** Goes back to a version, and keeps what it is now as one more: `kept` is what to go back to for undoing this. */
export async function goBack(env: Env, owner: Owner, id: string, deliver: () => void): Promise<{ note?: string; kept?: string }> {
  let ix = readIndex(env.backupDir)
  if (!Object.hasOwn(ix.versions, id) || ix.versions[id]!.gone !== undefined) throw new Invalid('no such backup')
  const brain = join(env.dataDir, 'brain.db'), source = join(env.backupDir, id)
  const state = brainState(brain)
  // one that a memory could not be taken out of must not bring it back
  if (ix.forgotten.some((f) => f.left.includes(id))) {
    await finish(env, owner, [id])
    ix = readIndex(env.backupDir)
    if (ix.forgotten.some((f) => f.left.includes(id))) throw new Refused(409, 'this version still has a memory that you deleted for good, and it could not be taken out; nothing was changed')
  }
  const fd = openSync(source, 'r')
  try { await checkCopy(owner, brain, fd) } catch (err) {
    console.error(`version ${id} was not gone back to:`, (err as Error).message)
    throw new Invalid(`${err instanceof Invalid ? err.message : 'backup failed its integrity check'}; nothing was changed`)
  } finally { closeSync(fd) }
  let kept: string | undefined
  const note = await whileStopped(env, async () => {
    let moved = ''
    if (state === 'file') {
      const at = env.clock()
      kept = free(env.backupDir, 'before-restore', at)
      const keep = join(env.backupDir, kept)
      // what does not answer is kept as it is
      try { await copyBrain(owner, brain, keep) } catch (err) { if (err instanceof GaveWay) throw err; move(brain, keep); moved = keep }
      try { add(env, kept, at, 'before') } catch (err) { if (moved) move(moved, brain); throw err }
    }
    try { await putBrain(env, owner, source) } catch (err) { if (moved) move(moved, brain); throw err }
    dropLogs(env, owner)
    const { why, grown } = ix.versions[id]!
    tidy(env, { ...readIndex(env.backupDir), head: id })
    bodyBack(env.backupDir, grown, env.clock(), why === 'before')
    // what it was given last, not what it had when this version was made
    deliver()
  })
  return { ...(note ? { note } : {}), ...(kept ? { kept } : {}) }
}

/** Mixes something into its brain, and keeps what it was as a version. `make` says what, from how it is once it stopped;
 *  `first` is the number its first new memory gets. `written` is called just before its brain has any of it. */
export async function mixInto(env: Env, owner: Owner, name: string, life: number | null, make: (mind: RawMind, first: number, now: number) => { join: Join; look?: Body }, written: (j: Join) => void): Promise<{ note?: string; kept: string; version: string }> {
  const brain = join(env.dataDir, 'brain.db'), dir = env.backupDir, clean = join(dir, HALVES[1])
  if (brainState(brain) === 'missing') throw new Refused(409, 'nobody lives here')
  mkdirSync(dir, { recursive: true })
  let kept = '', version = ''
  const reading = async <T>(file: string, fn: (fd: number) => Promise<T>) => { const fd = openSync(file, 'r'); try { return await fn(fd) } finally { closeSync(fd) } }
  try {
    const note = await whileStopped(env, async () => {
      const at = env.clock()
      kept = free(dir, 'before-restore', at)
      const was = join(dir, kept)
      let made: ReturnType<typeof make>
      try {
        await copyBrain(owner, brain, was)
        const raw = await reading(was, (fd) => readGenes(owner, brain, fd))
        made = make(mindFrom(raw, readIndex(dir).forgotten), Number(JSON.parse(raw).top) + 1, at)
        await reading(was, (fd) => joinIn(owner, brain, fd, clean, made.join))
        add(env, kept, at, 'before')
      } catch (err) { rmSync(was, { force: true }); throw err }
      written(made.join)
      await putBrain(env, owner, clean)
      dropLogs(env, owner)
      if (made.look) try { bodyMixed(dir, made.look, at, life) } catch (err) { console.error('its body was not changed with it:', (err as Error).message) }
      version = free(dir, 'brain', at)
      renameSync(clean, join(dir, version))
      tidy(env, add(env, version, at, 'mixed', { name: name.slice(0, MAX_NAME) }))
    })
    return { ...(note ? { note } : {}), kept, version }
  } finally { dropHalves(dir) }
}

/** Deletes a memory for good: from its brain, from every version, and from what was recorded of its days, its journal and the
 *  keeper's log. Its text is in none of them afterwards, nor in their search tables. `left` names the copies it could not be
 *  taken out of: that is tried again with every nightly version. */
export async function forgetMemory(env: Env, owner: Owner, m: Memory, mixed = false): Promise<{ note?: string; left: string[]; grew: number[]; from: number[]; marks: string[]; words: Words[] }> {
  const brain = join(env.dataDir, 'brain.db')
  mkdirSync(env.backupDir, { recursive: true })
  const same = (o: Memory) => o.id === m.id && o.made === m.made
  const begun = readIndex(env.backupDir).forgotten.some(same)
  const { here, texts, whys, grew, from } = await hasMemory(owner, brain, m)
  // it may have gone back to before it had it, and a version still has it
  const others = mixed && !here && !begun ? versionFiles(env.backupDir) : []
  if (!here && !begun && !mixed) throw new Refused(404, 'no such memory')
  const ix = readIndex(env.backupDir)
  const marks = [...new Set([...texts.map(markOf), ...(ix.forgotten.find(same)?.marks ?? [])])]
  const words = sameWords([...wordsOf([...texts, ...whys]), ...(env.words ?? []), ...(ix.forgotten.find(same)?.words ?? [])])
  if (here || others.length || (mixed && env.words?.length)) {
    // written down first: whatever cuts this short, it is finished later
    ix.forgotten = [...ix.forgotten.filter((o) => !same(o)), { id: m.id, made: m.made, left: [...(here ? [BRAIN, OLD, ...versionFiles(env.backupDir)] : others), ...(words.length ? [JOURNAL, LOG] : [])], marks, words }]
    writeIndex(env.backupDir, ix)
  }
  let note: string | undefined
  try { note = await finish(env, owner) } catch (err) {
    const now = readIndex(env.backupDir)
    if (here && now.forgotten.some((o) => same(o) && o.left.includes(BRAIN))) {
      // its brain comes first: it still has all of it, and so has every version. The person was told no, so it is not done later
      if (!begun) writeIndex(env.backupDir, { ...now, forgotten: now.forgotten.filter((o) => !same(o)) })
      if (err instanceof Invalid) throw new Invalid(`${err.message}; nothing was deleted`)
    }
    throw err
  }
  return { ...(note ? { note } : {}), left: readIndex(env.backupDir).forgotten.find(same)?.left ?? [], grew, from, marks, words }
}

/** Takes the memories that are being deleted out of what still has them. A version that does not answer is passed over. */
export async function finish(env: Env, owner: Owner, only?: string[]): Promise<string | undefined> {
  const brain = join(env.dataDir, 'brain.db'), dir = env.backupDir
  const [half, clean] = HALVES.map((f) => join(dir, f)) as [string, string]
  const owed = readIndex(dir).forgotten
  const all = [...new Set(owed.flatMap((o) => o.left))].filter((f) => !only || only.includes(f))
  const eventsDb = env.life ? join(env.life.keeperData, 'events.db') : null
  // its brain first, and its journal while it is stopped for that
  const rank = (f: string) => [BRAIN, JOURNAL, LOG].indexOf(f) + 1 || 9
  all.sort((a, b) => rank(a) - rank(b))
  const ticked = (where: string, list: Memory[]) => {
    // read again: a version may have got a name meanwhile
    const ix = readIndex(dir)
    for (const o of ix.forgotten) if (list.some((m) => m.id === o.id && m.made === o.made)) o.left = o.left.filter((f) => f !== where)
    writeIndex(dir, { ...ix, forgotten: ix.forgotten.filter((o) => o.left.length > 0) })
  }
  /** Writes `file` without them to `clean`; false when it had none of them. */
  const cleaned = async (file: string, list: Memory[]) => {
    const fd = openSync(file, 'r')
    try { await forgetIn(owner, brain, fd, clean, list) } finally { closeSync(fd) }
    return statSync(clean).size > 0
  }
  /** What was recorded of it. When that fails it is tried again later: its brain does not have it any more. */
  const record = async (where: string) => {
    const list = owed.filter((o) => o.left.includes(where)), words = sameWords(list.flatMap((o) => o.words ?? []))
    try {
      if (words.length && where === JOURNAL) await forgetInJournal(owner, env.dataDir, eventsDb, words, half)
      if (words.length && where === LOG && eventsDb !== null) await forgetInLog(eventsDb, words)
      ticked(where, list)
    } catch (err) {
      if (err instanceof GaveWay) throw err
      console.error(`a memory could not be taken out of its ${where}; it is tried again:`, (err as Error).message)
    }
  }
  let note: string | undefined
  try {
    for (const where of all) {
      const list = owed.filter((o) => o.left.includes(where)).map(({ id, made }) => ({ id, made }))
      if (where === LOG) { await record(LOG); continue }
      if (where === JOURNAL) {
        // done with its brain, if that was still to be done
        if (readIndex(dir).forgotten.some((o) => o.left.includes(JOURNAL)) && !all.includes(BRAIN)) note = await whileStopped(env, () => record(JOURNAL))
        continue
      }
      if (where === BRAIN) {
        if (brainState(brain) === 'missing') ticked(BRAIN, list)
        else note = await whileStopped(env, async () => {
          // with nobody else in it, all of it is in one file, and no log beside it can still have the memory
          try { await closeBrain(owner, brain) } catch (err) { if (!(err instanceof StillOpen)) throw err }
          await copyBrain(owner, brain, half)
          const changed = await cleaned(half, list)
          if (changed) await putBrain(env, owner, clean)
          ticked(BRAIN, list)
          if (changed) dropLogs(env, owner)
          if (all.includes(JOURNAL)) await record(JOURNAL)
        })
        continue
      }
      try {
        if (where === OLD) await forgetInOld(owner, brain, list)
        else {
          const file = join(dir, where)
          if (existsSync(file) && await cleaned(file, list)) renameSync(clean, file)
        }
        ticked(where, list)
      } catch (err) {
        if (err instanceof GaveWay) throw err
        console.error(`a memory could not be taken out of ${where}; it is tried again:`, (err as Error).message)
      }
    }
  } finally { dropHalves(dir) }
  return note
}
