import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { sweepBlobs } from './agent-files.ts'
import type { BroughtFile } from './brought.ts'
import { parseOrigin, sameAgent, type Origin } from './evoflock.ts'
import { canonical, cardOf, parseGenome, without, type Benched, type Card, type Gene, type Genome, type Needs, type Tested } from './genes.ts'
import { oddOf, type OddLine } from './genome-check.ts'
import { keyWords, ownKey, signerOf } from './genome-sign.ts'
import { Refused } from './minds.ts'
import { Invalid } from './settings.ts'
import type { Words } from './words.ts'

/** The .genome files somebody brought: they lie here until someone is woken from them. And what is still to do so that a
 *  memory that was deleted for good is in none of them, and in no creature that was born with it. */

const DIR = 'genomes', MAX_KEPT = 200
const dirOf = (keeperData: string) => join(keeperData, DIR)
const ID = /^[a-z0-9]{12}$/
const fileOf = (keeperData: string, id: string) => join(dirOf(keeperData), `${id}.json`)
function write(file: string, v: unknown): void {
  writeFileSync(`${file}.tmp`, JSON.stringify(v), { mode: 0o640, flush: true })
  renameSync(`${file}.tmp`, file)
}
type Kept = { at: number; genome: Genome; /** whose key had signed it when it was brought */ key?: string; /** where on evoflock.com it was brought from */ from?: Origin; /** the practice that made it here */ grown?: string; /** the agent of this house that wrote it, as a draft */ wrote?: number; /** that agent has programs of somebody else: whose */ strange?: string }
/** Who signed a file. `is`: this house; somebody a file was brought from before; somebody new; or, which should make one
 *  wonder, somebody new who gives the name that was on files of another. */
export type Signer = { key: string; is: 'here' | 'before' | 'new' | 'other' }
export type Shown = Card & { id: string; /** how many files it brings */ files?: number; /** when it was brought */ at: number; signer: Signer | null; /** how many lines should be looked at twice */ odd: number; from?: Origin; /** it was made here: what a practice apart from anyone living kept. The run it is from */ grown?: string; /** the agent here that wrote it */ wrote?: number; /** by this it is known again, wherever a copy of it lies (draftMark) */ mark: string }
/** What this house finds out about a file: beside it, as the file itself is only what somebody says. */
export type Checked = { signer: Signer | null; odd: OddLine[]; /** its tests, taken again here */ tests: Tested[]; /** and the benchmarks it took here */ benchmarks: Benched[]; /** null: not known */ needs: { model?: Needs['model']; connections: { kind: string; name: string; here: boolean }[]; may?: Needs['may']; programs?: string[]; references?: string[]; memory?: number } | null }

/** The same for two files that would make the same agent: its name, its genes, what it has to have, and the files it brings. */
export const draftMark = (g: Genome): string => createHash('sha256').update(canonical(JSON.parse(JSON.stringify({ name: g.name, genes: g.genes, needs: g.needs ?? null, ...(g.files?.length ? { files: g.files } : {}) })))).digest('hex').slice(0, 16)

const idsIn = (keeperData: string) => (existsSync(dirOf(keeperData)) ? readdirSync(dirOf(keeperData)).filter((f) => f.endsWith('.json') && ID.test(f.slice(0, -5))).map((f) => f.slice(0, -5)) : [])
function read(keeperData: string, id: string): Kept { return JSON.parse(readFileSync(fileOf(keeperData, id), 'utf8')) as Kept }

