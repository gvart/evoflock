// The one chat from end to end: the real web API, steward and helper (the container runtime faked), the real board service
// with the chat behind it, and for three creatures the real engine and its own tools, with a fake model.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '../../engine/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js'
import { InMemoryTransport } from '../../engine/node_modules/@modelcontextprotocol/sdk/dist/esm/inMemory.js'
import { fakeClock } from '../../engine/src/clock.ts'
import { loadConfig } from '../../engine/src/config.ts'
import { openBrainDb } from '../../engine/src/db.ts'
import { openJournal } from '../../engine/src/journal.ts'
import { Brain } from '../../engine/src/brain.ts'
import { fakeAdapter } from '../../engine/src/adapter/fake.ts'
import { chatFrom, Rooms } from '../../engine/src/chat.ts'
import { Life } from '../../engine/src/life.ts'
import { selfTools } from '../../engine/src/selftools.ts'
import { Board } from '../src/board.ts'
import { startBoardServer } from '../src/board-server.ts'
import { creatureOfToken, ensureToken } from '../src/board-tokens.ts'
import { Chat } from '../src/chat.ts'
import { chatForCreature, peopleHere } from '../src/chat-serve.ts'
import { pathsOf } from '../src/creatures.ts'
import * as helper from '../src/helper.ts'
import { localWeb } from '../src/local-web.ts'
import { writeSetup } from '../src/setup.ts'
import { makeSteward } from '../src/steward.ts'
import { hashPassword, startWeb } from '../src/web.ts'
import { containerWorld } from './fixtures/container.ts'
import { png } from './fixtures/images.ts'
import { lifeWorld } from './fixtures/life.ts'

async function world() {
  const c = containerWorld()
  const { e, now } = lifeWorld()
  const { keeperData } = c.roots
  writeSetup(keeperData, { setupDone: true, passwordChanged: true, choices: {} })
  const one: helper.HelperEnv = { dataDir: e.dataDir, backupDir: e.backupDir, creatureHome: e.creatureHome, service: () => {}, isEnabled: () => true, clock: e.clock, owner: e.owner, life: { keeperData, livesDir: e.livesDir, ops: e.ops } }
  const steward = makeSteward({ roots: c.roots, host: c.host, one, clock: e.clock, owner: () => e.owner })
  for (const runtime of ['bare', 'container', 'container']) {
    assert.equal((await steward.handle({ do: 'creature-new', runtime, lifespanDays: null, mode: 'with' })).ok, true)
    await helper.lastBirth
  }
  const web = await startWeb({ port: 0, host: '127.0.0.1', passwordHash: hashPassword('pw'), clock: e.clock,
    ...localWeb({ keeperData, creatureData: e.dataDir, socketPath: '/nonexistent', creatureUid: e.owner.uid, roots: c.roots, send: (cmd, creature) => steward.handle(creature === undefined ? cmd : { ...cmd, creature }) }) })
  const people = peopleHere(c.roots, e.dataDir, true, e.clock)
  const board = new Board(join(keeperData, 'board', 'board.db'), e.clock)
  const chat = new Chat(join(keeperData, 'board', 'chat.db'), e.clock, people)
  const s = await startBoardServer({ board, port: 0, host: '127.0.0.1', creatureOf: creatureOfToken(keeperData), nameOf: people.name, also: (id, req, res) => chatForCreature(chat, id, req, res) })
  const base = `http://127.0.0.1:${web.port}`
  const cookie = (await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"pw"}' })).headers.get('set-cookie')!.split(';')[0]!
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${base}/api/chat${path}`, { method, headers: { cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: r.status, ...(await r.json() as any) }
  }
  const upload = async (name: string, data: Buffer) => (await (await fetch(`${base}/api/chat/files?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { cookie, 'content-type': 'application/octet-stream' }, body: new Uint8Array(data) })).json() as any)

  async function creature(id: number, name: string) {
    const dataDir = id === 1 ? e.dataDir : pathsOf(c.roots, id).data, home = join(id === 1 ? e.creatureHome : pathsOf(c.roots, id).home, 'home')
    mkdirSync(home, { recursive: true })
    const token = ensureToken(keeperData, id), url = `http://127.0.0.1:${s.port}`
    const clock = fakeClock(now.t), journal = openJournal(dataDir, clock), db = openBrainDb(dataDir, clock), brain = new Brain(db, clock, journal)
    brain.setState('name', name)
    const inbox = join(dataDir, 'control', 'inbox')
    mkdirSync(inbox, { recursive: true }) // as its engine does when it starts
    const client = chatFrom(url, token)!
    const config = () => ({ ...loadConfig(dataDir, {}), homeDir: home, timeZone: 'UTC' })
    const rooms = new Rooms(brain, client, clock, journal)
    const prompts: string[] = []
    let act: (() => Promise<void>) | null = null
    const step = async (req: any) => {
      prompts.push(req.prompt)
      if (act) await act()
      act = null
      brain.rest(req.wakeId, { note: 'rested', nextWakeAt: clock.now() + 3_600_000, deepNext: false })
      return [{ type: 'text' as const, text: 'ok' }]
    }
    const life = new Life({ brain, chat: client, adapter: fakeAdapter(Array(9).fill(step)), config, clock, journal, body: { memoryMb: 4096, diskFreeMb: 20_000, cpus: 4, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null }, onState: () => {} })
    const use = async (tool: string, args: Record<string, unknown>) => {
      const server = selfTools(brain, config(), clock, brain.lastWakes(1)[0]!.id, null, client)
      const [a, b] = InMemoryTransport.createLinkedPair()
      const cl = new Client({ name: 't', version: '0' })
      await Promise.all([server.connect(a), cl.connect(b)])
      const r = await cl.callTool({ name: tool, arguments: args }) as any
      return { error: r.isError === true, text: r.content[0].text as string, content: r.content }
    }
    return { brain, home, use, prompts, db,
      /** a minute goes by: its engine takes what came, and wakes if there is a reason; returns what it was told */
      async minute(o: { act?: () => Promise<void> } = {}): Promise<string> {
        now.t += 60_000
        clock.advance(now.t - clock.now())
        for (const f of readdirSync(inbox)) utimesSync(join(inbox, f), new Date(now.t - 5000), new Date(now.t - 5000))
        const n = prompts.length
        if (brain.state('chat') === '1') await rooms.ask(inbox)
        act = o.act ?? null
        await life.tick(); await life.settled()
        await rooms.ask(inbox) // and says what it has read
        return prompts.slice(n).join('\n')
      } }
  }
  return { base, cookie, now, call, upload, steward, creature, keeperData, dataDir: e.dataDir, close: async () => { await web.close(); await s.close(); chat.close(); board.close() } }
}

