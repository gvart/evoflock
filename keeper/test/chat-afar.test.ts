// The one chat with creatures of a paired host: an observatory and a host agent on this machine's ports, both real but for
// the container runtime, and for the creatures there the engine's own chat and brain.
import { NOBODY } from '../src/about-me.ts'
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { Brain } from '../../engine/src/brain.ts'
import { chatFrom, heardIn, Rooms } from '../../engine/src/chat.ts'
import { fakeClock } from '../../engine/src/clock.ts'
import { openBrainDb } from '../../engine/src/db.ts'
import { openJournal } from '../../engine/src/journal.ts'
import { Afar, chatFromAfar, lifeHeaders, withAfar } from '../src/afar.ts'
import { agentTls, forgetAgent, pairAgent, readAgent, startBoardProxy } from '../src/agent.ts'
import { Board } from '../src/board.ts'
import { remoteAuthor, remoteId, remoteName, startBoardServer } from '../src/board-server.ts'
import { creatureOfToken, ensureToken } from '../src/board-tokens.ts'
import { Chat } from '../src/chat.ts'
import { peopleHere } from '../src/chat-serve.ts'
import { pathsOf } from '../src/creatures.ts'
import { Federation } from '../src/federation.ts'
import * as helper from '../src/helper.ts'
import { localWeb } from '../src/local-web.ts'
import { nameReader } from '../src/names.ts'
import { Hosts } from '../src/pairing.ts'
import { writeSetup } from '../src/setup.ts'
import { makeSteward } from '../src/steward.ts'
import { boardServerCert } from '../src/tls.ts'
import { hashPassword, startWeb } from '../src/web.ts'
import { containerWorld } from './fixtures/container.ts'
import { lifeWorld } from './fixtures/life.ts'
import { PASSWORD } from './fixtures/seed.ts'

const freePort = () => new Promise<number>((resolve) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => resolve(p)) }) })
const birth = { do: 'creature-new', lifespanDays: null, mode: 'with' }

/** A machine with creatures in containers, under a real steward. */
async function machine(names: string[]) {
  const c = containerWorld(), { e, now } = lifeWorld()
  writeSetup(c.roots.keeperData, { setupDone: true, passwordChanged: true, choices: {} })
  const one: helper.HelperEnv = { dataDir: e.dataDir, backupDir: e.backupDir, creatureHome: e.creatureHome, service: () => {}, isEnabled: () => true, clock: e.clock, owner: e.owner, life: { keeperData: c.roots.keeperData, livesDir: e.livesDir, ops: e.ops } }
  const steward = makeSteward({ roots: c.roots, host: c.host, one, clock: e.clock, owner: () => e.owner })
  const brains = new Map<number, Brain>()
  for (const name of names) {
    const r = await steward.handle({ ...birth, runtime: 'container' })
    assert.equal(r.ok, true, r.error)
    await helper.lastBirth
    const data = pathsOf(c.roots, r.creatureId!).data, clock = fakeClock(now.t + 30_000), brain = new Brain(openBrainDb(data, clock), clock, openJournal(data, clock))
    brain.setState('name', name)
    mkdirSync(join(data, 'control', 'inbox'), { recursive: true })
    brains.set(r.creatureId!, brain)
  }
  const web = localWeb({ keeperData: c.roots.keeperData, creatureData: e.dataDir, socketPath: '/nonexistent', creatureUid: e.owner.uid, roots: c.roots, bareHost: false, send: (cmd, creature) => steward.handle(creature === undefined ? cmd : { ...cmd, creature }) })
  return { roots: c.roots, dataDir: e.dataDir, now, steward, brains, web, people: peopleHere(c.roots, e.dataDir, false, () => now.t) }
}

