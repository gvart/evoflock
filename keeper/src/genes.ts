import { createHash } from 'node:crypto'
import { parseBrought, type BroughtFile } from './brought.ts'
import { bodyFrom, type Body } from './evolve.ts'
import { COMMON, NameGuard } from './masks.ts'
import { Invalid } from './settings.ts'

/** What a creature is made of, read from its mind: eight genes. They can go along in a file, `.genome`, or into a new
 *  creature. What must not go along (passwords, folders, names of others) is found here. Only plain functions: who reads the
 *  brain is brain-as.ts, where files lie is genomes.ts. */

export const GENES = ['look', 'nature', 'voice', 'self', 'beliefs', 'skills', 'dreams', 'memories'] as const
export type Gene = (typeof GENES)[number]
export const TRAITS = ['curious', 'careful', 'playful', 'talkative', 'restless'] as const
export type Nature = Record<(typeof TRAITS)[number], number>
/** The nature of one that has none written down, as in the engine's genes.ts. */
export const FIRST_NATURE: Nature = { curious: 80, careful: 50, playful: 50, talkative: 50, restless: 80 }
/** What goes into a file when nobody chooses: memories and dreams can hold things about a person. */
export const GIVEN: Gene[] = ['look', 'nature', 'voice', 'self', 'beliefs', 'skills']
/** What goes into a new creature when nobody chooses. */
export const BORN_WITH: Gene[] = [...GIVEN, 'dreams']

export type Kind = 'episode' | 'belief' | 'preference' | 'project' | 'skill' | 'question' | 'self' | 'person'
export const KINDS: Record<Kind, Gene> = { preference: 'nature', belief: 'beliefs', skill: 'skills', question: 'dreams', episode: 'memories', project: 'memories', self: 'memories', person: 'memories' }
type Node = { id: number; made: number; kind: Kind; text: string; strength: number; valence: number }
type Goal = { id: number; made: number; text: string; reason: string }
/** A mind as it was read: every text is the creature's own, so none of it is trusted to be what it should be. */
export type RawMind = { name: string | null; self: string | null; nature: Nature; born: Nature | null; voice: string[]; nodes: Node[]; goals: Goal[] }

export type Stays = 'secret' | 'folder' | 'name'
export type GeneItem = { id?: number; made?: number; kind?: Kind | 'goal'; text: string; reason?: string; strength?: number; /** why it never goes along */ stays?: Stays; /** which of `sources` it came from; not there for what it came to by itself, and where nobody knows */ from?: number[] }
export type GeneView = { gene: Gene; items: GeneItem[]; /** the look is no text */ body?: Body; /** nothing is kept of it yet */ unknown?: true }
export type GenesView = { creature: string | null; nature: { now: Nature; /** where it began, when that is known */ born: Nature | null }; genes: GeneView[]; /** what goes along when nobody chooses */ given: Gene[]; /** whose genes it was born with, or got in a mix */ sources?: Source[] }
export type Source = { creature: number | null; life: number | null; name: string | null }
/** What came of a test of the app: points of 100, and within how many another try would come out. */
export type Tested = { id: string; name: string; points: number; give: number; at: number }
/** What came of a benchmark of the app, with all that it takes to weigh the number and to take it again: the seed its tasks were
 *  made from, how often they were taken, what it thought with, and how that model did alone. `right`: tasks right every time;
 *  `sometimes`: right at one time and wrong at another; `steady`: of 100 tasks, so many came out the same each time. */
export type Benched = { id: string; name: string; seed: string; times: number; right: number; sometimes: number; of: number; points: number; give: number; steady: number | null; /** the points of the model alone on the same tasks; null: not taken */ bare: number | null; /** against the model alone */ word: 'better' | 'worse' | 'about the same' | null; model: string; /** the genes and the model that took it: gradeMark in steady.ts */ mark?: string; at: number
  /** given by the site where agents are shared, when it chose the seed of this run: so nobody can take a benchmark many times and keep the best without it showing */ ticket?: string
  /** a fingerprint of the genes in this file (genesMark), set when whoever took the benchmark is still what the file holds. Without it the grade is of an earlier state, or of other genes */ genes?: string
  /** 2: the grade is what it adds to its model alone, with a range. Without it the grade is of the old method, which gave points that depend mostly on the model */ method?: 2
  /** the model that answered, by the id its provider gave: by it grades are grouped, and never compared across */ on?: { id: string; provider: string }
  /** points that it adds to that model alone on the same tasks, and from where to where that may lie. All three or none: none when the model did not take it alone */ adds?: number; low?: number; high?: number
  /** how the model was asked: with a key, with a plan (which adds a few lines of its own), or on this computer */ via?: 'key' | 'plan' | 'local'; /** the version of the app that ran it */ app?: string
  /** the benchmark came as a file, a pack: the checksum of that file, so that the same name with other tasks shows, and the field it is of. Without it the benchmark is one of the app */ pack?: string; category?: string
  /** work that no rule marks, compared blind with what the model alone made: who judged, in how many briefs the judge took its work, in how many the other, of how many. Never added to the points */ judged?: { by: 'person' | 'ai'; model?: string }; chosen?: number; against?: number; briefs?: number }

