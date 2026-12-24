import type { Parent } from './genomes.ts'
import type { LifeEntry } from './lives.ts'

/** The colours of a creature. One that has none written down has the colour of its number, by the same rule as the pages
 *  (public/new/lib/creature.js). A child takes after whoever gave it its look, one or both, and that is written down at its birth. */
export const COLOURS = ['#FF9ECF', '#E3B878', '#A9B8FF', '#B7D36A', '#7FD0C2', '#F2A07B', '#C4A8FF', '#8FC7E8', '#E5D36B', '#E58FA8', '#9BD69B', '#D6AE9A'] as const

export const isColours = (v: unknown): v is string[] => Array.isArray(v) && (v.length === 1 || v.length === 2) && v.every((c) => typeof c === 'string' && /^#[0-9A-F]{6}$/.test(c))
const ofNumber = (creature: number, lifeId: number) => COLOURS[(((creature + lifeId - 2) % COLOURS.length) + COLOURS.length) % COLOURS.length]!

/** What a child of these gets: the first colour of each, or of the only one. Nothing when nobody here gave it its look. */
export function coloursFrom(parents: Parent[], lifeOf: (creature: number, lifeId: number) => LifeEntry | undefined): string[] | undefined {
  const of = parents.flatMap((p) => (p.creature === null || p.lifeId === null ? [] : [lifeOf(p.creature, p.lifeId)?.colours ?? [ofNumber(p.creature, p.lifeId)]]))
  const first = of[0]?.[0]
  if (first === undefined) return undefined
  // two of one colour: the other colour of the second one is still seen on the child
  const second = of.slice(1).flat().find((c) => c !== first)
  return second === undefined ? [first] : [first, second]
}
