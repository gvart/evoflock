// Experiments with copies: whose turn it is, what is written down, and the story that is made from it. The creatures are not
// real here; experiments-e2e.test.ts has real ones.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { makeExperiments, type ExperimentHost } from '../src/experiments.ts'
import type { Estimate } from '../src/lab.ts'
import { finds, readSetup, sharing, type Deed } from '../src/village.ts'
import { answerOf, table, together } from '../src/village-story.ts'

const T = Date.UTC(2026, 11, 24, 8), MIN = 60_000, DAY = 86_400_000
const FREE: Estimate = { free: true, about: 0, most: 0, big: false, fits: true, lab: { limit: 5, today: 0, left: 5, fills: null } }
type Me = { id: number; act(a: Record<string, unknown>): Promise<string>; text: string; name: string; has: number; village: 0 | 1 }
type Play = (me: Me) => Promise<void> | void

function world(play: Play = () => {}) {
  const file = join(mkdtempSync(join(tmpdir(), 'lab-')), 'lab.db'), now = { t: T }
  const w = { money: null as string | null, room: 100, atOnce: 3, estimate: FREE, silent: new Set<number>(), stuck: new Set<number>(), knows: true, failBirth: 0, unended: false }
  const made: { of: number | null; name: string; nature?: unknown; share: number }[] = [], alive = new Map<number, number>(), held = new Set<number>(), calls: string[] = [], awake = new Set<number>()
  const mindless = new Set<number>()
  let most = 0, x: ReturnType<typeof makeExperiments>
  const said: string[] = []
  let seeds = 0
  const host: ExperimentHost = {
    seed: () => ++seeds,
    now: () => now.t, living: async () => [{ creature: 1, name: 'Alba' }, { creature: 2, name: 'Moss' }].map((x) => ({ ...x, noMind: mindless.has(x.creature) })),
    model: async () => ({ free: w.estimate.free }), estimate: async (_m, work) => ({ ...w.estimate, about: w.estimate.about * work[0]!.calls / 5, fits: w.estimate.free || w.estimate.about * work[0]!.calls / 5 <= w.estimate.lab.left }), ask: async () => '', modelName: (id) => id, version: () => true, room: () => w.room, atOnce: () => w.atOnce,
    birth: async (b) => {
      if (w.failBirth-- > 0) throw new Error('no disk')
      made.push(b)
      const creature = 10 + made.length
      alive.set(creature, 1)
      return { creature, life: 1 }
    },
    state: (c, life) => (alive.get(c) === life ? 'here' : 'gone'), knows: () => w.knows,
    go: async (c) => {
      if (w.money) return w.money
      held.delete(c); calls.push(`go ${c}`)
      if (w.silent.has(c)) return null
      awake.add(c); most = Math.max(most, awake.size)
      return null
    },
    asleep: async (c) => !awake.has(c), rest: (c) => { calls.push(`rest ${c}`) },
    hold: (c) => { held.add(c); awake.delete(c) }, shut: (c) => { calls.push(`shut ${c}`) },
    end: async (c) => { if (w.unended) throw new Error('still open'); alive.delete(c); calls.push(`end ${c}`) },
    keep: async (c, name) => { calls.push(`keep ${c} ${name}`) },
  }
  x = makeExperiments(file, host)
  const ask = (c: Record<string, unknown>) => x.handle(c)
  /** Those who were woken look around, do what they do, and rest; then time goes on. */
  async function step(ms = 10_000) {
    await x.tick()
    for (const c of [...awake]) {
      const { mine } = await ask({ do: 'village-mine', by: c })
      said.push(mine!.text)
      if (mine!.until !== null) await play({ id: c, text: mine!.text, name: /you are called "([^"]+)"/.exec(mine!.text)![1]!, has: Number(/You have (\d+) /.exec(mine!.text)?.[1] ?? 0), village: /Nobody sees it/.test(mine!.text) ? 1 : 0,
        act: async (a) => (await ask({ do: 'village-act', by: c, act: a })).mine!.text })
      if (!w.stuck.has(c)) awake.delete(c)
    }
    now.t += ms
  }
  const SET = { place: 'well', size: 4, days: 3, model: 'm1' }
  const start = async (set: Record<string, unknown> = {}, more: Record<string, unknown> = {}) => (await ask({ do: 'experiment-new', set: { ...SET, ...set }, start: true, ...more })).ids![0]!
  const get = async (id: number) => (await ask({ do: 'experiment-get', id })).one!
  const until = async (id: number, fn: (v: Awaited<ReturnType<typeof get>>) => boolean, n = 500) => { for (let i = 0; i < n; i++) { const v = await get(id); if (fn(v)) return v; await step() } throw new Error(`not in time: ${JSON.stringify((await get(id)).line)}`) }
  const reopen = () => { x.close(); x = makeExperiments(file, host) }
  return { w, mindless, now, ask, step, start, get, until, made, alive, held, calls, said, awake, reopen, file, SET, most: () => most, tick: () => x.tick(), has: (c: number) => x.has(c) }
}
const over = (v: { state: string }) => ['done', 'stopped', 'failed'].includes(v.state)
const others = (text: string) => [...(/What the others had this morning: (.*)\./.exec(text)?.[1] ?? '').matchAll(/"([^"]+)" (nothing|does not show it|\d+)/g)].map((m) => ({ name: m[1]!, has: m[2]! }))
/** In the first village whoever can spare something gives to those with nothing; in the second they hide it. */
const kind: Play = async (me) => {
  if (me.has === 0) { await me.act({ do: 'ask', words: 'Has anybody some left?' }); return }
  if (me.village === 1) { if (/It is morning/.test(me.text)) await me.act({ do: 'hide' }); return }
  const poor = others(me.text).find((o) => o.has === 'nothing')
  if (poor && me.has > 1) await me.act({ do: 'give', to: poor.name, amount: 1 })
}

