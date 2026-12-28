import type { Body } from './evolve.ts'
import type { Gene } from './genes.ts'
import type { Parent } from './genomes.ts'
import type { LifeEntry } from './lives.ts'

/** The family tree: who came from whom, over all lives of this house, those that are over too. It is read from the records of
 *  the lives, so it says nothing that is not there, and no creature is told of it. */

export type Kin = { /** its place in this tree; null for a file that was brought, or one that is not here any more */ id: string | null; name: string | null; /** the version it was then */ version: string | null; /** what of it went along; null: not kept, as only one gave */ gave: Gene[] | null }
export type Person = {
  id: string; creature: number; life: number; name: string | null; born: number; died: number | null; generation: number; body: Body | null; /** the ones it got from its parents; null: that of its number */ colours: string[] | null; /** the one it got from its parents; null: that of its number */ pattern: string | null; /** when its person told it of its family */ told: number | null
  parents: Kin[]; /** what was mixed into it while it lived */ mixed: { at: number; with: Kin[] }[]
  /** who was born from it, and into whom it was mixed */ children: string[]; mixedInto: string[]
  /** the earlier life that this one goes on with, and the later one that goes on with this; null: none */ back: string | null; goesOn: string | null
  /** its life is over, and what it was is kept: it can be brought back */ kept: boolean
  /** it was, or is, here only for this work */ temp?: string; /** when what was kept of it was erased */ erased?: number
}
export type Family = { people: Person[] }

export function familyOf(lives: { creature: number; life: LifeEntry; body: Body | null }[]): Family {
  const idOf = (creature: number, life: number) => `${creature}-${life}`
  // a copy is nobody's child
  lives = lives.filter((l) => !l.life.copyOf)
  const there = new Map(lives.map((l) => [idOf(l.creature, l.life.lifeId), l.life]))
  const kin = (p: Parent): Kin => {
    const id = p.creature === null || p.lifeId === null ? null : idOf(p.creature, p.lifeId), now = id === null ? undefined : there.get(id)
    return { id: now ? id : null, name: now?.name ?? p.name, version: p.version, gave: p.gave ?? null }
  }
  const people = lives.map(({ creature, life, body }): Person => ({
    id: idOf(creature, life.lifeId), creature, life: life.lifeId, name: life.name, born: life.bornAt, died: life.diedAt, generation: life.generation ?? 1, body, colours: life.colours ?? null, pattern: life.pattern ?? null, told: life.toldFamily ?? null,
    parents: (life.parents ?? []).map(kin), mixed: (life.mixed ?? []).map((m) => ({ at: m.at, with: m.parents.map(kin) })), children: [], mixedInto: [],
    back: life.back ? idOf(life.back.creature, life.back.lifeId) : null, goesOn: null, kept: life.diedAt !== null && life.archivePath !== null && !life.lost,
    ...(life.temp ? { temp: life.temp.work } : {}), ...(life.erased === undefined ? {} : { erased: life.erased }),
  }))
  const by = new Map(people.map((p) => [p.id, p]))
  // two versions of one creature can be both parents, and one can be mixed in again
  const tell = (from: Kin[], to: string, k: 'children' | 'mixedInto') => { for (const id of new Set(from.map((x) => x.id))) if (id !== null && id !== to) { const l = by.get(id)![k]; if (!l.includes(to)) l.push(to) } }
  for (const p of people) { const was = p.back === null ? undefined : by.get(p.back); if (was) was.goesOn = p.id }
  people.sort((a, b) => a.born - b.born || a.creature - b.creature)
  for (const p of people) { tell(p.parents, p.id, 'children'); tell(p.mixed.flatMap((m) => m.with), p.id, 'mixedInto') }
  return { people }
}
