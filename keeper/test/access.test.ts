import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ACTIONS, decide, isAct, isThing, type Sourced } from '../src/access-rules.ts'
import { accessGate, Barred } from '../src/access-gate.ts'
import { BUILTIN, makeAccess } from '../src/access.ts'
import { Board } from '../src/board.ts'
import { startBoardServer } from '../src/board-server.ts'
import { closedFor, mayNow, type Connection, type Store } from '../src/connection-store.ts'
import { Refused } from '../src/minds.ts'
import { makeRoles, TOOLS } from '../src/roles.ts'

const DAY = 86_400_000
const rule = (effect: 'allow' | 'ask' | 'deny', d: string[], on: string[], name = 'P'): Sourced => ({ effect, do: d, on, policy: name.toLowerCase(), name, n: 1 })
const no = (status: number, say?: RegExp) => (err: unknown) => { assert.ok(err instanceof Refused, String(err)); assert.equal(err.status, status, err.message); if (say) assert.match(err.message, say); return true }

/** Policies over creatures 1 to 4; 4 lives on its own. 2 and 3 are in the group g1. */
function world(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'access-')), file = join(dir, 'access.json'), now = { t: 1_800_000_000_000 }
  const lives = new Map<number, { life: number; alone: boolean } | null>([1, 2, 3, 4].map((id) => [id, { life: 1, alone: id === 4 }]))
  let told = 0
  const host = { now: () => now.t, ids: () => [...lives.keys()], life: (id: number) => lives.get(id) ?? null, groups: () => [{ id: 'g1', name: 'Researchers', members: [2, 3].filter((id) => lives.get(id)) }], changed: () => { told++ }, leads: (id: number): boolean => roles.leads(id) }
  let a = makeAccess(file, host)
  const add = async (set: object) => (await a.handle({ do: 'access-policy-add', set })).id!
  const give = (policy: string, to: object, on = true) => a.handle({ do: 'access-give', policy, to, give: on })
  const did: string[] = []
  const roles = makeRoles(join(dir, 'roles.db'), {
    now: () => now.t, ids: () => [...lives.keys()], life: (id) => lives.get(id) ?? null, coming: () => null, paused: () => false,
    run: async (c, id) => { did.push(`${c.do} ${id}`); return { ok: true, mind: { model: { id: 'claude' }, limit: { kind: 'usage' } } } as never }, restart: async () => {}, rest: async () => {}, stop: async () => {}, versions: () => [], born: async () => { lives.set(9, { life: 1, alone: false }); return { creature: 9, life: 1 } }, secrets: () => [], note: () => {},
    breed: async (b) => { did.push(`breed ${b.a} ${b.b}`); lives.set(8, { life: 1, alone: false }); return { creature: 8, life: 1 } }, copy: async (of) => { did.push(`copy ${of}`); lives.set(7, { life: 1, alone: false }); return { creature: 7, life: 1 } },
    end: async (id) => { did.push(`end ${id}`); lives.set(id, null) }, made: (by, who) => a.noteMade(by, who),
    policy: { holds: (by) => a.holds(by), tool: (by, tool, target) => a.tool(by, tool, target), reaches: (by, target) => a.reaches(by, target), madeBy: (by, target) => a.madeBy(by, target), own: (by, model) => a.own(by, model), granted: (by, tool, targets) => a.granted(by, tool, targets) }, ended: () => [],
  })
  t.after(() => roles.close())
  return { get a() { return a }, again: () => { a = makeAccess(file, host) }, file, now, lives, add, give, roles, did, told: () => told }
}

test('a never wins over ask first, ask first over a yes, and what no rule speaks of is not allowed', () => {
  const rules = [rule('allow', ['board:*'], ['*'], 'Member'), rule('ask', ['board:found'], ['board:*'], 'Careful'), rule('deny', ['*'], ['board:7'], 'Closed')]
  assert.deepEqual(decide(rules, 'board:post', ['board:3']), { effect: 'allow', by: { policy: 'member', name: 'Member', n: 1 } })
  assert.equal(decide(rules, 'board:found', ['board:new']).by?.name, 'Careful')
  assert.equal(decide(rules, 'board:post', ['board:7']).effect, 'deny')
  assert.deepEqual(decide(rules, 'chat:write', ['room:1']), { effect: 'none' })
  // an agent is also its groups
  assert.equal(decide([rule('allow', ['agent:wake'], ['group:g1'])], 'agent:wake', ['agent:2', 'group:g1']).effect, 'allow')
  assert.equal(decide([rule('allow', ['agent:wake'], ['group:g1'])], 'agent:wake', ['agent:4']).effect, 'none')
})

test('only acts and things that exist can be written into a rule', () => {
  assert.deepEqual(['board:post', 'chat:*', '*', 'agent:wake'].map(isAct), [true, true, true, true])
  assert.deepEqual(['board:delete', 'life:end', 'agent:password', 'access:give', 'board', ''].map(isAct), [false, false, false, false, false, false])
  assert.deepEqual(['board:12', 'room:*', '*', 'group:g1a2b3c4d', 'house:1', 'board:../x'].map(isThing), [true, true, true, true, false, false])
  // the acts for other agents are the tools of roles
  assert.deepEqual([...ACTIONS.agent], [...TOOLS])
})