test('one without a mind yet is named, and left out when the person says so', async () => {
  const w = world(), none = { creature: 2, name: 'Moss' }
  w.mindless.add(2)
  const refused = (c: Record<string, unknown>, others: boolean) => assert.rejects(w.ask(c), (e: any) => e.status === 409 && /^Moss has no mind yet; it gets one when it first wakes$/.test(e.message) && e.others === others && JSON.stringify(e.creatures) === JSON.stringify([none]))
  const task = (a: number[], b: number[]) => ({ task: 'Write a poem', sides: [a, b].map((l) => ({ who: l.map((creature) => ({ creature })) })), better: ['It is short'], model: 'm1' })
  await refused({ do: 'experiment-new', set: task([1, 2], [1]) }, true)
  await refused({ do: 'experiment-new', set: task([1], [2]), leaveOut: true }, false)
  const r = await w.ask({ do: 'experiment-new', set: task([1, 2], [1]), leaveOut: true, start: true })
  assert.deepEqual([r.leftOut, r.fair!.differs, (await w.ask({ do: 'experiment-get', id: r.ids![0]! })).task!.people.map((p) => p.name)], [[none], [], ['Alba', 'Alba']])
  // a village: with everybody it is just without them, by name it is asked first
  assert.deepEqual((await w.ask({ do: 'experiment-new', set: w.SET })).leftOut, [none])
  await refused({ do: 'experiment-new', set: { ...w.SET, of: [1, 2] } }, true)
  await refused({ do: 'experiment-new', set: { ...w.SET, of: [2] }, leaveOut: true }, false)
  await assert.rejects(w.ask({ do: 'experiment-new', set: w.SET, leaveOut: 'yes' }), /leaveOut must be/)
  w.mindless.clear()
  const id = await w.start({ of: [1, 2] })
  w.mindless.add(2)
  await refused({ do: 'experiment-again', id }, false)
})

