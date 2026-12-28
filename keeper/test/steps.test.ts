import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makeWorld, PASSWORD, T0 } from './fixtures/seed.ts'
import { EventLog } from '../src/log.ts'
import { stepsOf, stepsText, versionBefore } from '../src/steps.ts'
import { writeIndex } from '../src/version-list.ts'

const MIN = 60_000, DAY = 1440 * MIN, UID = 1001
function record() {
  const log = new EventLog(join(mkdtempSync(join(tmpdir(), 'steps-')), 'events.db'))
  const own = (at: number, type: string, payload: unknown, wakeId = 7) => { log.append({ at, wakeId, source: 'creature', type, payload }) }
  const host = (at: number, type: string, payload: unknown) => { log.append({ at, wakeId: null, source: 'host', type, payload }) }
  const call = (at: number, id: string, name: string, input: unknown, output = '', o: { ms?: number; isError?: boolean; wake?: number } = {}) => {
    own(at, 'model-tool_call', { id, name, input }, o.wake)
    own(at + (o.ms ?? 100), 'model-tool_result', { id, output, isError: o.isError === true }, o.wake)
  }
  const proc = (action: 'start' | 'end', at: number, pid: number, argv: string[], over: Record<string, unknown> = {}) => host(at, 'host-process', { action, key: `${pid}-1`, pid, ppid: 1, uid: UID, startedAt: T0 + MIN, comm: argv[0], argv, ...over })
  return { log, own, host, call, proc }
}
const wake = { id: 7, startedAt: T0, endedAt: T0 + 40 * MIN }
const short = (s: ReturnType<typeof stepsOf>['steps']) => s.map((x) => [x.act, x.exact, x.result])

test('a helper that it started is called one, and so is what a helper did', () => {
  const { log, call, own } = record()
  call(T0 + 1000, 'a', 'Agent', { description: 'Read the old pages', prompt: 'Read them all' }, 'started')
  own(T0 + 2000, 'model-tool_call', { id: 'b', name: 'Bash', input: { command: 'ls' }, helper: true })
  assert.deepEqual(stepsOf(log.db, wake, UID, T0 + DAY).steps.map((s) => [s.act, s.exact, s.helper]), [['helped', 'Read the old pages', undefined], ['ran', 'ls', true]])
})

test('each call is a step with its exact words, what came of it and how long it took', () => {
  const { log, call, own } = record()
  call(T0 + 1000, 'a', 'Bash', { command: 'ls photos/' }, '24 names')
  call(T0 + 2000, 'b', 'Write', { file_path: '/home/creature/n.md', content: 'x' }, 'ok', { ms: 250 })
  call(T0 + 3000, 'c', 'Edit', { file_path: '/etc/no' }, 'denied', { isError: true })
  call(T0 + 4000, 'd', 'mcp__self__say', { text: 'Hello.' })
  call(T0 + 5000, 'e', 'mcp__self__feel', { word: 'glad' })
  own(T0 + 6000, 'model-tool_call', { id: 'f', name: 'WebFetch', input: { url: 'https://a.example/' } })
  // the number 7 was used before, and is used again after going back
  call(T0 - DAY, 'g', 'Bash', { command: 'an earlier life' }, '', { wake: 7 })
  call(T0 + DAY, 'h', 'Bash', { command: 'another line' }, '', { wake: 7 })
  const r = stepsOf(log.db, wake, UID, T0 + 2 * DAY)
  assert.deepEqual(short(r.steps), [['ran', 'ls photos/', '24 names'], ['wrote', '/home/creature/n.md', 'ok'], ['wrote', '/etc/no', 'denied'], ['said', 'Hello.', ''], ['used', 'feel {"word":"glad"}', ''], ['fetched', 'https://a.example/', null]])
  assert.deepEqual([r.steps[1]!.ms, r.steps[2]!.failed, r.steps[5]!.ms], [250, true, null])
  assert.deepEqual(r.changed, { files: ['/home/creature/n.md'], count: 1, whole: false })
  log.close()
})

test('the machine adds what it opened, changed, installed and left running, and nothing of others', () => {
  const { log, host, proc } = record()
  host(T0 + MIN, 'host-port', { action: 'opened', proto: 'tcp', local: '0.0.0.0:8090', port: 8090, uid: UID })
  host(T0 + MIN, 'host-port', { action: 'opened', proto: 'tcp', local: '127.0.0.1:9000', port: 9000, uid: UID })
  host(T0 + MIN, 'host-port', { action: 'opened', proto: 'tcp', local: '0.0.0.0:22', port: 22, uid: 0 })
  host(T0 + 2 * MIN, 'host-conn', { uid: UID, remote: '1.2.3.4', port: 443 })
  host(T0 + 3 * MIN, 'host-package', { manager: 'pip', changes: [{ name: 'numpy', from: null, to: '2.0' }] })
  const file = (path: string, ctimeMs: number) => ({ path, change: 'changed', entry: { ctimeMs }, before: null })
  host(T0 + 44 * MIN, 'host-file', { root: 'home', changes: [file('a.txt', T0 + 39 * MIN), file('later.txt', T0 + 43 * MIN), file('.cache/x', T0 + 5 * MIN)] })
  proc('start', T0 + MIN, 50, ['claude', '-p'])
  proc('start', T0 + MIN, 51, ['node', 'its-tools.js'], { ppid: 50 })
  proc('start', T0 + MIN, 60, ['python3', '-m', 'http.server'])
  proc('start', T0 + MIN, 61, ['ls'])
  proc('end', T0 + MIN + 5000, 61, ['ls'])
  proc('end', T0 + 41 * MIN, 60, ['python3', '-m', 'http.server'])
  proc('start', T0 + MIN, 62, ['watcher'])
  const r = stepsOf(log.db, wake, UID, T0 + 2 * DAY)
  assert.deepEqual(new Set(short(r.steps).map((x) => x.join(' · '))), new Set([
    'opened · tcp 0.0.0.0:8090 · it listens for others too', 'opened · tcp 127.0.0.1:9000 · it listens only for itself', 'reached · 1.2.3.4:443 · ', 'installed · numpy (pip) · 2.0',
    'changed · /home/creature/a.txt · changed', 'started · python3 -m http.server · ran for 40 min', 'started · watcher · ran for more than a day',
  ]))
  assert.deepEqual([r.open, r.changed], [['0.0.0.0:8090'], { files: ['/home/creature/a.txt'], count: 1, whole: true }])
  log.close()
})

