import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { accountsWorld as world, forum, mail, SECRET } from './fixtures/accounts-world.ts'
import { holdOpen } from './fixtures/brain.ts'
import { PASSWORD } from './fixtures/seed.ts'
import { lockAccounts, sweep, unlockAccounts } from '../src/central-accounts.ts'
import { keyFor } from '../src/seal.ts'
import { pathsOf } from '../src/creatures.ts'
import { readBirth } from '../src/lifecycle.ts'
import type { EventLog } from '../src/log.ts'
import { lastBirth } from '../src/helper.ts'

/** What went to the log meanwhile. */
function logged(t: TestContext) {
  const said = t.mock.method(console, 'error', () => {})
  return () => said.mock.calls.map((c) => c.arguments.map(String).join(' ')).join('\n')
}
const plain = (r: unknown) => assert.doesNotMatch(JSON.stringify(r), /SENTINEL/)

test('an account is kept in a folder only root can open, given to nobody by itself, and listed without its secret', async () => {
  const w = world()
  const id = await w.add()
  assert.equal(statSync(w.m.accounts).mode & 0o777, 0o700)
  assert.equal(statSync(join(w.m.accounts, 'accounts.sealed')).mode & 0o777, 0o600)
  assert.deepEqual(readdirSync(w.m.accounts), ['accounts.sealed'])
  // encrypted, and its key is not beside it
  plain(readFileSync(join(w.m.accounts, 'accounts.sealed'), 'utf8'))
  assert.doesNotMatch(readFileSync(join(w.m.accounts, 'accounts.sealed'), 'utf8'), /Mail|robin/)
  assert.equal(statSync(keyFor(w.m.accounts, 'accounts')).mode & 0o777, 0o600)
  assert.deepEqual(w.saved(), [{ id, ...mail }])
  const l = await w.list()
  assert.deepEqual(l, { accounts: [{ id, service: 'Mail', username: 'robin@example.org', note: mail.note, who: [], others: [] }], creatures: [{ creature: 1 }, { creature: 2 }, { creature: 3 }], own: [] })
  for (const n of [1, 2, 3]) assert.equal(existsSync(w.file(n)), false)
})

test('the service and username are there once; a wrong field is refused without its value', async () => {
  const w = world()
  const id = await w.add()
  const other = await w.add(forum)
  for (const r of [
    await w.m.s.handle({ do: 'account-add', account: { ...mail, secret: 'SENTINEL-2' } }),
    await w.m.s.handle({ do: 'account-change', id: other, set: { service: 'Mail', username: 'robin@example.org' } }),
  ]) { assert.equal(r.status, 409); assert.match(r.error!, /in the list already/); plain(r) }
  for (const c of [{ do: 'account-add', account: { ...mail, service: 'SENTINEL/' } }, { do: 'account-add', account: { ...mail, SENTINEL: 1 } }, { do: 'account-add', account: 'SENTINEL' }, { do: 'account-change', id, set: { secret: 'SENTINEL'.repeat(2000) } }, { do: 'account-change', id, set: 'SENTINEL' }]) {
    const r = await w.m.s.handle(c)
    assert.equal(r.status, 400); plain(r)
  }
  assert.equal((await w.m.s.handle({ do: 'account-change', id: 'nope', set: {} })).status, 404)
  assert.deepEqual(w.saved().map((a: any) => a.secret), [SECRET, forum.secret])
})

test('given: written into the creature\'s file as the maker\'s, beside what is there untouched; taken back: only that one goes', async () => {
  const w = world()
  const id = await w.add()
  // its own ones, with a field of its own and one that no check would take
  const its = [{ service: 'forum', username: 'moth', secret: 'its-own', by: 'self', extra: { a: 1 } }, { service: 'a/b', odd: true }, 'a line']
  w.write(2, its)
  const r = await w.give(id, 2)
  assert.deepEqual(r, { ok: true, account: { id, service: 'Mail', username: 'robin@example.org' }, wrote: [{ creature: 2, do: 'accounts-add' }] })
  assert.deepEqual(w.read(2), [...its, { ...mail, by: 'maker' }])
  assert.equal(statSync(w.file(2)).mode & 0o777, 0o600)
  assert.equal(existsSync(w.file(3)), false)
  assert.deepEqual((await w.list()).accounts[0]!.who, [{ creature: 2 }])
  const back = await w.give(id, 2, false)
  assert.deepEqual(back.wrote, [{ creature: 2, do: 'accounts-remove' }])
  assert.deepEqual(w.read(2), its)
  assert.deepEqual((await w.list()).own, [{ creature: 2, service: 'forum', username: 'moth' }])
  // nothing to take: nothing is written
  assert.deepEqual((await w.give(id, 2, false)).wrote, [])
  assert.equal((await w.give(id, 9)).status, 404)
  assert.equal((await w.m.s.handle({ do: 'account-give', id, creature: 2, give: 'yes' })).status, 400)
})

