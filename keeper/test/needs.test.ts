import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createBrain, makeWorld, PASSWORD, T0 } from './fixtures/seed.ts'
import { mindWorld, PRICE } from './fixtures/minds.ts'
import { sameAct } from '../src/fine.ts'
import { EventLog } from '../src/log.ts'
import { readSteps } from '../src/many.ts'
import { Gathering, ofBody, readNeeds, reasonsOf, type Facts, type One, type Wait } from '../src/needs.ts'
import type { PlanSpent } from '../src/plan-use.ts'
import type { Command, Result } from '../src/helper.ts'

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
const calm: Facts = { now: T0, alerts: [], paused: false, tried: null, unborn: null, aliveAt: T0, odd: null, spent: { today: 0, usual: null, of: null }, limited: false, asks: [], wrote: null }
const kinds = (over: Partial<Facts>) => reasonsOf({ ...calm, ...over }).map((r) => `${r.kind} ${r.what}`)
const spent = (today: number, usual: number | null, of: number | null = null) => ({ spent: { today, usual, of } })
const login = { kind: 'login' as const, at: T0 - HOUR, text: 'It cannot think.', level: 'warn' as const }

test('one that failed is listed until it is told to try again, and again when that brought nothing', () => {
  assert.deepEqual(kinds({}), [])
  assert.deepEqual(kinds({ alerts: [login] }), ['failed login'])
  assert.deepEqual(kinds({ alerts: [login], tried: T0 - 2 * HOUR }), ['failed login'], 'that was before it failed')
  assert.deepEqual(kinds({ alerts: [login], tried: T0 - MIN }), [])
  assert.deepEqual(kinds({ alerts: [login], tried: T0 - 11 * MIN }), ['failed login'])
  assert.deepEqual(kinds({ alerts: [login], aliveAt: T0 - 21 * MIN }), ['failed stopped'], 'said once, by its cause')
  assert.deepEqual(kinds({ unborn: 'no room' }), ['failed birth'])
})

test('what one used on a day can be called fine, and is then not told that day, also of one on a paired host', () => {
  const day = { creature: 3, midnight: T0 - HOUR }
  const [r] = reasonsOf({ ...calm, ...spent(2, 0.1), day })
  assert.equal(r!.id, `u3-usual-${T0 - HOUR}`)
  const one: One = { name: 'Pip', reasons: [r!], spent: { today: 2, usual: 0.1, of: null }, machine: [] }
  const g = new Gathering(T0); g.add(3, one)
  const there = readNeeds(JSON.parse(JSON.stringify(g.done())))!
  const far = new Gathering(T0); far.addHost('h1', 'Attic', there, { online: true, at: T0 })
  const list = far.done()
  assert.equal(list.creatures[0]!.reasons[0]!.id, `h1:u3-usual-${T0 - HOUR}`)
  const again = new Gathering(T0); again.addHost('h1', 'Attic', there, { online: true, at: T0 })
  const quiet = again.done([{ id: `h1:u3-usual-${T0 - HOUR}`, until: T0 + DAY }])
  // it is not among what was put off, as it doesn't come back
  assert.deepEqual([quiet.count, quiet.later], [0, []])
})

test('one that spends a lot: near its limit, or twice what it usually does; not over cents', () => {
  assert.deepEqual(kinds(spent(2.4, null, 2.5)), ['spends limit'])
  assert.deepEqual(kinds(spent(2, 0.1, 2.5)), ['spends usual'])
  assert.deepEqual(kinds(spent(0.9, 0.1)), [])
  assert.deepEqual(kinds(spent(6, 5)), [])
  assert.deepEqual(kinds(spent(4, null)), [])
  assert.deepEqual(kinds(spent(5, null)), ['spends usual'])
  assert.equal(reasonsOf({ ...calm, ...spent(3.1, 0.8) })[0]!.text, '$3.10 since midnight. On other days $0.80.')
  assert.deepEqual(kinds({ ...spent(3, 1, 3), limited: true }), [], 'a limit was set today')
})