export type Item = { text: string; strength: number; valence: number; kind?: 'goal' | 'question' | 'episode' | 'project' | 'self'; reason?: string; /** in this house only: the marks of what a mix made it from */ of?: string[] }
export const FORMAT = 'evoflock-genome'
/** The app was called Wren up to 0.2.0: what was given away then can still be read. */
const OLD_FORMAT = 'wren-genome'
export type Genome = {
  format: typeof FORMAT; v: 1; name: string; /** when it was written */ made: number; /** how old the creature was */ day: number | null; generation: number
  genes: { look?: Body; nature?: Nature; likes?: Item[]; voice?: string[]; self?: string; beliefs?: Item[]; skills?: Item[]; dreams?: Item[]; memories?: Item[] }
  /** how it did in the tests of the app. Whoever wrote the file says so; only taking the tests again can check it */ tests?: Tested[]
  /** how it did in the benchmarks of the app. As with tests, whoever wrote the file says so; with the seed anybody can take the same tasks again */ benchmarks?: Benched[]
  /** whom it is by, as they call themselves */ by?: string
  /** what others may do with it: the short name of a licence as SPDX has it, in small letters */ licence?: string
  /** which of the files of this creature it is, counted by its maker */ edition?: number
  /** the checksum (SHA-256) of the file of the version before it on the site where agents are shared: so versions form a chain, and none can be put in between or in front */ prev?: string
  /** what it worked with where it is from */ needs?: Needs
  /** the files it brings along, each by its checksum: agent-files.ts */ files?: BroughtFile[]
  /** the key of the house it is from, and its signature: genome-sign.ts */ signed?: { key: string; sig: string }
}
/** The kinds of the connections it was given, never their names or accounts; what it thought with; and which of the two it could use there. */
export type Needs = { model?: { provider: string; id?: string }; connections?: string[]; may?: ('internet' | 'commands')[]; /** programs it works with on its computer, such as ffmpeg */ programs?: string[]; /** what whoever gives it work has to bring: a recording, an example to follow */ references?: string[]; /** GB of memory its work needs, when more than an agent gets by itself */ memory?: number; /** why it asks for the internet, in the words of whoever wrote it: only the person allows it */ internet?: string }
/** The part of a file that is said by whoever gives it away. */
export type Said = Pick<Genome, 'by' | 'licence' | 'edition'>
export type Card = Said & { tests?: Tested[]; benchmarks?: Benched[]; name: string; about: string | null; made: number; day: number | null; generation: number; genes: Partial<Record<Gene, number>> }

