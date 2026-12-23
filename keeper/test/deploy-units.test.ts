import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const deploy = join(import.meta.dirname, '..', '..', 'deploy')
test('every unit a deploy script installs is in the repo', () => {
  for (const script of ['upgrade-host.sh', 'install.sh']) {
    const loops = [...readFileSync(join(deploy, script), 'utf8').matchAll(/^for u in ([\w -]+); do$/gm)]
    assert.ok(loops.length > 0, script)
    for (const m of loops) for (const u of m[1]!.trim().split(/\s+/)) assert.ok(existsSync(join(deploy, 'systemd', `${u}.service`)), `${script}: ${u}.service`)
  }
})

const text = (...p: string[]) => readFileSync(join(deploy, ...p), 'utf8')
test('creatures in containers reach the board and the relay on this host, and nothing else', () => {
  const input = text('container', 'firewall.nft').split('chain input {')[1]!.split('chain forward')[0]!
  assert.deepEqual([...input.matchAll(/^\s*ip saddr 10\.90\.0\.0\/16 (.*)$/gm)].map((m) => m[1]), ['udp dport 53 accept', 'tcp dport 53 accept', 'tcp dport { 8090, 8091 } accept', 'drop'])
})

test('the relay is in no group but its own, holds little memory, and writes nothing', () => {
  const unit = text('systemd', 'keeper-relay.service').split('\n')
  for (const line of ['User=keeper-relay', 'Group=keeper-relay', 'NoNewPrivileges=yes', 'ProtectSystem=strict', 'ProtectHome=yes', 'PrivateTmp=yes', 'MemoryMax=512M', 'ExecStart=/usr/bin/node /opt/keeper-relay/main-relay.ts'])
    assert.ok(unit.includes(line), line)
  assert.ok(!unit.some((l) => /^(ReadWritePaths|SupplementaryGroups|EnvironmentFile)=/.test(l)))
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

test('an update starts the relay in every mode, and so does the observatory in a container', () => {
  const extra = [...text('update-keeper.sh').matchAll(/extra=\(([^)]*)\)/g)].map((m) => m[1]!)
  assert.equal(extra.length, 2)
  for (const e of extra) assert.match(e, /\bkeeper-relay\b/)
  const entry = text('container', 'observatory-entry.sh')
  // the container's environment holds the password's hash: the relay gets none of it
  assert.match(entry, /^setpriv --reuid=keeper-relay --regid=keeper-relay --clear-groups --no-new-privs env -i PATH="\$PATH" RELAY_HOST="\$RELAY_HOST" RELAY_PORT="\$RELAY_PORT" node .*main-relay\.ts &$/m)
  assert.match(entry, /^install -d -m 0750 -o root -g keeper-relay \/etc\/creature-models$/m)
  assert.match(text('..', 'compose.yaml'), /- \/etc\/creature-models:\/etc\/creature-models$/m)
  // the helper's socket and the board's tokens are for the keeper's group, also those an earlier start left to root's
  assert.match(entry, /^setpriv --regid=keeper --keep-groups node .*main-helper\.ts &$/m)
  assert.match(entry, /^find "\$KEEPER_DATA" .*-user root -group root -exec chgrp -h keeper \{\} \+$/m)
  assert.match(text('container', 'Observatory.Containerfile'), /useradd .*keeper-relay/)
})