test('before anything is set up everybody may what they could before, and nothing is written', async (t) => {
  const w = world(t)
  const g = (await w.a.handle({ do: 'access-grid' })).grid!
  assert.deepEqual(g.rows.map((r) => r.to), [{ group: 'everyone' }, { group: 'g1' }, { creature: 1 }, { creature: 2 }, { creature: 3 }, { creature: 4 }])
  assert.deepEqual(g.rows.map((r) => [r.cells.boards.all, r.cells.talk.all, r.cells.connections.all, r.cells.agents.level, r.cells.boards.own, r.cells.boards.from]), g.rows.map(() => ['yes', 'yes', 'yes', 'no', false, 'start']))
  assert.equal(w.a.may(2, 'board:post', ['board:3'])!.effect, 'allow')
  assert.equal(w.a.may(2, 'connection:act', ['connection:c1'])!.effect, 'allow')
  // one of a paired computer, whom nobody here knows, has what everyone has
  assert.equal(w.a.may(1_000_002, 'chat:write', ['room:1'])!.effect, 'allow')
  assert.equal(w.a.holds(2), null)
  assert.equal(existsSync(w.file), false)
})

test('what names a thing itself counts before what speaks of all, and among equals a never wins', () => {
  const rules = [rule('deny', ['board:*'], ['*'], 'All'), rule('allow', ['board:*'], ['board:7'], 'One'), rule('ask', ['board:post'], ['board:7'], 'Careful')]
  assert.equal(decide(rules, 'board:post', ['board:3']).effect, 'deny')
  assert.equal(decide(rules, 'board:read', ['board:7']).effect, 'allow')
  assert.equal(decide(rules, 'board:post', ['board:7']).by?.name, 'Careful')
  assert.equal(decide([rule('allow', ['board:*'], ['board:*']), rule('deny', ['board:*'], ['*'])], 'board:read', ['board:1']).effect, 'allow')
})

test('the grid: an agent follows its group, a group follows everyone, and its own square counts before both', async (t) => {
  const w = world(t)
  const set = (to: object, col: string, v: unknown) => w.a.handle({ do: 'access-grid-set', to, col, set: v })
  const cell = async (creature: number, col: 'boards' | 'talk' | 'connections' | 'agents') => (await w.a.handle({ do: 'access-grid' })).grid!.rows.find((r) => 'creature' in r.to && r.to.creature === creature)!.cells[col]
  await set({ group: 'everyone' }, 'connections', { all: 'ask', items: { c1: 'no', c2: 'ask' } })
  // looking is free, what changes something asks, and the one set apart is closed; what equals the rest is not kept
  assert.deepEqual([w.a.may(1, 'connection:look', ['connection:c9'])!.effect, w.a.may(1, 'connection:act', ['connection:c9'])!.effect, w.a.may(1, 'connection:look', ['connection:c1'])!.effect], ['allow', 'ask', 'deny'])
  assert.deepEqual([(await cell(1, 'connections')).items, (await cell(1, 'connections')).from, (await cell(1, 'connections')).own], [{ c1: 'no' }, 'everyone', false])
  // the group says never: its two follow it, the others still follow everyone
  await set({ group: 'g1' }, 'connections', { all: 'no', items: { c1: 'yes' } })
  assert.deepEqual([2, 3, 1].map((id) => w.a.may(id, 'connection:act', ['connection:c9'])!.effect), ['deny', 'deny', 'ask'])
  assert.deepEqual([w.a.may(2, 'connection:act', ['connection:c1'])!.effect, (await cell(2, 'connections')).from], ['allow', 'g1'])
  assert.equal(w.a.may(2, 'connection:act', ['connection:c9'])!.by?.name, 'Researchers')
  // its own square counts before the group's, with all that the group set apart
  await set({ creature: 2 }, 'connections', { all: 'yes' })
  assert.deepEqual([w.a.may(2, 'connection:act', ['connection:c9'])!.effect, w.a.may(2, 'connection:act', ['connection:c1'])!.effect, w.a.may(3, 'connection:act', ['connection:c9'])!.effect], ['allow', 'allow', 'deny'])
  assert.deepEqual([(await cell(2, 'connections')).own, (await cell(2, 'connections')).from], [true, 'own'])
  // the other squares of the same row still follow
  await set({ group: 'everyone' }, 'boards', { all: 'no', items: { 12: 'ask' } })
  assert.deepEqual([w.a.may(2, 'board:read', ['board:3'])!.effect, w.a.may(2, 'board:read', ['board:12'])!.effect, w.a.may(2, 'board:post', ['board:12'])!.effect], ['deny', 'allow', 'ask'])
  // back to following: null
  await set({ creature: 2 }, 'connections', null)
  assert.equal(w.a.may(2, 'connection:act', ['connection:c9'])!.effect, 'deny')
  // set for a life: whoever lives there next follows again
  await set({ creature: 1 }, 'talk', { all: 'no' })
  assert.equal(w.a.may(1, 'chat:write', ['room:1'])!.effect, 'deny')
  w.lives.set(1, { life: 2, alone: false })
  assert.equal(w.a.may(1, 'chat:write', ['room:1'])!.effect, 'allow')
  // kept, and the relay is told
  w.again()
  assert.equal(w.a.may(3, 'connection:act', ['connection:c9'])!.effect, 'deny')
  assert.ok(w.told() >= 6)
  await assert.rejects(set({ creature: 2 }, 'doors', { all: 'yes' }), no(400))
  await assert.rejects(set({ creature: 2 }, 'boards', { all: 'maybe' }), no(400))
  await assert.rejects(set({ creature: 2 }, 'boards', { all: 'yes', items: { '../x': 'no' } }), no(400))
  await assert.rejects(set({ creature: 9 }, 'boards', { all: 'yes' }), no(409))
})

