import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Doors } from '../../desktop/src/doors.ts'
import { Doorway } from '../../desktop/src/doorway.ts'
import { Programs } from '../../desktop/src/programs.ts'
import { connectionsFrom } from '../../engine/src/connections.ts'
import type { AskView } from '../src/connection-asks.ts'
import { pathsOf } from '../src/creatures.ts'
import { doorHub } from '../src/doors.ts'
import { saveDesk } from '../src/models.ts'
import { startRelay } from '../src/relay.ts'
import { connectionPages } from '../src/web-connections.ts'
import { doorPages } from '../src/web-doors.ts'
import { accountsWorld } from './fixtures/accounts-world.ts'
import { untouched } from './fixtures/spend.ts'

const WORD = 'e'.repeat(64)
const freePort = async () => { const s = createServer(); await once(s.listen(0, '127.0.0.1'), 'listening'); const { port } = s.address() as AddressInfo; await new Promise((r) => s.close(r)); return port }

/** A house with its relay and the addresses of its page, and the app on a "laptop" with one folder. Nothing but the app touches
 *  the folder: the house only hears what the app answers. */
async function world(t: TestContext, change: boolean) {
  for (const k of ['log', 'error'] as const) t.mock.method(console, k, () => {})
  const relayPort = await freePort()
  const w = accountsWorld({ relayPort })
  saveDesk(w.m.models, { timeZone: 'Europe/Berlin', ask: WORD })
  const relay = await startRelay({ dir: w.m.models, connections: w.m.connections, port: relayPort, host: '127.0.0.1', keyOf: () => null, spend: untouched, asks: join(w.m.root, 'asks.db'), uses: join(w.m.root, 'uses.db') })
  const send = (c: Record<string, unknown>) => w.m.s.handle(c)
  // the page's addresses, as web.ts has them
  const json = (res: ServerResponse, status: number, v: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)) }
  const readBody = async (req: IncomingMessage) => { const parts: Buffer[] = []; for await (const p of req) parts.push(p as Buffer); return JSON.parse(Buffer.concat(parts).toString('utf8') || '{}') as unknown }
  const doorRoute = doorPages({ ask: send as never, json }), connectionRoute = connectionPages({ ask: send as never, json, readBody, withName: (id) => ({ id, name: null }), log: () => {}, now: Date.now })
  const page = createServer((req, res) => { const u = new URL(req.url!, 'http://x'); void (async () => { if (!await doorRoute(req, res, u.pathname) && !await connectionRoute(req, res, u.pathname, u.searchParams)) json(res, 404, {}) })() })
  await once(page.listen(0, '127.0.0.1'), 'listening')
  const origin = `http://127.0.0.1:${(page.address() as AddressInfo).port}`

  // the laptop
  const laptop = mkdtempSync(join(tmpdir(), 'laptop-')), folder = join(laptop, 'Blender docs'), bin = join(laptop, 'bin')
  mkdirSync(join(folder, 'manual'), { recursive: true }); mkdirSync(bin)
  writeFileSync(join(folder, 'manual', 'modifiers.md'), '# Modifiers\nBevel rounds the edges.\nMirror copies one half.\n')
  writeFileSync(join(folder, '.env'), 'KEY=SENTINEL')
  writeFileSync(join(laptop, 'private.txt'), 'SENTINEL outside')
  const doors = new Doors(join(laptop, 'app', 'doors.json'))
  // a stand-in for the window: it says what it was asked for
  const browser = { changes: (tool: string) => tool === 'type' || tool === 'press', what: (tool: string) => tool, use: async (tool: string, a: Record<string, unknown>) => ({ ok: true as const, type: 'application/json', body: Buffer.from(JSON.stringify({ did: tool, ...a })).toString('base64') }) }
  const program = new Programs({ dir: join(laptop, 'app', 'programs'), home: laptop })
  let at: string | null = origin
  const way = new Doorway({ doors, fetch, origin: () => at, computerName: 'MacBook', hands: { trash: async (p) => { renameSync(p, join(bin, `${readdirSync(bin).length}-${basename(p)}`)) }, browser, program }, changed: () => {} })
  t.after(async () => { program.stopAll(); way.stop(); page.closeAllConnections(); page.close(); await relay.close() })
  const door = doors.open(origin, folder, change, Date.now())
  await way.sync()
  assert.equal(way.trouble, null)
  const id = doors.get(door.id, origin)!.connection!
  assert.ok(id, 'the house knows the door')
  assert.equal((await send({ do: 'connection-give', id, creature: 2, give: true })).ok, true)

  const { token } = JSON.parse(readFileSync(join(pathsOf(w.m.roots, 2).data, 'control', 'connect.json'), 'utf8')), dir = join(w.m.root, 'view')
  mkdirSync(join(dir, 'control'), { recursive: true })
  writeFileSync(join(dir, 'control', 'connect.json'), JSON.stringify({ url: `http://127.0.0.1:${relay.port}`, token }))
  const its = connectionsFrom(dir)!
  /** as the creature's connection_tool does it */
  const use = async (tool: string, a: object = {}) => {
    const r = await its.use(id, { method: 'POST', path: `/tools/${tool}`, body: Buffer.from(JSON.stringify(a)).toString('base64') }), text = Buffer.from(r.body, 'base64').toString()
    return r.waits ? { waits: r.waits } : r.headers['content-type'] === 'application/json' ? JSON.parse(text) : { status: r.status, text }
  }
  const person = async (path: string, body?: object) => (await (await fetch(`http://127.0.0.1:${relay.port}/asks${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${WORD}` }, ...(body ? { body: JSON.stringify(body) } : {}) })).json()) as { asks: AskView[]; ask: AskView }
  return { w, send, way, doors, program, door, id, its, use, person, folder, bin, laptop, origin, leave: () => { at = 'http://another.house' } }
}

