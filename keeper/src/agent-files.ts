import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { filesMark, SHA, type BroughtFile, type Looked } from './brought.ts'
import { Refused } from './minds.ts'

/** The files that travel with an agent, where they lie in this house, and what a new agent gets of them. */

/** All that is kept here for agents that were not woken yet. */
const MAX_KEPT = 1024 * 1024 * 1024
/** In the home of the new agent, and the note that says what is there. */
export const BROUGHT = 'files', BROUGHT_NOTE = 'FILES.md'
/** Where draft_agent lays the copies (engine/src/draft-files.ts), from the home. */
export const COPIES = 'home/drafts/.files'

const dirOf = (keeperData: string) => join(keeperData, 'genomes', 'files')
export const blobAt = (keeperData: string, sha: string): string => { if (!SHA.test(sha)) throw new Refused(400, 'bad checksum'); return join(dirOf(keeperData), sha) }
export const haveBlob = (keeperData: string, f: BroughtFile): boolean => { const st = lstatSync(blobAt(keeperData, f.sha256), { throwIfNoEntry: false }); return !!st?.isFile() && st.size === f.size }
export function readBlob(keeperData: string, f: BroughtFile): Buffer | null {
  if (!haveBlob(keeperData, f)) return null
  const b = readFileSync(blobAt(keeperData, f.sha256))
  return createHash('sha256').update(b).digest('hex') === f.sha256 ? b : null
}
/** Keeps one, when it is what the list says. */
export function keepBlob(keeperData: string, f: BroughtFile, b: Buffer): boolean {
  if (b.length !== f.size || createHash('sha256').update(b).digest('hex') !== f.sha256) return false
  if (haveBlob(keeperData, f)) return true
  const dir = dirOf(keeperData), at = blobAt(keeperData, f.sha256)
  mkdirSync(dir, { recursive: true, mode: 0o750 })
  if (readdirSync(dir).reduce((n, x) => n + (statSync(join(dir, x), { throwIfNoEntry: false })?.size ?? 0), 0) + b.length > MAX_KEPT) throw new Refused(409, 'the files of agents that were not woken take 1 GB already; remove some of these agents from the Lab first')
  writeFileSync(`${at}.tmp`, b, { mode: 0o640, flush: true })
  renameSync(`${at}.tmp`, at)
  return true
}
/** Takes away what no list names any more. */
export function sweepBlobs(keeperData: string, named: ReadonlySet<string>): void {
  const dir = dirOf(keeperData)
  if (existsSync(dir)) for (const f of readdirSync(dir)) if (!named.has(f)) rmSync(join(dir, f), { force: true })
}

/** What a new agent gets, with where each lies here. */
export type Bring = { path: string; from: string; size: number; run: boolean; about?: string }
/** What a person allowed: the mark of the whole list as they saw it, and which of them, by their places in it, go along. */
export function allowed(l: Looked[], v: unknown, keeperData: string): Bring[] {
  const { trust: _, ...o } = (typeof v === 'object' && v !== null ? v : {}) as { mark?: unknown; take?: unknown; trust?: unknown }
  if (Object.keys(o).some((k) => k !== 'mark' && k !== 'take') || typeof o.mark !== 'string' || !Array.isArray(o.take) || !o.take.every((n) => Number.isInteger(n) && n >= 0 && n < l.length)) throw new Refused(400, 'files must say which list was allowed (mark), and which of it goes along (take)')
  if (o.mark !== filesMark(l)) throw new Refused(409, 'its files are not the ones you allowed; look at them again')
  return [...new Set(o.take as number[])].map((n) => {
    const f = l[n]!
    if (f.never) throw new Refused(409, f.never === 'key' ? `${f.path} has a key in it and can’t go along` : `${f.path} is not here any more`)
    return { path: f.path, from: blobAt(keeperData, f.sha256), size: f.size, run: f.sort === 'program' || f.sort === 'finished', ...(f.about ? { about: f.about } : {}) }
  })
}
/** The note in its home. */
export const noteOf = (l: Bring[]): string => `# Files you came with\n\nThey were made for your work before you woke, and your person allowed them. They lie in the folder ${BROUGHT}. Use them instead of writing them anew; you may change them.\n\n${l.map((f) => `- ${BROUGHT}/${f.path}${f.about ? `: ${f.about.replace(/\s+/g, ' ')}` : ''}`).join('\n')}\n`