test('the grid: who manages the others has a role without one being made, and one that lives on its own cannot', async (t) => {
  const w = world(t)
  const set = (to: object, v: unknown) => w.a.handle({ do: 'access-grid-set', to, col: 'agents', set: v })
  await set({ creature: 2 }, 'manage')
  assert.deepEqual(w.a.holds(2), { name: 'Admin', most: { percent: 50, dollars: 5 } })
  assert.deepEqual([w.a.tool(2, 'pause', 3), w.a.tool(2, 'thoughts', 3), w.a.reaches(2, 3), w.a.tool(3, 'pause', 2)], ['allow', 'ask', true, null])
  await set({ group: 'g1' }, 'look')
  // 2 keeps its own, 3 follows the group
  assert.deepEqual([w.a.holds(2)?.name, w.a.holds(3)?.name, w.a.tool(3, 'how', 1), w.a.tool(3, 'pause', 1)], ['Admin', 'Watcher', 'allow', null])
  await set({ creature: 2 }, 'no')
  assert.equal(w.a.holds(2), null)
  await assert.rejects(set({ creature: 4 }, 'help'), no(409, /on its own/))
  await assert.rejects(set({ creature: 3 }, 'all'), no(400))
})

test('a policy of one\'s own: made, given to a group, changed, kept, and gone with what it gave', async (t) => {
  const w = world(t)
  const id = await w.add({ name: 'No money talk', about: 'Keeps them off one board.', rules: [{ effect: 'deny', do: ['board:*'], on: ['board:7'] }] })
  await w.give(id, { group: 'g1' })
  assert.equal(w.a.may(2, 'board:read', ['board:7'])!.effect, 'deny')
  assert.deepEqual(w.a.may(3, 'board:post', ['board:7'])!.by, { policy: id, name: 'No money talk', n: 1, group: 'g1' })
  assert.equal(w.a.may(1, 'board:read', ['board:7'])!.effect, 'allow')
  await w.a.handle({ do: 'access-policy-change', id, set: { rules: [{ effect: 'ask', do: ['board:post'], on: ['board:7'] }] } })
  w.again()
  assert.equal(w.a.may(2, 'board:post', ['board:7'])!.effect, 'ask')
  assert.equal((await w.a.handle({ do: 'access-list' })).view!.policies.find((p) => p.id === id)!.given.groups[0], 'g1')
  await w.a.handle({ do: 'access-policy-remove', id })
  assert.equal(w.a.may(2, 'board:post', ['board:7'])!.effect, 'allow')
  assert.ok(w.told() >= 4)
  await assert.rejects(w.add({ name: 'member', rules: [] }), no(409, /this name already/))
  await assert.rejects(w.add({ name: 'X', rules: [{ effect: 'allow', do: ['life:end'], on: ['*'] }] }), no(400, /do must list acts/))
  await assert.rejects(w.add({ name: 'X', rules: [{ effect: 'maybe', do: ['*'], on: ['*'] }] }), no(400, /allow, ask or deny/))
  await assert.rejects(w.a.handle({ do: 'access-policy-change', id: 'admin', set: { rules: [] } }), no(409, /make a copy/))
  await assert.rejects(w.give('member', { group: 'nope' }), no(404))
})

test('ask first: the person is asked once, a yes holds for a day, a no keeps it from asking again that day', async (t) => {
  const w = world(t)
  await w.give(await w.add({ name: 'Careful', rules: [{ effect: 'ask', do: ['board:found'], on: ['*'] }] }), { creature: 2 })
  assert.equal(w.a.may(2, 'board:found', ['board:new'])!.effect, 'ask')
  const ask = (await w.a.handle({ do: 'access-ask', creature: 2, act: 'board:found', thing: 'board:new', named: '' })).ask!
  assert.equal((await w.a.handle({ do: 'access-ask', creature: 2, act: 'board:found', thing: 'board:new', named: '' })).ask!.id, ask.id)
  assert.deepEqual(w.a.asks().map((x) => x.state), ['waiting'])
  assert.equal(w.a.answer(ask.id, true, undefined).state, 'done')
  assert.deepEqual(w.a.may(2, 'board:found', ['board:new'])!.effect, 'allow')
  assert.deepEqual((await w.a.handle({ do: 'access-of', creature: 2 })).of!.yes, [{ act: 'board:found', thing: 'board:new' }])
  assert.throws(() => w.a.answer(ask.id, false, undefined), no(409))
  w.now.t += DAY + 1
  assert.equal(w.a.may(2, 'board:found', ['board:new'])!.effect, 'ask')
  const again = (await w.a.handle({ do: 'access-ask', creature: 2, act: 'board:found', thing: 'board:new', named: '' })).ask!
  assert.equal(w.a.answer(again.id, false, 'not now').say, 'not now')
  await assert.rejects(w.a.handle({ do: 'access-ask', creature: 2, act: 'board:found', thing: 'board:new', named: '' }), no(403, /said no/))
})

