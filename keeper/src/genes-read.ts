import { closeSync, constants, existsSync, lstatSync, openSync } from 'node:fs'
import { join } from 'node:path'
import { parseAccounts } from './accounts.ts'
import { bodyNow } from './evolution.ts'
import { bodyFrom, type Body } from './evolve.ts'
import { brainState, readGenes } from './brain-as.ts'
import { readAs, type Owner } from './creature-fs.ts'
import { makeGenome, markOf, mindFrom, parseGenes, parseSaid, viewGenes, GIVEN, type Gene, type GenesView, type Genome, type Private, type RawMind, type Said } from './genes.ts'
import { originsOf, readBorn } from './genomes.ts'
import type { HelperEnv } from './helper.ts'
import { readLives, type LifeEntry } from './lives.ts'
import { Refused } from './minds.ts'
import { Invalid } from './settings.ts'
import { readIndex } from './version-list.ts'

/** Which mind is meant: as it is now, one of its versions, or one of its lives that is over. */
export type Which = { version?: string; life?: number }
export type GenesCommand = ({ do: 'genes-get' } & Which) | ({ do: 'genes-give'; name?: string; with?: Gene[] } & Said & Which)

export function parseWhich(o: Record<string, unknown>): Which {
  if (o.version !== undefined && typeof o.version !== 'string') throw new Invalid('version must be a version')
  if (o.life !== undefined && !Number.isSafeInteger(o.life)) throw new Invalid('life must be the number of a life')
  if (o.version !== undefined && o.life !== undefined) throw new Invalid('give a version or a life, not both')
  return { ...(o.version !== undefined && o.version !== 'now' ? { version: o.version as string } : {}), ...(o.life !== undefined ? { life: o.life as number } : {}) }
}
export const genomeName = (v: unknown): string => {
  const name = typeof v === 'string' ? v.trim() : ''
  if (!name || name.length > 80 || /[\p{Cc}\u2028\u2029]/u.test(name)) throw new Invalid('name must be text of 1 to 80 characters, on one line')
  return name
}
/** Reads a command about genes; null when it is about something else. */
export function parseGenesCommand(o: Record<string, unknown>): GenesCommand | null {
  if (o.do !== 'genes-get' && o.do !== 'genes-give') return null
  const allowed = ['do', 'version', 'life', ...(o.do === 'genes-give' ? ['name', 'with', 'by', 'licence', 'edition'] : [])], extra = Object.keys(o).filter((k) => !allowed.includes(k))
  if (extra.length) throw new Invalid(`unexpected fields: ${extra.join(', ')}`)
  const which = parseWhich(o)
  if (o.do === 'genes-get') return { do: o.do, ...which }
  return { do: o.do, ...which, ...(o.name !== undefined ? { name: genomeName(o.name) } : {}), ...(o.with !== undefined ? { with: parseGenes(o.with) } : {}), ...parseSaid(o) }
}

export type Read = { mind: RawMind; /** its body; null before it grew one */ look: Body | null; /** whose life it was; null where lives are not kept */ life: LifeEntry | null; /** how it was then */ at: number }
/** Reads a mind as the creature it is of, without the memories that are being deleted for good. */
export async function readMind(env: HelperEnv, owner: Owner, w: Which): Promise<Read> {
  const brain = join(env.dataDir, 'brain.db')
  const lives = env.life ? readLives(env.life.keeperData) : []
  const from = async (file: string, hidden: { id: number; made: number }[]) => {
    const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW)
    try { return mindFrom(await readGenes(owner, brain, fd), hidden) } finally { closeSync(fd) }
  }
  if (w.life !== undefined) {
    const life = lives.find((l) => l.lifeId === w.life)
    if (!life) throw new Refused(404, 'no such life')
    if (life.diedAt !== null) {
      const file = life.archivePath ? join(life.archivePath, 'brain.db') : ''
      if (life.lost || !file || !lstatSync(file, { throwIfNoEntry: false })?.isFile()) throw new Refused(409, 'the memories of this life were not kept')
      return { mind: await from(file, []), look: bodyFrom(bodyNow(join(life.archivePath!, 'backups'))?.body), life, at: life.diedAt }
    }
  }
  const life = lives.find((l) => l.diedAt === null) ?? null
  if ((env.life && lives.length > 0 && !life) || brainState(brain) === 'missing') throw new Refused(409, 'nobody lives here')
  const ix = readIndex(env.backupDir)
  if (w.version === undefined) return { mind: mindFrom(await readGenes(owner, brain), ix.forgotten), look: bodyFrom(bodyNow(env.backupDir)?.body), life, at: env.clock() }
  const e = Object.hasOwn(ix.versions, w.version) ? ix.versions[w.version]! : null
  if (!e || e.gone !== undefined || !existsSync(join(env.backupDir, w.version))) throw new Refused(404, 'no such version')
  return { mind: await from(join(env.backupDir, w.version), ix.forgotten), look: bodyFrom(e.grown?.body), life, at: e.at }
}

