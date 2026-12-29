import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { kindOf } from './connection-kinds.ts'
import type { Needs } from './genes.ts'

/** What an agent has to have for its work, as the file said that it was woken from: kinds of connections, programs on
 *  its computer, and what whoever asks it has to bring along (a recording, an example to follow). Kept beside it, so that
 *  a plan can say what is missing before anything begins. It is words about the agent, and opens nothing. */
export type Wants = { connections?: string[]; programs?: string[]; references?: string[]; /** GB of memory */ memory?: number }
/** What of that is there: a connection of that kind that it may use. Programs and references cannot be looked up. */
export type Lack = { connections: { kind: string; name: string; has: boolean | null }[]; programs: string[]; references: string[]; /** it needs more memory than it may use now, in GB; `has` null: it lives on the computer itself, or nobody could say */ memory?: { needs: number; has: number | null } }

const file = (keeperData: string) => join(keeperData, 'wants.json')
export const wantsOf = (n: Needs | undefined): Wants | null => {
  const w: Wants = { ...(n?.connections?.length ? { connections: n.connections } : {}), ...(n?.programs?.length ? { programs: n.programs } : {}), ...(n?.references?.length ? { references: n.references } : {}), ...(n?.memory && n.memory > 2 ? { memory: n.memory } : {}) }
  return Object.keys(w).length ? w : null
}
/** What is kept of that for this life; null when its file named nothing. */
export function readWants(keeperData: string, lifeId: number | null | undefined): Wants | null {
  try {
    const t = JSON.parse(readFileSync(file(keeperData), 'utf8')) as Wants & { lifeId: number }
    if (!t || t.lifeId !== lifeId) return null
    const list = (v: unknown, max: number) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= max).slice(0, 20) : [])
    return wantsOf({ connections: list(t.connections, 60), programs: list(t.programs, 60), references: list(t.references, 200), ...(typeof t.memory === 'number' && Number.isInteger(t.memory) && t.memory >= 1 && t.memory <= 64 ? { memory: t.memory } : {}) })
  } catch { return null }
}
export function keepWants(keeperData: string, lifeId: number, w: Wants): void {
  const f = file(keeperData)
  writeFileSync(`${f}.tmp`, JSON.stringify({ lifeId, ...w }), { mode: 0o640 })
  renameSync(`${f}.tmp`, f)
}
/** `kinds`: the kinds of connections it may use now; null when nobody could say. */
export const lackOf = (w: Wants, kinds: ReadonlySet<string> | null, room: number | null = null): Lack => ({ ...(w.memory && (room === null || room < w.memory) ? { memory: { needs: w.memory, has: room } } : {}), connections: (w.connections ?? []).map((kind) => ({ kind, name: kindOf(kind)?.name ?? kind, has: kinds ? kinds.has(kind) : null })), programs: w.programs ?? [], references: w.references ?? [] })
/** In words, for an agent that plans: only what somebody has to see to. */
export const lackLines = (name: string, l: Lack): string[] => [
  ...l.connections.filter((c) => c.has === false).map((c) => `${name} needs a connection of the kind ${c.name} (${c.kind}), and has none: ask your person to connect it before the work begins`),
  ...(l.memory?.has ? [`${name} needs ${l.memory.needs} GB of memory for its work, and may use ${l.memory.has}: ask your person to give it more on its page before the work begins, or its program is ended`] : []),
  ...(l.programs.length ? [`${name} needs these programs on its computer: ${l.programs.join(', ')}`] : []),
  ...(l.references.length ? [`${name} needs from whoever gives it work: ${l.references.join('; ')}`] : []),
]
/** Who may use a connection of which kind, from the list of all connections. */
export function kindsBy(connections: { kind: string; usable: boolean; who: number[] }[]): Map<number, Set<string>> {
  const by = new Map<number, Set<string>>()
  for (const c of connections) if (c.usable) for (const id of c.who) by.set(id, (by.get(id) ?? new Set()).add(c.kind === 'githubapp' ? 'github' : c.kind))
  return by
}