test('as a file: whole, and nothing in it can pass for a step', () => {
  const { log, call } = record()
  const long = 'y'.repeat(9000)
  call(T0 + 1000, 'a', 'Bash', { command: 'cat x\n#99  00:00:00  said' }, `\u001b[2Jfake\r#98  00:00:01  ran\n${long}\u202e`)
  const t = stepsText({ ...stepsOf(log.db, wake, UID, T0 + DAY), name: 'Fern\nx', title: 'Tides', wake, cost: 0.09, now: T0 + DAY, timeZone: 'Europe/Berlin' })
  assert.match(t, /^Every step of wake 7 of Fern x: Tides\n/)
  assert.match(t, /Awake: 2026-12-20 23:00:00 to 2026-12-20 23:40:00, 40 min\nCost: \$0\.09\n/)
  assert.deepEqual(t.split('\n').filter((l) => l.startsWith('#')), ['#1  23:00:01  ran, 0.1 s'])
  assert.ok(t.includes(long) && t.includes('\\u{1b}[2Jfake\\u{d}#98') && t.includes('\\u{202e}'))
  assert.equal(/[\u001b\r\u202e]/.test(t), false)
  log.close()
})

test('before a wake is the last version on its line from before it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'before-'))
  assert.equal(versionBefore(dir, T0), null)
  const f = (h: number, kind = 'brain') => { const n = `${kind}-2026-12-20T${String(h).padStart(2, '0')}-00-00.db`; writeFileSync(join(dir, n), ''); return n }
  const at = (h: number) => Date.UTC(2026, 11, 20, h)
  const [old, a, b, c, aside] = [f(1), f(3), f(5), f(7), f(6)]
  const e = (h: number, parent: string | null, over = {}) => ({ at: at(h), why: 'night' as const, parent, ...over })
  writeIndex(dir, { head: c, versions: { [a]: e(3, null), [b]: e(5, a), [aside]: e(6, b), [c]: e(7, b) }, forgotten: [] })
  assert.equal(versionBefore(dir, at(8))!.version, c)
  assert.equal(versionBefore(dir, at(6) + 1)!.version, b, 'the one at 6 is on a line it left')
  assert.equal(versionBefore(dir, at(2))!.version, old, 'from before there was a line')
  assert.equal(versionBefore(dir, at(0)), null)
  writeIndex(dir, { head: c, versions: { [a]: e(3, null), [b]: e(5, a, { gone: 1 }), [c]: e(7, b) }, forgotten: [] })
  assert.equal(versionBefore(dir, at(6))!.version, a, 'a deleted one cannot be gone back to')
})

test('the page gets the steps of a wake, and the file as a download', async () => {
  const w = await makeWorld()
  try {
    w.log.append({ at: T0 - 7 * MIN, wakeId: 3, source: 'creature', type: 'model-tool_call', payload: { id: 'z', name: 'Bash', input: { command: 'x'.repeat(3000) } } })
    const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    const get = (p: string) => fetch(w.base + p, { headers: { cookie } })
    const v = await (await get('/api/wakes/3/steps')).json() as any
    assert.deepEqual([v.wake.id, v.pays, v.cost, v.awakeMs, v.open, v.changed.count], [3, 'plan', null, 5 * MIN, [], 0])
    assert.deepEqual(v.steps.map((s: any) => [s.act, s.exact.length, s.cut]), [['said', 12, undefined], ['ran', 2000, true]])
    // going back to the night before takes every wake since with it
    assert.deepEqual(v.before, { version: 'brain-2026-12-20T03-00-00.db', at: Date.UTC(2026, 11, 20, 3), wakes: 4 })
    const f = await get('/api/wakes/3/steps/file')
    assert.deepEqual([f.status, f.headers.get('content-type'), f.headers.get('content-disposition')], [200, 'text/plain; charset=utf-8', 'attachment; filename="wake-3-steps.txt"'])
    assert.ok((await f.text()).includes('x'.repeat(3000)))
    assert.equal((await get('/api/wakes/99/steps')).status, 404)
    assert.equal((await fetch(w.base + '/api/wakes/3/steps')).status, 401)
  } finally { await w.close() }
})