let w: Awaited<ReturnType<typeof world>>, alba: any, moss: any, pip: any
before(async () => {
  w = await world()
  alba = await w.creature(1, 'Alba'); moss = await w.creature(2, 'Moss'); pip = await w.creature(3, 'Pip')
  for (const c of [alba, moss, pip]) await c.minute()
})
after(() => w.close())

test('from the page to a room, to the creatures in it, and back; the third is told nothing', async () => {
  const all = await w.call('GET', '')
  assert.deepEqual(all.creatures.map((c: any) => [c.id, c.name, c.hears]), [[1, 'Alba', true], [2, 'Moss', true], [3, 'Pip', true]])
  assert.deepEqual((await w.call('POST', '/strangers', { members: [1, 2] })).strangers, [[1, 2]])
  const made = await w.call('POST', '/rooms', { name: 'kitchen', members: [1, 2] })
  assert.deepEqual([made.ok, made.strangers], [true, [[1, 2]]])
  const room = made.room.id
  const picture = png(3, 2)
  const files = [await w.upload('tea.png', picture), await w.upload('list.txt', Buffer.from('tea, milk'))].map((f) => f.file.id)
  assert.equal((await w.call('POST', `/rooms/${room}/messages`, { text: 'what goes well with tea?', files, ask: ['cake', 'bread'] })).ok, true)

  let said: any
  const told = await alba.minute({ act: async () => {
    const id = /"tea\.png" \([^)]*id ([a-f0-9]{24})\)/.exec(alba.prompts.at(-1))![1]!
    const got = await alba.use('get_file', { id })
    assert.equal(got.error, false, got.text)
    assert.deepEqual(readFileSync(join(alba.home, 'from-talk', 'tea.png')), Buffer.from(picture))
    assert.equal(got.content[1].type, 'image')
    writeFileSync(join(alba.home, 'cake.txt'), 'flour')
    const n = Number(/\((\d+)\) In "kitchen", your person/.exec(alba.prompts.at(-1))![1])
    assert.match((await alba.use('answer_question', { message: n, answer: 'cake' })).text, /"cake","from":\["you"\]/)
    await alba.use('put_face', { message: n, face: '🍰' })
    said = await alba.use('say', { room: 'kitchen', text: 'cake, always', files: ['cake.txt'], answers: n })
    assert.equal(said.error, false, said.text)
  } })
  assert.match(told, /You woke because of: message/)
  assert.match(told, /let you into the room "kitchen", where "Moss" is too/)

  const heard = await moss.minute()
  assert.match(heard, /"Alba": "cake, always"/)
  assert.equal(await pip.minute(), '')
  const dump = JSON.stringify([pip.db.prepare('SELECT * FROM heard').all(), pip.db.prepare('SELECT * FROM state').all(), pip.prompts])
  assert.doesNotMatch(dump, /kitchen|Alba|Moss|cake/)
  assert.equal((await pip.use('say', { room: 'kitchen', text: 'x' })).text, 'no such room. You are in none')

  const { messages } = await w.call('GET', `/rooms/${room}/messages`)
  const [q, a] = messages.filter((m: any) => m.kind === 'said')
  assert.deepEqual([q.readBy, q.faces, q.ask], [[1, 2], [{ face: '🍰', who: [1] }], [{ text: 'cake', who: [1] }, { text: 'bread', who: [] }]])
  assert.deepEqual([a.creature, a.name, a.text, a.files[0].name, a.answers.id, a.readBy], [1, 'Alba', 'cake, always', 'cake.txt', q.id, [2]])
  const f = await fetch(`${w.base}/api/chat/files/${a.files[0].id}`, { headers: { cookie: w.cookie, range: 'bytes=1-3' } })
  assert.deepEqual([f.status, await f.text(), f.headers.get('content-range'), f.headers.get('content-security-policy')], [206, 'lou', 'bytes 1-3/5', "default-src 'none'; sandbox"])
  assert.match(f.headers.get('content-disposition')!, /^attachment/)
  // a browser that has it is told that it may show it again, and nobody else
  const tag = f.headers.get('etag')!, again = (headers: Record<string, string>) => fetch(`${w.base}/api/chat/files/${a.files[0].id}`, { headers: { 'if-none-match': tag, ...headers } })
  assert.equal(f.headers.get('cache-control'), 'private, no-cache')
  const had = await again({ cookie: w.cookie })
  assert.deepEqual([had.status, await had.text()], [304, ''])
  assert.equal((await again({})).status, 401)
  const view = (await w.call('GET', '')).rooms.find((r: any) => r.id === room)
  assert.equal(view.unread, 1)
  await w.call('POST', `/rooms/${room}/read`, {})
  assert.equal((await w.call('GET', '')).rooms.find((r: any) => r.id === room).unread, 0)
  // what one creature says wakes no other: Moss heard it in a wake its person had caused
  await moss.minute({ act: undefined })
  const saying = alba.brain.lastWakes(1)[0]!.id
  assert.ok(saying)
  assert.equal((await alba.use('say', { room: 1, text: 'anyone?' })).error, false)
  assert.equal(await moss.minute(), '')
})