test('an account of that name that the creature made itself is never overwritten or taken', async () => {
  const w = world()
  const id = await w.add()
  const its = [{ service: 'Mail', username: 'robin@example.org', secret: 'its-own', by: 'self' }]
  w.write(2, its)
  const r = await w.give(id, 2)
  assert.equal(r.status, 409)
  assert.match(r.error!, /made itself/)
  assert.deepEqual((await w.list()).accounts[0]!.who, [])
  assert.equal((await w.give(id, 2, false)).ok, true)
  assert.equal((await w.m.s.handle({ do: 'account-change', id, set: { secret: 'SENTINEL-new' } })).ok, true)
  assert.deepEqual(w.read(2), its)
  // a new name that a creature who has it uses for one of its own: nothing changes anywhere
  const two = await w.add(forum)
  w.write(3, [{ service: 'Forum', username: 'moth', secret: 'its-own', by: 'self' }])
  await w.give(two, 3); await w.give(two, 1)
  const before = [w.read(1), w.read(3), w.saved()]
  const no = await w.m.s.handle({ do: 'account-change', id: two, set: { username: 'moth' } })
  assert.equal(no.status, 409)
  assert.deepEqual(no.who, [3])
  assert.deepEqual([w.read(1), w.read(3), w.saved()], before)
})

test('a change is written to everyone who has it, in its place; an empty secret keeps the old one', async () => {
  const w = world()
  const id = await w.add()
  await w.give(id, 1); await w.give(id, 2)
  w.write(2, [...w.read(2), { service: 'x', username: 'y', secret: 'z', by: 'self' }])
  const r = await w.m.s.handle({ do: 'account-change', id, set: { username: 'wren@example.org', secret: '', note: '' } })
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(r.wrote, [{ creature: 1, do: 'accounts-add' }, { creature: 2, do: 'accounts-add' }])
  const now = { service: 'Mail', username: 'wren@example.org', secret: SECRET, by: 'maker' }
  assert.deepEqual(w.read(1), [now])
  assert.deepEqual(w.read(2), [now, { service: 'x', username: 'y', secret: 'z', by: 'self' }])
  assert.equal(existsSync(w.file(3)), false)
  assert.deepEqual(w.saved(), [{ id, service: 'Mail', username: 'wren@example.org', secret: SECRET, given: [{ creature: 1, life: 1 }, { creature: 2, life: 1 }] }])
  await w.m.s.handle({ do: 'account-change', id, set: { secret: 'SENTINEL-new' } })
  assert.deepEqual([w.read(1)[0].secret, w.read(2)[0].secret], ['SENTINEL-new', 'SENTINEL-new'])
})