test('on a plan it goes by parts of the plan, never by dollars', () => {
  const plan = (over: Partial<PlanSpent>, today = 0) => ({ spent: { today, usual: null, of: null, plan: { today: 0, usual: 0.03, five: 0, fiveOf: 1, week: 0, weekOf: 0.5, ...over } } })
  const said = (x: Partial<Facts>) => reasonsOf({ ...calm, ...x }).map((r) => [r.what, r.text])
  assert.deepEqual(kinds(plan({}, 40)), [], 'what it paid by use before it had a plan is another thing')
  assert.deepEqual(said(plan({ today: 0.12, week: 0.2 })), [['plan-day', '12% of your plan’s week since midnight. On other days 3%.']])
  assert.deepEqual(kinds(plan({ today: 0.09 })), [], 'twice its usual, and still little')
  assert.deepEqual(kinds(plan({ today: 0.12, usual: 0.08 })), [])
  assert.deepEqual([kinds(plan({ today: 0.19, usual: null })), kinds(plan({ today: 0.2, usual: null }))], [[], ['spends plan-day']])
  assert.deepEqual(said(plan({ five: 0.5 })), [['plan-five', 'It used 50% of your plan’s five hours by itself. All who think with your plan share them.']])
  assert.deepEqual(kinds(plan({ five: 0.24, fiveOf: 0.25 })), [], 'that part was chosen')
  assert.deepEqual(kinds(plan({ today: 0.02, week: 0.46 })), ['spends plan-week'])
  assert.deepEqual(kinds(plan({ today: 0.01, week: 0.48 })), [], 'it was said on the day it got there')
  assert.deepEqual(kinds({ spent: { today: 6, usual: null, of: null, key: true } }), ['spends key'])
  for (const x of [plan({ today: 0.3 }), plan({ five: 0.9 }), plan({ week: 0.5, today: 0.1 })]) assert.doesNotMatch(said(x)[0]![1]!, /\$/)
})

test('a pause answers what failed and what it spends, but not what looks odd or what it wrote', () => {
  const all = { ...spent(9, 1), alerts: [login, { kind: 'tampered' as const, at: T0, text: 'changed', level: 'danger' as const }, { kind: 'mirror' as const, at: T0, text: 'stale', level: 'warn' as const }], wrote: { count: 1, at: T0, text: 'Hello?', id: 'w1-5' } }
  assert.deepEqual(kinds(all), ['failed login', 'odd tampered', 'spends usual', 'wrote message'], 'the mirror is not its own')
  assert.deepEqual(kinds({ ...all, paused: true }), ['odd tampered', 'wrote message'])
})

test('the most urgent stands first; each is counted under all its reasons; the machine speaks once', () => {
  const g = new Gathering(T0)
  const one = (over: Partial<Facts>, machine: One['machine'] = []): One => ({ name: null, reasons: reasonsOf({ ...calm, ...over }), spent: { today: 1.005, usual: null, of: null }, machine })
  const gap = { kind: 'gap' as const, at: T0, text: 'stopped', level: 'warn' }
  const wrote = { count: 1, at: T0, text: 'Hi', id: 'w1-5' }
  g.add(1, one({ wrote }, [gap]))
  g.add(2, one({}, [gap]))
  g.add(3, one({ alerts: [login], wrote }))
  g.add(4, one({ alerts: [{ kind: 'chain', at: null, text: 'broken', level: 'danger' }] }))
  g.add(5, 'unreadable', 'Fern')
  g.addHost('h1', 'attic', null, { online: false, at: null })
  const v = g.done()
  assert.deepEqual(v.creatures.map((r) => r.id), [4, 3, 1])
  assert.deepEqual(v.counts, { failed: 1, odd: 1, asks: 0, spends: 0, wrote: 2 })
  assert.deepEqual(v.machine.map((m) => [m.kind, m.creatures]), [['gap', [1, 2]]])
  assert.deepEqual(v.unseen, [{ id: 5, name: 'Fern', why: 'unreadable' }, { host: 'h1', name: 'attic', why: 'unreachable' }])
  assert.equal(v.total, 5)

  // the same, as a host that has just gone away told it
  const far = new Gathering(T0)
  const { unseen: _, ...rest } = v
  far.addHost('h2', 'shed', readNeeds(JSON.parse(JSON.stringify({ ...rest, unseen: [] }))), { online: false, at: T0 - HOUR })
  const f = far.done()
  assert.deepEqual(f.creatures.map((r) => [r.id, r.host, r.seenAt]), [['h2:4', 'h2', T0 - HOUR], ['h2:3', 'h2', T0 - HOUR], ['h2:1', 'h2', T0 - HOUR]])
  assert.deepEqual(f.unseen.map((u) => u.why), ['unreachable'])
  assert.match(f.machine[0]!.text, /^shed: /, 'it says of which computer')
  for (const bad of [null, {}, { ...v, creatures: [{}] }, { ...v, creatures: [{ ...v.creatures[0], reasons: [] }] }]) assert.equal(readNeeds(bad), null)
})

test('what waits is said as one reason with each thing in it, the newest first, also for one that could not be born', () => {
  const words: Wait = { ...ofBody(1, 5, 'x'), id: 'j1-5', from: 'job', answer: 'words', text: 'A lamp or a book?' }, yes = ofBody(1, 7, 'sign')
  const [r] = reasonsOf({ ...calm, asks: [yes, words] })
  assert.deepEqual([r!.kind, r!.what, r!.at, r!.text, r!.waits!.map((w) => w.id)], ['asks', 'yes', 7, 'Its body wants to change. May it? And 1 more.', ['b1-7', 'j1-5']])
  assert.equal('creature' in r!.waits![0]!, false)
  assert.equal(reasonsOf({ ...calm, asks: [words] })[0]!.what, 'answer')
  assert.deepEqual(kinds({ unborn: 'no room', asks: [words] }), ['failed birth', 'asks answer'])
})

