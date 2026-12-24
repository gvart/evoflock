// Experiments with any task: two sides, whose turn it is, the blind check, and how sure the answer is. The creatures and the
// model that compares are not real here; experiments-e2e.test.ts has real engines.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chat } from '../src/chat.ts'
import { makeExperiments, type ExperimentHost } from '../src/experiments.ts'
import type { Estimate, Work } from '../src/lab.ts'
import { Jobs } from '../src/jobs.ts'
import { Projects } from '../src/projects.ts'
import { Refused } from '../src/minds.ts'
import { compared, comparing, differs, fair, luck, namesOf, readTask, realOf, togetherWork, unnamed, verdictOf } from '../src/task-try.ts'
import { wordsOf, type Words } from '../src/words.ts'

const T = Date.UTC(2026, 11, 24, 8), MIN = 60_000, DAY = 86_400_000
const FREE: Estimate = { free: true, about: 0, most: 0, big: false, fits: true, lab: { limit: 5, today: 0, left: 5, fills: null } }
const SET = { task: 'Plan a week in Lisbon for under $600', better: ['It costs less than $600', 'All seven days have a plan'], model: 'm1',
  sides: [{ name: 'Moss leads', way: 'Moss leads: it decides.', who: [{ creature: 1 }, { creature: 2 }] }, { name: 'Nobody leads', who: [{ creature: 1 }, { creature: 2 }] }] }
type Me = { id: number; name: string; led: boolean; round: number; text: string; act(a: Record<string, unknown>): Promise<string> }
const points = (first: [number, number], second: [number, number]) => JSON.stringify({ counts: [0, 1].map((i) => ({ n: i + 1, first: { points: first[i], found: `f${first[i]}` }, second: { points: second[i], found: `s${second[i]}` } })) })
/** The one who compares: the result with GOOD in it is better. */
const honest = (q: { prompt: string }) => (JSON.parse(q.prompt.split('-----')[1]!).first.includes('GOOD') ? points([10, 9], [2, 9]) : points([2, 9], [10, 9]))