export const MAX_GENOME = 1024 * 1024 // bytes
export const MAX_LIST = 1000, MAX_SELF = 4000, MAX_VOICE = 4
export const MAX_TESTED = 20
export const MAX_BENCHED = 20
const MAX_TEXT = 2000, MAX_VOICE_LINE = 120, MAX_NAME = 80
export const LISTS = ['likes', 'beliefs', 'skills', 'dreams', 'memories'] as const

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
// what cannot be seen, or turns the text round, has no place in what a creature is told
const UNSEEN = /[\p{Cc}\u2028\u2029\u202a-\u202e\u2060-\u2069\ufeff\u{e0000}-\u{e007f}]/gu
/** A text as it goes along: what cannot be seen is out, and a long one is cut. */
export function clean(text: string, max = MAX_TEXT): string {
  const t = text.replace(/\r\n?/g, '\n').replace(UNSEEN, (c) => (c === '\n' ? c : c === '\t' ? ' ' : '')).trim()
  return t.length > max ? `${t.slice(0, max - 1).replace(/[\ud800-\udbff]$/, '')}…` : t
}
const line = (v: unknown, max: number): string => clean(typeof v === 'string' ? v : '', max * 4).replace(/\s+/g, ' ').slice(0, max).trim()
/** The same thing is always written the same way: the names in order, no spaces. */
export const canonical = (v: unknown): string => (Array.isArray(v) ? `[${v.map(canonical).join(',')}]` : isObj(v) ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}` : JSON.stringify(v))
/** A ticket of the site: what it says, a dot, and the site's signature under it. */
export const TICKET = /^[\w-]{1,210}\.[\w-]{86}$/
/** A fingerprint of the genes of a file: by it a grade names the genes it is of, so it cannot stand beside others. */
export const genesMark = (genes: Genome['genes']): string => createHash('sha256').update(canonical(JSON.parse(JSON.stringify(genes)))).digest('hex').slice(0, 16)
/** By this a text is found again after it went along, without keeping the text. */
export const markOf = (text: string): string => createHash('sha256').update(clean(text)).digest('hex').slice(0, 32)

function natureFrom(v: unknown): Nature | null {
  if (!isObj(v)) return null
  return Object.fromEntries(TRAITS.map((t) => { const x = v[t]; return [t, typeof x === 'number' && Number.isFinite(x) ? Math.round(Math.min(100, Math.max(0, x))) : FIRST_NATURE[t]] })) as Nature
}
export function parseNature(v: unknown): Partial<Nature> {
  if (!isObj(v) || Object.entries(v).some(([k, x]) => !(TRAITS as readonly string[]).includes(k) || typeof x !== 'number' || !(x >= 0 && x <= 100))) throw new Invalid(`nature must give numbers from 0 to 100 for some of: ${TRAITS.join(', ')}`)
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Math.round(x as number)]))
}
const LICENCE = /^[a-z0-9][a-z0-9.+-]{0,39}$/, KIND = /^[a-z0-9][a-z0-9_-]{0,39}$/, MAX_KINDS = 60
/** Reads whom a file is by, under which licence, and which one it is. What is there must be right. */
export function parseSaid(v: { by?: unknown; licence?: unknown; edition?: unknown }): Said {
  const by = line(v.by, MAX_NAME)
  if (v.by !== undefined && !by) throw new Invalid('by must be a name of 1 to 80 characters')
  if (v.licence !== undefined && !(typeof v.licence === 'string' && LICENCE.test(v.licence))) throw new Invalid('licence must be the short name of a licence, such as cc-by-4.0')
  if (v.edition !== undefined && !(Number.isSafeInteger(v.edition) && (v.edition as number) >= 1 && (v.edition as number) <= 1e6)) throw new Invalid('edition must be a whole number from 1')
  return { ...(by ? { by } : {}), ...(v.licence !== undefined ? { licence: v.licence as string } : {}), ...(v.edition !== undefined ? { edition: v.edition as number } : {}) }
}
function parseNeeds(v: unknown): Needs | null {
  if (!isObj(v)) return null
  const { model: m, connections: c, may, programs: pr, references: rf, memory, internet } = v, kind = (x: unknown): x is string => typeof x === 'string' && KIND.test(x)
  if (m !== undefined && !(isObj(m) && kind(m.provider) && (m.id === undefined || line(m.id, 100)))) return null
  if (c !== undefined && !(Array.isArray(c) && c.length <= MAX_KINDS && c.every(kind))) return null
  if (may !== undefined && !(Array.isArray(may) && may.length <= 2 && may.every((x) => x === 'internet' || x === 'commands'))) return null
  const lines = (l: unknown, max: number): string[] | null | undefined => (l === undefined ? undefined : Array.isArray(l) && l.length <= 20 && l.every((x) => typeof x === 'string' && x.length <= max) ? [...new Set(l.map((x) => line(x, max)).filter(Boolean))] : null)
  const programs = lines(pr, 60), references = lines(rf, 200)
  if (programs === null || references === null) return null
  if (memory !== undefined && !(typeof memory === 'number' && Number.isInteger(memory) && memory >= 1 && memory <= 64)) return null
  if (internet !== undefined && !(typeof internet === 'string' && internet.length <= 200)) return null
  const why = internet === undefined ? null : line(internet, 200)
  return { ...(isObj(m) ? { model: { provider: m.provider as string, ...(m.id !== undefined ? { id: line(m.id, 100) } : {}) } } : {}), ...(c !== undefined ? { connections: [...new Set(c as string[])] } : {}), ...(may !== undefined ? { may: [...new Set(may)] } : {}), ...(programs?.length ? { programs } : {}), ...(references?.length ? { references } : {}), ...(memory !== undefined ? { memory: memory as number } : {}), ...(why ? { internet: why } : {}) }
}
/** Reads which genes are meant. */
export function parseGenes(v: unknown): Gene[] {
  if (!Array.isArray(v) || v.length === 0 || !v.every((g) => (GENES as readonly unknown[]).includes(g))) throw new Invalid(`with must be a list of some of: ${GENES.join(', ')}`)
  return GENES.filter((g) => v.includes(g))
}
const json = (v: unknown): unknown => { try { return typeof v === 'string' ? JSON.parse(v) : null } catch { return null } }
const share = (v: unknown, lo: number, otherwise: number): number => (typeof v === 'number' && v >= lo && v <= 1 ? Math.round(v * 1000) / 1000 : otherwise)
const whole = (v: unknown): number => (Number.isSafeInteger(v) ? v as number : 0)

/** What was read from a brain, by whoever may read it, in the shape it should have. `hidden`: memories that are being deleted for good. */
export function mindFrom(raw: string, hidden: { id: number; made: number }[] = []): RawMind {
  const o = json(raw)
  if (!isObj(o)) throw new Invalid('its brain could not be read')
  const list = (v: unknown) => (Array.isArray(v) ? v.filter(isObj) : [])
  const nodes = list(o.nodes).flatMap((n): Node[] => {
    if (!Object.hasOwn(KINDS, String(n.kind)) || typeof n.text !== 'string' || !n.text.trim()) return []
    return [{ id: whole(n.id), made: whole(n.made), kind: n.kind as Kind, text: n.text, strength: share(n.strength, 0, 0.5), valence: share(n.valence, -1, 0) }]
  }).filter((n) => !hidden.some((h) => h.id === n.id && h.made === n.made))
  const voice = json(o.voice)
  return {
    name: line(o.name, 40) || null, self: typeof o.self === 'string' && o.self.trim() ? o.self : null,
    nature: natureFrom(json(o.nature)) ?? FIRST_NATURE, born: natureFrom(json(o.born)),
    voice: Array.isArray(voice) ? voice.map((x) => line(x, MAX_VOICE_LINE)).filter(Boolean).slice(0, MAX_VOICE) : [],
    nodes, goals: list(o.goals).flatMap((g): Goal[] => (typeof g.text === 'string' && g.text.trim() ? [{ id: whole(g.id), made: whole(g.made), text: g.text, reason: typeof g.reason === 'string' ? g.reason : '' }] : [])),
  }
}

/** What this house knows that nobody else should: names of its other creatures, and its accounts. */
export type Private = { names: string[]; accounts: { username: string; secret: string }[] }

const SECRETS = [
  /\b(pass(word|phrase|code|wd)?|pwd|passwort|kennwort|pin|secret|api[ _-]?key|access[ _-]?key|token|credentials?)\b[^.!?\n]{0,30}?(\bis\b|\bwas\b|\bist\b|[:=])/i,
  /(парол\p{L}*|ключ\p{L}*|секрет\p{L}*)[^.!?\n]{0,30}?[:=—-]/iu,
  /-----BEGIN/, /\b(sk|pk|rk|ghp|gho|ghs|github_pat|glpat|xox[abps]|AKIA|ASIA|AIza|hf)[-_]?[A-Za-z0-9_-]{12,}/, /\beyJ[\w-]{10,}\./,
  /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+/u, /\b[a-z][a-z0-9+.-]*:\/\/[^\s/@]+@/i,
]
// letters and digits mixed, longer than a word gets
const RANDOM = /(?<![\w/+=-])(?=[\w/+=-]*\d)(?=[\w/+=-]*[A-Za-z])[\w/+=-]{20,}/
const FOLDERS = [/(^|[\s"'`(\[<{=:,;„“«])(~|\.{1,2}|\$\w+)?\/[\p{L}\p{N}._@$-]/u, /(^|[^\p{L}\p{N}])[A-Za-z]:\\/u, /\\\\[\w.-]+\\/, /\bfile:/i, /[\p{L}\p{N}._-]+\/[\p{L}\p{N}._ -]+\/[\p{L}_-]/u,
  /\b(localhost|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}|100\.\d{1,3}(\.\d{1,3}){2}|[\w-]+\.(local|lan|internal))\b/i]
