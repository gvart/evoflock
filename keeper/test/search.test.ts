import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Board } from '../src/board.ts'
import { Chat } from '../src/chat.ts'
import { lookFor } from '../src/search.ts'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'

test('every word has to be there, at the beginning of a word, whatever its case and accents', () => {
  const l = lookFor('Tide clo')!
  assert.ok(l.in('The CLOCK shows the tides'))
  assert.ok(!l.in('A clock'), 'one word is missing')
  assert.ok(!lookFor('art')!.in('to start'), 'not in the middle of a word')
  assert.ok(lookFor('uber')!.in('Über uns') && lookFor('ÜBER')!.in('uber'))
  assert.ok(lookFor('模型')!.in('选择模型'), 'no spaces between words there')
  assert.equal(lookFor('  ?! %_ '), null)
  assert.deepEqual(lookFor('50% über')!.may('t').args, ['%50%', '%uber%'])
  for (const [q, text] of [['strasse', 'Die Straße'], ['Straße', 'STRASSE'], ['lodz', 'Łódź'], ['oeuvre', 'œuvre'], ['елка', 'Ёлка'], ['smorrebrod', 'Smørrebrød'], ['天気', 'いい天気ですね']]) assert.ok(lookFor(q!)!.in(text!), q)
})
test('what comes close: another ending, one letter wrong, or inside a longer word; of short words only the ending', () => {
  const close = (q: string, text: string) => lookFor(q, true)!.in(text)
  for (const [q, text] of [['recieve', 'I receive it'], ['reciev', 'receiving'], ['marzpan', 'Marzipan'], ['brids', 'two birds'], ['hosue', 'the house'], ['planning', 'the plan'], ['running', 'a run'], ['recipes', 'a recipe'], ['tideHeight', 'getTideHeight'],
    ['отель', 'отели'], ['muenchen', 'München'], ['cats', 'my cat'], ['dont', 'don’t do that'], ['recieve cats', 'receive a cat']]) assert.ok(close(q!, text!), `${q}: ${text}`)
  for (const [q, text] of [['table', 'a cable'], ['table', 'talent'], ['note', 'not now'], ['uhr', 'Gezeitenuhr'], ['cats', 'a category'], ['house', 'the mouse'], ['v2027', 'v2026'], ['recieve cats', 'receive a dog']]) assert.ok(!close(q!, text!), `${q}: ${text}`)
  assert.match(lookFor('recieve', true)!.part(`${'before it '.repeat(30)}I receive it ${'after it '.repeat(30)}`), /^….{0,40}receive/)
})
test('what is called that comes before what only says it', () => {
  const l = lookFor('checkout')!
  assert.deepEqual(['Checkout!', 'Checkout rewrite', 'The new checkout', 'Moss'].map((n) => l.fits(n, 'about the checkout')), [0, 1, 2, 3])
  assert.equal(l.fits('Moss', 'about birds'), null)
})
test('of a long text the part with the word is shown', () => {
  const t = `${'before it '.repeat(30)}the marzipan ${'after it '.repeat(30)}`, p = lookFor('marzi')!.part(t)
  assert.match(p, /^….{0,40}the marzipan .*…$/)
  assert.ok(p.length <= 140)
  assert.equal(lookFor('x')!.part('short'), 'short')
})