const bad: [string, (w: ReturnType<typeof world>, id: number) => void][] = [
  ['no list', (w, id) => w.write(id, '{"SENTINEL":1}')],
  ['no JSON', (w, id) => w.write(id, 'SENTINEL, not JSON')],
  ['too big', (w, id) => w.write(id, 'x'.repeat(1024 * 1024 + 1))],
  ['a link', (w, id) => { const to = join(w.homes.get(id)!, 'other'); writeFileSync(to, '[]'); rmSync(w.file(id), { force: true }); symlinkSync(to, w.file(id)) }],
  ['a folder', (w, id) => { rmSync(w.file(id), { force: true }); mkdirSync(w.file(id)) }],
]
for (const [what, spoil] of bad) for (const whose of ['it was given', 'it was not given']) test(`a file that is ${what}, of a creature ${whose}: it is said, and nothing is written over it`, async (t) => {
  const log = logged(t)
  const w = world()
  const id = await w.add()
  await w.give(id, 1)
  const other = await w.add(forum)
  if (whose === 'it was given') { await w.give(id, 2); await w.give(other, 2) }
  spoil(w, 2)
  const was = what === 'a folder' ? '' : readFileSync(w.file(2), 'utf8')
  const l = await w.list()
  assert.deepEqual(l.creatures, [{ creature: 1 }, { creature: 2, unreadable: true }, { creature: 3 }])
  const was2 = whose === 'it was given'
  assert.deepEqual(l.accounts[0]!.who, was2 ? [{ creature: 1 }, { creature: 2 }] : [{ creature: 1 }])
  const given = await w.give(id, 2)
  assert.equal(given.status, 409)
  assert.match(given.error!, /cannot be read/)
  // one it was given to is named, and its change is to be done again; one that was given nothing holds up nothing
  const changed = await w.m.s.handle({ do: 'account-change', id, set: { username: 'new@example.org' } })
  assert.deepEqual([changed.ok, changed.who, w.read(1)[0].username], [!was2, was2 ? [2] : undefined, 'new@example.org'])
  const gone = await w.m.s.handle({ do: 'account-remove', id })
  assert.deepEqual([gone.ok, gone.who, gone.wrote], [true, was2 ? [2] : undefined, [{ creature: 1, do: 'accounts-remove' }]])
  if (was2) assert.match(gone.note!, /^It is removed, .*change the password at the service\.$/)
  // nor can it prevent that an account is taken back
  const back = await w.give(other, 2, false)
  assert.deepEqual([back.ok, back.who, back.wrote], [true, was2 ? [2] : undefined, []])
  assert.equal(back.note, was2 ? 'It is no longer given, but its file could not be cleaned: change the password at the service.' : undefined)
  assert.deepEqual(w.saved(), [{ id: other, ...forum }])
  if (what !== 'a folder') assert.equal(readFileSync(w.file(2), 'utf8'), was)
  if (what === 'a link') assert.equal(readFileSync(join(w.homes.get(2)!, 'other'), 'utf8'), '[]')
  for (const x of [l, given, changed, gone, back, log()]) plain(x)
})

test('removed: taken from everyone first; one whose file cannot be written is named, and it is removed all the same', async (t) => {
  logged(t)
  const w = world()
  const id = await w.add()
  for (const n of [1, 2, 3]) await w.give(id, n)
  chmodSync(w.homes.get(2)!, 0o500)
  try {
    const r = await w.m.s.handle({ do: 'account-remove', id })
    assert.deepEqual([r.ok, r.who, r.wrote], [true, [2], [1, 3].map((creature) => ({ creature, do: 'accounts-remove' }))])
    assert.deepEqual([w.read(1), w.read(2).length, w.read(3), w.saved()], [[], 1, [], []])
  } finally { chmodSync(w.homes.get(2)!, 0o700) }
})

test('a new name that one creature could not be given: it still counts as having it, and saving again or taking it back works', async (t) => {
  logged(t)
  for (const then of ['again', 'back', 'remove']) {
    const w = world()
    const id = await w.add()
    await w.give(id, 1); await w.give(id, 2)
    chmodSync(w.homes.get(2)!, 0o500)
    const set = { username: 'new@example.org', secret: 'SENTINEL-new' }
    try {
      const r = await w.m.s.handle({ do: 'account-change', id, set })
      assert.equal(r.status, 500)
      assert.deepEqual([r.who, r.wrote], [[2], [{ creature: 1, do: 'accounts-add' }]])
      plain(r)
    } finally { chmodSync(w.homes.get(2)!, 0o700) }
    const [a] = (await w.list()).accounts
    assert.deepEqual([a!.username, a!.who], ['new@example.org', [{ creature: 1 }, { creature: 2, differs: true }]])
    if (then === 'again') {
      assert.equal((await w.m.s.handle({ do: 'account-change', id, set: { username: set.username } })).ok, true)
      assert.deepEqual(w.read(2), [{ ...mail, ...set, by: 'maker' }])
      assert.deepEqual(w.saved(), [{ id, ...mail, ...set, given: [{ creature: 1, life: 1 }, { creature: 2, life: 1 }] }], 'the old name is forgotten')
    } else {
      await (then === 'back' ? w.give(id, 2, false) : w.m.s.handle({ do: 'account-remove', id }))
      assert.deepEqual(w.read(2), [])
    }
  }
})

