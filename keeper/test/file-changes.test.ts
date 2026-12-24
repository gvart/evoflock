import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makeWorld, PASSWORD, T0 } from './fixtures/seed.ts'
import { handle, type Command, type HelperEnv } from '../src/helper.ts'
import { applied, diff } from '../src/file-changes.ts'

test('a difference: what went and came with some lines around, the rest only counted', () => {
  assert.deepEqual(diff('a\nb\nc\n', 'a\nx\nc\n'), { added: 1, removed: 1, lines: [{ sign: ' ', text: 'a' }, { sign: '-', text: 'b' }, { sign: '+', text: 'x' }, { sign: ' ', text: 'c' }] })
  assert.deepEqual(diff('', 'a\nb'), { added: 2, removed: 0, lines: [{ sign: '+', text: 'a' }, { sign: '+', text: 'b' }] })
  assert.deepEqual(diff('same', 'same'), { added: 0, removed: 0, lines: [{ same: 1 }] })
  const long = Array.from({ length: 20 }, (_, i) => `l${i}`)
  const d = diff(long.join('\n'), long.map((l, i) => (i === 10 ? 'new' : l)).join('\n'))
  assert.deepEqual([d.lines[0], d.lines.length, d.lines.at(-1)], [{ same: 7 }, 10, { same: 6 }])
  // so many that they are not matched line by line
  const big = (p: string) => Array.from({ length: 2500 }, (_, i) => p + i).join('\n')
  const b = diff(big('a'), big('b'))
  assert.deepEqual([b.added, b.removed, b.lines.length, b.cut], [2500, 2500, 3000, true])
})

test('a change is made as it was told, also several in one call, and never guessed', () => {
  assert.equal(applied('a b a', 'a', '$&', false), '$& b a')
  assert.equal(applied('a b a', 'a', 'c', true), 'c b c')
  assert.equal(applied('one two three', 'one\n\nthree', '1\n\n3', false), '1 two 3')
  assert.equal(applied('one', 'two', 'x', false), null)
  assert.equal(applied('one', '', 'x', false), null)
})

test('the versions of a file: from what it wrote, with what a command did after it, and only its own', async () => {
  const h = join(mkdtempSync(join(tmpdir(), 'fc-')), 'creature'), dir = join(h, 'home/poems')
  mkdirSync(dir, { recursive: true })
  const env = { dataDir: h, backupDir: h, creatureHome: h, clock: () => 0, service() {}, isEnabled: () => false, owner: { uid: process.getuid!(), gid: process.getgid!() } } as HelperEnv
  const w = await makeWorld({ web: () => ({ send: async (c) => handle(c as Command, env) }) })
  try {
    let n = 0
    const call = (name: string, input: object, bad = false) => {
      const id = `c${n++}`, at = T0 - 100_000 + n
      w.log.append({ at, wakeId: 3, source: 'creature', type: 'model-tool_call', payload: { id, name, input } })
      w.log.append({ at, wakeId: 3, source: 'creature', type: 'model-tool_result', payload: { id, output: '', isError: bad } })
    }
    const file = '/home/creature/home/poems/one.md'
    call('Write', { file_path: file, content: 'red\nsea\n' })
    call('Write', { file_path: file, content: 'never\n' }, true)
    call('Write', { file_path: '/home/creature/home/poems/two.md', content: 'other\n' })
    call('Edit', { file_path: 'poems/one.md', old_string: 'red', new_string: 'blue' })
    writeFileSync(join(dir, 'one.md'), 'blue\nsea\n')
    const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    const get = async (q: string) => { const r = await fetch(`${w.base}/api/projects/changes?project=home/poems&path=${q}`, { headers: { cookie } }); return { status: r.status, body: await r.json() as any } }

    let v = (await get('one.md')).body
    assert.deepEqual(v.versions.map((x: any) => [x.n, x.how, x.whole, x.wake]), [[0, 'wrote', true, 3], [1, 'changed', true, 3]])
    assert.deepEqual([v.from, v.to, v.change.added, v.change.removed], [0, 1, 1, 1])
    assert.equal(JSON.stringify(v).includes('other'), false)
    v = (await get('one.md&to=0')).body
    assert.deepEqual([v.from, v.change.added, v.change.removed], [null, 2, 0], 'the first one: all of it is new')

    writeFileSync(join(dir, 'one.md'), 'blue\nsea\nand sky\n')
    v = (await get('one.md&from=0')).body
    assert.deepEqual([v.versions.at(-1).how, v.versions.at(-1).at, v.from, v.to, v.change.added, v.change.removed], ['else', null, 0, 2, 2, 1])

    // a change to something that is not in the record: only the change itself is known
    call('Edit', { file_path: file, old_string: 'and sky', new_string: 'and night' }); call('Edit', { file_path: file, old_string: 'night', new_string: 'day' })
    writeFileSync(join(dir, 'one.md'), 'blue\nsea\nand day\n')
    v = (await get('one.md')).body
    assert.deepEqual([v.versions.map((x: any) => x.whole), v.change.part, v.change.lines], [[true, true, false, true], true, [{ sign: '-', text: 'night' }, { sign: '+', text: 'day' }]])
    assert.equal((await get('one.md&from=2&to=3')).body.change.part, true)

    rmSync(join(dir, 'one.md'))
    assert.equal((await get('one.md')).body.gone, true)
    writeFileSync(join(dir, 'pic.png'), Buffer.from([0, 1]))
    assert.deepEqual([(await get('pic.png')).body.why, (await get('pic.png')).body.versions], ['not text', []])
    for (const [q, status] of [['none.md', 404], ['.env', 404], ['../x', 400], ['one.md&from=1&to=0', 400], ['one.md&to=9', 400], ['one.md&to=x', 400]] as const) assert.equal((await get(q)).status, status, q)
  } finally { await w.close() }
})
