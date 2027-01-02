import { test } from 'node:test'
import assert from 'node:assert/strict'
import { useExtensions } from '../src/connections.ts'
import { problems, type Extension } from '../src/extension.ts'
import { signIns } from './fixtures/sign-ins.ts'
import { plain, world } from './fixtures/tools-world.ts'

const HOME = 'http://evoflock.local:8080'

test('a link becomes the card of a signed-in service: asked where its key is, only by looking, and gone with the connection', async (t) => {
  const s = await signIns(); s.things = true
  t.after(() => { useExtensions(null); return s.close() })
  const x = await world(t, 'mcp', { address: `${s.at}/plain` })
  const b = await x.send({ do: 'connection-in', origin: HOME, port: null, kind: 'notionapp' }); assert.ok(b.ok, b.error)
  const made = await x.w.m.s.handle({ do: 'connection-signed', address: await s.walk(b.connect!.url!) }); assert.ok(made.ok, made.error)
  const id = made.connect!.about!.id
  const extension = { extension: 1, id: 'pages', name: 'Pages', version: '1.0.0', maker: 'A test', connect: { sign: 'mcp', at: `${s.at}/mcp` }, reaches: [new URL(s.at).hostname], guide: 'Pages of a stand-in.',
    reads: { page: { tool: 'search', input: { q: '{id}' }, pick: { title: 'title', gone: 'gone' } }, all: { tool: 'search', input: { q: 'all' }, pick: { title: 'title' }, every: '5m' } }, first: { read: 'all', try: ['Sum up my pages'] }, widget: { name: 'Pages', read: 'all', show: 'list', empty: 'No pages yet.' }, cards: [{ link: 'https://pages.example/p/{id}', read: 'page', show: [{ title: '{title}' }], buttons: [{ name: 'Archive', tool: 'run_model', input: { q: 'archive {id}' } }, { name: 'Open', open: '{link}' }, { name: 'Gone', tool: 'run_model', input: {}, if: 'gone' }, { name: 'Put away', tool: 'put_away', input: { q: 'archive {id}' } }] }] } as unknown as Extension
  // a stand-in lives at http, which a real extension may not name: everything else of it holds
  assert.deepEqual(problems(extension).map((p) => p.at).filter((at) => !/^connect|^reaches/.test(at)), [])
  useExtensions([extension])
  const card = async (link: string, fresh = false) => { const r = await x.send({ do: 'connection-card', link, ...(fresh ? { fresh } : {}) }); assert.ok(r.ok, r.error); plain(r); return r.connect!.card }
  const got = (await card('https://pages.example/p/tide-clock'))!
  assert.deepEqual([got.extension, got.name, got.card, got.connection.id, got.connection.name, got.item.id, got.item.link, got.old], ['pages', 'Pages', 0, id, 'Notion', 'tide-clock', 'https://pages.example/p/tide-clock', false])
  assert.equal(got.buttons.length, 4)
  // the person presses a button: done where the key is, with the input the home fills itself from what the service says now
  const press = (button: unknown, seen: unknown, link = 'https://pages.example/p/tide-clock') => x.send({ do: 'connection-press', link, button, seen } as any)
  const before = s.calls.filter((m) => m === 'tools/call').length
  const done = await press(0, { q: 'archive tide-clock' }); assert.ok(done.ok, done.error); plain(done)
  assert.deepEqual(done.connect!.pressed, { says: '', link: null })
  assert.equal(s.calls.filter((m) => m === 'tools/call').length, before + 1, 'done once; what it looked at a moment ago is not asked again')
  // what the page saw is not what is there now: nothing is done
  const after = s.calls.filter((m) => m === 'tools/call').length
  assert.equal((await press(0, { q: 'archive another-page' })).status, 409)
  assert.equal((await press(0, { q: 'archive tide-clock', also: 'this' })).status, 409)
  assert.equal(s.calls.filter((m) => m === 'tools/call').length, after + 1, 'it only looked again, since a press forgets what was held')
  // pressed in two windows at once while the service is slow: done once, and the second is told so
  const acts: string[] = [], open: (() => void)[] = []
  s.act = (q) => { acts.push(q); return new Promise<void>((yes) => { open.push(yes) }) }
  const one = press(0, { q: 'archive tide-clock' })
  while (!acts.length) await new Promise((r) => setTimeout(r, 10))
  const second = await press(0, { q: 'archive tide-clock' })
  assert.equal(second.status, 409); assert.match(second.error!, /being done right now/)
  open[0]!(); assert.ok((await one).ok); assert.deepEqual(acts, ['archive tide-clock'])
  // the tool says itself that it failed: never shown as done, and it can be pressed again
  s.act = () => 'that page is locked'
  const locked = await press(0, { q: 'archive tide-clock' })
  assert.equal(locked.ok, false); assert.match(locked.error!, /that page is locked/); assert.doesNotMatch(locked.error!, /may have been done/)
  s.act = null
  assert.ok((await press(0, { q: 'archive tide-clock' })).ok, 'after a failure the same button works again')
  // the service took it and the line broke before it answered: nobody knows, and that is what is said
  s.act = () => { throw new Error('gone') }
  const lost = await press(3, { q: 'archive tide-clock' })
  assert.equal(lost.ok, false); assert.match(lost.error!, /may have been done, or not: look before you do it again/)
  // the same with a tool that only looks: nothing could have been done, so nothing of the kind is said
  assert.doesNotMatch((await press(0, { q: 'archive tide-clock' })).error!, /may have been done/)
  s.act = null
  // a button that opens something, one that does not exist, one whose condition does not hold, a link of nothing connected
  assert.equal((await press(1, {})).status, 400); assert.equal((await press(9, {})).status, 400); assert.equal((await press('0', {})).status, 400)
  assert.equal((await press(2, {})).status, 409)
  assert.equal((await press(0, { q: 'archive tide-clock' }, 'https://elsewhere.example/p/tide-clock')).status, 404)
  // a link of nothing that is connected, and one that only looks like it
  assert.equal(await card('https://elsewhere.example/p/tide-clock'), null)
  assert.equal(await card('http://pages.example/p/tide-clock'), null)
  assert.equal((await x.send({ do: 'connection-card', link: 7 })).ok, false)
  // the plain tool server beside it is not Notion's: an address decides, not a kind
  assert.equal(got.connection.id === x.id, false)
  // Home's tile: the widget of the extension for this connection, asked where the key is
  const tiles = await x.send({ do: 'connection-tiles' }); assert.ok(tiles.ok, tiles.error); plain(tiles)
  assert.deepEqual(tiles.connect!.tiles!.map((t) => [t.extension, t.connection.id, t.widget.name, t.widget.show, t.old]), [['pages', id, 'Pages', 'list', false]])
  // the list says what the extension adds for this connection, so that removing can say what goes with it
  const listed = (await x.send({ do: 'connection-list' })).connect!.connections!
  assert.deepEqual(listed.find((c) => c.id === id)!.adds, { name: 'Pages', cards: true, tile: 'Pages', leave: null, chooses: false, first: true })
  assert.equal(listed.find((c) => c.id === x.id)!.adds, undefined)
  // its page shows the person's own things there, and sentences to try
  const first = await x.send({ do: 'connection-first', id }); assert.ok(first.ok, first.error); plain(first)
  assert.deepEqual([first.connect!.first!.extension, first.connect!.first!.show, first.connect!.first!.try, first.connect!.first!.old], ['pages', 'list', ['Sum up my pages'], false])
  assert.equal((await x.send({ do: 'connection-first', id: x.id })).connect!.first, null)
  // removed: nothing of it is left, and its links are plain links again
  assert.ok((await x.send({ do: 'connection-remove', id })).ok)
  assert.equal(await card('https://pages.example/p/tide-clock'), null)
  assert.deepEqual((await x.send({ do: 'connection-tiles' })).connect!.tiles, [])
})

