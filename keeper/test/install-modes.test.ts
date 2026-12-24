import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'

const deploy = join(import.meta.dirname, '..', '..', 'deploy')
const plan = (...a: string[]) => {
  const out = execFileSync('bash', [join(deploy, 'install.sh'), '--dry-run', ...a], { encoding: 'utf8' })
  return Object.fromEntries(out.trim().split('\n').map((l) => { const [k, ...v] = l.split(': '); return [k!, v.join(': ')] }))
}

test('install.sh --dry-run lists what each mode installs and enables, and changes nothing', () => {
  const all = plan()
  assert.equal(all.mode, 'all-in-one')
  assert.equal(all.enable, 'keeper-helper keeper-recorder keeper-sensors keeper-relay keeper-web keeper-board')
  assert.equal(all.desktop, 'yes')
  assert.deepEqual(plan('--all-in-one'), all)
  const obs = plan('--observatory')
  assert.equal(obs.mode, 'observatory')
  assert.equal(obs.enable, 'keeper-helper keeper-recorder keeper-sensors keeper-relay keeper-web keeper-board')
  assert.equal(obs.desktop, 'no')
  const host = plan('--host-agent', '--observatory', 'http://obs:8080')
  assert.equal(host.mode, 'host-agent')
  assert.equal(host.enable, 'keeper-helper keeper-recorder keeper-sensors keeper-relay keeper-agent')
  assert.equal(host.disable, 'keeper-web keeper-board')
  assert.equal(host.desktop, 'yes', 'its creature keeps a desktop')
  assert.deepEqual(plan('--pair', 'CODE', '--observatory', 'http://obs:8080'), host)
  assert.equal(plan('--host-agent', '--observatory', 'http://obs:8080', '--headless').desktop, 'no', 'the desktop of a person stays as it is')
  for (const p of Object.values({ all, obs, host })) assert.equal(p.install, 'creature keeper-recorder keeper-helper keeper-web keeper-sensors keeper-board keeper-relay keeper-agent')
})

test('install.sh refuses two modes, and a host agent without its observatory', () => {
  for (const a of [['--observatory-mode'], ['--all-in-one', '--host-agent'], ['--host-agent'], ['--observatory', 'http://o:8080'], ['--all-in-one', '--observatory', 'http://o:8080']]) {
    assert.notEqual(spawnSync('bash', [join(deploy, 'install.sh'), '--dry-run', ...a]).status, 0, a.join(' '))
  }
})

test('install.sh says what a missing utilizationScale means: less for a creature that signed in with a plan, nothing for any other, and no birth waits for it', () => {
  const block = /^scale=[^]*?^fi$/m.exec(readFileSync(join(deploy, 'install.sh'), 'utf8'))![0]
  const file = join(mkdtempSync(join(tmpdir(), 'scale-')), 'config.json')
  const said = (config: object) => { writeFileSync(file, JSON.stringify(config)); return execFileSync('bash', ['-euo', 'pipefail', '-c', block.replaceAll('/var/lib/creature/config.json', file)], { encoding: 'utf8' }) }
  for (const scale of [1, 100]) assert.equal(said({ utilizationScale: scale }), '')
  assert.match(said({}), /^NOTE: .*signed in with a plan.*pi-setup\.md step 6.*other models/s)
  assert.doesNotMatch(said({}), /block/i)
})

test('push.sh shows the install plan before copying anything, and refuses a code on its command line', () => {
  // ssh is a stub that fails: what ran before it is what push.sh does locally
  const bin = execFileSync('mktemp', ['-d'], { encoding: 'utf8' }).trim()
  execFileSync('bash', ['-c', `printf '#!/bin/sh\\nexit 9\\n' > ${bin}/ssh; chmod +x ${bin}/ssh; cp ${bin}/ssh ${bin}/rsync`])
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, EXPORT_DIR: join(bin, 'export') }
  const push = (...a: string[]) => spawnSync('/bin/bash', [join(deploy, 'push.sh'), 'host', ...a], { encoding: 'utf8', env })
  const r = push('install', '--observatory')
  assert.match(r.stdout, /^mode: observatory$/m)
  assert.match(push('install').stdout, /^mode: all-in-one$/m, 'no mode is all-in-one, also on the Mac\'s bash 3.2')
  const p = push('install', '--pair', 'SECRET', '--observatory', 'http://o:8080')
  assert.notEqual(p.status, 0)
  assert.doesNotMatch(p.stdout, /mode:/)
})