test('what a creature changed in its file is shown as it is', async () => {
  const w = world()
  const id = await w.add()
  await w.give(id, 2)
  w.write(2, [{ ...mail, secret: 'another', by: 'maker' }])
  assert.deepEqual((await w.list()).accounts[0]!.who, [{ creature: 2, differs: true }])
  w.write(2, [])
  assert.deepEqual((await w.list()).accounts[0]!.who, [{ creature: 2, missing: true }])
  // it was given it all the same, so the next change brings it back
  await w.m.s.handle({ do: 'account-change', id, set: { secret: 'SENTINEL-new' } })
  assert.equal(w.read(2)[0].secret, 'SENTINEL-new')
  // and one that was cut off before its file was written
  w.write(2, [])
  await w.give(id, 2, false)
  assert.deepEqual([(await w.list()).accounts[0]!.who, w.saved()[0].given], [[], undefined])
})

test('what a creature writes in its file never brings it a secret or a tick', async () => {
  const w = world()
  const id = await w.add()
  await w.give(id, 2); await w.give(id, 2, false)
  const forged = [{ service: 'Mail', username: mail.username, secret: 'x', by: 'maker' }]
  // 2 had it and lost it, 3 never had it but knows the name
  w.write(2, forged); w.write(3, forged)
  let [a] = (await w.list()).accounts
  assert.deepEqual([a!.who, a!.others], [[], [2, 3]])
  assert.equal((await w.m.s.handle({ do: 'accounts-get', creature: 3 })).accounts![0]!.central, undefined)
  assert.deepEqual((await w.m.s.handle({ do: 'account-change', id, set: { secret: 'SENTINEL-new', username: 'new@example.org' } })).wrote, [])
  assert.deepEqual([w.read(2), w.read(3)], [forged, forged])
  await w.m.s.handle({ do: 'account-change', id, set: { username: mail.username } })
  // ticking it is what gives it, over an entry the creature did not call its own
  assert.equal((await w.give(id, 3)).ok, true)
  assert.deepEqual(w.read(3), [{ ...mail, secret: 'SENTINEL-new', by: 'maker' }])
  ;[a] = (await w.list()).accounts
  assert.deepEqual([a!.who, a!.others], [[{ creature: 3 }], [2]])
  // in "Its accounts" one that was given is not taken out: the list would still have it as given. A forged one is
  const out = (creature: number) => w.m.s.handle({ do: 'accounts-remove', creature, service: 'Mail', username: mail.username })
  assert.deepEqual([(await out(3)).status, (await out(2)).ok, w.read(3).length, w.read(2)], [409, true, 1, []])
  w.write(2, forged)
  await w.m.s.handle({ do: 'account-remove', id })
  assert.deepEqual([w.read(2), w.read(3)], [forged, []])
})

test('a new life in the same place was given nothing, whatever is in its file', async () => {
  const w = world()
  const id = await w.add()
  await w.give(id, 2)
  const lives = join(pathsOf(w.m.roots, 2).keeper, 'lives.json')
  const [l] = JSON.parse(readFileSync(lives, 'utf8'))
  writeFileSync(lives, JSON.stringify([{ ...l, diedAt: 5 }, { ...l, lifeId: 2 }]))
  const [a] = (await w.list()).accounts
  assert.deepEqual([a!.who, a!.others], [[], [2]])
  assert.deepEqual((await w.m.s.handle({ do: 'account-change', id, set: { secret: 'SENTINEL-new' } })).wrote, [])
  // who lives there cannot be told: no secret goes there, and it is named
  writeFileSync(lives, 'nonsense')
  assert.deepEqual((await w.m.s.handle({ do: 'account-change', id, set: { secret: 'SENTINEL-3' } })).who, [2])
  assert.equal((await w.give(id, 2)).ok, false)
  assert.equal(w.read(2)[0].secret, SECRET)
  assert.deepEqual([(await w.give(id, 2, false)).who, w.saved()[0].given], [[2], undefined])
})

test('one it was given to that writes a second entry of the name as its own does not hold up a change', async () => {
  const w = world()
  const id = await w.add()
  await w.give(id, 2)
  const own = { service: 'Mail', username: mail.username, secret: 'its-own', by: 'self' }
  w.write(2, [own, ...w.read(2)])
  assert.equal((await w.m.s.handle({ do: 'account-change', id, set: { secret: 'SENTINEL-new' } })).ok, true)
  assert.deepEqual(w.read(2), [own, { ...mail, secret: 'SENTINEL-new', by: 'maker' }])
  assert.deepEqual((await w.list()).accounts[0]!.who, [{ creature: 2 }])
  await w.give(id, 2, false)
  assert.deepEqual(w.read(2), [own])
})

