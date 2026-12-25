import type { Parent } from './genomes.ts'
import type { LifeEntry } from './lives.ts'

/** The colours of a creature. One that has none written down has the colour of its number, by the same rule as the pages
 *  (public/lib/creature.js). A child takes after whoever gave it its look, one or both, and that is written down at its birth. */
export const COLOURS = ['#FF9ECF', '#E3B878', '#A9B8FF', '#B7D36A', '#7FD0C2', '#F2A07B', '#C4A8FF', '#8FC7E8', '#E5D36B', '#E58FA8', '#9BD69B', '#D6AE9A'] as const

/** The patterns on a body. A creature is born with one and keeps it; 'plain' is none. The pages draw them (public/lib/creature.js). */
export const PATTERNS = ['spots', 'stripes', 'belly', 'freckles', 'dip', 'patch', 'cap', 'stars', 'plain'] as const
export type Pattern = typeof PATTERNS[number]
export const isPattern = (v: unknown): v is Pattern => (PATTERNS as readonly unknown[]).includes(v)
/** The pattern of one that has none written down: by its number, as its colour is, but in another order, so that the two don't go together. */
export const patternOfNumber = (creature: number, lifeId: number): Pattern => PATTERNS[stir(creature + lifeId - 1) % PATTERNS.length]!
const stir = (n: number): number => { let h = Math.imul(n ^ (n >>> 15), 2246822519); h = Math.imul(h ^ (h >>> 13), 3266489917); return (h ^ (h >>> 16)) >>> 0 }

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

/** The pattern a child of these gets: that of the first one who gave it its look, or of the next one when the first is plain.
 *  Nothing when nobody here gave it its look: then it has the pattern of its number. */
export function patternFrom(parents: Parent[], lifeOf: (creature: number, lifeId: number) => LifeEntry | undefined): Pattern | undefined {
  const of = parents.flatMap((p) => (p.creature === null || p.lifeId === null ? [] : [lifeOf(p.creature, p.lifeId)?.pattern ?? patternOfNumber(p.creature, p.lifeId)]))
  return of.find((x) => x !== 'plain') ?? of[0]
}