function world(play: (me: Me) => Promise<void>) {
  const file = join(mkdtempSync(join(tmpdir(), 'task-')), 'lab.db'), now = { t: T }
  const w = { money: null as string | null, atOnce: 4, room: 20, knows: true, estimate: FREE, silent: false, judge: honest as (q: { system: string; prompt: string }) => string }
  const alive = new Map<number, number>(), awake = new Set<number>(), held = new Set<number>(), made: Record<string, unknown>[] = [], said: string[] = [], asked: { model: string; prompt: string; system: string }[] = [], calls: string[] = [], works: [string, Work[]][] = []
  const here = [{ creature: 1, name: 'Alba' }, { creature: 2, name: 'Moss' }]
  let most = 0, seed = 0
  const host: ExperimentHost = {
    seed: () => ++seed, now: () => now.t, living: async () => here, model: async () => ({ free: w.estimate.free }),
    estimate: async (m, work) => { if (m === 'none') throw new Refused(404, 'no such model'); works.push([m, work]); return w.estimate }, modelName: (id) => `Model ${id}`, version: (_c, v) => v === 'v1',
    ask: async (model, q) => { asked.push({ model, ...q }); return w.judge(q) }, room: () => w.room, atOnce: () => w.atOnce,
    birth: async (b) => { made.push(b); const creature = 10 + made.length; alive.set(creature, 1); return { creature, life: 1 } },
    state: (c, l) => (alive.get(c) === l ? 'here' : 'gone'), knows: (_c, work) => { assert.equal(work, true); return w.knows },
    go: async (c) => { if (w.money) return w.money; held.delete(c); if (!w.silent) awake.add(c); most = Math.max(most, awake.size); return null },
    asleep: async (c) => !awake.has(c), rest: (c) => { calls.push(`rest ${c}`) }, hold: (c) => { held.add(c); awake.delete(c) }, shut: (c) => { calls.push(`shut ${c}`) },
    end: async (c) => { alive.delete(c) }, keep: async (c, name) => { calls.push(`keep ${c} ${name}`) },
  }
  let x = makeExperiments(file, host)
  const ask = (c: Record<string, unknown>) => x.handle(c)
  async function step() {
    await x.tick()
    for (const c of [...awake]) {
      const { mine } = await ask({ do: 'village-mine', by: c }), text = mine!.text
      said.push(text)
      assert.equal(mine!.kind, 'work')
      await play({ id: c, text, name: /you are called "([^"]+)"/.exec(text)![1]!, led: /it decides/.test(text), round: Number(/This is round (\d+)/.exec(text)![1]), act: async (a) => (await ask({ do: 'village-act', by: c, act: a })).mine!.text })
      awake.delete(c)
    }
    now.t += 30_000
  }
  const start = async (set: Record<string, unknown> = {}, more: Record<string, unknown> = {}) => (await ask({ do: 'experiment-new', set: { ...SET, ...set }, start: true, ...more })).ids!
  const get = async (id: number) => (await ask({ do: 'experiment-get', id })).task!
  const until = async (id: number, fn: (v: Awaited<ReturnType<typeof get>>) => boolean = (v) => ['done', 'stopped', 'failed'].includes(v.state)) => { for (let i = 0; i < 400; i++) { const v = await get(id); if (fn(v)) return v; await step() } throw new Error(`not in time: ${(await get(id)).line}`) }
  return { w, here, now, ask, step, start, get, until, made, alive, held, awake, said, asked, calls, works, most: () => most, tick: () => x.tick(), file, forget: (words: Words[]) => x.forget(words), reopen: () => { x.close(); x = makeExperiments(file, host) } }
}
/** Alba writes, Moss makes it good where it leads, and both call it ready in the next round. */
const plain = async (me: Me) => {
  if (me.round > 1) { await me.act({ do: 'ready' }); return }
  if (me.name === 'Alba') { await me.act({ do: 'write', text: `Day 1: castle.\nMoss wrote this.` }); return }
  assert.match(me.text, /Day 1: castle\./, 'whoever comes later reads what was done')
  await me.act({ do: 'say', words: 'I look at the money.' })
  if (me.led) await me.act({ do: 'write', text: 'GOOD: seven days, $560, by Moss.' })
}