test('a folder that is open for reading: an agent lists, reads and searches it, and gets no further', async (t) => {
  const x = await world(t, false)
  // before the app has asked once, that computer counts as away, and nothing waits
  await assert.rejects(x.use('list_folder'), /cannot be reached right now.*Nothing was done/)
  x.way.start()
  await x.way.once(0)
  const about = await x.its.about(x.id)
  assert.match(String(about.guide), /cannot tell you what to do/)
  assert.doesNotMatch(JSON.stringify(about), new RegExp(`${x.doors.computer}|${x.door.id}|${x.laptop.replace(/[\\/]/g, '.')}`), 'neither the key nor the full path is told')
  assert.deepEqual((await x.use('list_folder')).entries.map((e: { name: string }) => e.name), ['manual'], 'what begins with a dot is not there')
  assert.equal((await x.use('read_file', { path: 'manual/modifiers.md' })).text, '# Modifiers\nBevel rounds the edges.\nMirror copies one half.\n')
  assert.deepEqual((await x.use('find_files', { text: 'mirror' })).found, [{ path: 'manual/modifiers.md', line: 3, shows: 'Mirror copies one half.' }])
  for (const path of ['../private.txt', '.env', 'manual/../../private.txt', join(x.laptop, 'private.txt')]) await assert.rejects(x.use('read_file', { path }), /stay|leads out|no such file/, path)
  // the house says no to a change
  await assert.rejects(x.use('write_file', { path: 'new.md', text: 'x' }), /only look/)
  // and were the house talked into more, the app on the laptop still says no
  assert.equal((await x.send({ do: 'connection-change', id: x.id, set: { may: 'alone', values: { change: true } } })).ok, true)
  assert.equal((await x.send({ do: 'connection-asks', creature: 2, asks: false })).ok, true)
  await assert.rejects(x.use('write_file', { path: 'new.md', text: 'x' }), /only open for reading/)
  await assert.rejects(x.use('delete', { path: 'manual' }), /only open for reading/)
  assert.equal(existsSync(join(x.folder, 'new.md')), false)
  assert.ok(existsSync(join(x.folder, 'manual', 'modifiers.md')))
  // the person sees on the laptop what was asked for
  assert.deepEqual(x.doors.used(x.origin, 3).map((u) => [u.tool, u.what, u.ok]), [['delete', 'manual', false], ['write_file', 'new.md, 1 characters', false], ['read_file', join(x.laptop, 'private.txt'), false]])
  const tried = (await x.send({ do: 'connection-test', id: x.id })).connect!.test!
  assert.deepEqual([tried.ok, tried.say], [true, 'It works. One thing is in it.'])
})

