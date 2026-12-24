import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** Onboarding, kept in the keeper's data folder. Until setupDone, no creature is woken. */
export type Safety = { backups: boolean; alerts: boolean; saidVsDid: boolean }
/** How much of the app is shown: for one creature, a small team, or the whole lab. It never deletes anything. */
export const SIZES = ['one', 'team', 'lab'] as const
export type Size = (typeof SIZES)[number]
export type SetupState = { setupDone: boolean; passwordChanged: boolean; /** null: nobody chose one, so it follows how many creatures there are */ size: Size | null; choices: Record<string, unknown> & { safety?: Safety } }

const FILE = 'setup.json'

export function readSetup(keeperData: string): SetupState {
  try {
    const v = JSON.parse(readFileSync(join(keeperData, FILE), 'utf8')) as Partial<SetupState>
    return {
      setupDone: v.setupDone === true, passwordChanged: v.passwordChanged === true, size: SIZES.find((x) => x === v.size) ?? null,
      choices: v.choices && typeof v.choices === 'object' && !Array.isArray(v.choices) ? v.choices : {},
    }
  } catch { return { setupDone: false, passwordChanged: false, size: null, choices: {} } }
}

export function writeSetup(keeperData: string, s: Omit<SetupState, 'size'> & Partial<SetupState>): void {
  const f = join(keeperData, FILE)
  writeFileSync(`${f}.tmp`, JSON.stringify(s, null, 2) + '\n', { mode: 0o640 })
  renameSync(`${f}.tmp`, f)
}

/** A password set during setup; it replaces the one install.sh asked for. */
export function readPasswordHash(keeperData: string): string | null {
  try {
    const h = JSON.parse(readFileSync(join(keeperData, 'password.json'), 'utf8')).hash
    return typeof h === 'string' && h.startsWith('scrypt$') ? h : null
  } catch { return null }
}

export function writePasswordHash(keeperData: string, hash: string): void {
  const f = join(keeperData, 'password.json')
  writeFileSync(`${f}.tmp`, JSON.stringify({ hash }) + '\n', { mode: 0o600 })
  renameSync(`${f}.tmp`, f)
}
