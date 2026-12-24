// A creature born in a real container (Docker on the Mac), with the fake adapter: it wakes, and the wake is seen in the API.
//   npm run test:docker
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { containerHost, type Runner } from '../src/container.ts'
import { addCreature, pathsOf, readRegistry, updateEntry, type Roots } from '../src/creatures.ts'
import { makeSteward } from '../src/steward.ts'
import * as helper from '../src/helper.ts'
import { writeSetup } from '../src/setup.ts'
import { EventLog } from '../src/log.ts'
import { tailJournal } from '../src/tail.ts'
import { hashPassword, startWeb } from '../src/web.ts'

const repo = resolve(import.meta.dirname, '../..')
const tmpRoot = process.env.CLAUDE_JOB_DIR ? join(process.env.CLAUDE_JOB_DIR, 'tmp') : '/tmp'
const IMAGE = 'localhost/creature-test'
const hasDocker = (() => { try { execFileSync('docker', ['info'], { stdio: 'ignore', timeout: 20_000 }); return true } catch { return false } })()
// that it lives in a container is the truth and may be seen; who keeps and watches it may not
const BANNED = /owner|keeper|observ|monitor|watch|recorder|sensor|mirror|wren|evoflock/i

test('a creature born in a container wakes, and its wake is seen at /api/c/2', { skip: !hasDocker && 'no docker', timeout: 900_000 }, async () => {
  execFileSync('docker', ['build', '-q', '-t', IMAGE, '-f', join(repo, 'deploy/container/Containerfile'), join(repo, 'deploy/container')], { stdio: 'inherit', timeout: 900_000 })
  mkdirSync(tmpRoot, { recursive: true })
  const root = mkdtempSync(join(tmpRoot, 'it-'))
  execFileSync('bash', [join(repo, 'deploy/export-engine.sh'), join(root, 'export')], { stdio: 'ignore' })
  const roots: Roots = { keeperData: join(root, 'keeper'), creaturesDir: join(root, 'creatures'), envDir: join(root, 'etc'), livesDir: join(root, 'lives') }
  mkdirSync(roots.keeperData, { recursive: true })
  writeSetup(roots.keeperData, { setupDone: true, passwordChanged: true, choices: {} })
  const runner: Runner = {
    kind: 'docker',
    run: (args, o) => execFileSync('docker', args, { encoding: 'utf8', timeout: o?.timeout ?? 120_000, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...o?.env } }),
    runAsync: (args, o) => new Promise((res, rej) => execFile('docker', args, { encoding: 'utf8', timeout: o?.timeout ?? 120_000, env: { ...process.env, ...o?.env } }, (e, out, err) => (e ? rej(new Error(err || e.message)) : res(out)))),
  }
  const host = containerHost({ roots, runner, image: IMAGE, bundle: join(root, 'export.bundle'), keeperGid: process.getgid!(), memoryLimit: true, timeZone: 'UTC', config: { utilizationScale: 100 }, guard: () => {}, lockDown: () => {} })
  const me = { uid: process.getuid!(), gid: process.getgid!() }
  const one: helper.HelperEnv = { dataDir: join(root, 'one'), backupDir: join(root, 'one-b'), creatureHome: join(root, 'one-h'), service: () => {}, isEnabled: () => false, clock: Date.now, owner: me }
  const steward = makeSteward({ roots, host, one, clock: Date.now, owner: () => me })
  const cleanup = () => { for (const a of [['rm', '-f', 'creature-2'], ['network', 'rm', 'creature-2']]) try { runner.run(a) } catch { /* gone */ } }
  cleanup()
  let web: Awaited<ReturnType<typeof startWeb>> | undefined
  try {
    // Docker on the Mac shows every file in a bind mount as the Mac user's: creature 2 is given that uid here, which on
    // the host is 60002, owned for real by root's chown. It is registered first, then born in its place.
    addCreature(roots.keeperData, Date.now())
    updateEntry(roots.keeperData, 2, { uid: me.uid })
    host.prepare(2)
    const r = await steward.handle({ do: 'creature-new', creature: 2, lifespanDays: null, mode: 'with', firstMessage: 'Hello.' })
    assert.equal(r.ok, true, r.error)
    assert.equal(r.creatureId, 2)
    const p = pathsOf(roots, 2)
    await helper.lastBirth
    let birth: any = null
    try { birth = JSON.parse(readFileSync(join(p.keeper, 'birth.json'), 'utf8')) } catch { /* finished */ }
    assert.equal(birth, null, JSON.stringify(birth))
    // born without a login; then given one (the fake adapter) and started again, as connecting Claude does
    writeFileSync(p.envFile, 'CREATURE_FAKE=1\n', { mode: 0o600 })
    host.service(2, 'stop')
    host.service(2, 'start')
    assert.match(runner.run(['exec', 'creature-2', 'printenv', 'CREATURE_FAKE']), /^1/)
    assert.equal(readRegistry(roots.keeperData)[0]!.enabled, true)

    const log = new EventLog(join(p.keeper, 'events.db'))
    const tail = tailJournal(join(p.data, 'journal'), log, Date.now)
    web = await startWeb({
      port: 0, host: '127.0.0.1', passwordHash: hashPassword('pw-pw-pw-pw'), log: new EventLog(join(root, 'one-events.db')), brainPath: join(root, 'none.db'), shotsDir: root,
      keeperData: roots.keeperData, send: async () => ({ ok: true }),
      creatures: {
        list: () => [{ id: 1, runtime: 'bare' }, { id: 2, runtime: 'container' }],
        options: () => ({ log, brainPath: join(p.data, 'brain.db'), shotsDir: join(p.keeper, 'shots'), keeperData: p.keeper, creatureData: p.data, send: async () => ({ ok: true }) }),
      },
    })
    const base = `http://127.0.0.1:${web.port}`
    const cookie = (await fetch(base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"pw-pw-pw-pw"}' })).headers.get('set-cookie')!.split(';')[0]!
    let now: any = null
    for (let i = 0; i < 120; i++) {
      try { tail.poll() } catch { /* not yet */ }
      now = await (await fetch(base + '/api/c/2/now', { headers: { cookie } })).json()
      if (now.wake !== null && now.wake.endedAt !== null) break
      await new Promise((r) => setTimeout(r, 2000))
    }
    assert.ok(now.wake, `no wake: ${JSON.stringify(now).slice(0, 400)}; logs: ${(() => { try { return runner.run(['logs', '--tail', '40', 'creature-2']) } catch (e) { return String(e) } })()}`)
    assert.ok(log.since(0, 1000).some((e) => e.type === 'wake-start'), 'the journal was recorded')
    const list = await (await fetch(base + '/api/creatures', { headers: { cookie } })).json() as any
    assert.equal(list.creatures[1].id, 2)
    assert.equal(list.creatures[1].alive, true)

    // what the creature can see of where it lives tells nothing of who looks
    const look = runner.run(['exec', 'creature-2', 'sh', '-c', 'env; hostname; cat /proc/self/mountinfo; cat /run/.containerenv 2>/dev/null; ls -a / /run'])
    const hit = look.split('\n').filter((l) => BANNED.test(l) && !/^(CREATURE_FAKE|CREATURE_DATA)=/.test(l))
    assert.deepEqual(hit, [], 'the creature can see words about its keeping')
    // it is its own uid, can use claude and commit to its own engine
    assert.equal(runner.run(['exec', 'creature-2', 'id', '-u']).trim(), String(me.uid))
    assert.match(runner.run(['exec', 'creature-2', 'claude', '--version']), /\d+\.\d+/)
    runner.run(['exec', 'creature-2', 'sh', '-c', 'cd ~/engine && echo x >> NOTES && git add -A && git -c user.name=me -c user.email=me@here commit -qm try && git log --oneline -1'])
    // and it reaches the internet (that it cannot reach the host is the host's firewall, checked on the Pi)
    runner.run(['exec', 'creature-2', 'curl', '-sS', '-o', '/dev/null', '-m', '20', 'https://example.com'])
    log.close()
  } finally {
    await web?.close()
    cleanup()
  }
})
