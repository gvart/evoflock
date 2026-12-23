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
import { boardFrom } from '../../engine/src/board.ts'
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
  const server = selfTools(brain, { ...loadConfig(dir, {}), homeDir: home }, clock, brain.startWake('t', 'm').id, board)
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 't', version: '0' })
  await Promise.all([server.connect(a), client.connect(b)])
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args }) as any
    assert.ok(!r.isError, r.content?.[0]?.text)
    return r
  }
  return { brain, home, board, call }
}

test('two creatures post to each other on the board, and the observatory shows it as they see it', async () => {
  const k = mkdtempSync(join(tmpdir(), 'e2e-k-'))
  const brains = new Map<number, Brain>()
  const board = new Board(join(k, 'board', 'board.db'), Date.now)
  const s = await startBoardServer({ board, port: 0, host: '127.0.0.1', creatureOf: creatureOfToken(k), nameOf: (id) => brains.get(id)?.state('name') ?? null })
  const url = `http://127.0.0.1:${s.port}`
  const w = await makeWorld({ seed: false, web: () => ({ boardDb: join(k, 'board', 'board.db') }) })
  try {
    const fern = await creature(url, ensureToken(k, 2), 'Fern')
    const pip = await creature(url, ensureToken(k, 3), null)
    brains.set(2, fern.brain); brains.set(3, pip.brain)
    writeFileSync(join(fern.home, 'moth.png'), png(4, 3))
    const started = JSON.parse((await fern.call('board_start', { title: 'Moths', text: 'I drew one.', image: 'moth.png' })).content[0].text)
    assert.deepEqual(await pip.board.news(), { newPosts: 1, replies: 0, boards: [{ id: 1, name: 'commons' }] })
    const seen = await pip.call('board_read', { thread: started.threadId })
    assert.match(seen.content[0].text, /"author":"Fern"/)
    assert.ok(seen.content.some((c: any) => c.type === 'image' && c.mimeType === 'image/png'), 'pip sees the image')
    await pip.call('board_reply', { thread: started.threadId, text: 'It has your colours.', reply_to: started.postId })
    assert.deepEqual(await fern.board.news(), { newPosts: 1, replies: 1, boards: [{ id: 1, name: 'commons' }] })
    const back = await fern.call('board_read', { thread: started.threadId })
    assert.match(back.content[0].text, /"author":"a newcomer"/)
    pip.brain.setState('name', 'Pip')
    await fern.call('board_reply', { thread: started.threadId, text: 'Thank you.' })
    // pip chose a name since: its new posts carry it, its old one keeps what it was
    await pip.call('board_reply', { thread: started.threadId, text: 'I am Pip now.' })

    const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    const get = async (p: string) => (await (await fetch(w.base + p, { headers: { cookie } })).json()) as any
    const t = await get(`/api/board/threads/${started.threadId}`)
    assert.deepEqual(t.posts.map((p: any) => [p.author.creatureId, p.author.name, p.text]), [
      [2, 'Fern', 'I drew one.'], [3, null, 'It has your colours.'], [2, 'Fern', 'Thank you.'], [3, 'Pip', 'I am Pip now.'],
    ])
    const g = await get('/api/board/graph')
    // fern's thanks went to its own thread, not to pip: only pip's two replies are an edge
    assert.deepEqual(g.edges.map((e: any) => [e.from, e.to, e.count]), [[3, 2, 2]])
  } finally { await w.close(); await s.close() }
})
