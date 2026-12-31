import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { FILE, filesAt, lookAt, placeOf, PROGRAM, type Ask } from '../src/extension-fetch.ts'

const SHA = 'a'.repeat(40), OTHER = 'b'.repeat(40)
const linear = readFileSync(join(import.meta.dirname, '..', 'extensions', 'linear', FILE), 'utf8')

test('a place is a public repository at GitHub, typed short or pasted as its address, and nothing else', () => {
  assert.deepEqual(placeOf('gvart/tide-extension'), { owner: 'gvart', repo: 'tide-extension', ref: null, path: '' })
  assert.deepEqual(placeOf(' gvart/tide-extension@v1.2.0#extensions/tide/ '), { owner: 'gvart', repo: 'tide-extension', ref: 'v1.2.0', path: 'extensions/tide' })
  assert.deepEqual(placeOf('https://github.com/gvart/tide-extension'), { owner: 'gvart', repo: 'tide-extension', ref: null, path: '' })
  assert.deepEqual(placeOf('https://github.com/gvart/tide-extension.git'), { owner: 'gvart', repo: 'tide-extension', ref: null, path: '' })
  assert.deepEqual(placeOf(`https://github.com/gvart/tide-extension/blob/main/tide/${FILE}`), { owner: 'gvart', repo: 'tide-extension', ref: 'main', path: 'tide' })
  assert.deepEqual(placeOf('https://github.com/gvart/tide-extension/tree/main/tide'), { owner: 'gvart', repo: 'tide-extension', ref: 'main', path: 'tide' })
  for (const bad of ['', 'tide', 'a/b/c', 'https://gitlab.com/a/b', 'http://github.com/a/b', 'https://github.com@evil.example/a/b', 'https://user:pw@github.com/a/b', 'https://github.com:444/a/b', 'https://github.com/a/b/issues/1', '../b', 'a/..', 'a/b@../x', 'a/b@main#../../etc', 'a/b#fol der', `a/${'b'.repeat(120)}`, 'a/b?x=1', 'https://github.com/a/b%2F..%2Fc'])
    assert.throws(() => placeOf(bad), (e: { status?: number }) => e.status === 400, bad)
})

test('an extension is looked at exactly at one commit, checked like any other, and told with what it reaches', async () => {
  const asked: string[] = []
  const ask = (file: string, sha = SHA): Ask => async (address, accept) => { asked.push(`${accept.split(',')[0]} ${address}`); return address.startsWith('https://api.github.com/') ? { status: 200, text: `${sha}\n` } : { status: 200, text: file } }
  const got = await lookAt('gvart/tide-extension@v1#tide', { ask: ask(linear) })
  assert.deepEqual(asked, ['application/vnd.github.sha https://api.github.com/repos/gvart/tide-extension/commits/v1', `text/plain https://raw.githubusercontent.com/gvart/tide-extension/${SHA}/tide/${FILE}`])
  assert.deepEqual(got.from, { owner: 'gvart', repo: 'tide-extension', commit: SHA, path: 'tide' })
  assert.deepEqual([got.problems, got.about!.id, got.about!.name, got.reach!.hosts.length > 0, got.reach!.program], [[], 'linear', 'Linear', true, null])
  // taken in after a yes: the very commit that was looked at, whatever the branch says by then
  asked.length = 0
  assert.equal((await lookAt('gvart/tide-extension', { ask: ask(linear, OTHER), commit: SHA })).from.commit, SHA)
  assert.deepEqual(asked, [`text/plain https://raw.githubusercontent.com/gvart/tide-extension/${SHA}/${FILE}`])
  await assert.rejects(lookAt('gvart/tide-extension', { ask: ask(linear), commit: 'main' }), /a commit by its full name/)
  // a file with something wrong is told with what is wrong, and nothing else of it
  const wrong = await lookAt('gvart/tide-extension', { ask: ask(JSON.stringify({ ...JSON.parse(linear), reaches: ['*'], sneaky: true })) })
  assert.equal(wrong.extension, undefined); assert.ok(wrong.problems.some((p) => p.at === 'sneaky')); assert.ok(wrong.problems.some((p) => p.at.startsWith('reaches')))
  assert.match((await lookAt('gvart/tide-extension', { ask: ask('not json') })).problems[0]!.says, /it is no JSON/)
  // a built-in way to sign in is not for a stranger's file
  const own = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'extensions', 'github', FILE), 'utf8'))
  assert.ok((await lookAt('gvart/tide-extension', { ask: ask(JSON.stringify(own)) })).problems.length > 0, 'the sign-in of the app itself is refused from a repository')
})

test('what GitHub does not give is said in plain words', async () => {
  const at = (api: number, raw = 200, text = SHA): Ask => async (address) => (address.startsWith('https://api.github.com/') ? { status: api, text } : { status: raw, text: linear })
  await assert.rejects(lookAt('gvart/none', { ask: at(404) }), (e: { status?: number; message: string }) => e.status === 404 && /there is no public repository gvart\/none/.test(e.message))
  await assert.rejects(lookAt('gvart/none@v9', { ask: at(422) }), /has no "v9"/)
  await assert.rejects(lookAt('gvart/none', { ask: at(403) }), (e: { status?: number }) => e.status === 429)
  await assert.rejects(lookAt('gvart/none', { ask: at(200, 200, '<html>') }), /did not say which commit/)
  await assert.rejects(lookAt('gvart/none', { ask: at(200, 404) }), /has no evoflock-extension\.json at its top/)
  await assert.rejects(lookAt('gvart/none', { ask: async () => { throw new Error('offline') } }), /GitHub did not answer/)
  assert.match((await lookAt('gvart/big', { ask: at(200, 413) })).problems[0]!.says, /larger than 256 KB/)
})

test('the files of a program are taken at the commit, and only as their sha256 says', async () => {
  const from = { owner: 'mira-k', repo: 'tides', commit: SHA, path: 'ext' }, code = Buffer.from([0, 255, 10, 13, 200]), sum = (b: Buffer) => createHash('sha256').update(b).digest('hex')
  const asked: string[] = [], ask = (data: Buffer, status = 200): Ask => async (address) => { asked.push(address); return { status, text: data.toString('utf8'), data } }
  const got = await filesAt(from, { 'server.js': sum(code), 'lib/tide.py': sum(code) }, { ask: ask(code) })
  assert.deepEqual(asked, [`https://raw.githubusercontent.com/mira-k/tides/${SHA}/ext/server.js`, `https://raw.githubusercontent.com/mira-k/tides/${SHA}/ext/lib/tide.py`])
  assert.ok(got['server.js']!.equals(code), 'bytes stay bytes')
  await assert.rejects(filesAt(from, { 'server.js': sum(Buffer.from('other')) }, { ask: ask(code) }), /is not the one its extension names/)
  await assert.rejects(filesAt(from, { 'server.js': sum(code) }, { ask: ask(code, 404) }), /is not in the repository at that commit/)
  await assert.rejects(filesAt(from, { 'server.js': sum(code) }, { ask: ask(code, 413) }), /larger than 512 KB/)
  await assert.rejects(filesAt(from, { '../server.js': sum(code) }, { ask: ask(code) }), /no path below/)
  await assert.rejects(filesAt({ ...from, commit: 'main' }, { 'server.js': sum(code) }, { ask: ask(code) }), /full name/)
  const big = Buffer.alloc(PROGRAM.fileBytes)
  await assert.rejects(filesAt(from, Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`f${i}.js`, sum(big)])), { ask: ask(big) }), /larger than 4 MB/)
})
