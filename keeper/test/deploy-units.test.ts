import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FIRST_UID, MAX_CREATURES } from '../src/creatures.ts'
import { PI_BIN } from '../src/minds.ts'

const deploy = join(import.meta.dirname, '..', '..', 'deploy')
test('every unit a deploy script installs is in the repo', () => {
  for (const script of ['upgrade-host.sh', 'install.sh']) {
    const loops = [...readFileSync(join(deploy, script), 'utf8').matchAll(/^for u in ([\w -]+); do$/gm)]
    assert.ok(loops.length > 0, script)
    for (const m of loops) for (const u of m[1]!.trim().split(/\s+/)) assert.ok(existsSync(join(deploy, 'systemd', `${u}.service`)), `${script}: ${u}.service`)
  }
})

const text = (...p: string[]) => readFileSync(join(deploy, ...p), 'utf8')
test('a creature that is started by hand falls back to the engine it was installed with, too', () => {
  const s = text('install.sh')
  const tag = s.indexOf('as_creature git -C /home/creature/engine tag -f last-good\n')
  assert.ok(tag > s.indexOf('fetch -q --tags /tmp/engine.bundle'), 'after the tags of the bundle came')
})

test('creatures in containers reach the board and the relay on this host, and nothing else', () => {
  const input = text('container', 'firewall.nft').split('chain input {')[1]!.split('chain forward')[0]!
  assert.deepEqual([...input.matchAll(/^\s*ip saddr 10\.90\.0\.0\/16 (.*)$/gm)].map((m) => m[1]), ['udp dport 53 accept', 'tcp dport 53 accept', 'tcp dport { 8090, 8091 } accept', 'drop'])
  // nobody else reaches those two, and nothing else is closed to anybody: the machine is only reached over the network
  assert.deepEqual(input.split('\n').map((l) => l.trim()).filter((l) => l && !/^(#|ip saddr 10\.90\.|[{}])/.test(l)), ['type filter hook input priority -10; policy accept;', 'iifname != "lo" tcp dport { 8090, 8091 } drop'])
  assert.ok(input.indexOf('iifname') > input.lastIndexOf('10.90.0.0/16 drop'))
})

test('new firewall rules are checked before they are kept, and loaded over the old ones, never after taking those away', () => {
  assert.match(text('container', 'firewall.nft'), /^table inet creatures\ndelete table inet creatures\ntable inet creatures \{$/m)
  assert.match(text('systemd', 'creatures-firewall.service'), /^ExecReload=\/usr\/sbin\/nft -f \/etc\/creatures\/firewall\.nft$/m)
  const host = text('upgrade-host.sh')
  assert.match(host, /^if nft -c -f "\$stage\/deploy\/container\/firewall\.nft"; then$/m)
  assert.match(host, /systemctl reload-or-restart creatures-firewall\.service/)
  assert.doesNotMatch(host, /systemctl (restart|stop) creatures-firewall/)
})

test('the relay is in no group but its own, holds little memory, and writes only what was spent, for itself alone', () => {
  const unit = text('systemd', 'keeper-relay.service').split('\n')
  for (const line of ['User=keeper-relay', 'Group=keeper-relay', 'NoNewPrivileges=yes', 'ProtectSystem=strict', 'ProtectHome=yes', 'PrivateTmp=yes', 'MemoryMax=512M', 'StateDirectory=keeper-relay', 'StateDirectoryMode=0700', 'UMask=0077', 'ExecStart=/usr/bin/node /opt/keeper-relay/main-relay.ts'])
    assert.ok(unit.includes(line), line)
  assert.ok(!unit.some((l) => /^(ReadWritePaths|SupplementaryGroups|EnvironmentFile)=/.test(l)))
  // a clock that is not set yet would count for the wrong day; the relay compares it too
  for (const k of ['After', 'Wants']) assert.ok(unit.some((l) => l.startsWith(`${k}=`) && l.split(/[= ]/).includes('time-sync.target')), k)
  const host = text('upgrade-host.sh')
  assert.match(host, /useradd --system --user-group .*keeper-relay$/m)
  assert.doesNotMatch(host, /(--groups|-G|usermod).*keeper-relay/)
  assert.match(host, /^install -d -m 0750 -o root -g keeper-relay \/etc\/creature-models$/m)
})

test('the relay gets its own copy of the code it runs, since it cannot read the keeper\'s', () => {
  const src = join(deploy, '..', 'keeper', 'src')
  const need = new Set(['main-relay'])
  for (const f of need) for (const m of readFileSync(join(src, `${f}.ts`), 'utf8').matchAll(/from '\.\/([\w-]+)\.ts'/g)) need.add(m[1]!)
  for (const script of ['install.sh', 'update-keeper.sh']) {
    const m = /^ *install -m 0640 -o root -g keeper-relay "\$stage\/keeper\/src\/"\{([\w,-]+)\}\.ts "\$stage\/keeper\/package\.json" \/opt\/keeper-relay\/$/m.exec(text(script))
    assert.ok(m, script)
    assert.deepEqual(m[1]!.split(',').sort(), [...need].sort(), script)
  }
})

test('the relay as it is started: it makes its file for itself alone, and without a place for it, it still runs for the models without a price', async (t) => {
  const run = async (state: string) => {
    const child = spawn('bash', ['-c', `umask 0077; exec "${process.execPath}" "${join(deploy, '..', 'keeper', 'src', 'main-relay.ts')}"`], { env: { PATH: process.env.PATH, RELAY_PORT: '0', RELAY_HOST: '127.0.0.1', STATE_DIRECTORY: state }, stdio: ['ignore', 'pipe', 'pipe'] })
    let err = ''
    child.stderr.on('data', (d) => { err += d })
    try {
      const port = /listening on (\d+)/.exec(String((await once(child.stdout, 'data'))[0]))?.[1]
      return { status: (await fetch(`http://127.0.0.1:${port}/v1/left`)).status, err }
    } finally { child.kill('SIGTERM'); assert.deepEqual(await once(child, 'exit'), [0, null]) }
  }
  const state = mkdtempSync(join(tmpdir(), 'state-'))
  t.after(() => rmSync(state, { recursive: true, force: true }))
  assert.equal((await run(state)).status, 401)
  assert.equal(statSync(join(state, 'spend.db')).mode & 0o777, 0o600)
  const none = await run(join(state, 'none'))
  assert.equal(none.status, 401)
  assert.match(none.err, /what was spent cannot be opened/)
})

test('an update starts the relay in every mode; in containers it has one of its own, and is not in the observatory\'s', () => {
  const extra = [...text('update-keeper.sh').matchAll(/extra=\(([^)]*)\)/g)].map((m) => m[1]!)
  assert.equal(extra.length, 2)
  for (const e of extra) assert.match(e, /\bkeeper-relay\b/)
  const entry = text('container', 'observatory-entry.sh')
  // before anything of the observatory's: this container has none of it
  assert.match(entry, /^if \[\[ \$\{1:-\} == relay \]\]; then\n  install -d -m 0700 -o keeper-relay -g keeper-relay \/var\/lib\/keeper-relay\n  umask 0077\n  exec setpriv --reuid=keeper-relay --regid=keeper-relay --clear-groups --no-new-privs env -i PATH="\$PATH" RELAY_HOST="\$RELAY_HOST" RELAY_PORT="\$RELAY_PORT" node \/opt\/keeper\/src\/main-relay\.ts\nfi$/m)
  assert.ok(entry.indexOf('== relay') < entry.indexOf('WEB_PASSWORD_HASH'))
  assert.equal(entry.split('main-relay').length, 2, 'two of them would open the count twice')
  assert.match(entry, /^install -d -m 0750 -o root -g keeper-relay \/etc\/creature-models$/m)
  assert.match(text('..', 'compose.yaml'), /- \/etc\/creature-models:\/etc\/creature-models$/m)
  // the accounts for creatures: closed to all but root in every mode, and not there for the relay
  for (const f of [entry, text('upgrade-host.sh')]) assert.match(f, /^install -d -m 0700 -o root -g root \/etc\/creature-accounts$/m)
  const [observatory, relay] = text('..', 'compose.yaml').split(/^  relay:$/m)
  assert.match(observatory!, /- \/etc\/creature-accounts:\/etc\/creature-accounts$/m)
  assert.doesNotMatch(relay!, /creature-accounts/)
  // the helper's socket and the board's tokens are for the keeper's group, also those an earlier start left to root's
  assert.match(entry, /^setpriv --regid=keeper --keep-groups node .*main-helper\.ts &$/m)
  assert.match(entry, /^find "\$KEEPER_DATA" .*-user root -group root -exec chgrp -h keeper \{\} \+$/m)
  assert.match(text('container', 'Observatory.Containerfile'), /useradd .*keeper-relay/)
})

test('the program for other models: from one lockfile, with everything it pulls in, without package scripts, on the host and in both images', () => {
  const files = { host: text('upgrade-host.sh'), creature: text('container', 'Containerfile'), all: text('container', 'Observatory.Containerfile') }
  const from = { host: '"$stage/deploy/container/pi/"{package,package-lock}.json "$new"', creature: 'COPY pi/ /opt/pi/', all: 'COPY deploy/container/pi/ /opt/pi/' }
  for (const [name, s] of Object.entries(files)) {
    assert.ok(s.includes(from[name as keyof typeof from]), name)
    assert.equal(s.split(`npm ci --prefix ${name === 'host' ? '"$new"' : '/opt/pi'} --ignore-scripts --omit=dev `).length, 2, name)
    assert.doesNotMatch(s, /pi-coding-agent|npm (i|install|add) [^\n]*(\/opt\/pi|\$new)/, `${name}: nothing beside the lockfile says what is installed`)
    assert.match(s, /chmod -R a\+rX/, name)
  }
  const [pkg, lock] = ['package.json', 'package-lock.json'].map((f) => JSON.parse(text('container', 'pi', f)))
  assert.deepEqual(pkg.dependencies, { '@earendil-works/pi-coding-agent': '1.11.0' })
  assert.deepEqual(lock.packages[''].dependencies, pkg.dependencies)
  assert.equal(lock.packages['node_modules/@earendil-works/pi-coding-agent'].version, '1.11.0')
  for (const [at, p] of Object.entries<{ integrity?: string; resolved?: string }>(lock.packages)) {
    if (at) assert.ok(/^sha512-/.test(p.integrity ?? '') && p.resolved?.startsWith('https://registry.npmjs.org/'), at)
  }
  // an image with an old lockfile in it is built again
  assert.match(files.host, /^sum=\$\(cat "\$stage\/deploy\/container\/Containerfile" "\$stage\/deploy\/container\/pi\/"\* \| sha256sum \| cut -c1-16\)$/m)
  assert.equal(PI_BIN, '/opt/pi/node_modules/.bin/pi')
  assert.doesNotMatch(text('systemd', 'creature.service'), /PI_BIN/, 'only a creature with such a model has it, in its env file')
})

test('the test of a model has an account of its own, in no other group', () => {
  assert.match(text('upgrade-host.sh'), /useradd --system --user-group --no-create-home --home-dir \/nonexistent --shell \/usr\/sbin\/nologin keeper-probe$/m)
  assert.match(text('container', 'Observatory.Containerfile'), /useradd .*--gid 70003 --home-dir \/nonexistent --shell \/usr\/sbin\/nologin keeper-probe /)
  for (const f of ['install.sh', 'upgrade-host.sh']) assert.doesNotMatch(text(f), /(--groups|-G|usermod).*keeper-probe/)
})

test('the accounts in the observatory image have ids of our own: no system gives them out, and no creature has them', () => {
  const image = text('container', 'Observatory.Containerfile')
  const ids = ['keeper', 'keeper-relay', 'keeper-probe', 'creature'].map((n) => {
    const m = new RegExp(`groupadd --gid (\\d+) ${n} && useradd [^\\n]*--uid (\\d+) --gid (\\d+) [^\\n]* ${n} \\\\$`, 'm').exec(image)
    assert.ok(m, n)
    assert.deepEqual([m[2], m[3]], [m[1], m[1]], n)
    return Number(m[1])
  })
  assert.equal(new Set(ids).size, 4)
  // to 60000 users and services, then the creatures and systemd to 65535; from 100000 on the ranges of containers
  for (const id of ids) assert.ok(id > 65535 && id < 100000 && id > FIRST_UID + MAX_CREATURES, String(id))
})

test('an earlier image\'s numbers are handed over until none is left: by number, links themselves, never a creature\'s own files or its home', () => {
  // no dash before the random part: with an R there it would be read as chown's -R below
  const root = mkdtempSync(join(tmpdir(), 'ids'))
  const bin = join(root, 'bin'), at = (p: string) => join(root, p)
  for (const d of ['bin', 'keeper', 'creature', 'creatures/2/data', 'creatures/2/home', 'creatures/3', 'lives']) mkdirSync(at(d), { recursive: true })
  // stands in for the disk: under each folder the numbers it still has; `late`: one more appears after the first hand-over there
  const run = (has: Record<string, string>, late: Record<string, string> = {}) => {
    rmSync(at('disk'), { recursive: true, force: true }); mkdirSync(at('disk'))
    const key = (p: string) => p.replaceAll('/', '_')
    for (const [p, n] of Object.entries(has)) writeFileSync(at(`disk/${key(p)}`), `${n}\n`)
    for (const [p, n] of Object.entries(late)) writeFileSync(at(`disk/late-${key(p)}`), `${n}\n`)
    const name = `p=\${p#${root}/}; p=${at('disk')}/`
    writeFileSync(join(bin, 'find'), `#!/bin/bash\np=$1; ${name}$([[ $* == *%U* ]] && echo u:)\${p//\\//_}$([[ $* == *-maxdepth* ]] && echo .)\ncat "$p" 2>/dev/null || true\n`, { mode: 0o755 })
    writeFileSync(join(bin, 'chown'), `#!/bin/bash\necho "$*" >> "${at('log')}"\np=\${!#}; ${name}$([[ $* == *--from=:* ]] || echo u:)\${p//\\//_}$([[ $* == *' -R '* ]] || echo .)\nrm -f "$p"; mv "\${p/disk\\//disk/late-}" "$p" 2>/dev/null || true\n`, { mode: 0o755 })
    rmSync(at('log'), { force: true })
    const r = spawnSync('bash', [join(deploy, 'container', 'observatory-ids.sh')], { encoding: 'utf8', env: { PATH: `${bin}:${process.env.PATH}`, KEEPER_DATA: at('keeper'), CREATURE_DATA: at('creature'), CREATURES_DIR: at('creatures'), LIVES_DIR: at('lives') } })
    assert.equal(r.status, 0, r.stderr)
    return existsSync(at('log')) ? readFileSync(at('log'), 'utf8').trim().split('\n').map((l) => l.replaceAll(`${root}/`, '')) : []
  }
  const all = { 'creatures/2.': '999', 'creatures/2/data': '999', 'creatures/3.': '999', lives: '999', creature: '998', 'u:creature': '998', 'u:keeper': '999', keeper: '999' }
  assert.deepEqual(run(all), [
    '-h --from=:999 :keeper creatures/2', '-h --from=:999 :keeper -R creatures/2/data', '-h --from=:999 :keeper creatures/3', '-h --from=:999 :keeper -R lives',
    '-h --from=:998 :creature -R creature', '-h --from=998 creature -R creature',
    '-h --from=999 keeper -R keeper', '-h --from=:999 :keeper -R keeper',
  ])
  assert.deepEqual(run({}), [], 'nothing has an earlier number')
  // the observatory's own folder is long today's: a backup put back beside it, and one with two earlier images behind it
  assert.deepEqual(run({ 'creatures/2/data': '997\n999' }), ['-h --from=:997 :keeper -R creatures/2/data', '-h --from=:999 :keeper -R creatures/2/data'])
  // awake, it made a file with the earlier group meanwhile
  assert.deepEqual(run({ 'creatures/2/data': '999' }, { 'creatures/2/data': '999' }), ['-h --from=:999 :keeper -R creatures/2/data', '-h --from=:999 :keeper -R creatures/2/data'])
  // somebody lives in the first creature's folder: it is theirs
  writeFileSync(at('creature/brain.db'), '')
  assert.ok(!run(all).some((l) => l.endsWith(' creature')))
  const entry = text('container', 'observatory-entry.sh')
  assert.ok(entry.indexOf('\nobservatory-ids\n') > 0 && entry.indexOf('\nobservatory-ids\n') < entry.indexOf('\ninstall -d'), 'before the top folders get their owner of today')
})

test('the observatory container: a time zone from its env file is kept; none, or one it does not know, is said in the log and is UTC', () => {
  const example = text('container', 'observatory.env.example')
  assert.match(example, /^#.*Europe\/Berlin.*\n(#.*\n)*TZ=$/m)
  assert.match(text('container', 'Observatory.Containerfile'), /apt-get install .*\btzdata\b/)
  const entry = text('container', 'observatory-entry.sh')
  const block = /^if \[\[ .*TZ[^]*?^fi$/m.exec(entry)?.[0]
  assert.ok(block && entry.indexOf(block) < entry.indexOf('runuser'), 'before anything is started')
  const run = (TZ?: string) => {
    const r = spawnSync('bash', ['--norc', '-euo', 'pipefail', '-c', `${block}\necho "zone:\${TZ-none}"`], { encoding: 'utf8', env: { PATH: process.env.PATH, ...(TZ === undefined ? {} : { TZ }) } })
    return [r.stdout.trim(), r.stderr.trim()]
  }
  assert.deepEqual(run('Europe/Berlin'), ['zone:Europe/Berlin', ''])
  for (const bad of [undefined, '', 'Europe/Berlim', 'Europe', '"Europe/Berlin"', '/Europe/Berlin', 'Factory', 'posixrules', '../../../etc/passwd', '+02:00', ' ']) {
    const [out, err] = run(bad)
    assert.equal(out, 'zone:none', bad)
    assert.match(err!, /TZ.*observatory\.env.*UTC/, bad)
  }
})

/** Runs one section of upgrade-host.sh with its paths under `root` and stand-ins for the commands it calls. */
function section(name: string, stubs: Record<string, string>, root = mkdtempSync(join(tmpdir(), 'host-'))) {
  const bin = join(root, 'bin')
  mkdirSync(bin, { recursive: true }); mkdirSync(join(root, 'opt'), { recursive: true })
  for (const [cmd, body] of Object.entries({ timeout: 'while [[ $1 == -* ]]; do shift; done; shift; exec "$@"', sleep: ':', ...stubs })) writeFileSync(join(bin, cmd), `#!/bin/bash\n${body}\n`, { mode: 0o755 })
  const body = text('upgrade-host.sh').split(`say "${name}"\n`)[1]!.split('\nsay "')[0]!.replaceAll('/opt/pi', join(root, 'opt', 'pi'))
  const r = spawnSync('bash', ['-c', `set -euo pipefail\nstage=${join(deploy, '..')}\nmissing=()\n${body}\necho "missing: \${missing[*]-}"`], { encoding: 'utf8', env: { PATH: `${bin}:${process.env.PATH}`, ROOT: root } })
  return { root, ...r }
}

test('a failed download of the program is said and does not stop the upgrade; it is tried again, and not when it is there', () => {
  const name = 'program for other models'
  const bad = section(name, { npm: 'mkdir -p "$3/node_modules"; exit 1' })
  assert.equal(bad.status, 0, bad.stderr)
  assert.match(bad.stderr, /could not be downloaded/)
  assert.match(bad.stdout, /missing: .+/)
  assert.deepEqual(readdirSync(join(bad.root, 'opt')), [], 'no half of it is left')
  const npm = 'echo "$@" >> "$ROOT/npm.log"; umask 077; mkdir -p "$3/node_modules/.bin"; echo > "$3/node_modules/.bin/pi"; chmod 700 "$3/node_modules/.bin/pi"'
  for (let i = 0; i < 2; i++) {
    const ok = section(name, { npm }, bad.root)
    assert.equal(ok.status, 0, ok.stderr)
    assert.match(ok.stdout, /missing: $/m)
  }
  const runs = () => readFileSync(join(bad.root, 'npm.log'), 'utf8').trim().split('\n').length
  assert.equal(runs(), 1)
  assert.deepEqual(readdirSync(join(bad.root, 'opt')), ['pi'])
  for (const p of ['', 'node_modules/.bin/pi']) assert.equal(statSync(join(bad.root, 'opt', 'pi', p)).mode & 0o055, 0o055, 'everyone can read and run it')
  // installed from another lockfile: only what it pulls in changed
  const lock = join(bad.root, 'opt', 'pi', 'package-lock.json')
  assert.equal(readFileSync(lock, 'utf8'), text('container', 'pi', 'package-lock.json'))
  writeFileSync(lock, '{}')
  assert.equal(section(name, { npm }, bad.root).status, 0)
  assert.deepEqual([runs(), readFileSync(lock, 'utf8') === text('container', 'pi', 'package-lock.json')], [2, true])
})

test('one lost connection does not leave a computer without the program', () => {
  const npm = 'echo >> "$ROOT/tries"; [[ $(wc -l < "$ROOT/tries") -gt 1 ]] || exit 1; mkdir -p "$3/node_modules/.bin"; echo > "$3/node_modules/.bin/pi"; chmod 755 "$3/node_modules/.bin/pi"'
  const r = section('program for other models', { npm })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /missing: $/m)
  assert.deepEqual(readdirSync(join(r.root, 'opt')), ['pi'])
})

test('the program is replaced without a moment to lose it: an old one stays until the new one is in place, and left-overs go', () => {
  const root = mkdtempSync(join(tmpdir(), 'host-'))
  const opt = join(root, 'opt')
  const old = (dir: string) => { mkdirSync(join(opt, dir, 'node_modules', '.bin'), { recursive: true }); writeFileSync(join(opt, dir, 'old'), '') }
  const name = 'program for other models'
  const npm = 'mkdir -p "$3/node_modules/.bin"; echo > "$3/node_modules/.bin/pi"; chmod 755 "$3/node_modules/.bin/pi"'
  // stopped in the middle of a download, and in the middle of the swap
  old('pi.abc123'); old('pi.old')
  const failed = section(name, { npm: 'exit 1' }, root)
  assert.equal(failed.status, 0, failed.stderr)
  assert.deepEqual([readdirSync(opt), existsSync(join(opt, 'pi', 'old'))], [['pi'], true], 'the old one is back')
  // the new one cannot be put in place
  const mv = 'if [[ $1 == *pi.?????? ]]; then exit 1; fi; exec /bin/mv "$@"'
  const stuck = section(name, { npm, mv }, root)
  assert.equal(stuck.status, 0, stuck.stderr)
  assert.deepEqual([readdirSync(opt), existsSync(join(opt, 'pi', 'old')), /missing: .+/.test(stuck.stdout)], [['pi'], true, true])
  rmSync(join(root, 'bin', 'mv'))
  const ok = section(name, { npm }, root)
  assert.equal(ok.status, 0, ok.stderr)
  assert.deepEqual([readdirSync(opt), existsSync(join(opt, 'pi', 'old'))], [['pi'], false])
})

test('an image that cannot be built whole: the one that is there stays; without one it is built without the program, and tried again next time', () => {
  const run = (exists: boolean, builds: string, more: Record<string, string> = {}) => {
    const r = section('creature image', { ...more, podman: `echo "$@" >> "$ROOT/podman.log"\ncase "$1 $2" in "image inspect") exit 1;; "image exists") exit ${exists ? 0 : 1};; build*) ${builds};; esac` })
    return { ...r, log: readFileSync(join(r.root, 'podman.log'), 'utf8').split('\n').filter((l) => l.startsWith('build')) }
  }
  const whole = run(false, 'exit 0')
  assert.deepEqual([whole.status, whole.log.length], [0, 1], whole.stderr)
  const again = run(false, '[[ $(grep -c ^build "$ROOT/podman.log") -gt 1 ]]')
  assert.deepEqual([again.status, again.log.length, /PI=no/.test(again.log.join())], [0, 2, false], again.stderr)
  assert.match(again.stdout, /missing: $/m, 'one lost connection')
  // the real one, with a second in place of its minutes
  const stood = run(false, '[[ $(grep -c ^build "$ROOT/podman.log") -gt 1 ]] || exec sleep 60', { sleep: '[[ $1 == 5 ]] || exec /bin/sleep "$@"', timeout: '[[ $1 == --kill-after=* && $2 == *m ]] || exit 9; exec /usr/bin/timeout "$1" 1 "${@:3}"' })
  assert.deepEqual([stood.status, stood.log.length, /PI=no/.test(stood.log.join())], [0, 2, false], stood.stderr)
  const kept = run(true, 'exit 1')
  assert.deepEqual([kept.status, kept.log.length], [0, 2], kept.stderr)
  assert.match(kept.stderr, /stays as it was/)
  const without = run(false, 'case "$*" in *PI=no*) exit 0;; *) exit 1;; esac')
  assert.deepEqual([without.status, without.log.length], [0, 3], without.stderr)
  assert.match(without.log[2]!, /creature\.sum=\S+-without /)
  assert.match(without.stdout, /missing: .+/)
  assert.notEqual(run(false, 'exit 1').status, 0, 'no image at all is still an error')
})

/** Runs old-images.sh with a pretended runtime. `images`: id, name ("-" for none) and whether it has our mark; `used`: ids. */
function oldImages(o: { images: [string, string, boolean][]; used?: string[]; /** those of agents that are only just made anew */ usedAtFirst?: string[]; creatures?: object[]; onTask?: Record<number, object>; running?: number[]; /** the stopped containers of agents that are away, with the image each was made from */ left?: Record<number, string>; docker?: boolean }) {
  const root = mkdtempSync(join(tmpdir(), 'images-')), bin = join(root, 'bin'), keeper = join(root, 'keeper')
  mkdirSync(bin); mkdirSync(keeper)
  writeFileSync(join(keeper, 'creatures.json'), JSON.stringify(o.creatures ?? [{ id: 2, enabled: true }]))
  for (const [id, t] of Object.entries(o.onTask ?? {})) { mkdirSync(join(keeper, 'creatures', id), { recursive: true }); writeFileSync(join(keeper, 'creatures', id, 'on-task.json'), JSON.stringify(t)) }
  const none = o.images.filter(([, n, ours]) => n === '-' && ours).map(([id]) => `sha256:${id} -`), ours = o.images.filter(([, n]) => n.startsWith('localhost/creature:')).map(([id, n]) => `sha256:${id} ${n}`)
  writeFileSync(join(bin, o.docker ? 'docker' : 'podman'), `#!/bin/bash
echo "$*" >> ${root}/log
case "$*" in
  "image inspect"*) echo "${o.docker ? 'sha256:' : ''}new" ;;
  *dangling=true*label=creature.sum*) printf '%s\\n' ${none.map((l) => `'${l}'`).join(' ')} ;;
  *reference=localhost/creature*) printf '%s\\n' ${ours.map((l) => `'${l}'`).join(' ')} ;;
  "inspect --format {{.Image}} "*) case "$*" in ${Object.entries(o.left ?? {}).map(([id, image]) => `*creature-${id}) [[ ! -e ${root}/rm-${id} ]] && echo "${o.docker ? 'sha256:' : ''}${image}" ;;`).join(' ')} *) exit 1 ;; esac ;;
  "rm creature-"*) touch "${root}/rm-\${2##*-}" ;;
  "ps -aq --filter ancestor="*) ${Object.entries(o.left ?? {}).map(([id, image]) => `[[ -e ${root}/rm-${id} || $* != *"=${image}" ]] || echo c${id};`).join(' ')} for u in ${(o.used ?? []).join(' ')}; do [[ $* != *"=$u" ]] || echo c1; done; [[ -e ${root}/slept ]] || for u in ${(o.usedAtFirst ?? []).join(' ')}; do [[ $* != *"=$u" ]] || echo c2; done ;;
  inspect*) for r in ${(o.running ?? [2]).join(' ')}; do [[ $* != *"creature-$r" ]] || { echo "true then"; exit; }; done; echo "false then" ;;
  "image rm "*) ;;
  *) echo "what? $*" >&2; exit 9 ;;
esac
`, { mode: 0o755 })
  writeFileSync(join(bin, 'sleep'), `#!/bin/bash\ntouch ${root}/slept\n`, { mode: 0o755 })
  // a podman of this computer is not asked
  const body = text('old-images.sh').replace('/var/lib/keeper', keeper).replace('command -v podman', `[[ -e ${bin}/podman ]]`)
  const r = spawnSync('bash', ['-c', body], { encoding: 'utf8', env: { PATH: `${bin}:${process.env.PATH}` } })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stderr, '')
  return { out: r.stdout, gone: readFileSync(join(root, 'log'), 'utf8').split('\n').filter((l) => /(^| )rm |prune/.test(l)) }
}

test('after an update the image of earlier versions goes: only ours, only unused, and only when everybody runs again', () => {
  const recipe = (c: string) => `localhost/creature:${c.repeat(16)}`
  // on the system: the ones that lost their name to the new one
  assert.deepEqual(oldImages({ images: [['new', 'localhost/creature:latest', true], ['old', '-', true], ['older', '-', true], ['theirs', '-', false], ['named', 'localhost/creature:mine', true]] }).gone, ['image rm old', 'image rm older'])
  // in the house's container: the ones with another recipe
  assert.deepEqual(oldImages({ docker: true, images: [['new', 'localhost/creature:latest', false], ['new', recipe('b'), false], ['old', recipe('a'), false], ['theirs', '-', false]] }).gone, [`image rm ${recipe('a')}`])
  const images: [string, string, boolean][] = [['new', 'localhost/creature:latest', true], ['old', '-', true], ['older', '-', true]]
  assert.deepEqual(oldImages({ images, used: ['old'] }).gone, ['image rm older'], 'one that a container uses stays')
  assert.deepEqual(oldImages({ images, usedAtFirst: ['old', 'older'] }).gone, ['image rm old', 'image rm older'], 'its container of before is there until it is made anew')
  const three = [{ id: 2, enabled: true }, { id: 3, enabled: true }, { id: 4, enabled: false }]
  const waits = oldImages({ images, creatures: three })
  assert.deepEqual([waits.gone, /not everybody runs again/.test(waits.out)], [[], true])
  assert.equal(oldImages({ images, creatures: three, onTask: { 3: { gone: false } } }).gone.length, 0)
  assert.equal(oldImages({ images, creatures: three, onTask: { 3: { gone: true } } }).gone.length, 2, 'one that nobody called is not waited for')
  // it rests in a container of the image from before, which would hold that image until an update after its next task
  for (const docker of [false, true]) {
    const own: [string, string, boolean][] = docker ? [['new', recipe('b'), false], ['old', recipe('a'), false]] : images.slice(0, 2)
    const away = { images: own, docker, creatures: [{ id: 2, enabled: true }, { id: 3, enabled: true }, { id: 5, enabled: true }], onTask: { 3: { gone: true }, 5: { gone: true } } }
    assert.deepEqual(oldImages({ ...away, left: { 3: 'old', 5: 'new' } }).gone, ['rm creature-3', `image rm ${docker ? recipe('a') : 'old'}`], 'only the container of before goes, then its image')
    assert.deepEqual(oldImages({ ...away, left: { 3: 'old' }, running: [] }).gone, [], 'nothing goes while somebody does not run')
  }
  assert.deepEqual(oldImages({ images: [['new', 'localhost/creature:latest', true]] }), { out: '', gone: [] })
})

test('no script of ours clears away images in general', () => {
  for (const f of readdirSync(deploy, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.sh') && !f.includes('node_modules'))) assert.doesNotMatch(text(f), /\b(image|system|container|volume|builder) prune\b/, f)
})

test('too little room is said before anything is changed: more is needed when the agents’ image is made anew', () => {
  const room = (kb: number, same: boolean) => {
    const bin = mkdtempSync(join(tmpdir(), 'room-')), stage = join(deploy, '..')
    writeFileSync(join(bin, 'df'), `#!/bin/bash\nprintf 'Filesystem 1024-blocks Used Available Capacity Mounted on\\n/dev/root 30000000 1 ${kb} 90%% /\\n'\n`, { mode: 0o755 })
    writeFileSync(join(bin, 'podman'), `#!/bin/bash\n[[ $1 != info ]] || { echo /nowhere/yet; exit; }\n${same ? `cat "${stage}/deploy/container/Containerfile" "${stage}/deploy/container/pi/"* | sha256sum | cut -c1-16` : 'exit 1'}\n`, { mode: 0o755 })
    const r = spawnSync('bash', [join(deploy, 'enough-room.sh'), stage], { encoding: 'utf8', env: { PATH: `${bin}:${process.env.PATH}` } })
    return [r.status, r.stdout.trim()]
  }
  assert.deepEqual(room(4_000_000, false), [0, ''])
  assert.deepEqual(room(2_540_000, false), [3, 'The disk has only 2.5 GB free, and this needs 4 GB. Make some room on it and try again. Nothing was changed.'])
  assert.deepEqual(room(2_540_000, true), [0, ''])
  assert.equal(room(900_000, true)[0], 3)
  const order = text('from-app.sh')
  assert.ok(order.indexOf('enough-room.sh') < order.indexOf('apt-get update'), 'before anything is installed')
  assert.ok(order.indexOf('old-images.sh') > order.indexOf('update-keeper.sh'), 'after all of the update')
})

test('the firewall comes before the network without waiting for the basic system, which waits for the network where cloud-init is', () => {
  const unit = text('systemd', 'creatures-firewall.service')
  assert.match(unit, /^Before=.*\bnetwork-pre\.target\b/m)
  assert.match(unit, /^DefaultDependencies=no$/m)
  assert.match(unit, /^After=.*\bnftables\.service\b/m, 'the rules of nftables.service may begin by clearing all others')
})
