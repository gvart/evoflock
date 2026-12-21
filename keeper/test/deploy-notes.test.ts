import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Whatever an update changes on the host shows on Said vs did; an owner-update note at its start makes it expected.
const CHANGES = /^\s*(systemctl|apt-get|install|rsync|helper|g |podman|nft|put|cp|sed -i|bash )/
for (const script of ['update-engine.sh', 'update-keeper.sh', 'upgrade-host.sh']) {
  test(`${script} leaves an owner-update note before it changes anything`, () => {
    const lines = readFileSync(join(import.meta.dirname, '..', '..', 'deploy', script), 'utf8').split('\n')
    const note = lines.findIndex((l) => /note\.ts"? owner-update|"\$note_ts" owner-update/.test(l))
    const first = lines.findIndex((l) => CHANGES.test(l) && !/^\s*#/.test(l) && !/^\s*[\w-]+\(\) \{/.test(l))
    assert.ok(note >= 0, 'no note')
    assert.ok(note < first, `the note (line ${note + 1}) comes after a change (line ${first + 1}: ${lines[first]})`)
  })
}