test('to one alone in a room: it is told so, its answer reaches the person only, and the other one never hears of either', async () => {
  const room = (await w.call('GET', '')).rooms.find((r: any) => r.name === 'kitchen')
  assert.deepEqual(room.members.map((m: any) => m.takesOnly), [true, true])
  assert.equal((await w.call('POST', `/rooms/${room.id}/messages`, { text: 'plan a surprise', only: 1 })).ok, true)
  const told = await alba.minute({ act: async () => {
    const n = Number(/\((\d+)\) \[only to you[^\]]*\] In "kitchen", your person: plan a surprise/.exec(alba.prompts.at(-1))![1])
    assert.equal((await alba.use('say', { room: 'kitchen', text: 'a cake with candles', answers: n })).text, 'said in "kitchen", only to your person')
  } })
  assert.match(told, /You woke because of: message/)
  assert.equal(await moss.minute(), '')
  assert.doesNotMatch(JSON.stringify(moss.db.prepare('SELECT * FROM heard').all()), /surprise|candles/)
  const { messages, more } = await w.call('GET', '/find?kind=only')
  assert.deepEqual([messages.map((m: any) => [m.text, m.only]), more], [[['a cake with candles', { creature: 1, name: 'Alba' }], ['plan a surprise', { creature: 1, name: 'Alba' }]], false])
  assert.match((await alba.use('room_read', { room: 'kitchen' })).text, /\[only to your person\] In "kitchen", you: a cake with candles/)
  assert.deepEqual((await w.call('GET', '/find?kind=pictures&limit=1')).messages.map((m: any) => m.files[0].name), ['tea.png'])
  assert.equal((await w.call('GET', '/find?kind=dreams')).status, 400)
})