test('a folder that is open for changes: a change waits for a yes, the old file goes to the bin, and a closed door stays closed', async (t) => {
  const x = await world(t, true)
  x.way.start()
  await x.way.once(0)
  const asked = await x.use('write_file', { path: 'manual/modifiers.md', text: 'New words.', replace: true })
  assert.ok(asked.waits, 'a creature is asked about by default')
  assert.equal(readFileSync(join(x.folder, 'manual', 'modifiers.md'), 'utf8').startsWith('# Modifiers'), true)
  const [ask] = (await x.person('')).asks
  assert.equal(ask!.to, 'Blender docs on MacBook')
  assert.deepEqual(ask!.shown, { tool: 'Write file', lines: [{ name: 'Folder', value: 'Blender docs on MacBook' }, { name: 'Path', value: 'manual/modifiers.md' }, { name: 'Text', value: 'New words.' }, { name: 'Replace', value: 'yes' }] })
  assert.equal((await x.person(`/${asked.waits}`, { yes: true })).ask.state, 'done')
  assert.equal(readFileSync(join(x.folder, 'manual', 'modifiers.md'), 'utf8'), 'New words.')
  assert.deepEqual(readdirSync(x.bin), ['0-modifiers.md'], 'what was there is in the bin')
  // without asking, once the person said so
  assert.equal((await x.send({ do: 'connection-asks', creature: 2, asks: false })).ok, true)
  assert.equal((await x.send({ do: 'connection-change', id: x.id, set: { may: 'alone' } })).ok, true)
  assert.deepEqual(await x.use('write_file', { path: 'notes/today.md', text: 'hello' }), { written: 'notes/today.md', bytes: 5 })
  await assert.rejects(x.use('write_file', { path: 'notes/today.md', text: 'again' }), /already; give replace/)
  await assert.rejects(x.use('write_file', { path: 'notes/run.sh', text: 'rm -rf ~' }), /never written from here/)
  await assert.rejects(x.use('write_file', { path: '.zshrc', text: 'x' }), /begin with a dot/)
  await assert.rejects(x.use('move', { from: 'notes/today.md', to: 'notes/today.command' }), /never renamed into one/)
  assert.deepEqual(await x.use('move', { from: 'notes/today.md', to: 'kept/today.md' }), { moved: 'notes/today.md', to: 'kept/today.md' })
  assert.equal((await x.use('delete', { path: 'kept' })).deleted, 'kept')
  assert.equal(existsSync(join(x.folder, 'kept')), false)
  assert.equal(readdirSync(x.bin).length, 2)
  // closed on the laptop: at once, whatever the house still says. Another folder is still open, so the app goes on asking
  mkdirSync(join(x.laptop, 'Other'))
  x.doors.open(x.origin, join(x.laptop, 'Other'), false, Date.now())
  x.doors.close(x.door.id)
  await assert.rejects(x.use('list_folder'), /that door is closed/)
})

test('a door belongs to one house, and one that is removed in the house is closed on the laptop too', async (t) => {
  const x = await world(t, true)
  await x.way.once(0)
  // the app looks at another house now: what the first one still asks is refused
  const waits = x.use('list_folder')
  x.leave()
  const calls = (await x.send({ do: 'door-next', computer: x.doors.computer })).door!.calls!
  assert.equal(calls.length, 1)
  const { useDoor } = await import('../../desktop/src/doors.ts')
  const a = await useDoor(x.doors, 'http://another.house', calls[0], { trash: async () => {} })
  assert.deepEqual(a, { ok: false, status: 403, error: 'that door is closed: your person closed it on their computer' })
  assert.equal((await x.send({ do: 'door-answer', computer: x.doors.computer, id: calls[0]!.id, answer: a })).ok, true)
  await assert.rejects(waits, /that door is closed/)
  // another computer cannot answer in its place
  assert.equal((await x.send({ do: 'door-answer', computer: 'f'.repeat(32), id: calls[0]!.id, answer: a })).ok, false)
})