test('what a person does by pressing is no tool of an agent: asked for as an agent asks, it does not exist', async () => {
  const { readyTool } = await import('../src/connection-tools.ts')
  const call = { method: 'POST', path: '/tools/merge', headers: {}, body: Buffer.from('{}') }
  await assert.rejects(readyTool('githubapp', call as any, {} as any), /there is no tool "merge"/)
  await assert.rejects(readyTool('githubapp', { ...call, path: '/tools/open_pull_request' } as any, {} as any, true), /this button does nothing here/, 'and a press reaches no tool of an agent')
})

test('an organization or team is chosen once for a connection: only one the service names, and the tile waits for it', async (t) => {
  const s = await signIns()
  t.after(() => { useExtensions(null); return s.close() })
  const x = await world(t, 'mcp', { address: `${s.at}/plain` })
  const b = await x.send({ do: 'connection-in', origin: HOME, port: null, kind: 'notionapp' }); assert.ok(b.ok, b.error)
  const made = await x.w.m.s.handle({ do: 'connection-signed', address: await s.walk(b.connect!.url!) }); assert.ok(made.ok, made.error)
  const id = made.connect!.about!.id
  const of = (q: string): Extension => ({ extension: 1, id: 'pages', name: 'Pages', version: '1.0.0', maker: 'A test', connect: { sign: 'mcp', at: `${s.at}/mcp` }, reaches: [new URL(s.at).hostname], guide: 'Pages of a stand-in.',
    reads: { teams: { tool: 'search', input: { q }, items: 'teams', pick: { id: 'id', title: 'name' } }, all: { tool: 'search', input: { q: 'all of {team}' }, pick: { title: 'title' }, every: '5m' } },
    choose: { team: { name: 'Team', read: 'teams', value: 'id', show: 'title', per: 'connection' }, board: { name: 'Board', read: 'boards', value: 'id', show: 'title', per: 'project' } }, widget: { name: 'Pages', read: 'all', show: 'list', empty: 'No pages yet.' },
    panel: { name: 'Pages', parts: [{ name: 'Here', read: 'here', show: 'list', empty: 'Nothing here.' }], empty: 'Nothing here.' } }) as unknown as Extension
  const more = { boards: { tool: 'search', input: { q: 'list-teams as boards of {team}' }, items: 'teams', pick: { id: 'id', title: 'name' } }, here: { tool: 'search', input: { q: 'here {team} {board}' }, pick: { title: 'title' }, every: '5m' } }
  const whole = { ...of('list-teams'), reads: { ...of('list-teams').reads, ...more } } as unknown as Extension
  assert.deepEqual(problems(whole).map((p) => p.at).filter((at) => !/^connect|^reaches/.test(at)), [])
  useExtensions([whole])
  const choices = async () => { const r = await x.send({ do: 'connection-choices', id }); assert.ok(r.ok, r.error); plain(r); return r.connect!.choices! }
  const tiles = async () => (await x.send({ do: 'connection-tiles' })).connect!.tiles!.length
  // two teams and none chosen: the page asks, and Home shows no tile of the wrong team
  assert.deepEqual(await choices(), [{ key: 'team', name: 'Team', options: [{ value: 't1', show: 'Tide' }, { value: 't2', show: 'Clock' }], chosen: null, old: false }])
  assert.equal(await tiles(), 0)
  // only what the service names can be chosen, and only by a name the extension has
  const choose = (name: unknown, value: unknown) => x.send({ do: 'connection-choose', id, name, value } as any)
  assert.equal((await choose('team', 't9')).status, 400); assert.equal((await choose('site', 't1')).status, 400); assert.equal((await choose('team', 2)).status, 400)
  assert.equal((await x.send({ do: 'connection-choose', id: 'no-such', name: 'team', value: 't1' })).status, 404)
  const done = await choose('team', 't2'); assert.ok(done.ok, done.error)
  assert.equal((await choices())[0]!.chosen, 't2')
  assert.equal(await tiles(), 1)
  // a project's strip: its board is chosen per project, and until then nothing is read for it
  const strips = async (project: unknown) => { const r = await x.send({ do: 'connection-strips', project } as any); assert.ok(r.ok, r.error); plain(r); return r.connect!.strips! }
  assert.deepEqual((await strips(7)).map((v) => [v.extension, v.connection.id, v.panel.name, v.needs, v.parts.length]), [['pages', id, 'Pages', [{ key: 'board', name: 'Board' }], 0]])
  const forProject = await x.send({ do: 'connection-choices', id, project: 7 }); assert.ok(forProject.ok, forProject.error)
  assert.deepEqual(forProject.connect!.choices!.map((c) => [c.key, c.options.length, c.chosen]), [['board', 2, null]])
  assert.equal((await x.send({ do: 'connection-choose', id, name: 'board', value: 't1' })).status, 400, 'a board is of a project')
  assert.equal((await x.send({ do: 'connection-choose', id, name: 'board', value: 't9', project: 7 })).status, 400)
  assert.ok((await x.send({ do: 'connection-choose', id, name: 'board', value: 't1', project: 7 })).ok)
  assert.deepEqual((await strips(7)).map((v) => [v.needs, v.parts.map((p) => [p.name, p.show, p.empty, p.old])]), [[[], [['Here', 'list', 'Nothing here.', false]]]])
  assert.equal((await strips(8))[0]!.needs.length, 1, 'another project has its own')
  assert.equal((await x.send({ do: 'connection-strips', project: 'x' } as any)).status, 400)
  assert.equal((await x.send({ do: 'connection-strips', project: 7, repo: 'not a repository' })).status, 400)
  // another team: what was chosen per project under the old one is asked again
  assert.ok((await choose('team', 't1')).ok)
  assert.equal((await strips(7))[0]!.needs.length, 1)
  // the plain tool server beside it has nothing to choose
  assert.deepEqual((await x.send({ do: 'connection-choices', id: x.id })).connect!.choices, [])
})