const URLS = /\bhttps?:\/\/[^\s)>\]"']+/gi
const NOT_NAMES = new Set(`a an i my me mine is in on at it if as of to by so we us no or do go he person people someone somebody nobody everyone maker human friend creature today yesterday sometimes always never maybe perhaps likes wants says said knows thinks`.split(' '))

/** Names of people that its memories of people hold: words with a capital letter that it never writes without one. */
function peopleIn(mind: RawMind): string[] {
  const small = new Set([...mind.nodes.map((n) => n.text), ...mind.goals.flatMap((g) => [g.text, g.reason]), mind.self ?? ''].flatMap((t) => t.match(/(?<![\p{L}\p{N}])\p{Ll}[\p{L}\p{M}]*/gu) ?? []))
  const found = mind.nodes.filter((n) => n.kind === 'person').flatMap((n) => n.text.match(/(?<![\p{L}\p{N}])\p{Lu}[\p{L}\p{M}]+/gu) ?? [])
  return [...new Set(found)].filter((w) => { const l = w.toLowerCase(); return !small.has(l) && !COMMON.has(l) && !NOT_NAMES.has(l) })
}

/** Tells why a text must stay here, or null. It is meant to say no too often rather than too seldom. */
export function guard(mind: RawMind, p: Private): (text: string) => Stays | null {
  const own = mind.name?.toLowerCase()
  const names = new NameGuard([...p.names, ...peopleIn(mind)].filter((n) => n.toLowerCase() !== own), [])
  const secrets = p.accounts.map((a) => a.secret).filter((s) => s.trim().length >= 4)
  const users = p.accounts.map((a) => a.username.toLowerCase()).filter((u) => u.length >= 4 && u !== own)
  return (raw) => {
    // as it is written, and as it goes along: neither may hide it
    for (const t of new Set([raw, clean(raw, raw.length + 1), raw.normalize('NFKC').replace(/\p{Cf}/gu, '')])) {
      const low = t.toLowerCase()
      if (secrets.some((s) => t.includes(s)) || users.some((u) => low.includes(u)) || SECRETS.some((r) => r.test(t)) || RANDOM.test(t.replace(URLS, ' '))) return 'secret'
      if (FOLDERS.some((r) => r.test(t.replace(URLS, (u) => (/^https?:\/\/(localhost|[\d.]+|[\w-]+\.(local|lan|internal))([:/]|$)/i.test(u) ? ' localhost ' : ' '))))) return 'folder'
      if (names.find(t) !== null) return 'name'
    }
    return null
  }
}