test('alone with one: the same words on the old page and the new, with files both ways, edits and take back', async () => {
  const one = (await w.call('GET', '')).rooms.find((r: any) => r.kind === 'one' && r.creature === 3).id
  const file = (await w.upload('song.mp3', Buffer.from('la la'))).file
  const sent = await w.call('POST', `/rooms/${one}/messages`, { text: 'a song', files: [file.id], about: 'your canvas' })
  assert.equal(sent.ok, true, sent.error)
  w.now.t += 1000
  // the page as it is now still writes its way
  const old = await fetch(`${w.base}/api/c/3/command`, { method: 'POST', headers: { cookie: w.cookie, 'content-type': 'application/json' }, body: JSON.stringify({ do: 'message', text: 'from the old page' }) })
  assert.equal(old.status, 200)
  const told = await pip.minute({ act: async () => {
    writeFileSync(join(pip.home, 'reply.png'), png(2, 2))
    assert.equal((await pip.use('say', { text: 'thank you', files: ['reply.png'] })).text, 'said')
  } })
  assert.match(told, /\(\d+\) \[about: your canvas\] a song \[a file, get_file brings one to your home: "song\.mp3"/)
  assert.match(told, /- from the old page/)
  const words = async () => (await w.call('GET', `/rooms/${one}/messages`)).messages.map((m: any) => [m.text, m.files.map((f: any) => f.name), m.readBy])
  assert.deepEqual(await words(), [['a song', ['song.mp3'], [3]], ['from the old page', [], [3]], ['thank you', ['reply.png'], []]])
  const page = await (await fetch(`${w.base}/api/c/3/messages`, { headers: { cookie: w.cookie } })).json() as any
  assert.deepEqual(page.messages.map((m: any) => m.text), ['a song', 'from the old page', 'thank you'])
  assert.equal((await w.call('GET', '')).rooms.find((r: any) => r.id === one).unread, 1)
  await w.call('POST', `/rooms/${one}/read`, {})
  assert.equal((await w.call('GET', '')).rooms.find((r: any) => r.id === one).unread, 0)

  assert.equal((await w.call('PATCH', `/messages/${sent.id}`, { text: 'a better song' })).ok, true)
  const next = await w.call('POST', `/rooms/${one}/messages`, { text: 'never mind' })
  await w.call('DELETE', `/messages/${next.id}`)
  assert.equal((await w.call('PATCH', `/messages/${next.id}`, { text: 'x' })).status, 409)
  await pip.minute() // takes both; what was taken back is gone before it was read, if its engine asks in time
  await pip.minute()
  const lines = pip.db.prepare("SELECT text FROM heard WHERE kind = 'note'").all().map((r: any) => r.text)
  assert.ok(lines.includes('Your person said better what they said before ("a song"): a better song'), JSON.stringify(lines))
  assert.deepEqual((await w.call('GET', '/find?q=better')).messages.map((m: any) => m.text), ['a better song'])
})

test('what one asks its person waits as a card with its choices, and the answer reaches it with the question', async () => {
  const needs = async (path = '', body?: unknown) => (await (await fetch(`${w.base}/api/needs${path}`, { headers: { cookie: w.cookie, origin: w.base, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) })).json() as any)
  const mine = (n: any) => n.creatures.filter((r: any) => r.id === 3 || r.id === '3').flatMap((r: any) => r.reasons).flatMap((x: any) => x.waits ?? []).filter((x: any) => x.from === 'talk')
  const one = (await w.call('GET', '')).rooms.find((r: any) => r.kind === 'one' && r.creature === 3).id
  await w.call('POST', `/rooms/${one}/messages`, { text: 'how is the bell?' })
  // a file it writes about goes along, also when it forgot to attach it
  await pip.minute({ act: async () => {
    writeFileSync(join(pip.home, 'draft-bell.wav'), 'ding')
    assert.match((await pip.use('say', { text: 'The first try is draft-bell.wav, tell me.' })).text, /^said, with draft-bell\.wav attached/)
  } })
  const tried = (await w.call('GET', `/rooms/${one}/messages`)).messages.at(-1)
  assert.deepEqual([tried.text, tried.files.map((f: any) => f.name)], ['The first try is draft-bell.wav, tell me.', ['draft-bell.wav']])
  await w.call('POST', `/rooms/${one}/messages`, { text: 'too bright', answers: tried.id })
  let ran = false
  const heard = await pip.minute({ act: async () => {
    ran = true
    writeFileSync(join(pip.home, 'a.wav'), 'one'); writeFileSync(join(pip.home, 'b.wav'), 'two')
    assert.match((await pip.use('ask_person', { question: 'Which one?', choices: [{ text: 'A' }, { text: ' a ' }] })).text, /differ/)
    assert.match((await pip.use('ask_person', { question: 'Which sound for the bell?', choices: [{ text: 'A', file: 'a.wav' }, { text: 'B', file: 'b.wav' }] })).text, /^asked as question \d+; it waits for your person$/)
    await pip.use('ask_person', { question: 'What shall it be called?' })
    await pip.use('ask_person', { question: 'Shall I go on?', choices: [{ text: 'Yes' }, { text: 'No' }] })
  } })
  assert.ok(ran)
  assert.match(heard, /answering "The first try is draft-bell\.wav, tell me\. \[with draft-bell\.wav\]"\] too bright/)
  const asked = mine(await needs()), by = (text: string) => asked.find((x: any) => x.text === text)
  assert.deepEqual(asked.map((x: any) => x.text).sort(), ['Shall I go on?', 'What shall it be called?', 'Which sound for the bell?'])
  const bell = by('Which sound for the bell?')
  assert.deepEqual([bell.answer, bell.options, bell.files.map((f: any) => f.name), by('What shall it be called?').options], ['words', ['A', 'B'], ['a.wav', 'b.wav'], []])
  const after = await needs(`/${bell.id}`, { text: 'B' })
  assert.equal(after.ok, true, after.error)
  assert.equal(mine(after.needs).length, 2)
  assert.equal((await needs(`/${bell.id}`, { text: 'A' })).ok ?? false, false, 'once is enough')
  assert.equal((await needs(`/${by('Shall I go on?').id}`, { aside: true })).ok, true)
  assert.deepEqual(mine(await needs()).map((x: any) => x.text), ['What shall it be called?'])
  const words = (await w.call('GET', `/rooms/${one}/messages`)).messages
  const it = (text: string) => words.find((m: any) => m.text === text && m.creature === 3)
  assert.deepEqual(it('Which sound for the bell?').asks, { open: false, chose: 'B' })
  assert.deepEqual(it('What shall it be called?').asks, { open: true, chose: null })
  assert.deepEqual(it('Shall I go on?').asks, { open: false, chose: null })
  assert.equal(words.find((m: any) => m.text === 'B').answers.text, 'Which sound for the bell?')
  // it wakes and is told what the answer belongs to; what was put aside is no message
  const told = await pip.minute({ act: async () => {
    // several things at once: one card, each with what it would take
    assert.match((await pip.use('ask_all', { text: 'Before I start', questions: [{ question: 'Whose voice?', file: true, suggestion: 'yours' }, { question: 'How long?' }] })).text, /no choices and no suggestion/)
    assert.match((await pip.use('ask_all', { text: 'I can start the video when I know three things.', questions: [{ question: 'What is it about?', suggestion: 'Tide clocks', by: 'Quill' }, { question: 'How long?', choices: ['1 minute', '3 minutes'], suggestion: '3 minutes' }, { question: 'What goes in?', choices: ['Music', 'Subtitles'], many: true }, { question: 'Your voice', file: true }] })).text, /^asked as question \d+; it waits for your person/)
  } })
  assert.match(told, /Which sound for the bell\?[\s\S]*B/)
  assert.doesNotMatch(told, /put it aside/)
  const all = mine(await needs()).find((x: any) => x.all)
  assert.deepEqual([all.text, all.answer, all.options, all.all], ['I can start the video when I know three things.', 'words', [], [{ question: 'What is it about?', suggest: 'Tide clocks', by: 'Quill' }, { question: 'How long?', suggest: '3 minutes', choices: ['1 minute', '3 minutes'] }, { question: 'What goes in?', choices: ['Music', 'Subtitles'], many: true }, { question: 'Your voice', file: true }]])
  assert.deepEqual([all.room, `k${all.word}`], [one, all.id])
  // one message of the person's answers all of it
  const sent = await w.call('POST', `/rooms/${one}/messages`, { text: '1. What is it about? Tide clocks\n2. How long? 1 minute', answers: all.word })
  assert.equal(typeof sent.id, 'number', sent.error)
  assert.equal(mine(await needs()).some((x: any) => x.all), false)
  // a team as one card: a file that says who is from where, the drafts beside it, and a question to press
  assert.match(await pip.minute({ act: async () => {
    assert.match((await pip.use('propose_team', { text: 'Shall I go on with them?', members: [{ name: 'Vesper', does: 'Reads it aloud', from: 'site' }] })).text, /which one on evoflock\.com/)
    assert.match((await pip.use('propose_team', { text: 'Shall I go on with them?', members: [{ name: 'Quill', does: 'Writes', from: 'draft', file: 'notes.txt' }] })).text, /the \.genome file/)
    const draft = 'drafts/Quill.genome'
    mkdirSync(join(pip.home, 'drafts'), { recursive: true }); writeFileSync(join(pip.home, draft), JSON.stringify({ format: 'evoflock-genome', v: 1, name: 'Quill', made: 1, day: null, generation: 1, genes: { self: 'You are Quill. You write scripts.' } }))
    assert.match((await pip.use('propose_team', { text: 'For the video I would take these three. Shall I go on with them?', members: [{ name: 'Moss', does: 'Leads it', from: 'here' }, { name: 'Vesper', does: 'Reads it aloud', from: 'site', ref: '@ada/vesper' }, { name: 'Tally', does: 'Counts the seconds', from: 'new' }, { name: 'Quill', does: 'Writes the script', from: 'draft', file: draft }] })).text, /2 of them are not here yet/)
  } }), /I can start the video[\s\S]*2\. How long\? 1 minute/)
  const team = (await w.call('GET', `/rooms/${one}/messages`)).messages.find((m: any) => m.text.startsWith('For the video'))
  assert.deepEqual([team.files.map((f: any) => f.name), team.ask.map((o: any) => o.text)], [['team.team', 'Quill.genome'], ['Go on with this team', 'Change something']])
  const file = await (await fetch(`${w.base}/api/chat/files/${team.files[0].id}`, { headers: { cookie: w.cookie } })).json() as any
  assert.deepEqual([file.format, file.members], ['evoflock-team', [{ name: 'Moss', does: 'Leads it', from: 'here' }, { name: 'Vesper', does: 'Reads it aloud', from: 'site', ref: '@ada/vesper' }, { name: 'Tally', does: 'Counts the seconds', from: 'new' }, { name: 'Quill', does: 'Writes the script', from: 'draft', file: 'Quill.genome' }]])
})