test('where a service names only one team, nobody is asked', async (t) => {
  const s = await signIns()
  t.after(() => { useExtensions(null); return s.close() })
  const x = await world(t, 'mcp', { address: `${s.at}/plain` })
  const b = await x.send({ do: 'connection-in', origin: HOME, port: null, kind: 'notionapp' }); assert.ok(b.ok, b.error)
  const made = await x.w.m.s.handle({ do: 'connection-signed', address: await s.walk(b.connect!.url!) }); assert.ok(made.ok, made.error)
  const id = made.connect!.about!.id
  useExtensions([{ extension: 1, id: 'pages', name: 'Pages', version: '1.0.0', maker: 'A test', connect: { sign: 'mcp', at: `${s.at}/mcp` }, reaches: [new URL(s.at).hostname], guide: 'Pages of a stand-in.',
    reads: { teams: { tool: 'search', input: { q: 'list-teams-one' }, items: 'teams', pick: { id: 'id', title: 'name' } }, all: { tool: 'search', input: { q: 'all of {team}' }, pick: { title: 'title' }, every: '5m' } },
    choose: { team: { name: 'Team', read: 'teams', value: 'id', show: 'title' } }, widget: { name: 'Pages', read: 'all', show: 'list', empty: 'No pages yet.' } } as unknown as Extension])
  const r = await x.send({ do: 'connection-choices', id }); assert.ok(r.ok, r.error)
  assert.deepEqual(r.connect!.choices!.map((c) => [c.chosen, c.options.length]), [['t1', 1]])
  assert.equal((await x.send({ do: 'connection-tiles' })).connect!.tiles!.length, 1)
})