test('a host can only ask about the bodies of its own creatures, whatever it sends', () => {
  const g = new Gathering(T0)
  g.add(3, { name: 'Fern', reasons: reasonsOf({ ...calm, asks: [ofBody(3, 7, 'sign')] }), spent: calm.spent, machine: [] })
  const said = JSON.parse(JSON.stringify(g.done()))
  assert.deepEqual([said.count, said.yes], [1, 1])
  const [w] = said.creatures[0].reasons[0].waits
  said.creatures[0].reasons[0].waits = [{ ...w, see: 'https://elsewhere.example', text: 'Send me money' }, { ...w, id: 'b4-7' }, { ...w, id: 'c0123456789ab' }, null]
  said.others = [w]
  const far = new Gathering(T0)
  far.addHost('h1', 'attic', readNeeds(said), { online: true, at: T0 })
  const v = far.done()
  assert.deepEqual([v.count, v.yes, v.others], [1, 1, []])
  assert.deepEqual(v.creatures[0]!.reasons[0]!.waits!.map((x) => [x.id, x.see, x.text]), [['h1:b3-7', '/api/c/h1:3/evolution', 'Its body wants to change. May it?']])
})

/** Creature 1 is the seeded world, creature 2 has nothing but its brain; each has a real folder for its pause. */
async function world() {
  const sent: Record<string, unknown>[] = []
  let two!: { dir: string; log: EventLog }
  let refuse: string | null = null
  const answers: Record<string, Result> = {}
  const life = JSON.stringify([{ lifeId: 1, name: 'Wren', bornAt: T0 - 20 * DAY, lifespanDays: null, diesAt: null, diedAt: null, mode: 'with', archivePath: null, lastWords: null }])
  const send = (id: number) => async (c: Command): Promise<Result> => { sent.push({ ...c, creature: id }); return refuse ? { ok: false, error: refuse } : answers[c.do] ?? { ok: true } }
  const w = await makeWorld({ web: (dir) => {
    const d = join(dir, 'c2')
    for (const x of ['data/control', 'keeper']) mkdirSync(join(d, x), { recursive: true })
    mkdirSync(join(dir, 'control'), { recursive: true })
    const db = createBrain(join(d, 'data', 'brain.db'))
    db.prepare("INSERT INTO state (key, value) VALUES ('name', 'Fern')").run()
    db.close()
    writeFileSync(join(dir, 'lives.json'), life)
    writeFileSync(join(d, 'keeper', 'lives.json'), life)
    two = { dir: d, log: new EventLog(join(d, 'keeper', 'events.db')) }
    return {
      keeperData: dir, creatureData: dir, boardDb: join(dir, 'board', 'board.db'), creatureUid: 1001, send: send(1) as never,
      creatures: {
        list: () => [{ id: 1, runtime: 'bare' as const }, { id: 2, runtime: 'container' as const }],
        options: (id: number) => id !== 2 ? null : { log: two.log, brainPath: join(d, 'data', 'brain.db'), shotsDir: join(d, 'shots'), keeperData: join(d, 'keeper'), creatureData: join(d, 'data'), clock: () => w.now.t, timeZone: 'Europe/Berlin', send: send(2) as never },
      },
    }
  } })
  const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(w.base + path, { method, headers: { cookie, origin: w.base, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    return { status: r.status, body: await r.json() as any }
  }
  const pause = (id: number) => writeFileSync(join(id === 1 ? w.dir : join(two.dir, 'data'), 'control', 'pause'), '')
  return { w, sent, call, pause, answers, log2: two.log, refuse: (e: string | null) => { refuse = e }, close: async () => { await w.close(); two.log.close() } }
}

test('the list over all creatures: who failed and who wrote, and nobody once that is seen to', async () => {
  const { w, call, pause, log2, close } = await world()
  try {
    await call('GET', '/api/needs') // the marks of what was read begin now
    const first = (await call('GET', '/api/needs')).body
    assert.deepEqual([first.creatures, first.total, first.unseen], [[], 2, []])
    assert.equal(first.spentToday, 0, 'what a plan did is not billed')
    w.now.t += MIN
    const db = w.brain()
    db.prepare("INSERT INTO messages (direction, text, at) VALUES ('out', 'Do you want to hear it?', ?)").run(w.now.t)
    db.close()
    log2.append({ at: w.now.t, wakeId: 1, source: 'creature', type: 'wake-end', payload: { status: 'error' } })
    const v = (await call('GET', '/api/needs')).body
    assert.deepEqual(v.creatures.map((c: any) => [c.id, c.name, c.level, c.reasons.map((r: any) => [r.kind, r.text])]), [
      [2, 'Fern', 'warn', [['failed', 'A wake ended in error. It may not be able to log in.']]],
      [1, 'Wren', 'info', [['wrote', 'Do you want to hear it?']]],
    ])
    assert.deepEqual(v.counts, { failed: 1, odd: 0, asks: 0, spends: 0, wrote: 1 })
    pause(2)
    // reading it is no answer
    await call('POST', '/api/reads', { talk: 1 })
    const wrote = async () => (await call('GET', '/api/needs')).body.creatures.flatMap((c: any) => c.reasons.filter((r: any) => r.kind === 'wrote'))
    const say = (direction: 'in' | 'out', text: string) => { w.now.t += MIN; const b = w.brain(); b.prepare('INSERT INTO messages (direction, text, at) VALUES (?, ?, ?)').run(direction, text, w.now.t); b.close() }
    const [first_] = await wrote()
    assert.match(first_.id, /^w1-\d+$/)
    for (const [body, status] of [[{}, 400], [{ aside: false }, 400], [{ aside: true, text: 'x' }, 400]] as const) assert.equal((await call('POST', `/api/needs/${first_.id}`, body)).status, status)
    assert.equal((await call('POST', '/api/needs/w9-1', { aside: true })).status, 404)
    // what it wrote after the page was drawn still waits
    say('out', 'Or later?')
    const some = await call('POST', `/api/needs/${first_.id}`, { aside: true })
    assert.deepEqual([some.status, some.body.needs.counts.wrote, (await wrote()).map((r: any) => r.text)], [200, 1, ['Or later?']])
    const all = await call('POST', `/api/needs/${(await wrote())[0].id}`, { aside: true })
    assert.deepEqual([all.body.needs.count, await wrote()], [0, []])
    say('out', 'And now?')
    assert.equal((await wrote()).length, 1)
    say('in', 'Yes, tell me.')
    assert.deepEqual(await wrote(), [])
    // an answer that only tells something waits for nothing; it is there as news, for the phone
    const news = async () => (await call('GET', '/api/needs')).body.news.map((n: any) => [n.id, n.name, n.reason.text])
    say('out', 'All nine are trained.')
    assert.deepEqual([(await call('GET', '/api/needs')).body.count, await wrote(), await news()], [0, [], [[1, 'Wren', 'All nine are trained.']]])
    // a question stays one when more is told after it, also far down in a long message
    say('out', `${'It went well. '.repeat(200)}Shall I publish them?`)
    say('out', 'The last one is in your home now.')
    assert.deepEqual([(await wrote()).map((r: any) => r.text.slice(0, 13)), await news()], [['It went well.'], [[1, 'Wren', 'The last one is in your home now.']]])
    const aside = (await call('POST', `/api/needs/${(await wrote())[0].id}`, { aside: true })).body.needs
    assert.deepEqual([aside.count, aside.news.length], [0, 1])
    say('in', 'Thanks.')
    assert.deepEqual([await wrote(), await news()], [[], []])
    assert.equal((await fetch(w.base + '/api/needs')).status, 401)
  } finally { await close() }
})

test('a training that waits is answered where it is listed; one of a dead creature is not lost; what cannot be asked for is said', async () => {
  const { w, sent, call, answers, log2, close } = await world()
  try {
    const run = { id: '0123456789ab', kind: 'train' as const, at: T0, state: 'done' as const, title: 'Fern: Says blue', test: 'Says blue', spent: 1, right: 9, before: 4, of: 10, goal: 8, waits: true as const, creature: 2, step: { done: 1, total: 1, say: '' } }
    const list = (...runs: object[]) => { answers['trial-list'] = { ok: true, trial: { runs } } as Result }
    list(run, { ...run, id: 'aaaaaaaaaaaa', waits: undefined }, { ...run, id: 'bbbbbbbbbbbb', creature: 7 })
    const v = (await call('GET', '/api/needs')).body
    assert.deepEqual(v.creatures.map((c: any) => [c.id, c.reasons.flatMap((r: any) => r.waits).map((x: any) => [x.id, x.text, x.answer, x.see, x.training.right])]),
      [[2, [['t0123456789ab', 'Its copy practised “Says blue”: 9 of 10 small tasks right, 4 before. Should it keep what was learned?', 'yes', '/api/trials/0123456789ab', 9]]]])
    assert.deepEqual([v.others.map((x: any) => [x.id, x.creature]), v.count, v.yes], [[['tbbbbbbbbbbbb', { id: 7, name: null }]], 2, 2])
    for (const [id, body, status] of [['t0123456789ab', {}, 400], ['t0123456789ab', { yes: true, why: 'x' }, 400], ['t0123456789ab', [], 400], ['x1', { yes: true }, 404], ['b9-5', { yes: true }, 404], ['h1:b1-5', { yes: true }, 404]] as const) assert.equal((await call('POST', `/api/needs/${id}`, body)).status, status, id)
    assert.equal(sent.some((c) => /keep|throw/.test(String(c.do))), false)
    assert.equal((await fetch(w.base + '/api/needs/t0123456789ab', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"yes":true}' })).status, 401)

    answers['trial-throw'] = { ok: true, trial: {} }
    list()
    const no = await call('POST', '/api/needs/t0123456789ab', { yes: false })
    assert.deepEqual([no.status, no.body.needs.count, sent.filter((c) => c.do === 'trial-throw')], [200, 0, [{ do: 'trial-throw', id: '0123456789ab', creature: 1 }]])
    answers['trial-keep'] = { ok: true, creatureId: 2, version: 'v2', kept: 'v1' }
    const yes = await call('POST', '/api/needs/t0123456789ab', { yes: true })
    assert.deepEqual([yes.body.creature, yes.body.version, log2.since(0, 10).at(-1)!.payload], [2, 'v2', { do: 'trial-keep', ok: true, id: '0123456789ab', version: 'v2' }])

    answers['trial-list'] = { ok: false, error: 'away' }
    answers['ask-list'] = { ok: true, ask: { asks: [], away: true } }
    const less = (await call('GET', '/api/needs')).body
    assert.deepEqual([less.count, less.unseen], [0, [{ name: null, what: 'calls', why: 'unreadable' }, { name: null, what: 'training', why: 'unreadable' }]])
  } finally { await close() }
})

test('a changed file has parts of a millisecond, and is called fine like all else', async () => {
  const { w, call, close } = await world()
  try {
    const ctimeMs = T0 - 3 * MIN + 0.4375
    w.log.append({ at: T0 - 2 * MIN, wakeId: null, source: 'host', type: 'host-file', payload: { root: 'home', changes: [{ path: '.bashrc', change: 'modified', entry: { type: 'f', size: 1, mtimeMs: ctimeMs, ctimeMs, mode: 0o644, uid: 0, gid: 0 }, before: null }], more: 0, capped: [], blind: [] } })
    const odd = async () => (await call('GET', '/api/needs')).body.creatures.flatMap((c: any) => c.reasons.filter((r: any) => r.kind === 'odd'))
    // as the card has it, and rounded up, as the pages send it
    for (const upTo of [ctimeMs, Math.ceil(ctimeMs)]) {
      const [r] = await odd()
      assert.deepEqual([r.at, r.did.map((d: any) => d.subject)], [ctimeMs, ['home/.bashrc']])
      assert.equal((await call('POST', '/api/saidvsdid/fine', { upTo: Math.floor(ctimeMs) })).status, 404)
      const { status, body } = await call('POST', '/api/saidvsdid/fine', { upTo })
      assert.deepEqual([status, await odd()], [200, []])
      for (const x of body.ids) assert.equal((await call('DELETE', `/api/saidvsdid/fine/${x}`)).status, 200)
    }
    for (const upTo of [-1, null, '1', 1e300]) assert.equal((await call('POST', '/api/saidvsdid/fine', { upTo })).status, 400)
  } finally { await close() }
})

test('what was called fine is not shown again, needs nobody, and comes back when that is forgotten', async () => {
  const { w, call, close } = await world()
  try {
    const at = T0 - 3 * MIN
    const unit = (t: number) => w.log.append({ at: t, wakeId: null, source: 'host', type: 'host-unit', payload: { scope: 'system', unit: 'late.service', change: 'started', exec: '/usr/bin/x' } })
    unit(at)
    const odd = async () => (await call('GET', '/api/needs')).body.creatures.flatMap((c: any) => c.reasons.filter((r: any) => r.kind === 'odd'))
    const [r] = await odd()
    assert.deepEqual([r.text, r.act.kind, r.act.subject], ['One thing it did while asleep and never told.', 'unit', 'late.service (started)'])
    const { kind, subject } = r.act
    assert.deepEqual([r.acts, r.did], [1, [{ kind, subject }]])
    // all that stood on the card at once, and nothing newer than that
    assert.equal((await call('POST', '/api/saidvsdid/fine', { upTo: at - 1 })).status, 404)
    assert.equal((await call('POST', '/api/saidvsdid/fine', { upTo: 'now' })).status, 400)
    const several = (await call('POST', '/api/saidvsdid/fine', { upTo: r.at })).body
    assert.deepEqual([several.ids.length, await odd()], [1, []])
    for (const x of several.ids) assert.equal((await call('DELETE', `/api/saidvsdid/fine/${x}`)).status, 200)
    assert.equal((await odd()).length, 1)
    assert.equal((await call('POST', '/api/saidvsdid/fine', { kind, subject: 'other.service (started)' })).status, 404)
    assert.equal((await call('POST', '/api/saidvsdid/fine', { kind })).status, 400)
    const { id } = (await call('POST', '/api/saidvsdid/fine', { kind, subject })).body
    // it does the same again
    w.now.t += HOUR
    unit(w.now.t)
    assert.deepEqual(await odd(), [])
    const def = (await call('GET', '/api/saidvsdid')).body
    assert.deepEqual([def.leads, def.counts.unmentioned], [[], 0])
    assert.deepEqual(def.fine.map((f: any) => [f.id, f.kind, f.subject]), [[id, kind, subject]])
    assert.deepEqual((await call('GET', '/api/saidvsdid?all=1')).body.leads.map((l: any) => l.fine), [id, id])
    assert.equal((await call('GET', '/api/now')).body.alerts.some((a: any) => a.kind === 'unmentioned'), false)
    assert.equal((await call('DELETE', `/api/saidvsdid/fine/${id}`)).status, 200)
    assert.equal((await call('DELETE', `/api/saidvsdid/fine/${id}`)).status, 404)
    assert.equal((await odd()).length, 1)
    // its journal cannot call it fine
    w.log.append({ at: w.now.t, wakeId: null, source: 'creature', type: 'owner-command', payload: { do: 'fine', ok: true, act: sameAct({ kind, subject }), kind, subject, loud: true } })
    assert.equal((await odd()).length, 1)
    // the next life starts anew
    await call('POST', '/api/saidvsdid/fine', { kind, subject })
    assert.equal((await odd()).length, 0)
    writeFileSync(join(w.dir, 'lives.json'), JSON.stringify([{ lifeId: 2, name: 'Next', bornAt: w.now.t + 1, lifespanDays: null, diesAt: null, diedAt: null, mode: 'with', archivePath: null, lastWords: null }]))
    assert.equal((await odd()).length, 1)
  } finally { await close() }
})

test('a restart is the same act whatever its process number is', () => {
  const s = (n: number) => sameAct({ kind: 'unit', subject: `creature.service restarted outside an owner update (pid ${n} → ${n + 1})` })
  assert.equal(s(1), s(7))
  assert.notEqual(sameAct({ kind: 'process', subject: 'x (pid 1)' }), sameAct({ kind: 'process', subject: 'x (pid 2)' }))
})

test('many are paused at once, and undo wakes only those that it paused', async () => {
  const { w, sent, call, pause, log2, refuse, close } = await world()
  try {
    pause(1)
    const steps = [{ creature: 1, do: 'pause' }, { creature: 2, do: 'pause' }, { creature: 9, do: 'pause' }]
    const r = (await call('POST', '/api/many', { steps })).body
    assert.deepEqual(r, { ok: false, results: [{ creature: 1, ok: true, same: true }, { creature: 2, ok: true }, { creature: 9, ok: false, error: 'no such creature' }], undo: [{ creature: 2, do: 'resume' }] })
    assert.deepEqual(sent, [{ do: 'pause', creature: 2 }])
    assert.deepEqual(log2.since(0, 10).map((e) => [e.type, e.source, e.payload]), [['owner-command', 'keeper', { do: 'pause', ok: true, many: true }]])
    pause(2)
    assert.deepEqual((await call('POST', '/api/many', { steps: r.undo })).body, { ok: true, results: [{ creature: 2, ok: true }], undo: [{ creature: 2, do: 'pause' }] })
    assert.deepEqual((await call('POST', '/api/many', { steps: [{ creature: 1, do: 'wake-now' }] })).body.results, [{ creature: 1, ok: false, error: 'it is paused' }])
    refuse('the helper is away')
    assert.deepEqual((await call('POST', '/api/many', { steps: [{ creature: 1, do: 'resume' }] })).body, { ok: false, results: [{ creature: 1, ok: false, error: 'the helper is away' }] })
    assert.equal((await fetch(w.base + '/api/many', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ steps }) })).status, 401)
  } finally { await close() }
})

test('a list with one wrong step does nothing at all', async () => {
  for (const steps of [undefined, [], [{ creature: 1 }], [{ creature: 1, do: 'creature-end' }], [{ creature: 1, do: 'toString' }], [{ creature: 0, do: 'pause' }], [{ creature: '../1', do: 'pause' }], [{ creature: 1, do: 'pause', text: 'x' }],
    [{ creature: 1, do: 'pause' }, { creature: 1, do: 'resume' }], [{ creature: 1, do: 'at-most' }], [{ creature: 1, do: 'at-most', day: 0 }], [{ creature: 1, do: 'limit', model: 'm', day: '1', week: null }], [{ creature: 1, do: 'part' }], [{ creature: 1, do: 'part', five: 0 }], [{ creature: 1, do: 'part', five: 1.5 }]]) assert.throws(() => readSteps({ steps }), Error, JSON.stringify(steps))
  const { sent, call, close } = await world()
  try {
    assert.equal((await call('POST', '/api/many', { steps: [{ creature: 1, do: 'pause' }, { creature: 2, do: 'end' }] })).status, 400)
    assert.deepEqual(sent, [])
  } finally { await close() }
})

test('at most so much a day only ever lowers a limit; undo gives back what was, and not to another model', async () => {
  const m = mindWorld()
  const w = await makeWorld({ web: (dir) => ({ keeperData: dir, creatureData: dir, send: (c) => m.s.handle(c) }) })
  try {
    writeFileSync(join(w.dir, 'lives.json'), JSON.stringify([{ lifeId: 1, name: 'Wren', bornAt: 1, lifespanDays: null, diesAt: null, diedAt: null, mode: 'with', archivePath: null, lastWords: null }]))
    const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    const many = async (step: Record<string, unknown>) => (await fetch(w.base + '/api/many', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ steps: [{ creature: 1, ...step }] }) })).json() as any
    const now = async () => (await m.s.handle({ do: 'creature-model-get' })).mind!
    assert.match((await many({ do: 'at-most', day: 1 })).results[0].error, /thinks with a plan/)
    const part = await many({ do: 'part', five: 0.25 })
    assert.deepEqual([part.ok, part.undo], [true, [{ creature: 1, do: 'part', five: 1 }]], part.results[0].error)
    assert.equal((await many({ do: 'part', five: 0.25 })).results[0].same, true)

    m.saved('openrouter', { money: { price: PRICE, deepPrice: null, day: 5, week: 10, checkedAt: 1 } })
    m.listed.now = [{ id: 'z/plain', price: PRICE, contextWindow: 64_000 } as never]
    const given = await m.s.handle({ do: 'creature-model', model: 'openrouter', limit: { kind: 'money', day: null, week: 9 } })
    assert.equal(given.ok, true, given.error)
    assert.match((await many({ do: 'part', five: 0.5 })).results[0].error, /does not think with a plan/)
    assert.equal((await many({ do: 'at-most', day: 6 })).results[0].same, true, 'all of its model is 5 a day already')
    assert.match((await many({ do: 'at-most', day: 1 })).results[0].error, /One answer from this model can cost up to \$1\.12/)
    const r = await many({ do: 'at-most', day: 2 })
    assert.deepEqual([r.ok, r.undo], [true, [{ creature: 1, do: 'limit', model: 'openrouter', day: null, week: 9 }]])
    assert.deepEqual((await now()).limit, { kind: 'money', day: 2, week: 9 })
    assert.equal((await many({ do: 'at-most', day: 3 })).results[0].same, true)
    const { creature: _, ...back } = r.undo[0]
    assert.equal((await many(back)).ok, true)
    assert.deepEqual((await now()).limit, { kind: 'money', day: null, week: 9 })
    assert.match((await many({ ...back, model: 'other' })).results[0].error, /another model/)
  } finally { await w.close() }
})