export function addGenome(keeperData: string, v: unknown, at: number, came?: unknown, grown?: string, wrote?: number, strange?: string): Shown {
  let from: Origin | undefined
  if (came !== undefined) try { from = parseOrigin(came) } catch (err) { throw new Invalid((err as Error).message) }
  const read = parseGenome(v), key = signerOf(v), { signed, ...bare } = read
  // given on with its signature only while it is, to the letter, what was signed
  // nobody stands for the grades of a file that no house signed and that did not come from the site with its receipt:
  // anybody may have written them, so they stay behind. Its genes are taken as before
  if (!key && !from) { delete bare.tests; delete bare.benchmarks }
  const genome: Genome = signed && canonical(read) === canonical(v) ? read : bare
  if (idsIn(keeperData).length >= MAX_KEPT) throw new Invalid(`${MAX_KEPT} .genome files are kept already; remove one first`)
  mkdirSync(dirOf(keeperData), { recursive: true, mode: 0o750 })
  const id = randomBytes(6).toString('hex')
  const kept: Kept = { at, genome, ...(key ? { key } : {}), ...(from ? { from } : {}), ...(grown ? { grown } : {}), ...(wrote !== undefined ? { wrote } : {}), ...(strange ? { strange } : {}) }
  write(fileOf(keeperData, id), kept)
  return shown(id, kept, signerIn(keeperData, all(keeperData)))
}
const all = (keeperData: string): [id: string, k: Kept][] => idsIn(keeperData).flatMap((id): [string, Kept][] => {
  try { return [[id, read(keeperData, id)]] } catch (err) { console.error(`genome ${id} could not be read:`, (err as Error).message); return [] }
})
const nameIn = (k: Kept) => k.genome.by?.normalize('NFKC').toLowerCase()
function signerIn(keeperData: string, l: [string, Kept][]): (id: string, k: Kept) => Signer | null {
  let own: string | null = null
  try { own = ownKey(keeperData) } catch (err) { console.error('the key of this house could not be read:', (err as Error).message) }
  return (id, k) => {
    if (!k.key) return null
    const before = l.filter(([n, x]) => n !== id && (x.at < k.at || (x.at === k.at && n < id)))
    const is = k.key === own ? 'here' : before.some(([, x]) => x.key === k.key) ? 'before' : nameIn(k) && before.some(([, x]) => nameIn(x) === nameIn(k)) ? 'other' : 'new'
    return { key: keyWords(k.key), is }
  }
}
const shown = (id: string, k: Kept, signer: ReturnType<typeof signerIn>): Shown => ({ id, at: k.at, ...cardOf(k.genome), signer: signer(id, k), odd: oddOf(k.genome).length, ...(k.from ? { from: k.from } : {}), ...(k.grown ? { grown: k.grown } : {}), ...(k.wrote !== undefined ? { wrote: k.wrote } : {}), ...(k.genome.files?.length ? { files: k.genome.files.length } : {}), mark: draftMark(k.genome) })
export function listGenomes(keeperData: string): Shown[] {
  const l = all(keeperData), signer = signerIn(keeperData, l)
  return l.map(([id, k]) => shown(id, k, signer)).sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1))
}
/** Whether it was made here, by a practice or by an agent that wrote it, and so may be given away as this house's own. What
 *  another house signed is not, whoever here had it among its files. */
export function isOurs(keeperData: string, id: string): boolean {
  const k = read(keeperData, id)
  return !k.from && (k.grown !== undefined || (k.wrote !== undefined && (!k.key || k.key === ownKey(keeperData))))
}
export function getGenome(keeperData: string, id: unknown): Genome {
  if (typeof id !== 'string' || !ID.test(id) || !existsSync(fileOf(keeperData, id))) throw new Refused(404, 'no such genome')
  return read(keeperData, id).genome
}
/** Who signed it, and what in it should be looked at twice. */
export function checkGenome(keeperData: string, id: string): Pick<Checked, 'signer' | 'odd'> {
  const l = all(keeperData), k = read(keeperData, id)
  return { signer: signerIn(keeperData, l)(id, k), odd: oddOf(k.genome) }
}
/** Writes down whose those are that came from the site before it said so. Who is written down already stays. */
export function learnAccount(keeperData: string, v: unknown): void {
  let of: Origin
  try { of = parseOrigin({ ...(v as object), version: 1 }) } catch (err) { throw new Invalid((err as Error).message) }
  for (const [id, k] of all(keeperData)) if (k.from && !k.from.account && sameAgent(k.from, of)) write(fileOf(keeperData, id), { ...k, from: { ...k.from, account: of.account } })
}
export function removeGenome(keeperData: string, id: unknown): void {
  getGenome(keeperData, id)
  rmSync(fileOf(keeperData, id as string))
  sweepBlobs(keeperData, new Set(all(keeperData).flatMap(([, k]) => (k.genome.files ?? []).map((f) => f.sha256))))
}
/** Whether a list that lies here names this file: `ours`, one that was made in this house. */
export function names(keeperData: string, sha: unknown, ours = false): BroughtFile | null {
  for (const [id, k] of all(keeperData)) { const f = k.genome.files?.find((x) => x.sha256 === sha); if (f && !(ours && (k.strange || !isOurs(keeperData, id)))) return f }
  return null
}
/** What the version of the same agent that came before this one brought, where it lies here. */
export function filesBefore(keeperData: string, id: string): { version: number; files: BroughtFile[] } | null {
  const { from } = read(keeperData, id)
  if (!from) return null
  const k = all(keeperData).flatMap(([, x]) => (x.from && sameAgent(x.from, from) && x.from.version < from.version ? [x] : [])).sort((a, b) => b.from!.version - a.from!.version)[0]
  return k ? { version: k.from!.version, files: k.genome.files ?? [] } : null
}
/** The files that one brings along, and which agents here may still have those that do not lie here yet. */
export function broughtBy(keeperData: string, id: unknown): { files: BroughtFile[]; /** null: they were made in this house */ stranger: string | null; writers: number[] } {
  const files = getGenome(keeperData, id).files ?? [], mine = read(keeperData, id as string), want = new Set(files.map((f) => f.sha256))
  const writers = [mine, ...all(keeperData).map(([, k]) => k).filter((k) => k.genome.files?.some((f) => want.has(f.sha256)))].flatMap((k) => (k.wrote !== undefined ? [k.wrote] : []))
  return { files, stranger: mine.from ? `@${mine.from.maker}/${mine.from.agent}` : mine.strange ?? (isOurs(keeperData, id as string) ? null : 'somebody else'), writers: [...new Set(writers)] }
}

