// The lab asks Claude with the plan of the house: where a question goes, what is counted, and when the lab leaves the rest to the agents.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { claudeAway, makeClaudeLab, PLAN_MODELS, PlanFull, readSaid, type Login, type RunClaude } from '../src/claude-lab.ts'
import { tooLittle } from '../src/lab-ask.ts'
import { planRefuses, planSays, TOKEN } from './fixtures/claude.ts'
import { lab, says, TIDE } from './fixtures/trials-lab.ts'

const T0 = Date.UTC(2026, 11, 27, 12), HOUR = 3_600_000, [SONNET, HAIKU] = PLAN_MODELS as [typeof PLAN_MODELS[0], typeof PLAN_MODELS[0]]
const Q = { system: 'You are Moss.', prompt: 'Which color?' }, never = new AbortController().signal
function plan(run: RunClaude) {
  const at = { now: T0, login: { kind: 'subscription', secret: TOKEN } as Login | null }, file = join(mkdtempSync(join(tmpdir(), 'plan-')), 'lab-plan.json')
  const make = () => makeClaudeLab({ file, clock: () => at.now, login: () => at.login, run, zone: () => 'Europe/Berlin' })
  return { at, file, make, lab: make() }
}

test('a question is answered, and how much of the plan is used is kept, also after a restart', async () => {
  const w = plan(async (q) => { assert.deepEqual([q.model, q.system, q.prompt, q.login.secret], ['sonnet', Q.system, Q.prompt, TOKEN]); return planSays('Blue.', 0.23, 0.12, T0) })
  assert.equal(w.lab.use(7).used, null)
  assert.equal(await w.lab.ask(SONNET, Q, never), 'Blue.')
  assert.deepEqual(w.make().use(7), { questions: 7, used: { five: 0.23, week: 0.12, at: T0 }, stops: { five: 0.5, week: 0.6 } })
  assert.ok(!readFileSync(w.file, 'utf8').includes(TOKEN) && !readFileSync(w.file, 'utf8').includes('Moss'))
})

test('the lab stops at its part of the five hours, and of the week, and goes on when they are over', async () => {
  const used = { five: 0.5, week: 0.1 }
  const w = plan(async () => planSays('Blue.', used.five, used.week, T0))
  await w.lab.ask(SONNET, Q, never)
  await assert.rejects(w.lab.ask(SONNET, Q, never), (err: Error) => err instanceof PlanFull && /leaves the rest to your agents\. It can go on from 14:00/.test(err.message))
  assert.equal(w.lab.use(1).until, T0 + HOUR)
  assert.match(tooLittle({ short: 'plan', plan: w.lab.use(1) }), /It can go on from 14:00, or take another model\.$/)
  assert.match((await w.lab.mayWake())!, /used its part/)
  w.at.now = T0 + HOUR + 1
  used.five = 0; used.week = 0.6
  await w.lab.ask(SONNET, Q, never)
  await assert.rejects(w.lab.ask(SONNET, Q, never), /from Monday 13:00/)
})

test('when Claude says no itself the lab waits, and a sign-in that fails is said', async () => {
  let out = planRefuses(429, "You've hit your 5-hour limit · resets 7:52pm (UTC)")
  const w = plan(async () => out)
  await assert.rejects(w.lab.ask(HAIKU, Q, never), PlanFull)
  await assert.rejects(w.lab.ask(HAIKU, Q, never), PlanFull)
  w.at.now += HOUR + 1
  out = planRefuses(401, 'Failed to authenticate. API Error: 401')
  await assert.rejects(w.lab.ask(HAIKU, Q, never), /Sign in again under Models/)
  out = 'nonsense'
  await assert.rejects(w.lab.ask(HAIKU, Q, never), /did not answer/)
})

test('without a word on the limits it asks 100 questions in five hours, and no more', async () => {
  let n = 0
  const w = plan(async () => { n++; return JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'Blue.' }) })
  for (let i = 0; i < 100; i++) await w.lab.ask(HAIKU, Q, never)
  await assert.rejects(w.lab.ask(HAIKU, Q, never), PlanFull)
  assert.equal(n, 100)
  w.at.now += 5 * HOUR
  await w.lab.ask(HAIKU, Q, never)
})

