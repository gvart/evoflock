import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Refused } from '../src/minds.ts'
import type { Limit } from '../src/models.ts'
import { HOUSEKEEPER, makeRoles, PRESETS, TOOLS, type ActView, type Role } from '../src/roles.ts'
import { parseCommand } from '../src/web-roles.ts'

const DAY = 86_400_000, NOON = new Date(2026, 11, 24, 12).getTime()
const every = (m: string) => Object.fromEntries(TOOLS.map((t) => [t, t === 'how' && m === 'asks' ? 'alone' : m]))

/** Roles over creatures 1 to 5 that are only numbers here; 5 lives on its own. */
function world(t: TestContext) {
  const lives = new Map<number, { life: number; alone: boolean } | null>([1, 2, 3, 4, 5].map((id) => [id, { life: 1, alone: id === 5 }]))
  const paused = new Set<number>(), did: string[] = [], notes: string[] = [], limits = new Map<number, Limit>(), now = { t: NOON }
  const quota = { fiveHour: 0.5, week: 0.4 }
  let fails: string | null = null
  const file = join(mkdtempSync(join(tmpdir(), 'roles-')), 'roles.db')
  const open = () => makeRoles(file, {
    now: () => now.t, ids: () => [...lives.keys()], life: (id) => lives.get(id) ?? null, coming: () => null, paused: (id) => paused.has(id),
    run: async (c, id) => {
      if (fails) return { ok: false, error: fails }
      if (c.do === 'creature-model-get') return { ok: true, mind: { model: { id: 'm1' }, limit: limits.get(id) ?? { kind: 'usage' } } } as never
      if (c.do === 'model-list') return { ok: true, models: [{ id: 'm1', money: { day: 10 } }] } as never
      if (c.do === 'settings-get') return { ok: true, settings: { quota: { ...quota } } } as never
      did.push(`${c.do} ${id}`)
      if (c.do === 'pause') paused.add(id)
      if (c.do === 'resume') paused.delete(id)
      if (c.do === 'creature-model') limits.set(id, (c as unknown as { limit: Limit }).limit)
      if (c.do === 'settings') Object.assign(quota, (c as unknown as { set: { quota: object } }).set.quota)
      return { ok: true, ...(c.do === 'version-save' ? { version: 'v1' } : {}) }
    },
    restart: async (id) => { did.push(`restart ${id}`) }, rest: async (id) => { did.push(`rest ${id}`) }, note: (id, text) => { notes.push(`${id}: ${text}`) },
  })
  let r = open()
  t.after(() => r.close())
  const role = async (over: object = {}) => (await r.handle({ do: 'role-add', set: { name: 'Coach', who: 1, over: { creatures: [2, 3] }, tools: every('alone'), most: { percent: 50, dollars: 3 }, ...over } })).id!
  const act = async (tool: string, target: number, more: object = {}, by = 1): Promise<ActView> => (await r.handle({ do: 'role-act', by, act: { tool, target, why: 'a reason', ...more } })).act!
  const log = async () => (await r.handle({ do: 'role-log' })).log!
  return { get r() { return r }, again: () => { r.close(); r = open() }, lives, paused, did, notes, limits, quota, now, role, act, log, fail: (e: string | null) => { fails = e } }
}
const no = (status: number, say?: RegExp) => (err: unknown) => { assert.ok(err instanceof Refused, String(err)); assert.equal(err.status, status, err.message); if (say) assert.match(err.message, say); return true }

test('one without a role is told nothing, and can do nothing', async (t) => {
  const w = world(t)
  await w.role()
  assert.equal((await w.r.handle({ do: 'role-mine', by: 2 })).mine, null)
  await assert.rejects(w.act('pause', 3, {}, 2), no(404, /^not found$/))
  assert.deepEqual([w.did, await w.log()], [[], []])
})

