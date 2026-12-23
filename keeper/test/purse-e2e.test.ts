import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { ModelEvent, WakeRequest } from '../../engine/src/adapter/types.ts'
import { piAdapter } from '../../engine/src/adapter/pi.ts'
import { Brain, type Wake } from '../../engine/src/brain.ts'
import { loadConfig } from '../../engine/src/config.ts'
import { openBrainDb } from '../../engine/src/db.ts'
import { energyLevel } from '../../engine/src/energy.ts'
import { openJournal } from '../../engine/src/journal.ts'
import { Life } from '../../engine/src/life.ts'
import { LAST_WAKE_MS } from '../../engine/src/lifespan.ts'
import { nudge } from '../../engine/src/nudge.ts'
import type { FakeRequest } from '../../engine/test/fixtures/fake-providers.mjs'
import { purse, type Left } from '../../engine/src/purse.ts'
import { usd } from '../src/money.ts'
import * as relay from '../src/relay.ts'
import { FORBIDDEN, PRICE, tillWorld } from './fixtures/till.ts'

const MINUTE = 60_000
type World = {
  till: Awaited<ReturnType<typeof tillWorld>>; dir: string; clock: { now(): number }; brain: Brain; life: Life; requests: (WakeRequest & { at: number })[]; diesAt: number
  step(ms: number): Promise<void>; pass(ms: number, every: number): Promise<void>; entries(type: string): any[]; wake(): Wake; rest(id: number, minutes: number, note: string): void
  notice(): string | null
  /** what `f` waits for is under way: no time passes until it is there */
  busy<T>(f: () => Promise<T>): Promise<T>
  /** dollars, today */
  spent(): number
}
type Run = (req: WakeRequest, w: World, signal: AbortSignal) => AsyncIterable<ModelEvent>

/** The engine's own life of creature 2 with its real purse, on the real relay before a fake provider. Each call costs
 *  `cost` dollars, or less when only a shorter answer was allowed. The time of all three is moved by hand. */
