import { createHash, randomBytes } from 'node:crypto'
import { chmodSync, chownSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { guideNow, kindOf, type Kind, type May, type Values } from './connection-kinds.ts'
import type { Money } from './connection-uses.ts'
import { makeDir } from './models.ts'
import { keyFor, readSealed, writeSealed, type Place } from './seal.ts'

/** The connections, encrypted in one file, and the tokens creatures use them with (only what a token can be checked by).
 *  root:keeper-relay 0750 as the models have it: written by the helper, read by the relay at every call. */
export const CONNECTIONS_DIR = '/etc/creature-connections'
export type Connection = {
  id: string; name: string; kind: string; /** of a kind a person made: as it was then */ own?: Kind
  guide: string; values: Values; may: May
  given: { creature: number; life: number }[]
  /** in dollars: what the person says one use costs, and the most for a day. Counted by the relay */ money?: Money
  test?: { at: number; ok: boolean; say: string }
}
/** `free`: whom nobody needs to ask before they change something with a connection that may do so alone. Everybody else asks. */
export type Store = { v: 1; kinds: Kind[]; connections: Connection[]; free?: { creature: number; life: number }[] }

const at = (dir: string): Place => ({ file: join(dir, 'connections.sealed'), key: keyFor(dir, 'connections'), what: 'connections', relay: true })
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isConnection = (v: unknown): v is Connection => isObj(v) && ['id', 'name', 'kind', 'guide'].every((k) => typeof v[k] === 'string') && isObj(v.values) && (v.may === 'look' || v.may === 'alone')
  && Array.isArray(v.given) && v.given.every((g) => isObj(g) && typeof g.creature === 'number' && typeof g.life === 'number')
const isStore = (v: unknown): v is Store => isObj(v) && v.v === 1 && Array.isArray(v.kinds) && v.kinds.every((k) => isObj(k) && typeof k.id === 'string' && Array.isArray(k.fields)) && Array.isArray(v.connections) && v.connections.every(isConnection)

export function readStore(dir: string): Store {
  const v = readSealed(at(dir))
  if (v === undefined) return { v: 1, kinds: [], connections: [] }
  if (!isStore(v)) throw new Error('the connections are not as this version writes them')
  return { ...v, connections: v.connections.map((c) => { const { asks, ...x } = c as Connection & { asks?: unknown }; return { ...x, guide: guideNow(x.kind, x.guide), ...(asks === true ? { may: 'ask' as const } : {}) } }) }
}
export function saveStore(dir: string, s: Store): void {
  makeDir(dir)
  // a version from before there were questions reads this as "only look", and not as more than it may
  writeSealed(at(dir), { ...s, connections: s.connections.map((c) => (c.may === 'ask' ? { ...c, may: 'look', asks: true } : c)) })
}
/** What a creature may do with it now: the stricter of what the connection says and what it says of the creature. */
export function mayNow(s: Store, c: Connection, creature: number): May {
  const life = c.given.find((g) => g.creature === creature)?.life
  return c.may === 'alone' && !s.free?.some((f) => f.creature === creature && f.life === life) ? 'ask' : c.may
}
/** Its kind; a built-in one as this version has it. */
export const kindFor = (c: Pick<Connection, 'kind' | 'own'>): Kind | undefined => c.own ?? kindOf(c.kind)

const tokensFile = (dir: string) => join(dir, 'tokens.json')
/** Only this is kept of a token: whoever reads the file cannot use it. */
export const markOf = (token: string) => createHash('sha256').update(token).digest('hex')
/** By what a creature's token is checked. A file that cannot be read lets nobody in. */
export function readTokens(dir: string): Record<string, string> {
  try {
    const v: unknown = JSON.parse(readFileSync(tokensFile(dir), 'utf8'))
    return isObj(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string')) : {}
  } catch { return {} }
}
export function saveToken(dir: string, creature: number, mark: string | null): void {
  makeDir(dir)
  const { [creature]: _, ...rest } = readTokens(dir)
  const tmp = `${tokensFile(dir)}.${randomBytes(6).toString('hex')}.tmp`
  try {
    writeFileSync(tmp, JSON.stringify({ ...rest, ...(mark ? { [creature]: mark } : {}) }) + '\n', { mode: 0o640, flag: 'wx' })
    chmodSync(tmp, 0o640)
    if (process.getuid?.() === 0) chownSync(tmp, 0, statSync(dir).gid)
    renameSync(tmp, tokensFile(dir))
  } catch (err) { rmSync(tmp, { force: true }); throw err }
}
export function creatureWith(dir: string, token: string): number | null {
  const mark = markOf(token)
  const found = Object.entries(readTokens(dir)).find(([, m]) => m === mark)
  return found ? Number(found[0]) : null
}
