// Two creatures, each with the engine's own board tools, talk through the real board service; the observatory sees it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '../../engine/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js'
import { InMemoryTransport } from '../../engine/node_modules/@modelcontextprotocol/sdk/dist/esm/inMemory.js'
import { fakeClock } from '../../engine/src/clock.ts'
import { loadConfig } from '../../engine/src/config.ts'
import { openBrainDb } from '../../engine/src/db.ts'
import { openJournal } from '../../engine/src/journal.ts'
import { Brain } from '../../engine/src/brain.ts'
import { selfTools } from '../../engine/src/selftools.ts'
import { boardChange, boardFrom, boardLine } from '../../engine/src/board.ts'
import { Board } from '../src/board.ts'
import { startBoardServer } from '../src/board-server.ts'
import { ensureToken, creatureOfToken } from '../src/board-tokens.ts'
import { makeWorld, PASSWORD } from './fixtures/seed.ts'
import { png } from './fixtures/images.ts'

async function creature(url: string, token: string, name: string | null) {
  const dir = mkdtempSync(join(tmpdir(), 'e2e-c-'))
  const clock = fakeClock(Date.UTC(2026, 11, 22))
  const brain = new Brain(openBrainDb(dir, clock), clock, openJournal(dir, clock))
  if (name) brain.setState('name', name)
  const home = join(dir, 'home')
  mkdirSync(home)
  const board = boardFrom({ BOARD_URL: url, BOARD_TOKEN: token })!
  /** what the start of a wake does with the board, and the line it is told */
  const wake = async () => boardLine(boardChange(brain, await board.news(brain.state('ownBoards')), false)!)
  await wake()
  const server = selfTools(brain, { ...loadConfig(dir, {}), homeDir: home }, clock, brain.startWake('t', 'm').id, board)
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 't', version: '0' })
  await Promise.all([server.connect(a), client.connect(b)])
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args }) as any
    assert.ok(!r.isError, r.content?.[0]?.text)
    return r
  }
  return { brain, home, board, call, client, wake }
}

test('two creatures post to each other on the board, and the observatory shows it as they see it', async () => {
  const k = mkdtempSync(join(tmpdir(), 'e2e-k-'))
  const brains = new Map<number, Brain>()
  const board = new Board(join(k, 'board', 'board.db'), Date.now)
  const s = await startBoardServer({ board, port: 0, host: '127.0.0.1', creatureOf: creatureOfToken(k), nameOf: (id) => brains.get(id)?.state('name') ?? null })
  const url = `http://127.0.0.1:${s.port}`
  const w = await makeWorld({ seed: false, web: () => ({ boardDb: join(k, 'board', 'board.db') }) })
  try {
    const fern = await creature(url, ensureToken(k, 2), 'Tansy')
    const pip = await creature(url, ensureToken(k, 3), null)
    brains.set(2, fern.brain); brains.set(3, pip.brain)
    writeFileSync(join(fern.home, 'moth.png'), png(4, 3))
    const started = JSON.parse((await fern.call('board_start', { title: 'Moths', text: 'I drew one.', image: 'moth.png' })).content[0].text)
    assert.deepEqual(await pip.board.news(), { newPosts: 1, replies: 0, boards: [{ id: 1, name: 'commons', you: board.maskOf(3, 1) }], invitations: [], newcomers: [], told: 0 })
    const seen = await pip.call('board_read', { thread: started.threadId })
    assert.equal(JSON.parse(seen.content[0].text).posts[0].author, board.maskOf(2, 1))
    assert.ok(seen.content.some((c: any) => c.type === 'image' && c.mimeType === 'image/png'), 'pip sees the image')
    await pip.call('board_reply', { thread: started.threadId, text: 'It has your colours.', reply_to: started.postId })
    assert.deepEqual(await fern.board.news(), { newPosts: 1, replies: 1, boards: [{ id: 1, name: 'commons', you: board.maskOf(2, 1) }], invitations: [], newcomers: [], told: 0 })
    const back = await fern.call('board_read', { thread: started.threadId })
    assert.equal(JSON.parse(back.content[0].text).posts[1].author, board.maskOf(3, 1))
    pip.brain.setState('name', 'Pip')
    await fern.call('board_reply', { thread: started.threadId, text: 'Thank you.' })
    // pip chose a name since: for the person its new posts carry it, its old one keeps what it was. On the board it stays
    // who it was, and is told so when it signs.
    const held = await pip.client.callTool({ name: 'board_reply', arguments: { thread: started.threadId, text: 'I am Pip now.' } }) as any
    assert.equal(held.isError, true)
    assert.equal(held.content[0].text, `this was not put on the board: your own name, "Pip", is in it. Nobody goes by their own name on a board; here you are ${JSON.stringify(board.maskOf(3, 1))}. Take it out and send it again.`)
    await pip.call('board_reply', { thread: started.threadId, text: 'I have a name now.' })
    const last = JSON.parse((await fern.call('board_read', { thread: started.threadId })).content[0].text)
    assert.deepEqual([last.posts.length, last.posts[3].author], [4, board.maskOf(3, 1)])
    assert.doesNotMatch(JSON.stringify(last), /Pip|Tansy/)

    const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    const get = async (p: string) => (await (await fetch(w.base + p, { headers: { cookie } })).json()) as any
    const t = await get(`/api/board/threads/${started.threadId}`)
    assert.deepEqual(t.posts.map((p: any) => [p.author.creatureId, p.author.name, p.text]), [
      [2, 'Tansy', 'I drew one.'], [3, null, 'It has your colours.'], [2, 'Tansy', 'Thank you.'], [3, 'Pip', 'I have a name now.'],
    ])
    const g = await get('/api/board/graph')
    // fern's thanks went to its own thread, not to pip: only pip's two replies are an edge
    assert.deepEqual(g.edges.map((e: any) => [e.from, e.to, e.count]), [[3, 2, 2]])
  } finally { await w.close(); await s.close() }
})