async function paidLife(t: TestContext, run: Run, o: { cost: number; bill?: number; mind?: object; endsIn?: number; money?: { day: number; week: number } }): Promise<World> {
  const till: World['till'] = await tillWorld(t, Array(200).fill((r: FakeRequest) => ({ text: 'Hi', usage: { prompt_tokens: 1000, completion_tokens: 100, total_tokens: 1100, cost: o.bill ?? Math.min(o.cost, r.body.max_tokens * PRICE.output / 1e6) }, headers: { date: new Date(till.now()).toUTCString() } })), { money: o.money })
  const dir = mkdtempSync(join(tmpdir(), 'purse-'))
  mkdirSync(join(dir, 'control', 'inbox'), { recursive: true })
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ homeDir: join(dir, 'home'), timeZone: 'UTC' }))
  writeFileSync(join(dir, 'control', 'limits.json'), JSON.stringify({ schedule: [{ start: '00:00', end: '00:00', share: 1, maxWakeMinutes: 480, maxRestMinutes: 1440 }] }))
  writeFileSync(join(dir, 'control', 'mind.json'), JSON.stringify({ via: 'relay', name: 'z/plain', model: 'z/plain', deep: null, contextWindow: 64_000, limit: o.mind ?? { kind: 'money' } }))
  const clock = { now: () => Math.round(till.now()) }
  const diesAt = clock.now() + (o.endsIn ?? 0)
  if (o.endsIn) {
    writeFileSync(join(dir, 'life.json'), JSON.stringify({ lifeId: 1, bornAt: diesAt - 86_400_000, lifespanDays: 1, diesAt, mode: 'with' }))
    till.dies(2, diesAt)
  }
  const journal = openJournal(dir, clock)
  const db = openBrainDb(dir, clock)
  const brain = new Brain(db, clock, journal)
  let open = 0
  const busy: World['busy'] = async (f) => { open++; try { return await f() } finally { open-- } }
  const real = purse(`http://127.0.0.1:${till.relay.port}/v1`, till.token, clock)
  const requests: World['requests'] = []
  const life: Life = new Life({
    brain, clock, journal, config: () => loadConfig(dir, {}), onState: () => {},
    adapter: { run: (req, signal) => { requests.push({ ...req, at: clock.now() }); return run(req, w, signal) } },
    body: { memoryMb: 1, diskFreeMb: 1, cpus: 1, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null },
    purse: { now: real.now, ask: (since) => busy(() => real.ask(since)) },
  })
  t.after(async () => { await life.stop(); db.close(); rmSync(dir, { recursive: true, force: true }) })
  const step = async (ms: number) => { till.time.now += ms; till.time.mono += ms; await life.tick(); do await sleep(3); while (open > 0) }
  const pass = async (ms: number, every: number) => { for (let i = 0; i < ms; i += every) await step(every) }
  const entries = (type: string) => readdirSync(join(dir, 'journal')).flatMap((f) => readFileSync(join(dir, 'journal', f), 'utf8').trim().split('\n').map((l) => JSON.parse(l))).filter((e) => e.type === type)
  const w: World = { busy, till, dir, clock, brain, life, requests, diesAt, step, pass, entries, wake: () => brain.lastWakes(1)[0]!,
    rest: (id: number, minutes: number, note: string) => brain.rest(id, { note, nextWakeAt: clock.now() + minutes * MINUTE, deepNext: false }),
    notice: () => nudge(join(dir, 'wake-end.json'), clock.now()),
    spent: () => usd(till.spend.totals('m1', 2).day) }
  return w
}
/** One answer and one tool call, or the end that Pi makes of a refusal. */
async function* turn(w: World): AsyncGenerator<ModelEvent, boolean> {
  const r = await w.busy(() => w.till.call())
  if (r.status !== 200) { yield { type: 'end', reason: r.status === 402 ? 'limit' : 'error', costUsd: 0, detail: `${r.status} ${r.says}` }; return false }
  yield { type: 'text', text: 'Hi' }
  yield { type: 'tool_call', id: '1', name: 'Bash', input: {} }
  yield { type: 'tool_result', id: '1', output: 'ok', isError: false }
  return true
}
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`)

test('a mind.json that a creature changed to {"kind":"time"} changes when it wakes, and not what it can spend', async (t) => {
  const w = await paidLife(t, async function* (_req, w) { while (yield* turn(w)) { /* on and on */ } }, { cost: 0.16, mind: { kind: 'time', minutesPerDay: 1440 } })
  await w.pass(2 * 60 * MINUTE, MINUTE)
  assert.ok(w.requests.length > 2, 'it goes on waking')
  assert.deepEqual(w.requests[0]!.mind!.limit, { kind: 'time', minutesPerDay: 1440 })
  assert.equal(w.wake().status, 'limit')
  assert.ok(w.spent() > 1 && w.spent() <= 2, String(w.spent()))
})

test('the day is used up 30 minutes before its end: it rests, wakes 15 minutes before its end on the held money, and leaves last words', async (t) => {
  const w = await paidLife(t, async function* (req, w, signal) {
    if (/This is your last wake/.test(req.prompt)) {
      if (!(yield* turn(w))) return
      w.rest(req.wakeId, 5, 'It was good to be here.')
      yield { type: 'end', reason: 'done', costUsd: 0 }
      return
    }
    while (yield* turn(w)) {
      if (w.notice()) {
        // the answer in which it calls rest is paid as well
        if (!(yield* turn(w))) return
        w.rest(req.wakeId, 5, 'more later')
        yield { type: 'end', reason: 'done', costUsd: 0 }
        return
      }
      const until = w.clock.now() + 20_000
      while (w.clock.now() < until && !signal.aborted) await sleep(1)
    }
  }, { cost: 0.16, endsIn: 33 * MINUTE })
  await w.pass(4 * MINUTE, 5000)
  assert.deepEqual([w.requests.length, w.wake().status, w.wake().note], [1, 'rested', 'more later'])
  assert.equal(w.entries('wake-ending')[0].payload.why, 'quota')
  assert.doesNotMatch(w.requests[0]!.prompt, /last wake/)
  close(w.wake().costUsd, w.spent())
  // real time passes too, on a slow computer some seconds
  while (w.clock.now() < w.diesAt - LAST_WAKE_MS - 30_000) await w.step(5000)
  // when it rested one call earlier, what is left is enough for one short wake more
  const n = w.requests.length, before = w.spent()
  assert.ok(n <= 2, `${n} wakes`)
  assert.ok(w.requests.every((r) => !/last wake/.test(r.prompt)), 'no last wake before its time')
  assert.match(w.entries('decision').at(-2).payload.reason, /: money$/)
  assert.equal(w.entries('decision').at(-1).payload.reason, 'last wake', 'in the 5 minutes before it')
  while (w.clock.now() < w.diesAt - LAST_WAKE_MS + 5000) await w.step(5000)
  assert.equal(w.requests.length, n + 1)
  assert.ok(w.requests[n]!.at >= w.diesAt - LAST_WAKE_MS && w.requests[n]!.at <= w.diesAt - LAST_WAKE_MS + 20_000)
  close(w.spent(), before + 0.16)
  assert.equal(JSON.parse(readFileSync(join(w.dir, 'ended.json'), 'utf8')).lastWords, 'It was good to be here.')
  close(w.wake().costUsd, 0.16)
  assert.ok(w.spent() <= 2)
  assert.doesNotMatch(w.requests.map((r) => r.prompt).join('\n'), FORBIDDEN)
})

test('a wake that was stopped, and one that ended by itself, both show what the relay counted', async (t) => {
  let on = true
  const w = await paidLife(t, async function* (req, w, signal) {
    yield* turn(w); yield* turn(w)
    if (on) { w.rest(req.wakeId, 5, 'n'); yield { type: 'end', reason: 'done', costUsd: 0 }; return }
    while (!signal.aborted) await sleep(1)
    yield { type: 'end', reason: 'aborted', costUsd: 0 }
  }, { cost: 0.1 })
  await w.pass(1000, 500)
  for (let i = 0; i < 100 && w.wake().status === 'running'; i++) await sleep(10)
  close(w.wake().costUsd, 0.2)
  on = false
  await w.pass(6 * MINUTE, 30_000)
  for (let i = 0; i < 100 && w.spent() < 0.4; i++) await sleep(10)
  writeFileSync(join(w.dir, 'control', 'pause'), '')
  await w.step(1000)
  for (let i = 0; i < 100 && w.wake().status === 'running'; i++) await sleep(10)
  assert.equal(w.wake().status, 'interrupted')
  close(w.wake().costUsd, 0.2)
  assert.equal(w.entries('cost-unknown').length, 0)
})

test('a new wake hears nothing of an end because of what the wake before it cost', async (t) => {
  let went = 0
  const w = await paidLife(t, async function* (req, w, signal) {
    if (w.requests.length === 1) {
      yield* turn(w)
      w.rest(req.wakeId, 5, 'n')
      yield { type: 'end', reason: 'done', costUsd: 0 }
      return
    }
    // it thinks for a while before its first call is made
    yield { type: 'thinking', text: 'hm' }
    const until = w.clock.now() + 60_000
    while (w.clock.now() < until && !signal.aborted) await sleep(1)
    went = w.clock.now()
    while (!signal.aborted) await sleep(1)
    yield { type: 'end', reason: 'aborted', costUsd: 0 }
  }, { cost: 0.6, bill: 0.6 })
  await w.step(1000)
  for (let i = 0; i < 100 && w.wake().status === 'running'; i++) await sleep(10)
  close(w.spent(), 0.6)
  // three more of that size do not fit into the $1.40 that are left
  assert.equal((await w.till.get('/v1/left')).json.ending, true)
  await w.pass(7 * MINUTE, 1000)
  assert.equal(w.requests.length, 2)
  assert.ok(went > 0)
  assert.deepEqual(w.entries('wake-ending'), [])
})

test('energy is the smaller of the day and the week', async (t) => {
  for (const [limit, level] of [[{ day: 2, week: 10 }, 50], [{ day: 2, week: 2.5 }, 50], [{ day: 10, week: 10 }, 90]] as const) {
    const till = await tillWorld(t, [{ text: 'Hi', usage: { prompt_tokens: 1000, completion_tokens: 100, total_tokens: 1100, cost: 1 } }], { money: limit })
    await till.call()
    const p = purse(`http://127.0.0.1:${till.relay.port}/v1`, till.token, { now: till.now })
    const energy = (money: Left | null) => energyLevel({ usage: null, ownWeek: 0, ownFive: 0, window: { endsAt: 0 }, ownRunMs: 0, now: till.now(), money }, loadConfig('/nonexistent', {}))
    assert.equal(energy(await p.ask()), level)
    // a share of the week can be less than what is left of the day
    const q = purse(`http://127.0.0.1:${till.relay.port}/v1`, till.give(2, { kind: 'money', day: null, week: 1.25 }), { now: till.now })
    assert.equal(energy(await q.ask()), 20)
  }
})

