import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { LifeEnv } from '../../src/lifecycle.ts'
import { writeSetup } from '../../src/setup.ts'

export const T = Date.UTC(2026, 11, 22, 9)

/** A creature's data folder, home, keeper data and lives folder in a temp dir, with root's steps faked. */
export function lifeWorld(opts: { setupDone?: boolean } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'lifecycle-'))
  const dataDir = join(root, 'data'), keeperData = join(root, 'keeper'), creatureHome = join(root, 'creature'), livesDir = join(root, 'lives')
  const backupDir = join(keeperData, 'backups')
  for (const d of [dataDir, join(dataDir, 'control', 'inbox'), keeperData, backupDir, join(creatureHome, 'home'), join(creatureHome, '.claude', 'projects')]) mkdirSync(d, { recursive: true })
  writeFileSync(join(dataDir, 'config.json'), '{"homeDir":"x"}')
  writeFileSync(join(dataDir, 'control', 'limits.json'), '{"weeklyShare":0.4}')
  writeFileSync(join(creatureHome, '.claude', '.credentials.json'), 'login')
  writeFileSync(join(creatureHome, '.claude', 'projects', 'p.jsonl'), 'old session')
  if (opts.setupDone !== false) writeSetup(keeperData, { setupDone: true, passwordChanged: false, choices: {} })
  const now = { t: T }
  const calls: string[] = []
  const notes: string[] = []
  let running = false
  const e: LifeEnv = {
    dataDir, backupDir, creatureHome, keeperData, livesDir, clock: () => now.t,
    owner: { uid: process.getuid!(), gid: process.getgid!() },
    ops: {
      active: () => running,
      stop: () => { calls.push('stop'); running = false },
      disable: () => { calls.push('disable') },
      enableStart: () => { calls.push('enable-start'); running = true },
      freshEngine: (dir) => { calls.push('fresh-engine'); mkdirSync(join(dir, 'src'), { recursive: true }); writeFileSync(join(dir, 'src', 'main.ts'), '// engine') },
      creatureDir: (dir) => { mkdirSync(dir, { recursive: true }) },
      lockDown: (dir) => { calls.push(`lock ${dir}`) },
      claude: () => 'ok',
      engineReady: () => true,
      forgetJournal: () => { calls.push('forget-journal') },
      note: (text) => { notes.push(text) },
    },
  }
  return { root, e, now, calls, notes, setRunning: (v: boolean) => { running = v } }
}

