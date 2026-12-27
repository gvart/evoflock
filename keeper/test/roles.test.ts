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
function world(t: TestContext, o: { noReboot?: true } = {}) {
  const lives = new Map<number, { life: number; alone: boolean } | null>([1, 2, 3, 4, 5].map((id) => [id, { life: 1, alone: id === 5 }]))
  const paused = new Set<number>(), did: string[] = [], notes: string[] = [], limits = new Map<number, Limit>(), models = new Map<number, string>(), has = new Set<number>(), now = { t: NOON }
  const quota = { fiveHour: 0.5, week: 0.4 }
  /** which models each may choose for itself, how its wakes ended since, and which of Claude's it has */
  const own = new Map<number, (model?: string) => 'allow' | 'ask' | 'deny' | null>(), ends = new Map<number, string[]>(), family = new Map<number, string>(), claude = { shared: true }
  let fails: string | null = null
  const file = join(mkdtempSync(join(tmpdir(), 'roles-')), 'roles.db')
  const open = () => makeRoles(file, {
    now: () => now.t, ids: () => [...lives.keys()], life: (id) => lives.get(id) ?? null, coming: () => null, paused: (id) => paused.has(id),
    run: async (c, id) => {
      if (fails) return { ok: false, error: fails }
      if (c.do === 'creature-model-get') return { ok: true, mind: { model: { id: models.get(id) ?? 'm1' }, limit: limits.get(id) ?? { kind: 'usage' } } } as never
      if (c.do === 'model-list') return { ok: true, models: [{ id: 'claude', name: 'Claude', ...(claude.shared ? { shared: true } : {}) }, { id: 'm1', name: 'One', money: { day: 10, week: 50 } }, { id: 'm2', name: 'Two', money: { day: 4, week: 20 } }, { id: 'home', name: 'At home' }] } as never
      if (c.do === 'settings-get') return { ok: true, settings: { quota: { ...quota }, models: { routine: family.get(id) ?? 'sonnet', deep: 'opus' } } } as never
      if (c.do === 'connection-list') return { ok: true, connect: { connections: [{ id: 'c1', name: 'Mail', usable: true, who: has.has(id) ? [id] : [] }, { id: 'c2', name: 'Old', usable: false, who: [] }] } } as never
      did.push(`${c.do} ${id}`)
      if (c.do === 'connection-give') { if (c.give) has.add(id); else has.delete(id) }
      if (c.do === 'version-back') return { ok: true, version: 'kept' }
      if (c.do === 'pause') paused.add(id)
      if (c.do === 'resume') paused.delete(id)
      if (c.do === 'creature-model') { limits.set(id, (c as unknown as { limit: Limit }).limit); models.set(id, (c as unknown as { model: string }).model) }
      if (c.do === 'settings' && (c as unknown as { set: { models?: object } }).set.models) family.set(id, (c as unknown as { set: { models: { routine: string } } }).set.models.routine)
      else if (c.do === 'settings') Object.assign(quota, (c as unknown as { set: { quota: object } }).set.quota)
      return { ok: true, ...(c.do === 'version-save' ? { version: 'v1' } : {}) }
    },
    restart: async (id) => { did.push(`restart ${id}`) }, rest: async (id) => { did.push(`rest ${id}`) }, stop: async (id) => { did.push(`stop ${id}`) },
    versions: () => [{ id: 'v9', name: 'Before the move', at: 9 }, { id: 'v8', name: 'Tuesday', at: 8 }], secrets: () => ['hunter2', 'hunter2-long', 'ab', 'line one\nline two'],
    born: async (b) => { did.push(`born ${JSON.stringify(b)}`); lives.set(9, { life: 1, alone: false }); return { creature: 9, life: 1 } },
    breed: async (b) => { did.push(`breed ${b.a} ${b.b}`); return { creature: 9, life: 1 } }, copy: async (of) => { did.push(`copy ${of}`); return { creature: 9, life: 1 } }, end: async (id) => { did.push(`end ${id}`) }, ...(o.noReboot ? {} : { reboot: () => { did.push('reboot') } }),
    note: (id, text) => { notes.push(`${id}: ${text}`) }, ended: (id) => ends.get(id) ?? [],
    policy: { holds: () => null, tool: () => null, reaches: () => false, madeBy: () => false, own: (by, model) => own.get(by)?.(model) ?? null },
  })
  let r = open()
  t.after(() => r.close())
  const role = async (over: object = {}) => (await r.handle({ do: 'role-add', set: { name: 'Coach', who: 1, over: { creatures: [2, 3] }, tools: every('alone'), most: { percent: 50, dollars: 3 }, ...over } })).id!
  const act = async (tool: string, target: number, more: object = {}, by = 1): Promise<ActView> => (await r.handle({ do: 'role-act', by, act: { tool, target, why: 'a reason', ...more } })).act!
  const log = async () => (await r.handle({ do: 'role-log' })).log!
  return { own, ends, family, claude, models, has, get r() { return r }, again: () => { r.close(); r = open() }, lives, paused, did, notes, limits, quota, now, role, act, log, fail: (e: string | null) => { fails = e } }
}
const no = (status: number, say?: RegExp) => (err: unknown) => { assert.ok(err instanceof Refused, String(err)); assert.equal(err.status, status, err.message); if (say) assert.match(err.message, say); return true }