test('from the plan to the answer: both sides work, somebody compares blind, and the better one is named', async () => {
  const w = world(plain)
  const before = await w.ask({ do: 'experiment-new', set: SET, times: 6 })
  assert.equal(before.ids, undefined)
  assert.deepEqual(before.fair, { differs: ['way'], warning: null })
  assert.match(before.plan!.join('\n'), /^Both sides do the same: “Plan a week.*\nSide A, “Moss leads”: a copy of Alba and a copy of Moss do it together\. Told to them: “Moss leads: it decides\.”\nSide B, “Nobody leads”: .*\nOnly one thing is different: how they are told to work\.\nBetter means: .*Model m1 compares the two results and is not told whose they are\.\nEach has at most 5 turns\. It is done 6 times\./)
  assert.deepEqual(w.works.at(-1)![1].map((x) => x.calls), [4 * 5 * 6 * 10, 12])
  const [id] = await w.start(), v = await w.until(id!)
  assert.deepEqual([v.kind, v.state, v.day, v.question], ['task', 'done', 2, SET.task])
  assert.deepEqual(v.sides.map((s) => [s.name, s.paper!.by, s.ready, s.messages]), [['Moss leads', 'Moss', true, 1], ['Nobody leads', 'Alba', true, 1]])
  assert.deepEqual([v.answer!.text, v.answer!.better], ['This time “Moss leads” was better.', 0])
  assert.match(v.answer!.why!, /^It costs less than \$600: “Moss leads” yes \([fs]10\), “Nobody leads” no \([fs]2\)\.$/)
  assert.match(v.answer!.note, /One run can be luck/)
  assert.deepEqual(v.compared!.rows.map((r) => r.met), [['yes', 'no'], ['yes', 'yes']])
  assert.equal(v.line, v.answer!.text)
  assert.match(v.rounds[0]!.sides[0]!.line, /Moss changes the paper\./)
  assert.equal(w.most(), 2, 'one of each side at a time')
  // blind: twice, each result first once, without a name, a way or a side
  assert.equal(w.asked.length, 2)
  const read = w.asked.map((q) => JSON.parse(q.prompt.split('-----')[1]!))
  assert.deepEqual([read[0].first, read[0].second], [read[1].second, read[1].first])
  for (const q of w.asked) assert.doesNotMatch(q.system + q.prompt, /Moss|Alba|leads|decides|copy|side/i)
  // none of them hears of the other side, or of the name of its own
  assert.ok(w.said.every((t) => /you are a copy that was made for it/.test(t) && !/Moss leads"|Nobody leads|other side/.test(t.replace('Moss leads: it decides.', ''))))
  assert.ok(w.said.some((t) => /How you work here/.test(t)) && w.said.some((t) => !/How you work here/.test(t)))
  assert.ok([...w.alive.keys()].every((c) => w.held.has(c) && w.calls.includes(`shut ${c}`)))
  assert.deepEqual([v.better, v.shared, v.runs[0]!.better], [0, null, 0])
  assert.deepEqual(v.sides[0]!.real, { give: { to: 'team-projects', body: { about: `${SET.task}\n\nHow to do it: Moss leads: it decides.\n\nWhat counts:\n- It costs less than $600\n- All seven days have a plan`, team: [1, 2], lead: 2 } }, missing: [], notes: [] })
  assert.equal((v.sides[1]!.real!.give!.body as { lead: number | null }).lead, null)
  // one can be kept, the others go a day later, and the record stays
  assert.equal((await w.ask({ do: 'experiment-keep', id, village: 0, n: 1 })).creature, v.people[1]!.creature)
  w.now.t += DAY + 1
  await w.tick()
  assert.deepEqual([...w.alive.keys()], [v.people[1]!.creature])
  assert.match((await w.get(id!)).sides[0]!.paper!.text, /GOOD/)
  assert.match((await w.ask({ do: 'experiment-table', id })).table!, /^run,same on both sides,round,time,side,who,copy of,what,seconds,words\r\n1,no,1,.*,Moss leads,Alba,Alba,write,/)
  assert.deepEqual((await w.ask({ do: 'experiment-list' })).runs!.map((r) => [r.kind, r.line]), [['task', v.line]])
})

test('a memory that is deleted for good goes from what the copies wrote, said and were found to have, also when one says it later', async () => {
  const SAID = 'The tide is always late in Lisbon.', files = (f: string) => ['', '-wal'].map((x) => f + x).filter(existsSync).some((x) => readFileSync(x).includes(SAID))
  const w = world(async (me) => { if (me.round > 1) { await me.act({ do: 'ready' }); return } await me.act({ do: 'say', words: SAID }); if (me.name === 'Alba') await me.act({ do: 'write', text: `Day 1: castle.\n${SAID} GOOD` }) })
  w.w.judge = () => JSON.stringify({ counts: [1, 2].map((n) => ({ n, first: { points: 9, found: SAID }, second: { points: 2, found: 'x' } })) })
  const [id] = await w.start(), v = await w.until(id!)
  assert.deepEqual([JSON.stringify(v).includes(SAID), files(w.file)], [true, true])
  w.forget(wordsOf([SAID]))
  const now = await w.get(id!)
  assert.deepEqual([JSON.stringify(now).includes(SAID), files(w.file), now.state, now.sides[0]!.paper !== null, now.rounds.length], [false, false, 'done', true, v.rounds.length])
  assert.match(JSON.stringify(now), /\[deleted\]/)
  const [next] = await w.start(), later = await w.until(next!)
  assert.deepEqual([later.state, JSON.stringify(later).includes(SAID), files(w.file)], ['done', false, false])
})

test('six times: how sure it is, and a check with the same on both sides', async () => {
  const w = world(plain), ids = await w.start({}, { times: 6 })
  assert.equal(ids.length, 6)
  const v = await w.until(ids[5]!)
  assert.deepEqual([v.runs.length, v.together.won, v.together.sure, v.together.better], [6, [6, 0], 'very likely', 0])
  assert.equal(v.together.text, 'Very likely “Moss leads” is better.')
  assert.equal(v.together.say, '“Moss leads” won 6 of 6 runs. By luck alone that happens about one time in 32.')
  const [c] = (await w.ask({ do: 'experiment-again', id: ids[0], check: true, start: true })).ids!
  const x = await w.until(c!)
  assert.deepEqual([x.check, x.fair.differs, x.together.checks, x.together.runs], [true, [], 1, 6])
  assert.match(x.answer!.text, /^The same on both sides/)
  await assert.rejects(w.start({}, { times: 11 }), /times must be/)
})

test('a new one is not given the name of somebody who lives here, unless the person gives it', () => {
  const news = (taken: (string | null)[], ...who: object[]) => readTask({ ...SET, sides: [{ who }, { who }] }, 1, taken).sides.map((s) => s.who.map((w) => ('new' in w ? w.name : '')))
  assert.deepEqual(news([], { new: 'curious' }), [['Fern'], ['Fern']])
  assert.deepEqual(news(['fern', null, 'Juniper'], { new: 'curious' }, { new: 'curious' }), [['Iris', 'Kelp'], ['Iris', 'Kelp']])
  assert.deepEqual(news(['Fern'], { new: 'curious', name: 'Fern' }), [['Fern'], ['Fern']])
  assert.deepEqual(news(['Fern', 'Iris', 'Juniper', 'Kelp'], { new: 'curious' }), [['Fern'], ['Fern']], 'all are taken')
})

test('chance: five of six is one time in five, and what is not decided does not count', () => {
  assert.deepEqual([luck(5, 6), luck(1, 6), luck(1, 1), luck(3, 3), luck(3, 6)], [14 / 64, 14 / 64, 1, 0.25, 1])
  const s = readTask(SET, 1), ran = (...l: (0 | 1 | null)[]) => togetherWork(s, l.map((better) => ({ check: false, better, missed: 0 })))
  assert.equal(ran(0, 0, 0, 1, 0, 0).text, 'Probably “Moss leads” is better.')
  assert.equal(ran(0, 0, 0, 1, 0, 0).say, '“Moss leads” won 5 of 6 runs. By luck alone that happens about one time in 5.')
  assert.deepEqual([ran(0, 0, 1, 1, 0, 0).text, ran(0, 0, 1, 1, 0, 0).better], ['Too close to say.', null])
  assert.equal(ran(null, null).text, 'No difference to speak of.')
  assert.equal(ran(1).text, 'This time “Nobody leads” was better.')
  assert.equal(ran().text, 'No run has come to its end yet.')
})

test('what differs: one thing is fair, two are said, and none is only chance', () => {
  const sides = (a: object, b: object) => readTask({ ...SET, sides: [a, b] }, 1), one = { creature: 1 }, two = { creature: 2 }, three = { creature: 3 }
  const d = (a: object, b: object) => differs(sides(a, b).sides)
  assert.deepEqual(d({ who: [one] }, { who: [two] }), ['who'])
  assert.deepEqual(d({ who: [one] }, { who: [three, one, two] }), ['number'])
  assert.deepEqual(d({ who: [one] }, { who: [two, three] }), ['who', 'number'])
  assert.deepEqual(d({ who: [one] }, { who: [{ creature: 1, version: 'v1' }] }), ['who'])
  assert.deepEqual(d({ who: [one, { new: 'curious' }] }, { who: [{ new: 'curious' }, one] }), [], 'the new one of A and that of B are the same')
  assert.match(fair(sides({ who: [one], way: 'Be quick.' }, { who: [two] })).warning!, /^Two things are different: who does it and how they are told to work\. The result cannot say/)
  assert.match(fair(sides({ who: [one] }, { who: [one] })).warning!, /^Both sides are the same/)
  assert.match(fair(sides({ who: [one], name: 'Quick' }, { who: [one], name: 'Slow' })).warning!, /^Only the names/)
  const s = sides({ who: [{ new: 'chance' }, { new: 'chance' }, { new: 'bold', name: 'Rex' }] }, { who: [{ new: 'chance' }] }).sides
  assert.deepEqual(s[0].who[0], s[1].who[0])
  assert.notDeepEqual(s[0].who[0], s[0].who[1])
  assert.deepEqual(namesOf(sides({ who: [one, one, two, { new: 'bold', name: 'alba 1' }] }, { who: [one] }).sides[0], (c) => (c === 1 ? 'Alba' : null)), ['Alba 2', 'Alba 3', 'Number 2', 'alba 1'])
})

test('for real: a new one only when it was kept, and what is different is said', async () => {
  const s = readTask({ ...SET, sides: [{ who: [{ creature: 1, version: 'v1' }, { creature: 1 }, { new: 'curious' }] }, { who: [{ creature: 9 }] }] }, 1), alba = { creature: 1, name: 'Alba' }
  const who = [{ n: 0, name: 'Alba 1', real: alba, was: 'Alba' }, { n: 1, name: 'Alba 2', real: alba, was: 'Alba' }, { n: 2, name: 'Fern', real: null, was: null }]
  const r = realOf(s, 0, who)
  assert.deepEqual([r.give!.to, (r.give!.body as { who: number }).who, r.missing], ['jobs', 1, [{ n: 2, name: 'Fern', why: 'new' }]])
  assert.deepEqual(r.notes, ['Alba did it as in an earlier version, and may be different now.', 'More than one copy of Alba did it, and there is only one Alba.', 'Fern was new and was not kept.'])
  assert.deepEqual(realOf(s, 1, [{ n: 0, name: 'Rex', real: null, was: 'Rex' }]), { give: null, missing: [{ n: 0, name: 'Rex', why: 'gone' }], notes: ['Rex does not live here any more.'] })
  const long = realOf({ ...s, task: 'x'.repeat(1990) }, 0, [who[0]!, { ...who[2]!, real: { creature: 5, name: 'Fern' } }])
  assert.deepEqual([(long.give!.body as { about: string }).about.length, long.notes.at(-1)], [1990, 'The task is so long that there was no room for what counts.'])
  // from the record: before it is kept, and after
  const w = world(plain), [id] = await w.start({ sides: [{ who: [{ creature: 1 }, { new: 'curious' }] }, { who: [{ creature: 1 }] }] })
  assert.equal((await w.until(id!, (v) => v.day === 1)).sides[0]!.real, null)
  const v = await w.until(id!)
  assert.equal(v.sides[0]!.real!.give!.to, 'jobs')
  await w.ask({ do: 'experiment-keep', id, village: 0, n: 1 })
  w.here.push({ creature: v.people[1]!.creature!, name: 'Fern' })
  assert.deepEqual(((await w.get(id!)).sides[0]!.real!.give!.body as { team: number[] }).team, [1, v.people[1]!.creature])
})

test('for real: jobs and projects of a team take what comes out of it as it is, also at its longest', () => {
  const dir = mkdtempSync(join(tmpdir(), 'real-')), names = ['Alba', 'Moss'], people = { ids: () => [1, 2], name: (id: number) => names[id - 1] ?? null, life: (id: number) => (names[id - 1] ? { id: 1, bornAt: T, alone: false } : undefined) }
  const chat = new Chat(join(dir, 'chat.db'), () => T, people), jobs = new Jobs(join(dir, 'jobs.db'), () => T, people, () => chat, () => 'UTC'), projects = new Projects(join(dir, 'projects.db'), () => T, people, () => chat)
  const all = [1, 2].map((creature) => ({ n: creature - 1, name: names[creature - 1]!, real: { creature, name: names[creature - 1]! }, was: names[creature - 1]! }))
  for (const set of [SET, { ...SET, task: 'x'.repeat(2000), better: Array.from({ length: 6 }, (_, i) => `${i}${'y'.repeat(199)}`), sides: SET.sides.map((x) => ({ ...x, way: 'z'.repeat(500) })) }]) {
    const s = readTask(set, 1), one = realOf(s, 0, all.slice(0, 1)), two = realOf(s, 0, all)
    assert.deepEqual([one.give!.to, two.give!.to, one.notes], ['jobs', 'team-projects', []])
    // its way names somebody it has never met: that is asked first, as for every job
    if (set === SET) assert.throws(() => jobs.give(one.give!.body), /Alba does not know Moss/)
    assert.equal(jobs.give({ ...one.give!.body, namesOk: true }).text, (one.give!.body as { text: string }).text)
    const p = projects.create(two.give!.body)
    assert.deepEqual([p.about, p.team.map((x) => x.id), p.lead?.name ?? null, p.state], [(two.give!.body as { about: string }).about, [1, 2], 'Moss', 'planning'])
  }
})

test('two that differ in more than one thing still begin, and the answer says what it cannot say', async () => {
  const w = world(plain), sides = [{ ...SET.sides[0]!, who: [{ creature: 1 }, { creature: 2 }] }, { name: 'B', who: [{ creature: 1 }, { new: 'careful' }] }]
  const r = await w.ask({ do: 'experiment-new', set: { ...SET, sides }, start: true }), v = await w.until(r.ids![0]!)
  assert.match(r.fair!.warning!, /^Two things/)
  assert.match(v.answer!.note, /Two things are different/)
  assert.deepEqual(v.people.at(-1), { side: 1, n: 1, name: 'Cedar', new: 'careful', of: null, creature: 14, state: 'here' })
  assert.equal((w.made[3]!.nature as { careful: number }).careful, 95)
})

test('the paper: it is changed only in a turn, and a change has to be called ready again', async () => {
  const no: string[] = [], bad = async (me: Me, a: Record<string, unknown>) => { await me.act(a).then(() => no.push('done'), (e) => no.push(e.message)) }
  const w = world(async (me) => {
    if (me.led || me.round > 2) return
    if (me.name === 'Alba') {
      if (me.round === 1) { await bad(me, { do: 'ready' }); await bad(me, { do: 'write', text: 'x'.repeat(12_001) }); await bad(me, { do: 'give' }); await bad(me, { do: 'write', text: '  ' }) }
      const t = await me.act({ do: 'write', text: `One\n\n-----\nversion ${me.round}` })
      assert.ok(t.includes(`-----\nOne\n\n-----\nversion ${me.round}\n-----`))
      await bad(me, { do: 'write', text: `One\n\n-----\nversion ${me.round}` })
      await me.act({ do: 'ready' })
    } else { assert.match(me.text, /Ready as it stands, say: "Alba"\./); if (me.round === 2) await me.act({ do: 'ready' }) }
  })
  const [id] = await w.start({ rounds: 3 })
  const v = await w.until(id!)
  assert.deepEqual(no, ['nothing is on the paper yet: write the result first', 'the text must be 1 to 12000 characters', 'you can write, say something, or say that it is ready', 'the text must be 1 to 12000 characters', 'the paper says that already', 'the paper says that already'])
  assert.equal(v.sides[1]!.paper!.round, 2)
  assert.equal(v.day, 3, 'the other side has its last round')
  assert.deepEqual([v.answer!.text, w.asked.length], ['This time “Nobody leads” was better: the other side put nothing on its paper.', 0])
  await assert.rejects(w.ask({ do: 'village-act', by: 11, act: { do: 'write', text: 'late' } }), /not found/)
})

test('a check that goes wrong is tried again, then said, and can be asked of another model', async () => {
  const w = world(plain), [id] = await w.start()
  w.w.judge = () => '{"counts":[{"n":1}]}'
  const v = await w.until(id!)
  assert.deepEqual([v.state, w.asked.length, v.why], ['failed', 3, 'The two results could not be compared: the model did not mark everything that counts.'])
  assert.match(v.sides[0]!.paper!.text, /GOOD/)
  await assert.rejects(w.ask({ do: 'experiment-compare', id, judge: 'none' }), /no such model/)
  w.w.judge = honest
  await w.ask({ do: 'experiment-compare', id, judge: 'm2' })
  assert.equal((await w.until(id!)).answer!.better, 0)
  assert.equal(w.asked.at(-1)!.model, 'm2')
  await assert.rejects(w.ask({ do: 'experiment-compare', id }), /could not be compared/)
  // without money it waits and loses nothing, also when the helper starts anew
  const [two] = await w.start()
  w.w.judge = () => { throw new Refused(409, 'The lab has used its money for today.') }
  await w.until(two!, (x) => x.state === 'checking' && x.held !== null)
  for (let i = 0; i < 100; i++) await w.step()
  assert.equal((await w.get(two!)).state, 'checking')
  w.reopen()
  w.w.judge = honest
  assert.equal((await w.until(two!)).answer!.better, 0)
})

test('one that always likes the first one better has found no difference', () => {
  const s = readTask(SET, 1), first = points([9, 9], [4, 4])
  assert.equal(verdictOf(s, ['a', 'b'], [compared(first, 2, 0), compared(first, 2, 1)]).better, null)
  assert.equal(verdictOf(s, ['a', 'b'], [compared(points([9, 9], [4, 4]), 2, 0), compared(points([4, 4], [9, 9]), 2, 1)]).better, 0)
  assert.throws(() => compared(points([9, 11], [4, 4]), 2, 0), /did not mark/)
  assert.equal(unnamed('Moss and Mossy, by Alba 1. moss', ['Moss', 'Alba', 'Alba 1']), '[name] and Mossy, by [name]. moss')
  assert.match(comparing(s, ['one "x"', 'two'], [], 1).prompt, /"first":"two","second":"one \\"x\\""/)
})

test('stop, missed turns, and a side that nobody is left on', async () => {
  const w = world(plain), [id] = await w.start()
  await w.until(id!, (v) => v.day === 2)
  await w.ask({ do: 'experiment-stop', id })
  const v = await w.until(id!)
  assert.deepEqual([v.state, v.answer!.text, w.asked.length], ['stopped', 'Too early to say.', 0])
  assert.match(v.sides[0]!.paper!.text, /GOOD/)
  w.w.silent = true
  const [two] = await w.start({ rounds: 3 }), x = await w.until(two!)
  assert.deepEqual([x.state, x.answer!.text, x.sides[0]!.missed], ['done', 'Neither side put anything on its paper.', 6])
  w.w.silent = false
  const [three] = await w.start()
  await w.until(three!, (y) => y.state === 'running')
  for (const p of (await w.get(three!)).people) if (p.side === 1) w.alive.delete(p.creature!)
  assert.match((await w.until(three!)).why!, /^Nobody is left on side B/)
  w.w.money = 'The lab has used its money for today.'
  const [four] = await w.start(), h = await w.until(four!, (y) => y.held !== null)
  assert.equal(h.line, w.w.money)
  w.w.money = null
  w.now.t += 10 * MIN
  assert.equal((await w.until(four!)).state, 'done')
})

test('before the start: what is asked for has to be there', async () => {
  const w = world(plain), who = [{ creature: 1 }]
  for (const bad of [{ task: '' }, { better: [] }, { sides: [SET.sides[0]] }, { sides: [{ who: [] }, { who }] }, { sides: [{ who: [{ new: 'evil' }] }, { who }] }, { rounds: 4 }, { days: 3 }, { judge: 7 }, { sides: [{ who, lead: 1 }, { who }] }]) await assert.rejects(w.start(bad), { status: 400 })
  await assert.rejects(w.start({ sides: [{ who: [{ creature: 9 }] }, { who }] }), /nobody lives there: 9/)
  await assert.rejects(w.start({ sides: [{ who: [{ creature: 1, version: 'v2' }] }, { who }] }), /Alba has no such version/)
  await assert.rejects(w.start({ judge: 'none' }), /no such model/)
  w.w.room = 3
  await assert.rejects(w.start(), /memory for 3 copies now, and this needs 4/)
  w.w.room = 9; w.w.knows = false
  const [id] = await w.start({ sides: [{ who: [{ creature: 1, version: 'v1' }] }, { who }] })
  assert.match((await w.until(id!)).why!, /Update it first/)
  assert.equal(w.made[0]!.version, 'v1')
})
