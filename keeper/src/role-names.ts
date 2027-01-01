import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { HOME_ROLE, isHome, readHome } from './home.ts'
import { HOUSEKEEPER } from './roles.ts'

/** What the roles here are called and who has them, as role-names.json of the house. The roles themselves can be read by the
 *  helper alone; this is the part of them that others need: an agent that chose no name yet goes by its role. */
export type RoleName = { creature: number; life: number; name: string }
const file = (house: string) => join(house, 'role-names.json')
const read = (house: string): string => { try { return readFileSync(file(house), 'utf8') } catch { return '' } }

/** Written only when something is different. */
export function keepRoleNames(house: string, l: RoleName[]): void {
  const text = JSON.stringify(l.map(({ creature, life, name }) => ({ creature, life, name }))), f = file(house)
  if (read(house) === text) return
  writeFileSync(`${f}.tmp`, text, { mode: 0o640 })
  renameSync(`${f}.tmp`, f)
}
/** The role of whoever lives there, as a name; null when it has none. */
export function roleNameOf(house: string, creature: number, life: number | null | undefined): string | null {
  if (life === null || life === undefined) return null
  let l: unknown
  try { l = JSON.parse(read(house)) } catch { l = null }
  const name = (Array.isArray(l) ? l as Partial<RoleName>[] : []).find((r) => r?.creature === creature && r.life === life)?.name
  // the name of that role is a sentence about it, and no name
  if (typeof name === 'string' && name && name !== HOME_ROLE.name) return name
  return name === HOME_ROLE.name || isHome(readHome(house), creature, life) ? HOUSEKEEPER.name : null
}