test('one without a role is told nothing, and can do nothing', async (t) => {
  const w = world(t)
  await w.role()
  assert.equal((await w.r.handle({ do: 'role-mine', by: 2 })).mine, null)
  await assert.rejects(w.act('pause', 3, {}, 2), no(404, /^not found$/))
  assert.deepEqual([w.did, await w.log()], [[], []])
})

test('no role sees a password, changes itself or gives a role: there is no such thing to ask for; ending a life must be given', async (t) => {
  const w = world(t)
  await w.role()
  for (const tool of ['creature-end', 'accounts', 'connection-give', 'role-add', 'role-change', 'group-change', 'how', '__proto__']) await assert.rejects(w.act(tool, 2), no(400))
  assert.ok(!TOOLS.some((x) => /password|account|role|memory/.test(x)))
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
  await bad({ tools: { die: 'alone' } }); await bad({ tools: { pause: 'yes' } }); await bad({ tools: { how: 'asks' } }); await bad({ most: { percent: 101 } }); await bad({ most: { dollars: -1 } }); await bad({ may: 1 })
  await bad({ who: 9 }, 409); await bad({ who: 5 }, 409); await bad({ over: { creatures: [9] } }, 409)
  await w.role()
  await bad({}, 409)
  for (const p of Object.values(PRESETS)) await w.role({ who: 2, over: { creatures: [3] }, tools: p }).then((id) => w.r.handle({ do: 'role-remove', id }))
  assert.deepEqual([HOUSEKEEPER.tools.energy, HOUSEKEEPER.tools.stop, HOUSEKEEPER.tools.born], ['alone', 'asks', 'no'])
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

test('what a new role begins with is what the design says', () => {
  const by = (p: Record<string, string>, m: string) => TOOLS.filter((x) => p[x] === m)
  assert.deepEqual(by(PRESETS.help, 'no'), ['thoughts', 'talks', 'connection', 'born', 'breed', 'copy', 'end'])
  assert.deepEqual(by(PRESETS.help, 'asks'), ['rest', 'stop', 'limits', 'model', 'computer', 'join', 'board', 'back'])
  assert.deepEqual(by(PRESETS.all, 'asks'), ['thoughts', 'talks', 'connection', 'born'])
  assert.deepEqual(TOOLS.filter((x) => PRESETS.watch[x] !== 'no'), ['how', 'story', 'remind', 'save'])
})

test('reading is allowed for a day at a time, from the yes on, and ends with the role', async (t) => {
  const w = world(t), id = await w.role({ tools: every('asks') })
  const a = await w.act('thoughts', 2)
  assert.equal(a.state, 'waiting')
  w.now.t += 3 * DAY
  await w.r.answer(a.id, true, undefined)
  w.now.t += DAY - 1000
  assert.deepEqual([(await w.act('thoughts', 2)).id, (await w.act('talks', 2)).state], [a.id, 'waiting'])
  await w.r.handle({ do: 'role-change', id, set: { tools: { thoughts: 'no' } } })
  await assert.rejects(w.act('thoughts', 2), no(403))
  await w.r.handle({ do: 'role-change', id, set: { tools: { thoughts: 'asks' } } })
  w.now.t += 2000
  assert.equal((await w.act('thoughts', 2)).state, 'waiting', 'the day is over')
  assert.match(w.notes[0]!, /^2: the role Coach may read its thoughts for a day/)
  // alone: once in the log, however often it reads; asked for again once the person wants to be asked
  await w.r.handle({ do: 'role-change', id, set: { tools: { story: 'alone' } } })
  const s = await w.act('story', 3)
  assert.deepEqual([s.state, (await w.act('story', 3)).id], ['done', s.id])
  await w.r.handle({ do: 'role-change', id, set: { tools: { story: 'asks' } } })
  assert.equal((await w.act('story', 3)).state, 'waiting')
})

test('what is read has no password in it', async (t) => {
  const w = world(t)
  assert.deepEqual((await w.r.handle({ do: 'role-clean', target: 2, texts: ['it is hunter2-long.', 'or hunter2, about', 'line two', '{"k":"line one\\nline two"}'] })).texts, ['it is [hidden].', 'or [hidden], about', '[hidden]', '{"k":"[hidden]"}'])
})

test('limits for good: step by step never further than it may from what the person set, and undone', async (t) => {
  const w = world(t)
  await w.role({ most: { percent: 50, dollars: 5 } })
  w.limits.set(2, { kind: 'money', day: 2, week: 10 })
  const a = await w.act('limits', 2, { percent: 50 })
  assert.deepEqual([w.limits.get(2), a.canUndo], [{ kind: 'money', day: 3, week: 15 }, true])
  await assert.rejects(w.act('limits', 2, { percent: 10 }), no(409, /more than 50%/))
  w.now.t += DAY
  // not by another model either
  await w.act('model', 2, { pick: 'Two' })
  assert.deepEqual([w.models.get(2), w.limits.get(2)], ['m2', { kind: 'money', day: 3, week: 15 }])
  await assert.rejects(w.act('limits', 2, { percent: 10 }), no(409, /more than 50%/))
  w.now.t += DAY
  await w.act('limits', 2, { percent: -50 })
  assert.deepEqual(w.limits.get(2), { kind: 'money', day: 1.5, week: 7.5 })
  await assert.rejects(w.r.handle({ do: 'role-undo', id: a.id }), no(409, /changed again/))
  // what the person sets counts from then on
  w.limits.set(2, { kind: 'money', day: 2, week: null })
  w.now.t += DAY
  const b = await w.act('limits', 2, { percent: 50 })
  assert.deepEqual(w.limits.get(2), { kind: 'money', day: 3, week: null })
  await w.r.handle({ do: 'role-undo', id: b.id })
  assert.deepEqual(w.limits.get(2), { kind: 'money', day: 2, week: null })
  await assert.rejects(w.act('limits', 3, { percent: 60 }), no(403, /at most 50%/))
  await w.act('limits', 3, { percent: -20 })
  assert.deepEqual(w.quota, { fiveHour: 0.4, week: 0.3 })
})

test('another model: never more money a day than it had, or than the role may spend', async (t) => {
  const w = world(t)
  await w.role({ most: { percent: 50, dollars: 3 } })
  w.limits.set(2, { kind: 'money', day: 8, week: null })
  const a = await w.act('model', 2, { pick: 'm2' })
  assert.deepEqual([a.named, w.limits.get(2)], ['Two', { kind: 'money', day: 4, week: 20 }])
  await w.r.handle({ do: 'role-undo', id: a.id })
  assert.deepEqual([w.models.get(2), w.limits.get(2)], ['m1', { kind: 'money', day: 8, week: null }])
  await assert.rejects(w.act('model', 2, { pick: 'Three' }), no(404))
  w.models.set(3, 'claude')
  await w.act('model', 3, { pick: 'One' })
  assert.deepEqual(w.limits.get(3), { kind: 'money', day: 3, week: null })
  await assert.rejects(w.act('energy', 3, { percent: 10 }), no(409, /\$0\.00 more today/), 'it has given all it may')
})

test('a connection by its name, a version, and a no to one is no no to another', async (t) => {
  const w = world(t)
  await w.role({ tools: { connection: 'asks', back: 'alone', born: 'alone' } })
  assert.deepEqual((await w.r.handle({ do: 'role-choices', by: 1, target: 2 })).choices, { models: [{ id: 'claude', name: 'Claude' }, { id: 'm1', name: 'One' }, { id: 'm2', name: 'Two' }, { id: 'home', name: 'At home' }], connections: [{ id: 'c1', name: 'Mail' }], versions: [{ id: 'v9', name: 'Before the move', at: 9 }, { id: 'v8', name: 'Tuesday', at: 8 }] })
  await assert.rejects(w.r.handle({ do: 'role-choices', by: 1, target: 4 }), no(403))
  await assert.rejects(w.r.handle({ do: 'role-choices', by: 2 }), no(404))
  await assert.rejects(w.act('connection', 2, { pick: 'Old' }), no(404))
  const a = await w.act('connection', 2, { pick: 'mail' })
  assert.deepEqual([a.pick, a.named, a.state], ['c1', 'Mail', 'waiting'])
  await w.r.answer(a.id, true, undefined)
  assert.ok(w.has.has(2))
  await w.r.handle({ do: 'role-undo', id: a.id })
  assert.ok(!w.has.has(2))
  const b = await w.act('back', 2, { pick: 'Tuesday' })
  assert.deepEqual([b.pick, b.canUndo], ['v8', true])
  await assert.rejects(w.act('back', 2), no(400, /version/))
})

test('someone new, a board and the computer are about no one creature', async (t) => {
  const w = world(t)
  const id = await w.role({ over: { all: true } })
  w.models.set(1, 'home')
  await assert.rejects(w.act('born', 2, { words: 'Hello' }), no(400, /target/))
  const born = async (more: object) => (await w.r.handle({ do: 'role-act', by: 1, act: { tool: 'born', why: 'many jobs', ...more } })).act!
  await assert.rejects(born({}), no(400, /first|wakes/))
  const a = await born({ words: 'Hello' })
  assert.deepEqual([a.target, a.days, a.named, a.state, a.canUndo], [9, 90, 'At home', 'done', false])
  assert.equal(w.did.at(-1), 'born {"words":"Hello","days":90,"model":"home","limit":{"kind":"time","minutesPerDay":1440}}')
  await assert.rejects(born({ words: 'And you' }), no(429))
  const board = (await w.r.handle({ do: 'role-act', by: 1, act: { tool: 'board', why: 'empty', pick: '4', named: 'Attic' } }))
  assert.deepEqual([board.yours, board.act!.target, board.act!.named], [true, null, 'Attic'])
  w.did.length = 0
  const computer = () => w.r.handle({ do: 'role-act', by: 1, act: { tool: 'computer', why: 'slow' } })
  assert.equal((await computer()).act!.state, 'done')
  assert.deepEqual(w.did, [...[1, 2, 3, 4, 5, 9].map((x) => `version-save ${x}`), 'reboot'], 'everyone is saved first')
  assert.match(w.notes.at(-1)!, /^1: the role Coach restarted this computer/)
  // it stops everyone, so it has to look after everyone
  await w.r.handle({ do: 'role-change', id, set: { over: { creatures: [2] } } })
  w.now.t += 2 * DAY
  await assert.rejects(computer(), no(403, /reach that far/))
  const v = world(t, { noReboot: true })
  await v.role({ over: { all: true } })
  await assert.rejects(v.r.handle({ do: 'role-act', by: 1, act: { tool: 'computer', why: 'slow' } }), no(409, /from here/))
  assert.deepEqual((await v.r.handle({ do: 'role-list' })).cannot, ['computer'])
})

// ---- one that chooses the model it thinks with itself
const chooses = (t: TestContext, mode: 'allow' | 'ask' = 'allow') => {
  const w = world(t)
  w.own.set(2, () => mode)
  w.models.set(2, 'claude')
  return { ...w, r: w.r, to: (pick: string, by = 2) => w.act('own', by, { pick }, by), now: () => [w.models.get(2), w.limits.get(2)], fail: async (...how: string[]) => { w.ends.set(2, how); await w.r.settle() } }
}

test('only one that was allowed to chooses its own model, never another’s, and a role does not bring that along', async (t) => {
  const w = chooses(t)
  await assert.rejects(w.to('m1', 3), no(404))
  await w.role({ over: { all: true } })
  await assert.rejects(w.to('m1', 1), no(403, /not allowed/), 'whoever may change the model of all others may not change its own')
  assert.equal((await w.act('own', 3, { pick: 'm2' }, 2)).target, 2, 'it is always about itself')
  assert.equal(w.models.get(3), undefined)
  // it has no role: it is told so, and can do nothing else
  const mine = (await w.r.handle({ do: 'role-mine', by: 2 })).mine!
  assert.deepEqual([mine.just, mine.tools, mine.over], [true, { own: 'alone' }, []])
  await assert.rejects(w.act('pause', 3, {}, 2), no(403))
  // and a helper still does for it what it may, without a yes
  assert.equal((await w.act('wake', 2)).state, 'done')
  await assert.rejects(w.r.handle({ do: 'role-add', set: { name: 'X', who: 3, over: { all: true }, tools: { own: 'alone' } } }), no(400))
})

test('it sees what it may choose from, with Claude’s models one by one, and what needs a yes', async (t) => {
  const w = chooses(t)
  w.own.set(2, (m) => (m === 'm1' ? 'ask' : m === 'opus' ? 'deny' : 'allow'))
  const own = async () => (await w.r.handle({ do: 'role-choices', by: 2 })).choices!.own!
  assert.deepEqual(await own(), [{ id: 'sonnet', name: 'Claude Sonnet', now: true }, { id: 'haiku', name: 'Claude Haiku' }, { id: 'm1', name: 'One', asks: true }, { id: 'm2', name: 'Two' }, { id: 'home', name: 'At home' }])
  await assert.rejects(w.to('Claude Opus'), no(403, /not allowed/))
  await w.to('Claude Haiku')
  assert.deepEqual([w.family.get(2), w.models.get(2)], ['haiku', 'claude'], 'only the everyday one changes')
  assert.equal((await w.to('One')).state, 'waiting')
  await w.to('home')
  w.claude.shared = false
  assert.deepEqual((await own()).map((m) => m.id), ['m1', 'm2', 'home'], 'without a sign-in there is no Claude to go to')
})

test('its own model costs no more a day than its person gave it, whatever it had in between', async (t) => {
  const w = chooses(t)
  await w.to('m1')
  assert.deepEqual(w.now(), ['m1', { kind: 'money', day: 2, week: null }], 'it had no limit in money')
  const v = chooses(t)
  v.models.set(2, 'm1'); v.limits.set(2, { kind: 'money', day: 0.5, week: 3 })
  await v.to('sonnet')
  assert.deepEqual(v.now(), ['claude', { kind: 'usage' }])
  await v.to('m2')
  assert.deepEqual(v.now(), ['m2', { kind: 'money', day: 0.5, week: 3 }])
})

test('a new model that does not work is left again, and the agent is told', async (t) => {
  const w = chooses(t)
  const a = await w.to('m1')
  await w.fail()
  assert.equal(w.models.get(2), 'm1', 'it had no wake yet')
  await w.fail('error')
  assert.deepEqual([w.now(), w.did.at(-1)], [['claude', { kind: 'usage' }], 'wake-now 2'])
  const said = (await w.r.handle({ do: 'role-mine', by: 2 })).mine!.answers.find((x) => x.id === a.id)!
  assert.deepEqual([said.state, said.say, said.answeredAt], ['undone', 'the new model did not work, so the one before is back', NOON])
  const n = w.did.length
  await w.fail('error', 'error', 'error')
  assert.equal(w.did.length, n, 'the one its person gave it is not touched')
})

test('it goes back to one that worked, and one that worked gets more tries', async (t) => {
  const w = chooses(t)
  await w.to('m1')
  await w.fail('error', 'rested')
  assert.equal(w.models.get(2), 'm1', 'one bad wake after a good one')
  w.ends.set(2, [])
  await w.to('m2')
  await w.to('home')
  await w.fail('error')
  assert.equal(w.models.get(2), 'm1', 'm2 was never tried')
  await w.fail('error', 'error', 'error')
  assert.equal(w.models.get(2), 'claude')
})

test('what the person sets counts: it is not taken back, and they can undo what it chose', async (t) => {
  const w = chooses(t)
  const a = await w.to('m1')
  await w.r.handle({ do: 'role-undo', id: a.id })
  assert.deepEqual(w.now(), ['claude', { kind: 'usage' }])
  await w.to('m1')
  w.models.set(2, 'home'); w.limits.set(2, { kind: 'time', minutesPerDay: 60 })
  await w.fail('error')
  assert.deepEqual(w.now(), ['home', { kind: 'time', minutesPerDay: 60 }])
})

test('with ask first it waits for a yes, and it can change six times a day', async (t) => {
  const w = chooses(t, 'ask')
  const a = await w.to('m1')
  assert.deepEqual([a.state, w.models.get(2)], ['waiting', 'claude'])
  await w.r.answer(a.id, true, undefined)
  assert.equal(w.models.get(2), 'm1')
  const v = chooses(t)
  for (const m of ['m1', 'm2', 'm1', 'm2', 'm1', 'm2']) await v.to(m)
  await assert.rejects(v.to('m1'), no(429))
})