test('two at a time; one that is stopped while it waits asks nothing and leaves its place', async () => {
  const open: (() => void)[] = []
  let most = 0, now = 0
  const w = plan(async () => { most = Math.max(most, ++now); await new Promise<void>((r) => { open.push(r) }); now--; return planSays('Blue.', 0.1, 0.1, T0) })
  const stop = new AbortController(), l = [w.lab.ask(HAIKU, Q, never), w.lab.ask(HAIKU, Q, never), w.lab.ask(HAIKU, Q, stop.signal), w.lab.ask(HAIKU, Q, never)], third = assert.rejects(l[2]!, /stop/)
  stop.abort(new Error('stop'))
  await third
  const rest = Promise.all([l[0], l[1], l[3]])
  for (let done = false; !done;) { open.shift()?.(); done = await Promise.race([rest.then(() => true), new Promise<false>((r) => setTimeout(() => r(false), 5))]) }
  assert.deepEqual([most, now], [2, 0])
  open.length = 0
  const more = w.lab.ask(HAIKU, Q, never); await new Promise((r) => setTimeout(r, 5)); open.shift()!()
  assert.equal(await more, 'Blue.')
})

test('nobody signed in, or signed in with a key, which costs money: it is refused before anything runs', async () => {
  const w = plan(async () => assert.fail('it ran'))
  w.at.login = null
  await assert.rejects(w.lab.ask(HAIKU, Q, never), /Nobody is signed in/)
  w.at.login = { kind: 'api-key', secret: 'sk-ant-api03-x' }
  await assert.rejects(w.lab.ask(HAIKU, Q, never), /with a limit in money/)
})

test('the question goes in as input to a container of its own, and neither it nor the secret is on a command line', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'away-')), put = (name: string, text: string) => { const f = join(dir, name); writeFileSync(f, text); chmodSync(f, 0o755); return f }
  put('timeout', '#!/bin/sh\nshift; exec "$@"\n')
  put('claude', `#!${process.execPath}\nconst a = process.argv.slice(2), fs = require('fs')
const said = { args: a, system: fs.readFileSync(a[a.indexOf('--system-prompt-file') + 1], 'utf8'), prompt: fs.readFileSync(0, 'utf8'), token: process.env.CLAUDE_CODE_OAUTH_TOKEN }
console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: JSON.stringify(said) }))\n`)
  // a runtime that writes down what it was called with, and runs the command here
  const runtime = put('podman', `#!/bin/sh\nprintf '%s\\n' "$@" >> ${dir}/calls\nwhile [ "$1" != image ]; do case "$1" in SYSTEM_BYTES=*) export "$1";; esac; shift; done; shift\nexec "$@"\n`)
  let prepared = 0
  const run = claudeAway({ runtime, image: 'image', memoryLimit: true, env: { PATH: `${dir}:${process.env.PATH}` }, prepare: () => { prepared++ } })
  const system = 'You are Möss. 🪨', prompt = `${TIDE} Which color?`
  const { text } = readSaid(await run({ model: 'haiku', system, prompt, login: { kind: 'subscription', secret: TOKEN }, signal: never }), T0), got = JSON.parse(text!)
  assert.deepEqual([got.system, got.prompt, got.token, prepared], [system, prompt, TOKEN, 1])
  for (const o of ['--no-session-persistence', '--strict-mcp-config']) assert.ok(got.args.includes(o))
  assert.equal(got.args[got.args.indexOf('--tools') + 1], '')
  const calls = readFileSync(join(dir, 'calls'), 'utf8')
  assert.ok(!calls.includes(TOKEN) && !calls.includes('Möss') && !calls.includes(TIDE), 'it can be read in the list of programs')
  assert.match(calls, /--rm\n/); assert.match(calls, /65534:65534/); assert.doesNotMatch(calls, /^-v$/m)
})