test('no role ends a life, sees a password, changes itself or gives a role: there is no such thing to ask for', async (t) => {
  const w = world(t)
  await w.role()
  for (const tool of ['end', 'creature-end', 'accounts', 'connection-give', 'role-add', 'role-change', 'group-change', 'how', 'model', '__proto__']) await assert.rejects(w.act(tool, 2), no(400))
  assert.ok(!TOOLS.some((x) => /end|password|account|role|connection|memory/.test(x)))
  // nor a field that would carry one
  await assert.rejects(w.act('pause', 2, { tools: every('alone') }), no(400, /unexpected/))
  // never itself, whatever the role says, also by a group or all
  await assert.rejects(w.act('energy', 1, { percent: 10 }), no(403))
  const g = (await w.r.handle({ do: 'group-add', set: { name: 'Both', members: [1, 2] } })).id!
  const [r] = (await w.r.handle({ do: 'role-list' })).roles!
  await w.r.handle({ do: 'role-change', id: r!.id, set: { over: { all: true, creatures: [1, 2], groups: [g] } } })
  await assert.rejects(w.act('pause', 1), no(403))
  assert.deepEqual((await w.r.handle({ do: 'role-mine', by: 1 })).mine!.over, [2, 3, 4, 5])
  assert.deepEqual(w.did, [])
})

test('it reaches only those it looks after, and only with what its role allows', async (t) => {
  const w = world(t)
  await w.role({ tools: { wake: 'alone', how: 'alone' } })
  await w.act('wake', 2)
  await assert.rejects(w.act('wake', 4), no(403, /nobody like that/))
  await assert.rejects(w.act('wake', 99), no(403, /nobody like that/), 'one that is not there sounds the same')
  await assert.rejects(w.act('pause', 2), no(403, /does not let you/))
  await assert.rejects(w.r.handle({ do: 'role-act', by: 1, act: { tool: 'wake', target: 3 } }), no(400, /why/))
  // whoever is born there later is somebody else
  w.lives.set(2, { life: 2, alone: false })
  await assert.rejects(w.act('wake', 2), no(403))
  // and so is whoever comes after the one that had the role
  w.lives.set(1, { life: 2, alone: false })
  assert.equal((await w.r.handle({ do: 'role-mine', by: 1 })).mine, null)
  await assert.rejects(w.act('wake', 3), no(404))
  assert.deepEqual(w.did, ['wake-now 2'])
  assert.equal((await w.r.handle({ do: 'role-list' })).roles![0]!.holder, 'gone')
})

test('what needs a yes waits; a yes does it, a no holds for the day, and an old question is gone', async (t) => {
  const w = world(t)
  const id = await w.role({ tools: every('asks') })
  const a = await w.act('pause', 2)
  assert.deepEqual([a.state, a.asked, w.did], ['waiting', true, []])
  assert.equal((await w.act('pause', 2)).id, a.id, 'asked again, it is the same question')
  assert.deepEqual(w.r.asks().map((x) => [x.id, x.state]), [[a.id, 'waiting']])
  assert.equal((await w.r.answer(a.id, true, undefined)).act!.state, 'done')
  await assert.rejects(w.r.answer(a.id, true, undefined), no(409))
  assert.deepEqual(w.did, ['pause 2'])
  assert.match(w.notes[0]!, /^2: the role Coach paused it: a reason$/)
  const b = await w.act('restart', 3)
  assert.equal((await w.r.answer(b.id, false, 'let it be')).act!.say, 'let it be')
  await assert.rejects(w.act('restart', 3), no(403, /said no/))
  w.now.t += DAY + 1
  const c = await w.act('restart', 3)
  assert.equal(c.state, 'waiting')
  // taken from the role meanwhile: a yes comes too late
  await w.r.handle({ do: 'role-change', id, set: { tools: { restart: 'no' } } })
  await assert.rejects(w.r.answer(c.id, true, undefined), no(409))
  const d = await w.act('wake', 3)
  w.now.t += 7 * DAY + 1
  assert.deepEqual(w.r.asks().find((x) => x.id === d.id)?.state, 'gone')
  const mine = (await w.r.handle({ do: 'role-mine', by: 1 })).mine!
  assert.deepEqual(mine.answers.map((x) => x.state), ['gone', 'gone', 'no', 'done'])
  assert.deepEqual(w.did, ['pause 2'])
})

test('two that look after each other always need a yes', async (t) => {
  const w = world(t)
  await w.role()
  await w.role({ name: 'Other', who: 2, over: { creatures: [1] } })
  assert.equal((await w.act('energy', 2, { percent: 10 })).state, 'waiting')
  assert.equal((await w.act('energy', 1, { percent: 10 }, 2)).state, 'waiting')
  assert.equal((await w.act('wake', 3)).state, 'done')
})