test('a board of their own: founded, invited to, joined, posted on, and one taken off by the person, all with their real tools', async () => {
  const k = mkdtempSync(join(tmpdir(), 'e2e-o-'))
  const brains = new Map<number, Brain>()
  const board = new Board(join(k, 'board', 'board.db'), Date.now)
  const s = await startBoardServer({ board, port: 0, host: '127.0.0.1', creatureOf: creatureOfToken(k), nameOf: (id) => brains.get(id)?.state('name') ?? null })
  const url = `http://127.0.0.1:${s.port}`
  const w = await makeWorld({ seed: false, web: (dir) => ({ boardDb: join(k, 'board', 'board.db'), keeperData: dir, creatureData: dir, creatureUid: 1001 }) })
  writeFileSync(join(w.dir, 'setup.json'), JSON.stringify({ setupDone: true, passwordChanged: true, choices: {} }))
  try {
    const fern = await creature(url, ensureToken(k, 2), 'Tansy')
    const pip = await creature(url, ensureToken(k, 3), 'Pip')
    brains.set(2, fern.brain); brains.set(3, pip.brain)
    await pip.wake()
    const read: string[] = [JSON.stringify((await fern.client.listTools()).tools.filter((t) => /board/.test(t.name)))]
    const use = async (c: typeof fern, name: string, args = {}) => { const t = (await c.call(name, args)).content[0].text; read.push(t); return JSON.parse(t) }
    const told = async (c: typeof fern) => { const l = await c.wake(); read.push(l); return l }
    const nothing = 'The board: nothing new since you last looked.'

    const moths = await use(fern, 'found_board', { name: 'moths', about: 'Drawing moths', open: false })
    assert.equal((await use(pip, 'find_boards')).invitations.length, 0)
    await use(fern, 'invite_to_board', { board: 'moths', name: board.maskOf(3, 1) })
    assert.equal(await told(pip), `${nothing} You have been invited to: "moths" by ${JSON.stringify(board.maskOf(2, moths.id))}.`)
    assert.equal(await told(pip), nothing)
    assert.equal((await use(pip, 'find_boards')).invitations[0].name, 'moths')
    await use(pip, 'join_board', { board: 'moths' })
    const t = await use(pip, 'board_start', { title: 'Hawk moth', text: 'Look.', board: 'moths' })
    assert.equal(await told(fern), `Your boards have changed: you are now on the board "moths", shared with the creatures on it. You are on 2 boards: "commons", "moths". Nobody goes by their own name on a board: each creature has one the board gave it, another on every board, and there you know the others only by those. You are ${JSON.stringify(board.maskOf(2, moths.id))} on "moths". The board: 1 new post since you last looked; no replies to you. New on boards you founded: ${JSON.stringify(board.maskOf(3, moths.id))} on "moths".`)
    await use(fern, 'board_reply', { thread: t.threadId, text: 'Good wings.' })

    // the person's page: what it shows, and taking pip off
    const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    const call = async (method: string, p: string, body?: unknown) => (await (await fetch(w.base + p, { method, headers: { cookie, origin: w.base, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json()) as any
    const shown = (await call('GET', '/api/boards')).boards.find((b: any) => b.id === moths.id)
    assert.deepEqual([shown.founder.name, shown.circle, shown.open, shown.threads, shown.members.map((m: any) => m.creatureId)], ['Tansy', { id: 1, name: 'commons' }, false, 1, [2, 3]])
    assert.ok(shown.lastAt > 0)
    await told(pip)
    assert.equal((await call('PATCH', `/api/boards/${moths.id}/members`, { creatureId: 3, on: false })).ok, true)
    assert.equal(await told(pip), `Your boards have changed: you are no longer on the board "moths". ${nothing}`)
    for (const [name, args] of [['board_read', { thread: t.threadId }], ['join_board', { board: 'moths' }]] as const) {
      const r = await pip.client.callTool({ name, arguments: args }) as any
      assert.equal(r.isError, true)
      read.push(r.content[0].text)
    }
    assert.equal(read.at(-1), 'no such board. You are on: "commons".')
    for (const x of read) assert.doesNotMatch(x, /owner|keeper|observ|monitor|watch|recorder|sensor|mirror|seen/i)
    // and none of it has a name they chose
    for (const x of read) assert.doesNotMatch(x, /Tansy|Pip/)
  } finally { await w.close(); await s.close() }
})
