import { randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** Tokens the board knows creatures by: KEEPER_DATA/board/tokens.json, {token: creatureId}, for root and the keeper's group. */
const file = (keeperData: string, of = 'tokens') => join(keeperData, 'board', `${of}.json`)
function read(keeperData: string, of?: string): Record<string, number> {
  try { const v = JSON.parse(readFileSync(file(keeperData, of), 'utf8')); return v && typeof v === 'object' ? v : {} } catch { return {} }
}

/** The creature's token, made the first time. */
export function ensureToken(keeperData: string, creatureId: number, of?: string): string {
  const all = read(keeperData, of)
  const found = Object.entries(all).find(([, id]) => id === creatureId)
  if (found) return found[0]
  const token = randomBytes(32).toString('hex')
  mkdirSync(join(keeperData, 'board'), { recursive: true })
  const tmp = `${file(keeperData, of)}.tmp`
  writeFileSync(tmp, JSON.stringify({ ...all, [token]: creatureId }), { mode: 0o640 })
  chmodSync(tmp, 0o640)
  renameSync(tmp, file(keeperData, of))
  return token
}

/** Who a token belongs to, read fresh each time so a new creature is known at once. */
export const creatureOfToken = (keeperData: string, of?: string) => (token: string): number | null => {
  const all = read(keeperData, of), id = Object.hasOwn(all, token) ? all[token] : undefined
  return typeof id === 'number' ? id : null
}

/** An env file without the board, and one with the board's address and the creature's token, in place of any earlier ones. */
export const withoutBoard = (env: string): string => env.split('\n').filter((l) => l.trim() && !/^(BOARD|PLACE)_(URL|TOKEN)=/.test(l)).map((l) => `${l}\n`).join('')
export function boardEnv(env: string, url: string, token: string): string {
  return withoutBoard(env) + [ `BOARD_URL=${url}`, `BOARD_TOKEN=${token}`].join('\n') + '\n'
}
/** A copy is on no board: it reaches only the place of an experiment, with a token that is good for nothing else. */
export const PLACES_FILE = 'place-tokens'
export const placeEnv = (env: string, url: string, token: string): string => `${withoutBoard(env)}PLACE_URL=${url}\nPLACE_TOKEN=${token}\n`
