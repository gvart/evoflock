import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { removeAs, writeAs, type Git, type Owner } from './creature-fs.ts'
import { join, dirname } from 'node:path'
import { utcStamp } from './clock.ts'

const ROLLBACK_AT = 3

export function guardDecision(s: { failedStarts: number }): 'start' | 'rollback' {
  return s.failedStarts >= ROLLBACK_AT ? 'rollback' : 'start'
}

export type { Git }
export type GuardResult = { action: 'start' } | { action: 'rollback'; branch: string } | { action: 'no-last-good' }

function writeWhole(path: string, data: string): void {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = path + '.tmp'
  writeFileSync(tmp, data)
  renameSync(tmp, path)
}

function readCount(stateFile: string): number {
  try {
    const n = (JSON.parse(readFileSync(stateFile, 'utf8')) as { failedStarts?: unknown }).failedStarts
    return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : 0
  } catch { return 0 }
}

const saveCount = (stateFile: string, n: number) => writeWhole(stateFile, JSON.stringify({ failedStarts: n }))

/** Runs before every engine start. Counts the start as failed until the engine writes `healthy`. */
export function runGuard(o: { dataDir: string; engineDir: string; stateFile: string; git: Git; clock: () => number; owner: Owner }): GuardResult {
  const healthy = join(o.dataDir, 'healthy')
  let count = readCount(o.stateFile)
  if (existsSync(healthy)) {
    count = 0
    removeAs(o.owner, o.dataDir, healthy)
  }
  count += 1
  if (guardDecision({ failedStarts: count }) === 'start') {
    saveCount(o.stateFile, count)
    return { action: 'start' }
  }
  const git = (...args: string[]) => o.git(['-C', o.engineDir, '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'gc.auto=0', '-c', 'maintenance.auto=false', ...args])
  try { git('rev-parse', '--verify', '--quiet', 'refs/tags/last-good') } catch {
    saveCount(o.stateFile, count)
    return { action: 'no-last-good' }
  }
  const branch = `broken-${utcStamp(o.clock())}-${randomBytes(3).toString('hex')}`
  let previous = git('rev-parse', '--abbrev-ref', 'HEAD').trim()
  if (previous === 'HEAD') previous = git('rev-parse', 'HEAD').trim() // detached
  const author = ['-c', 'user.name=creature', '-c', 'user.email=creature@localhost', '-c', 'commit.gpgsign=false']
  git('checkout', '-q', '-b', branch)
  try {
    git('add', '-A')
    git(...author, 'commit', '-q', '--no-verify', '--allow-empty', '-m', 'set aside code that kept me from waking')
    git('checkout', '-q', previous)
    git('reset', '-q', '--hard', 'last-good')
    writeAs(o.owner, o.dataDir, join(o.dataDir, 'control', 'notice.json'), JSON.stringify({
      text: `Your last change to your own code kept you from waking. It was set aside on the branch ${branch}, and the version before it is running.`,
    }))
  } catch (err) {
    try { git('checkout', '-q', previous) } catch { /* report the original failure */ }
    throw err
  }
  saveCount(o.stateFile, 0)
  // only a report: failing to write it must not undo the rollback or the reset count
  try { writeAs(o.owner, o.dataDir, join(o.dataDir, 'control', 'rollback.json'), JSON.stringify({ at: o.clock(), branch })) } catch { /* the notice already tells it */ }
  return { action: 'rollback', branch }
}
