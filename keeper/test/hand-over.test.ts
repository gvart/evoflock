import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chat } from '../src/chat.ts'
import { peopleHere } from '../src/chat-serve.ts'
import { pathsOf } from '../src/creatures.ts'
import { finishHandOvers, noteFor } from '../src/hand-over.ts'
import * as helper from '../src/helper.ts'
import { helperClient } from '../src/helper-client.ts'
import { Projects } from '../src/projects.ts'
import { Whiteboards } from '../src/whiteboards.ts'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'

let d: Demo, cookie = ''
before(async () => {
  d = await demo()
  cookie = (await fetch(`${d.base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: DEMO_PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
})
after(() => d.close())
const post = async (path: string, body: unknown, headers: Record<string, string> = { origin: d.base }) => { const r = await fetch(`${d.base}/api${path}`, { method: 'POST', headers: { cookie, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() as any } }
const listed = async (id: number) => ((await (await fetch(`${d.base}/api/creatures`, { headers: { cookie } })).json()) as any).creatures.find((c: any) => c.id === id)

test('a new agent takes over: what was said, goals, files, projects and whiteboards; the one before it is paused', async () => {
  const roots = d.places.roots, people = peopleHere(roots, d.dataOf(1), true, Date.now), at = (f: string) => join(d.keeperData, 'board', f)
  const chat = new Chat(at('chat.db'), Date.now, people), projects = new Projects(at('projects.db'), Date.now, people, () => chat), whiteboards = new Whiteboards(at('whiteboards.db'), Date.now, people, () => {})
  const ask = async (c: any, creature?: number) => d.steward().handle(creature === undefined ? c : { ...c, creature }), finish = () => finishHandOvers({ projects, whiteboards, people, ask, now: Date.now })
  const home = join(pathsOf(roots, 2).home, 'home')
  writeFileSync(join(home, '.env'), 'TOKEN=SENTINEL'); writeFileSync(join(home, 'tokenizer.ts'), 'export {}')
  const before = (await fetch(`${d.base}/api/creatures`, { headers: { cookie } }).then((r) => r.json()) as any).creatures.length

  assert.equal((await post('/hand-over', { creature: 2, files: true }, {})).status, 403, 'not without a page')
  assert.equal((await post('/hand-over', { creature: 99, files: true })).status, 404)
  const no = await post('/hand-over', { creature: 2, files: true })
  assert.match(no.body.error, /nobody is signed in to Claude/)
  assert.equal((await fetch(`${d.base}/api/creatures`, { headers: { cookie } }).then((r) => r.json()) as any).creatures.length, before, 'nobody was made')
  writeFileSync(join(d.places.models, 'claude.env'), `CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-SENTINEL${'A'.repeat(24)}\n`)

  chat.say(chat.roomWith(2), { text: 'Sort my notes, please. The roses matter most.' })
  const p = projects.startOwn({ creature: 2, life: 1 }, { name: 'The garden', about: '', gives: 'A list', steps: [{ title: 'Read them', done: true }, { title: 'Sort them' }, { title: 'Show them' }] }, null).id as number
  const board = whiteboards.create({ title: 'Beds', team: [1, 2] }, null).id, own = whiteboards.ownOf(2)!.id
  assert.ok((await ask({ do: 'access-wb-set', creature: 2, board, level: 1 })).ok)

  const r = await post('/hand-over', { creature: 2, name: 'Fern', files: true })
  assert.equal(r.status, 200, r.body.error)
  const id = r.body.creatureId as number
  assert.equal((await post('/hand-over', { creature: 2, files: true })).status, 409, 'once is enough')
  await helper.lastBirth
  const there = join(pathsOf(roots, id).home, 'home'), note = readFileSync(join(there, 'HANDOVER.md'), 'utf8')
  assert.deepEqual(readdirSync(there).sort(), ['HANDOVER.md', 'notes.md', 'tokenizer.ts'])
  assert.ok(!existsSync(join(d.keeperData, 'handed-2.tar')))
  for (const words of ['# What Moss hands over to you', 'Sort the garden notes', 'still to do: Look at it again', 'The garden: 1 of 3 steps are done', '- Beds', 'The roses matter most.', 'All the garden notes are in one list now.']) assert.ok(note.includes(words), words)
  assert.ok(!note.includes('Start small'), 'what is done is not in it')

  await finish()
  const now = projects.get(p)
  assert.deepEqual([now.lead!.id, now.team.map((w) => w.id), now.steps.map((s) => s.state), now.steps[1]!.who!.id, now.room], [id, [id], ['done', 'ready', 'waits'], id, chat.roomWith(id)])
  assert.equal((await listed(2)).paused, true)
  assert.deepEqual([(await listed(2)).handed, (await listed(id)).handed], [{ to: id }, { from: 2 }])
  assert.deepEqual(whiteboards.list(null).map((b) => [b.id, b.members.map((m) => m.creature)]).sort(), [[board, [1, 2, id]], [own, [2, id]]])
  const level = async (b: number) => (await ask({ do: 'access-wb-on', board: b, creatures: [2, id] })).access!.on!.map((x: any) => x.level)
  assert.deepEqual([await level(board), await level(own)], [[1, 1], [3, 3]])
  const told = chat.next({ creature: id, life: 1 }, 0, 0).events.filter((e) => e.kind === 'work')
  assert.deepEqual(told.map((e) => [e.what, e.step, e.wakes]), [['step', 2, true]])
  await finish()
  assert.equal(projects.handOvers().length, 1, 'and it is done once')
  for (const x of [chat, projects, whiteboards]) x.close()
})

test('the note keeps the newest of a long talk', () => {
  const talk = Array.from({ length: 200 }, (_, i) => ({ mine: i % 2 === 0, text: `${i} ${'x'.repeat(900)}`, at: i * 1000 }))
  const note = noteFor({ name: 'Moss', goals: [], projects: [], boards: [], talk, files: false })
  assert.ok(note.length < 62_000 && note.includes('199 x') && !note.includes('\n0 x'))
  assert.ok(!note.includes('## Goals') && note.includes('were not handed over'))
})

test('a long note reaches the helper, and nothing else that long does', async () => {
  const socketPath = join(mkdtempSync(join(tmpdir(), 'heir-')), 'h.sock'), got: any[] = []
  const server = await helper.startHelper({ socketPath, env: {} as helper.HelperEnv, dispatch: async (c) => { got.push(c); return { ok: true } } })
  try {
    const send = helperClient(socketPath), heir = { of: 2, files: true, note: 'x'.repeat(100_000) }
    assert.equal((await send({ do: 'creature-new', heir, runtime: 'container', mode: 'with', lifespanDays: null } as any)).ok, true)
    assert.equal(got[0].heir.note.length, 100_000)
    assert.match((await send({ do: 'creature-new', runtime: 'container', mode: 'with', lifespanDays: null, heir } as any)).error!, /too large/)
  } finally { server.close() }
})