test('a give that could not be written leaves nobody as having it', async (t) => {
  logged(t)
  const w = world()
  const id = await w.add()
  chmodSync(w.homes.get(2)!, 0o500)
  try {
    assert.equal((await w.give(id, 2)).status, 500)
    assert.deepEqual([(await w.list()).accounts[0]!.who, w.saved()[0].given], [[], undefined])
    // nor does an entry of that name which it wrote itself; only the secret in its file does
    for (const [secret, given] of [['x', undefined], [SECRET, [{ creature: 2, life: 1 }]]] as const) {
      chmodSync(w.homes.get(2)!, 0o700)
      w.write(2, [{ service: 'Mail', username: mail.username, secret, by: 'maker' }])
      chmodSync(w.homes.get(2)!, 0o500)
      assert.equal((await w.give(id, 2)).status, 500)
      assert.deepEqual(w.saved()[0].given, given)
    }
  } finally { chmodSync(w.homes.get(2)!, 0o700) }
})

test('of the ones a creature made itself the first 50 are listed', async () => {
  const w = world()
  w.write(2, Array.from({ length: 70 }, (_, i) => ({ service: 'Forum', username: `u${i}`, secret: 'x', by: 'self' })))
  w.write(3, [{ service: 'Forum', username: 'u', secret: 'x', by: 'self' }])
  assert.deepEqual((await w.list()).own.map((a) => a.creature).filter((n, i, all) => i === 0 || n !== all[i - 1]), [2, 3])
  assert.equal((await w.list()).own.length, 51)
})

test('half-written files with secrets are cleared in the list\'s folder at the helper\'s start, and in a creature\'s home at its death and at a birth', async () => {
  const w = world()
  await w.add()
  const at = [join(w.m.accounts, 'accounts.sealed.0123456789ab.tmp'), ...[1, 2, 3].map((n) => `${w.file(n)}.0123456789ab.tmp`)]
  const left = () => at.map((f) => existsSync(f))
  for (const f of at) writeFileSync(f, 'SENTINEL')
  sweep(w.m.accounts)
  assert.deepEqual(left(), [false, true, true, true])
  assert.equal(w.saved().length, 1)
  await w.m.s.handle({ do: 'creature-end', confirmName: 'Wren' })
  assert.deepEqual(left(), [false, false, true, true])
  for (const f of at) writeFileSync(f, 'SENTINEL')
  writeFileSync(join(w.homes.get(1)!, '.accounts.json.77.tmp'), '[]')
  assert.equal((await w.m.s.handle({ do: 'creature-new', lifespanDays: null, mode: 'with' })).ok, true)
  await lastBirth
  assert.deepEqual(left(), [false, false, true, true])
  assert.equal(existsSync(join(w.homes.get(1)!, '.accounts.json.77.tmp')), false)
})

test('a list that cannot be read is never taken for an empty one, and what is in it is said nowhere', async (t) => {
  const log = logged(t)
  const w = world()
  const id = await w.add()
  await w.give(id, 2)
  const file = join(w.m.accounts, 'accounts.sealed')
  for (const text of ['SENTINEL{', '{}', '[{"service":"SENTINEL"}]']) {
    writeFileSync(file, text)
    for (const c of [{ do: 'account-list' }, { do: 'account-add', account: forum }, { do: 'account-remove', id }, { do: 'account-give', id, creature: 3, give: true }]) {
      const r = await w.m.s.handle(c)
      assert.equal(r.status, 500)
      assert.match(r.error!, /cannot be read/); plain(r)
    }
    assert.equal(readFileSync(file, 'utf8'), text)
    // the accounts of one creature go on
    assert.equal((await w.m.s.handle({ do: 'accounts-get', creature: 2 })).accounts!.length, 1)
  }
  plain(log())
})