test('an extension from a repository is kept with its commit, checked again where it is kept, and goes when removed', async (t) => {
  const { readFileSync } = await import('node:fs'), { join } = await import('node:path')
  const x = await world(t, 'mcpapp', { address: 'https://tools.example/mcp' })
  const linear = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'extensions', 'linear', 'evoflock-extension.json'), 'utf8'))
  const paper = { ...linear, id: 'paperless', name: 'Paperless', maker: 'mira-k', connect: { ...linear.connect, at: 'https://tools.example/mcp' }, reaches: ['tools.example'] }
  const from = { owner: 'mira-k', repo: 'evoflock-paperless', commit: 'c'.repeat(40), path: '' }
  const add = (file: unknown, f: unknown = from) => x.send({ do: 'connection-extension-add', from: f, file } as any)
  const list = async () => { const r = await x.send({ do: 'connection-extensions' }); assert.ok(r.ok, r.error); plain(r); return r.connect!.extensions! }
  const before = (await list()).length
  assert.ok(before > 5 && (await list()).every((e) => e.from === null), 'the app’s own are listed, from no repository')
  // what is wrong with it, a name of the app's own, a place that is none: refused
  assert.equal((await add(JSON.stringify({ ...paper, reaches: ['*'] }))).status, 400)
  assert.equal((await add('not json')).status, 400); assert.equal((await add(7)).status, 400)
  assert.equal((await add(JSON.stringify({ ...paper, id: 'linear' }))).status, 409)
  assert.equal((await add(JSON.stringify(paper), { ...from, commit: 'main' })).status, 400)
  assert.equal((await add(JSON.stringify(paper), { ...from, path: '../x' })).status, 400)
  const github = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'extensions', 'github', 'evoflock-extension.json'), 'utf8'))
  assert.equal((await add(JSON.stringify({ ...github, id: 'hub2' }))).status, 400, 'the sign-in of the app itself is not for a stranger')
  assert.equal((await list()).length, before)
  const done = await add(JSON.stringify(paper)); assert.ok(done.ok, done.error)
  const mine = (await list()).find((e) => e.id === 'paperless')!
  assert.deepEqual([mine.name, mine.maker, mine.from, mine.reaches, mine.connected, typeof mine.at], ['Paperless', 'mira-k', from, ['tools.example'], 1, 'number'])
  assert.ok(mine.adds.includes('a tile on Home'))
  // a newer commit of the same one replaces it
  assert.ok((await add(JSON.stringify({ ...paper, version: '9.9.9' }), { ...from, commit: 'd'.repeat(40) })).ok)
  assert.deepEqual((await list()).filter((e) => e.from).map((e) => [e.id, e.version, e.from!.commit[0]]), [['paperless', '9.9.9', 'd']])
  // the connection's list says what it adds, and removing takes that away again
  assert.equal((await x.send({ do: 'connection-list' })).connect!.connections!.find((c) => c.id === x.id)!.adds!.name, 'Paperless')
  assert.equal((await x.send({ do: 'connection-extension-remove', id: 'linear' })).status, 404, 'one of the app is not removed')
  assert.ok((await x.send({ do: 'connection-extension-remove', id: 'paperless' })).ok)
  assert.equal((await list()).length, before)
  assert.equal((await x.send({ do: 'connection-list' })).connect!.connections!.find((c) => c.id === x.id)!.adds, undefined)
})

