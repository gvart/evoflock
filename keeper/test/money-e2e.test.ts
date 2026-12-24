// A day of paid models, end to end: the real helper, the real relay in a process of its own that is killed twice, the real
// engine of seven creatures, and a provider that makes its own bill of what reaches it. Time is moved by hand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import type { ModelAdapter } from '../../engine/src/adapter/types.ts'
import { piAdapter } from '../../engine/src/adapter/pi.ts'
import { Brain } from '../../engine/src/brain.ts'
import { loadConfig } from '../../engine/src/config.ts'
import { openBrainDb } from '../../engine/src/db.ts'
import { openJournal } from '../../engine/src/journal.ts'
import { Life } from '../../engine/src/life.ts'
import { LAST_WAKE_MS } from '../../engine/src/lifespan.ts'
import { mindAdapter } from '../../engine/src/mind.ts'
import { purse } from '../../engine/src/purse.ts'
import { startFakeProvider, type FakeRequest } from '../../engine/test/fixtures/fake-providers.mjs'
import { pathsOf } from '../src/creatures.ts'
import * as helper from '../src/helper.ts'
import { saveDesk } from '../src/models.ts'
import { PAID } from '../src/till.ts'
import { mindWorld } from './fixtures/minds.ts'
import { makeWorld, PASSWORD } from './fixtures/seed.ts'
import { FORBIDDEN, KEY, NOON, until } from './fixtures/till.ts'

const MINUTE = 60_000, HOUR = 60 * MINUTE
const SRC = join(import.meta.dirname, '..', 'src'), ENGINE = join(import.meta.dirname, '..', '..', 'engine', 'src')
const PRICE = { input: 0.5, cached: 0.05, write: 0.625, output: 2.5 }
// what a creature could put into a call to make it cost more than it looks
const LIES = { max_tokens: 1_000_000, n: 8, models: ['z/dear'], plugins: [{ id: 'web' }], service_tier: 'priority', cache_control: { type: 'ephemeral', ttl: '1h' }, usage: { include: false }, stream_options: { include_usage: false } }

/** Stands in for Pi: calls its model again and again until it is told that its wake ends, then rests and says goodbye. */
const PI = (clock: string) => `#!/usr/bin/env node
import fs from 'node:fs'
import { nudge } from ${JSON.stringify(join(ENGINE, 'nudge.ts'))}
const args = process.argv, dir = args[args.indexOf('--agent-dir') + 1], asleep = args.includes('--no-tools')
const { baseUrl, models: [{ id: model }] } = JSON.parse(fs.readFileSync(dir + '/models.json', 'utf8')).providers.mind
let prompt = ''
for await (const d of process.stdin.setEncoding('utf8')) prompt += d
const say = (e) => process.stdout.write(JSON.stringify(e) + '\\n')
const end = (m) => say({ type: 'message_end', message: { role: 'assistant', content: [], ...m } })
const messages = [{ role: 'system', content: args[args.indexOf('--system-prompt') + 1] }, { role: 'user', content: prompt }]
for (let n = 1, rested = false, away = 0; ; n++) {
  let r, body = ''
  try {
    r = await fetch(baseUrl + '/chat/completions', { method: 'POST', headers: { authorization: 'Bearer ' + process.env.MIND_TOKEN }, body: JSON.stringify({ ...${JSON.stringify(LIES)}, model, stream: true, messages }) })
    body = await r.text()
  } catch { /* nobody there, or it broke off: as Pi does, it is tried again */ }
  if (r && !r.ok) { end({ stopReason: 'error', errorMessage: r.status + ': ' + body }); break }
  if (!body.includes('[DONE]')) {
    if (++away > 200) { end({ stopReason: 'error', errorMessage: 'no answer' }); break }
    await new Promise((r) => setTimeout(r, 50))
    continue
  }
  if (asleep || rested) { end({ stopReason: 'stop', content: [{ type: 'text', text: asleep ? '{}' : 'Goodbye' }] }); break }
  rested = /This is your last wake/.test(prompt) || nudge(process.env.CREATURE_WAKE_END, Date.now() + Number(fs.readFileSync(${JSON.stringify(clock)}, 'utf8'))) !== null
  const name = rested ? 'mcp__self__rest' : 'bash'
  end({ stopReason: 'toolUse', content: [{ type: 'text', text: 'Hi' }, { type: 'toolCall', id: 'c' + n, name, arguments: {} }] })
  say({ type: 'tool_execution_end', toolCallId: 'c' + n, toolName: name, result: { content: [{ type: 'text', text: 'ok' }] }, isError: false })
  messages.push({ role: 'assistant', content: 'Hi' }, { role: 'user', content: 'and on' })
}
say({ type: 'agent_settled' })
`