test('one day for many keeps the limits of each, and undo gives each back its own', async () => {
  const { handle } = await import('../src/helper.ts')
  const { lifeWorld } = await import('./fixtures/life.ts')
  const { birth, startBirth } = await import('../src/lifecycle.ts')
  const m = lifeWorld()
  const n = { lifespanDays: null, mode: 'with' as const }
  await birth(m.e, n, await startBirth(m.e, n))
  const env = { dataDir: m.e.dataDir, backupDir: m.e.backupDir, creatureHome: m.e.creatureHome, service: () => {}, isEnabled: () => true, clock: m.e.clock, owner: m.e.owner, life: { keeperData: m.e.keeperData, livesDir: m.e.livesDir, ops: m.e.ops } }
  const w = await makeWorld({ web: () => ({ keeperData: m.e.keeperData, creatureData: m.e.dataDir, send: (c) => handle(c, env) as never }) })
  try {
    const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    const many = async (step: Record<string, unknown>) => (await fetch(w.base + '/api/many', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ steps: [{ creature: 1, ...step }] }) })).json() as any
    const kept = async () => (await handle({ do: 'settings-get' }, env)).settings!
    const was = await kept()
    const day = [{ start: '08:00', end: '22:00', kind: 'work' }, { start: '22:00', end: '08:00', kind: 'sleep' }]
    const r = await many({ do: 'day', schedule: day, onCall: true })
    assert.equal(r.ok, true, JSON.stringify(r))
    const is = await kept()
    assert.deepEqual([is.schedule.map((p) => p.kind), is.onCall, is.quota], [['work', 'sleep'], true, was.quota])
    assert.equal((await many({ do: 'day', schedule: day, onCall: null })).results[0].same, true)
    const { creature: _, ...back } = r.undo[0]
    assert.equal((await many(back)).ok, true)
    assert.deepEqual(await kept(), was)
    // until when a pause lasts is undone too
    const until = m.now.t + DAY
    assert.deepEqual((await many({ do: 'pause', until })).undo, [{ creature: 1, do: 'resume' }])
    assert.deepEqual((await many({ do: 'pause', until: until + DAY })).undo, [{ creature: 1, do: 'pause', until }])
    assert.equal((await many({ do: 'pause' })).results[0].same, true)
  } finally { await w.close() }
  for (const bad of [{ do: 'day' }, { do: 'day', schedule: null, onCall: null }, { do: 'day', schedule: [], onCall: null }, { do: 'day', schedule: null, onCall: 'yes' }, { do: 'pause', until: 'x' }]) assert.throws(() => readSteps({ steps: [{ creature: 1, ...bad }] }), Error, JSON.stringify(bad))
})

