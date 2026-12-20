import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { runGuard } from './guard.ts'
import { systemNow } from './clock.ts'

// systemd ExecStartPre: must exit 0 even on errors, so the engine still starts.
try {
  const dataDir = process.env.CREATURE_DATA
  const engineDir = process.env.ENGINE_DIR
  const keeperData = process.env.KEEPER_DATA
  if (!dataDir || !engineDir || !keeperData) throw new Error('CREATURE_DATA, ENGINE_DIR and KEEPER_DATA must be set')
  mkdirSync(keeperData, { recursive: true })
  const git = (args: string[]) => execFileSync('git', args, { encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'] })
  const r = runGuard({ dataDir, engineDir, stateFile: join(keeperData, 'guard-state.json'), git, clock: systemNow })
  console.log(`guard: ${r.action}${r.action === 'rollback' ? ` (${r.branch})` : ''}`)
} catch (err) {
  console.error('guard failed, starting the engine anyway:', err)
}
process.exit(0)