test('a question says what it is about and what stands still, brings the file it is about, and is taken back when it is settled', async () => {
  const call = async (path = '') => (await (await fetch(`${w.base}/api/needs${path}`, { headers: { cookie: w.cookie } })).json() as any)
  const mine = async () => (await call()).creatures.filter((r: any) => String(r.id) === '3').flatMap((r: any) => r.reasons)
  const waits = async () => (await mine()).flatMap((x: any) => x.waits ?? []).filter((x: any) => x.from === 'talk')
  const one = (await w.call('GET', '')).rooms.find((r: any) => r.kind === 'one' && r.creature === 3).id
  await w.call('POST', `/rooms/${one}/messages`, { text: 'go on with the film' })
  let n = 0
  await pip.minute({ act: async () => {
    writeFileSync(join(pip.home, 'poem.wav'), 'la')
    const said = (await pip.use('ask_person', { question: 'Is the pause in line 3 too long?', about: 'Your poem', files: ['poem.wav'], stops: 'The film can’t be cut before.' })).text
    n = Number(/question (\d+)/.exec(said)![1])
    await pip.use('ask_all', { text: 'Two things.', about: 'Your poem', questions: [{ question: 'Which take?' }, { question: 'How loud?' }] })
  } })
  const [asked, all] = [(await waits()).find((x: any) => x.text.startsWith('Is the pause')), (await waits()).find((x: any) => x.all)]
  assert.deepEqual([asked.about, asked.stops, asked.with.map((f: any) => f.name), asked.options, 'files' in asked], ['Your poem', 'The film can’t be cut before.', ['poem.wav'], [], false])
  assert.deepEqual([all.about, 'stops' in all, 'with' in all], ['Your poem', false, false])
  // settled in other words of the conversation
  await w.call('POST', `/rooms/${one}/messages`, { text: 'the pause is fine, by the way' })
  await pip.minute({ act: async () => {
    assert.match((await pip.use('take_back_question', {})).text, new RegExp(`^\\d+: "Two things\\."\\n${n}: "Is the pause`))
    assert.match((await pip.use('take_back_question', { question: 9999, because: 'x' })).text, /no question 9999/)
    assert.match((await pip.use('take_back_question', { question: n })).text, /what is settled/)
    assert.equal((await pip.use('take_back_question', { question: n, because: 'You said that the pause is fine.' })).text, 'taken back')
    assert.doesNotMatch((await pip.use('take_back_question', {})).text, /Is the pause/)
  } })
  assert.deepEqual((await waits()).map((x: any) => x.text), ['Two things.', 'For the video I would take these three. Shall I go on with them?', 'What shall it be called?'])
  // the words stand in the conversation, under the question, and ask for no answer themselves
  const word = (await w.call('GET', `/rooms/${one}/messages`)).messages.find((m: any) => m.text === 'You said that the pause is fine.')
  assert.equal(word.answers.text, 'Is the pause in line 3 too long?')
  assert.equal((await mine()).some((x: any) => x.kind === 'wrote'), false)
})