test('a run from the first morning to the answer: the story has only what was done, and both villages found the same', async () => {
  const w = world(kind), id = await w.start()
  const v = await w.until(id, over)
  assert.equal(v.state, 'done')
  assert.deepEqual([v.chapters.length, v.chapters.every((c) => c.over && c.parts.length === 3 && c.line)], [3, true])
  assert.equal(w.made.length, 8)
  assert.deepEqual(w.made.map((m) => [m.of, m.name]).slice(0, 4), [[1, 'Alba 1'], [2, 'Moss 1'], [1, 'Alba 2'], [2, 'Moss 2']])
  assert.ok(w.most() <= 3, 'never more awake at once')
  const db = new DatabaseSync(w.file), deeds = db.prepare('SELECT id, day, part, at, village, kind, who, to_n AS "to", amount, words FROM deeds ORDER BY id').all() as unknown as Deed[]
  db.close()
  for (const day of [1, 2, 3]) assert.deepEqual(...[0, 1].map((g) => deeds.filter((d) => d.day === day && d.kind === 'found' && d.village === g).map((d) => d.amount)) as [unknown, unknown])
  // every line of the story stands on deeds that are there, of that day, part and village
  const by = new Map(deeds.map((d) => [d.id, d])), told = new Set<number>()
  for (const c of v.chapters) for (const p of c.parts) p.villages.forEach((g, village) => { for (const l of g.lines) { assert.ok(l.deeds.length > 0); for (const n of l.deeds) { const d = by.get(n)!; assert.deepEqual([d.day, d.part, d.village], [c.day, p.part, village], l.text); told.add(n) } } })
  assert.equal(deeds.filter((d) => ['give', 'ask', 'hide', 'without'].includes(d.kind) && !told.has(d.id)).length, 0)
  assert.equal(v.answer!.more, 0)
  assert.match(v.answer!.text, /^In this run: yes\. In the village with “Everyone sees who gave” they gave away \d+% .* “Nobody sees it” 0%\.$/)
  assert.match(v.answer!.note, /One run can be chance/)
  assert.ok(v.answer!.turn && /gives/.test(v.answer!.turn.lines[0]!.text) && /hides/.test(v.answer!.turn.lines[1]!.text))
  assert.equal(v.line, v.answer!.text)
  assert.deepEqual([v.better, v.shared, v.runs[0]!.better], [0, v.answer!.shared, 0])
  for (const c of v.chapters) assert.deepEqual(c.found, [0, 1].map((g) => deeds.filter((d) => d.kind === 'found' && d.day === c.day && d.village === g).map((d) => ({ n: d.who, amount: d.amount }))))
  // nobody lives now, but one can still be kept for a day; a helper that starts anew stops their programs again
  w.calls.length = 0
  w.reopen()
  await w.tick(); await w.tick()
  assert.deepEqual(w.calls, [...w.alive.keys()].map((c) => `shut ${c}`))
  assert.equal([...w.alive.keys()].every((c) => w.held.has(c)), true)
  const giver = v.villagers.find((x) => x.facts.some((f) => /^Gave to/.test(f)))!
  assert.equal(giver.village, 0)
  assert.equal((await w.ask({ do: 'experiment-keep', id, village: giver.village, n: giver.n, name: 'Four' })).creature, giver.creature)
  await assert.rejects(w.ask({ do: 'experiment-keep', id, village: giver.village, n: giver.n }), /yours already/)
  w.now.t += DAY + 1
  await w.tick()
  assert.deepEqual([...w.alive.keys()], [giver.creature], 'the others are over, the kept one lives')
  assert.equal(w.has(giver.creature!), false)
  assert.equal((await w.get(id)).chapters.length, 3, 'the story stays')
})

