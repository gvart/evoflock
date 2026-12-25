import { existsSync, lstatSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Body, State } from './evolve.ts'
import type { How } from './mind-keep.ts'
import { Invalid } from './settings.ts'
import type { Words } from './words.ts'

/** The versions of a creature: whole copies of its brain, one file each, in its keeper's folder `backups`. What a person
 *  says of them, and the line they stand on, is in versions.json beside them. A file that is not in there yet is one
 *  from before there were versions: a night, or what was kept when a backup was put back. */

/** night: made by itself every 24 hours. hand: "Save this moment". backup: before an update of its engine, or by a page
 *  that knows no versions. before: what it was when it went back to an earlier one, or when another was
 *  mixed into it. grew: its body changed. mixed: genes of another were mixed into it. */
export type Why = 'night' | 'hand' | 'backup' | 'before' | 'grew' | 'mixed'
type Entry = { at: number; why: Why; /** the one it grew from */ parent: string | null; name?: string; note?: string; star?: true; /** when it was deleted: for a day that can be undone */ gone?: number; /** its body, and how far the next change was */ grown?: State }
export type Memory = { id: number; /** its created_at. An id alone is not enough: after going back, the same number is given again */ made: number }
/** A memory that is being deleted for good, and what still has it: names of versions, BRAIN, OLD, JOURNAL and LOG. */
export type Owed = Memory & { left: string[]; /** by these its wordings are found in what was made from its genes */ marks?: string[]; /** and by these in what was recorded */ words?: Words[] }
export type Index = { /** the version it lives on from */ head: string | null; versions: Record<string, Entry>; forgotten: Owed[]; /** it is kept as this version is: see lock.ts */ locked?: { id: string; how: How; at: number; /** its home folder is kept with it: see home-keep.ts */ home?: true } }
export type Version = { id: string; at: number; why: Why; parent: string | null; name: string | null; note: string | null; star: boolean; /** null: from before it had one */ body: Body | null
  /** what takes it away: so many newer nights, or a time; null when it stays for good */
  goes: { nights: number } | { at: number } | null }

export const BRAIN = 'brain.db'
/** The copies the engine made in its own folder before its tables changed. */
export const OLD = 'pre-migration'
/** What was recorded of it: by itself, and by the keeper. */
export const JOURNAL = 'journal', LOG = 'log'
const FILE = /^(brain|before-restore)-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)\.db$/
const INDEX = 'versions.json'
/** A copy that is being written. It never has a name of a version, so half of one is never gone back to. */
export const HALVES = ['half.db', 'clean.db'] as const

const DAY = 86_400_000
const NIGHTS = 14, BEFORE = 14, GREW = 14
const BY_YOU_MS = 28 * DAY
export const UNDO_MS = DAY

/** All that belongs to the versions of one life, and goes where that life goes. */
export const isVersionFile = (f: string): boolean => f === INDEX || f === 'evolution.json' || /^(brain|before-restore)-.*\.db$/.test(f)
export const dropHalves = (dir: string): void => { for (const f of HALVES) rmSync(join(dir, f), { force: true }) }
export const versionFiles = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).filter((f) => FILE.test(f)).sort() : [])
/** The backups, as a page that knows no versions lists them: all but those kept when it went back. */
export const listBackups = (dir: string): string[] => versionFiles(dir).filter((f) => f.startsWith('brain-'))