const strongest = <T extends { strength: number; id: number }>(l: T[]): T[] => l.sort((a, b) => b.strength - a.strength || a.id - b.id)
/** Its sentences, each with the space after it. */
export const sentences = (t: string): string[] => t.split(/(?<=[.!?…]["'”’)]?\s)|(?<=\n)/).filter((s) => s.trim())

/** The eight genes for a page: everything that is in them, and what of it never goes along. */
export function viewGenes(mind: RawMind, p: Private, look: Body | null = null): GenesView {
  const why = guard(mind, p)
  const mark = (i: GeneItem, ...texts: string[]): GeneItem => { const s = texts.map(why).find((x) => x !== null); return s ? { ...i, stays: s } : i }
  const nodes = (g: Gene) => strongest(mind.nodes.filter((n) => KINDS[n.kind] === g)).map((n) => {
    const i = { id: n.id, made: n.made, kind: n.kind, text: n.text, strength: n.strength }
    // whom it met is not its own to give
    return n.kind === 'person' ? { ...i, stays: 'name' as const } : mark(i, n.text)
  })
  const of = (gene: Gene): GeneView => {
    switch (gene) {
      case 'look': return look ? { gene, items: [], body: look } : { gene, items: [], unknown: true }
      case 'voice': return { gene, items: mind.voice.map((text) => mark({ text }, text)), ...(mind.voice.length ? {} : { unknown: true as const }) }
      case 'self': return { gene, items: sentences(mind.self ?? '').map((s) => mark({ text: s.trim() }, s)) }
      case 'dreams': return { gene, items: [...mind.goals.map((g) => mark({ id: g.id, made: g.made, kind: 'goal' as const, text: g.text, ...(g.reason ? { reason: g.reason } : {}) }, g.text, g.reason)), ...nodes('dreams')] }
      default: return { gene, items: nodes(gene) }
    }
  }
  return { creature: mind.name, nature: { now: mind.nature, born: mind.born }, genes: GENES.map(of), given: GIVEN }
}

// for what is written into the file after its genes: its tests, what it needs, its signature
const ROOM = 16 * 1024
const size = (g: Genome) => Buffer.byteLength(JSON.stringify(g))
/** Writes the genes that were chosen, without what must stay. */
export function makeGenome(mind: RawMind, p: Private, o: { with: Gene[]; name: string; made: number; day: number | null; generation: number; look?: Body | null }): Genome {
  const why = guard(mind, p), has = (g: Gene) => o.with.includes(g)
  const nodes = (kinds: Kind[]): Item[] => strongest(mind.nodes.filter((n) => kinds.includes(n.kind) && !why(n.text))).slice(0, MAX_LIST)
    .map((n) => ({ text: clean(n.text), strength: n.strength, valence: n.valence, ...(kinds.length > 1 || n.kind === 'question' ? { kind: n.kind as Item['kind'] } : {}) })).filter((n) => n.text)
  const genes: Genome['genes'] = {}
  if (has('look') && o.look) genes.look = o.look
  if (has('nature')) { genes.nature = mind.nature; genes.likes = nodes(['preference']) }
  if (has('voice')) genes.voice = mind.voice.filter((v) => !why(v))
  if (has('self') && mind.self) {
    const s = clean(sentences(mind.self).filter((x) => !why(x)).join(''), MAX_SELF)
    // cut in sentences, a secret can be in two of them
    if (s && !why(s) && !p.accounts.some((a) => a.secret.trim().length >= 4 && mind.self!.includes(a.secret))) genes.self = s
  }
  if (has('beliefs')) genes.beliefs = nodes(['belief'])
  if (has('skills')) genes.skills = nodes(['skill'])
  if (has('dreams')) genes.dreams = [...mind.goals.filter((g) => !why(g.text) && !why(g.reason)).map((g): Item => ({ kind: 'goal', text: clean(g.text), strength: 0.5, valence: 0, ...(g.reason.trim() ? { reason: clean(g.reason) } : {}) })), ...nodes(['question'])].slice(0, MAX_LIST)
  if (has('memories')) genes.memories = nodes(['episode', 'project', 'self'])
  const g: Genome = { format: FORMAT, v: 1, name: o.name, made: o.made, day: o.day, generation: o.generation, genes }
  // the weakest of the longest list go first
  while (size(g) > MAX_GENOME - ROOM) {
    const l = LISTS.map((k) => genes[k] ?? []).sort((a, b) => b.length - a.length)[0]!
    l.length -= Math.ceil(l.length / 10)
  }
  return g
}

/** Reads a file somebody brought. All of it is right, or it is refused: nobody should wonder what is missing. */
export function parseGenome(v: unknown): Genome {
  const no = (what: string) => new Invalid(`this is no whole .genome file: ${what}`)
  if (!isObj(v) || (v.format !== FORMAT && v.format !== OLD_FORMAT)) throw new Invalid('this is no .genome file')
  if (v.v !== 1) throw new Invalid('this .genome file is from a newer version of the app')
  if (Buffer.byteLength(JSON.stringify(v)) > MAX_GENOME) throw new Invalid('this .genome file is larger than 1 MB')
  const name = line(v.name, MAX_NAME)
  if (!name) throw no('it has no name')
  if (!isObj(v.genes)) throw no('it has no genes')
  const from = v.genes, genes: Genome['genes'] = {}
  if (from.look !== undefined) { const look = bodyFrom(from.look); if (!look) throw no('its look'); genes.look = look }
  if (from.nature !== undefined) { try { genes.nature = { ...FIRST_NATURE, ...parseNature(from.nature) } } catch { throw no('its nature') } }
  if (from.voice !== undefined) {
    if (!Array.isArray(from.voice) || from.voice.length > MAX_VOICE || !from.voice.every((x) => typeof x === 'string' && x.length <= MAX_VOICE_LINE)) throw no('its voice')
    genes.voice = from.voice.map((x) => line(x, MAX_VOICE_LINE)).filter(Boolean)
  }
  if (from.self !== undefined) {
    if (typeof from.self !== 'string' || from.self.length > MAX_SELF) throw no('who it is')
    if (clean(from.self, MAX_SELF)) genes.self = clean(from.self, MAX_SELF)
  }
  const kinds: Record<(typeof LISTS)[number], string[]> = { likes: [], beliefs: [], skills: [], dreams: ['goal', 'question'], memories: ['episode', 'project', 'self'] }
  for (const k of LISTS) if (from[k] !== undefined) {
    const l = from[k]
    if (!Array.isArray(l) || l.length > MAX_LIST) throw no(`${k} must be a list of up to ${MAX_LIST}`)
    genes[k] = l.map((x, i): Item => {
      if (!isObj(x) || typeof x.text !== 'string' || x.text.length > MAX_TEXT || !clean(x.text) || (kinds[k].length ? !kinds[k].includes(x.kind as string) : x.kind !== undefined) || (x.reason !== undefined && (typeof x.reason !== 'string' || x.reason.length > MAX_TEXT))) throw no(`${k}, number ${i + 1}`)
      return { text: clean(x.text), strength: share(x.strength, 0, 0.5), valence: share(x.valence, -1, 0), ...(x.kind !== undefined ? { kind: x.kind as Item['kind'] } : {}), ...(k === 'dreams' && x.reason ? { reason: clean(x.reason as string) } : {}) }
    })
  }
  let files: BroughtFile[] | undefined
  if (v.files !== undefined) { try { files = parseBrought(v.files, clean) } catch (err) { throw no((err as Error).message) } }
  let tests: Tested[] | undefined
  if (v.tests !== undefined) {
    if (!Array.isArray(v.tests) || v.tests.length > MAX_TESTED) throw no('its tests')
    tests = v.tests.map((t: unknown): Tested => {
      const whole = (x: unknown, hi: number): x is number => Number.isSafeInteger(x) && (x as number) >= 0 && (x as number) <= hi
      if (!isObj(t) || typeof t.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(t.id) || !line(t.name, MAX_NAME) || !whole(t.points, 100) || !whole(t.give, 100) || !whole(t.at, 8.64e15)) throw no('its tests')
      return { id: t.id, name: line(t.name, MAX_NAME), points: t.points, give: t.give, at: t.at }
    })
  }
  /** What the newer method says besides. What is there must be right; a file of an older app has none of it. */
  /** All four or none: who judged, and counts that fit together. */
  const briefsFit = (b: Record<string, unknown>): boolean => {
    const n = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0 && (x as number) <= 60
    if (b.judged === undefined && b.chosen === undefined && b.against === undefined && b.briefs === undefined) return true
    return isObj(b.judged) && (b.judged.by === 'person' ? b.judged.model === undefined : b.judged.by === 'ai' && !!line(b.judged.model, MAX_NAME)) && n(b.chosen) && n(b.against) && n(b.briefs) && b.briefs >= 1 && b.chosen + b.against <= b.briefs
  }
  const fair = (b: Record<string, unknown>): Partial<Benched> => {
    const pts = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= -100 && (x as number) <= 100, some = [b.adds, b.low, b.high].filter((x) => x !== undefined).length
    if (!(b.method === undefined || b.method === 2) || !(some === 0 || (pts(b.adds) && pts(b.low) && pts(b.high) && b.low <= b.adds && b.adds <= b.high))
      || !(b.on === undefined || (isObj(b.on) && line(b.on.id, MAX_NAME) && line(b.on.provider, MAX_NAME))) || !(b.pack === undefined || (typeof b.pack === 'string' && /^[0-9a-f]{16}$/.test(b.pack))) || !(b.category === undefined || (b.pack !== undefined && typeof b.category === 'string' && /^[a-z]{2,20}$/.test(b.category))) || !briefsFit(b) || !(b.via === undefined || b.via === 'key' || b.via === 'plan' || b.via === 'local') || !(b.app === undefined || (typeof b.app === 'string' && /^[0-9A-Za-z.+-]{1,20}$/.test(b.app)))) throw no('its benchmarks')
    return { ...(b.method === 2 ? { method: 2 as const } : {}), ...(isObj(b.on) ? { on: { id: line(b.on.id, MAX_NAME), provider: line(b.on.provider, MAX_NAME) } } : {}), ...(some ? { adds: b.adds as number, low: b.low as number, high: b.high as number } : {}), ...(b.via ? { via: b.via as Benched['via'] } : {}), ...(typeof b.app === 'string' ? { app: b.app } : {}), ...(typeof b.pack === 'string' ? { pack: b.pack, ...(typeof b.category === 'string' ? { category: b.category } : {}) } : {}), ...(isObj(b.judged) ? { judged: b.judged.by === 'ai' ? { by: 'ai' as const, model: line(b.judged.model, MAX_NAME) } : { by: 'person' as const }, chosen: b.chosen as number, against: b.against as number, briefs: b.briefs as number } : {}) }
  }
  let benchmarks: Benched[] | undefined
  if (v.benchmarks !== undefined) {
    if (!Array.isArray(v.benchmarks) || v.benchmarks.length > MAX_BENCHED) throw no('its benchmarks')
    benchmarks = v.benchmarks.map((b: unknown): Benched => {
      const whole = (x: unknown, lo: number, hi: number): x is number => Number.isSafeInteger(x) && (x as number) >= lo && (x as number) <= hi, WORDS = ['better', 'worse', 'about the same', null]
      if (!isObj(b) || typeof b.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(b.id) || !line(b.name, MAX_NAME) || typeof b.seed !== 'string' || !/^[0-9a-f]{8}$/.test(b.seed) || !whole(b.times, 1, 5) || !whole(b.of, 1, 1000) || !whole(b.right, 0, b.of) || !whole(b.sometimes, 0, b.of - b.right)
        || !whole(b.points, 0, 100) || !whole(b.give, 0, 100) || !(b.steady === null || whole(b.steady, 0, 100)) || !(b.bare === null || whole(b.bare, 0, 100)) || !WORDS.includes(b.word as string | null) || !line(b.model, MAX_NAME) || !whole(b.at, 0, 8.64e15) || !(b.genes === undefined || (typeof b.genes === 'string' && /^[0-9a-f]{16}$/.test(b.genes))) || !(b.ticket === undefined || (typeof b.ticket === 'string' && TICKET.test(b.ticket)))) throw no('its benchmarks')
      return { id: b.id, name: line(b.name, MAX_NAME), seed: b.seed, times: b.times, right: b.right, sometimes: b.sometimes, of: b.of, points: b.points, give: b.give, steady: b.steady, bare: b.bare, word: b.word as Benched['word'], model: line(b.model, MAX_NAME), ...(typeof b.mark === 'string' && /^[0-9a-f]{4}-[0-9a-f]{4}$/.test(b.mark) ? { mark: b.mark } : {}), at: b.at, ...(b.genes === undefined ? {} : { genes: b.genes as string }), ...(b.ticket === undefined ? {} : { ticket: b.ticket as string }), ...fair(b) }
    })
  }
  let said: Said
  try { said = parseSaid(v) } catch (err) { throw no((err as Error).message) }
  if (v.prev !== undefined && !(typeof v.prev === 'string' && /^[0-9a-f]{64}$/.test(v.prev))) throw no('the version it follows')
  const needs = v.needs === undefined ? undefined : parseNeeds(v.needs)
  if (needs === null) throw no('what it needs')
  const s = v.signed
  if (s !== undefined && !(isObj(s) && typeof s.key === 'string' && /^[\w-]{43}$/.test(s.key) && typeof s.sig === 'string' && /^[\w-]{86}$/.test(s.sig))) throw no('its signature')
  const num = (x: unknown, lo: number, hi: number) => (Number.isSafeInteger(x) && (x as number) >= lo && (x as number) <= hi ? x as number : null)
  return { format: FORMAT, v: 1, name, made: num(v.made, 0, 8.64e15) ?? 0, day: num(v.day, 1, 1e6), generation: num(v.generation, 1, 1e6) ?? 1, genes, ...(tests?.length ? { tests } : {}), ...(benchmarks?.length ? { benchmarks } : {}), ...said, ...(v.prev !== undefined ? { prev: v.prev as string } : {}), ...(needs ? { needs } : {}), ...(files?.length ? { files } : {}), ...(isObj(s) ? { signed: { key: s.key as string, sig: s.sig as string } } : {}) }
}

export function cardOf(g: Genome): Card {
  const { genes } = g, count = (n: number | undefined) => n ?? 0
  const about = genes.self ? sentences(genes.self)[0]!.trim() : null
  const all: Record<Gene, number> = { look: genes.look ? 1 : 0, nature: genes.nature ? 1 + count(genes.likes?.length) : 0, voice: count(genes.voice?.length), self: genes.self ? 1 : 0, beliefs: count(genes.beliefs?.length), skills: count(genes.skills?.length), dreams: count(genes.dreams?.length), memories: count(genes.memories?.length) }
  return { name: g.name, about: about && about.length > 160 ? `${about.slice(0, 159)}…` : about, made: g.made, day: g.day, generation: g.generation, ...(g.tests ? { tests: g.tests } : {}), ...(g.benchmarks ? { benchmarks: g.benchmarks } : {}), ...(g.by ? { by: g.by } : {}), ...(g.licence ? { licence: g.licence } : {}), ...(g.edition ? { edition: g.edition } : {}), genes: Object.fromEntries(Object.entries(all).filter(([, n]) => n > 0)) }
}
/** Leaves out the memories with these marks; null when it had none of them. */
export function without(g: Genome, marks: ReadonlySet<string>): Genome | null {
  let had = false
  const genes = { ...g.genes }
  for (const k of LISTS) if (genes[k]) { const l = genes[k]!.filter((i) => i.kind === 'goal' || !marks.has(markOf(i.text))); had ||= l.length < genes[k]!.length; genes[k] = l }
  // it is not what was signed any more
  const { signed: _, ...rest } = g
  return had ? { ...rest, genes } : null
}

/** Only the genes that were chosen. */
export function only(g: Genome, chosen: Gene[]): Genome['genes'] {
  const { nature, likes, ...rest } = g.genes
  return { ...(chosen.includes('nature') ? { ...(nature ? { nature } : {}), ...(likes ? { likes } : {}) } : {}), ...Object.fromEntries(Object.entries(rest).filter(([k]) => chosen.includes(k as Gene))) }
}

/** Marks of every text in it that can be told apart: what a mix made of two has the marks of both. */
export const marksIn = (g: Genome['genes']): string[] => [...new Set([...LISTS.flatMap((k) => (g[k] ?? []).flatMap((i) => [markOf(i.text), ...(i.of ?? [])])), ...(g.voice ?? []).map(markOf), ...sentences(g.self ?? '').map(markOf)])]
/** What of the genes of one is in those of its child, by marks. */
export function hadOf(of: Genome['genes'], child: Genome['genes']): string[] { const all = new Set(marksIn(of)); return marksIn(child).filter((m) => all.has(m)) }

/** By which marks these are found again, when the first gets the number `first`: by their words, and by the words of what a mix made them from. */
export const marksOf = (l: Item[], first: number): [id: number, mark: string][] => l.flatMap((n, i) => [...new Set([markOf(n.text), ...(n.of ?? [])])].map((m): [number, string] => [first + i, m]))

/** What the engine reads before the first wake (genes.json, engine/src/genes.ts), and by which marks its memories are found
 *  again: the first has number 1, and all were made at `made`. */
export function seedOf(genes: Genome['genes'], made: number, o: { name?: string; about?: string; nature?: Partial<Nature> } = {}): { file: Record<string, unknown>; marks: [id: number, mark: string][] } {
  const node = (kind: string) => (i: Item) => ({ kind: i.kind ?? kind, text: i.text, strength: i.strength, valence: i.valence })
  const dreams = genes.dreams ?? []
  const all: [string, Item[]][] = [['preference', genes.likes ?? []], ['belief', genes.beliefs ?? []], ['skill', genes.skills ?? []], ['question', dreams.filter((d) => d.kind !== 'goal')], ['episode', genes.memories ?? []]]
  const nodes = all.flatMap(([kind, l]) => l.map(node(kind)))
  const self = [o.about, genes.self].filter(Boolean).join('\n')
  const nature = genes.nature || o.nature ? { ...FIRST_NATURE, ...genes.nature, ...o.nature } : null
  return {
    file: { v: 1, made, ...(o.name ? { name: o.name } : {}), ...(nature ? { nature } : {}), ...(genes.voice?.length ? { voice: genes.voice } : {}), ...(self ? { self } : {}), nodes, goals: dreams.filter((d) => d.kind === 'goal').map((d) => ({ text: d.text, reason: d.reason ?? '' })) },
    marks: marksOf(all.flatMap(([, l]) => l), 1),
  }
}