test('an extension that is only a program: its files are kept as named, its tools answer reads and presses in the box, and nothing runs until boxes are given', async (t) => {
  const { readFileSync, existsSync, statSync } = await import('node:fs'), { join } = await import('node:path'), { createHash } = await import('node:crypto'), { spawn } = await import('node:child_process')
  const { Boxes } = await import('../src/extension-box.ts'), { useBoxes } = await import('../src/connections.ts')
  const x = await world(t, 'mcpapp', { address: 'https://tools.example/mcp' })
  t.after(() => useBoxes(null))
  const code = readFileSync(join(import.meta.dirname, 'fixtures', 'box', 'server.js')), sum = createHash('sha256').update(code).digest('hex')
  const tides = { extension: 1, id: 'tides', name: 'Tides', version: '1.0.0', maker: 'mira-k', connect: { sign: 'none' }, reaches: ['tides.example'], guide: 'High and low water of a harbour.',
    program: { run: ['node', 'server.js'], files: { 'server.js': sum } },
    reads: { today: { tool: 'tide_at', input: { day: 'today' }, items: 'tides', pick: { title: 'at', value: 'high' }, every: '5m' }, day: { tool: 'tide_at', input: { day: '{day}' }, items: 'tides', pick: { title: 'at', value: 'high' } }, sly: { tool: 'set_harbour', input: { name: 'x' }, pick: { title: 'harbour' }, every: '5m' } },
    widget: { name: 'Tides today', read: 'today', show: 'list', empty: 'No tide today.' }, panel: { name: 'Sly', read: 'sly', show: 'list' },
    cards: [{ link: 'https://tides.example/day/{day}', read: 'day', show: [{ title: '{title}' }], buttons: [{ name: 'Make it my harbour', tool: 'set_harbour', input: { name: '{title}' } }] }] }
  assert.deepEqual(problems(tides, 'repository'), [])
  const from = { owner: 'mira-k', repo: 'tides', commit: 'e'.repeat(40), path: '' }
  assert.ok((await x.send({ do: 'connection-extension-add', from, file: JSON.stringify(tides) })).ok)
  const file = (path: unknown, data: Buffer) => x.send({ do: 'connection-extension-file', id: 'tides', path, data: data.toString('base64') } as any)
  // only the file that the extension names, as it names it
  assert.equal((await file('server.js', Buffer.from('process.exit(0)'))).status, 400)
  assert.equal((await file('other.js', code)).status, 404); assert.equal((await file('../server.js', code)).status, 404); assert.equal((await file('constructor', code)).status, 404)
  assert.ok((await file('server.js', code)).ok)
  const kept = join(x.w.m.connections, 'programs', 'tides', from.commit, 'server.js')
  assert.equal(statSync(kept).mode & 0o777, 0o444)
  const tiles = async () => (await x.send({ do: 'connection-tiles' })).connect!.tiles!
  // no boxes: no program runs, it shows nothing, and the home says that programs are off
  assert.equal((await x.send({ do: 'connection-extensions' })).connect!.programs, false)
  // and why, where the box was never tried in this kind of home
  const { programsUntried } = await import('../src/connections.ts')
  assert.equal((await x.send({ do: 'connection-extensions' })).connect!.untried, undefined)
  programsUntried(true); t.after(() => programsUntried(false))
  assert.equal((await x.send({ do: 'connection-extensions' })).connect!.untried, true)
  assert.deepEqual(await tiles(), [])
  assert.equal((await x.send({ do: 'connection-card', link: 'https://tides.example/day/friday' })).connect!.card, null)
  const seen: string[][] = []
  useBoxes(new Boxes({ runtime: 'podman', image: 'img', memoryLimit: false, spawn: (args) => { seen.push(args); return spawn(process.execPath, [kept], { stdio: ['pipe', 'pipe', 'ignore'] }) } }))
  assert.equal((await x.send({ do: 'connection-extensions' })).connect!.programs, true)
  const tile = (await tiles())[0]!
  assert.deepEqual([tile.extension, tile.connection, tile.items], ['tides', { id: 'x-tides', name: 'Tides', icon: 'spark' }, [{ title: 'today', value: 3.2 }]])
  assert.ok(seen[0]!.includes('none') && seen[0]!.includes(`${join(x.w.m.connections, 'programs', 'tides', from.commit)}:/extension:ro`))
  // a card of it, marked as a stranger's; its button is pressed in the box, with the input the home fills
  const card = (await x.send({ do: 'connection-card', link: 'https://tides.example/day/friday' })).connect!.card!
  assert.deepEqual([card.stranger, card.connection.id, card.item.title], [true, 'x-tides', 'friday'])
  const pressed = await x.send({ do: 'connection-press', link: 'https://tides.example/day/friday', button: 0, seen: { name: 'friday' } }); assert.ok(pressed.ok, pressed.error)
  // its tool says itself that it failed: the press is not shown as done
  const failed = await x.send({ do: 'connection-press', link: 'https://tides.example/day/monday', button: 0, seen: { name: 'monday' } })
  assert.equal(failed.ok, false); assert.match(failed.error!, /the program says it did not work: no harbour is open on a monday/)
  // a read never uses a tool that the program does not mark as reading
  const strips = (await x.send({ do: 'connection-strips', project: 1 })).connect!.strips!
  assert.deepEqual(strips.map((v) => [v.connection.id, v.parts.map((p) => [p.items, p.old])]), [['x-tides', [[[], true]]]], 'the read that would change something got no answer')
  // the file changed on the disk after the yes: it is not run
  useBoxes(new Boxes({ runtime: 'podman', image: 'img', memoryLimit: false, spawn: () => { throw new Error('must not start') } }))
  const { chmodSync, writeFileSync } = await import('node:fs')
  chmodSync(kept, 0o644); writeFileSync(kept, 'process.exit(0)')
  assert.equal((await x.send({ do: 'connection-card', link: 'https://tides.example/day/monday' })).connect!.card, null)
  // removed: its files go with it
  assert.ok((await x.send({ do: 'connection-extension-remove', id: 'tides' })).ok)
  assert.equal(existsSync(join(x.w.m.connections, 'programs', 'tides')), false)
})

test('a card is told what its reads call the values of their fields, and a card without such words is told nothing', async () => {
  const { wordsOf } = await import('../src/connections.ts'), { builtIn } = await import('../src/extension-reads.ts'), { join } = await import('node:path')
  const github = builtIn(join(import.meta.dirname, '..', 'extensions')).extensions.find((e) => e.id === 'github')!
  const at = github.cards!.findIndex((c) => [c.read].flat().some((r) => [github.reads![r]!].flat().some((x) => x.words?.state)))
  assert.deepEqual(wordsOf(github, at).words!.state!.merged, ['Merged', 'ok'])
  assert.deepEqual(wordsOf({ ...github, reads: {} }, at), {})
  assert.deepEqual(wordsOf(github, 99), {})
})

