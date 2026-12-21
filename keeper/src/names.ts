import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { pathsOf, type Roots } from './creatures.ts'

/** The name a creature chose, read from its own brain as it is now (read-only); null when it has none. */
export const nameReader = (roots: Roots, creatureData: string) => (id: number): string | null => {
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(id === 1 ? join(creatureData, 'brain.db') : join(pathsOf(roots, id).data, 'brain.db'), { readOnly: true })
    db.exec('PRAGMA busy_timeout = 1000')
    const v = (db.prepare("SELECT value FROM state WHERE key = 'name'").get() as { value: string } | undefined)?.value
    return v && v.trim() ? v.trim() : null
  } catch { return null } finally { db?.close() }
}

/** Where things are on this host, from the environment. */
export const rootsFromEnv = (keeperData: string): Roots => ({
  keeperData, creaturesDir: process.env.CREATURES_DIR ?? '/var/lib/creatures', envDir: process.env.CREATURES_ENV_DIR ?? '/etc/creatures',
  livesDir: process.env.LIVES_DIR ?? '/var/lib/creature-lives',
})
