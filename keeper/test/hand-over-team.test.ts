// One talk with the agent that looks after the home, and a team has the project from then on: the real rights service.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { startBoardServer } from '../src/board-server.ts'
import { creatureOfToken, ensureToken } from '../src/board-tokens.ts'
import { Board } from '../src/board.ts'
import { peopleHere } from '../src/chat-serve.ts'
import { Chat } from '../src/chat.ts'
import { projectForCreature } from '../src/project-serve.ts'
import { Projects } from '../src/projects.ts'
import { names, newRepo, rightsForCreature } from '../src/rights-serve.ts'
import { demo } from './fixtures/demo.ts'

test('the agent that looks after the home hands a project over to a team right after its person asked, and nobody else can', async (t) => {
  const d = await demo({ size: 4 }), dir = join(d.keeperData, 'hand-test')
  mkdirSync(dir)
  let skip = 0
  const people = peopleHere(d.places.roots, d.places.one.data, true, Date.now), board = new Board(join(dir, 'board.db'), Date.now), chat = new Chat(join(dir, 'chat.db'), Date.now, people), projects = new Projects(join(dir, 'projects.db'), () => Date.now() + skip, people, () => chat)
  const rights = rightsForCreature({ people, chat, projects, ask: (x) => d.steward().handle(x as never), home: (id) => id === 1 }), project = projectForCreature({ projects, chat, how: () => ({ state: 'asleep' }) as never, home: (id) => id === 1 })
  const s = await startBoardServer({ board, port: 0, host: '127.0.0.1', creatureOf: creatureOfToken(d.keeperData), nameOf: people.name, also: async (id, req, res) => await rights(id, req, res) || await project(id, req, res) })
  t.after(async () => { await s.close(); await d.close() })
  const hand = async (id: number, body: object) => { const r = await fetch(`http://127.0.0.1:${s.port}/rights/hand-over`, { method: 'POST', headers: { authorization: `Bearer ${ensureToken(d.keeperData, id)}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json() as any) } }
  for (const id of [1, 2, 3, 4]) chat.knows({ creature: id, life: people.life(id)!.id }, 'jobs only endless stations')
  const shop = { name: 'The shop', about: 'Keep the shop running and make it better.', repo: 'ada/shop', team: [{ who: 2, role: 'lead' }, { who: 3, role: 'builder' }, { who: 4, role: 'checker' }], involve: ['Ask me before anything costs money each month'] }

  // nobody asked: the person's words are the yes, so without them nothing begins
  const early = await hand(1, shop)
  assert.equal(early.status, 409, JSON.stringify(early)); assert.match(early.error, /did not just ask/)
  chat.say(chat.roomWith(1), { text: 'I have a shop at GitHub. Keep it running, ask me only before it costs money.' })
  // only the one that looks after the home
  chat.say(chat.roomWith(2), { text: 'Hello.' })
  const other = await hand(2, shop)
  assert.equal(other.status, 403); assert.match(other.error, /looks after the home/)
  // a team that nobody checks is no team
  assert.match((await hand(1, { ...shop, team: [{ who: 2, role: 'lead' }] })).error, /at least two/)
  assert.match((await hand(1, { ...shop, team: [{ who: 2, role: 'lead' }, { who: 3, role: 'builder' }] })).error, /checker/)
  assert.match((await hand(1, { ...shop, team: [{ who: 2, role: 'lead' }, { who: 4, role: 'checker' }] })).error, /builder/)
  assert.match((await hand(1, { ...shop, team: [{ who: 3, role: 'builder' }, { who: 4, role: 'checker' }] })).error, /in charge/)
  assert.equal(projects.list().length, 0)

  const made = await hand(1, shop)
  assert.deepEqual([made.status, made.state, made.limits], [200, 'started', { mostWeek: 0.2, most: 10, mostHours: 20 }], JSON.stringify(made))
  const p = projects.get(made.project) as any
  assert.deepEqual([p.state, p.handsOff, p.involve, p.lead.id, p.page.repo, p.team.map((m: any) => m.id), p.roles.map((r: any) => [r.who.id, r.role])], ['planning', true, shop.involve, 2, 'ada/shop', [2, 3, 4], [[3, 'builder'], [4, 'checker']]])
  // the plan of the one in charge begins the work: no yes in between
  const me = (id: number) => ({ creature: id, life: people.life(id)!.id })
  projects.act(me(2), { do: 'plan', steps: [{ title: 'Read the code', who: people.name(3) }] }, null)
  assert.equal(projects.get(made.project).state, 'running')
  // they named it themself, so its team sends out there what they said yes to; what somebody writes on its page later counts for nothing
  const handed = () => projects.delivery().handed.map((x) => [x.repo, x.creature])
  assert.deepEqual(handed(), [['ada/shop', 2], ['ada/shop', 3], ['ada/shop', 4]])
  projects.change(made.project, { page: { repo: 'ada/other' } })
  assert.deepEqual(handed().map((x) => x[0]), ['ada/shop', 'ada/shop', 'ada/shop'])
  projects.change(made.project, { handsOff: false }); assert.deepEqual(handed(), [])
  projects.change(made.project, { handsOff: true, page: { repo: 'ada/shop' } })
  // a limit of their own, and one without an end
  const blog = await hand(1, { name: 'The blog', about: 'A post each week.', team: [{ who: 2, role: 'lead' }, { who: 3, role: 'builder' }, { who: 4, role: 'checker' }], most: 20, endless: true, rhythm: { days: ['mon'], time: '09:00', zone: 'Europe/Berlin', report: 'fri' } })
  assert.deepEqual([blog.status, blog.limits], [200, { most: 20 }], JSON.stringify(blog))
  assert.deepEqual((projects.get(blog.project) as any).endless.rhythm.days, ['mon'])

  // it posts three new things a week when nobody said how many, spread over it
  const act = (id: number, v: object) => projects.act(me(id), { project: blog.project, ...v } as never, null), states = () => (projects.get(blog.project) as any).steps.sort((a: any, b: any) => a.n - b.n).map((x: any) => x.state)
  assert.equal((projects.get(blog.project) as any).endless.rhythm.out, 3)
  act(2, { do: 'plan', steps: ['One', 'Two', 'Three'].map((title) => ({ title, who: people.name(3) })) })
  assert.deepEqual(states(), ['ready', 'waits', 'waits'])
  act(3, { do: 'take', step: 1 }); act(3, { do: 'hand_in', step: 1, text: 'Written.' }); act(4, { do: 'pass', step: 1, text: 'Read it.' })
  projects.turns()
  assert.deepEqual(states().slice(1), ['waits', 'waits'], 'the next one is not begun on the same day')
  assert.match(JSON.stringify(act(2, { do: 'give', step: 2, who: people.name(3) })), /begins by itself when its turn on the list comes, not before .*at most 3 new things/)
  assert.equal(states()[1], 'waits')
  skip = 2.4 * 86_400_000; projects.turns()
  assert.deepEqual(states().slice(1), ['ready', 'waits'])
  // the person lets it go as fast as it can, or names another number
  act(3, { do: 'take', step: 2 }); act(3, { do: 'hand_in', step: 2, text: 'Written.' })
  for (const out of [0, 1.5, 51, 'two']) assert.throws(() => projects.change(blog.project, { rhythm: { out } }), /from 1 to 50/)
  assert.equal((projects.change(blog.project, { rhythm: { time: '10:00' } }) as any).endless.rhythm.out, 3)
  assert.equal((projects.change(blog.project, { rhythm: { out: null } }) as any).endless.rhythm.out, undefined)
  act(4, { do: 'pass', step: 2, text: 'Read it.' })
  assert.equal(states()[2], 'ready')
  skip = 0

  // whoever handed them over is in neither team, and reads both, by the number it was told
  const read = async (id: number, path: string) => { const r = await fetch(`http://127.0.0.1:${s.port}/project${path}`, { headers: { authorization: `Bearer ${ensureToken(d.keeperData, id)}` } }); return [r.status, await r.json() as any] as const }
  assert.equal((await read(1, ''))[0], 404)
  const [status, mine] = await read(1, '/handed')
  assert.deepEqual([status, mine.projects.map((x: any) => [x.project, x.name])], [200, [[blog.project, 'The blog'], [made.project, 'The shop']]])
  assert.deepEqual([mine.projects[1].inCharge, mine.projects[1].steps.map((x: any) => [x.title, x.who])], [people.name(2), [['Read the code', people.name(3)]]])
  // nobody else does, and it can only read
  assert.deepEqual(await read(3, '/handed'), [200, { projects: [] }])
  // what is sent out needs a place for its code: the person is asked for it once, with a link that is filled in, and nothing is opened before
  const ships = { name: 'Büro & Werkzeug: lend it!', about: 'Neighbours lend things.', team: [...shop.team.slice(0, 2), { who: 4, role: 'operator' }, { who: 4, role: 'checker' }] }, before = projects.list().length
  const asks = await hand(1, { ...ships, repoAsked: false }), link = new URL(asks.link)
  assert.deepEqual([asks.state, link.origin + link.pathname, Object.fromEntries(link.searchParams), projects.list().length], ['repo', 'https://github.com/new', { name: 'buro-werkzeug-lend-it', description: 'Neighbours lend things.', visibility: 'private' }, before])
  assert.equal(new URL(newRepo('家', '')).search, '?visibility=private')
  // with a name for it, after a no, or where nothing is sent out, nobody is asked
  for (const more of [{ repo: 'ada/lend' }, { repoAsked: true }, {}]) assert.match((await hand(1, { ...ships, repoAsked: false, ...more, ...('repo' in more || 'repoAsked' in more ? {} : { team: [{ who: 2, role: 'lead' }] }) })).error, /in the team twice|at least two/)
  // the next one: what is there is shown first, and nothing is opened
  const next = { ...shop, name: 'The shop again' }, n = projects.list().length, shown = await hand(1, { ...next, looked: false })
  assert.deepEqual([shown.status, shown.state, shown.projects.map((x: any) => [x.project, x.name, x.lead]), projects.list().length], [200, 'exists', [[blog.project, 'The blog', people.name(2)], [made.project, 'The shop', people.name(2)]], n])
  assert.equal((await hand(1, { ...next, looked: true })).state, 'started')
  const other_ = await hand(1, { ...shop, name: 'Something else', repo: 'ada/engine' })
  projects.act(me(2), { do: 'plan', project: other_.project, steps: [{ title: 'Read it', who: people.name(3) }] }, null)
  assert.equal(projects.get(other_.project).state, 'running'); assert.deepEqual(handed().filter((x) => x[0] === 'ada/engine'), [], 'only the agent named that one, so its team asks')
})

test('whether the person named a project at GitHub', () => {
  for (const t of ['Keep github.com/ada/tide-clock running', 'my tide clock', 'Tide_Clock!', 'ada/tide-clock.git']) assert.equal(names([t], 'ada/tide-clock'), true, t)
  for (const t of ['the tide clocks', 'the clock', '']) assert.equal(names([t], 'https://github.com/ada/tide-clock.git'), false, t)
  assert.equal(names(['anything'], undefined), false); assert.equal(names(['a.b (c'], 'ada/('), false)
})