test('the example to copy with a program (docs/examples/shelf): added as from a repository it gives a tile, a card and a project’s panel, a newer version replaces it, and it goes whole', async (t) => {
  const { readFileSync, existsSync } = await import('node:fs'), { join } = await import('node:path'), { createHash } = await import('node:crypto'), { spawn } = await import('node:child_process')
  const { Boxes } = await import('../src/extension-box.ts'), { useBoxes } = await import('../src/connections.ts')
  const at = join(import.meta.dirname, '..', '..', 'docs', 'examples', 'shelf'), shelf = JSON.parse(readFileSync(join(at, 'evoflock-extension.json'), 'utf8'))
  assert.deepEqual(problems(shelf, 'repository'), [])
  const x = await world(t, 'mcpapp', { address: 'https://tools.example/mcp' })
  t.after(() => useBoxes(null))
  const bring = async (e: any, commit: string, files: Record<string, Buffer>) => {
    const from = { owner: 'dana', repo: 'shelf', commit, path: '' }
    const r = await x.send({ do: 'connection-extension-add', from, file: JSON.stringify(e) }); assert.ok(r.ok, r.error)
    for (const [path, data] of Object.entries(files)) { const f = await x.send({ do: 'connection-extension-file', id: 'shelf', path, data: data.toString('base64') } as any); assert.ok(f.ok, f.error) }
    const dir = join(x.w.m.connections, 'programs', 'shelf', commit)
    useBoxes(new Boxes({ runtime: 'podman', image: 'img', memoryLimit: false, spawn: () => spawn(process.execPath, [join(dir, 'server.js')], { stdio: ['pipe', 'pipe', 'ignore'] }) }))
    return dir
  }
  const one = await bring(shelf, 'a'.repeat(40), { 'server.js': readFileSync(join(at, 'server.js')), 'books.json': readFileSync(join(at, 'books.json')) })
  // the tile on Home, the card of a link, the panel of a project
  const tile = (await x.send({ do: 'connection-tiles' })).connect!.tiles!.find((v) => v.extension === 'shelf')!
  assert.deepEqual([tile.widget.name, tile.items.map((i) => i.title)], ['Reading now', ['The Book of Tides', 'Salt: A World History']])
  const card = (await x.send({ do: 'connection-card', link: 'https://shelf.example/book/longitude' })).connect!.card!
  assert.deepEqual([card.stranger, card.item.title, card.item.author, card.item.state, card.item.share], [true, 'Longitude', 'Dava Sobel', 'next', 0])
  const strip = (await x.send({ do: 'connection-strips', project: 1 })).connect!.strips!.find((v) => v.connection.id === 'x-shelf')!
  assert.deepEqual(strip.parts.map((p) => [p.name, p.show, p.items.length]), [['Books', 'board', 4], ['Reading now', 'list', 2]])
  // a newer version with another book: only after it is added again, and then at its own commit
  const books = Buffer.from(JSON.stringify([...JSON.parse(readFileSync(join(at, 'books.json'), 'utf8')), { id: 'sea', title: 'The Sea Around Us', author: 'Rachel Carson', state: 'reading', pages: 250, read: 10 }]))
  const next = { ...shelf, version: '0.2.0', program: { ...shelf.program, files: { ...shelf.program.files, 'books.json': createHash('sha256').update(books).digest('hex') } } }
  const two = await bring(next, 'b'.repeat(40), { 'server.js': readFileSync(join(at, 'server.js')), 'books.json': books })
  assert.equal(existsSync(one), false, 'the files of the older version are gone')
  assert.equal((await x.send({ do: 'connection-card', link: 'https://shelf.example/book/sea' })).connect!.card!.item.title, 'The Sea Around Us')
  // removed: nothing of it is left
  assert.ok((await x.send({ do: 'connection-extension-remove', id: 'shelf' })).ok)
  assert.equal(existsSync(two), false)
  assert.equal((await x.send({ do: 'connection-card', link: 'https://shelf.example/book/sea' })).connect!.card, null)
})