test('the gate of the board: lets through, refuses, and asks the person where a policy says ask first', async (t) => {
  const w = world(t)
  await w.give(await w.add({ name: 'Careful', rules: [{ effect: 'ask', do: ['board:found'], on: ['*'] }, { effect: 'deny', do: ['board:*'], on: ['board:7'] }] }), { creature: 2 })
  let calls = 0
  const gate = accessGate(async (c, creature) => { calls++; try { return { ok: true, access: await w.a.handle({ ...c, creature }) } } catch (err) { return { ok: false, status: (err as Refused).status, error: (err as Error).message } } }, () => w.now.t)
  const g = await gate(2)
  await g.need('board:post', 'board:3')
  assert.deepEqual([g.sees('board:read', 'board:3'), g.sees('board:read', 'board:7')], [true, false])
  await assert.rejects(g.need('board:post', 'board:7'), (err: unknown) => err instanceof Barred && err.status === 403 && /not allowed/.test(err.message))
  await assert.rejects(g.need('board:found', 'board:new'), (err: unknown) => err instanceof Barred && /is asked/.test(err.message))
  w.a.answer(w.a.asks()[0]!.id, true, undefined)
  // what the helper said is used for a few seconds
  await assert.rejects((await gate(2)).need('board:found', 'board:new'), Barred)
  w.now.t += 4000
  await (await gate(2)).need('board:found', 'board:new')
  assert.equal(calls, 4)
  // the helper is away: as it said last, and never without anything it said
  const away = accessGate(async () => ({ ok: false, error: 'cannot reach the helper' }))
  await assert.rejects(away(2), (err: unknown) => err instanceof Barred && err.status === 503)
})

test('an admin by policy alone: it has a role without one being made, bounded by what the policy says', async (t) => {
  const w = world(t)
  assert.equal((await w.roles.handle({ do: 'role-mine', by: 1 })).mine, null)
  await w.give('admin', { creature: 1 })
  const mine = (await w.roles.handle({ do: 'role-mine', by: 1 })).mine!
  assert.deepEqual([mine.name, mine.over, mine.tools.pause, mine.tools.thoughts, mine.most], ['Admin', [2, 3, 4], 'alone', 'asks', { percent: 50, dollars: 5 }])
  const act = async (tool: string, target: number, by = 1) => (await w.roles.handle({ do: 'role-act', by, act: { tool, target, why: 'a reason' } })).act!
  assert.equal((await act('pause', 2)).state, 'done')
  assert.deepEqual(w.did, ['pause 2'])
  const asked = await act('thoughts', 3)
  assert.deepEqual([asked.state, asked.role], ['waiting', { id: 'p1', name: 'Admin' }])
  assert.equal((await w.roles.answer(asked.id, true, undefined)).act!.state, 'done')
  // never itself, and nobody without the policy
  await assert.rejects(act('pause', 1), no(403))
  await assert.rejects(act('pause', 1, 2), no(404))
  // a never of another policy counts over it
  await w.give(await w.add({ name: 'Hands off Pip', rules: [{ effect: 'deny', do: ['agent:pause', 'agent:stop'], on: ['agent:3'] }] }), { creature: 1 })
  await assert.rejects(act('pause', 3), no(403, /does not let you/))
  assert.equal((await act('wake', 3)).state, 'done')
  // taken away: it is nobody again, and what waited goes
  await w.give('admin', { creature: 1 }, false)
  assert.equal((await w.roles.handle({ do: 'role-mine', by: 1 })).mine, null)
  await assert.rejects(act('wake', 2), no(404))
})

test('a policy for a group of agents reaches only them, and one that lives on its own cannot get it', async (t) => {
  const w = world(t)
  const mentor = await w.add({ name: 'Mentor', rules: [{ effect: 'allow', do: ['agent:how', 'agent:wake'], on: ['group:g1'] }, { effect: 'ask', do: ['agent:pause'], on: ['agent:3'] }], most: { percent: 10, dollars: 1 } })
  await w.give(mentor, { creature: 2 })
  const mine = (await w.roles.handle({ do: 'role-mine', by: 2 })).mine!
  assert.deepEqual([mine.over, mine.tools], [[3], { how: 'alone', wake: 'alone', pause: 'asks' }])
  await assert.rejects(w.roles.handle({ do: 'role-act', by: 2, act: { tool: 'wake', target: 1, why: 'x' } }), no(403, /look after nobody/))
  await assert.rejects(w.give(mentor, { creature: 4 }), no(409, /on its own/))
  assert.deepEqual((await w.a.handle({ do: 'access-check', creature: 2, act: 'agent:pause', thing: 'agent:3' })).decision, { effect: 'ask', by: { policy: mentor, name: 'Mentor', n: 2 } })
  assert.equal((await w.a.handle({ do: 'access-check', creature: 2, act: 'agent:wake', thing: 'agent:1' })).decision!.effect, 'none')
})

