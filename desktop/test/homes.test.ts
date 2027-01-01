import { test } from 'node:test'
import assert from 'node:assert/strict'
import { run } from '../src/homes.ts'

test('a program is told what it asks for, when it asks', { skip: process.platform === 'win32' }, async () => {
  let made = 0
  const r = await run('/bin/sh', ['-c', 'test -z "$MADE"; echo "== code"; read x; echo "got $x"; ! read y'], { later: { at: '== code', text: async () => `abc${++made}\n` } })
  assert.deepEqual([r.code, r.out, made], [0, '== code\ngot abc1\n', 1])
})

test('a program that ended is over, also when something it started still holds its output, and one that will not end is ended', { skip: process.platform === 'win32' }, async () => {
  const from = Date.now()
  const r = await run('/bin/sh', ['-c', 'echo done; sleep 30 & exit 3'])
  assert.deepEqual([r.code, r.out], [3, 'done\n'])
  assert.ok(Date.now() - from < 15_000)
  assert.equal((await run('/bin/sh', ['-c', 'trap "" TERM; while :; do sleep 1; done'], { timeout: 300 })).code, null)
})
