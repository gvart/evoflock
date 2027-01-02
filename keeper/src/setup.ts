import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** Onboarding, kept in the keeper's data folder. Until setupDone, no creature is woken. */
export type Safety = { backups: boolean; alerts: boolean; saidVsDid: boolean }
/** What of the app the person wants to see. One that is off is only hidden: nothing of it is deleted, and what runs goes on. */
export const FEATURES = ['breed', 'auto', 'team', 'talk', 'white', 'mind', 'lab'] as const
export type Feature = (typeof FEATURES)[number]
/** What is still being tried. Each is off until the person switches it on; an agent is offered only what is on. */
export const EXPERIMENTS = ['panels'] as const
export type Experiment = (typeof EXPERIMENTS)[number]
export type SetupState = { setupDone: boolean; passwordChanged: boolean; /** the experimental features that are switched on */ experimental: Experiment[]; /** whether the talks between agents are shown among the others */ agentTalks: boolean; /** whether a chat shows a card for a ticket that is named in it, and offers tickets after #: on until somebody switches it off */ ticketCards: boolean; /** null: nobody chose, so all of them are on */ features: Feature[] | null; choices: Record<string, unknown> & { safety?: Safety } }

const FILE = 'setup.json'

/** Whether somebody can be woken here: after the onboarding, or on a computer that belongs to a house elsewhere. It has no
 *  onboarding of its own (agent.ts keeps its pairing in this file). */
export const mayWake = (keeperData: string) => readSetup(keeperData).setupDone || existsSync(join(keeperData, 'agent', 'agent.json'))

export function readSetup(keeperData: string): SetupState {
  try {
    const v = JSON.parse(readFileSync(join(keeperData, FILE), 'utf8')) as Partial<SetupState>
    return {
      setupDone: v.setupDone === true, passwordChanged: v.passwordChanged === true, features: Array.isArray(v.features) ? FEATURES.filter((x) => (v.features as unknown[]).includes(x)) : null,
      experimental: Array.isArray(v.experimental) ? EXPERIMENTS.filter((x) => (v.experimental as unknown[]).includes(x)) : [], agentTalks: v.agentTalks === true, ticketCards: v.ticketCards !== false,
      choices: v.choices && typeof v.choices === 'object' && !Array.isArray(v.choices) ? v.choices : {},
    }
  } catch { return { setupDone: false, passwordChanged: false, features: null, experimental: [], agentTalks: false, ticketCards: true, choices: {} } }
}

export function writeSetup(keeperData: string, s: Omit<SetupState, 'features' | 'experimental' | 'agentTalks' | 'ticketCards'> & Partial<SetupState>): void {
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
