// deploy/update-engine.sh as it runs in the observatory's container: no creature 1, no podman, no systemd. The root,
// the accounts and the runtime are stood in for; git, the brain's folders and the helper's socket are real.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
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
  stub('docker', `echo "$*" >> "${at('docker.log')}"; [[ $1 != inspect ]] || echo true`)
  stub('setpriv', 'while [[ $1 != -- ]]; do shift; done; shift; exec "$@"')
  stub('runuser', `echo "$*" >> "${at('notes.log')}"`)
  stub('install', 'mkdir -p "$(dirname "${!#}")"; cp "${@: -2}"')
  // nothing of this machine's own but what the script needs, so a podman here is not found
  const own = (n: string) => execFileSync('/bin/sh', ['-c', `command -v ${n}`], { encoding: 'utf8', env: process.env }).trim()
  for (const n of ['node', 'git', 'bash', 'sh', 'env', 'realpath', 'dirname', 'cat', 'grep', 'head', 'sed', 'mkdir', 'cp', 'chmod', 'rm']) symlinkSync(own(n), at(`bin/${n}`))
  const here = at('update-engine')
  writeFileSync(here, readFileSync(script, 'utf8').replace(/^\[\[ \$EUID -eq 0 \]\].*$/m, '').replaceAll('PATH=/usr/local/bin:/usr/bin:/bin', 'PATH="$PATH"')
    .replaceAll('/run/keeper', at('run/keeper')).replaceAll('/var/lib/', `${at('var/lib')}/`).replaceAll('/opt/keeper', join(import.meta.dirname, '..')).replaceAll('/tmp/engine-update', at('engine-update')))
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
    assert.deepEqual(readFileSync(at('docker.log'), 'utf8').trim().split('\n'), ['inspect --format {{.State.Running}} creature-2', 'restart -t 30 creature-2'])
    assert.equal(JSON.parse(readFileSync(at('var/lib/creatures/2/data/control/notice.json'), 'utf8')).text, 'Your code was updated by the person who made you. Why: you can count to two\nWhat changed:\n- it is two')
    assert.match(r.out, /creature 3 has no living engine: skipped/)
    assert.ok(!existsSync(at('home/creature')))
    // again: nothing to do
    const again = await run('')
    assert.deepEqual([again.code, /already up to date/.test(again.out)], [0, true], again.out)
  } finally { s.close() }
})
