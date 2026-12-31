// Whiteboards from end to end: the real web API, steward and helper (the container runtime faked), the real board service
// with the whiteboards behind it, and for each creature the real engine and its own tools, with a fake model.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, readdirSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '../../engine/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js'
import { InMemoryTransport } from '../../engine/node_modules/@modelcontextprotocol/sdk/dist/esm/inMemory.js'
import { fakeAdapter } from '../../engine/src/adapter/fake.ts'
import { Brain } from '../../engine/src/brain.ts'
import { chatFrom, Rooms } from '../../engine/src/chat.ts'
import { fakeClock } from '../../engine/src/clock.ts'
import { loadConfig } from '../../engine/src/config.ts'
import { openBrainDb } from '../../engine/src/db.ts'
import { openJournal } from '../../engine/src/journal.ts'
import { Life } from '../../engine/src/life.ts'
import { selfTools } from '../../engine/src/selftools.ts'
import { Barred, type Gate } from '../src/access-gate.ts'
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
import { whiteboardForCreature } from '../src/whiteboard-serve.ts'
import { Whiteboards } from '../src/whiteboards.ts'
import { containerWorld } from './fixtures/container.ts'
import { lifeWorld } from './fixtures/life.ts'

const MINUTE = 60_000

async function world() {
  const c = containerWorld()
  const { e, now } = lifeWorld()
  const { keeperData } = c.roots
  writeSetup(keeperData, { setupDone: true, passwordChanged: true, choices: {} })
  const one: helper.HelperEnv = { dataDir: e.dataDir, backupDir: e.backupDir, creatureHome: e.creatureHome, service: () => {}, isEnabled: () => true, clock: e.clock, owner: e.owner, life: { keeperData, livesDir: e.livesDir, ops: e.ops } }
  const steward = makeSteward({ roots: c.roots, host: c.host, one, clock: e.clock, owner: () => e.owner })
  for (const runtime of ['bare', 'container']) {
    assert.equal((await steward.handle({ do: 'creature-new', runtime, lifespanDays: null, mode: 'with' })).ok, true)
    await helper.lastBirth
  }
  const web = await startWeb({ port: 0, host: '127.0.0.1', passwordHash: hashPassword('pw'), clock: e.clock,
    ...localWeb({ keeperData, creatureData: e.dataDir, socketPath: '/nonexistent', creatureUid: e.owner.uid, roots: c.roots, send: (cmd, creature) => steward.handle(creature === undefined ? cmd : { ...cmd, creature }) }) })
  const people = peopleHere(c.roots, e.dataDir, true, e.clock)
  const board = new Board(join(keeperData, 'board', 'board.db'), e.clock)
  const chat = new Chat(join(keeperData, 'board', 'chat.db'), e.clock, people)
  // two processes, two connections to the same file: the page's own is made by startWeb
  const whiteboards = new Whiteboards(join(keeperData, 'board', 'whiteboards.db'), e.clock, people, (to, d) => chat.tellBoard(to, d))
  /** what the person set on the Access page: nothing, or that one must ask before it writes */
  const asks = new Set<number>()
  const access = async (id: number): Promise<Gate> => ({
    need: async (act) => { if (asks.has(id) && act !== 'whiteboard:read') throw new Barred('your person is asked whether you may do that. Nothing was done.') },
    sees: () => true,
  })
  const whiteboard = whiteboardForCreature({ whiteboards, chat, access })
  const dataOf = (id: number) => (id === 1 ? e.dataDir : pathsOf(c.roots, id).data)
  const s = await startBoardServer({ board, port: 0, host: '127.0.0.1', creatureOf: creatureOfToken(keeperData), nameOf: people.name, also: async (id, req, res) => await chatForCreature(chat, id, req, res) || await whiteboard(id, req, res) })
  const base = `http://127.0.0.1:${web.port}`, url = `http://127.0.0.1:${s.port}`
  const cookie = (await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"pw"}' })).headers.get('set-cookie')!.split(';')[0]!
  const call = async (method: string, path: string, body?: unknown, more: Record<string, string> = {}) => {
    const r = await fetch(`${base}/api${path}`, { method, headers: { cookie, origin: base, ...more, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: r.status, ...(await r.json() as any) }
  }

  const alone = new Set<number>()
  function creature(id: number, name: string) {
    const dataDir = dataOf(id), home = join(id === 1 ? e.creatureHome : pathsOf(c.roots, id).home, 'home')
    mkdirSync(home, { recursive: true })
    const inbox = join(dataDir, 'control', 'inbox')
    mkdirSync(inbox, { recursive: true })
    const token = ensureToken(keeperData, id)
    const clock = fakeClock(now.t), journal = openJournal(dataDir, clock), brain = new Brain(openBrainDb(dataDir, clock), clock, journal)
    brain.setState('name', name)
    const client = chatFrom(url, token)!, rooms = new Rooms(brain, client, clock, journal)
    const config = () => ({ ...loadConfig(dataDir, {}), homeDir: home, timeZone: 'UTC' })
    const prompts: string[] = []
    const step = async (req: any) => {
      prompts.push(req.prompt)
      brain.rest(req.wakeId, { note: 'rested', nextWakeAt: clock.now() + 24 * 60 * MINUTE, deepNext: false })
      return [{ type: 'text' as const, text: 'ok' }]
    }
    const life = new Life({ brain, chat: client, whiteboards: true, adapter: fakeAdapter(Array(30).fill(step)), config, clock, journal, body: { memoryMb: 4096, diskFreeMb: 20_000, cpus: 4, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null }, onState: () => {} })
    const mcp = async () => {
      // as main.ts starts its tools
      Object.assign(process.env, { WHITEBOARD_URL: url, WHITEBOARD_TOKEN: token, ...(alone.has(id) ? { WHITEBOARD_ALONE: '1' } : {}) })
      const server = selfTools(brain, config(), clock, brain.lastWakes(1)[0]!.id, null, client)
      delete process.env.WHITEBOARD_URL; delete process.env.WHITEBOARD_TOKEN; delete process.env.WHITEBOARD_ALONE
      const [a, b] = InMemoryTransport.createLinkedPair(), cl = new Client({ name: 't', version: '0' })
      await Promise.all([server.connect(a), cl.connect(b)])
      return cl
    }
    return { brain, home,
      tool: async () => (await (await mcp()).listTools()).tools.find((t) => t.name === 'whiteboard'),
      use: async (args: Record<string, unknown>) => { const r = await (await mcp()).callTool({ name: 'whiteboard', arguments: args }) as any; return { error: r.isError === true, text: r.content[0].text as string } },
      /** a minute goes by: its engine takes what came, and wakes if there is a reason; returns what it was told */
      async minute(): Promise<string> {
        now.t += MINUTE
        clock.advance(now.t - clock.now())
        brain.setState('aliveAt', String(now.t))
        for (const f of readdirSync(inbox)) utimesSync(join(inbox, f), new Date(now.t - 5000), new Date(now.t - 5000))
        const n = prompts.length
        if (brain.state('chat') === '1') await rooms.ask(inbox)
        await life.tick(); await life.settled()
        await rooms.ask(inbox)
        return prompts.slice(n).join('\n')
      } }
  }
  return { call, base, creature, asks, alone: async (id: number) => { alone.add(id); assert.equal((await steward.handle({ do: 'creature-mode', mode: 'alone', creature: id })).ok, true) }, close: async () => { await web.close(); await s.close(); whiteboards.close(); chat.close(); board.close() } }
}

type C = ReturnType<Awaited<ReturnType<typeof world>>['creature']>
let w: Awaited<ReturnType<typeof world>>, alba: C, moss: C, id: number
before(async () => {
  w = await world()
  alba = w.creature(1, 'Alba'); moss = w.creature(2, 'Moss')
})
after(() => w.close())

test('a new one is told of its whiteboard, once, and not of a canvas', async () => {
  const first = await alba.minute()
  assert.match(first, /You have a whiteboard of your own/)
  assert.doesNotMatch(first, /canvas/)
  await moss.minute()
  for (const c of [alba, moss]) c.brain.setState('chat', '1')
})

test('the person makes a whiteboard and asks; who is asked wakes and works on it', async () => {
  const made = await w.call('POST', '/whiteboards', { title: 'The Lighthouse Keeper', about: 'a short film', team: [1, 2] })
  assert.equal(made.status, 200)
  id = made.whiteboard.id
  assert.deepEqual(made.whiteboard.members.map((m: any) => m.creature), [1, 2])
  assert.equal(await alba.minute(), '', 'being put on one wakes nobody')
  await moss.minute()
  const asked = await w.call('POST', `/whiteboards/${id}/ask`, { text: '@Moss draw the story as three acts' })
  assert.deepEqual(asked.told, [2])
  assert.equal(await alba.minute(), '')
  const woke = await moss.minute()
  assert.match(woke, /You woke because of: what your person wrote to you on a whiteboard/)
  assert.match(woke, /Your person asks you on the whiteboard "The Lighthouse Keeper": @Moss draw the story as three acts/)

  assert.match((await moss.use({ do: 'list' })).text, new RegExp(`${id}: "The Lighthouse Keeper" with Alba, 0 things`))
  const sec = await moss.use({ do: 'put', board: id, kind: 'section', title: 'Story structure' })
  const n = Number(/as number (\d+)/.exec(sec.text)![1])
  const ids: number[] = []
  for (const act of ['Act 1: the storm', 'Act 2: the stranger', 'Act 3: the light']) ids.push(Number(/as number (\d+)/.exec((await moss.use({ do: 'put', board: id, kind: 'shape', text: act, in: n })).text)![1]))
  assert.match((await moss.use({ do: 'put', board: id, kind: 'line', from: ids[0], to: ids[1] })).text, /The arrow is there/)
  await moss.use({ do: 'put', board: id, kind: 'line', from: ids[1], to: ids[2] })
  writeFileSync(join(moss.home, 'tower.png'), 'not really a picture')
  const pic = await moss.use({ do: 'put', board: id, kind: 'picture', file: 'tower.png', caption: 'The tower' })
  assert.equal(pic.error, false, pic.text)
  assert.match((await moss.use({ do: 'put', board: id, kind: 'line', from: ids[0], to: 999 })).text, /from one thing on this whiteboard to another/)
  assert.match((await moss.use({ do: 'ready', board: id, thing: n, note: 'three acts' })).text, /ready for them/)

  const v = (await w.call('GET', `/whiteboards/${id}`)).whiteboard
  assert.deepEqual(v.items.map((i: any) => i.kind), ['section', 'shape', 'shape', 'shape', 'line', 'line', 'picture'])
  assert.equal(v.waiting, 1)
  assert.equal(v.fresh, 8)
  assert.deepEqual(v.here.map((h: any) => h.name), ['Moss'])
  const file = v.items.at(-1).data.file
  assert.equal((await w.call('GET', `/whiteboards/${id}?cursor=${v.cursor}`)).whiteboard.cursor, v.cursor, 'somebody is here, so it is given again')
  assert.match(file, /^[a-f0-9]{24}$/)
  // Alba reads what lies there in words
  const told = (await alba.use({ do: 'look', board: id })).text
  assert.match(told, /Section \[1\] "Story structure".*\(said to be ready; your person has not answered yet\):\n  \[2\] box: Act 1: the storm/)
  assert.match(told, /arrow from 2 to 3/)
})

test('an agent writes an app as a page in its home; it runs closed in, at an address only the app itself is given', async () => {
  mkdirSync(join(moss.home, 'apps'), { recursive: true })
  writeFileSync(join(moss.home, 'apps', 'tide.html'), '<!doctype html><h1>Tide clock</h1><script>document.title = "one"</script>')
  assert.match((await moss.use({ do: 'put', board: id, kind: 'app', title: 'Tide clock' })).text, /needs file/)
  assert.match((await moss.use({ do: 'put', board: id, kind: 'app', title: 'Tide clock', file: '../../etc/passwd' })).text, /a file in your home/)
  const put = await moss.use({ do: 'put', board: id, kind: 'app', title: 'Tide clock', file: 'apps/tide.html' })
  assert.match(put.text, /The app is there, as number \d+.*closed in/)
  const n = Number(/as number (\d+)/.exec(put.text)![1])
  writeFileSync(join(moss.home, 'apps', 'tide.html'), '<!doctype html><h1>Tide clock, with the moon</h1>')
  assert.match((await moss.use({ do: 'change', board: id, thing: n, file: 'apps/tide.html' })).text, /The app is at version 2/)
  assert.match((await alba.use({ do: 'look', board: id, thing: n })).text, /version 2\. Nothing was kept in it yet\.\nIts page:\n<!doctype html><h1>Tide clock, with the moon/)
  const item = (await w.call('GET', `/whiteboards/${id}`)).whiteboard.items.find((i: any) => i.id === n)
  assert.deepEqual(item.data, { title: 'Tide clock', version: 2, size: 49, kept: 0 })
  // only from the app itself
  assert.equal((await w.call('POST', `/whiteboards/${id}/items/${n}/live`, {}, { origin: 'http://elsewhere.test' })).status, 403)
  const live = await w.call('POST', `/whiteboards/${id}/items/${n}/live`, {})
  assert.match(live.url, /^\/canvas\/[0-9a-f]{32}\/2\/index\.html$/)
  const page = await fetch(w.base + live.url, { headers: { 'sec-fetch-dest': 'iframe' } })
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-security-policy')!, /connect-src 'none'.*sandbox allow-scripts/)
  assert.match(await page.text(), /with the moon/)
  assert.equal((await fetch(w.base + live.url, { headers: { 'sec-fetch-dest': 'document' } })).status, 404, 'never as a page of its own')
  const first = await w.call('POST', `/whiteboards/${id}/items/${n}/live?version=1`, {})
  assert.match(await (await fetch(w.base + first.url, { headers: { 'sec-fetch-dest': 'iframe' } })).text(), /document.title = "one"/)
  assert.equal((await w.call('POST', `/whiteboards/${id}/items/1/live`, {})).status, 404)
  // what the person makes in it is kept, and its maker reads it and changes it
  assert.deepEqual((await w.call('GET', `/whiteboards/${id}/items/${n}/state`)).state, null)
  assert.equal((await w.call('PUT', `/whiteboards/${id}/items/${n}/state`, { state: { hand: 3.5 } })).rev, 1)
  assert.match((await moss.use({ do: 'look', board: id, thing: n })).text, /kept \(its state, as JSON\):\n\{"hand":3.5\}/)
  assert.match((await moss.use({ do: 'change', board: id, thing: n, state: '{"hand": 6}' })).text, /Kept\. An app that runs gets it at once/)
  assert.match((await moss.use({ do: 'change', board: id, thing: n, state: '{hand' })).text, /could not be read as JSON/)
  const kept = await w.call('GET', `/whiteboards/${id}/items/${n}/state`)
  assert.deepEqual([kept.state, kept.rev], [{ hand: 6 }, 2])
  assert.equal((await w.call('GET', `/whiteboards/${id}`)).whiteboard.items.find((i: any) => i.id === n).data.kept, 2)
})

test('comments go both ways; only the person wakes somebody', async () => {
  await alba.minute(); await moss.minute()
  const c = await alba.use({ do: 'comment', board: id, thing: 3, text: 'Who is the stranger?', asks: true })
  assert.match(c.text, /thread (\d+)\. It waits for your person/)
  const t = Number(/thread (\d+)/.exec(c.text)![1])
  assert.equal(await moss.minute(), '', 'what another one writes wakes nobody')
  assert.equal((await w.call('GET', '/whiteboards')).whiteboards[0].waiting, 2)
  assert.equal((await w.call('POST', `/whiteboards/${id}/comments`, { thread: t, text: 'The keeper’s daughter.' })).status, 200)
  assert.match(await alba.minute(), /Your person commented on a shape "Act 2: the stranger" \(number 3\) of the whiteboard "The Lighthouse Keeper" \(thread \d+\): The keeper’s daughter\./)
  // a comment that names nobody wakes the one whose thing it is, who answers in the same thread
  const own = await moss.use({ do: 'put', board: id, kind: 'doc', title: 'Opening', text: 'The lamp turns.' }), doc = Number(/number (\d+)/.exec(own.text)![1])
  await alba.minute(); await moss.minute()
  const said = await w.call('POST', `/whiteboards/${id}/comments`, { item: doc, text: 'Too short.' })
  assert.deepEqual([said.status, said.told, 'told' in said.thread], [200, [2], false])
  const heard = await moss.minute(), at = /board: (\d+), thread: (\d+)\./.exec(heard)!
  assert.match(heard, /document "Opening"[^]*: Too short\./)
  assert.match((await moss.use({ do: 'comment', board: Number(at[1]), thread: Number(at[2]), text: 'Longer now.' })).text, /in thread/)
  assert.deepEqual((await w.call('GET', `/whiteboards/${id}`)).whiteboard.threads.find((x: any) => x.id === said.thread.id).words.map((x: any) => x.text), ['Too short.', 'Longer now.'])
  assert.equal((await w.call('DELETE', `/whiteboards/${id}/items/${doc}`)).status, 200)
  await alba.minute(); await moss.minute()
  // the person answers what is ready: the one who said so wakes
  assert.equal((await w.call('POST', `/whiteboards/${id}/items/1/answer`, { ok: false, text: 'Act 2 needs a turn' })).status, 200)
  assert.match(await moss.minute(), /they ask for changes: Act 2 needs a turn/)
  assert.equal((await w.call('GET', '/whiteboards')).whiteboards[0].waiting, 0)
})

test('what waits on a whiteboard is in the one list of what needs the person, and answered there', async () => {
  await alba.minute(); await moss.minute()
  const waits = async () => { const n = await w.call('GET', '/needs'); return { n, l: n.creatures.flatMap((c: any) => c.reasons.flatMap((r: any) => (r.waits ?? []).map((x: any) => ({ who: c.id, ...x })))) } }
  assert.deepEqual((await waits()).l, [])
  await moss.use({ do: 'ready', board: id, thing: 1, note: 'two ideas' })
  await alba.use({ do: 'comment', board: id, thing: 3, text: 'Rain or snow?', asks: true })
  const { n, l } = await waits(), ready = l.find((x: any) => x.who === 2), asked = l.find((x: any) => x.who === 1)
  assert.deepEqual([ready.text, ready.why, ready.answer, ready.needsWhy, ready.whiteboard], ['“Story structure” is ready for you.', 'two ideas', 'yes', true, { id, title: 'The Lighthouse Keeper', item: 1 }])
  assert.deepEqual([asked.text, asked.answer, asked.whiteboard.item, n.count, n.yes], ['Rain or snow?', 'words', 3, 2, 1])
  // put off until tomorrow, and had back
  for (const later of [1, Date.now() + 9 * 86_400_000, 'x']) assert.equal((await w.call('POST', `/needs/${ready.id}`, { later })).status, 400)
  assert.equal((await w.call('POST', '/needs/s9-9-9', { later: ready.at + 86_400_000 })).status, 409)
  const off = await w.call('POST', `/needs/${ready.id}`, { later: ready.at + 86_400_000 })
  assert.deepEqual([off.status, off.needs.counts.asks, off.needs.later], [200, 1, [{ id: ready.id, until: ready.at + 86_400_000 }]])
  assert.equal((await w.call('POST', `/needs/${ready.id}`, { later: null })).needs.counts.asks, 2)
  // answered
  assert.equal((await w.call('POST', `/needs/${asked.id}`, { text: ' ' })).status, 400)
  assert.equal((await w.call('POST', `/needs/${asked.id}`, { text: 'Snow' })).needs.counts.asks, 1)
  assert.match(await alba.minute(), /Snow/)
  assert.equal((await w.call('POST', `/needs/${ready.id}`, { yes: false })).status, 400)
  assert.equal((await w.call('POST', `/needs/${ready.id}`, { yes: true })).needs.counts.asks, 0)
  assert.match(await moss.minute(), /it looks good/)
  assert.equal((await w.call('POST', `/needs/${ready.id}`, { yes: true })).status, 409)
})

test('what the person set on the Access page holds, and nobody reaches a whiteboard it is not on', async () => {
  w.asks.add(2)
  const r = await moss.use({ do: 'put', board: id, kind: 'note', text: 'later' })
  assert.equal(r.error, true)
  assert.match(r.text, /your person is asked/)
  assert.equal((await moss.use({ do: 'look', board: id })).error, false)
  w.asks.delete(2)
  // its own: the other one does not find it
  const own = (await w.call('GET', '/whiteboards/own/1')).whiteboard
  assert.equal(own.title, 'Alba’s own')
  assert.match((await alba.use({ do: 'put', kind: 'note', text: 'only mine' })).text, /It is there, as number/)
  assert.match((await moss.use({ do: 'look', board: own.id })).text, /no such whiteboard/)
  assert.match((await moss.use({ do: 'put', board: own.id, kind: 'note', text: 'x' })).text, /no such whiteboard/)
  assert.equal((await w.call('GET', `/whiteboards/${own.id}`)).whiteboard.items.length, 1)
  assert.equal((await w.call('PATCH', `/whiteboards/${own.id}`, { add: [2] })).status, 409)
  assert.equal((await w.call('GET', '/whiteboards/99')).status, 404)
})

test('one that lives on its own keeps a whiteboard of its own; it knows of no other, and its person only looks', async () => {
  await w.alone(2)
  const tools = await moss.tool()
  assert.doesNotMatch(JSON.stringify(tools), /others|team|"board"/)
  assert.match((await moss.use({ do: 'put', kind: 'note', text: 'by myself' })).text, /It is there, as number/)
  assert.match((await moss.use({ do: 'look' })).text, /by myself/)
  assert.match((await moss.use({ do: 'list' })).text, /^Your whiteboard:/)
  assert.match((await moss.use({ do: 'new', title: 'With Alba', team: [1] })).text, /you have one whiteboard, your own/)
  // the one it was on with Alba is not there for it any more, whatever it sends
  assert.doesNotMatch((await moss.use({ do: 'list' })).text, /\n.*\n/)
  assert.ok(!(await w.call('GET', `/whiteboards/${id}`)).whiteboard.members.some((m: any) => m.creature === 2))
  const own = (await w.call('GET', '/whiteboards/own/2')).whiteboard
  assert.equal(own.watched, true)
  assert.ok((await w.call('GET', `/whiteboards/${own.id}`)).whiteboard.items.some((i: any) => i.data.text === 'by myself'))
  assert.equal((await w.call('POST', `/whiteboards/${own.id}/items`, { kind: 'note', text: 'hello' })).status, 409)
  assert.equal((await w.call('POST', `/whiteboards/${own.id}/ask`, { text: 'draw more' })).status, 409)
  // and it is offered for no whiteboard with others
  assert.equal((await w.call('POST', '/whiteboards', { title: 'Two', team: [1, 2] })).status, 409)
})
