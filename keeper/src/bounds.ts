import { join } from 'node:path'
import { CLAUDE, MODELS_DIR, save } from './models.ts'
import { readFileSync } from 'node:fs'

/** What a person has switched off for a creature: the internet, or starting programs. In one file beside the models, which the
 *  helper writes and the relay reads. Whoever is not in it may do both, as every creature could before. */
export type Off = 'internet' | 'commands'
export const OFF: Off[] = ['internet', 'commands']
export type Bound = {
  /** what is switched off, in the order of OFF; never empty */
  off: Off[]
  at: number
  /** without commands it runs a build of its engine that it cannot change: which one */
  engine?: string
  /** programs of somebody else came with it, from where: it never has the internet and may start programs at once */
  strange?: string
  /** it was saved, but whoever runs has not been started again with it */
  waits?: true
}
export type Bounds = Record<string, Bound>
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isBound = (v: unknown): v is Bound => isObj(v) && Array.isArray(v.off) && v.off.length > 0 && v.off.every((x) => OFF.includes(x as Off)) && (v.engine === undefined || (typeof v.engine === 'string' && /^[0-9a-f]{16}$/.test(v.engine))) && (v.strange === undefined || (typeof v.strange === 'string' && v.strange.length > 0 && v.strange.length <= 200))
export const boundsFile = (dir = MODELS_DIR) => join(dir, 'bounds.json')

/** Read anew each time. Throws when the file is there and makes no sense: then nobody knows what is off, and whoever asks must
 *  not take that for nothing. */
export function readBounds(dir: string): Bounds {
  let text: string
  try { text = readFileSync(boundsFile(dir), 'utf8') } catch (err) { if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {}; throw err }
  let v: unknown
  try { v = JSON.parse(text) } catch { /* said below */ }
  if (!isObj(v) || !Object.values(v).every(isBound)) throw new Error('what is switched off for creatures cannot be read')
  return v as Bounds
}
export const boundOf = (dir: string, id: number): Bound | null => { const all = readBounds(dir); return Object.hasOwn(all, id) ? all[id]! : null }
export const isOff = (b: Bound | null, what: Off): boolean => b?.off.includes(what) ?? false

/** Keeps it, or with null takes it away. */
export function saveBound(dir: string, id: number, b: Bound | null): void {
  const { [id]: old, ...rest } = readBounds(dir)
  if (!old && !b) return
  save(dir, boundsFile(dir), b ? { ...rest, [id]: { ...b, off: OFF.filter((x) => b.off.includes(x)) } } : rest)
}

/** Where Claude Code finds Anthropic when nothing else can be reached. */
export const claudeWay = (gateway: string, relayPort: number) => `http://${gateway}:${relayPort}/${CLAUDE}`