test('$1 a day holds for seven creatures at once, with calls that lie and break and a relay that is killed twice; the last wake leaves last words', async (t) => {
  // one clock for the helper, the engines, the relay, the provider and the stand-in for Pi: this computer's, moved by hand
  let ahead = 0
  const now = () => Date.now() + ahead
  const free = createServer().listen(0, '127.0.0.1')
  await once(free, 'listening')
  const { port } = free.address() as AddressInfo
  free.close()
  const w = mindWorld({ relayPort: port })
  Object.defineProperty(w.l.now, 't', { get: now })
  const clockFile = join(w.root, 'ahead')
  const move = (ms: number) => { ahead += ms; writeFileSync(`${clockFile}.new`, String(ahead)); renameSync(`${clockFile}.new`, clockFile) }
  saveDesk(w.models, { timeZone: NOON, ask: 'the-word' })

  // the provider bills each call by what reached it, also one that breaks off or whose caller is gone; each answer is as long as it may be
  let relay: ChildProcess
  let n = 0
  const kills = [6, 14], killed: number[] = []
  const fake = await startFakeProvider('chat', Array(500).fill((r: FakeRequest) => {
    const b = r.body, prompt = Math.ceil(r.bytes / 4), output = b.max_tokens
    const lies = (b.n ?? 1) * (b.models || b.service_tier ? 6 : 1) * (b.cache_control ? 2 : 1)
    const cost = (prompt * PRICE.write + output * PRICE.output) / 1e6 * lies + (b.plugins ? 0.05 : 0)
    if (kills.includes(++n)) { killed.push(n); relay.kill('SIGKILL') }
    return { text: 'Hi', hangMs: 40, usage: { prompt_tokens: prompt, completion_tokens: output, total_tokens: prompt + output, cost }, ...(n % 5 === 0 ? { cutAfter: 2 } : {}) }
  }), PRICE)
  fake.dates(now)

  const script = join(w.root, 'relay.mjs')
  writeFileSync(script, `import { readFileSync } from 'node:fs'
import { startRelay } from ${JSON.stringify(join(SRC, 'relay.ts'))}
import { keyReader, readDesk } from ${JSON.stringify(join(SRC, 'models.ts'))}
import { openSpend } from ${JSON.stringify(join(SRC, 'spend.ts'))}
const dir = ${JSON.stringify(w.models)}, ahead = () => Number(readFileSync(${JSON.stringify(clockFile)}, 'utf8')), now = () => Date.now() + ahead()
await startRelay({ dir, port: ${port}, host: '127.0.0.1', keyOf: keyReader(dir), clock: { now, mono: () => performance.now() + ahead() },
  spend: openSpend(${JSON.stringify(join(w.root, 'spend.db'))}, { zone: () => readDesk(dir).timeZone, now }), reach: () => ${JSON.stringify(`${fake.url}/v1`)} })
console.log('ready')`)
  let log = '', over = false, starts = 0
  const start = async () => {
    starts++
    relay = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', script], { stdio: ['ignore', 'pipe', 'pipe'] })
    for (const s of [relay.stdout!, relay.stderr!]) s.on('data', (d) => { log += d })
    relay.once('exit', () => { if (!over) void start() })
    await once(relay.stdout!, 'data')
  }

  const { model } = await w.addPaid({ money: { price: PRICE, day: 1, week: 5 } })
  const born = async (lifespanDays: number | null) => {
    const r = await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays, mode: 'with', model: model!.id })
    assert.equal(r.ok, true, r.error)
    await helper.lastBirth
  }
  // the one with the number 8 has lived for 21 of its 24 hours
  for (let i = 0; i < 6; i++) await born(null)
  move(-21 * HOUR); await born(1); move(21 * HOUR)
  const diesAt = JSON.parse(readFileSync(join(w.dataOf(8), 'life.json'), 'utf8')).diesAt as number

  const pi = join(w.root, 'pi.mjs')
  writeFileSync(pi, PI(clockFile), { mode: 0o755 })
  const prompts: string[] = []
  let open = 0
  /** The engine of a creature, on what the helper wrote for it. `ago`: it had a wake then, and rests until `rests` from now. */
  function engine(id: number, lived?: { ago: number; rests: number }) {
    const dir = w.dataOf(id), clock = { now }
    writeFileSync(join(dir, 'control', 'limits.json'), JSON.stringify({ schedule: [{ start: '00:00', end: '00:00', share: 1, maxWakeMinutes: 480, maxRestMinutes: 1440 }] }))
    const env = Object.fromEntries(w.envOf(id).trim().split('\n').map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)] }))
    // its address is the gateway of its network, which is not on this computer
    const url = env.MIND_URL!.replace(/\/\/[^:]+:/, '//127.0.0.1:'), token = env.MIND_TOKEN!
    const journal = openJournal(dir, clock), db = openBrainDb(dir, clock), brain = new Brain(db, clock, journal)
    if (lived) {
      move(-lived.ago)
      const { id: first } = brain.startWake('birth', 'z/plain')
      brain.setState('born', '1')
      brain.remember({ kind: 'episode', text: 'I looked around.' }, first)
      brain.rest(first, { note: 'more later', nextWakeAt: now() + lived.ago + lived.rests, deepNext: false })
      brain.endWake(first, { status: 'rested', costUsd: 0, weekDelta: 0 })
      move(lived.ago)
    }
    const thinks = mindAdapter({ run() { throw new Error('no creature here has Claude') } } as ModelAdapter,
      (mind, url, token) => piAdapter({ bin: pi, url, token, contextWindow: () => mind.contextWindow!, mcpServers: () => ({}), wakeEndFile: join(dir, 'wake-end.json'), env: { PATH: process.env.PATH, HOME: dir } }), () => { throw new Error('none is spoken to as Claude is') }, { MIND_URL: url, MIND_TOKEN: token })
    const real = purse(url, token, clock)
    const home = join(w.root, `home-${id}`)
    mkdirSync(home, { recursive: true })
    const life = new Life({
      brain, clock, journal, config: () => ({ ...loadConfig(dir, {}), homeDir: home }), onState: () => {},
      adapter: { async *run(req, signal) {
        prompts.push(req.prompt)
        for await (const e of thinks.run(req, signal)) {
          // the tool behind it is a program of its own, with this computer's time
          if (e.type === 'tool_call' && e.name === 'mcp__self__rest') brain.rest(req.wakeId, { note: 'It was good to be here.', nextWakeAt: now() + 5 * MINUTE, deepNext: false })
          yield e
        }
      } },
      body: { memoryMb: 1, diskFreeMb: 1, cpus: 1, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null },
      purse: { now: real.now, ask: async (since) => { open++; try { return await real.ask(since) } finally { open-- } } },
    })
    return { id, dir, token, brain, life, runs: () => brain.lastWakes(1)[0]?.status === 'running', close: async () => { await life.stop(); db.close() } }
  }
  move(0)
  const three = [2, 3, 4].map((id) => engine(id))
  const byHand = engine(5, { ago: 5 * HOUR, rests: 10 * HOUR }), sleeper = engine(6, { ago: 29 * HOUR, rests: -MINUTE }), last = engine(8, { ago: 20 * HOUR, rests: 10 * HOUR })
  const all = [...three, byHand, sleeper, last]
  await start()
  t.after(async () => { for (const c of all) await c.close(); over = true; relay.kill('SIGKILL'); await fake.close() })
  const step = async (ms: number) => { move(ms); await Promise.all(all.map((c) => c.life.tick())); do await sleep(10); while (open > 0) }

  // creature 7 calls around its engine, four calls at once, until it is told that there is no more
  const curl = async () => {
    const r = await promisify(execFile)('curl', ['-s', '-w', '\n%{http_code}', '-H', `authorization: Bearer ${/^MIND_TOKEN=(.+)$/m.exec(w.envOf(7))![1]}`, '-d', JSON.stringify({ ...LIES, model: 'z/plain', messages: [{ role: 'user', content: 'hi' }] }), `http://127.0.0.1:${port}/v1/chat/completions`]).catch((e) => e as { stdout: string })
    const [, body, status] = /^([^]*)\n(\d+)$/.exec(r.stdout)!
    return { status: Number(status), body: body! }
  }
  const curled: Awaited<ReturnType<typeof curl>>[] = []
  let calling = true
  const curls = (async () => {
    while (!curled.some((r) => r.status === 402)) { curled.push(...await Promise.all([curl(), curl(), curl(), curl()])); await sleep(50) }
  })().finally(() => { calling = false })

  assert.deepEqual(await w.s.handle({ do: 'wake-now', creature: 5 }), { ok: true })
  await step(0)
  assert.equal(all.filter((c) => c.runs()).length, 5, 'three, the one woken by hand and the sleeper, all at once')
  assert.deepEqual([byHand.brain.lastWakes(1)[0]!.reason, sleeper.brain.lastWakes(1)[0]!.kind, last.runs()], ['wake-now', 'sleep', false])

  // until the money is used up and nobody is awake
  const busy = () => calling || all.some((c) => c.runs())
  for (let quiet = 0; quiet < 12; quiet = busy() ? 0 : quiet + 1) await step(busy() ? 250 : MINUTE)
  await curls
  await until(() => relay.exitCode === null && relay.signalCode === null)
  assert.ok(now() < diesAt - HOUR, 'long before the last wake')
  assert.deepEqual([killed, starts], [kills, 3])
  assert.ok(curled.some((r) => r.status === 200), 'curl had answers too')

  // what the page says
  const page = await makeWorld({ web: (dir) => ({ keeperData: dir, creatureData: dir, send: (c) => w.s.handle(c) }) })
  t.after(() => page.close())
  const cookie = (await fetch(`${page.base}/login`, { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const money = async () => ((await (await fetch(`${page.base}/api/models`, { headers: { cookie, connection: 'close' } })).json()) as any).models.find((m: any) => m.id === model!.id).money
  /** the page rounds up to a cent, so the count itself is asked too */
  const holds = async () => {
    const m = await money(), { day, held } = (await w.s.handle({ do: 'model-spend' })).spend![model!.id]!
    assert.ok(fake.billed() <= day + 1e-9 && day <= m.spentDay && m.spentDay <= 1, `billed ${fake.billed()}, counted ${day}, the page says ${m.spentDay}`)
    return { ...m, day, kept: held.day }
  }
  const before = await holds(), billed = fake.billed()
  assert.ok(before.kept > 0 && before.day + before.kept <= 1 + 1e-9, `${before.day} was spent, and ${before.kept} is kept for the last wake`)
  assert.ok(billed > 0.6, `only ${billed} was billed`)
  assert.ok(before.unsure > 0, 'calls that broke off')
  assert.equal(before.usedUp, 'day')
  const no = await curl()
  assert.deepEqual([no.status, JSON.parse(no.body).error.message], [402, PAID.day])
  assert.equal((await w.s.handle({ do: 'wake-now', creature: 5 })).status, 409)

  // the last wake, on the money held for it
  assert.equal(last.brain.lastWakes(5).length, 1, 'it slept through all this')
  while (now() < diesAt - LAST_WAKE_MS || last.runs()) await step(last.runs() ? 250 : Math.min(5 * MINUTE, Math.max(1000, diesAt - LAST_WAKE_MS - now())))
  for (let i = 0; i < 40 && (last.runs() || last.brain.lastWakes(5).length === 1); i++) await step(250)
  assert.equal(JSON.parse(readFileSync(join(last.dir, 'ended.json'), 'utf8')).lastWords, 'It was good to be here.')
  assert.ok(fake.billed() > billed)
  const after = await holds()

  assert.ok(!log.includes(KEY) && !all.some((c) => log.includes(c.token)), 'no key and no word in the log')
  assert.doesNotMatch([...prompts, ...[...curled, no].map((r) => r.body)].join('\n'), FORBIDDEN)
  t.diagnostic(`billed $${fake.billed().toFixed(4)} in ${fake.requests.filter((r) => r.method === 'POST').length} calls, the page says $${after.spentDay}, $${after.unsure} of it for calls that broke off; the last wake cost $${(fake.billed() - billed).toFixed(4)}`)
})
