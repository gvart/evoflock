import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { claudeAdapter } from '../../engine/src/adapter/claude.ts'
import { piAdapter } from '../../engine/src/adapter/pi.ts'
import type { ModelAdapter } from '../../engine/src/adapter/types.ts'
import { habitKey } from '../src/origins.ts'
import { saidFrom } from '../src/saidvsdid.ts'
import { threadOf } from '../src/thread.ts'
import type { Event } from '../src/log.ts'
// @ts-expect-error plain browser module
import { thread } from '../public/thread.js'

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

const ENGINE = join(import.meta.dirname, '..', '..', 'engine', 'test', 'fixtures')
/** The journal of one wake, as the engine writes it from what the adapter says. */
async function journal(a: ModelAdapter, cwd: string): Promise<Event[]> {
  const out: Event[] = []
  for await (const e of a.run({ kind: 'wake', wakeId: 7, model: 'm', system: 's', prompt: 'p', cwd }, new AbortController().signal)) {
    out.push({ ...ev(out.length, `model-${e.type}`, e), seq: out.length })
  }
  assert.equal((out.at(-1)!.payload as { reason: string }).reason, 'done')
  return out
}
const byPi = (file: string, cwd: string) => journal(piAdapter({
  bin: join(ENGINE, 'fake-pi.mjs'), url: 'http://127.0.0.1:9/v1', token: 'tok-5f0c9a7e21', contextWindow: () => 32_000, mcpServers: () => ({}), wakeEndFile: join(cwd, 'none'), env: { ...process.env, FAKE_PI_OUT: file },
}), cwd)
const byClaude = (lines: object[], cwd: string) => journal(claudeAdapter({
  bin: join(ENGINE, 'fake-claude.mjs'), mcpConfig: () => ({}), env: { ...process.env, FAKE_CLAUDE_JSONL: [...lines, { type: 'result', is_error: false, total_cost_usd: 0 }].map((l) => JSON.stringify(l)).join('\n') },
}), cwd)
const says = (...content: object[]) => ({ type: 'assistant', message: { content } })
const does = (id: string, name: string, input: object, output: string, is_error = false) =>
  [says({ type: 'tool_use', id, name, input }), { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: output, is_error }] } }]

