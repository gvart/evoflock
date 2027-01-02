// Finished jobs in the lab: what they show of somebody goes along when a practice or a plan begins, and they can be made into a test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chat, type Life } from '../src/chat.ts'
import type { Step } from '../src/steps.ts'
import { parseTest } from '../src/trial-marks.ts'
import { jobRoutes } from '../src/web-jobs.ts'
import { trialPages } from '../src/web-trials.ts'

const T0 = Date.UTC(2026, 11, 24, 9)
function world(steps: (from: number) => Partial<Step>[] = () => []) {
  const dir = mkdtempSync(join(tmpdir(), 'trial-jobs-')), now = { t: T0 }, names = new Map([[1, 'Alba'], [2, 'Moss']])
  const people = { ids: () => [1, 2], name: (id: number) => names.get(id) ?? null, life: (id: number) => ({ id: 1, bornAt: T0, alone: false, ...(id === 9 ? { copy: true as const } : {}) }) }
  const chat = new Chat(join(dir, 'chat.db'), () => now.t, people)
  const jobs = jobRoutes({ jobsDb: join(dir, 'jobs.db'), now: () => now.t, people, chat: () => chat, zone: () => 'UTC', how: () => ({ state: 'asleep' }) as never, knows: () => [], tests: async () => new Map(), afar: async () => [], did: (_id, from) => ({ steps: steps(from) as Step[], wakes: [1] }), json: () => {}, readBody: async () => ({}), log: () => {} })
  const sent: any[] = [], reply = { now: { ok: true } as any }
  const pages = trialPages({ ask: async (c) => { sent.push(c); return reply.now }, json: (_r, status, body) => { out = { status, body } }, readBody: async (r) => (r as any).body, log: () => {}, file: () => {}, jobs })
  let out: { status: number; body: any } = { status: 0, body: null }
  const call = async (method: string, path: string, body?: unknown) => { out = { status: 0, body: null }; assert.equal(await pages.route({ method, body } as never, {} as never, `/api/trials${path}`, new URLSearchParams()), true); return out }
  // a second pair of hands on the same file, as the board service has
  const raw = async () => new (await import('../src/jobs.ts')).Jobs(join(dir, 'jobs.db'), () => now.t, people, () => chat)
  const me = (id: number): Life => ({ creature: id, life: 1 })
  const file = (name: string, bytes: string | Buffer) => { const id = chat.newFileId(); writeFileSync(chat.fileAt(id), bytes); return chat.keep(id, null, name, bytes.length).id }
  return { ...{ call, raw, me, file, sent, reply, now, chat, jobs } }
}

test('jobs that were good, changed or not done are counted, and given to the trainer and the planner; the browser cannot make them up', async () => {
  const w = world(), jobs = await w.raw()
  for (const id of [1, 2]) w.chat.knows(w.me(id), 'jobs')
  const give = (text: string, who = 1, files: string[] = []) => { const j = jobs.give({ text, who, files, namesOk: true }); w.now.t += 1000; return j.id }, act = (what: string, x: object) => jobs.act(w.me(1), { do: what, ...x }, null)
  const a = give('Write an offer'); act('take', {}); act('hand_in', { text: 'Dear all' }); jobs.again(a, { text: 'Shorter,\nplease' }); act('take', {}); act('hand_in', { text: 'Dear' }); jobs.good(a)
  const b = give('Count the chairs'); act('take', {}); act('hand_in', { text: '9' }); jobs.good(b)
  give('Book a table'); act('take', {}); act('cannot', { text: 'I have no phone and a secret' })
  give('Still open', 2)
  const mine = { good: 2, once: 1, changed: ['Shorter, please'], cannot: ['Book a table'] }, none = { good: 0, once: 0, changed: [], cannot: [] }
  assert.deepEqual(w.jobs.proofs(), { 1: mine, 2: none })
  await w.call('POST', '', { kind: 'plan', goal: 'x', jobs: { 1: { good: 99, once: 99 } } })
  await w.call('POST', '', { kind: 'train', who: { creature: 1 }, test: 'kind-1' })
  await w.call('POST', '', { kind: 'test', who: [{ creature: 1 }] })
  assert.deepEqual(w.sent.map((c) => c.jobs), [{ 1: mine, 2: none }, { 1: mine, 2: none }, undefined])
  w.reply.now = { ok: true, trial: { progress: [{ creature: 1, tests: [] }, { creature: 7, tests: [] }] } }
  assert.deepEqual((await w.call('GET', '/progress')).body.progress, [{ creature: 1, tests: [], jobs: mine }, { creature: 7, tests: [] }])
  jobs.close()
})

