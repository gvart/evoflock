import { test } from 'node:test'
import assert from 'node:assert/strict'
import { threadOf } from '../src/thread.ts'
import type { Event } from '../src/log.ts'

let seq = 0
const ev = (at: number, type: string, payload: unknown): Event => ({ seq: ++seq, at, wakeId: 7, source: 'creature', type, payload, prev: '', hash: '' })
const call = (at: number, name: string, input: unknown, id = `c${at}`) => ev(at, 'model-tool_call', { type: 'tool_call', id, name, input })
const result = (at: number, id: string, isError = false) => ev(at, 'model-tool_result', { type: 'tool_result', id, output: 'x', isError })

test('a wake reads as thoughts, words, decisions and runs of tools merged into one', () => {
  const t = threadOf([
    ev(1, 'wake-start', { reason: 'alarm' }),
    ev(2, 'model-thinking', { text: '' }),
    ev(3, 'model-thinking', { text: '  Where was I?  ' }),
    call(4, 'Bash', { command: 'cd /home/creature/home/face && ls' }, 'a'),
    result(5, 'a'),
    call(6, 'Read', { file_path: '/home/creature/home/face/index.html' }, 'b'),
    result(7, 'b', true),
    call(8, 'Edit', { file_path: '/home/creature/home/face/style.css' }),
    call(9, 'mcp__self__say', { text: 'Hello room.' }),
    call(10, 'WebSearch', { query: 'tide tables' }),
    ev(11, 'model-text', { text: 'Done for now.' }),
    call(12, 'mcp__self__set_goal', { text: 'Learn the tides' }),
    call(13, 'mcp__self__rest', { note: 'Fixed the face.', title: 'Mended my face', minutes: 30 }),
  ])
  assert.deepEqual(t.map((i) => i.kind), ['thought', 'tools', 'said', 'tools', 'thought', 'decision', 'decision'])
  assert.deepEqual(t[0], { kind: 'thought', at: 3, text: 'Where was I?' })
  const run = t[1] as any
  assert.equal(run.count, 3)
  assert.equal(run.summary, '1 command, 1 file read, 1 file changed')
  assert.equal(run.cwd, '/home/creature/home/face')
  assert.equal(run.at, 4)
  assert.equal(run.endAt, 8)
  assert.deepEqual(run.items.map((i: any) => [i.name, i.text, i.isError]), [
    ['Bash', 'cd /home/creature/home/face && ls', false],
    ['Read', '/home/creature/home/face/index.html', true],
    ['Edit', '/home/creature/home/face/style.css', false],
  ])
  assert.deepEqual(t[2], { kind: 'said', at: 9, text: 'Hello room.' })
  assert.equal((t[3] as any).summary, '1 web search')
  assert.equal((t[3] as any).cwd, undefined)
  assert.deepEqual(t[5], { kind: 'decision', at: 12, tool: 'set_goal', text: 'set_goal: Learn the tides' })
  assert.deepEqual(t[6], { kind: 'decision', at: 13, tool: 'rest', text: 'rest: Mended my face' })
})

test('plural counts, self tools as memory, and a long command kept to one line', () => {
  const t = threadOf([
    call(1, 'Bash', { command: 'echo one\necho two' }),
    call(2, 'Bash', { command: 'x'.repeat(500) }),
    call(3, 'mcp__self__remember', { text: 'tides' }),
    call(4, 'mcp__self__recall', { cue: 'moon' }),
  ])
  assert.equal(t.length, 1)
  const run = t[0] as any
  assert.equal(run.summary, '2 commands, 2 memory actions')
  assert.equal(run.items[0].text, 'echo one')
  assert.ok(run.items[1].text.length <= 200)
  assert.equal(run.items[2].text, 'remember: tides')
})
