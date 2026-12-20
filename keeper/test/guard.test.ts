import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { guardDecision, runGuard } from '../src/guard.ts'
import { utcStamp } from '../src/clock.ts'

const git = (args: string[]): string => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'guard-'))
  const dataDir = join(root, 'data')
  const engineDir = join(root, 'engine')
  mkdirSync(dataDir)
  mkdirSync(engineDir)
  const g = (...a: string[]) => git(['-C', engineDir, '-c', 'user.name=creature', '-c', 'user.email=creature@localhost', '-c', 'commit.gpgsign=false', ...a])
  g('init', '-q', '-b', 'main')
  writeFileSync(join(engineDir, 'index.js'), 'good\n')
  g('add', '-A'); g('commit', '-q', '-m', 'good')
  g('tag', 'last-good')
  const good = g('rev-parse', 'HEAD').trim()
  return { root, dataDir, engineDir, stateFile: join(root, 'state.json'), g, good }
}

test('guardDecision rolls back at the third failed start', () => {
  assert.equal(guardDecision({ failedStarts: 1 }), 'start')
  assert.equal(guardDecision({ failedStarts: 2 }), 'start')
  assert.equal(guardDecision({ failedStarts: 3 }), 'rollback')
})

test('the third failed start rolls back, keeps the broken branch and leaves a notice', () => {
  const s = setup()
  // the creature committed bad code after last-good, and left more uncommitted
  writeFileSync(join(s.engineDir, 'index.js'), 'broken committed\n')
  s.g('commit', '-q', '-am', 'bad change')
  writeFileSync(join(s.engineDir, 'index.js'), 'broken uncommitted\n')
  writeFileSync(join(s.engineDir, 'new.js'), 'new file\n')
  const clock = () => 1_800_000_000_000
  const args = { dataDir: s.dataDir, engineDir: s.engineDir, stateFile: s.stateFile, git, clock }
  assert.equal(runGuard(args).action, 'start')
  assert.equal(runGuard(args).action, 'start')
  assert.equal(existsSync(join(s.dataDir, 'control', 'notice.json')), false)
  const r = runGuard(args)
  const branch = `broken-${utcStamp(clock())}`
  assert.deepEqual(r, { action: 'rollback', branch })
  assert.equal(s.g('rev-parse', 'HEAD').trim(), s.good)
  assert.equal(s.g('rev-parse', '--abbrev-ref', 'HEAD').trim(), 'main')
  assert.equal(readFileSync(join(s.engineDir, 'index.js'), 'utf8'), 'good\n')
  assert.equal(existsSync(join(s.engineDir, 'new.js')), false)
  assert.equal(s.g('show', `${branch}:index.js`), 'broken uncommitted\n')
  assert.equal(s.g('show', `${branch}:new.js`), 'new file\n')
  assert.equal(s.g('log', '-1', '--format=%an <%ae>', branch).trim(), 'creature <creature@localhost>')
  const notice = JSON.parse(readFileSync(join(s.dataDir, 'control', 'notice.json'), 'utf8'))
  assert.equal(notice.text, `Your last change to your own code kept you from waking. It was set aside on the branch ${branch}, and the version before it is running.`)
  assert.deepEqual(JSON.parse(readFileSync(s.stateFile, 'utf8')), { failedStarts: 0 })
})

test('ordinary reboots after healthy runs never roll back', () => {
  const s = setup()
  const args = { dataDir: s.dataDir, engineDir: s.engineDir, stateFile: s.stateFile, git, clock: () => 1_800_000_000_000 }
  for (let i = 0; i < 10; i++) {
    assert.equal(runGuard(args).action, 'start')
    writeFileSync(join(s.dataDir, 'healthy'), '123')
  }
  assert.equal(existsSync(join(s.dataDir, 'control', 'notice.json')), false)
  assert.equal(s.g('branch', '--list', 'broken-*').trim(), '')
  assert.deepEqual(JSON.parse(readFileSync(s.stateFile, 'utf8')), { failedStarts: 1 })
  assert.equal(runGuard(args).action, 'start')
  assert.equal(existsSync(join(s.dataDir, 'healthy')), false)
})

test('without a last-good tag it never rolls back', () => {
  const s = setup()
  s.g('tag', '-d', 'last-good')
  const args = { dataDir: s.dataDir, engineDir: s.engineDir, stateFile: s.stateFile, git, clock: () => 1_800_000_000_000 }
  runGuard(args); runGuard(args)
  assert.equal(runGuard(args).action, 'no-last-good')
  assert.equal(s.g('branch', '--list', 'broken-*').trim(), '')
  assert.equal(existsSync(join(s.dataDir, 'control', 'notice.json')), false)
})
