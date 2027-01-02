import { createHash, randomBytes } from 'node:crypto'
import { chmodSync, chownSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { guideNow, kindOf, type Kind, type May, type Values } from './connection-kinds.ts'
import { decide, type Rule } from './access-rules.ts'
import type { Money } from './connection-uses.ts'
import type { Bys, Projects } from './github-app.ts'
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
  /** of GitHub: what may be done in single projects, by their numbers (github-app.ts) */ projects?: Projects
  /** and as whom agents work there: as the app Evoflock, or in the name of the person */ by?: Bys
  /** what the person chose for all of it where its extension asks (`choose`, per connection): an organization, a team, by the extension's name for it. `show`: what it was called then */
  chosen?: Record<string, { value: string; show: string }>
  /** and what was chosen for single projects of the home, by their numbers: a repository, a board */
  joined?: Record<string, Record<string, { value: string; show: string }>>
}
/** `free`: whom nobody needs to ask before they change something with a connection that may do so alone. Everybody else asks. */
/** An extension taken in from a repository: where it came from, at which commit, and its file as it was then. Nothing of it is fetched again by itself. */
export type Installed = { id: string; from: { owner: string; repo: string; commit: string; path: string }; file: string; at: number; /** the key its person typed for the service it reads from, and what it was typed for (keyFor): used for reads only, given to no program and no agent */ key?: { value: string; for: string } }
export type Store = { v: 1; kinds: Kind[]; connections: Connection[]; free?: { creature: number; life: number }[]; installed?: Installed[]
  /** what the policies say about connections (access.ts), written by the helper at every change of them: for everyone, and for
   *  each who lived here then. Left out: as before there were policies */
  access?: { all: Rule[]; of: { creature: number; life: number; rules: Rule[] }[] } }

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
  // where each project says whether to ask, that counts
  const own: May = c.may === 'alone' && kindFor(c)?.signs !== 'github' && !s.free?.some((f) => f.creature === creature && f.life === life) ? 'ask' : c.may
  const act = policyOf(s, c, creature, life, 'act')
  // a policy never gives more than the connection does
  return act === null || act === 'allow' ? own : act === 'ask' ? (own === 'look' ? 'look' : 'ask') : 'look'
}
/** What the policies say of one act with a connection; null where there are none. */
function policyOf(s: Store, c: Connection, creature: number, life: number | undefined, act: 'look' | 'act'): 'allow' | 'ask' | 'deny' | 'none' | null {
  if (!s.access) return null
  const rules = (s.access.of.find((a) => a.creature === creature && a.life === life)?.rules ?? s.access.all).map((r) => ({ ...r, policy: '', name: '', n: 0 }))
  return decide(rules, `connection:${act}`, [`connection:${c.id}`]).effect
}
/** Whether the policies close a connection to one that was given it. Looking cannot wait for a yes, so ask first lets it look. */
export function closedFor(s: Store, c: Connection, creature: number): boolean {
  const look = policyOf(s, c, creature, c.given.find((g) => g.creature === creature)?.life, 'look')
  return look === 'deny' || look === 'none'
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