test('connections: a policy can close one, or make what changes something wait for a yes, and never gives more', async (t) => {
  const w = world(t)
  const c = (may: 'look' | 'alone'): Connection => ({ id: 'c1', name: 'Mail', kind: 'x', guide: '', values: {}, may, given: [{ creature: 2, life: 1 }, { creature: 3, life: 1 }] })
  const store = (): Store => ({ v: 1, kinds: [], connections: [], free: [{ creature: 2, life: 1 }, { creature: 3, life: 1 }], access: w.a.forRelay() })
  assert.deepEqual([mayNow(store(), c('alone'), 2), closedFor(store(), c('alone'), 2)], ['alone', false])
  await w.give(await w.add({ name: 'Mail with a yes', rules: [{ effect: 'ask', do: ['connection:act'], on: ['connection:c1'] }] }), { creature: 2 })
  assert.deepEqual([mayNow(store(), c('alone'), 2), mayNow(store(), c('look'), 2), mayNow(store(), c('alone'), 3)], ['ask', 'look', 'alone'])
  await w.give(await w.add({ name: 'No mail', rules: [{ effect: 'deny', do: ['connection:*'], on: ['connection:c1'] }] }), { group: 'g1' })
  assert.deepEqual([closedFor(store(), c('alone'), 2), closedFor(store(), c('alone'), 3), mayNow(store(), c('alone'), 3)], [true, true, 'look'])
  // without policies written there: as before there were any
  assert.deepEqual([mayNow({ v: 1, kinds: [], connections: [] }, c('alone'), 2), closedFor({ v: 1, kinds: [], connections: [] }, c('alone'), 2)], ['ask', false])
})