test('the last wake is as long for the engine as for the relay', () => {
  assert.equal(LAST_WAKE_MS, relay.LAST_WAKE_MS)
})

test('real: the other program asks for no longer answer than is paid for, and a refusal is a limit', { skip: process.env.PI_BIN && existsSync(process.env.PI_BIN) ? false : 'needs the real program: set PI_BIN to pi 1.11.0' }, async (t) => {
  const till = await tillWorld(t, [{ text: 'Hi', usage: { prompt_tokens: 1000, completion_tokens: 100, total_tokens: 1100, cost: 1.99 } }])
  const url = `http://127.0.0.1:${till.relay.port}/v1`
  const adapter = piAdapter({ bin: process.env.PI_BIN!, url, token: till.token, contextWindow: () => 64_000, mcpServers: () => ({}), wakeEndFile: '/nonexistent/wake-end.json', env: { PATH: process.env.PATH, HOME: tmpdir() } })
  const once = async () => { let end: ModelEvent | null = null; for await (const e of adapter.run({ kind: 'sleep', wakeId: 1, model: 'z/plain', system: 's', prompt: 'p', cwd: tmpdir() }, new AbortController().signal)) end = e; return end as Extract<ModelEvent, { type: 'end' }> }
  assert.equal((await once()).reason, 'done')
  assert.equal(till.calls()[0]!.body.max_tokens, 16_000)
  const no = await once()
  assert.equal(no.reason, 'limit', no.detail)
  assert.match(no.detail!, /^402.*The money for today is used up/)
  assert.equal(till.calls().length, 1)
})