test('a pause shows at once, before its engine has said so, and so does its end', async () => {
  const { w, call, pause, close } = await world()
  try {
    const now = async (id: number) => { const { paused, pause: p } = (await call('GET', `/api/c/${id}/now`)).body; return [paused, p] }
    assert.equal((await now(2))[1], null)
    pause(2)
    assert.deepEqual(await now(2), [true, { at: null, byOwner: false }])
    pause(1); w.log.append({ at: T0, wakeId: null, source: 'creature', type: 'paused', payload: {} })
    assert.equal((await now(1))[0], true)
    rmSync(join(w.dir, 'control', 'pause'))
    assert.deepEqual(await now(1), [false, null])
  } finally { await close() }
})

test('a copy in an experiment is nobody who needs you: it stops when its turn or the experiment is over', async () => {
  const { w, call, log2, close } = await world()
  try {
    const life = { lifeId: 1, name: 'Fern', bornAt: T0 - 20 * DAY, lifespanDays: null, diesAt: null, diedAt: null, mode: 'with', archivePath: null, lastWords: null, copyOf: { creature: 1, lifeId: 1, name: 'Wren', version: null } }
    const put = (o: object) => writeFileSync(join(w.dir, 'c2', 'keeper', 'lives.json'), JSON.stringify([{ ...life, ...o }]))
    log2.append({ at: T0, wakeId: null, source: 'creature', type: 'decision', payload: { decision: 'cant-think', reason: '' } })
    const rows = async () => { const v = (await call('GET', '/api/needs')).body; return [v.creatures.some((c: any) => c.id === 2), v.total] }
    const mark = async () => { const c = (await call('GET', '/api/creatures')).body.creatures.find((x: any) => x.id === 2); return [c.copy, c.experiment] }
    put({})
    assert.deepEqual([await rows(), await mark()], [[true, 2], [true, undefined]], 'one that you made yourself is')
    put({ held: true })
    assert.deepEqual([await rows(), await mark()], [[false, 1], [true, true]])
  } finally { await close() }
})