const docker = spawnSync('docker', ['compose', 'version']).status === 0
test('compose.yaml: the observatory drives creature containers through the socket, on the host network, with its firewall', { skip: !docker && 'no docker compose here' }, () => {
  const root = join(import.meta.dirname, '..', '..')
  const dir = execFileSync('mktemp', ['-d'], { encoding: 'utf8' }).trim()
  execFileSync('cp', ['-R', join(root, 'compose.yaml'), join(root, 'deploy'), dir])
  execFileSync('cp', [join(dir, 'deploy', 'container', 'observatory.env.example'), join(dir, 'observatory.env')])
  const c = JSON.parse(execFileSync('docker', ['compose', 'config', '--format', 'json'], { cwd: dir, encoding: 'utf8', env: { ...process.env, CONTAINER_SOCKET: '' } }))
  const o = c.services.observatory
  assert.equal(o.network_mode, 'host')
  assert.deepEqual(o.cap_add, ['NET_ADMIN'])
  // read raw: config prints a kept $ as $$ (without format: raw it would read 'scrypt', the rest taken as a variable)
  assert.equal(o.environment.WEB_PASSWORD_HASH, 'scrypt$$placeholder')
  const mounts = o.volumes.map((v: { source: string; target: string }) => `${v.source}:${v.target}`)
  assert.ok(mounts.includes('/var/run/docker.sock:/var/run/docker.sock'))
  for (const p of ['/var/lib/keeper', '/var/lib/creatures', '/etc/creatures', '/var/lib/creature-lives']) assert.ok(mounts.includes(`${p}:${p}`), `${p} at the host's own path`)
  // the creature image is built, never run, by compose: creatures are started by the observatory, each on its own network
  assert.deepEqual(Object.keys(c.services).sort(), ['observatory', 'relay'])
  // the relay by itself: the same address, little memory, the models to read and its count to write, and no secret of the observatory's
  const r = c.services.relay
  assert.deepEqual([r.image, r.network_mode, Number(r.mem_limit), r.restart, r.command, r.environment ?? {}, r.cap_add], [o.image, 'host', 512 * 1024 * 1024, 'unless-stopped', ['/usr/local/sbin/observatory-entry', 'relay'], {}, undefined])
  assert.deepEqual(r.volumes.map((v: { source: string; target: string; read_only?: boolean }) => [v.source, v.target, v.read_only === true]), [['/etc/creature-models', '/etc/creature-models', true], ['/etc/creature-connections', '/etc/creature-connections', true], ['/etc/creature-keys', '/etc/creature-keys', true], ['/var/lib/keeper-relay', '/var/lib/keeper-relay', false]])
  assert.deepEqual(r.logging, { driver: 'json-file', options: { 'max-size': '10m', 'max-file': '3' } })
  const built = JSON.parse(execFileSync('docker', ['compose', '--profile', 'build', 'config', '--format', 'json'], { cwd: dir, encoding: 'utf8' }))
  assert.equal(built.services['creature-image'].image, 'localhost/creature')
  // nothing a creature sees names the observatory
  assert.doesNotMatch(readFileSync(join(root, 'deploy', 'container', 'Containerfile'), 'utf8').split('\n').filter((l) => !l.startsWith('#')).join('\n'), /owner|keeper|observ|monitor|watch|recorder|sensor|mirror|wren|evoflock/i)
})