function unlisted(f: string): Entry {
  const m = FILE.exec(f)!
  return { at: Date.parse(`${m[2]}T${m[3]}:${m[4]}:${m[5]}Z`), why: m[1] === 'brain' ? 'night' : 'before', parent: null }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Whoever stood on one that is not there any more stands on the one before it. */
function relink(ix: Index, there: (f: string) => boolean): Index {
  const up = (f: string | null): string | null => {
    const seen = new Set<string>()
    while (f !== null && !there(f)) { if (seen.has(f)) return null; seen.add(f); f = ix.versions[f]?.parent ?? null }
    return f
  }
  return { ...ix, head: up(ix.head), versions: Object.fromEntries(Object.entries(ix.versions).filter(([f]) => there(f)).map(([f, e]) => [f, { ...e, parent: up(e.parent) }])) }
}

/** The list as it is with the files that are there. Throws when it cannot be read: then nobody knows which ones are to
 *  stay for good, so none may be taken away and the list must not be written anew. */
export function readIndex(dir: string): Index {
  const files = versionFiles(dir)
  let ix: Index = { head: null, versions: {}, forgotten: [] }
  if (lstatSync(join(dir, INDEX), { throwIfNoEntry: false })) try {
    const v: unknown = JSON.parse(readFileSync(join(dir, INDEX), 'utf8'))
    if (!isObj(v) || !isObj(v.versions) || !Array.isArray(v.forgotten)) throw new Error('not a list of versions')
    ix = v as Index
  } catch (err) {
    console.error('versions.json could not be read:', (err as Error).message)
    throw new Invalid('the list of its versions cannot be read')
  }
  const has = new Set(files)
  const known = relink(ix, (f) => has.has(f))
  for (const f of files) known.versions[f] ??= unlisted(f)
  return known
}

export function writeIndex(dir: string, ix: Index): void {
  const tmp = join(dir, `${INDEX}.tmp`)
  writeFileSync(tmp, JSON.stringify(ix, null, 2) + '\n', { mode: 0o640, flush: true })
  renameSync(tmp, join(dir, INDEX))
}

const newestFirst = (ix: Index, why: Why) => Object.entries(ix.versions).filter(([, e]) => e.why === why && !e.star && e.gone === undefined).sort(([f, a], [g, b]) => b.at - a.at || (f < g ? 1 : -1))

/** Takes away the files of those whose time is over, and returns the list without them. The one it lives on from stays. */
export function prune(dir: string, ix: Index, now: number): Index {
  const over = new Set<string>()
  for (const [f, e] of Object.entries(ix.versions)) if (e.gone !== undefined ? now - e.gone >= UNDO_MS : !e.star && (e.why === 'hand' || e.why === 'before' || e.why === 'mixed') && now - e.at >= BY_YOU_MS) over.add(f)
  for (const [why, most] of [['night', NIGHTS], ['backup', NIGHTS], ['before', BEFORE], ['grew', GREW]] as const) for (const [f] of newestFirst(ix, why).slice(most)) over.add(f)
  if (ix.head !== null && ix.versions[ix.head]?.gone === undefined) over.delete(ix.head)
  if (ix.locked) over.delete(ix.locked.id)
  for (const f of over) rmSync(join(dir, f), { force: true })
  const next = relink(ix, (f) => !over.has(f))
  return { ...next, forgotten: next.forgotten.map((o) => ({ ...o, left: o.left.filter((f) => !over.has(f)) })).filter((o) => o.left.length > 0) }
}

/** The versions for a page, newest first. */
export function listVersions(dir: string): { versions: Version[]; head: string | null; locked: { id: string; how: How; at: number } | null; /** how many deleted memories some copy still has */ owed: number } {
  const ix = readIndex(dir)
  // one that was deleted can come back for a day, but nobody sees it, and nobody stands on it
  const seen = relink(ix, (f) => ix.versions[f]?.gone === undefined && Object.hasOwn(ix.versions, f))
  const place = new Map((['night', 'backup', 'grew'] as const).flatMap((w) => newestFirst(ix, w).map(([f], i) => [f, i] as const)))
  const versions = Object.entries(ix.versions).filter(([, e]) => e.gone === undefined).sort(([f, a], [g, b]) => b.at - a.at || (f < g ? 1 : -1)).map(([id, e]): Version => ({
    id, at: e.at, why: e.why, parent: seen.versions[id]!.parent, name: e.name ?? null, note: e.note ?? null, star: e.star === true, body: e.grown?.body ?? null,
    goes: e.star || id === ix.locked?.id ? null : place.has(id) ? { nights: Math.max(1, NIGHTS - place.get(id)!) } : { at: e.at + BY_YOU_MS },
  }))
  return { versions, head: seen.head, locked: ix.locked ?? null, owed: ix.forgotten.length }
}