test('controls of its own: offered once the person switched them on, and the question names its page', async () => {
  const step = async (experimental: string[]) => (await fetch(`${w.base}/api/setup`, { method: 'POST', headers: { cookie: w.cookie, origin: w.base, 'content-type': 'application/json' }, body: JSON.stringify({ step: 'experimental', data: { experimental } }) })).status
  const one = (await w.call('GET', '')).rooms.find((r: any) => r.kind === 'one' && r.creature === 3).id
  writeFileSync(join(pip.home, 'pick.html'), '<!doctype html><button onclick="parent.postMessage({ evoflock: \'answer\', text: \'Shots 1 and 2\' }, \'*\')">Use these</button>')
  await pip.minute()
  assert.match((await pip.use('ask_with_controls', { question: 'Which shots stay?', page: 'pick.html' })).text, /not found|unknown|no such/i, 'not offered while it is off')
  assert.equal(await step(['panels']), 200)
  await pip.minute() // its engine hears it with its next call
  assert.equal(pip.brain.state('tries'), '["panels"]')
  assert.match((await pip.use('ask_with_controls', { question: 'Which shots stay?', page: 'pick.html', tall: 240, about: 'Trailer' })).text, /^asked as question \d+, with your controls/)
  const m = (await w.call('GET', `/rooms/${one}/messages`)).messages.find((x: any) => x.text === 'Which shots stay?')
  assert.deepEqual([m.asks.open, m.asks.about, m.asks.tall, m.asks.panel], [true, 'Trailer', 240, m.files[0].id])
  assert.equal(m.files[0].name, 'pick.html')
  // answered like any question, in the words the page handed to the app
  await w.call('POST', `/rooms/${one}/messages`, { text: 'Shots 1 and 2', answers: m.id })
  assert.equal((await w.call('GET', `/rooms/${one}/messages`)).messages.find((x: any) => x.text === 'Which shots stay?').asks.open, false)
  // a live view: words with its page, no question; what it is fed last is what the page is given, until it takes it down
  writeFileSync(join(pip.home, 'monitor.html'), '<!doctype html><p id=now></p><script>addEventListener("message", (e) => { if (e.data?.evoflock === "feed") now.textContent = e.data.data.shot })</script>')
  assert.match((await pip.use('show_live_view', { page: 'pick.html', says: 'Cutting now.' })).text, /never listens/)
  assert.match((await pip.use('show_live_view', { page: 'monitor.html', says: 'Cutting now.', tall: 200 })).text, /stands over the writing field/)
  const shown = (await w.call('GET', `/rooms/${one}/messages`)).messages.find((x: any) => x.text === 'Cutting now.')
  assert.deepEqual([shown.shows, shown.asks, shown.files[0].name], [{ view: shown.files[0].id, tall: 200 }, undefined, 'monitor.html'])
  assert.equal((await w.call('GET', '/views/3')).fed, null)
  assert.match((await pip.use('feed_live_view', { data: { shot: 3, of: 7 } })).text, /^fed/)
  assert.match((await pip.use('feed_live_view', { data: { shot: 4, of: 7 } })).text, /^fed/)
  const fed = (await w.call('GET', '/views/3')).fed
  assert.deepEqual([fed.data, fed.n, fed.done, fed.at >= shown.at], [{ shot: 4, of: 7 }, 2, false, true])
  assert.match((await pip.use('feed_live_view', { data: { long: 'x'.repeat(4100) } })).text, /over 4000 letters/)
  assert.match((await pip.use('feed_live_view', { data: { shot: 7, of: 7 }, done: true })).text, /taken down/)
  assert.equal((await w.call('GET', '/views/3')).fed.done, true)
  // switched off again: the next call says so, and the tool is gone
  assert.equal(await step([]), 200)
  await pip.minute()
  assert.equal(pip.brain.state('tries'), '[]')
})