test('finished jobs with files become a test; what needed the internet or another kind of file is said, and refused', async () => {
  let net = false
  const w = world(() => (net ? [{ act: 'searched', exact: 'chairs' }] : [])), jobs = await w.raw()
  w.chat.knows(w.me(1), 'jobs')
  const did = (text: string, files: string[] = [], change?: string) => {
    const { id } = jobs.give({ text, who: 1, files, namesOk: true }), act = (what: string, x: object = {}) => jobs.act(w.me(1), { do: what, ...x }, null)
    act('take'); act('hand_in', { text: 'It is done.' })
    if (change) { jobs.again(id, { text: change }); act('take'); act('hand_in', { text: 'Now it is.' }) }
    jobs.good(id); w.now.t += 1000
    return id
  }
  const ids = [did('Add up the bills', [w.file('../bills.csv', 'a,1\nb,2\n')], 'With the total first'), did('Write a poem'), did('Sort the names')], picture = did('What is on it?', [w.file('cat.png', Buffer.from([0x89, 0x50, 0, 0xff]))])
  const list = (await w.call('GET', '/jobs')).body.jobs
  assert.deepEqual(list.map((x: any) => [x.job, x.changes, x.not]), [[picture, 0, 'files'], [ids[2], 0, undefined], [ids[1], 0, undefined], [ids[0], 1, undefined]])
  // one that began by itself has a stranger's words with it, and is no use without them
  const begun = jobs.give({ text: 'Answer this', who: 1, files: [] }, null, { start: 1, title: 'A letter', text: 'Hello', link: null } as never).id
  for (const [what, x] of [['take', {}], ['hand_in', { text: 'Hi' }]] as const) jobs.act(w.me(1), { do: what, ...x }, null)
  jobs.good(begun)
  assert.equal((await w.call('GET', '/jobs')).body.jobs.length, 4)
  net = true
  assert.equal((await w.call('GET', '/jobs')).body.jobs[1].not, 'internet')
  for (const [body, status, say] of [[{ jobs: ids.slice(0, 2) }, 400, /3 to 20/], [{ jobs: [...ids.slice(0, 2), 99] }, 409, /not a job that you were content with/], [{ jobs: [...ids, picture] }, 409, /no text/]] as const) { const r = await w.call('POST', '/tests', body); assert.deepEqual([r.status, say.test(r.body.error)], [status, true], r.body.error) }
  assert.equal(w.sent.length, 0)
  await w.call('POST', '/tests', { jobs: ids, name: 'My jobs' })
  const { test: t } = w.sent[0]
  assert.deepEqual(parseTest(t), t)
  assert.deepEqual([t.name, t.jobs, t.tasks.map((x: any) => x.ask)], ['My jobs', true, ['Add up the bills', 'Write a poem', 'Sort the names']])
  assert.equal(t.tasks[0].work.files[0].text, 'a,1\nb,2\n'); assert.equal(t.tasks[0].work.files[0].name, 'bills.csv')
  assert.match(t.tasks[0].look.judge, /With the total first/)
  assert.ok(!JSON.stringify(t).includes('It is done'), 'what the creature wrote is not copied')
  jobs.close()
})