test('"its accounts" says which ones come from the list, and does not put another secret under one of them', async () => {
  const w = world()
  const id = await w.add()
  await w.give(id, 2)
  await w.m.s.handle({ do: 'accounts-add', creature: 2, account: forum })
  assert.deepEqual((await w.m.s.handle({ do: 'accounts-get', creature: 2 })).accounts, [{ service: 'Mail', username: mail.username, note: mail.note, by: 'maker', central: true }, { service: 'Forum', username: 'robin', by: 'maker' }])
  const r = await w.m.s.handle({ do: 'accounts-add', creature: 3, account: { ...mail, secret: 'SENTINEL-2' } })
  assert.equal(r.status, 409); plain(r)
  assert.equal(existsSync(w.file(3)), false)
})

test('a creature that died no longer has it, and one born in its place is not given it', async () => {
  const w = world()
  const id = await w.add()
  await w.give(id, 1)
  await w.m.s.handle({ do: 'accounts-add', account: forum })
  // the secret under other names, too
  w.write(1, [...w.read(1), { service: 'a', username: 'b', secret: SECRET, by: 'self' }, { service: 'c', username: 'd', secret: SECRET }, { service: 'kept', username: 'k', secret: 'its-own', by: 'self' }])
  const end = await w.m.s.handle({ do: 'creature-end', confirmName: 'Wren' })
  assert.equal(end.ok, true, end.error)
  assert.deepEqual(w.read(1), [{ ...forum, by: 'maker' }, { service: 'kept', username: 'k', secret: 'its-own', by: 'self' }])
  assert.deepEqual((await w.list()).creatures, [{ creature: 2 }, { creature: 3 }])
  assert.equal((await w.give(id, 1)).status, 409)
  // as one that died before there was a list left it
  w.write(1, [{ ...mail, by: 'maker' }, { service: 'c', username: 'd', secret: SECRET }, { ...forum, by: 'maker' }])
  const born = await w.m.s.handle({ do: 'creature-new', lifespanDays: null, mode: 'with' })
  assert.equal(born.ok, true, born.error)
  await lastBirth
  assert.deepEqual(w.read(1).map((a: any) => a.service), ['Forum'])
  assert.deepEqual((await w.list()).accounts[0]!.who, [])
})

test('one that is given while its life is being ended is gone with that life', async () => {
  const w = world()
  const id = await w.add()
  const end = w.m.s.handle({ do: 'creature-end', confirmName: 'Wren' })
  // the end waits for its brain meanwhile, in the turn of this creature
  assert.equal((await w.give(id, 1)).ok, true)
  assert.equal(w.read(1).length, 1)
  assert.equal((await end).ok, true)
  assert.deepEqual([w.read(1), (await w.list()).accounts[0]!.who], [[], []])
  assert.equal((await w.give(id, 1)).status, 409)
})

test('while an end waits for the brain, nothing from the list is in its file, given to it or changed there; the end takes it out again', async (t) => {
  logged(t)
  await Promise.all(['by hand', 'by itself'].map(async (how) => {
    const w = world()
    const id = await w.add()
    await w.give(id, 1); await w.give(id, 2)
    const given = w.read(1)
    if (how === 'by itself') {
      const f = join(w.m.e.keeperData, 'lives.json')
      writeFileSync(f, JSON.stringify(JSON.parse(readFileSync(f, 'utf8')).map((l: object) => ({ ...l, diesAt: 2 }))))
    }
    const check = () => w.m.s.handle({ do: 'life-check' })
    const done = await holdOpen(w.m.brain)
    try {
      const no = await (how === 'by hand' ? w.m.s.handle({ do: 'creature-end', confirmName: 'Wren' }) : check())
      assert.match(no.error!, /still has its memories open/)
      assert.deepEqual(w.read(1), [])
      const r = await w.give(id, 1)
      assert.deepEqual([r.status, w.read(1)], [409, []])
      const l = await w.list()
      assert.deepEqual([l.accounts[0]!.who, l.creatures], [[{ creature: 2 }], [{ creature: 2 }, { creature: 3 }]])
      // a program of its own that was not stopped puts it back: a change takes it out, and brings nothing new
      w.write(1, given)
      const c = await w.m.s.handle({ do: 'account-change', id, set: { username: 'new@example.org', secret: 'SENTINEL-new' } })
      assert.deepEqual([c.ok, c.wrote, w.read(1)], [true, [{ creature: 1, do: 'accounts-remove' }, { creature: 2, do: 'accounts-add' }], []])
      // and a second try finds it as the first did
      w.write(1, w.read(2))
      assert.equal((await check()).ok, false)
      assert.deepEqual(w.read(1), [])
      w.write(1, w.read(2))
    } finally { done() }
    assert.equal((await check()).note, 'died')
    assert.deepEqual(w.read(1), [])
    assert.equal(w.read(2)[0].secret, 'SENTINEL-new')
    assert.equal((await w.give(id, 1)).status, 409)
  }))
})

