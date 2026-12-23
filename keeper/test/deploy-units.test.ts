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

test('the relay runs as its own user, reads the keys through its own group, and writes nothing', () => {
  const unit = text('systemd', 'keeper-relay.service')
  for (const line of ['User=keeper-relay', 'Group=keeper', 'SupplementaryGroups=keeper-relay', 'NoNewPrivileges=yes', 'ProtectSystem=strict', 'ProtectHome=yes', 'PrivateTmp=yes', 'InaccessiblePaths=-/run/keeper',
    'ExecStart=/usr/bin/node /opt/keeper/src/main-relay.ts']) assert.ok(unit.split('\n').includes(line), line)
  assert.doesNotMatch(unit, /ReadWritePaths/)
  const host = text('upgrade-host.sh')
  assert.match(host, /useradd .*keeper-relay$/m)
  assert.match(host, /put 0640 root:keeper-relay \/etc\/creature-models\.json/)
})

test('an update starts the relay in every mode, and so does the observatory in a container', () => {
  const extra = [...text('update-keeper.sh').matchAll(/extra=\(([^)]*)\)/g)].map((m) => m[1]!)
  assert.equal(extra.length, 2)
  for (const e of extra) assert.match(e, /\bkeeper-relay\b/)
  const entry = text('container', 'observatory-entry.sh')
  assert.match(entry, /--reuid=keeper-relay --regid=keeper --groups=keeper,keeper-relay .*main-relay\.ts &$/m)
  assert.match(text('container', 'Observatory.Containerfile'), /useradd .*keeper-relay/)
})