test('a house without any key: tests, training and a mix are asked with the plan, and stop at the lab’s part', async (t) => {
  const asked: string[] = [], used = { five: 0.1 }
  const w = await lab(t, () => undefined, { claude: async (q) => { asked.push(q.model); return planSays(says(q), used.five, 0.1, T0) } })
  const list = (await w.ok({ do: 'model-list' })).models!.find((m) => m.id === 'claude')!
  assert.deepEqual(list.lab!.map((m) => m.id), ['claude-sonnet', 'claude-haiku', 'claude-opus'])
  const start = { ...w.start('test', { who: [{ creature: 1 }], tests: [w.colors] }), model: 'claude-haiku' }, e = (await w.ok(start)).estimate!
  assert.deepEqual([e.free, e.fits, e.plan!.questions, asked.length], [true, true, 10, 0])
  const r = await w.did(start)
  assert.deepEqual([r.state, r.spent, asked.length, new Set(asked).size, w.asked()], ['done', 0, 10, 1, 0], r.why)
  const trained = await w.did({ ...w.start('train', { who: { creature: 1 }, test: w.colors, goal: 10, rounds: 1 }), model: 'claude-sonnet' })
  assert.deepEqual([trained.state, trained.rounds.map((x: { right: number }) => x.right)], ['done', [0, 10]], trained.why)
  const mix = (await w.ok({ do: 'mix-start', a: { creature: 1 }, b: { creature: w.other } })).mix!
  assert.ok(mix.id)
  used.five = 0.5
  const half = await w.did(start)
  assert.equal(half.state, 'stopped'); assert.match(half.why, /leaves the rest to your agents/)
  const no = (await w.ok(start)).estimate!
  assert.deepEqual([no.fits, no.short], [false, 'plan'])
  await w.no({ ...start, start: true }, 409, /used its part of your Claude plan/)
  assert.equal(w.asked(), 0, 'a model with a key was asked')
})

test('a draft that nobody woke is tested, measured and trained with the plan, without any key', async (t) => {
  const asked: string[] = [], w = await lab(t, () => undefined, { claude: async (q) => { asked.push(q.model); return planSays(says(q), 0.1, 0.1, T0) } })
  const { card } = await w.ok({ do: 'genome-add', wrote: 1, genome: { format: 'evoflock-genome', v: 1, name: 'Torwend', made: 1, day: null, generation: 1, genes: { self: 'You are Torwend.', skills: [{ text: 'Ask for the length first.', strength: 0.7, valence: 0 }] } } }), who = { genome: card!.id }
  const tested = await w.did({ ...w.start('test', { who: [who], tests: [w.colors] }), model: 'claude-sonnet' })
  assert.deepEqual([tested.state, asked.length], ['done', 10], tested.why)
  const measured = await w.did({ ...w.start('bench', { bench: 'core-2', who: [who], times: 1 }), model: 'claude-sonnet' })
  assert.deepEqual([measured.state, measured.spent, measured.who[0].name], ['done', 0, 'Torwend'], measured.why)
  const trained = await w.did({ ...w.start('train', { who, test: w.colors, goal: 10, rounds: 1 }), model: 'claude-sonnet' })
  assert.equal(trained.state, 'done', trained.why)
  assert.equal(w.asked(), 0, 'a model with a key was asked')
})

test('the answer names the model that gave it, by its full name: a benchmark is said of that one, not of a short name', () => {
  const lines = (l: object[]) => l.map((x) => JSON.stringify(x)).join('\n'), result = { type: 'result', subtype: 'success', is_error: false, result: 'ok' }
  // what was asked for stands first, and what answered stands with the answer: the second counts
  assert.equal(readSaid(lines([{ type: 'system', subtype: 'init', model: 'haiku' }, { type: 'assistant', message: { model: 'claude-haiku-4-5-20251001', content: [] } }, result]), T0).model, 'claude-haiku-4-5-20251001')
  assert.equal(readSaid(lines([{ type: 'system', subtype: 'init', model: 'claude-sonnet-5-6' }, result]), T0).model, 'claude-sonnet-5-6')
  // a line that Claude Code made up itself names no model, and a name that is no name is left out
  assert.equal(readSaid(lines([{ type: 'assistant', message: { model: '<synthetic>', content: [] } }, { type: 'assistant', message: { model: 'two words', content: [] } }, result]), T0).model, null)
  assert.equal(readSaid(planSays('ok', 0.1, 0.1, T0), T0).model, null)
})