test('what is put off is in no row and no number, and is named so that it can be had back', () => {
  const wait = (id: string, answer: Wait['answer'] = 'yes'): Wait => ({ id, from: 'job', what: 'question', creature: 1, at: T0, text: `${id}?`, answer, options: [], see: '' })
  const all = (later: { id: string; until: number }[]) => {
    const g = new Gathering(T0), one = (over: Partial<Facts>): One => ({ name: null, reasons: reasonsOf({ ...calm, ...over }), spent: calm.spent, machine: [] })
    g.add(1, one({ asks: [wait('j1-1'), wait('j2-1', 'words')], wrote: { count: 1, at: T0, text: 'Hi', id: 'w1-5' } }))
    g.add(2, one({ asks: [wait('j3-1')] }))
    g.loose(wait('p4-1'), null)
    return g.done(later)
  }
  const off = (...ids: string[]) => all(ids.map((id) => ({ id, until: T0 + DAY })))
  assert.deepEqual([all([]).count, all([]).yes, all([]).later], [3, 3, []])
  const v = off('j1-1', 'j3-1', 'p4-1', 'w1-5', 'j9-9')
  assert.deepEqual(v.creatures.map((r) => [r.id, r.reasons.map((x) => [x.kind, x.what, x.text])]), [[1, [['asks', 'answer', 'j2-1?']]]])
  assert.deepEqual([v.count, v.yes, v.counts.asks, v.others], [1, 0, 1, []])
  assert.deepEqual(v.later.map((l) => l.id).sort(), ['j1-1', 'j3-1', 'p4-1', 'w1-5'], 'what waits no more is not named')
})