test('a look an agent proposes: checked by its engine, sent as a file, and kept by the home only when the person says so', async () => {
  const one = (await w.call('GET', '')).rooms.find((r: any) => r.kind === 'one' && r.creature === 3).id
  assert.match((await pip.use('propose_look', { name: 'Odd', text: 'x', look: { dark: { bg: 'red' } } })).text, /dark\.bg: a colour is written as #RRGGBB/)
  assert.match((await pip.use('propose_look', { name: 'Odd', text: 'x', look: { dark: { font: '#112233' } } })).text, /no such name/)
  assert.match((await pip.use('propose_look', { name: 'Odd', text: 'x', look: {} })).text, /changes nothing/)
  assert.match((await pip.use('propose_look', { name: 'Warm paper', text: 'Warmer grounds, as you asked.', look: { dark: { bg: '#1D1B17', surface: '#262320', raised: '#322E29', 'r-3': '10px' } } })).text, /^proposed as a card/)
  const m = (await w.call('GET', `/rooms/${one}/messages`)).messages.find((x: any) => x.text === 'Warmer grounds, as you asked.')
  assert.equal(m.files[0].name, 'warm-paper.look')
  const seen = await w.call('GET', `/files/${m.files[0].id}/look`)
  assert.deepEqual([seen.name, seen.from, seen.problems, seen.kept, seen.facts.changes], ['Warm paper', 'Pip', [], null, 4])
  const kept = await w.call('POST', `/files/${m.files[0].id}/look`, {})
  assert.deepEqual([typeof kept.kept, kept.looks.on, kept.looks.list.at(-1).by], ['string', null, { kind: 'agent', name: 'Pip' }])
  // again: the same one, not a second
  assert.equal((await w.call('POST', `/files/${m.files[0].id}/look`, {})).looks.list.length, kept.looks.list.length)
  // a file of the person's own, and one that is no look, are none
  const mine = (await w.upload('mine.look', Buffer.from(JSON.stringify({ format: 'evoflock-look', name: 'Mine', look: { dark: { bg: '#1D1B17' } } })))).file
  assert.equal((await w.call('GET', `/files/${mine.id}/look`)).status, 404)
})

test('a screen an agent proposes: written by its engine from plain choices, sent as a file, and kept by the home only when the person says so', async () => {
  const one = (await w.call('GET', '')).rooms.find((r: any) => r.kind === 'one' && r.creature === 3).id
  const said = await pip.use('propose_screen', { name: 'Morning round', text: 'One page for your first look of the day.', place: 'menu', parts: [{ name: 'Who is up', shows: 'agents', as: 'list' }, { name: 'Waits for you', shows: 'waits', as: 'board', empty: 'Nothing waits.' }] })
  assert.match(said.text, /^proposed as a card/)
  const m = (await w.call('GET', `/rooms/${one}/messages`)).messages.find((x: any) => x.text === 'One page for your first look of the day.')
  assert.equal(m.files[0].name, 'morning-round-screen.look')
  const seen = await w.call('GET', `/files/${m.files[0].id}/look`)
  assert.deepEqual([seen.name, seen.from, seen.problems, seen.kept, seen.reads, seen.screens[0].place, seen.screens[0].parts.map((p: any) => p.own)], ['Morning round', 'Pip', [], null, ['your agents', 'what waits for you'], 'menu', ['agents', 'waits']])
  const kept = await w.call('POST', `/files/${m.files[0].id}/look`, {})
  assert.deepEqual([kept.looks.on, kept.looks.list.at(-1).by, kept.looks.list.at(-1).screens[0].id, kept.looks.list.at(-1).reads], [null, { kind: 'agent', name: 'Pip' }, 'morning-round', ['your agents', 'what waits for you']])
})

test('an arrangement an agent proposes: only names the app knows, sent as a file, and kept by the home only when the person says so', async () => {
  const one = (await w.call('GET', '')).rooms.find((r: any) => r.kind === 'one' && r.creature === 3).id
  assert.match((await pip.use('propose_arrangement', { name: 'Nothing', text: 'x', menu: { order: [] } })).text, /moves nothing/)
  assert.match((await pip.use('propose_arrangement', { name: 'Work first', text: 'Everything comes first, as you open it most.', menu: { order: ['work', 'agents'], hide: ['guide'] }, home: { order: ['agents'] }, first: 'work' })).text, /^proposed as a card/)
  const m = (await w.call('GET', `/rooms/${one}/messages`)).messages.find((x: any) => x.text === 'Everything comes first, as you open it most.')
  assert.equal(m.files[0].name, 'work-first-order.look')
  const seen = await w.call('GET', `/files/${m.files[0].id}/look`)
  assert.deepEqual([seen.name, seen.problems, seen.kept, seen.moves, seen.arrange.first, seen.arrange.menu.hide], ['Work first', [], null, ['the menu', 'Home', 'the first page'], 'work', ['guide']])
  const kept = await w.call('POST', `/files/${m.files[0].id}/look`, {})
  assert.deepEqual([kept.looks.on, kept.looks.list.at(-1).by, kept.looks.list.at(-1).moves], [null, { kind: 'agent', name: 'Pip' }, ['the menu', 'Home', 'the first page']])
})

test('refusals: no login, another origin, a file as JSON, a room for one on its own, a message its helper refuses', async () => {
  assert.equal((await fetch(`${w.base}/api/chat`)).status, 401)
  const bad = await fetch(`${w.base}/api/chat/files?name=x`, { method: 'POST', headers: { cookie: w.cookie, 'content-type': 'application/octet-stream', origin: 'http://evil.example' }, body: 'x' })
  assert.equal(bad.status, 403)
  assert.equal((await fetch(`${w.base}/api/chat/rooms`, { method: 'POST', headers: { cookie: w.cookie, 'content-type': 'application/octet-stream' }, body: 'x' })).status, 415)
  assert.equal((await fetch(`${w.base}/api/chat/files?name=x`, { method: 'POST', headers: { cookie: w.cookie, 'content-type': 'text/plain' }, body: 'x' })).status, 415)
  const ask = await w.call('POST', `/rooms/${(await w.call('GET', '')).rooms.find((r: any) => r.creature === 3).id}/messages`, { text: 'do you know Moss?' })
  assert.deepEqual([ask.status, ask.needs, ask.names], [409, 'names', ['Moss']])
  assert.equal((await w.steward.handle({ do: 'creature-mode', creature: 3, mode: 'alone' })).ok, true)
  assert.match((await w.call('POST', '/rooms', { name: 'attic', members: [3] })).error, /living on its own/)
  assert.equal((await w.call('GET', '/nothing')).status, 404)
  assert.equal(existsSync(join(w.keeperData, 'board', 'chat.db')), true)
})

test('a web page that was sent runs from an address of its own, closed in, and finds what was sent along', async () => {
  const w = await world()
  try {
    const page = (await w.upload('week report.html', Buffer.from('<!doctype html><link rel=stylesheet href="css/look.css"><p>Hello</p>'))).file, css = (await w.upload('look.css', Buffer.from('p { color: red }'))).file
    const other = (await w.upload('other.css', Buffer.from('x'))).file, words = (await w.upload('a.txt', Buffer.from('x'))).file
    const ask = async (id: string, body: unknown, headers: Record<string, string> = { cookie: w.cookie, origin: w.base }) => { const r = await fetch(`${w.base}/api/chat/files/${id}/live`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json() as any) } }
    assert.equal((await ask(page.id, {}, { origin: w.base })).status, 401)
    assert.equal((await ask(page.id, {}, { cookie: w.cookie })).status, 403)
    assert.equal((await ask(page.id, {}, { cookie: w.cookie, origin: 'http://evil.example' })).status, 403)
    assert.equal((await ask(words.id, {})).status, 400)
    assert.equal((await ask('0'.repeat(24), {})).status, 404)
    const { url } = await ask(page.id, { with: [css.id, 7, 'nothing'] })
    assert.match(url, /^\/canvas\/[0-9a-f]{32}\/1\/week%20report\.html$/)
    // the address is all there is: no login goes along
    const r = await fetch(w.base + url), text = await r.text(), rules = r.headers.get('content-security-policy')!
    assert.match(text, /^<!doctype html><link.*<p>Hello<\/p>/)
    assert.match(rules, /sandbox allow-scripts$/); assert.match(rules, /connect-src 'none'/); assert.doesNotMatch(rules, /allow-same-origin/)
    const at = (rel: string) => fetch(new URL(rel, w.base + url))
    assert.equal(await (await at('css/look.css')).text(), 'p { color: red }')
    assert.equal((await at('other.css')).status, 404, `${other.name} was not sent along`)
    // the file itself is still never run from its own address
    assert.match((await fetch(`${w.base}/api/chat/files/${page.id}`, { headers: { cookie: w.cookie } })).headers.get('content-security-policy')!, /default-src 'none'; sandbox/)
  } finally { await w.close() }
})
