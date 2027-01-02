import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openUses } from '../src/connection-uses.ts'

test('an ended sign-in is kept beside the uses: once, over a restart, until the connection answers again', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ended-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const open = () => openUses(join(dir, 'uses.db'), { zone: () => 'UTC', now: () => 1_800_000_000_000 })
  const a = open()
  assert.deepEqual(a.ended(), [])
  a.signIn('c1', true); a.signIn('c1', true); a.signIn('c2', true)
  assert.deepEqual(a.ended().sort(), ['c1', 'c2'])
  // another start of the same home still knows
  const b = open()
  assert.deepEqual(b.ended().sort(), ['c1', 'c2'])
  b.signIn('c1', false); b.signIn('c9', false)
  assert.deepEqual(b.ended(), ['c2'])
})
