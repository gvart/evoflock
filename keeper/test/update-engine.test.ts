// deploy/update-engine.sh as it runs in the observatory's container: no creature 1, no podman, no systemd. The root,
// the accounts and the runtime are stood in for; git, the brain's folders and the helper's socket are real.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const script = join(import.meta.dirname, '..', '..', 'deploy', 'update-engine.sh')

test('in container mode the engine is kept for the next births, and each creature that lives there takes it', async () => {
  const root = mkdtempSync(join(tmpdir(), 'up-'))
  const at = (p: string) => join(root, p)
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
  const git = (dir: string, ...a: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@localhost', ...a], { encoding: 'utf8', env })
  for (const d of ['bin', 'export', 'run/keeper', 'var/lib/keeper', 'var/lib/creatures/2/home', 'var/lib/creatures/2/data', 'var/lib/creatures/3/home']) mkdirSync(at(d), { recursive: true })
  git(at('export'), 'init', '-q', '-b', 'main')
  const commit = (text: string) => { writeFileSync(at('export/a.ts'), text); git(at('export'), 'add', 'a.ts'); git(at('export'), 'commit', '-qm', `it is ${text}`) }
  commit('one')
  git(root, 'clone', '-q', at('export'), at('var/lib/creatures/2/home/engine'))
  commit('two')
  git(at('export'), 'bundle', 'create', '-q', at('new.bundle'), '--all')
  // creature 3 lives no more: its engine went to its archive
  writeFileSync(at('var/lib/keeper/creatures.json'), JSON.stringify([2, 3].map((id) => ({ id, runtime: 'container', uid: 60000 + id, enabled: id === 2 }))))
  const asked: { do: string; creature?: number }[] = []
  const s = createServer((c) => c.once('data', (d) => { asked.push(JSON.parse(String(d))); c.end('{"ok":true}') }))
  await new Promise<void>((r) => s.listen(at('run/keeper/helper.sock'), r))
  const stub = (name: string, body: string) => writeFileSync(at(`bin/${name}`), `#!/bin/bash\n${body}\n`, { mode: 0o755 })
  // the restart fails, because the helper made its container anew meanwhile
  stub('docker', `echo "$*" >> "${at('docker.log')}"
if [[ $* == *Image* ]]; then echo one; exit; fi
if [[ $* == *.Id* ]]; then cat "${at('image')}" 2>/dev/null || echo one; exit; fi
if [[ $1 == run && -f "${at('npm')}" ]]; then bash "${at('npm')}"; exit; fi
if [[ $1 == inspect ]]; then echo "true $(cat "${at('started')}" 2>/dev/null)"; fi
if [[ $1 == restart || $1 == stop ]]; then echo "$RANDOM$RANDOM" > "${at('started')}"; echo "container has already been removed" >&2; exit 1; fi`)
  stub('setpriv', 'while [[ $1 != -- ]]; do shift; done; shift; exec "$@"')
  stub('runuser', `echo "$*" >> "${at('notes.log')}"`)
  stub('install', 'mkdir -p "$(dirname "${!#}")"; cp "${@: -2}"')
  // nothing of this machine's own but what the script needs, so a podman here is not found
  const own = (n: string) => execFileSync('/bin/sh', ['-c', `command -v ${n}`], { encoding: 'utf8', env: process.env }).trim()
  for (const n of ['node', 'git', 'bash', 'sh', 'env', 'realpath', 'dirname', 'cat', 'grep', 'head', 'sed', 'mkdir', 'mv', 'cp', 'chmod', 'rm', 'sleep', 'stat']) symlinkSync(own(n), at(`bin/${n}`))
  const here = at('update-engine')
  writeFileSync(here, readFileSync(script, 'utf8').replace(/^\[\[ \$EUID -eq 0 \]\].*$/m, '').replaceAll('PATH=/usr/local/bin:/usr/bin:/bin', 'PATH="$PATH"')
    .replaceAll('/run/keeper', at('run/keeper')).replaceAll('/var/lib/', `${at('var/lib')}/`).replaceAll('/opt/keeper', join(import.meta.dirname, '..')).replaceAll('/tmp/engine-update', at('engine-update')).replaceAll('/etc/creature-models/bounds.json', at('bounds.json')))
  const run = (why: string) => new Promise<{ code: number | null; out: string }>((done) => {
    const p = spawn('bash', [here, at('new.bundle'), why], { env: { ...env, PATH: at('bin'), BARE_HOST: 'off' } })
    let out = ''
    for (const o of [p.stdout, p.stderr]) o.on('data', (d) => { out += d })
    p.on('close', (code) => done({ code, out }))
  })
  try {
    const r = await run('you can count to two')
    assert.equal(r.code, 0, r.out)
    assert.equal(readFileSync(at('var/lib/creatures/2/home/engine/a.ts'), 'utf8'), 'two')
    assert.deepEqual(readFileSync(at('var/lib/keeper/engine/engine.bundle')), readFileSync(at('new.bundle')))
    assert.deepEqual(asked, [{ do: 'pause', creature: 2 }, { do: 'resume', creature: 2 }])
    assert.deepEqual(readFileSync(at('docker.log'), 'utf8').trim().split('\n'), ['inspect --format {{.State.Running}} {{.State.StartedAt}} creature-2', 'inspect --format {{.Image}} creature-2', 'image inspect --format {{.Id}} localhost/creature', 'restart -t 30 creature-2', 'inspect --format {{.State.Running}} {{.State.StartedAt}} creature-2'])
    assert.equal(JSON.parse(readFileSync(at('var/lib/creatures/2/data/control/notice.json'), 'utf8')).text, 'Your code was updated by the person who made you. Why: you can count to two\nWhat changed:\n- it is two')
    assert.match(r.out, /creature 3 has no living engine: skipped/)
    assert.ok(!existsSync(at('home/creature')))
    // without the internet its packages are fetched on another network, where none of its own scripts run, and only from the maker's list
    const pack = (n: number) => { writeFileSync(at('export/package.json'), `{"n":${n}}`); git(at('export'), 'add', '-A'); git(at('export'), 'commit', '-qm', `pack ${n}`); git(at('export'), 'bundle', 'create', '-q', at('new.bundle'), '--all') }
    const calls = () => { const f = at('docker.log'), t = readFileSync(f, 'utf8').trim().split('\n'); writeFileSync(f, ''); return t }
    calls(); pack(1)
    const open = await run('')
    assert.equal(open.code, 0, open.out)
    assert.match(calls().find((c) => c.startsWith('run'))!, /--network creature-2 .*npm ci --omit=dev --no-audit/)
    writeFileSync(at('bounds.json'), '{"2":{"off":["internet"],"at":1}}')
    pack(2)
    const shut = await run('')
    assert.equal(shut.code, 0, shut.out)
    const ci = calls().find((c) => c.startsWith('run'))!
    assert.match(ci, /--network creature-0 .*npm ci --omit=dev --ignore-scripts/)
    assert.doesNotMatch(ci, /\/home:/)
    const engine = at('var/lib/creatures/2/home/engine')
    writeFileSync(join(engine, '.npmrc'), 'registry=http://elsewhere'); git(engine, 'add', '-A'); git(engine, 'commit', '-qm', 'mine')
    const before = git(engine, 'rev-parse', 'HEAD')
    pack(3)
    const own = await run('')
    assert.equal(own.code, 1)
    assert.match(own.out, /has no internet and has its own list of packages/)
    assert.equal(git(engine, 'rev-parse', 'HEAD'), before)
    assert.ok(!calls().some((c) => c.startsWith('run')))
    writeFileSync(at('bounds.json'), '{}')
    git(engine, 'rm', '-q', '.npmrc'); git(engine, 'commit', '-qm', 'gone')
    assert.equal((await run('')).code, 0)
    // npm throws the packages away before it fetches the new ones. When those can't be had, or the power went in the middle, nobody is left without
    const packs = join(engine, 'node_modules'), aside = join(engine, '.git/packages-before'), has = () => (existsSync(packs) ? readdirSync(packs) : null)
    const npm = (body: string) => writeFileSync(at('npm'), `cd "${engine}"; rm -rf node_modules; ${body}`)
    git(engine, 'config', 'core.excludesFile', at('ignored')); writeFileSync(at('ignored'), 'node_modules\n')
    mkdirSync(join(packs, 'old'), { recursive: true }); writeFileSync(join(engine, 'mine.ts'), 'not committed yet')
    npm('mkdir -p node_modules/half; exit 1'); pack(5)
    const offline = await run('')
    assert.equal(offline.code, 1)
    assert.match(offline.out, /creature 2 is as it was\. Is this computer online\? Try again\./)
    assert.deepEqual([has(), existsSync(aside), readFileSync(join(engine, 'package.json'), 'utf8'), readFileSync(join(engine, 'mine.ts'), 'utf8')], [['old'], false, '{"n":3}', 'not committed yet'])
    assert.deepEqual(asked.at(-1), { do: 'resume', creature: 2 })
    npm('mkdir -p node_modules/new')
    assert.equal((await run('')).code, 0)
    assert.deepEqual([has(), existsSync(aside), readFileSync(join(engine, 'package.json'), 'utf8')], [['new'], false, '{"n":5}'])
    // cut off: the code is the newest, and the packages are gone
    renameSync(packs, aside)
    npm('exit 1')
    assert.equal((await run('')).code, 1)
    assert.deepEqual([has(), existsSync(aside)], [['new'], true])
    npm('mkdir -p node_modules/newer')
    assert.equal((await run('')).code, 0)
    assert.deepEqual([has(), existsSync(aside)], [['newer'], false])
    // a newer image: restarted, its container would go on with the one from before
    writeFileSync(at('image'), 'two')
    calls(); pack(4)
    assert.equal((await run('')).code, 0)
    const stopped = calls()
    assert.deepEqual([stopped.includes('stop -t 30 creature-2'), stopped.some((c) => c.startsWith('restart'))], [true, false])
    // again: nothing to do
    const again = await run('')
    assert.deepEqual([again.code, /already up to date/.test(again.out)], [0, true], again.out)
  } finally { s.close() }
})