/** What must stay in this house: the names of the others, and the accounts it was given or made. */
async function privateOf(env: HelperEnv, owner: Owner): Promise<Private> {
  let raw = ''
  // what is there and cannot be read may hold a password that is in its memories too: then nothing goes along
  try { raw = readAs(owner, env.creatureHome, join(env.creatureHome, 'accounts.json')) } catch (err) {
    if (!/ENOENT/.test((err as Error).message)) { console.error('its accounts could not be read:', (err as Error).message); throw new Refused(409, 'its accounts could not be read, so nobody can tell what must stay here') }
  }
  let names: string[]
  try { names = (await env.others?.()) ?? [] } catch (err) { console.error('the names of the others could not be read:', (err as Error).message); throw new Refused(503, 'the names of the other creatures could not be read, so nobody can tell what must stay here; try again in a minute') }
  return { names, accounts: parseAccounts(raw) }
}

export async function getGenes(env: HelperEnv, owner: Owner, w: Which): Promise<GenesView> {
  const { mind, look, life } = await readMind(env, owner, w), v = viewGenes(mind, await privateOf(env, owner), look)
  const born = life?.diedAt === null ? readBorn(env.life!.keeperData) : null, from = originsOf(born?.lifeId === life?.lifeId ? born : null)
  if (!from) return v
  const said = (g: Gene) => g === 'voice' || g === 'self'
  return {
    ...v, sources: from.sources.map((p) => ({ creature: p.creature, life: p.lifeId, name: p.name })),
    genes: v.genes.map((g) => ({ ...g, items: g.items.map((i) => {
      const l = said(g.gene) ? from.ofText(markOf(i.text)) : i.kind !== 'goal' && i.id !== undefined ? from.ofNode(i.id, i.made!) : from.ofText(markOf(i.text))
      return l.length ? { ...i, from: l } : i
    }) })),
  }
}
/** The file to give away. */
export async function giveGenes(env: HelperEnv, owner: Owner, c: Which & Said & { name?: string; with?: Gene[] }): Promise<Genome> {
  const { mind, look, life, at } = await readMind(env, owner, c)
  const name = c.name ?? mind.name ?? life?.name ?? 'Unnamed'
  const g = makeGenome(mind, await privateOf(env, owner), { with: c.with ?? GIVEN, name, made: env.clock(), day: life ? Math.max(1, Math.floor((at - life.bornAt) / 86_400_000) + 1) : null, generation: life?.generation ?? 1, look })
  return { ...g, ...parseSaid(c) }
}
/** The genes for a child in the same house. The same things stay behind: a child has its own accounts, and whom its parent
 *  knows is not told to it. */
export async function childGenes(env: HelperEnv, owner: Owner, w: Which, chosen: Gene[]): Promise<{ genes: Genome['genes']; life: LifeEntry | null; name: string | null }> {
  const { mind, look, life } = await readMind(env, owner, w)
  const g = makeGenome(mind, await privateOf(env, owner), { with: chosen, name: 'child', made: env.clock(), day: null, generation: 1, look })
  return { genes: g.genes, life, name: mind.name ?? life?.name ?? null }
}
