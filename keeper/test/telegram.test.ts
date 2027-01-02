// The owner's Telegram: over the real pages' addresses, with a stand-in for Telegram, and once with a made-up house.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Whiteboards } from '../src/whiteboards.ts'
import { plain, Telegram, type HouseCall } from '../src/telegram.ts'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { BOT_KEY, telegram } from './fixtures/telegram.ts'
import { workIn } from './fixtures/work.ts'

let tg: Awaited<ReturnType<typeof telegram>>, house: Demo, work: ReturnType<typeof workIn>, cookie = ''
before(async () => {
  tg = await telegram()
  house = await demo({ telegram: { api: tg.api, every: 40 } })
  work = workIn(house)
  cookie = (await fetch(`${house.base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: DEMO_PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
})
after(async () => { await house.close(); await tg.close() })

const api = async (method: string, path: string, body?: unknown, more: Record<string, string> = { origin: house.base }) => {
  const r = await fetch(`${house.base}/api${path}`, { method, headers: { cookie, ...more, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  return { status: r.status, ...(await r.json() as any) }
}
const until = async (fn: () => unknown, what: string) => { for (let i = 0; i < 300; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 15)) } assert.fail(what) }
/** Long enough for several looks. */
const looks = () => new Promise((r) => setTimeout(r, 300))
const files = (dir: string): string[] => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name))

test('a bot is connected by its key, which is kept locked and never shown', async () => {
  assert.equal((await fetch(`${house.base}/api/telegram`)).status, 401)
  assert.equal((await api('PUT', '/telegram', { key: BOT_KEY }, {})).status, 403)
  const none = await api('GET', '/telegram')
  assert.deepEqual([none.bot, none.person, none.code], [null, null, null])
  assert.match((await api('PUT', '/telegram', { key: 'hello' })).error, /not the key of a bot/)
  assert.equal((await api('PUT', '/telegram', { key: `${BOT_KEY}x` })).error, 'Telegram does not know this key')
  assert.equal((await api('POST', '/telegram/code', {})).status, 409)
  const r = await api('PUT', '/telegram', { key: ` ${BOT_KEY}\n` })
  assert.equal(r.status, 200, r.error)
  assert.deepEqual(r.bot, { name: 'My Evoflock', username: 'my_evoflock_bot' })
  assert.doesNotMatch(JSON.stringify(r), /SENTINEL/)
  assert.deepEqual(files(house.keeperData).filter((f) => readFileSync(f).includes('SENTINEL')), [])
  assert.equal(statSync(join(house.keeperData, 'telegram', 'bot.json')).mode & 0o777, 0o600)
  // it was set up for something else before
  assert.ok(tg.calls.some((c) => c.method === 'deleteWebhook'))
})

test('only who sends the code is listened to, and nobody else gets a word', async () => {
  const { code } = await api('POST', '/telegram/code', {})
  assert.match(code.code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/)
  assert.equal(code.link, `https://t.me/my_evoflock_bot?start=${code.code.replace('-', '')}`)
  tg.write('/start', { from: 9 }); tg.write('/start AAAABBBB', { from: 9 }); tg.write(`/start ${code.code}`, { from: 7, group: true })
  await looks()
  assert.equal((await api('GET', '/telegram')).person, null)
  assert.equal(tg.said.length, 0)
  // whoever tried too often is not heard with the right one either
  for (let i = 0; i < 6; i++) tg.write('CCCCDDDD', { from: 9 })
  tg.write(code.code, { from: 9 })
  await looks()
  assert.equal((await api('GET', '/telegram')).person, null)
  tg.write(`/start ${code.code.replace('-', '')}`)
  const hello = await tg.sees('Evoflock is connected to you')
  assert.equal(hello.chat, 7)
  // Pip wrote before; that is counted and not told
  assert.match(hello.text, /One thing waits for you already/)
  const v = await api('GET', '/telegram')
  assert.deepEqual([v.person.name, v.person.username, v.code], ['Vera', 'vera', null])
  // the code is used up
  tg.write(`/start ${code.code}`, { from: 8 }); tg.write('/needs', { from: 9 })
  tg.press({ id: hello.id, chat: 9, text: '', buttons: [], force: false }, '', { from: 9, data: 'p:1' })
  await looks()
  assert.equal(tg.said.length, 1)
})

test('what needs you is shown on request; a reply goes to whoever wrote', async () => {
  tg.write('/needs')
  const m = await tg.sees('Pip wrote:')
  assert.match(m.text, /May I ask you something later\?/)
  tg.write('Yes, ask me any time.', { to: m.id })
  await tg.sees('Sent.')
  const chat = await api('GET', '/chat'), room = chat.rooms.find((r: any) => r.kind === 'one' && r.creature === 3)
  assert.equal(room.last.text, 'Yes, ask me any time.')
  // it is answered: the button goes, and it is not told again
  await until(() => m.buttons.length === 0, 'the button stays')
  tg.write('/needs')
  await tg.sees('Nobody asked for you')
})

test('what one writes next is told once, all of it, and can be put aside', async () => {
  const long = `The tide table is wrong. ${'It is off by a day. '.repeat(30)}End.`
  await new Promise((r) => setTimeout(r, 5))
  house.brain(2, (db) => { const say = db.prepare("INSERT INTO messages (direction, text, at, read_at, source_wake) VALUES ('out', ?, ?, NULL, 4)"); say.run('One more thing.', Date.now()); say.run(long, Date.now()) })
  const m = await tg.sees(/^Moss wrote:/)
  assert.ok(m.text.includes('One more thing.\n\nThe tide table') && m.text.endsWith('End.'), m.text)
  await looks()
  assert.equal(tg.said.filter((x) => x.text.startsWith('Moss wrote:')).length, 1)
  // it asks nothing, so it doesn't count as waiting
  assert.equal((await api('GET', '/needs')).count, 0)
  tg.press(m, 'Put aside')
  await until(() => m.text.endsWith('✓ You put it aside.'), 'it was not put aside')
  assert.equal((await api('GET', '/needs')).count, 0)
  const sent = tg.calls.filter((c) => c.method === 'sendMessage')
  assert.ok(sent.every((c) => c.body.link_preview_options.is_disabled === true && c.body.parse_mode === undefined))
})

test('a new job is given with a press, its question answered, its result sent back and found good', async () => {
  tg.write('Draw the garden as a map')
  const offer = await tg.sees('do this as a job?')
  assert.equal((await api('GET', '/jobs')).jobs.length, 0)
  tg.press(offer, 'Somebody else')
  await until(() => offer.text === 'Who should do it?', 'nobody to choose')
  tg.press(offer, 'Moss')
  await until(() => /✓ Moss has the job/.test(offer.text), 'the job was not given')
  const [job] = (await api('GET', '/jobs')).jobs
  assert.deepEqual([job.text, job.who.id], ['Draw the garden as a map', 2])
  // pressed twice: there is one job
  tg.press({ ...offer, buttons: [] }, '', { data: tg.calls.findLast((c) => c.method === 'editMessageText' && c.body.text === 'Who should do it?')!.body.reply_markup.inline_keyboard[0][0].callback_data })
  await until(() => /too long ago/.test(offer.text), 'the second press did something')
  assert.equal((await api('GET', '/jobs')).jobs.length, 1)

  work.job(2, 'take', { job: 1 })
  work.job(2, 'ask', { job: 1, text: 'Which paper?', options: ['Large', 'Small'] })
  const q = await tg.sees('Which paper?')
  assert.deepEqual(q.buttons.map((b) => b.text), ['Large', 'Small'])
  tg.press(q, 'Small')
  await until(() => q.text.endsWith('✓ You said: Small'), 'the answer was not taken')
  // a second press of the same button answers nothing
  tg.press({ ...q, buttons: [] }, '', { data: tg.calls.findLast((c) => c.method === 'sendMessage' && c.body.text.includes('Which paper?'))!.body.reply_markup.inline_keyboard[0][0].callback_data })
  await until(() => /answered already/.test(q.text), 'it was answered twice')

  const done = (title: string) => work.job(2, 'hand_in', { job: 1, title, about: 'By hand.', text: 'Here it is.' })
  done('The map')
  const first = await tg.sees('has done “Draw the garden')
  assert.match(first.text, /The map\n\nBy hand\.\n\nHere it is\./)
  tg.write('Bigger, please', { to: first.id })
  await tg.sees('It does it again')
  const again = await api('GET', `/jobs/${job.id}`)
  assert.equal(again.job.run.asked, 'Bigger, please')
  done('The big map')
  const second = await tg.sees('The big map')
  tg.press(second, 'Good')
  await until(() => second.text.endsWith('✓ You said it is good.'), 'it was not found good')
  assert.equal((await api('GET', '/jobs')).jobs[0].run.state, 'good')
})

test('a result that was seen on a page is no news, and without jobs none is told', async () => {
  assert.equal((await api('PATCH', '/telegram', { jobs: 1 })).status, 400)
  assert.equal((await api('PATCH', '/telegram', { jobs: false })).jobs, false)
  await api('POST', '/jobs', { text: 'Count the birds', who: 1 })
  work.job(1, 'hand_in', { job: 1, title: 'Nine birds', about: 'By ear.', text: 'Nine.' })
  await looks()
  assert.ok(!tg.said.some((m) => /Nine birds/.test(m.text)))
  await api('PATCH', '/telegram', { jobs: true })
  await tg.sees('Nine birds')
})

test('a message to one of them, also with a name it does not know', async () => {
  tg.write('Say hello to Pip from me')
  const m = await tg.sees('do this as a job?')
  tg.press(m, 'It’s no job, just a message')
  await until(() => m.text === 'Who should get the message?', 'nobody to choose')
  tg.press(m, 'Alba')
  await until(() => /Send it anyway|✓ Sent/.test(m.text), 'nothing came of it')
  if (!/✓/.test(m.text)) { tg.press(m, 'Yes, anyway'); await until(() => m.text.endsWith('✓ Sent to Alba.'), 'it was not sent') }
  const room = (await api('GET', '/chat')).rooms.find((r: any) => r.kind === 'one' && r.creature === 1)
  assert.equal(room.last.text, 'Say hello to Pip from me')
})

test('in quiet hours nothing is told; after them it is', async () => {
  const h = (n: number) => `${String((new Date().getUTCHours() + n + 24) % 24).padStart(2, '0')}:00`
  await api('PUT', '/chat/me', { hours: { start: h(3), end: h(5), zone: 'UTC' } })
  house.brain(1, (db) => { db.prepare("INSERT INTO messages (direction, text, at, read_at, source_wake) VALUES ('out', 'It is late.', ?, NULL, 4)").run(Date.now()) })
  await looks()
  assert.ok(!tg.said.some((m) => /It is late/.test(m.text)))
  await api('PUT', '/chat/me', { hours: null })
  await tg.sees('It is late.')
})

test('with hours set it tells only then, and all that is new at once', async () => {
  const zone = 'UTC', at = (min: number) => new Date(Date.now() + min * 60_000).toISOString().slice(11, 16)
  for (const bad of [{ times: [], zone }, { times: ['8:00'], zone }, { times: ['08:00'], zone: 'Mars' }, 'x']) assert.equal((await api('PATCH', '/telegram', { at: bad })).status, 400)
  assert.deepEqual((await api('PATCH', '/telegram', { at: { times: [at(120), at(60)], zone } })).at.times.length, 2)
  house.brain(1, (db) => { db.prepare("INSERT INTO messages (direction, text, at, read_at, source_wake) VALUES ('out', 'The tide is in.', ?, NULL, 4)").run(Date.now()) })
  await looks()
  assert.ok(!tg.said.some((m) => /The tide is in/.test(m.text)))
  assert.equal((await api('PATCH', '/telegram', { at: null })).at, null)
  await tg.sees('The tide is in.')
})

test('what is ready on a whiteboard has no yes here, as it can’t be seen here; what should change is a reply', async () => {
  const w = new Whiteboards(join(house.keeperData, 'board', 'whiteboards.db'), Date.now, { ids: () => [1], name: () => 'Alba', life: () => ({ id: 1, bornAt: 0, alone: false }) }), me = { creature: 1, life: 1 }
  const b = w.create({ title: 'Release plan', team: [1] }, null).id, s = w.put(b, me, { kind: 'section', title: 'Ideas' })
  w.ready(b, me, s.id, 'two ideas')
  const m = await tg.sees('“Ideas” is ready for you.')
  assert.match(m.text, /whiteboard “Release plan”[^]*Why: two ideas[^]*look at it in Evoflock/)
  assert.deepEqual(m.buttons.map((x) => x.text), ['Ask for changes'])
  tg.press(m, 'Ask for changes')
  const q = await tg.sees('What should change?')
  tg.write('Ask two customers first', { to: q.id })
  await until(() => !w.waits().length, 'the answer did not arrive')
  w.close()
})

test('trouble is said without the key, and it goes on after it', async () => {
  tg.how.sendMessage = { status: 403 }
  assert.match((await api('POST', '/telegram/test', {})).error, /blocked the bot/)
  delete tg.how.sendMessage
  assert.equal((await api('POST', '/telegram/test', {})).status, 200)
  tg.how.getUpdates = { status: 409 }
  await until(async () => /another program/.test((await api('GET', '/telegram')).trouble ?? ''), 'no trouble is shown')
  assert.doesNotMatch(JSON.stringify(await api('GET', '/telegram')), /SENTINEL/)
  delete tg.how.getUpdates
  await until(async () => (await api('GET', '/telegram')).trouble === null, 'the trouble stays')
})

test('it is forgotten, person and bot, with all that was kept', async () => {
  assert.equal((await api('DELETE', '/telegram/person')).person, null)
  await tg.sees('not connected to you here any more')
  const n = tg.said.length
  tg.write('/needs')
  await looks()
  assert.equal(tg.said.length, n)
  assert.equal((await api('DELETE', '/telegram')).bot, null)
  assert.ok(!existsSync(join(house.keeperData, 'telegram')) && !existsSync(join(house.keeperData, 'keys', 'telegram.key')))
})

// ---- with a made-up house, for what is hard to bring about in a real one
type Call = { id: string; text: string; more: boolean; size: number; shown?: object }
function madeUp(calls: Call[], o: { needsWhy?: boolean } = {}) {
  const waits = calls.map((c) => ({ id: c.id, from: o.needsWhy ? 'project' : 'call', what: 'result', at: 1, text: 'It wants to send something with Mail.', answer: 'yes', options: [], see: '/api/team-projects/1', ...(o.needsWhy ? { needsWhy: true, project: { id: 1, name: 'Boat', step: { id: 4, n: 1, title: 'Paint' } } } : { call: { connection: { name: 'Mail' }, method: 'POST', to: 'https://mail.example', path: '/send', headers: { 'x-to': 'bank' }, text: c.text, size: c.size, more: c.more, shown: c.shown ?? null } }) }))
  const answered: [string, any][] = [], state = { waits, unseen: [] as unknown[], gone: new Set<string>(), later: [] as unknown[], more: [] as unknown[] }
  const call: HouseCall = async (_m, path, body) => {
    if (path === '/needs') return { status: 200, body: { creatures: [{ id: 1, name: 'Alba', reasons: [{ kind: 'asks', what: 'yes', at: 1, text: '', waits: state.waits.filter((w) => !state.gone.has(w.id)) }, ...state.more] }], others: [], news: [], unseen: state.unseen, later: state.later } }
    if (path === '/jobs') return { status: 200, body: { jobs: [] } }
    if (path === '/chat/me') return { status: 200, body: { quiet: false } }
    if (path === '/team-projects/1') return { status: 200, body: { project: { steps: [{ id: 4, result: 'The boat is red.', files: [] }] } } }
    if (path.startsWith('/needs/')) { answered.push([path.slice(7), body]); state.gone.add(path.slice(7)); return { status: 200, body: { ok: true } } }
    return { status: 404, body: { ok: false, error: 'not here' } }
  }
  return { state, answered, call }
}
async function connected(h: ReturnType<typeof madeUp>, dir = mkdtempSync(join(tmpdir(), 'tg-'))) {
  const t = await telegram(), open = () => new Telegram({ dir, call: h.call, log: () => {}, api: t.api, every: 30 })
  const waits = h.state.waits
  h.state.waits = []
  const bot = open()
  await bot.connect(BOT_KEY); bot.newCode()
  t.write(bot.view().code!.code)
  await t.sees('Evoflock is connected')
  h.state.waits = waits
  return { t, bot, open, end: async () => { await bot.close(); await t.close() } }
}

test('a yes is offered only for what was shown whole', async () => {
  const h = madeUp([{ id: 'c000000000001', text: 'Dear bank', more: false, size: 9 }, { id: 'c000000000002', text: 'Beginning', more: true, size: 9000 }, { id: 'c000000000003', text: 'x'.repeat(4000), more: false, size: 4000 }, { id: 'c000000000004', text: '', more: false, size: 77 }])
  const { t, end } = await connected(h)
  try {
    const whole = await t.sees('Dear bank')
    assert.match(whole.text, /To: POST https:\/\/mail\.example\/send\nx-to: bank/)
    assert.deepEqual(whole.buttons.map((b) => b.text), ['Yes', 'No'])
    for (const words of ['Beginning', 'xxxx', '77 bytes that are not text']) { const m = await t.sees(words); assert.deepEqual(m.buttons.map((b) => b.text), ['No']); assert.match(m.text, /look at it in Evoflock/) }
    t.press(whole, 'Yes')
    await until(() => whole.text.endsWith('✓ You said yes.'), 'the yes was not taken')
    assert.deepEqual(h.answered, [['c000000000001', { yes: true }]])
  } finally { await end() }
})

test('a permission it asks for is told with what a yes lets it do and what not', async () => {
  const h = madeUp([{ id: 'g000000000001', text: '', more: false, size: 0 }])
  Object.assign(h.state.waits[0]!, { from: 'role', call: undefined, text: 'It wants to wake 5 new agents.', why: 'They are ready.', permit: { title: 'wake 5 new agents', can: ['Each may use up to $2 a day.'], not: 'It can’t end a life with this.', always: true } })
  const { t, end } = await connected(h)
  try {
    const m = await t.sees('wake 5 new agents')
    assert.match(m.text, /Why: They are ready\.\n\nIf you say yes, for a day:\n• Each may use up to \$2 a day\.\n\nIt can’t end a life with this\./)
    t.press(m, 'Yes')
    await until(() => h.answered.length === 1, 'the yes was not taken')
    assert.deepEqual(h.answered, [['g000000000001', { yes: true }]])
  } finally { await end() }
})

test('a no that needs a reason asks for it', async () => {
  const h = madeUp([{ id: 'q5-9', text: '', more: false, size: 0 }], { needsWhy: true }), { t, end } = await connected(h)
  try {
    const m = await t.sees('The boat is red.')
    t.press(m, 'No')
    const ask = await t.sees('What should change?')
    assert.equal(ask.force, true)
    assert.deepEqual(h.answered, [])
    t.write('Blue', { to: ask.id })
    await t.sees('You said no, and why.')
    assert.deepEqual(h.answered, [['q5-9', { yes: false, why: 'Blue' }]])
  } finally { await end() }
})

test('many at once are few messages, what cannot be seen now keeps its buttons, and a new start tells nothing twice', async () => {
  const h = madeUp(Array.from({ length: 30 }, (_, i) => ({ id: `c0000000001${String(i).padStart(2, '0')}`, text: `Letter ${i}.`, more: false, size: 9 }))), dir = mkdtempSync(join(tmpdir(), 'tg-')), { t, bot, open, end } = await connected(h, dir)
  try {
    await t.sees('And 22 more.')
    assert.equal(t.said.length, 1 + 8 + 1)
    const one = await t.sees('Letter 0.')
    h.state.unseen = [{ what: 'calls' }]; h.state.gone.add('c000000000100')
    await looks()
    assert.equal(one.buttons.length, 2)
    h.state.unseen = []
    await until(() => one.buttons.length === 0, 'the buttons stay')
    await bot.close()
    const next = open()
    next.start()
    await looks()
    assert.equal(next.view().person?.name, 'Vera')
    assert.equal(t.said.length, 10)
    await next.close()
  } finally { await end() }
})

test('a day with many: the first rings and the rest of them don\u2019t; what was answered elsewhere says so, what was put off comes again', async () => {
  const h = madeUp(Array.from({ length: 12 }, (_, i) => ({ id: `c0000000001${String(i).padStart(2, '0')}`, text: `Letter ${i}.`, more: false, size: 9 }))), { t, end } = await connected(h), loud = () => t.calls.filter((c) => c.method === 'sendMessage' && !c.body.disable_notification).length
  try {
    const before = loud()
    await t.sees('And 4 more.')
    assert.equal(loud() - before, 1)
    const one = await t.sees('Letter 0.'), two = await t.sees('Letter 1.')
    h.state.gone.add('c000000000100')
    await until(() => one.text.endsWith('This was seen to in Evoflock.'), 'it still asks')
    assert.deepEqual([one.buttons, one.text.includes('Letter 0.')], [[], true])
    h.state.gone.add('c000000000101'); h.state.later = [{ id: 'c000000000101', until: 9 }]
    await until(() => two.text.endsWith('You put it off. I ask again then.'), 'it was put off')
    h.state.gone.delete('c000000000101'); h.state.later = []
    await until(() => t.said.filter((m) => m.text.includes('Letter 1.')).length === 2, 'it does not come again')
  } finally { await end() }
})

test('several questions at once all stand there and one reply takes them; pictures to choose from are not offered unseen', async () => {
  const h = madeUp([]), { t, end } = await connected(h), ask = { from: 'talk', what: 'question', at: 1, answer: 'words', see: '/api/chat/rooms/1/messages' }
  try {
    h.state.waits = [{ ...ask, id: 'k5', text: 'Before I begin:', options: [], all: [{ question: 'Which **colour**?', choices: ['Red', 'Blue'] }, { question: 'How long?', suggest: 'Two minutes' }], stops: 'The film' }, { ...ask, id: 'k6', text: 'Which cover?', options: ['A', 'B'], files: [{ id: 'x', name: 'a.png' }, null] }] as never
    const m = await t.sees('Before I begin:'), pic = await t.sees('Which cover?')
    assert.match(m.text, /1\. Which colour\?\n   Red, Blue\n\n2\. How long\?\n   It would take: Two minutes/)
    assert.match(m.text, /Waits for it: The film/)
    assert.match(pic.text, /can\u2019t be shown here\. Look at it in Evoflock\./)
    assert.deepEqual(pic.buttons, [])
    t.write('Red, and two minutes', { to: m.id })
    await t.sees('Your answer is on its way.')
    assert.deepEqual(h.answered, [['k5', { text: 'Red, and two minutes' }]])
    await looks()
    assert.doesNotMatch(m.text, /seen to/)
  } finally { await end() }
})

test('a trouble that comes and goes is told once within the hour', async () => {
  const h = madeUp([]), { t, end } = await connected(h), bad = [{ kind: 'failed', what: 'stopped', level: 'danger', at: 1, text: 'Its program stopped.' }]
  try {
    h.state.more = bad
    const m = await t.sees('Alba has a problem')
    h.state.more = []
    await until(() => m.text.endsWith('This is over.'), 'it is not said that it is over')
    h.state.more = bad
    await looks()
    assert.equal(t.said.filter((x) => x.text.includes('has a problem')).length, 1)
  } finally { await end() }
})

test('a pause that Telegram asks for is kept', async () => {
  const h = madeUp([{ id: 'c000000000001', text: 'Dear bank', more: false, size: 9 }]), x = await connected(h)
  try {
    await x.t.sees('Dear bank')
    x.t.how.sendMessage = { status: 429, more: { parameters: { retry_after: 1 } } }
    h.state.waits = [{ ...h.state.waits[0]!, id: 'c000000000009' }]
    await until(() => x.t.calls.filter((c) => c.method === 'sendMessage').length > 2, 'it did not try')
    const n = x.t.calls.filter((c) => c.method === 'sendMessage').length
    await looks()
    assert.equal(x.t.calls.filter((c) => c.method === 'sendMessage').length, n)
    delete x.t.how.sendMessage
    await until(() => x.t.said.filter((m) => m.text.includes('Dear bank')).length === 2, 'it was not told after the pause')
  } finally { await x.end() }
})

test('a mail is told as a mail, not as the call that sends it; with a file there is only a no', async () => {
  const shown = (more: object[] = []) => ({ tool: 'Send mail', lines: [{ name: 'To', value: 'ann@example.net' }, { name: 'Text', value: 'Hello,\nTo: bob' }, ...more] })
  const h = madeUp([{ id: 'c000000000001', text: '{"to"', more: false, size: 9, shown: shown() }, { id: 'c000000000002', text: '{"to"', more: false, size: 9, shown: shown([{ name: 'File', value: 'plan.pdf, 9 KB' }]) }])
  const { t, end } = await connected(h)
  try {
    const file = await t.sees('File: plan.pdf, 9 KB'), mail = t.said.find((m) => m.text.includes('Send mail') && !m.text.includes('File:'))!
    assert.match(mail.text, /Does: Send mail\nTo: ann@example\.net\nText:\n {2}Hello,\n {2}To: bob/)
    assert.doesNotMatch(mail.text, /x-to|\{"to"|\/send/)
    assert.deepEqual([mail.buttons.map((b) => b.text), file.buttons.map((b) => b.text)], [['Yes', 'No'], ['No']])
  } finally { await end() }
})

test('formatted words come as plain letters', () => {
  assert.equal(plain('**Done:** see [the film](https://example.com/f).\n\n- `one`\n- two\n\n# End\n2 * 3 * 4'), 'Done: see the film (https://example.com/f).\n\n• one\n• two\n\nEnd\n2 * 3 * 4')
})