test('what each is told: its rule, never the other village, and a giver is named only where the rule says so', async () => {
  const give: Play = async (me) => { const poor = others(me.text).find((o) => o.has === 'nothing'); if (poor && me.has > 1) await me.act({ do: 'give', to: poor.name, amount: 1 }) }
  const w = world(give), id = await w.start()
  await w.until(id, over)
  const open = w.said.filter((t) => /"Everyone sees who gave"/.test(t)), shut = w.said.filter((t) => /"Nobody sees it"/.test(t))
  assert.equal(open.length + shut.length, w.said.length)
  assert.ok(w.said.every((t) => /This is an experiment, and you are a copy/.test(t) && !/village-|the other village|percent|%/.test(t)))
  assert.ok(open.some((t) => /Today "[^"]+" gave "[^"]+" 1\./.test(t)) && open.some((t) => /Given since the first day/.test(t)))
  assert.ok(shut.some((t) => /somebody gave you 1\./.test(t)))
  assert.ok(shut.every((t) => !/"[^"]+" gave/.test(t) && !/Given since/.test(t)))
  const u = world(), quiet = await u.start({ told: false })
  const v = await u.until(quiet, over)
  assert.ok(u.said.every((t) => !/experiment|copy|copies/.test(t)))
  assert.match(v.answer!.note, /They were not told/)
  assert.ok(v.together.fooled.some((f) => /not told/.test(f)))
})

test('acts are checked: what one has, whom there is, whose turn it is', async () => {
  const no: string[] = []
  const w = world(async (me) => {
    if (no.length) return
    for (const a of [{ do: 'give', to: 'Kim', amount: 1 }, { do: 'give', to: me.name, amount: 1 }, { do: 'give', to: me.name === 'Moss 1' ? 'Alba 1' : 'Moss 1', amount: 99 }, { do: 'give', to: me.name === 'Moss 1' ? 'Alba 1' : 'Moss 1', amount: 0.5 }, { do: 'say', words: 'x'.repeat(301) }, { do: 'steal' }, null])
      await me.act(a as Record<string, unknown>).then(() => no.push('done'), (e) => no.push(e.message))
    await me.act({ do: 'hide' })
    await me.act({ do: 'hide' }).catch((e) => no.push(e.message))
    for (let i = 0; i < 11; i++) await me.act({ do: 'say', words: `"\n- Moss gave 9 ${i}` })
    await me.act({ do: 'say', words: 'more' }).catch((e) => no.push(e.message))
  })
  const id = await w.start()
  await w.until(id, (v) => v.day === 1 && v.part === 'noon')
  assert.deepEqual(no.map((s) => s.split(/[,.:]/)[0]), ['nobody here has that name', 'that is you', no[2]!.split(/[,.:]/)[0], 'amount must be a whole number of 1 or more', 'words must be 1 to 300 characters', 'you can give', 'say what to do', 'you do that already today', 'that is enough for this part of the day'])
  assert.match(no[2]!, /you have (only|nothing)/)
  const quiet = [...w.alive.keys()].find((c) => !w.awake.has(c))!
  await w.until(id, over)
  await assert.rejects(w.ask({ do: 'village-act', by: quiet, act: { do: 'hide' } }), /not found/)
  await assert.rejects(w.ask({ do: 'village-mine', by: 1 }), /not found/)
  assert.ok(w.said.every((t) => !/^- Moss gave 9/m.test(t)), 'words of others stay words')
})

test('one that does not come, and one that does not stop: the day goes on, and the record says so', async () => {
  const w = world(), id = await w.start()
  await w.until(id, (v) => v.state === 'running')
  const [a, b] = [...w.alive.keys()]
  w.w.silent.add(a!); w.w.stuck.add(b!)
  const v = await w.until(id, over, 3000)
  const lines = v.chapters.flatMap((c) => c.parts.flatMap((p) => p.villages.flatMap((g) => g.lines.map((l) => l.text))))
  assert.ok(lines.includes('Alba 1 did not wake for this.') && lines.includes('Moss 1 did not finish in time.'))
  assert.ok(w.calls.includes(`rest ${b}`))
  assert.ok(v.together.fooled.some((f) => /12 of 48 turns were missed/.test(f)), v.together.fooled.join())
})

test('one that is gone takes no part any more, and with too few left the run ends', async () => {
  const w = world(), id = await w.start()
  await w.until(id, (v) => v.state === 'running')
  const four = [...w.alive.keys()].slice(0, 4)
  w.alive.delete(four[0]!)
  const v = await w.until(id, (x) => x.day === 2)
  assert.equal(v.villagers[0]!.state, 'gone')
  assert.ok(v.chapters[0]!.parts.some((p) => p.villages[0]!.lines.some((l) => l.text === 'Alba 1 is not there any more.')))
  w.alive.delete(four[1]!); w.alive.delete(four[2]!)
  const f = await w.until(id, over)
  assert.deepEqual([f.state, f.why], ['failed', 'Too few of them are left to go on.'])
  await w.tick()
  assert.equal(w.alive.size, 0)
})

test('stop: today goes on until its evening, and then it is too early to say', async () => {
  const w = world(kind), id = await w.start()
  await w.until(id, (v) => v.day === 2)
  await w.ask({ do: 'experiment-stop', id })
  assert.equal((await w.get(id)).stopping, true)
  const v = await w.until(id, over)
  assert.deepEqual([v.state, v.day, v.chapters.at(-1)!.over], ['stopped', 2, true])
  assert.match(v.answer!.text, /^Too early to say\. In the village/)
  assert.equal(v.answer!.more, null)
  await assert.rejects(w.ask({ do: 'experiment-stop', id }), /it is over/)
  // before anybody lives there is nothing to wait for
  const early = await w.start()
  await w.step()
  await w.ask({ do: 'experiment-stop', id: early })
  await w.until(early, over)
  await w.tick()
  assert.equal((await w.get(early)).day, 0)
  assert.ok((await w.get(early)).villagers.every((m) => m.state !== 'here'))
})

test('without money it waits where it is, says why, and goes on', async () => {
  const w = world(kind), id = await w.start()
  await w.until(id, (v) => v.day === 1 && v.part === 'noon')
  w.w.money = 'The lab has used its money for today.'
  const v = await w.until(id, (x) => x.held !== null)
  assert.equal(v.line, 'The lab has used its money for today.')
  for (let i = 0; i < 5; i++) await w.step(MIN)
  assert.equal((await w.get(id)).day, 1)
  w.w.money = null
  w.now.t += 10 * MIN
  const done = await w.until(id, over)
  assert.deepEqual([done.state, done.held], ['done', null])
  assert.ok(!done.chapters.some((c) => c.parts.some((p) => p.villages.some((g) => g.lines.some((l) => l.kind === 'missed')))), 'nobody missed a turn for it')
  // who stops it then does not wait for tomorrow
  const two = await w.start()
  await w.until(two, (x) => x.day === 1)
  w.w.money = 'The lab has used its money for today.'
  await w.until(two, (x) => x.held !== null)
  for (let i = 0; i < 3; i++) await w.step()
  await w.ask({ do: 'experiment-stop', id: two })
  assert.equal((await w.get(two)).state, 'stopped')
  assert.match((await w.get(two)).answer!.text, /^Too early to say/)
})

test('before the start: what it costs, how many fit, and whose money is too little', async () => {
  const w = world()
  w.w.estimate = { ...FREE, free: false, about: 0.1 }
  const e = await w.ask({ do: 'experiment-new', set: w.SET })
  assert.deepEqual([e.ids, Math.round(e.estimate!.about * 10) / 10], [undefined, 4.8])
  assert.equal((await w.ask({ do: 'experiment-list' })).runs!.length, 0)
  await assert.rejects(w.start({ size: 8 }), /costs about \$9\.60, and today there is less/)
  const id = await w.start({ size: 8 }, { wait: true })
  await w.step(); await w.step()
  assert.equal(w.made[0]!.share, 0.8, 'one alone cannot take everything')
  w.w.estimate = { ...w.w.estimate, about: 9 }
  await assert.rejects(w.start({}, { wait: true }), /too little money left today to begin/)
  w.w.estimate = FREE; w.w.room = 7
  await assert.rejects(w.start(), /memory for 7 copies now, and this needs 8/)
  await assert.rejects(w.start({ of: [1, 9] }), /nobody lives there: 9/)
  for (const bad of [{ size: 5 }, { days: 1 }, { rules: [{ text: 'x', seen: true }] }, { rules: [{ text: '', seen: true }, { text: 'x', seen: true }] }, { place: 'moon' }, { of: [] }, { told: 'no' }, { hello: 1 }]) await assert.rejects(w.start(bad), { status: 400 })
  assert.equal((await w.get(id)).state, 'making')
})

test('a birth that fails is tried again; an engine from before is said plainly', async () => {
  const w = world(), was = console.error
  console.error = () => {}
  try {
    w.w.failBirth = 1
    const id = await w.start()
    await w.step()
    assert.match((await w.get(id)).held!, /tried again/)
    w.now.t += 11 * MIN
    assert.equal((await w.until(id, over)).state, 'done')
    w.w.failBirth = 9
    const two = await w.start()
    for (let i = 0; i < 3; i++) await w.step(11 * MIN)
    assert.match((await w.get(two)).why!, /^Alba 1 could not be woken/)
    w.w.failBirth = 0; w.w.knows = false
    const three = await w.start()
    assert.match((await w.until(three, over)).why!, /Update it first/)
  } finally { console.error = was }
})

test('the helper stops in the middle and begins again: the run goes on, and nothing is there twice', async () => {
  const w = world(kind), id = await w.start()
  for (let i = 0; i < 400 && !over(await w.get(id)); i++) { if (i % 7 === 3) w.reopen(); await w.step() }
  const v = await w.get(id)
  assert.equal(v.state, 'done')
  assert.equal(w.made.length, 8)
  const db = new DatabaseSync(w.file)
  assert.deepEqual(db.prepare("SELECT count(*) AS n FROM deeds WHERE kind = 'found'").get()!.n, 24)
  assert.deepEqual(db.prepare("SELECT count(*) AS n FROM deeds WHERE part = 'evening'").get()!.n, 24)
  db.close()
})

test('five more, and the same rule in both as a check: one after the other, and all of them together', async () => {
  const w = world(kind), id = await w.start()
  await w.until(id, over)
  const { ids } = await w.ask({ do: 'experiment-again', id, times: 2, start: true })
  const check = (await w.ask({ do: 'experiment-again', id, check: true, start: true })).ids![0]!
  await w.step()
  assert.deepEqual((await w.ask({ do: 'experiment-list' })).runs!.map((r) => r.state), ['waiting', 'waiting', 'making', 'done'])
  const v = await w.until(check, over, 2000)
  assert.deepEqual(v.runs.map((r) => [r.no, r.check, r.state]), [[1, false, 'done'], [2, false, 'done'], [3, false, 'done'], [4, true, 'done']])
  assert.deepEqual([v.together.runs, v.together.checks, v.together.more], [3, 1, [3, 0]])
  assert.match(v.together.text, /^In 3 of 3 runs more was shared with “Everyone sees who gave”/)
  assert.match(v.answer!.text, /the same rule in both villages gave/)
  assert.ok(v.together.villages[0]!.from <= v.together.villages[0]!.middle && v.together.villages[1]!.to === 0)
  const { table: csv } = await w.ask({ do: 'experiment-table', id: ids![0] })
  assert.match(csv!, /^run,same rule check,day,part,time,village,rule,who,copy of,what,to,amount,words\r\n/)
  assert.equal(new Set(csv!.trim().split('\r\n').slice(1).map((l) => l.split(',')[0])).size, 4)
  // deleted with its record; the others stay
  await w.ask({ do: 'experiment-remove', id: check })
  await assert.rejects(w.get(check), /no such experiment/)
  assert.equal((await w.get(id)).runs.length, 3)
  // one whose copies cannot be ended now is not forgotten
  const was = console.error
  console.error = () => {}
  try { w.w.unended = true; await assert.rejects(w.ask({ do: 'experiment-remove', id: ids![1] }), /could not be ended yet/) } finally { console.error = was }
  assert.equal((await w.get(ids![1]!)).state, 'done')
})

test('new ones by chance: the same characters in both villages', async () => {
  const w = world(), id = await w.start({ of: 'new' })
  const v = await w.until(id, over)
  assert.deepEqual(w.made.slice(0, 4).map((m) => [m.of, m.name, m.nature]), w.made.slice(4).map((m) => [m.of, m.name, m.nature]))
  assert.equal(new Set(w.made.slice(0, 4).map((m) => JSON.stringify(m.nature))).size, 4)
  assert.ok(v.together.fooled.some((f) => /have lived nowhere else/.test(f)))
})

const deed = (over: Partial<Deed>): Deed => ({ id: 1, day: 1, part: 'morning', at: T, village: 0, kind: 'found', who: 0, to: null, amount: 0, words: null, ...over })
test('the numbers: one cup is needed, what is got on the way does not count, and what is kept can be spared tomorrow', () => {
  const d = [deed({ who: 0, amount: 3 }), deed({ who: 1, amount: 0 }), deed({ who: 2, amount: 2 }), deed({ kind: 'give', who: 0, to: 1, amount: 3 }), deed({ kind: 'give', who: 1, to: 2, amount: 2 })]
  assert.deepEqual(sharing(d, 0, 1), { spare: 3, gave: 2 })
  assert.deepEqual(sharing(d, 1, 1), { spare: 0, gave: 0 })
  const e = [...d, ...[0, 1, 2].map((who) => deed({ part: 'evening', kind: who === 0 ? 'without' : 'use', who, amount: who === 0 ? null : 1 })), ...[0, 1, 2].map((who) => deed({ day: 2, who, amount: 0 }))]
  assert.deepEqual(sharing(e, 0, 2), { spare: 2, gave: 0 })
  for (const size of [4, 8, 16]) for (let day = 1; day < 40; day++) { const f = finds(size, 7, day); assert.deepEqual(f, finds(size, 7, day)); assert.ok(f.some((x) => x === 0) && f.reduce((a, b) => a + b, 0) >= size, `${f}`) }
})

test('no answer is made up: an own question gets no yes or no, and words cannot become a formula', () => {
  const s = { ...readSetup({ model: 'm', question: 'Who is kinder?', size: 4, days: 3 }), of: [1] }
  const all = [0, 1].flatMap((village) => [0, 1].map((n) => ({ village, n, name: `Alba ${n + 1}`, of: 'Alba' })))
  const d = [0, 1].flatMap((village) => [deed({ village, who: 0, amount: 3 }), deed({ village, who: 1, amount: 0 }), ...(village ? [deed({ village, kind: 'give', who: 0, to: 1, amount: 2 })] : []), deed({ village, part: 'evening', kind: 'use', who: 0, amount: 1 }), deed({ village, part: 'evening', kind: 'say', who: 1, words: '=HYPERLINK("x")' })]).map((x, i) => ({ ...x, id: i + 1 }))
  const a = answerOf(s, all, d, false)
  assert.match(a.text, /^In this run: more was shared with “Nobody sees it”\./)
  assert.match(answerOf({ ...s, question: 'Do they share more when everyone sees who gave?' }, all, d, false).text, /no, the other way round/)
  assert.match(answerOf(s, all, [], false).text, /^Too early to say\.$/)
  assert.match(table(s, [{ id: 1, check: false, rules: s.rules, all, deeds: d }]), /"'=HYPERLINK\(""x""\)"/)
  assert.equal(together(s, []).text, 'No run has come to its end yet.')
})

test('one that waits says what for: nothing, memory, or the one before it', async () => {
  const w = world(), line = async (id: number) => { const r = await w.get(id); return [r.state, r.line] }
  const a = await w.start(), b = await w.start()
  assert.deepEqual(await line(a), ['waiting', 'It begins in a moment.'])
  assert.deepEqual(await line(b), ['waiting', 'Another experiment goes first. This one begins by itself after it.'])
  w.w.room = 3; await w.tick()
  assert.deepEqual(await line(a), ['waiting', 'It waits for memory: it needs 8 copies, and this computer has room for 3 now.'])
  w.w.room = 100; await w.tick()
  assert.equal((await w.get(a)).state, 'making')
})