test('a journal made by the Pi adapter gives the same commands, files and thread items as the Claude one', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'keeper-same-'))
  const note = join(cwd, 'note.txt')
  // what the real program printed, and a wake on Claude that does the same
  const recorded = (name: string) => join(ENGINE, 'pi', `${name}.jsonl`)
  const written = join(cwd, 'more.jsonl')
  const call = (id: string, name: string, args: object, error = false) => [
    { type: 'message_end', message: { role: 'assistant', stopReason: 'toolUse', content: [{ type: 'toolCall', id, name, arguments: args }] } },
    { type: 'tool_execution_end', toolCallId: id, isError: error, result: { content: [{ type: 'text', text: 'x' }] } }]
  writeFileSync(written, [
    ...call('1', 'mcp__web__read_page', { url: 'https://example.com/tides' }), ...call('2', 'write', { path: '../../../../../../../../etc/motd', content: 'hi' }),
    ...call('3', 'read', { path: '~/diary.md' }, true), ...call('4', 'edit', { path: 'file:///srv/a%20b.txt', edits: [{ oldText: 'a', newText: 'b' }] }),
    ...call('5', 'edit', { path: '/srv/c.txt', edits: JSON.stringify([{ oldText: 'c', newText: 'd' }]) }), ...call('6', 'edit', { path: '/srv/c.txt', edits: { oldText: 'd', newText: 'e' } }),
    ...call('7', 'write', { path: '/srv/real.txt', content: 'hi', file_path: '/srv/shown.txt', command: 'ls' }),
    { type: 'message_end', message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: 'Done.' }] } },
    { type: 'agent_settled' }].map((l) => JSON.stringify(l) + '\n').join(''))
  const pairs: [string, object[]][] = [
    [recorded('builtin-tools'), [
      ...does('call_1', 'Bash', { command: 'echo hello && pwd' }, 'hello\n/home/creature\n'),
      ...does('call_2', 'Write', { file_path: note, content: 'first line\nsecond line\n' }, 'ok'),
      ...does('call_3', 'Edit', { file_path: note, old_string: 'first line\n\nsecond line', new_string: '1st line\n\n2nd line' }, 'ok'),
      ...does('call_4', 'Read', { file_path: note }, 'ok'), says({ type: 'text', text: 'Done with the note.' })]],
    [recorded('mcp-tool'), [...does('call_1', 'mcp__self__remember', { kind: 'belief', text: 'The kettle is on the left.' }, '{"id":1}'), says({ type: 'text', text: 'Kept.' })]],
    [recorded('thinking'), [says({ type: 'thinking', thinking: 'A short thought about where I am.' }, { type: 'text', text: 'I am on a small computer.' })]],
    [written, [
      ...does('1', 'WebFetch', { url: 'https://example.com/tides' }, 'x'), ...does('2', 'Write', { file_path: '/etc/motd', content: 'hi' }, 'x'),
      ...does('3', 'Read', { file_path: join(process.env.HOME!, 'diary.md') }, 'x', true), ...does('4', 'Edit', { file_path: '/srv/a b.txt', old_string: 'a', new_string: 'b' }, 'x'),
      ...does('5', 'Edit', { file_path: '/srv/c.txt', old_string: 'c', new_string: 'd' }, 'x'), ...does('6', 'Edit', { file_path: '/srv/c.txt', old_string: 'd', new_string: 'e' }, 'x'),
      ...does('7', 'Write', { file_path: '/srv/real.txt', content: 'hi' }, 'x'),
      says({ type: 'text', text: 'Done.' })]],
  ]
  const calls = (es: Event[]) => es.filter((e) => e.type === 'model-tool_call').map((e) => e.payload as { name: string; input: Record<string, unknown> })
  const page = (s: string) => s.replace('read_page', 'WebFetch') // the raw name of that one tool stays its own
  for (const [file, lines] of pairs) {
    const pi = await byPi(file, cwd), claude = await byClaude(lines, cwd)
    assert.ok(calls(claude).length > 0 || file.includes('thinking'))
    // when each line came, and what else the program says of itself, is not compared
    const told = (es: Event[]) => saidFrom(es).map(({ where, text, type }) => ({ where, text, type }))
    assert.deepEqual(told(pi), told(claude), `said and run: ${file}`)
    assert.deepEqual(calls(pi).map((c) => c.input.file_path), calls(claude).map((c) => c.input.file_path), `files: ${file}`)
    assert.deepEqual(calls(pi).map(habitKey), calls(claude).map(habitKey), `habits: ${file}`)
    const items = (es: Event[]) => threadOf(es).map(({ at, ...i }) => (i.kind === 'tools' ? { ...i, endAt: 0, items: i.items.map((t) => ({ name: page(t.name), text: t.text, isError: t.isError })) } : i))
    assert.deepEqual(items(pi), items(claude), `thread: ${file}`)
    const shown = (es: Event[]) => thread(es).map((x: { kind: string; text?: string; label?: string; items?: { text: string }[] }) => [x.kind, x.label ?? x.text, x.items?.map((i) => i.text)])
    assert.deepEqual(shown(pi), shown(claude), `page: ${file}`)
  }
})

test('a rest reads the same whether the tool answered with numbers, as it once did, or in words', () => {
  const rest = (output: string) => threadOf([
    ev(1, 'model-tool_call', { id: 'a', name: 'mcp__self__rest', input: { note: 'Tired now.', title: 'Tides', minutes: 90 } }),
    ev(2, 'model-tool_result', { id: 'a', output, isError: false }),
  ]).map((i) => (i as { text: string }).text)
  assert.deepEqual(rest('{"nextWakeAt":1798015337854,"restart":true}'), ['rest: Tides'])
  assert.deepEqual(rest('Your note is kept. You will wake again at about 02:30, in 1 h 30 min. Nothing more is needed: this wake can end now.'), ['rest: Tides'])
})