// ---- who was born with what
/** Where the genes of a creature came from. A genome that was brought has no creature. */
export type Parent = { creature: number | null; lifeId: number | null; name: string | null; /** the version it was read from; null: as it was then */ version: string | null; /** what of it went along, where more than one gave */ gave?: Gene[]; /** beside its life only: marks of what it had of that */ had?: string[] }
/** Beside its life, on the keeper's side, as the creature is not told: by these marks a memory it was born with is found. */
type Given = { made: number; parents: Parent[]; marks: [id: number, mark: string, /** when it was made, where that was not at `made` */ made?: number][] }
/** later: what was mixed into it while it lived. */
export type BornWith = { lifeId: number; later?: Given[] } & Given
const bornFile = (keeperData: string) => join(keeperData, 'born-with.json')
export const writeBorn = (keeperData: string, b: BornWith): void => write(bornFile(keeperData), b)
export const dropBorn = (keeperData: string): void => rmSync(bornFile(keeperData), { force: true })
export function readBorn(keeperData: string): BornWith | null {
  return existsSync(bornFile(keeperData)) ? JSON.parse(readFileSync(bornFile(keeperData), 'utf8')) as BornWith : null
}

/** The name in the file that this life was woken from; null for one that came from no file, or from several. */
export function draftName(keeperData: string, life: number): string | null {
  try { const b = readBorn(keeperData), p = b?.lifeId === life && b.parents.length === 1 ? b.parents[0]! : null; return p?.creature === null ? p.name : null } catch { return null }
}

/** A memory that was deleted for good, by the marks of its wordings: whose it was, and which creatures were not looked at yet. */
export type OwedKin = { marks: string[]; /** the same for what was recorded */ words?: Words[]; creature: number; lifeId: number | null; left: number[] }
const owedFile = (keeperData: string) => join(dirOf(keeperData), 'owed.json')
export function readOwed(keeperData: string): OwedKin[] {
  return existsSync(owedFile(keeperData)) ? JSON.parse(readFileSync(owedFile(keeperData), 'utf8')) as OwedKin[] : []
}
export function writeOwed(keeperData: string, l: OwedKin[]): void {
  if (l.length) { mkdirSync(dirOf(keeperData), { recursive: true, mode: 0o750 }); write(owedFile(keeperData), l) } else rmSync(owedFile(keeperData), { force: true })
}
/** Takes it out of the files that were brought. */
export function forgetInGenomes(keeperData: string, marks: ReadonlySet<string>): void {
  for (const id of idsIn(keeperData)) {
    const k = read(keeperData, id), g = without(k.genome, marks)
    if (g) write(fileOf(keeperData, id), { ...k, genome: g })
  }
}
/** Whom each thing came from: whose they were, and for a thing which of these. Nothing when it was born from nobody. */
export function originsOf(b: BornWith | null): { sources: Parent[]; ofNode(id: number, made: number): number[]; ofText(mark: string): number[] } | null {
  const given = b ? [b, ...(b.later ?? [])] : [], sources = given.flatMap((g) => g.parents)
  if (!sources.length) return null
  const starts = given.map((_, i) => given.slice(0, i).reduce((n, g) => n + g.parents.length, 0))
  return {
    sources,
    ofNode(id, made) {
      return given.flatMap((g, i) => {
        const marks = g.marks.filter(([n, , at]) => n === id && (at ?? g.made) === made).map(([, m]) => m)
        return marks.length ? g.parents.flatMap((p, k) => ((p.had ? marks.some((m) => p.had!.includes(m)) : g.parents.length === 1) ? [starts[i]! + k] : [])) : []
      })
    },
    // how it speaks and what it says of itself have no number: only what it was born with is known
    ofText: (mark) => b!.parents.flatMap((p, k) => (p.had?.includes(mark) ? [k] : [])),
  }
}

/** The memories of one that it was born with, or got in a mix (`later`), and that came from there: from this creature, or from a file, which does not say
 *  whose it was. */
export function bornFrom(b: BornWith, o: OwedKin): { id: number; made: number; later: boolean }[] {
  const marks = new Set(o.marks)
  return [b, ...(b.later ?? [])].flatMap((g) => (g.parents.some((p) => p.creature === null || (p.creature === o.creature && p.lifeId === o.lifeId))
    ? [...new Map(g.marks.filter(([, m]) => marks.has(m)).map(([id, , made]) => [id, made ?? g.made]))].map(([id, made]) => ({ id, made, later: g !== b })) : []))
}
