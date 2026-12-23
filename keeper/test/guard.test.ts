import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { guardDecision, runGuard } from '../src/guard.ts'
import { utcStamp } from '../src/clock.ts'
import { gitAs } from '../src/creature-fs.ts'

const owner = { uid: process.getuid!(), gid: process.getgid!() }
const guardGit = gitAs(owner)

// without the settings of whoever runs the tests: a git tool of theirs can answer each commit by running hooks here
const git = (args: string[]): string => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PATH: '/usr/bin:/bin', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } })

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'guard-'))
  const dataDir = join(root, 'data')
  const engineDir = join(root, 'engine')
  mkdirSync(dataDir)
  mkdirSync(engineDir)
  const g = (...a: string[]) => git(['-C', engineDir, '-c', 'user.name=creature', '-c', 'user.email=creature@localhost', '-c', 'commit.gpgsign=false', '-c', 'maintenance.auto=false', '-c', 'gc.auto=0', ...a])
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
  const args = { dataDir: s.dataDir, engineDir: s.engineDir, stateFile: s.stateFile, git: guardGit, owner, clock }
  assert.equal(runGuard(args).action, 'start')
  assert.equal(runGuard(args).action, 'start')
  assert.equal(existsSync(join(s.dataDir, 'control', 'notice.json')), false)
  const r = runGuard(args)
  assert.equal(r.action, 'rollback')
  const branch = (r as { branch: string }).branch
  assert.match(branch, new RegExp(`^broken-${utcStamp(clock())}-[0-9a-f]{6}$`))
  assert.equal(s.g('rev-parse', 'HEAD').trim(), s.good)
  assert.equal(s.g('rev-parse', '--abbrev-ref', 'HEAD').trim(), 'main')
  assert.equal(readFileSync(join(s.engineDir, 'index.js'), 'utf8'), 'good\n')
  assert.equal(existsSync(join(s.engineDir, 'new.js')), false)
  assert.equal(s.g('show', `${branch}:index.js`), 'broken uncommitted\n')
  assert.equal(s.g('show', `${branch}:new.js`), 'new file\n')
  assert.equal(s.g('log', '-1', '--format=%an <%ae>', branch).trim(), 'creature <creature@localhost>')
  assert.equal(s.g('log', '-1', '--format=%s', branch).trim(), 'set aside code that kept me from waking')
  const notice = JSON.parse(readFileSync(join(s.dataDir, 'control', 'notice.json'), 'utf8'))
  assert.equal(notice.text, `Your last change to your own code kept you from waking. It was set aside on the branch ${branch}, and the version before it is running.`)
  assert.deepEqual(JSON.parse(readFileSync(s.stateFile, 'utf8')), { failedStarts: 0 })
})

test('ordinary reboots after healthy runs never roll back', () => {
  const s = setup()
  const args = { dataDir: s.dataDir, engineDir: s.engineDir, stateFile: s.stateFile, git: guardGit, owner, clock: () => 1_800_000_000_000 }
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
  const args = { dataDir: s.dataDir, engineDir: s.engineDir, stateFile: s.stateFile, git: guardGit, owner, clock: () => 1_800_000_000_000 }
  runGuard(args); runGuard(args)
  assert.equal(runGuard(args).action, 'no-last-good')
  assert.equal(s.g('branch', '--list', 'broken-*').trim(), '')
  assert.equal(existsSync(join(s.dataDir, 'control', 'notice.json')), false)
})

test('creature hooks do not run during rollback, and git runs with hooks and fsmonitor off', () => {
  const s = setup()
  const marker = join(s.root, 'hook-ran')
  mkdirSync(join(s.engineDir, '.git', 'hooks'), { recursive: true })
  for (const h of ['pre-commit', 'post-commit', 'post-checkout', 'reference-transaction']) {
    writeFileSync(join(s.engineDir, '.git', 'hooks', h), `#!/bin/sh\ntouch ${marker}\n`)
    chmodSync(join(s.engineDir, '.git', 'hooks', h), 0o755)
  }
  writeFileSync(join(s.engineDir, 'index.js'), 'broken\n')
  const seen: string[][] = []
  const spy = (a: string[]) => { seen.push(a); return guardGit(a) }
  const args = { dataDir: s.dataDir, engineDir: s.engineDir, stateFile: s.stateFile, git: spy, owner, clock: () => 1_800_000_000_000 }
  runGuard(args); runGuard(args)
  assert.equal(runGuard(args).action, 'rollback')
  assert.equal(existsSync(marker), false)
  assert.ok(seen.length > 5)
  for (const a of seen) assert.ok(a.includes('core.hooksPath=/dev/null') && a.includes('core.fsmonitor=false'), a.join(' '))
  assert.ok(seen.some((a) => a.includes('commit') && a.includes('--no-verify')))
  assert.equal(readFileSync(join(s.engineDir, 'index.js'), 'utf8'), 'good\n')
})

test('a failed step after the branch is created returns to the previous branch and reports', () => {
  const s = setup()
  writeFileSync(join(s.engineDir, 'index.js'), 'broken\n')
  const failing = (args: string[]) => { if (args.includes('reset')) throw new Error('reset failed'); return guardGit(args) }
  const args = { dataDir: s.dataDir, engineDir: s.engineDir, stateFile: s.stateFile, git: failing, owner, clock: () => 1_800_000_000_000 }
  runGuard(args); runGuard(args)
  assert.throws(() => runGuard(args), /reset failed/)
  assert.equal(s.g('rev-parse', '--abbrev-ref', 'HEAD').trim(), 'main')
  assert.match(s.g('branch', '--list', 'broken-*'), /broken-/)
})

test('a rollback also records rollback.json with its time and branch', () => {
  const s = setup()
  writeFileSync(join(s.engineDir, 'index.js'), 'broken committed\n')
  s.g('commit', '-q', '-am', 'bad change')
  const clock = () => 1_800_000_000_000
  const args = { dataDir: s.dataDir, engineDir: s.engineDir, stateFile: s.stateFile, git: guardGit, owner, clock }
  runGuard(args)
  runGuard(args)
  assert.equal(existsSync(join(s.dataDir, 'control', 'rollback.json')), false)
  const r = runGuard(args) as { action: string; branch: string }
  assert.equal(r.action, 'rollback')
  assert.deepEqual(JSON.parse(readFileSync(join(s.dataDir, 'control', 'rollback.json'), 'utf8')), { at: clock(), branch: r.branch })
})

test('an asked restart into bad code rolls back on the third start', () => {
  const s = setup()
  const clock = () => 1_800_000_000_000
  const args = { dataDir: s.dataDir, engineDir: s.engineDir, stateFile: s.stateFile, git: guardGit, owner, clock }
  assert.equal(runGuard(args).action, 'start')
  writeFileSync(join(s.dataDir, 'healthy'), '1') // it ran well, changed its code, and asked to restart
  writeFileSync(join(s.engineDir, 'index.js'), 'broken\n')
  s.g('commit', '-q', '-am', 'bad change')
  assert.equal(runGuard(args).action, 'start') // the restart itself: the count starts over at one
  assert.equal(runGuard(args).action, 'start')
  assert.equal(runGuard(args).action, 'rollback')
  assert.equal(readFileSync(join(s.engineDir, 'index.js'), 'utf8'), 'good\n')
  assert.equal(JSON.parse(readFileSync(s.stateFile, 'utf8')).failedStarts, 0)
  assert.equal(JSON.parse(readFileSync(join(s.dataDir, 'control', 'rollback.json'), 'utf8')).at, clock())
})