test('a birth takes back all that was ever given to that place, also when its lives are counted from 1 again', async (t) => {
  logged(t)
  const w = world()
  const id = await w.add()
  await w.give(id, 1); await w.give(id, 2)
  const keeper = w.m.e.keeperData
  await w.m.s.handle({ do: 'creature-end', confirmName: 'Wren' })
  const born = async () => {
    rmSync(join(keeper, 'lives.json'), { force: true })
    const r = await w.m.s.handle({ do: 'creature-new', lifespanDays: null, mode: 'with' })
    assert.equal(r.ok, true, r.error)
    await lastBirth
  }
  // a list that cannot be read or saved: nobody is born, as somebody could inherit
  const file = join(w.m.accounts, 'accounts.sealed'), was = readFileSync(file, 'utf8')
  rmSync(w.file(1), { force: true })
  writeFileSync(file, 'SENTINEL{')
  await born()
  assert.equal(readBirth(keeper)?.state, 'failed'); plain(readBirth(keeper))
  writeFileSync(file, was)
  await born()
  assert.equal(readBirth(keeper), null)
  assert.equal(JSON.parse(readFileSync(join(keeper, 'lives.json'), 'utf8'))[0].lifeId, 1)
  assert.deepEqual(w.saved()[0].given, [{ creature: 2, life: 1 }])
  assert.deepEqual((await w.m.s.handle({ do: 'account-change', id, set: { secret: 'SENTINEL-new' } })).wrote, [{ creature: 2, do: 'accounts-add' }])
  assert.deepEqual(w.read(1), [])
})

