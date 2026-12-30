// An agent prepares what the page of its draft says, and its person reads it: the real rights service, steward and pages.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { startBoardServer } from '../src/board-server.ts'
import { creatureOfToken, ensureToken } from '../src/board-tokens.ts'
import { Board } from '../src/board.ts'
import { peopleHere } from '../src/chat-serve.ts'
import { Chat } from '../src/chat.ts'
import { Projects } from '../src/projects.ts'
import { makePublications } from '../src/publications.ts'
import { rightsForCreature } from '../src/rights-serve.ts'
import { demo, DEMO_PASSWORD } from './fixtures/demo.ts'

test('an agent prepares a publication after one yes, its person reads it, sends it back or publishes, and the agent hears which', async (t) => {
  const d = await demo({ size: 3 }), dir = join(d.keeperData, 'pub-test')
  mkdirSync(dir)
  const people = peopleHere(d.places.roots, d.places.one.data, true, Date.now), board = new Board(join(dir, 'board.db'), Date.now), chat = new Chat(join(dir, 'chat.db'), Date.now, people), projects = new Projects(join(dir, 'projects.db'), Date.now, people, () => chat)
  const rights = rightsForCreature({ people, chat, projects, ask: (x) => d.steward().handle(x as never), publications: makePublications(join(d.keeperData, 'board', 'publications.json'), Date.now) })
  const s = await startBoardServer({ board, port: 0, host: '127.0.0.1', creatureOf: creatureOfToken(d.keeperData), nameOf: people.name, also: (id, req, res) => rights(id, req, res) })
  t.after(async () => { await s.close(); await d.close() })
  const cookie = (await fetch(`${d.base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: DEMO_PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const answer = async (r: Response) => ({ status: r.status, ...(await r.json() as any) })
  const agent = async (id: number, path: string, body?: object) => answer(await fetch(`http://127.0.0.1:${s.port}/rights/${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${ensureToken(d.keeperData, id)}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }))
  const call = async (method: string, path: string, body?: object) => answer(await fetch(`${d.base}/api${path}`, { method, headers: { cookie, origin: d.base, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }))
  const card = async () => (await call('GET', '/needs')).creatures.flatMap((c: any) => c.reasons.flatMap((x: any) => x.waits ?? [])).find((x: any) => x.permit)

  const at = join(d.homeOf(2), 'drafts')
  mkdirSync(at, { recursive: true })
  writeFileSync(join(at, 'Torwend.genome'), JSON.stringify({ format: 'evoflock-genome', v: 1, name: 'Torwend', made: 1, day: null, generation: 1, genes: { self: 'You cut long talks into clips.', skills: [{ text: 'I find the minute that matters.', strength: 0.7, valence: 0 }] } }))
  const words = { draft: 'Torwend', tagline: 'Cuts a long talk into short clips', category: 'video', about: '## What it is for\n\nGive it a talk.\n\n::skills', example: { job: 'Cut the talk into three clips', answer: 'Three clips, each under a minute.', model: 'Qwen3.5 4B' }, note: 'Look at the example: it is from the lab.' }

  assert.equal((await agent(2, 'publication', { ...words, tagline: 'x'.repeat(121) })).status, 400)
  assert.equal((await agent(2, 'publication', { ...words, category: 'nothing' })).status, 400)
  const first = await agent(2, 'publication', words)
  assert.equal(first.state, 'asked', JSON.stringify(first))
  const draft = async () => (await call('GET', '/drafts')).drafts.find((x: any) => x.name === 'Torwend')
  assert.equal((await draft()).prepared, undefined, 'nothing is kept before the yes')
  const c = await card()
  assert.equal(c.permit.title, 'prepare publications of its drafts for you to review'); assert.match(c.permit.not, /can’t publish/); assert.equal(c.permit.always, true)
  assert.equal((await call('POST', `/needs/${c.id}`, { yes: true, for: 'always' })).status, 200)
  assert.equal((await agent(2, 'publication', words)).state, 'ready')
  const one = await draft()
  assert.equal(one.prepared.state, 'waiting')
  const whole = await call('GET', `/drafts/${one.id}`)
  assert.deepEqual([whole.prepared.tagline, whole.prepared.category, whole.prepared.example.model, whole.prepared.note, whole.prepared.by], [words.tagline, 'video', 'Qwen3.5 4B', words.note, 2])

  assert.equal((await call('POST', `/drafts/${one.id}/prepared`, {})).status, 400)
  assert.equal((await call('POST', `/drafts/${one.id}/prepared`, { back: 'Say where it is weak.' })).status, 200)
  assert.equal((await draft()).prepared.state, 'back')
  assert.deepEqual((await agent(2, 'publications')).publications.map((p: any) => [p.draft, p.state, p.said]), [['Torwend', 'sent back', 'Say where it is weak.']])
  assert.deepEqual((await agent(3, 'publications')).publications, [], 'nobody sees what another prepared')

  assert.deepEqual([(await agent(2, 'publication', { ...words, about: 'It is weak with music.' })).state, (await draft()).prepared.state], ['ready', 'waiting'])
  assert.equal((await call('POST', `/drafts/${one.id}/prepared`, { done: true })).status, 200)
  assert.equal((await draft()).prepared, undefined, 'what was published waits no more')
  assert.equal((await agent(2, 'publications')).publications[0].state, 'published')
  assert.equal((await fetch(`${d.base}/api/drafts/${one.id}/prepared`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: '{"done":true}' })).status, 403)
})