let house: Demo, cookie = ''
type Found = { parts: { part: string; found: number; more: boolean; items: any[] }[]; missing: string[]; unread: unknown[]; error?: string }
const api = async (path: string, body?: object) => { const r = await fetch(`${house.base}/api${path}`, { method: body ? 'POST' : 'GET', headers: { cookie, origin: house.base, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: await r.json() as any } }
const search = async (q: string, part = ''): Promise<Record<string, any[]>> => { const r = await api(`/search?q=${encodeURIComponent(q)}${part ? `&part=${part}` : ''}`); assert.equal(r.status, 200); const f = r.body as Found; assert.deepEqual(f.missing, []); return Object.fromEntries(f.parts.map((p) => [p.part, p.items])) }
before(async () => {
  house = await demo({ size: 3 })
  cookie = (await fetch(`${house.base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: DEMO_PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
})
after(() => house.close())

test('it needs the login, and says what is wrong with a question', async () => {
  assert.equal((await fetch(`${house.base}/api/search?q=tide`)).status, 401)
  assert.equal((await api('/search?q=x&part=secrets')).status, 400)
  assert.equal((await api(`/search?q=${'x'.repeat(201)}`)).status, 400)
  assert.deepEqual((await api('/search?q=')).body.parts, [])
})
test('an agent is found by its name and by what it works on', async () => {
  assert.deepEqual((await search('moss')).agents, [{ id: 2, name: 'Moss', alive: true, why: null }])
  assert.deepEqual((await search('garden')).agents, [{ id: 2, name: 'Moss', alive: true, why: { kind: 'goal', text: 'Sort the garden notes' } }])
})
test('a whiteboard is found by what was said on it, and a project by what was written on a ticket, with the place', async () => {
  const wb = (await api('/whiteboards', { title: 'Harbour', about: '', team: [1] })).body.whiteboard
  const it = (await api(`/whiteboards/${wb.id}/items`, { kind: 'note', text: 'Quay wall', x: 0, y: 0 })).body.item
  const th = (await api(`/whiteboards/${wb.id}/comments`, { item: it.id, text: 'Can the zeppelin land here?' })).body.thread
  const of = async (q: string) => (await search(q)).boards?.map((x) => [x.title, x.text, x.on])
  assert.deepEqual(await of('zeppelin'), [['Harbour', 'Can the zeppelin land here?', { thread: th.id, by: { creature: null, name: null } }]])
  assert.deepEqual(await of('quay'), [['Harbour', 'Quay wall', { thing: it.id }]])
  assert.equal((await api(`/whiteboards/${wb.id}/threads/${th.id}`, { done: true })).status, 200)
  assert.equal((await of('zeppelin'))?.length, 1, 'also when it is settled')
  assert.equal((await fetch(`${house.base}/api/whiteboards/${wb.id}/items/${it.id}`, { method: 'DELETE', headers: { cookie, origin: house.base } })).status, 200)
  assert.equal(await of('zeppelin'), undefined, 'not when the thing it was on is gone')

  const p = (await api('/team-projects', { name: 'Pier', about: 'Build it', team: [1, 2], lead: 1, most: 5 })).body.project
  assert.equal((await api(`/team-projects/${p.id}/steps`, { title: 'Draw it', about: 'With a lantern', who: 1 })).status, 200)
  const s = (await api('/team-projects')).body.projects.find((x: { id: number }) => x.id === p.id).steps[0]
  assert.equal((await api(`/team-projects/${p.id}/steps/${s.id}/comments`, { text: 'Think of the walrus' })).status, 200)
  const step = async (q: string) => (await search(q)).work?.map((x) => x.step)
  assert.deepEqual(await step('walrus'), [{ id: s.id, title: 'Draw it', text: 'Think of the walrus' }])
  assert.deepEqual(await step('lantern'), [{ id: s.id, title: 'Draw it', text: 'With a lantern' }])
  assert.deepEqual(await step('draw'), [{ id: s.id, title: 'Draw it' }])
})
test('work, whiteboards, files, rooms, posts and memories are found, and nothing from a closed room', async () => {
  const job = await api('/jobs', { text: 'Buy marzipan for Friday', who: 1 })
  assert.equal(job.status, 200)
  await api('/team-projects', { name: 'Marzipan shop', about: 'Sell it', team: [1, 2], lead: 1, most: 5 })
  const wb = (await api('/whiteboards', { title: 'Sweets', about: '', team: [1] })).body.whiteboard
  await api(`/whiteboards/${wb.id}/items`, { kind: 'note', text: 'More marzipan here', x: 0, y: 0 })
  const chat = new Chat(join(house.keeperData, 'board', 'chat.db'), Date.now, { ids: () => [1, 2, 3], name: (i) => ['Alba', 'Moss', 'Pip'][i - 1] ?? null, life: () => ({ id: 1, bornAt: 0, alone: false }) })
  const id = chat.newFileId(); writeFileSync(chat.fileAt(id), 'x'); chat.keep(id, null, 'marzipan-prices.txt', 1)
  chat.close()
  const room = (await api('/chat/rooms', { name: 'Marzipan talk', members: [1, 2] })).body.room.id, shut = (await api('/chat/rooms', { name: 'Marzipan secrets', members: [1, 2] })).body.room.id
  const said = await api(`/chat/rooms/${room}/messages`, { text: 'Is the marzipan good?', files: [id] })
  assert.equal(said.status, 200)
  await api(`/chat/rooms/${shut}/messages`, { text: 'marzipan, but nobody can open this' })
  assert.equal((await fetch(`${house.base}/api/chat/rooms/${shut}`, { method: 'DELETE', headers: { cookie, origin: house.base } })).status, 200)
  const b = new Board(join(house.keeperData, 'board', 'board.db'), Date.now)
  const thread = b.start({ creatureId: 2, name: 'Moss' }, 'Sweet things', 'Marzipan at dawn', null, 1).threadId
  b.close()
  house.brain(3, (db) => { db.prepare("INSERT INTO nodes (id, kind, text, created_at, strength, valence, source_wake, archived) VALUES (901, 'belief', 'Marzipan is made of almonds', 5, 0.9, 0, 3, 0), (902, 'episode', 'I put the marzipan away', 5, 0.9, 0, 3, 1)").run() })
  const f = await search('marzipan')
  assert.deepEqual(f.work!.map((x) => [x.kind, x.title]), [['project', 'Marzipan shop'], ['job', 'Buy marzipan for Friday']])
  assert.deepEqual(f.boards!.map((x) => [x.kind, x.title, x.text]), [['file', 'marzipan-prices.txt', undefined], ['whiteboard', 'Sweets', 'More marzipan here']])
  assert.deepEqual([f.boards![0].id, f.boards![0].room], [said.body.id, room])
  assert.deepEqual(f.talk!.map((x) => [x.kind, x.kind === 'room' ? x.title : x.id]), [['room', 'Marzipan shop'], ['room', 'Marzipan talk'], ['post', thread], ['said', said.body.id]])
  assert.deepEqual(f.memories!.map((x) => [x.id, x.kind, x.who]), [[901, 'belief', { id: 3, name: 'Pip' }]])
  // its plan is being made, and Alba is in charge of it
  assert.deepEqual(f.agents, [{ id: 1, name: 'Alba', alive: true, why: { kind: 'leads', text: 'Marzipan shop' } }])
})
test('one part alone has more of it, up to fifty', async () => {
  house.brain(1, (db) => { const p = db.prepare("INSERT INTO nodes (kind, text, created_at, strength, valence, source_wake, archived) VALUES ('episode', ?, 5, 0.5, 0, 3, 0)"); for (let i = 0; i < 60; i++) p.run(`Seagull number ${i}`) })
  assert.equal((await search('seagull')).memories!.length, 4)
  const p = (await api('/search?q=seagull&part=memories')).body.parts
  assert.deepEqual([p.length, p[0].part, p[0].items.length, p[0].found, p[0].more], [1, 'memories', 50, 50, true])
})

test('a message is found however its letters are written, and what comes close only when nothing has the words', async () => {
  const room = (await api('/chat/rooms', { name: 'Trip', members: [1, 2] })).body.room.id
  for (const text of ['Die Straße nach Łódź ist gesperrt', 'Поедем в отели у моря, ёлка уже стоит', 'Did you recieve the porcelain? I did receive it', 'いい天気ですね']) assert.equal((await api(`/chat/rooms/${room}/messages`, { text })).status, 200)
  await api('/whiteboards', { title: 'Grüße aus der Großküche', about: '', team: [1] })
  house.brain(2, (db) => { db.prepare("INSERT INTO nodes (id, kind, text, created_at, strength, valence, source_wake, archived) VALUES (911, 'belief', 'In München it rains', 5, 0.9, 0, 3, 0)").run() })
  const ask = async (q: string) => { const b = (await api(`/search?q=${encodeURIComponent(q)}`)).body; return [b.close ?? false, b.parts.map((p: any) => [p.part, p.found])] }
  for (const q of ['strasse', 'STRAßE', 'lodz', 'елка', '天気']) assert.deepEqual(await ask(q), [false, [['talk', 1]]], q)
  assert.deepEqual(await ask('grosskuche'), [false, [['boards', 1]]])
  assert.deepEqual(await ask('munchen'), [false, [['memories', 1]]])
  assert.deepEqual(await ask('muenchen'), [true, [['memories', 1]]])
  assert.deepEqual(await ask('отель'), [true, [['talk', 1]]])
  assert.deepEqual(await ask('porcelian'), [true, [['talk', 1]]])
  // one has it as written, so those that come close are not shown
  assert.deepEqual(await ask('recieve'), [false, [['talk', 1]]])
  assert.deepEqual(await ask('xylophonist'), [false, []])
  // Talk's own search goes by the same letters
  assert.equal((await api(`/chat/find?q=${encodeURIComponent('strasse lodz')}`)).body.messages.length, 1)
})
