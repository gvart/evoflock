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
