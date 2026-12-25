import { test } from 'node:test'
import assert from 'node:assert/strict'
import { run } from '../src/homes.ts'

test('a program is told what it asks for, when it asks', { skip: process.platform === 'win32' }, async () => {
  let made = 0
  const r = await run('/bin/sh', ['-c', 'test -z "$MADE"; echo "== code"; read x; echo "got $x"; ! read y'], { later: { at: '== code', text: async () => `abc${++made}\n` } })
  assert.deepEqual([r.code, r.out, made], [0, '== code\ngot abc1\n', 1])
})