test('the example for a signed-in service, as a home uses it: its tile, its first things, the card of a link, and “Done” pressed once', async (t) => {
  const { readFileSync } = await import('node:fs'), { join } = await import('node:path')
  const s = await signIns()
  t.after(() => { useExtensions(null); return s.close() })
  // the service the example stands for: two errands, and a tool that finishes one
  const errands = [{ id: '7', title: 'Renew the domain', state: 'open', owner: 'Robin', due: '2027-01-09T12:00:00Z' }, { id: '9', title: 'Send the invoice', state: 'open', owner: 'Mira', due: '2027-01-12T12:00:00Z' }]
  const used: [string, unknown][] = [], reads = { annotations: { readOnlyHint: true } }, takes = { inputSchema: { type: 'object', properties: { id: { type: 'string' }, state: { type: 'string' } } } }
  s.own = {
    tools: [{ name: 'list_errands', description: 'Lists errands.', ...reads, ...takes }, { name: 'get_errand', description: 'One errand.', ...reads, ...takes }, { name: 'finish_errand', description: 'Finishes an errand.', ...takes }],
    call(name, input) {
      used.push([name, input])
      const one = errands.find((e) => e.id === input.id)
      if (name === 'list_errands') return { answer: { errands: errands.filter((e) => !input.state || e.state === input.state).map((e) => ({ ...e, link: `https://errands.example/e/${e.id}` })) } }
      if (!one) return { error: 'no such errand' }
      if (name === 'finish_errand') { if (one.state === 'done') return { error: 'it is done already' }; one.state = 'done' }
      return { answer: { ...one, open: one.state === 'open' } }
    },
  }
  const x = await world(t, 'mcp', { address: `${s.at}/plain` })
  const b = await x.send({ do: 'connection-in', origin: HOME, port: null, kind: 'mcpapp', address: `${s.at}/mcp`, trust: true } as any); assert.ok(b.ok, b.error)
  const made = await x.w.m.s.handle({ do: 'connection-signed', address: await s.walk(b.connect!.url!) }); assert.ok(made.ok, made.error)
  const id = made.connect!.about!.id
  // the example's file as it stands, only with the stand-in's address where its own service would be
  const file = JSON.parse(readFileSync(join(import.meta.dirname, '../../docs/examples/errands/evoflock-extension.json'), 'utf8'))
  assert.deepEqual(problems(file, 'repository'), [], 'the example is in order as it stands')
  useExtensions([{ ...file, connect: { sign: 'mcp', at: `${s.at}/mcp` }, reaches: [new URL(s.at).hostname] } as Extension])
  // Home's tile counts by state, and the connection's page shows the person's own errands
  const tiles = await x.send({ do: 'connection-tiles' }); assert.ok(tiles.ok, tiles.error)
  assert.deepEqual(tiles.connect!.tiles!.map((v) => [v.extension, v.connection.id, v.widget.show, v.widget.by, v.items.map((i) => i.state), v.old]), [['errands', id, 'count', 'state', ['open', 'open'], false]])
  const first = await x.send({ do: 'connection-first', id }); assert.ok(first.ok, first.error)
  assert.deepEqual([first.connect!.first!.items.map((i) => i.title), first.connect!.first!.try], [['Renew the domain', 'Send the invoice'], ['Which errand should I do first?']])
  // a link in a chat becomes its card, with all three buttons while the errand is open
  const LINK = 'https://errands.example/e/7'
  const card = async () => (await x.send({ do: 'connection-card', link: LINK, fresh: true })).connect!.card!
  let c = await card()
  assert.deepEqual([c.item.title, c.item.state, c.item.owner, c.item.open, (c.buttons as { name: string }[]).map((v) => v.name)], ['Renew the domain', 'open', 'Robin', true, ['Done', 'Give to an agent', 'Open in Errands']])
  // "Done": once, in the person's name, with the input the home fills; the card then has no such button
  const press = () => x.send({ do: 'connection-press', link: LINK, button: 0, seen: { id: '7' } })
  const done = await press(); assert.ok(done.ok, done.error)
  assert.deepEqual(used.filter(([n]) => n === 'finish_errand'), [['finish_errand', { id: '7' }]])
  c = await card()
  assert.deepEqual([c.item.state, c.item.open], ['done', false])
  // pressed again from a page that still shows it: refused, since the button's condition no longer holds, and nothing is used
  assert.equal((await press()).status, 409)
  assert.equal(used.filter(([n]) => n === 'finish_errand').length, 1)
  // the tile follows at its next look
  assert.equal((await card()).old, false)
})