test('over the web: each creature\'s own log says that its file was written, and no secret is in an answer, a log or an address', async (t) => {
  const log = logged(t)
  const w = world()
  const { x, two } = await w.web()
  try {
    const cookie = (await fetch(x.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
      const r = await fetch(x.base + path, { method, headers: { cookie, origin: x.base, 'content-type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
      const text = await r.text()
      plain(text)
      return { status: r.status, body: JSON.parse(text) }
    }
    const at = '/api/shared-accounts'
    assert.equal((await call('GET', at, undefined, { cookie: '' })).status, 401)
    assert.equal((await fetch(x.base + at, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(mail) })).status, 403)
    const { id } = (await call('POST', at, mail)).body
    assert.deepEqual(await call('PUT', `${at}/${id}/creatures/2`, { give: true }), { status: 200, body: { ok: true, id } })
    const l = (await call('GET', at)).body
    assert.deepEqual(l.accounts, [{ id, service: 'Mail', username: mail.username, note: mail.note, who: [{ id: 2, name: 'Moss' }], others: [] }])
    assert.deepEqual(l.creatures.map((c: any) => c.id), [1, 2, 3])
    assert.equal((await call('GET', '/api/c/2/accounts')).body.accounts[0].central, true)
    assert.equal((await call('PATCH', `${at}/${id}`, { secret: 'SENTINEL-new' })).status, 200)
    w.write(1, [{ ...mail, by: 'maker' }])
    assert.deepEqual((await call('GET', at)).body.accounts[0].others, [{ id: 1, name: 'Wren' }])
    w.write(2, 'SENTINEL')
    const no = await call('DELETE', `${at}/${id}`)
    assert.deepEqual([no.status, no.body.who], [200, [{ id: 2, name: 'Moss' }]])
    assert.match(no.body.note, /could be cleaned/)
    // by its own way only, and only here
    for (const p of ['/api/command', '/api/c/2/command']) assert.equal((await call('POST', p, { do: 'account-add', account: mail })).status, 400)
    assert.equal((await call('GET', '/api/c/2/shared-accounts')).status, 404)
    const of = (l: EventLog) => l.since(0, 1000).filter((e) => e.type === 'owner-command').map((e) => e.payload as any)
    assert.deepEqual(of(two), [1, 2].map(() => ({ do: 'accounts-add', ok: true, service: 'Mail', username: mail.username })))
    assert.deepEqual(of(x.log).map((p) => [p.do, p.ok]), [['account-add', true], ['account-give', true], ['account-change', true], ['account-remove', true]])
    plain([of(two), of(x.log), log()])
  } finally { await x.close(); two.close() }
})

test('a plain list from before is encrypted once, again without harm, and can be made plain for an older version', async (t) => {
  logged(t)
  const w = world()
  const dir = w.m.accounts, old = join(dir, 'accounts.json'), sealed = join(dir, 'accounts.sealed'), key = keyFor(dir, 'accounts')
  const list = [{ id: 'a1', ...mail, given: [{ creature: 2, life: 1 }] }, { id: 'a2', ...forum, was: [{ service: 'Forum', username: 'r' }] }]
  assert.equal(lockAccounts(dir), null, 'nothing there')
  mkdirSync(dir, { recursive: true })
  writeFileSync(old, JSON.stringify(list))
  w.write(2, [{ ...mail, by: 'maker' }])
  // used as it is until it is moved
  assert.deepEqual((await w.list()).accounts.map((a) => a.id), ['a1', 'a2'])
  assert.equal(lockAccounts(dir), 2)
  assert.deepEqual([existsSync(old), w.saved()], [false, list])
  assert.equal(lockAccounts(dir), null)
  // whoever had one still has it, and nobody else
  assert.deepEqual((await w.list()).accounts.map((a) => a.who), [[{ creature: 2 }], []])

  // stopped after the new one was written, before the old one was gone
  writeFileSync(old, JSON.stringify(list))
  assert.equal(lockAccounts(dir), 2)
  assert.deepEqual([existsSync(old), w.saved()], [false, list])

  // back, and forward again
  assert.equal(unlockAccounts(dir), 2)
  assert.deepEqual([existsSync(sealed), JSON.parse(readFileSync(old, 'utf8')), statSync(old).mode & 0o777], [false, list, 0o600])
  assert.equal(unlockAccounts(dir), null)
  assert.equal(lockAccounts(dir), 2)
  assert.deepEqual(w.saved(), list)

  // an older version began a list of its own meanwhile: neither is thrown away
  writeFileSync(old, JSON.stringify([{ id: 'a3', ...forum }]))
  const both = [readFileSync(old, 'utf8'), readFileSync(sealed, 'utf8')]
  for (const f of [lockAccounts, unlockAccounts]) assert.throws(() => f(dir), /two lists/)
  const r = await w.m.s.handle({ do: 'account-add', account: { ...forum, username: 'x' } })
  assert.deepEqual([r.status, /two lists/.test(r.error!)], [500, true]); plain(r)
  assert.deepEqual([readFileSync(old, 'utf8'), readFileSync(sealed, 'utf8')], both)
  rmSync(old)

  // without its key, or with another one: refused, and no new key is made over it
  const was = readFileSync(key, 'utf8')
  rmSync(key)
  assert.equal((await w.m.s.handle({ do: 'account-add', account: { ...forum, username: 'x' } })).status, 500)
  assert.equal(existsSync(key), false)
  writeFileSync(key, 'ab'.repeat(32))
  assert.throws(() => unlockAccounts(dir), /cannot be read/)
  assert.equal(readFileSync(sealed, 'utf8'), both[1])
  writeFileSync(key, was)
  assert.deepEqual(w.saved(), list)
})

test('a plain list that cannot be encrypted stays, and what is in it is not said', (t) => {
  const log = logged(t)
  const w = world()
  const old = join(w.m.accounts, 'accounts.json')
  mkdirSync(w.m.accounts, { recursive: true })
  writeFileSync(old, 'SENTINEL{')
  assert.throws(() => lockAccounts(w.m.accounts), (err: Error) => !/SENTINEL/.test(err.message))
  assert.equal(readFileSync(old, 'utf8'), 'SENTINEL{')
  // no place for the key
  writeFileSync(old, JSON.stringify([{ id: 'a1', ...forum }]))
  writeFileSync(join(w.m.accounts, '..', 'creature-keys'), '')
  assert.throws(() => lockAccounts(w.m.accounts))
  assert.equal(JSON.parse(readFileSync(old, 'utf8')).length, 1)
  assert.equal(existsSync(join(w.m.accounts, 'accounts.sealed')), false)
  plain(log())
})
