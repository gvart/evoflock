import { test } from 'node:test'
import assert from 'node:assert/strict'
// @ts-expect-error plain browser module
import { thread, wakeTitle, runLabel } from '../public/thread.js'
// @ts-expect-error plain browser module
import { windowFor, zoom, pan, buckets, rangeOf } from '../public/timeline.js'

const call = (at: number, name: string, input: unknown) => ({ at, type: 'model-tool_call', payload: { name, input } })
const HOUR = 3_600_000, DAY = 24 * HOUR

test('runs of acts fold into one row; thoughts and decisions stand alone; empty reasoning is dropped', () => {
  const ev = [
    { at: 1, type: 'model-thinking', payload: { text: '   ' } },
    { at: 2, type: 'model-thinking', payload: { text: 'Look at the face code.' } },
    ...Array.from({ length: 7 }, (_, i) => call(10 + i, 'Bash', { command: `cd /home/creature/engine && grep -n face src/face.ts` })),
    call(20, 'mcp__self__remember', { text: 'faces are two numbers' }),
    call(21, 'Read', { file_path: '/home/creature/a.txt' }),
  ]
  const t = thread(ev)
  assert.deepEqual(t.map((x: { kind: string }) => x.kind), ['thought', 'run', 'decided', 'act'])
  assert.equal(t[1].items.length, 7)
  assert.equal(t[1].label, 'Ran 7 commands in ~/engine')
})

test('run labels count each kind of step and name the file most touched', () => {
  const l = runLabel([call(1, 'Read', { file_path: '/home/c/x/face.ts' }), call(2, 'Edit', { file_path: '/home/c/x/face.ts' }), call(3, 'WebSearch', { query: 'q' })])
  assert.equal(l, 'Read 1 file, changed 1 file and looked up 1 thing in ~/x · mostly face.ts')
})

test('a wake title is never "Wake 3 (18:04–18:26)."', () => {
  assert.equal(wakeTitle({ title: 'Mapping the tides' }), 'Mapping the tides')
  assert.equal(wakeTitle({ note: 'Wake 3 (18:04–18:26).', goals: ['Learn tides'] }), 'Worked on Learn tides')
  assert.equal(wakeTitle({ note: 'Wake 3 (18:04–18:26).' }, [{ type: 'model-text', payload: { text: 'I want to see the sea. Then sleep.' } }]), 'I want to see the sea.')
  assert.equal(wakeTitle({ reason: 'curiosity' }), 'Woke for curiosity')
})

test('the window zooms, pans and names its range', () => {
  const t = Date.UTC(2026, 11, 20, 22)
  const d = windowFor('day', t, t - 30 * DAY)
  assert.ok(Math.abs(d.to - d.from - DAY) <= HOUR)
  const z = zoom(d, 0.5, t, t - 30 * DAY)
  assert.equal(z.to - z.from, (d.to - d.from) / 2)
  assert.equal(z.range, 'hours')
  assert.equal(zoom(d, 64, t, t - 30 * DAY).range, 'life')
  const back = pan(d, -1, t)
  assert.ok(Math.abs(back.to - d.from) <= HOUR)
  assert.equal(rangeOf(7 * DAY), 'week')
  assert.equal(buckets(windowFor('week', t, 0), [], t).length, 7)
})