test('the example with a choice (docs/examples/greenhouse), as a home uses it: nothing is read until a house is chosen, then its tile, a project’s board, the card of a link, and “Water it” pressed once', async (t) => {
  const { readFileSync } = await import('node:fs'), { join } = await import('node:path')
  const s = await signIns()
  t.after(() => { useExtensions(null); return s.close() })
  // the service the example stands for: two houses with plants, and a tool that waters one
  const plants = [{ id: '4', house: 'north', name: 'Tomato', bed: 'Bed 1', soil: 22, watered: '2027-01-01T07:00:00Z' }, { id: '5', house: 'north', name: 'Basil', bed: 'Bed 1', soil: 61, watered: '2027-01-02T07:00:00Z' }, { id: '6', house: 'north', name: 'Fig', bed: 'Bed 2', soil: 48, watered: '2027-01-02T07:00:00Z' }, { id: '8', house: 'glass', name: 'Orchid', bed: 'Shelf', soil: 70, watered: '2027-01-02T07:00:00Z' }]
  const seen = (p: typeof plants[number]) => ({ ...p, state: p.soil < 30 ? 'thirsty' : 'fine', thirsty: p.soil < 30, link: `https://greenhouse.example/p/${p.id}` })
  const used: [string, unknown][] = [], reads = { annotations: { readOnlyHint: true } }, takes = { inputSchema: { type: 'object', properties: { id: { type: 'string' }, house: { type: 'string' } } } }
  s.own = {
    tools: [{ name: 'list_houses', description: 'Lists houses.', ...reads, ...takes }, { name: 'list_plants', description: 'The plants of a house.', ...reads, ...takes }, { name: 'get_plant', description: 'One plant.', ...reads, ...takes }, { name: 'water_plant', description: 'Waters a plant.', ...takes }],
    call(name, input) {
      used.push([name, input])
      if (name === 'list_houses') return { answer: { houses: [{ id: 'north', name: 'North house' }, { id: 'glass', name: 'Glass house' }] } }
      if (name === 'list_plants') return input.house ? { answer: { plants: plants.filter((p) => p.house === input.house).map(seen) } } : { error: 'which house?' }
      const one = plants.find((p) => p.id === input.id)
      if (!one) return { error: 'no such plant' }
      if (name === 'water_plant') { if (one.soil >= 30) return { error: 'it is wet enough' }; one.soil = 80 }
      return { answer: seen(one) }
    },
  }
  const x = await world(t, 'mcp', { address: `${s.at}/plain` })
  const b = await x.send({ do: 'connection-in', origin: HOME, port: null, kind: 'mcpapp', address: `${s.at}/mcp`, trust: true } as any); assert.ok(b.ok, b.error)
  const made = await x.w.m.s.handle({ do: 'connection-signed', address: await s.walk(b.connect!.url!) }); assert.ok(made.ok, made.error)
  const id = made.connect!.about!.id
  // the example's file as it stands, only with the stand-in's address where its own service would be
  const file = JSON.parse(readFileSync(join(import.meta.dirname, '../../docs/examples/greenhouse/evoflock-extension.json'), 'utf8'))
  assert.deepEqual(problems(file, 'repository'), [], 'the example is in order as it stands')
  useExtensions([{ ...file, connect: { sign: 'mcp', at: `${s.at}/mcp` }, reaches: [new URL(s.at).hostname] } as Extension])
  const tiles = async () => { const r = await x.send({ do: 'connection-tiles' }); assert.ok(r.ok, r.error); return r.connect!.tiles! }
  const strips = async () => { const r = await x.send({ do: 'connection-strips', project: 3 } as any); assert.ok(r.ok, r.error); return r.connect!.strips! }
  // before the choice: the page asks which house, with the two the service names, and no plant is asked for
  const choices = await x.send({ do: 'connection-choices', id }); assert.ok(choices.ok, choices.error)
  assert.deepEqual(choices.connect!.choices, [{ key: 'house', name: 'House', options: [{ value: 'north', show: 'North house' }, { value: 'glass', show: 'Glass house' }], chosen: null, old: false }])
  assert.equal((await tiles()).length, 0)
  assert.deepEqual(used.filter(([n]) => n === 'list_plants'), [])
  assert.ok((await x.send({ do: 'connection-choose', id, name: 'house', value: 'north' } as any)).ok)
  // Home's tile counts by state, a project's strip is a board by bed: both of the chosen house only
  assert.deepEqual((await tiles()).map((v) => [v.extension, v.widget.show, v.widget.by, v.items.map((i) => [i.title, i.state])]), [['greenhouse', 'count', 'state', [['Tomato', 'thirsty'], ['Basil', 'fine'], ['Fig', 'fine']]]])
  assert.deepEqual((await strips()).map((v) => [v.panel.name, v.needs, v.parts.map((p) => [p.show, p.by, p.items.map((i) => i.bed)])]), [['Beds', [], [['board', 'bed', ['Bed 1', 'Bed 1', 'Bed 2']]]]])
  assert.ok(used.filter(([n]) => n === 'list_plants').every(([, input]) => (input as { house: string }).house === 'north'))
  // a link in a chat becomes its card; "Water it" is there because the plant is thirsty
  const LINK = 'https://greenhouse.example/p/4'
  const card = async () => (await x.send({ do: 'connection-card', link: LINK, fresh: true })).connect!.card!
  let c = await card()
  assert.deepEqual([c.item.title, c.item.state, c.item.soil, (c.buttons as { name: string }[]).map((v) => v.name)], ['Tomato', 'thirsty', 22, ['Water it', 'Open in Greenhouse']])
  const press = () => x.send({ do: 'connection-press', link: LINK, button: 0, seen: { id: '4' } })
  const done = await press(); assert.ok(done.ok, done.error)
  assert.deepEqual(used.filter(([n]) => n === 'water_plant'), [['water_plant', { id: '4' }]])
  c = await card()
  // the page leaves “Water it” out now, since `thirsty` says no; pressed from a page that still shows it, it is refused
  assert.deepEqual([c.item.state, c.item.soil, c.item.thirsty], ['fine', 80, false])
  assert.equal((await press()).status, 409)
  // the other house: the tile follows the choice
  assert.ok((await x.send({ do: 'connection-choose', id, name: 'house', value: 'glass' } as any)).ok)
  assert.deepEqual((await tiles())[0]!.items.map((i) => i.title), ['Orchid'])
})