test('stopped, no role does anything, also not what was said yes to; it goes on when it is let', async (t) => {
  const w = world(t)
  await w.role({ tools: every('asks') })
  const a = await w.act('wake', 2)
  await w.r.handle({ do: 'role-stop', stop: true })
  w.again()
  await assert.rejects(w.act('wake', 3), no(403, /stopped all helpers/))
  await assert.rejects(w.r.answer(a.id, true, undefined), no(409))
  assert.equal((await w.r.handle({ do: 'role-mine', by: 1 })).mine!.stopped, true)
  await w.r.handle({ do: 'role-stop', stop: false })
  assert.equal((await w.r.answer(a.id, true, undefined)).act!.state, 'done')
})

test('a role lets go on only what a role paused, and never what the person did', async (t) => {
  const w = world(t)
  await w.role()
  w.paused.add(2) // the person
  await assert.rejects(w.act('pause', 2, { off: true }), no(409, /your person paused it/))
  assert.ok(w.paused.has(2))
  await w.act('pause', 3)
  await w.act('pause', 3, { off: true })
  assert.ok(!w.paused.has(3))
  await w.act('pause', 3)
  w.r.touched(3) // the person made it theirs
  await assert.rejects(w.act('pause', 3, { off: true }), no(409))
  // paused by a command of the person: theirs too
  w.paused.clear()
  await w.r.handle({ do: 'role-do', act: { tool: 'pause', target: 2 } })
  await assert.rejects(w.act('pause', 2, { off: true }), no(409))
})

test('energy: no more than the role may give, once a day for each, and back at midnight', async (t) => {
  const w = world(t)
  await w.role({ over: { creatures: [2, 3, 4] } })
  for (const id of [2, 3, 4]) w.limits.set(id, { kind: 'money', day: 4, week: null } as Limit)
  await assert.rejects(w.act('energy', 2, { percent: 51 }), no(403, /at most 50%/))
  await w.act('energy', 2, { percent: 50 })
  assert.equal((w.limits.get(2) as { day: number }).day, 6)
  await assert.rejects(w.act('energy', 2, { percent: 10 }), no(409, /already/))
  // $2 of $3 is given: two at once do not both get the rest
  const both = await Promise.allSettled([w.act('energy', 3, { percent: 25 }), w.act('energy', 4, { percent: 25 })])
  assert.deepEqual(both.map((x) => x.status).sort(), ['fulfilled', 'rejected'])
  await w.r.settle()
  assert.equal((w.limits.get(2) as { day: number }).day, 6, 'not before the day is over')
  w.now.t += 12 * 3_600_000
  w.again()
  w.fail('away')
  t.mock.method(console, 'error', () => {})
  await w.r.settle()
  w.fail(null)
  await w.r.settle()
  assert.deepEqual([2, 3, 4].map((id) => (w.limits.get(id) as { day: number }).day), [4, 4, 4])
  // what the person set meanwhile is left as it is
  w.now.t += DAY
  await w.act('energy', 2, { percent: 10 })
  w.limits.set(2, { kind: 'money', day: 1, week: null } as Limit)
  w.now.t += DAY
  await w.r.settle()
  assert.equal((w.limits.get(2) as { day: number }).day, 1)
})

test('energy on a plan and in time; undone, it is as before at once', async (t) => {
  const w = world(t)
  await w.role()
  const a = await w.act('energy', 2, { percent: 20 })
  assert.deepEqual(w.quota, { fiveHour: 0.6, week: 0.5 })
  assert.equal((await w.log())[0]!.canUndo, true)
  await w.r.handle({ do: 'role-undo', id: a.id })
  assert.deepEqual(w.quota, { fiveHour: 0.5, week: 0.4 })
  await assert.rejects(w.r.handle({ do: 'role-undo', id: a.id }), no(409))
  w.limits.set(3, { kind: 'time', minutesPerDay: 100 } as Limit)
  await w.act('energy', 3, { percent: 50 })
  assert.equal((w.limits.get(3) as { minutesPerDay: number }).minutesPerDay, 150)
})