test('removed in the house: the door is closed on the laptop', async (t) => {
  const x = await world(t, false)
  assert.equal((await x.send({ do: 'connection-remove', id: x.id })).ok, true)
  await x.way.sync()
  assert.equal(x.doors.get(x.door.id, x.origin), null)
})

test('what waits for a computer: given out once, lost when nobody fetches it, and not known when it was fetched and never answered', async () => {
  let now = 0
  const h = doorHub(() => now), key = `${'a'.repeat(32)}.${'b'.repeat(32)}`, never = new AbortController().signal
  await assert.rejects(h.ask(key, 'list_folder', {}, false, never), /cannot be reached/)
  await assert.rejects(h.ask('typed by hand', 'list_folder', {}, false, never), /not made by the Evoflock app/)
  assert.deepEqual(await h.next('a'.repeat(32), 0), [])
  await assert.rejects(h.next('../x', 0), /the id the app made/)
  const first = h.ask(key, 'read_file', { path: 'a' }, false, never)
  const [call] = await h.next('a'.repeat(32), 0)
  assert.deepEqual({ ...call, id: '' }, { id: '', door: 'b'.repeat(32), tool: 'read_file', inputs: { path: 'a' } })
  assert.deepEqual(await h.next('a'.repeat(32), 0), [], 'nobody gets it twice')
  assert.throws(() => h.answer('c'.repeat(32), call!.id, { ok: true, type: 'text/plain', body: '' }), /nobody waits/)
  h.answer('a'.repeat(32), call!.id, { ok: true, type: 'text/plain', body: Buffer.from('hi').toString('base64') })
  assert.equal((await first).body.toString(), 'hi')
  // a change that was fetched and never answered: nobody knows
  const gone = new AbortController(), second = h.ask(key, 'write_file', {}, true, gone.signal)
  await h.next('a'.repeat(32), 0)
  gone.abort()
  await assert.rejects(second, (e: Error) => e.constructor.name === 'Unsure')
  // one that nobody fetched was not done
  const gone2 = new AbortController(), third = h.ask(key, 'write_file', {}, true, gone2.signal)
  gone2.abort()
  await assert.rejects(third, (e: Error) => e.constructor.name === 'Refused' && /Nothing was done/.test(e.message))
  // a call wakes whoever waits for one
  const waits = h.next('a'.repeat(32), 5000), fourth = h.ask(key, 'list_folder', {}, false, never)
  const got = await waits
  assert.equal(got.length, 1)
  h.answer('a'.repeat(32), got[0]!.id, { ok: false, status: 404, error: 'there is no such folder' })
  await assert.rejects(fourth, /no such folder/)
  now += 31_000
  await assert.rejects(h.ask(key, 'list_folder', {}, false, never), /cannot be reached/)
})

test('the browser window: reading needs no yes, typing and pressing wait for one that shows the page and the name', async (t) => {
  const x = await world(t, false)
  const b = x.doors.openBrowser(x.origin, Date.now())
  await x.way.sync()
  const id = x.doors.browser(x.origin)!.connection!
  assert.ok(id && b.id)
  assert.equal((await x.send({ do: 'connection-give', id, creature: 2, give: true })).ok, true)
  const listed = (await x.send({ do: 'connection-list' })).connect!.connections!.find((c) => c.id === id)!
  assert.deepEqual([listed.kind, listed.name, listed.may], ['browser', 'Browser window on MacBook', 'ask'])
  x.way.start()
  await x.way.once(0)
  const use = async (tool: string, a: object = {}) => {
    const r = await x.its.use(id, { method: 'POST', path: `/tools/${tool}`, body: Buffer.from(JSON.stringify(a)).toString('base64') }), text = Buffer.from(r.body, 'base64').toString()
    return r.waits ? { waits: r.waits } : JSON.parse(text)
  }
  assert.deepEqual(await use('open_page', { url: 'https://docs.blender.org' }), { did: 'open_page', url: 'https://docs.blender.org' })
  assert.deepEqual(await use('follow_link', { number: 3 }), { did: 'follow_link', number: 3 })
  const asked = await use('type', { page: 'https://example.com/search', field: 1, named: 'Search', text: 'bevel', enter: true })
  assert.ok(asked.waits)
  const ask = (await x.person('')).asks.find((a) => a.id === asked.waits)!
  assert.equal(ask.to, 'A browser window on MacBook')
  assert.deepEqual(ask.shown, { tool: 'Type', lines: [{ name: 'Window', value: 'A browser window on MacBook' }, { name: 'Page', value: 'https://example.com/search' }, { name: 'Named', value: 'Search' }, { name: 'Text', value: 'bevel' }, { name: 'Enter', value: 'yes' }] })
  assert.equal((await x.person(`/${asked.waits}`, { yes: true })).ask.state, 'done')
  assert.deepEqual(x.doors.used(x.origin, 1).map((u) => [u.name, u.tool, u.ok, u.changed]), [['Browser window', 'type', true, true]])
  // switched off on the laptop: closed at once
  x.doors.close(b.id)
  await assert.rejects(use('open_page', { url: 'https://example.com' }), /that door is closed/)
})