test('on the board itself: a closed board is as one it is not on, a never refuses a post, and founding waits for a yes', async (t) => {
  const w = world(t)
  const board = new Board(join(mkdtempSync(join(tmpdir(), 'access-board-')), 'board.db'), () => w.now.t)
  const gate = accessGate(async (c, creature) => { try { return { ok: true, access: await w.a.handle({ ...c, creature }) } } catch (err) { return { ok: false, status: (err as Refused).status, error: (err as Error).message } } }, () => w.now.t)
  const s = await startBoardServer({ board, port: 0, host: '127.0.0.1', access: gate, creatureOf: (tok) => ({ 'tok-2': 2, 'tok-3': 3 } as Record<string, number>)[tok] ?? null, nameOf: () => null })
  t.after(() => s.close())
  const as = (tok: string) => async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`http://127.0.0.1:${s.port}${path}`, { method, headers: { authorization: `Bearer ${tok}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
    return { status: r.status, body: await r.json() as any }
  }
  const two = as('tok-2'), three = as('tok-3')
  // with Member alone everything is as before
  const first = await two('POST', '/threads', { title: 'Moths', text: 'one' })
  assert.equal(first.status, 200)
  assert.equal((await three('GET', '/threads')).body.threads.length, 1)
  const home = (await two('GET', '/boards')).body.boards[0].id as number
  await w.give(await w.add({ name: 'Quiet', rules: [{ effect: 'deny', do: ['board:post'], on: [`board:${home}`] }, { effect: 'ask', do: ['board:found'], on: ['*'] }] }), { creature: 2 })
  await w.give(await w.add({ name: 'Shut out', rules: [{ effect: 'deny', do: ['board:read'], on: [`board:${home}`] }] }), { creature: 3 })
  w.now.t += 4000
  const no = await two('POST', `/threads/${first.body.threadId}/posts`, { text: 'two' })
  assert.deepEqual([no.status, /not allowed/.test(no.body.error)], [403, true])
  assert.equal((await two('GET', '/threads')).body.threads.length, 1)
  const found = await two('POST', '/boards/found', { name: 'Night owls', about: 'What flies after dark', open: true })
  assert.deepEqual([found.status, /is asked/.test(found.body.error), w.a.asks().map((a) => [a.creature, a.act, a.state])], [403, true, [[2, 'board:found', 'waiting']]])
  // three does not see the board any more, nor what is on it
  assert.deepEqual([(await three('GET', '/boards')).body.boards, (await three('GET', '/threads')).body.threads, (await three('GET', `/threads/${first.body.threadId}`)).status], [[], [], 404])
  w.a.answer(w.a.asks()[0]!.id, true, undefined)
  w.now.t += 4000
  const now = await two('POST', '/boards/found', { name: 'Night owls', about: 'What flies after dark', open: true })
  assert.deepEqual([now.status, now.body.error], [200, undefined])
})

test('the grid: Full makes, breeds and copies by itself and asks before it ends a life; Manage does none of it', async (t) => {
  const w = world(t), set = (to: object, s: unknown) => w.a.handle({ do: 'access-grid-set', to, col: 'agents', set: s })
  const act = async (a: object, by = 1) => (await w.roles.handle({ do: 'role-act', by, act: { why: 'a reason', ...a } })).act!
  await set({ creature: 1 }, 'manage')
  for (const tool of ['breed', 'copy', 'end']) await assert.rejects(act({ tool, target: 2, ...(tool === 'breed' ? { pick: '3', named: 'Three', words: 'Hello' } : {}) }), no(403, /does not let you/))
  await set({ creature: 1 }, 'full')
  assert.equal((await act({ tool: 'copy', target: 2 })).state, 'done')
  assert.equal((await act({ tool: 'breed', target: 2, pick: '3', named: 'Three', words: 'Hello' })).state, 'done')
  await assert.rejects(act({ tool: 'breed', target: 2, pick: '2', named: 'Two', words: 'Hello' }), no(403, /two different parents/))
  assert.deepEqual(w.did.filter((d) => /^(breed|copy|end)/.test(d)), ['copy 2', 'breed 2 3'])
  // ending a life waits for the person, and is done after their yes
  const end = await act({ tool: 'end', target: 3 })
  assert.equal(end.state, 'waiting')
  assert.ok(!w.did.includes('end 3'))
  await w.roles.answer(end.id, true, undefined)
  assert.ok(w.did.includes('end 3'))
  const g = (await w.a.handle({ do: 'access-grid' })).grid!
  assert.equal(g.rows.find((r) => 'creature' in r.to && r.to.creature === 1)!.cells.agents.level, 'full')
})

test('the grid: a level of one\'s own, over only the ones it made itself or over one group', async (t) => {
  const w = world(t), set = (to: object, s: unknown) => w.a.handle({ do: 'access-grid-set', to, col: 'agents', set: s })
  const act = async (a: object, by = 1) => (await w.roles.handle({ do: 'role-act', by, act: { why: 'a reason', ...a } })).act!
  const parts = { see: 'yes', help: 'no', run: 'no', make: 'yes', end: 'yes' }
  await assert.rejects(w.a.handle({ do: 'access-level-set', set: { name: 'Full', parts } }), no(409, /this name already/))
  await assert.rejects(w.a.handle({ do: 'access-level-set', set: { name: 'Breeder', parts: { ...parts, end: 'often' } } }), no(400, /each yes, ask or no/))
  const id = (await w.a.handle({ do: 'access-level-set', set: { name: 'Breeder', parts } })).id!
  await assert.rejects(set({ creature: 1 }, { level: 'l00000000' }), no(400, /a level of your own/))
  await assert.rejects(set({ creature: 1 }, { level: id, over: { group: 'nope' } }), no(400, /over is/))
  // over only what it made itself: nobody yet, so it can make someone new and nothing else
  await set({ creature: 1 }, { level: id, over: 'made' })
  await assert.rejects(act({ tool: 'end', target: 2 }), no(403, /look after nobody/))
  const born = await act({ tool: 'born', words: 'Hello' })
  assert.equal(born.state, 'done')
  assert.deepEqual(w.a.tool(1, 'end', 9), 'allow')
  assert.equal(w.a.tool(1, 'end', 2), null)
  assert.equal(w.a.tool(1, 'wake', 9), null, 'helping is not in this level')
  assert.equal((await act({ tool: 'end', target: 9 })).state, 'done')
  // over one group
  await set({ creature: 1 }, { level: id, over: { group: 'g1' } })
  assert.equal(w.a.tool(1, 'copy', 2), 'allow')
  assert.equal(w.a.tool(1, 'copy', 4), null)
  const v = (await w.a.handle({ do: 'access-grid' })).grid!
  assert.deepEqual(v.levels, [{ id, name: 'Breeder', parts }])
  assert.deepEqual(v.rows.find((r) => 'creature' in r.to && r.to.creature === 1)!.cells.agents.over, { group: 'g1' })
  // changed: ending asks now; removed: who had it follows again
  await w.a.handle({ do: 'access-level-set', id, set: { parts: { ...parts, end: 'ask' } } })
  assert.equal(w.a.tool(1, 'end', 2), 'ask')
  w.again()
  assert.equal(w.a.tool(1, 'end', 2), 'ask', 'kept')
  await w.a.handle({ do: 'access-level-remove', id })
  assert.equal(w.a.tool(1, 'end', 2), null)
  assert.equal((await w.a.handle({ do: 'access-grid' })).grid!.rows.find((r) => 'creature' in r.to && r.to.creature === 1)!.cells.agents.level, 'no')
})

test('its own model is for the person to choose until they say otherwise, and a yes about all agents does not change that', async (t) => {
  const w = world(t)
  const set = (to: object, col: string, v: unknown) => w.a.handle({ do: 'access-grid-set', to, col, set: v })
  assert.equal((await w.a.handle({ do: 'access-grid' })).grid!.rows[0]!.cells.model.all, 'no')
  await set({ creature: 1 }, 'agents', 'full')
  assert.deepEqual([w.a.own(1), w.a.own(1, 'm1')], ['deny', 'deny'])
  await set({ creature: 1 }, 'model', { all: 'yes', items: { m1: 'ask', opus: 'no' } })
  assert.deepEqual([undefined, 'm1', 'opus', 'm2'].map((m) => w.a.own(1, m)), ['allow', 'ask', 'deny', 'allow'])
  // only one model
  await set({ group: 'g1' }, 'model', { all: 'no', items: { haiku: 'yes' } })
  assert.deepEqual([w.a.own(2), w.a.own(2, 'haiku'), w.a.own(2, 'm1'), w.a.own(3, 'haiku')], ['allow', 'allow', 'deny', 'allow'])
  // it is no role, and lets it do nothing for others
  assert.equal(w.a.holds(2), null)
  assert.equal(w.a.tool(2, 'model', 3), null)
})

/** Asks for one permission and says yes to it. */
async function allowed(w: ReturnType<typeof world>, c: object, always = false) {
  const { ask } = await w.a.handle({ do: 'access-right-ask', creature: 1, named: '', why: 'I need it', ...c })
  return w.a.answer(ask!.id, true, undefined, false, always)
}
const born = (w: ReturnType<typeof world>) => w.roles.handle({ do: 'role-act', by: 1, act: { tool: 'born', words: 'Hello', why: 'many jobs' } })

test('a permission by number: five new ones are five, whatever holds for others, and one that failed does not count', async (t) => {
  const w = world(t)
  // Full makes one a day by itself
  await w.a.handle({ do: 'access-grid-set', to: { creature: 1 }, col: 'agents', set: 'full' })
  await born(w)
  await assert.rejects(born(w), no(429, /ask_permission/))
  await allowed(w, { act: 'agent:born', on: ['agent:*'], times: 3 })
  await born(w); await born(w)
  w.a.answer((await w.a.handle({ do: 'access-right-ask', creature: 1, act: 'agent:born', on: ['agent:*'], named: '', why: 'x', times: 2 })).ask!.id, false, 'enough')
  await born(w)
  await assert.rejects(born(w), no(429, /often enough/))
  w.again()
  assert.equal((await w.a.handle({ do: 'access-right-mine', creature: 1 })).mine!.grants[0]!.did, 3)
})

test('a permission holds for a day, or until it is taken back; what the person sets afterwards ends it', async (t) => {
  const w = world(t), wake = { act: 'agent:wake', on: ['agent:2'] }, may = (target = 2) => w.a.tool(1, 'wake', target)
  assert.equal(may(), null)
  await allowed(w, wake)
  assert.deepEqual([may(), may(3), w.a.reaches(1, 2), w.a.reaches(1, 3)], ['allow', null, true, false])
  assert.equal((await w.a.handle({ do: 'access-right-ask', creature: 1, ...wake, named: '', why: 'x' })).already, true)
  w.now.t += DAY + 1
  assert.equal(may(), null)
  await allowed(w, wake, true)
  w.now.t += 30 * DAY
  assert.equal(may(), 'allow')
  await w.a.handle({ do: 'access-grid-set', to: { creature: 1 }, col: 'agents', set: 'look' })
  assert.equal(may(), null)
  // what waits is only for the life that asked
  const { ask } = await w.a.handle({ do: 'access-right-ask', creature: 1, ...wake, named: '', why: 'x' })
  w.lives.set(1, { life: 2, alone: false })
  assert.throws(() => w.a.answer(ask!.id, true, undefined), no(409))
})

test('what the person decided cannot be asked for, and some things only for today', async (t) => {
  const w = world(t), ask = (c: object) => w.a.handle({ do: 'access-right-ask', creature: 1, named: '', why: 'x', ...c })
  await assert.rejects(ask({ act: 'agent:computer', on: ['agent:*'] }), no(403))
  await assert.rejects(ask({ act: 'board:post', on: ['board:1'] }), no(403))
  await assert.rejects(ask({ act: 'agent:wake', on: ['agent:2'], why: '' }), no(400, /why/))
  await assert.rejects(w.a.handle({ do: 'access-right-ask', creature: 4, act: 'agent:wake', on: ['agent:2'], named: '', why: 'x' }), no(409))
  const end = (await ask({ act: 'agent:end', on: ['agent:2'] })).ask!
  assert.throws(() => w.a.answer(end.id, true, undefined, false, true), no(400, /today only/))
  // a never for everybody that nobody chose is no decision about this one; its own square is
  await allowed(w, { act: 'self:model', on: ['model:m1'] })
  assert.deepEqual([w.a.own(1, 'm1'), w.a.own(1, 'm2')], ['allow', 'deny'])
  await w.a.handle({ do: 'access-grid-set', to: { creature: 1 }, col: 'model', set: { all: 'no' } })
  assert.equal(w.a.own(1, 'm1'), 'deny')
  await assert.rejects(ask({ act: 'self:model', on: ['model:m1'] }), no(403, /decided/))
  await w.a.handle({ do: 'access-grid-set', to: { creature: 1 }, col: 'agents', set: 'no' })
  await assert.rejects(ask({ act: 'agent:wake', on: ['agent:2'] }), no(403, /decided/))
})

test('packages: each set is a question of its own, and with programs of somebody else a yes is only for these', async (t) => {
  const w = world(t), pack = (packages: object) => w.a.handle({ do: 'access-right-ask', creature: 1, act: 'home:packages', on: ['home:packages'], named: 'the package x', why: 'x', packages })
  const one = (await pack({ npm: ['a'] })).ask!, two = (await pack({ npm: ['b'] })).ask!
  assert.notEqual(one.id, two.id); assert.equal((await pack({ npm: ['a'] })).ask!.id, one.id)
  w.a.answer(one.id, true, undefined); assert.ok((await pack({ npm: ['a'] })).ask, 'a yes to these is no permission for more')
  w.a.answer(two.id, true, undefined, false, true); assert.equal((await pack({ npm: ['c'] })).already, true)
  const strange = (await pack({ npm: ['c'], each: true })).ask!
  assert.throws(() => w.a.answer(strange.id, true, undefined, false, true), no(400, /today only/)); assert.equal(w.a.answer(strange.id, true, undefined).state, 'done')
  await assert.rejects(pack({ npm: ['file:/etc'] }), no(400)); await assert.rejects(w.a.handle({ do: 'access-right-ask', creature: 1, act: 'home:packages', on: ['home:packages'], named: '', why: 'x' }), no(400, /which packages/))
})

test('two that look after each other ask each time, until the person allows it for that one by name', async (t) => {
  const w = world(t), wake = () => w.roles.handle({ do: 'role-act', by: 1, act: { tool: 'wake', target: 2, why: 'work is there' } })
  for (const creature of [1, 2]) await w.a.handle({ do: 'access-grid-set', to: { creature }, col: 'agents', set: 'manage' })
  assert.equal((await wake()).act!.state, 'waiting')
  // the rules say yes, and it is asked all the same: so it can ask not to be
  const r = await w.a.handle({ do: 'access-right-ask', creature: 1, act: 'agent:wake', on: ['agent:2'], named: '', why: 'x' })
  assert.equal(r.already, undefined)
  // the other question goes on waiting, and closes with the yes
  assert.deepEqual([w.a.met().length, w.roles.met().length], [0, 0])
  w.a.answer(r.ask!.id, true, undefined, false, true)
  assert.equal(w.roles.met().length, 1)
  assert.equal((await wake()).act!.state, 'done')
  assert.equal((await w.a.handle({ do: 'access-right-ask', creature: 1, act: 'agent:wake', on: ['agent:2'], named: '', why: 'x' })).already, true)
})

test('asked to stop asking: one question for several acts, of which the person leaves some out', async (t) => {
  const w = world(t), ask = (c: object) => w.a.handle({ do: 'access-right-ask', creature: 1, named: '', why: 'You want to be asked less', on: ['agent:2', 'agent:3'], ...c })
  await w.a.handle({ do: 'access-grid-set', to: { creature: 1 }, col: 'agents', set: 'manage' })
  for (const bad of ['agent:end', 'agent:thoughts', 'agent:born', 'self:model']) await assert.rejects(ask({ act: 'agent:wake', also: [bad] }), no(400, /together/))
  // what it does alone already is not asked for
  const one = (await ask({ act: 'agent:wake', also: ['agent:connection'] })).ask!
  assert.deepEqual([one.act, one.right!.also], ['agent:connection', undefined])
  await w.a.handle({ do: 'access-grid-set', to: { creature: 1 }, col: 'agents', set: 'look' })
  const q = (await ask({ act: 'agent:wake', also: ['agent:pause', 'agent:connection'] })).ask!
  assert.throws(() => w.a.answer(q.id, true, undefined, false, true, ['agent:end']), no(400, /at least one/))
  assert.throws(() => w.a.answer(q.id, true, undefined, false, true, []), no(400, /at least one/))
  w.a.answer(q.id, true, undefined, false, true, ['agent:wake', 'agent:pause'])
  assert.deepEqual((['wake', 'pause', 'connection'] as const).map((x) => w.a.tool(1, x, 3)), ['allow', 'allow', null])
  w.again(); w.now.t += 40 * DAY
  assert.equal(w.a.tool(1, 'pause', 2), 'allow')
  const { grants } = (await w.a.handle({ do: 'access-right-mine', creature: 1 })).mine!
  await w.a.handle({ do: 'access-right-drop', id: grants[0]!.id })
  assert.equal(w.a.tool(1, 'pause', 2), null)
})

test('a yes to one act can allow such acts from now on: for this one, for all, or the everyday help', async (t) => {
  const w = world(t), { makeAsks } = await import('../src/asks.ts'), asks = makeAsks(null, () => w.roles, () => w.a)
  for (const creature of [1, 2]) await w.a.handle({ do: 'access-grid-set', to: { creature }, col: 'agents', set: 'manage' })
  const act = async (tool: string, more: object = {}) => (await w.roles.handle({ do: 'role-act', by: 1, act: { tool, target: 2, why: 'x', ...more } })).act!
  const a = await act('wake'), waits = (await asks.handle({ do: 'ask-list' })).asks!.find((x) => x.id === `r${a.id}`)!
  assert.deepEqual('always' in waits && waits.always, { tool: 'wake', one: 2, all: [2, 3, 4], daily: ['remind', 'wake', 'pause', 'rest', 'restart', 'save'] })
  const say = (scope: string, id = a.id) => asks.handle({ do: 'ask-answer', id: `r${id}`, yes: true, for: 'always', scope })
  await assert.rejects(say('everything'), no(400, /only once/))
  assert.equal((await say('daily')).one!.state, 'done')
  assert.deepEqual([(await act('pause')).state, (await act('restart')).state], ['done', 'done'])
  // what is not in it asks as before, and what opens a mind has no such yes
  const stop = await act('stop'), mind = await act('thoughts')
  assert.deepEqual([stop.state, mind.state], ['waiting', 'waiting'])
  await assert.rejects(say('one', mind.id), no(400, /only once/))
  await assert.rejects(say('one', a.id), no(409))
  assert.equal(w.a.tool(1, 'thoughts', 2), 'ask')
})
