import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { utcStamp } from './clock.ts'

const ROLLBACK_AT = 3

export function guardDecision(s: { failedStarts: number }): 'start' | 'rollback' {
  return s.failedStarts >= ROLLBACK_AT ? 'rollback' : 'start'
}

export type Git = (args: string[]) => string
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
export function runGuard(o: { dataDir: string; engineDir: string; stateFile: string; git: Git; clock: () => number }): GuardResult {
  const healthy = join(o.dataDir, 'healthy')
  let count = readCount(o.stateFile)
  if (existsSync(healthy)) {
    count = 0
    rmSync(healthy, { force: true })
  }
  count += 1
  if (guardDecision({ failedStarts: count }) === 'start') {
    saveCount(o.stateFile, count)
    return { action: 'start' }
  }
  const git = (...args: string[]) => o.git(['-C', o.engineDir, ...args])
  try { git('rev-parse', '--verify', '--quiet', 'refs/tags/last-good') } catch {
    saveCount(o.stateFile, count)
    return { action: 'no-last-good' }
  }
  const branch = `broken-${utcStamp(o.clock())}`
  let previous = git('rev-parse', '--abbrev-ref', 'HEAD').trim()
  if (previous === 'HEAD') previous = git('rev-parse', 'HEAD').trim() // detached
  const author = ['-c', 'user.name=creature', '-c', 'user.email=creature@localhost', '-c', 'commit.gpgsign=false']
  git('checkout', '-q', '-b', branch)
  git('add', '-A')
  git(...author, 'commit', '-q', '--allow-empty', '-m', 'keeper: set aside broken engine code')
  git('checkout', '-q', previous)
  git('reset', '-q', '--hard', 'last-good')
  writeWhole(join(o.dataDir, 'control', 'notice.json'), JSON.stringify({
    text: `Your last change to your own code kept you from waking. It was set aside on the branch ${branch}, and the version before it is running.`,
  }))
  saveCount(o.stateFile, 0)
  return { action: 'rollback', branch }
}