test('a program with a tool server: the app starts it, an agent sees its tools, and each use waits for a yes that shows what goes in', async (t) => {
  const x = await world(t, false)
  const p = x.doors.openProgram(x.origin, 'Blender', `"${process.execPath}" "${fileURLToPath(new URL('../../desktop/test/fixtures/tool-server.ts', import.meta.url))}"`, Date.now())
  await x.way.sync()
  const id = x.doors.get(p.id, x.origin)!.connection!
  assert.ok(id)
  assert.equal((await x.send({ do: 'connection-give', id, creature: 2, give: true })).ok, true)
  const listed = (await x.send({ do: 'connection-list' })).connect!.connections!.find((c) => c.id === id)!
  assert.deepEqual([listed.kind, listed.name, listed.may], ['program', 'Blender on MacBook', 'ask'])
  assert.doesNotMatch(JSON.stringify(listed), /tool-server/, 'the house never learns the command')
  x.way.start()
  await x.way.once(0)
  const ask = async (method: string, path: string, a?: object) => {
    const r = await x.its.use(id, { method, path, ...(a ? { body: Buffer.from(JSON.stringify(a)).toString('base64') } : {}) }), text = Buffer.from(r.body, 'base64').toString()
    return r.waits ? { waits: r.waits } : JSON.parse(text)
  }
  assert.equal(x.program.state(p.id), 'off', 'not started before somebody uses it')
  const tools = await ask('GET', '/tools')
  assert.deepEqual(tools.tools.map((tool: { name: string }) => tool.name), ['get_scene_info', 'execute_code', 'leave'])
  assert.equal(x.program.state(p.id), 'on')
  // every use asks first, also of a tool that says it only reads: nobody here has looked at that server
  const look = await ask('POST', '/tools/get_scene_info', {})
  assert.ok(look.waits)
  const run = await ask('POST', '/tools/execute_code', { code: 'bpy.ops.mesh.primitive_cube_add()' })
  assert.ok(run.waits)
  const shown = (await x.person('')).asks.find((a) => a.id === run.waits)!
  assert.equal(shown.to, 'Blender on MacBook')
  assert.equal(shown.shown!.tool, 'Execute code')
  assert.match(JSON.stringify(shown.shown!.lines), /bpy\.ops\.mesh\.primitive_cube_add\(\)/)
  const done = (await x.person(`/${run.waits}`, { yes: true })).ask
  assert.equal(done.state, 'done')
  assert.equal((await x.person(`/${look.waits}`, { yes: false })).ask.state, 'no')
  assert.deepEqual(x.doors.used(x.origin, 1).map((u) => [u.name, u.tool, u.what, u.ok]), [['Blender', 'tools/call', 'the tool execute_code', true]])
  // removed on the laptop: closed at once, also for a use that got a yes
  x.doors.close(p.id)
  const late = await ask('POST', '/tools/execute_code', { code: 'import os' })
  const closed = (await x.person(`/${late.waits}`, { yes: true })).ask
  assert.deepEqual([closed.state, closed.say], ['failed', 'that door is closed: your person closed it on their computer'])
})
