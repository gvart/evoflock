import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { accessGate } from '../src/access-gate.ts'
import { rulesOfLevel } from '../src/access-rules.ts'
import { makeAccess } from '../src/access.ts'
import { askText, type Ask } from '../src/asks.ts'
import { Chat } from '../src/chat.ts'
import { whiteboardForCreature } from '../src/whiteboard-serve.ts'
import { Whiteboards } from '../src/whiteboards.ts'

// What one may do on a single whiteboard is kept by Access; the whiteboards ask it, and an agent that manages one brings others.
const T0 = Date.UTC(2026, 11, 26)
async function world(t: { after(fn: () => unknown): void }) {
  const dir = mkdtempSync(join(tmpdir(), 'wb-levels-')), now = { t: T0 }
  const names = new Map([[1, 'Alba'], [2, 'Moss'], [3, 'Pip'], [4, 'Juno']])
  const people = { ids: () => [...names.keys()], name: (id: number) => names.get(id) ?? null, life: (id: number) => (names.has(id) ? { id: 1, bornAt: T0, alone: false } : undefined) }
  const chat = new Chat(join(dir, 'chat.db'), () => now.t, people)
  const told: { to: number; text: string }[] = []
  const all = new Whiteboards(join(dir, 'whiteboards.db'), () => now.t, people, (to, d) => told.push({ to: to.creature, text: d.text }))
  const a = makeAccess(join(dir, 'access.json'), { now: () => now.t, ids: () => [...names.keys()], life: (id) => (names.has(id) ? { life: 1, alone: false } : null), groups: () => [] })
  const helper = async (c: Record<string, unknown>) => { try { return { ok: true as const, access: await a.handle(c) } } catch (err) { return { ok: false as const, error: (err as Error).message, status: (err as { status?: number }).status } } }
  const access = accessGate((c, id) => helper({ ...c, creature: id }) as never, () => now.t)
  const route = whiteboardForCreature({ whiteboards: all, chat, access: (id) => access(id), level: async (creature, board, level) => { const r = await helper({ do: 'access-wb-set', creature, board, level }); if (!r.ok) throw new Error(r.error); access.forget(creature); return r.access?.was ?? null } })
  const server = createServer((req, res) => { void route(Number(req.headers['x-me']), req, res) })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  t.after(() => { server.close(); all.close() })
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/whiteboard/do`
  /** One act of an agent: what it is told, or the refusal with its status. */
  const act = async (me: number, body: object): Promise<{ status: number; say: string }> => {
    const r = await fetch(url, { method: 'POST', headers: { 'x-me': String(me), 'content-type': 'application/json' }, body: JSON.stringify(body) }), v = await r.json() as { say?: string; error?: string }
    return { status: r.status, say: v.say ?? v.error ?? '' }
  }
  const life = (id: number) => ({ creature: id, life: 1 })
  /** One whiteboard as the person has it; each agent's own are in that list too. */
  const one = (id: number) => all.list(null).find((v) => v.id === id)!
  return { all, a, act, chat, life, now, told, helper, one }
}

test('a level is rules of Access: what lies above it is never done there', () => {
  assert.deepEqual(rulesOfLevel(12, 0), [{ effect: 'deny', do: ['whiteboard:comment', 'whiteboard:write', 'whiteboard:manage'], on: ['whiteboard:12'] }])
  assert.deepEqual(rulesOfLevel(12, 2), [{ effect: 'deny', do: ['whiteboard:manage'], on: ['whiteboard:12'] }])
  assert.deepEqual(rulesOfLevel(12, 3), [])
})

test('who makes a whiteboard manages it and brings one it knows, with no more than it says', async (t) => {
  const w = await world(t)
  const made = await w.act(1, { do: 'new', title: 'Lisbon plan', team: [2] })
  assert.match(made.say, /you manage it/)
  const b = w.all.list(null).find((v) => v.own === null)!.id
  assert.equal(w.one(b).maker.creature, 1)
  // the others of the team change it, as before there were levels, and do not manage it
  assert.equal((await w.act(2, { do: 'put', board: b, kind: 'note', text: 'Sintra by train' })).status, 200)
  const not = await w.act(2, { do: 'bring', board: b, who: 3 })
  assert.equal(not.status, 403)
  assert.match(not.say, /you may change it and comment/)
  // one it never met stays unknown to it
  const stranger = await w.act(1, { do: 'bring', board: b, who: 3, as: 'look' })
  assert.equal(stranger.status, 403)
  assert.match(stranger.say, /only bring one you know/)
  w.chat.meet([w.life(1), w.life(3)], 'room')
  const brought = await w.act(1, { do: 'bring', board: b, who: 3, as: 'look' })
  assert.equal(brought.status, 200, brought.say)
  assert.match(brought.say, /Pip is on the whiteboard "Lisbon plan" now and may only look/)
  assert.match(w.told.find((x) => x.to === 3)!.text, /Alba put you on the whiteboard "Lisbon plan"\. You may only look there/)
  assert.deepEqual(w.one(b).members.find((m) => m.creature === 3)!.by, { creature: 1, name: 'Alba' })
  // it stands under what changed, with whom it is about, so that the person can take it back
  const change = w.all.get(b, null)!.changes.find((c) => c.what === 'brought')!
  assert.deepEqual([change.by.name, change.label, change.about], ['Alba', 'Pip, who may only look', 3])
  // Pip looks, and does no more
  assert.match((await w.act(3, { do: 'list' })).say, /Lisbon plan.*you may only look/)
  assert.match((await w.act(3, { do: 'look', board: b })).say, /Here you may only look\./)
  for (const body of [{ do: 'put', board: b, kind: 'note', text: 'x' }, { do: 'comment', board: b, text: 'x' }, { do: 'off', board: b, who: 2 }]) {
    const r = await w.act(3, body)
    assert.equal(r.status, 403)
    assert.match(r.say, /on this whiteboard you may only look/)
  }
  // Access has it as rules, and says so to whoever asks what Pip may do
  assert.equal((await w.a.handle({ do: 'access-check', creature: 3, act: 'whiteboard:write', thing: `whiteboard:${b}` })).decision!.effect, 'deny')
  assert.equal((await w.a.handle({ do: 'access-check', creature: 3, act: 'whiteboard:read', thing: `whiteboard:${b}` })).decision!.effect, 'allow')
  assert.deepEqual((await w.a.handle({ do: 'access-grid' })).grid!.wb, [{ creature: 3, board: b, level: 0 }])
  assert.deepEqual((await w.a.handle({ do: 'access-wb-on', board: b, creatures: [1, 3] })).on, [{ creature: 1, level: null, write: 'allow' }, { creature: 3, level: 0, write: 'allow' }])
  // only what the person said for whiteboards closes them: a level that does not write is no "never"
  await w.a.handle({ do: 'access-grid-set', to: { creature: 3 }, col: 'whiteboards', set: { all: 'no' } })
  assert.deepEqual((await w.a.handle({ do: 'access-wb-on', board: b, creatures: [3] })).on, [{ creature: 3, level: 0, write: 'deny' }])
  await w.a.handle({ do: 'access-grid-set', to: { creature: 3 }, col: 'whiteboards', set: { all: 'ask' } })
  assert.deepEqual((await w.a.handle({ do: 'access-wb-on', board: b, creatures: [3] })).on, [{ creature: 3, level: 0, write: 'ask' }])
  await w.a.handle({ do: 'access-grid-set', to: { creature: 3 }, col: 'whiteboards', set: null })
  // more for Pip: comment, then edit
  assert.equal((await w.act(1, { do: 'level', board: b, who: 3, as: 'comment' })).status, 200)
  assert.equal((await w.act(3, { do: 'comment', board: b, text: 'the 9:41 is faster' })).status, 200)
  assert.equal((await w.act(3, { do: 'put', board: b, kind: 'note', text: 'x' })).status, 403)
  assert.equal((await w.act(1, { do: 'level', board: b, who: 3, as: 'edit' })).status, 200)
  assert.equal((await w.act(3, { do: 'put', board: b, kind: 'note', text: 'x' })).status, 200)
  // a second one that manages cannot touch who made it
  assert.equal((await w.act(1, { do: 'level', board: b, who: 2, as: 'manage' })).status, 200)
  for (const body of [{ do: 'off', board: b, who: 1 }, { do: 'level', board: b, who: 1, as: 'look' }]) {
    const r = await w.act(2, body)
    assert.equal(r.status, 403)
    assert.match(r.say, /made this whiteboard/)
  }
  // taken off, it is gone for Pip, and Access forgets what it might do there
  assert.equal((await w.act(2, { do: 'off', board: b, who: 3 })).status, 200)
  assert.equal((await w.act(3, { do: 'look', board: b })).status, 404)
  assert.deepEqual((await w.a.handle({ do: 'access-grid' })).grid!.wb, [{ creature: 2, board: b, level: 3 }])
  // and anybody leaves by itself
  assert.equal((await w.act(2, { do: 'leave', board: b })).status, 200)
  assert.deepEqual(w.one(b).members.map((m) => m.name), ['Alba'])
  assert.deepEqual((await w.a.handle({ do: 'access-grid' })).grid!.wb, [])
})

test('where Access says ask first, bringing waits for the person, in words they can read', async (t) => {
  const w = await world(t)
  await w.act(1, { do: 'new', title: 'Lisbon plan' })
  const b = w.all.list(null).find((v) => v.own === null)!.id
  w.all.change(b, { add: [3] })
  w.chat.meet([w.life(1), w.life(4)], 'room')
  await w.a.handle({ do: 'access-grid-set', to: { creature: 1 }, col: 'whiteboards', set: { all: 'ask' } })
  w.now.t += 5000
  const asked = await w.act(1, { do: 'bring', board: b, who: 4, as: 'edit' })
  assert.equal(asked.status, 403)
  assert.match(asked.say, /your person is asked/)
  assert.deepEqual(w.one(b).members.map((m) => m.name), ['Alba', 'Pip'])
  const ask = w.a.asks()[0]!
  assert.deepEqual([ask.creature, ask.act, ask.thing, ask.state], [1, 'whiteboard:manage', `whiteboard:${b}`, 'waiting'])
  assert.equal(askText({ id: ask.id, creature: 1, at: ask.at, state: ask.state, answeredAt: null, say: null, grant: ask } as Ask, () => 'Alba'), 'It wants to bring Juno onto the whiteboard "Lisbon plan", to edit. A yes holds for a day.')
  // the question says whom it is about, so the person can bring that one themselves, only to look
  assert.deepEqual(ask.bring, { who: 4, board: b })
  // looking goes on meanwhile; changing asks as well
  assert.equal((await w.act(1, { do: 'look', board: b })).status, 200)
  assert.equal((await w.act(1, { do: 'put', board: b, kind: 'note', text: 'x' })).status, 403)
  w.a.answer(ask.id, true, undefined)
  w.now.t += 5000
  const again = await w.act(1, { do: 'bring', board: b, who: 4, as: 'edit' })
  assert.equal(again.status, 200, again.say)
  assert.deepEqual(w.one(b).members.map((m) => m.name), ['Alba', 'Pip', 'Juno'])
  // never closes it wholly, whatever the level
  await w.a.handle({ do: 'access-grid-set', to: { creature: 4 }, col: 'whiteboards', set: { all: 'no' } })
  w.now.t += 5000
  assert.match((await w.act(4, { do: 'list' })).say, /^The whiteboards you are on:$/)
  assert.equal((await w.act(4, { do: 'look', board: b })).status, 404)
})

test('a no to one question alone lets it ask again; a changed level remembers what was before', async (t) => {
  const w = await world(t)
  await w.act(1, { do: 'new', title: 'Lisbon plan' })
  const b = w.all.list(null).find((v) => v.own === null)!.id
  w.chat.meet([w.life(1), w.life(3), w.life(4)], 'room')
  // an agent lowers one: under what changed it stands with what was before
  assert.equal((await w.act(1, { do: 'bring', board: b, who: 3, as: 'edit' })).status, 200)
  assert.equal((await w.act(1, { do: 'level', board: b, who: 3, as: 'look' })).status, 200)
  const c = w.all.get(b, null)!.changes.find((x) => x.what === 'level')!
  assert.deepEqual([c.about, c.was], [3, 2])
  // the person brings Juno themselves, only to look, and says no to this one question: Alba may ask for another
  await w.a.handle({ do: 'access-grid-set', to: { creature: 1 }, col: 'whiteboards', set: { all: 'ask' } })
  w.now.t += 5000
  assert.equal((await w.act(1, { do: 'bring', board: b, who: 4 })).status, 403)
  const ask = w.a.asks()[0]!
  const no = w.a.answer(ask.id, false, 'Your person put Juno on the whiteboard themselves, only to look.', true)
  assert.deepEqual([no.state, no.part], ['no', true])
  w.all.change(b, { add: [4], level: 0 })
  w.now.t += 5000
  // who is on it already is not asked for again
  assert.equal((await w.act(1, { do: 'bring', board: b, who: 4 })).status, 409)
  const next = await w.act(1, { do: 'off', board: b, who: 3 })
  assert.match(next.say, /your person is asked/)
  // a plain no holds for the day
  w.a.answer(w.a.asks()[0]!.id, false, undefined)
  w.now.t += 5000
  assert.match((await w.act(1, { do: 'off', board: b, who: 3 })).say, /said no/)
})

test('a room of Talk on a whiteboard: who is in the room is on it, with what the room may do', async (t) => {
  const w = await world(t)
  await w.act(1, { do: 'new', title: 'Lisbon plan' })
  const b = w.all.list(null).find((v) => v.own === null)!.id
  const room = w.chat.openRoom('Trip', [3, 4])
  w.all.roomOn(b, room, 'Trip')
  assert.equal(w.one(b).room, room)
  // Pip is in the room: at its next act it is on the whiteboard, to look, and stands there with the room
  assert.match((await w.act(3, { do: 'list' })).say, /"Lisbon plan".*you may only look/s)
  assert.deepEqual(w.one(b).members.map((m) => [m.name, m.room]), [['Alba', undefined], ['Pip', room]])
  assert.equal((await w.act(3, { do: 'put', board: b, kind: 'note', text: 'x' })).status, 403)
  // the room may comment now: who comes with it later may the same
  await w.a.handle({ do: 'access-wb-set', creature: 3, board: b, level: 1 })
  w.now.t += 5000
  await w.act(4, { do: 'list' })
  assert.deepEqual(w.all.withRoom(b), [3, 4])
  assert.equal((await w.act(4, { do: 'comment', board: b, text: 'Hello', x: 10, y: 10 })).status, 200)
  // something said for one alone takes it out of the row; one taken off alone does not come back with the room
  assert.equal((await w.act(1, { do: 'level', board: b, who: 4, as: 'edit' })).status, 200)
  assert.deepEqual(w.all.withRoom(b), [3])
  w.all.change(b, { remove: [3] })
  await w.act(3, { do: 'list' })
  assert.deepEqual(w.one(b).members.map((m) => m.name), ['Alba', 'Juno'])
  // the room off, and on again: Pip is back
  w.all.roomOn(b, null, 'Trip'); w.all.roomOn(b, room, 'Trip')
  await w.act(3, { do: 'list' })
  assert.deepEqual(w.one(b).members.map((m) => m.name), ['Alba', 'Pip', 'Juno'])
})