test('the log has all of it, with why; what can be undone is, and nothing else', async (t) => {
  const w = world(t)
  await w.role()
  const pause = await w.act('pause', 2), save = await w.act('save', 2), wake = await w.act('wake', 3)
  w.fail('it did not work')
  await assert.rejects(w.act('wake', 3))
  w.fail(null)
  assert.deepEqual((await w.log()).map((a) => [a.tool, a.target, a.state, a.why, a.canUndo]), [['wake', 3, 'failed', 'a reason', false], ['wake', 3, 'done', 'a reason', false], ['save', 2, 'done', 'a reason', true], ['pause', 2, 'done', 'a reason', true]])
  await assert.rejects(w.r.handle({ do: 'role-undo', id: wake.id }), no(409))
  assert.equal((await w.r.handle({ do: 'role-undo', id: pause.id })).act!.state, 'undone')
  assert.ok(!w.paused.has(2))
  await w.r.handle({ do: 'role-undo', id: save.id })
  assert.deepEqual(w.did, ['pause 2', 'version-save 2', 'wake-now 3', 'resume 2', 'version-set 2'])
  // a pause that ended since cannot be undone
  const again = await w.act('pause', 3)
  await w.act('pause', 3, { off: true })
  await assert.rejects(w.r.handle({ do: 'role-undo', id: again.id }), no(409))
})

test('a role can do the same only so often a day', async (t) => {
  const w = world(t)
  await w.role()
  for (let i = 0; i < 4; i++) await w.act('wake', 2)
  await assert.rejects(w.act('wake', 2), no(429))
  await w.act('wake', 3)
  w.now.t += DAY + 1
  await w.act('wake', 2)
})

test('a role is checked whole: who, over whom, what and how much', async (t) => {
  const w = world(t)
  const bad = async (over: object, status = 400) => assert.rejects(w.role(over), no(status))
  await bad({ name: ' ' }); await bad({ over: {} }); await bad({ over: { creatures: [1] } }); await bad({ over: { groups: ['g1'] } })
  await bad({ tools: { end: 'alone' } }); await bad({ tools: { pause: 'yes' } }); await bad({ tools: { how: 'asks' } }); await bad({ most: { percent: 101 } }); await bad({ most: { dollars: -1 } }); await bad({ may: 1 })
  await bad({ who: 9 }, 409); await bad({ who: 5 }, 409); await bad({ over: { creatures: [9] } }, 409)
  await w.role()
  await bad({}, 409)
  for (const p of Object.values(PRESETS)) await w.role({ who: 2, over: { creatures: [3] }, tools: p }).then((id) => w.r.handle({ do: 'role-remove', id }))
  assert.equal(HOUSEKEEPER.tools.energy, 'asks')
  // a new one can do nothing until it is said
  const id = await w.role({ who: 3, over: { creatures: [2] }, tools: undefined, most: undefined })
  const r = (await w.r.handle({ do: 'role-list' })).roles!.find((x) => x.id === id)!
  assert.ok((Object.values(r.tools) as Role['tools'][keyof Role['tools']][]).every((m) => m === 'no'))
})

test('commands as they are typed', () => {
  const here = [{ id: 1, name: 'Wren' }, { id: 2, name: 'Old Moss' }, { id: 3, name: 'Fern' }, { id: 4, name: 'Fern' }, { id: 5, name: null }]
  const p = (s: unknown) => parseCommand(s, here)
  assert.deepEqual(p('/how'), { tool: 'how', who: [1, 2, 3, 4, 5] })
  assert.deepEqual(p('/Pause  old moss '), { tool: 'pause', who: [2] })
  assert.deepEqual(p('/go @Wren'), { tool: 'pause', off: true, who: [1] })
  assert.deepEqual(p('/energy Old Moss 20%'), { tool: 'energy', percent: 20, who: [2] })
  assert.deepEqual(p('/save all'), { tool: 'save', who: [1, 2, 3, 4, 5] })
  assert.deepEqual(p('/rest 4'), { tool: 'rest', who: [4] })
  for (const [s, say] of [['/fern', /no such command/], ['pause Wren', /no such command/], ['/pause', /say who/], ['/pause Fern', /number, 3 or 4/], ['/pause Bob', /nobody/], ['/restart all', /one at a time/], ['/energy Wren', /how much/], [5, /no such/]] as const) assert.match(String(p(s)), say)
})