async function world() {
  const obs = await machine(['Alba', 'Moss']), far = await machine(['Fjord', 'Skerry'])
  const clock = () => obs.now.t, k = obs.roots.keeperData
  const hosts = new Hosts(k, clock, { boardPort: 0 }), fed = new Federation(hosts, clock)
  const web = await startWeb({ port: 0, host: '127.0.0.1', passwordHash: hashPassword(PASSWORD), clock, ...obs.web, federation: { hosts, fed } })
  // the board service, as main-board.ts puts it together
  const board = new Board(join(k, 'board', 'board.db'), clock), afar = new Afar(k, clock, hosts)
  const chat = new Chat(join(k, 'board', 'chat.db'), clock, withAfar(obs.people, afar.people))
  const fedBoard = await startBoardServer({ board, port: 0, host: '127.0.0.1', creatureOf: () => null, nameOf: () => null, tls: boardServerCert(join(k, 'tls')), who: (req) => remoteAuthor(k, hosts, req), also: chatFromAfar(chat, afar, remoteName) })
  ;(hosts as any).o.boardPort = fedBoard.port
  const base = `http://127.0.0.1:${web.port}`
  const cookie = (await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${base}/api${path}`, { method, headers: { cookie, origin: base, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: r.status, ...(await r.json() as any) }
  }
  const upload = async (name: string, data: Buffer) => (await (await fetch(`${base}/api/chat/files?name=${name}`, { method: 'POST', headers: { cookie, origin: base, 'content-type': 'application/octet-stream' }, body: new Uint8Array(data) })).json() as any).file

  // the host agent
  const dir = join(far.roots.keeperData, 'agent'), port = await freePort(), pinned = { life: true }
  await pairAgent(dir, { observatory: base, code: (await call('POST', '/hosts/pair', {})).code, url: `https://127.0.0.1:${port}`, name: 'attic' })
  const startAgent = () => startWeb({ port, host: '127.0.0.1', passwordHash: '', clock: () => far.now.t, ...far.web, boardDb: undefined, mtls: { ...agentTls(dir)!, peer: () => readAgent(dir)?.clientFingerprint ?? null, forget: () => forgetAgent(dir) } })
  let agent = await startAgent()
  const proxy = await startBoardProxy({ dir, port: 0, host: '127.0.0.1', creatureOf: creatureOfToken(far.roots.keeperData), nameOf: nameReader(far.roots, far.dataDir), lifeOf: (n) => (pinned.life ? far.people.life(n) : undefined) })

  /** A creature there: its engine's client, and all it was ever given. */
  const there = (n: number) => {
    const brain = far.brains.get(n)!, client = chatFrom(`http://127.0.0.1:${proxy.port}`, ensureToken(far.roots.keeperData, n))!, clock = fakeClock(far.now.t)
    const inbox = join(pathsOf(far.roots, n).data, 'control', 'inbox')
    const got: string[] = []
    const spy = { ...client, next: async (a: number, r: number) => { const v = await client.next(a, r); got.push(JSON.stringify(v)); return v } }
    return { brain, client, got, inbox, ask: async () => { await new Rooms(brain, spy, clock, openJournal(pathsOf(far.roots, n).data, clock)).ask(inbox) }, heard: (room: number) => heardIn(brain.db, room, 1e9, 50) }
  }
  const later = () => { obs.now.t += 60_000; far.now.t = obs.now.t }
  return { obs, far, hosts, fed, chat, afar, k, call, upload, there, later, pinned, base, cookie,
    away: () => agent.close(), back: async () => { agent = await startAgent() },
    close: async () => { await agent.close(); await proxy.close(); await web.close(); await fedBoard.close(); chat.close(); afar.close(); board.close() } }
}

let w: Awaited<ReturnType<typeof world>>, alba = 0, moss = 0, fjord = 0, skerry = 0, room = 0
before(async () => {
  w = await world()
  ;[alba, moss] = [...w.obs.brains.keys()] as [number, number]
  ;[fjord, skerry] = [...w.far.brains.keys()] as [number, number]
  w.later()
  await w.fed.poll()
})
after(() => w.close())
const said = async (id: number) => (await w.call('GET', `/chat/rooms/${id}/messages`)).messages.filter((m: any) => m.kind === 'said')

test('a room with one of this machine and one of a paired host: words and files both ways', async () => {
  const all = await w.call('GET', '/chat')
  assert.deepEqual(all.creatures.map((c: any) => [c.id, c.name, c.host, c.away]), [[alba, 'Alba', undefined, undefined], [moss, 'Moss', undefined, undefined], [`h1:${fjord}`, 'Fjord', 'h1', false], [`h1:${skerry}`, 'Skerry', 'h1', false]])
  assert.deepEqual((await w.call('POST', '/chat/strangers', { members: [alba, `h1:${fjord}`] })).strangers, [[alba, `h1:${fjord}`]])
  const made = await w.call('POST', '/chat/rooms', { name: 'kitchen', members: [alba, `h1:${fjord}`] })
  assert.equal(made.ok, true, made.error)
  room = made.room.id
  assert.deepEqual(made.room.members.map((m: any) => [m.creature, m.name, m.hears]), [[alba, 'Alba', false], [`h1:${fjord}`, 'Fjord', false]])
  // another room on the same observatory, that nobody there is in
  const other = await w.call('POST', '/chat/rooms', { name: 'cellar', members: [moss] })
  await w.call('POST', `/chat/rooms/${other.room.id}/messages`, { text: 'the secret stair' })

  const big = Buffer.alloc(9_000_000, 7), file = await w.upload('tea.bin', big)
  assert.equal((await w.call('POST', `/chat/rooms/${room}/messages`, { text: 'tea?', files: [file.id], ask: ['yes', 'no'] })).ok, true)
  const f = w.there(fjord), s = w.there(skerry)
  await f.ask(); await s.ask()
  assert.match(f.heard(1).join('\n'), /let you into the room "kitchen", where "Alba" is too[^]*In "kitchen", your person: tea\?/)
  // larger than a post on the board may be, and whole
  const got = await f.client.file(file.id)
  assert.deepEqual([got.name, Buffer.from(await new Response(got.body).arrayBuffer()).equals(big)], ['tea.bin', true])
  const cake = join(w.k, 'cake.bin')
  writeFileSync(cake, Buffer.alloc(9_000_000, 3))
  const up = await f.client.upload(cake, 'cake.bin')
  assert.equal(up.size, 9_000_000)
  const n = Number(w.far.brains.get(fjord)!.db.prepare("SELECT n FROM heard WHERE kind = 'person'").get()!.n)
  await f.client.answer(n, 'yes'); await f.client.face(n, '🍵')
  await f.client.say(1, 'with cake', [up.id], n)
  w.chat.sayAs(w.chat.me(alba)!, { room: 1, text: 'and jam' })
  await f.ask()
  assert.match(f.heard(1).at(-1)!, /"Alba": "and jam"/)
  const [q, a, b] = await said(room)
  assert.deepEqual([q.faces, q.ask, q.readBy], [[{ face: '🍵', who: [`h1:${fjord}`] }], [{ text: 'yes', who: [`h1:${fjord}`] }, { text: 'no', who: [] }], []])
  assert.deepEqual([a.creature, a.name, a.text, a.files[0].name, b.creature], [`h1:${fjord}`, 'Fjord', 'with cake', 'cake.bin', alba])

  // the one there that is in no room was given nothing, and cannot find out more
  assert.deepEqual(s.got.map((x) => JSON.parse(x)), [{ events: [], seen: 0, more: false, rooms: [], person: NOBODY, tries: [] }])
  await assert.rejects(s.client.say(1, 'x', []), /^Error: no such room$/)
  await assert.rejects(s.client.file(file.id), /^Error: no such file$/)
  await assert.rejects(s.client.face(n, '🍵'), /^Error: no such message$/)
  assert.doesNotMatch(f.got.join('\n'), /Moss|Skerry|cellar|stair/)
})

test('without which life is calling there is no chat, and a new life hears nothing of the one before', async () => {
  const f = w.there(fjord)
  w.pinned.life = false
  assert.equal(await f.client.next(0, 0), 'none', 'an agent from before this')
  w.pinned.life = true
  assert.deepEqual([lifeHeaders(undefined), lifeHeaders(null), lifeHeaders({ id: 3, bornAt: null, alone: true })], [{}, {}, { 'x-creature-life': '3', 'x-creature-alone': '1' }])
  // the host tells of its creatures every half a minute; its calls say it at once
  const id = remoteId(w.k, 'h1', 77), told = (life: number, dead = false) => w.afar.heard('h1', 77, { name: `Life ${life}`, life, dead, alone: false })
  told(1)
  const r = w.chat.openRoom('attic', [id])
  w.chat.say(r, { text: 'only for the first' })
  assert.equal(w.chat.next(w.chat.me(id)!, 0, 0).events.length, 2)
  told(2)
  w.chat.settle()
  told(1, true) // an old answer that was long on its way
  assert.deepEqual([w.chat.me(id), w.afar.people.name(id)], [{ creature: id, life: 2 }, 'Life 2'])
  assert.deepEqual(w.chat.next(w.chat.me(id)!, 0, 0), { events: [], seen: 0, more: false, rooms: [], person: NOBODY, tries: [] })
  assert.deepEqual(w.chat.rooms().find((x) => x.id === r)!.members, [])
  told(2, true)
  assert.equal(w.chat.me(id), null)
})

test('alone with one of a paired host: its words come here, are counted, and are in the list of what needs you', async () => {
  const f = w.there(fjord), one = (await w.call('GET', '/chat')).rooms.find((r: any) => r.creature === `h1:${fjord}`).id
  const sent = await w.call('POST', `/chat/rooms/${one}/messages`, { text: 'how is the attic?', about: 'your day' })
  assert.equal(sent.ok, true, sent.error)
  // as its engine takes it from the inbox
  const { readdirSync } = await import('node:fs'), { readParcel } = await import('../../engine/src/chat.ts')
  const parcel = readParcel(join(f.inbox, readdirSync(f.inbox).find((x) => x.endsWith('.json'))!))!
  assert.deepEqual([parcel.text, parcel.about], ['how is the attic?', 'about: your day'])
  f.brain.receive(parcel.text, parcel)
  const wake = f.brain.startWake('message', 'x')
  f.brain.say('Dusty. Shall I clean it?', wake.id)
  w.later()
  const wrote = async () => (await w.call('GET', '/needs')).creatures.filter((c: any) => c.reasons.some((x: any) => x.kind === 'wrote')).map((c: any) => [c.id, c.host, c.reasons.find((x: any) => x.kind === 'wrote').text])
  assert.deepEqual(await wrote(), [])
  await w.fed.poll()
  assert.deepEqual(await wrote(), [[`h1:${fjord}`, 'h1', 'Dusty. Shall I clean it?']])
  assert.equal((await w.call('GET', '/unread')).talk.byCreature[`h1:${fjord}`], 1)
  assert.deepEqual((await said(one)).map((m: any) => [m.creature, m.text]), [[null, 'how is the attic?'], [`h1:${fjord}`, 'Dusty. Shall I clean it?']], 'not twice')
  // read on the page as it is now; the host is not asked again before the list knows it
  assert.equal((await w.call('POST', '/reads', { talk: `h1:${fjord}` })).ok, true)
  assert.equal((await w.call('GET', '/unread')).talk.byCreature[`h1:${fjord}`], 0)
  assert.equal((await wrote()).length, 1, 'read, but not answered')
  // put aside here; the host is not asked again before the list knows it
  const it = (await w.call('GET', '/needs')).creatures.flatMap((c: any) => c.reasons).find((x: any) => x.kind === 'wrote')
  assert.match(it.id, new RegExp(`^h1:w${fjord}-\\d+$`))
  assert.equal((await w.call('POST', `/needs/${it.id}`, { aside: true })).needs.counts.wrote, 0)
  await w.fed.poll()
  assert.deepEqual(await wrote(), [])
  w.later()
  // what only tells something is news and no more
  f.brain.say('I cleaned it.', wake.id)
  await w.fed.poll()
  const list = await w.call('GET', '/needs')
  assert.deepEqual([await wrote(), list.news.map((n: any) => [n.id, n.reason.text])], [[], [[`h1:${fjord}`, 'I cleaned it.']]])
  w.later()
  f.brain.say('Is anybody there?', wake.id)
  await w.fed.poll()
  assert.equal((await wrote()).length, 1)
  assert.equal((await w.call('POST', `/chat/rooms/${one}/messages`, { text: 'yes' })).ok, true)
  assert.deepEqual(await wrote(), [], 'answered')
})

test('what one wrote before its host was paired is not new', async () => {
  const s = w.there(skerry)
  s.brain.db.prepare("INSERT INTO messages (direction, text, at) VALUES ('out', 'long ago', ?)").run(w.afar.since - 5)
  await w.fed.poll()
  assert.equal((await w.call('GET', '/unread')).talk.byCreature[`h1:${skerry}`], 0)
  assert.deepEqual((await w.call('GET', '/chat/find?q=long')).messages.map((m: any) => m.creature), [`h1:${skerry}`])
})

test('alone with one of a paired host: files go there and come from there, whole', async () => {
  const s = w.there(skerry), one = (await w.call('GET', '/chat')).rooms.find((r: any) => r.creature === `h1:${skerry}`).id
  const big = Buffer.alloc(5_000_000, 9), file = await w.upload('map.bin', big)
  await s.ask()
  const sent = await w.call('POST', `/chat/rooms/${one}/messages`, { text: 'the map', files: [file.id] })
  assert.equal(sent.ok, true, sent.error)
  const { readdirSync } = await import('node:fs'), { readParcel } = await import('../../engine/src/chat.ts')
  const parcel = readParcel(join(s.inbox, readdirSync(s.inbox).find((x) => x.endsWith('.json'))!))!
  assert.deepEqual([parcel.text, parcel.files?.map((f) => f.name)], ['the map', ['map.bin']])
  assert.ok(Buffer.from(await new Response((await s.client.file(parcel.files![0]!.id)).body).arrayBuffer()).equals(big))
  s.brain.receive(parcel.text, parcel)
  const back = join(w.k, 'back.bin'); writeFileSync(back, Buffer.alloc(5_000_000, 4))
  const up = await s.client.upload(back, 'back.bin')
  w.later()
  s.brain.say('Marked it.', s.brain.startWake('message', 'x').id, { files: [up] })
  await w.fed.poll()
  const l = (await said(one)).slice(-2)
  assert.deepEqual(l.map((m: any) => [m.text, m.files.map((f: any) => f.name)]), [['the map', ['map.bin']], ['Marked it.', ['back.bin']]])
  const got = await fetch(`${w.base}/api/chat/files/${l[1].files[0].id}`, { headers: { cookie: w.cookie } })
  assert.deepEqual([got.status, (await got.arrayBuffer()).byteLength], [200, 5_000_000])
})

test('a host that is away: its creature stays in the room and hears it later; one that is removed takes them along', async () => {
  const f = w.there(fjord)
  await w.away()
  await w.fed.poll()
  const all = await w.call('GET', '/chat')
  assert.equal(all.creatures.find((c: any) => c.id === `h1:${fjord}`).away, true)
  assert.equal(all.rooms.find((r: any) => r.id === room).members.length, 2)
  const one = all.rooms.find((r: any) => r.creature === `h1:${fjord}`).id
  assert.equal((await w.call('POST', `/chat/rooms/${one}/messages`, { text: 'are you there?' })).ok, true)
  assert.equal((await said(one)).find((m: any) => m.text === 'are you there?').sending, 'waits', 'it is kept until the host is back')
  assert.equal((await w.call('POST', `/chat/rooms/${room}/messages`, { text: 'see you' })).ok, true)
  await w.back()
  await f.ask()
  assert.match(f.heard(1).at(-1)!, /see you/)

  await w.call('DELETE', '/hosts/h1')
  const left = await w.call('GET', '/chat')
  assert.deepEqual(left.creatures.map((c: any) => c.id), [alba, moss])
  assert.deepEqual(left.rooms.find((r: any) => r.id === room).members.map((m: any) => m.creature), [alba])
  assert.deepEqual(w.chat.next(w.chat.me(alba)!, 0, 0).events.at(-1)!.kind, 'went')
  await assert.rejects(f.client.next(0, 0))
})
