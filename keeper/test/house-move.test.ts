import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { readRegistry } from '../src/creatures.ts'
import { readLives } from '../src/lives.ts'
import { readPause } from '../src/pause.ts'
import { makeMoving, placesHere, type Home, type HouseFile } from '../src/moving.ts'

const SECRET = 'a password for the file'
async function entered(d: Demo) {
  const json = { 'content-type': 'application/json' }
  const cookie = (await fetch(`${d.base}/login`, { method: 'POST', headers: json, body: JSON.stringify({ password: DEMO_PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const call = async (method: string, path: string, body?: unknown) => {
    const raw = Buffer.isBuffer(body)
    const r = await fetch(`${d.base}/api/house-file${path}`, { method, headers: { cookie, 'content-type': raw ? 'application/octet-stream' : 'application/json' }, ...(method === 'POST' ? { body: raw ? new Uint8Array(body) : JSON.stringify(body ?? {}) } : {}) })
    return { status: r.status, body: await r.json() as HouseFile & { ok?: boolean; error?: string; have?: number } }
  }
  const until = async (fine: (h: HouseFile) => boolean): Promise<HouseFile> => {
    for (let i = 0; i < 300; i++) { const h = (await call('GET', '')).body; if (fine(h)) return h; await new Promise((r) => setTimeout(r, 50)) }
    throw new Error(`it did not come so far: ${JSON.stringify((await call('GET', '')).body)}`)
  }
  const file = async (range?: string) => fetch(`${d.base}/api/house-file/download`, { headers: { cookie, ...(range ? { range } : {}) } })
  const bring = async (b: Buffer) => {
    const half = Math.floor(b.length / 2)
    assert.equal((await call('POST', '/bring?at=0', b.subarray(0, half))).body.have, half)
    assert.equal((await call('POST', '/bring?at=5&last=1', b.subarray(half))).status, 409)
    assert.equal((await call('POST', `/bring?at=${half}&last=1`, b.subarray(half))).body.have, b.length)
  }
  return { call, until, file, bring }
}
async function saved(d: Demo, moving = false): Promise<Buffer> {
  const w = await entered(d)
  assert.equal((await w.call('POST', '', { password: SECRET, moving })).status, 200)
  const h = await w.until((x) => !x.saving)
  assert.equal(h.error, null)
  assert.equal(h.made!.moving, moving)
  const all = Buffer.from(await (await w.file()).arrayBuffer())
  assert.equal(all.length, h.made!.size)
  const rest = await w.file('bytes=100-')
  assert.equal(rest.status, 206)
  assert.equal(Buffer.from(await rest.arrayBuffer()).equals(all.subarray(100)), true)
  return all
}
const texts = (d: Demo, id: number) => { const db = new DatabaseSync(join(d.dataOf(id), 'brain.db')); try { return db.prepare('SELECT text FROM nodes ORDER BY id').all().map((r) => r.text) } finally { db.close() } }

test('a whole house goes into a file and comes out of it in another house', async () => {
  const a = await demo(), p = a.places
  // what only the keeper has, what a creature made, and what is no part of a backup
  mkdirSync(p.accounts, { recursive: true }); mkdirSync(p.keys, { recursive: true }); mkdirSync(p.relay, { recursive: true })
  writeFileSync(join(p.accounts, 'list.enc'), 'sealed'); writeFileSync(join(p.keys, 'accounts.key'), 'the key')
  writeFileSync(join(p.roots.envDir, '2.env'), 'CLAUDE_CODE_OAUTH_TOKEN=of-moss\n')
  writeFileSync(p.one.env, 'CLAUDE_CODE_OAUTH_TOKEN=of-alba\n')
  const home = (d: Demo, id: number) => (id === 1 ? d.places.one.home : join(d.places.roots.creaturesDir, String(id), 'home'))
  mkdirSync(join(home(a, 2), 'engine', 'node_modules', 'x'), { recursive: true })
  writeFileSync(join(home(a, 2), 'engine', 'mine.ts'), 'its own change')
  writeFileSync(join(home(a, 2), 'run.sh'), '#!/bin/sh\n', { mode: 0o755 })
  // Pip was on pause before
  assert.equal((await a.steward().handle({ do: 'pause', creature: 3 })).ok, true)
  const file = await saved(a)
  assert.equal([2, 1].some((id) => existsSync(join(a.dataOf(id), 'control', 'pause'))), false, 'a backup lets everybody go on')
  for (const s of ['of-moss', 'the key', 'its own change', 'Moss']) assert.equal(file.includes(s), false, s)
  assert.deepEqual(readdirSync(join(p.roots.keeperData, 'moving')).sort(), ['house.evoflock', 'last.json', 'made.json'])

  const b = await demo({ size: 0 })
  try {
    const w = await entered(b)
    assert.equal((await w.call('GET', '')).body.empty, true)
    await w.bring(file)
    assert.equal((await w.call('POST', '/in')).status, 409, 'not before it was read')
    await w.call('POST', '/open', { password: 'something else' })
    assert.match((await w.until((h) => !h.coming!.reading)).coming!.error!, /not the password/)
    await w.call('POST', '/open', { password: SECRET })
    const seen = await w.until((h) => !h.coming!.reading)
    assert.equal(seen.coming!.error, null)
    assert.deepEqual(seen.coming!.holds!.creatures.map((c) => [c.id, c.name]), [[1, 'Alba'], [2, 'Moss'], [3, 'Pip']])
    assert.equal((await w.call('POST', '/in')).status, 200)
    for (let i = 0; i < 200 && !existsSync(join(b.places.roots.keeperData, 'moving', 'arrived.json')); i++) await new Promise((r) => setTimeout(r, 50))
    await new Promise((r) => setTimeout(r, 300))

    const q = b.places
    for (const id of [1, 2, 3]) assert.deepEqual(texts(b, id), texts(a, id))
    assert.equal(readFileSync(join(q.keys, 'accounts.key'), 'utf8'), 'the key')
    assert.equal(readFileSync(join(q.accounts, 'list.enc'), 'utf8'), 'sealed')
    assert.match(readFileSync(join(q.roots.envDir, '2.env'), 'utf8'), /of-moss/)
    assert.equal(statSync(join(q.roots.envDir, '2.env')).mode & 0o777, 0o600)
    assert.match(readFileSync(q.one.env, 'utf8'), /of-alba/)
    assert.equal(readFileSync(join(home(b, 2), 'engine', 'mine.ts'), 'utf8'), 'its own change')
    assert.equal(statSync(join(home(b, 2), 'run.sh')).mode & 0o777, 0o755)
    assert.equal(existsSync(join(home(b, 2), 'engine', 'node_modules')), false)
    // who was signed in there is not signed in here, and who is here stays
    const signs = (d: Demo) => JSON.parse(readFileSync(join(d.places.roots.keeperData, 'sign-ins.json'), 'utf8')).map((x: { is: string }) => x.is) as string[]
    assert.deepEqual([signs(a).length > 0, signs(b).length > 0], [true, true])
    assert.equal(signs(a).some((x) => signs(b).includes(x)), false)
    // nothing of the file or its key is left
    assert.equal(existsSync(join(q.roots.envDir, 'moving-in.json')), false)
    assert.equal(existsSync(join(q.roots.keeperData, 'moving', 'coming.evoflock')), false)
    // they sleep, from the moment it was saved on
    assert.deepEqual(readRegistry(q.roots.keeperData).map((c) => [c.id, c.enabled]), [[2, false], [3, false]])
    assert.equal(readPause(join(q.roots.keeperData, 'creatures', '2'))!.at, seen.coming!.holds!.at)

    const again = await entered(b), diesAt = readLives(join(q.roots.keeperData, 'creatures', '2'))[0]!.diesAt!
    let h = (await again.call('GET', '')).body
    assert.deepEqual(h.arrived!.waiting.map((x) => [x.id, x.ready]), [[1, false], [2, false]])
    assert.equal(h.empty, false)
    assert.equal(b.steward().held(), true)
    await b.steward().settleMove()
    h = (await again.call('GET', '')).body
    assert.deepEqual(h.arrived!.waiting.map((x) => [x.id, x.ready, x.trouble]), [[1, true, null], [2, true, null]])
    assert.equal(existsSync(join(b.dataOf(2), 'control', 'pause')), true, 'not before its person says so')
    await again.call('POST', '/go')
    await again.until((x) => !x.arrived)
    assert.deepEqual([1, 2, 3].map((id) => existsSync(join(b.dataOf(id), 'control', 'pause'))), [false, false, true], 'who was on pause stays so')
    assert.ok(readLives(join(q.roots.keeperData, 'creatures', '2'))[0]!.diesAt! > diesAt, 'no day of its life was lost')
    const told = JSON.parse(readFileSync(join(b.dataOf(2), 'control', 'notice.json'), 'utf8')).text as string
    assert.match(told, /You were asleep until now/)
    assert.doesNotMatch(told, /recorder|keeper|observ|monitor|watched|owner/i)
    assert.equal(b.steward().held(), false)
    // and somebody lives here now
    assert.equal((await again.call('POST', '/bring?at=0', file)).status, 409)
  } finally { await a.close(); await b.close() }
})

test('for a move everybody sleeps first, and nobody goes on in the old house', async () => {
  const a = await demo({ size: 2 })
  try {
    await saved(a, true)
    assert.deepEqual([1, 2].map((id) => existsSync(join(a.dataOf(id), 'control', 'pause'))), [true, true])
  } finally { await a.close() }
})

test('what cannot be saved is said, and everybody goes on', async () => {
  const a = await demo({ size: 2 })
  try {
    const w = await entered(a)
    assert.equal((await w.call('POST', '', { password: 'too short', moving: false })).status, 400)
    writeFileSync(join(a.dataOf(2), 'brain.db'), 'no brain at all, but long enough to be a file of some kind'.repeat(40))
    await w.call('POST', '', { password: SECRET, moving: true })
    const h = await w.until((x) => !x.saving)
    assert.match(h.error!, /mind of .* could not be copied/)
    assert.equal(h.made, null)
    assert.equal(existsSync(join(a.dataOf(1), 'control', 'pause')), false)
    assert.deepEqual(readdirSync(join(a.places.roots.keeperData, 'moving')), [])
  } finally { await a.close() }
})

test('a move that is cut off by a start leaves nobody asleep, and its person is told', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cut-')), asleep = new Set<number>(), places = { ...placesHere(join(dir, 'keeper')), one: { can: false, home: join(dir, 'h'), data: join(dir, 'd'), env: join(dir, 'e') } }
  let end: ((why: Error) => void) | null = null
  const home: Home = {
    clock: Date.now, roots: places.roots, gone: () => 0, used: () => true, where: () => null, ready: async () => {},
    pause: async (id) => { asleep.add(id) }, resume: async (id) => { asleep.delete(id) }, paused: (id) => asleep.has(id),
    // the third sleeps because its person wanted it so. The copy of the first mind never comes to its end: then the power goes
    guests: async () => [2, 3, 4].map((id) => ({ id, name: null, uid: 1, bornAt: 0, awake: id !== 3, owner: { uid: 1, gid: 1 }, still: (fn) => fn(), copyMind: () => new Promise<void>((_, no) => { end = no }) })),
  }
  asleep.add(3)
  const left = join(places.roots.keeperData, 'moving'), make = () => makeMoving({ places, begin: () => {}, spare: 0 }, home), before = make()
  await before.handle({ do: 'house-save', password: SECRET, moving: true })
  for (let i = 0; i < 500 && !end; i++) await new Promise((r) => setTimeout(r, 20))
  assert.equal(asleep.size, 3)
  assert.ok(existsSync(join(left, 'house.evoflock.part')))
  // the next start knows nothing but what is on the disk
  const after = make()
  await after.settle()
  assert.deepEqual([...asleep], [3])
  assert.match((await after.handle({ do: 'house-state' })).error!, /cut off.*Everybody goes on as before/)
  assert.deepEqual(readdirSync(left), [])
  // once a file is whole they sleep because they moved, whatever is cut off then
  for (const [f, v] of [['saving.json', { asleep: [2] }], ['made.json', { at: 1, size: 1, moving: true, until: Date.now() + 1e6 }], ['house.evoflock', 1]] as const) writeFileSync(join(left, f), JSON.stringify(v))
  asleep.add(2)
  const moved = make()
  await moved.settle()
  assert.ok(asleep.has(2))
  assert.equal((await moved.handle({ do: 'house-state' })).error, null)
  assert.equal(existsSync(join(left, 'saving.json')), false)
  end!(new Error('the test is over'))
})

test('a file that is damaged on its way changes nothing, and one that breaks off leaves an empty house', async () => {
  const a = await demo({ size: 2 }), file = await saved(a)
  await a.close()
  const b = await demo({ size: 0 })
  try {
    const w = await entered(b)
    await w.bring(file.subarray(0, file.length - 10))
    await w.call('POST', '/open', { password: SECRET })
    assert.match((await w.until((h) => !h.coming!.reading)).coming!.error!, /damaged/)
    assert.equal((await w.call('POST', '/in')).status, 409)
    await w.bring(file)
    await w.call('POST', '/open', { password: SECRET })
    await w.until((h) => !h.coming!.reading && !!h.coming!.holds)
    // the place where a mind goes is taken by something else
    const { moveIn } = await import('../src/move-in.ts')
    b.places.one.data = join(b.places.one.data, 'gone')
    await w.call('POST', '/in')
    for (let i = 0; i < 100 && !existsSync(join(b.places.roots.keeperData, 'moving', 'failed.json')); i++) await new Promise((r) => setTimeout(r, 50))
    await new Promise((r) => setTimeout(r, 300))
    assert.equal(await moveIn(b.places), false)
    const h = (await (await entered(b)).call('GET', '')).body
    assert.ok(h.failed)
    assert.equal(h.empty, true)
    assert.deepEqual(readRegistry(b.places.roots.keeperData), [])
  } finally { await b.close() }
})
