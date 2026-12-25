import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Doors, useDoor, type Door, type DoorAnswer } from '../src/doors.ts'
import { Programs, whyNotCommand, wordsOf } from '../src/programs.ts'

const SERVER = fileURLToPath(new URL('./fixtures/tool-server.ts', import.meta.url))
const HOUSE = 'http://house.example'
const value = (a: DoorAnswer) => { assert.equal(a.ok, true, a.ok ? '' : a.error); return JSON.parse(Buffer.from((a as { body: string }).body, 'base64').toString()) }

test('a command is read as its words, and never by a shell', () => {
  assert.deepEqual(wordsOf('uvx blender-mcp'), ['uvx', 'blender-mcp'])
  assert.deepEqual(wordsOf(`  "/Applications/My Tool/run" --name 'a b' "say \\"hi\\"" '' x\\y  `), ['/Applications/My Tool/run', '--name', 'a b', 'say "hi"', '', 'x\\y'])
  assert.deepEqual(wordsOf('echo $HOME `id` $(id)'), ['echo', '$HOME', '`id`', '$(id)'], 'nothing is put in its place')
  assert.equal(whyNotCommand('uvx blender-mcp'), null)
  for (const c of ['', '   ', 'a | b', 'a && b', 'a ; b', 'a > out', 'run "x', 'a\nb', 'x'.repeat(1001), 5]) assert.equal(typeof whyNotCommand(c), 'string', String(c))
})

test('a program’s tool server is started at the first use, in a folder of its own, lists its tools and uses one', async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'programs-'))), started = join(dir, 'started')
  const doors = new Doors(join(dir, 'doors.json')), programs = new Programs({ dir: join(dir, 'programs'), home: dir, env: { ...process.env, STARTED: started, ELECTRON_RUN_AS_NODE: '1' } })
  t.after(() => programs.stopAll())
  const d = doors.openProgram(HOUSE, 'Blender', `"${process.execPath}" "${SERVER}"`, 1)
  assert.throws(() => doors.openProgram(HOUSE, 'blender', 'x', 1), /of that name already/)
  assert.equal(programs.state(d.id), 'off')
  const hands = { trash: async () => {}, program: programs }
  const use = (tool: string, inputs: object = {}, origin = HOUSE) => useDoor(doors, origin, { id: 'x', door: d.id, tool, inputs }, hands, () => 2)
  assert.deepEqual(value(await use('tools/list')).tools.map((x: { name: string }) => x.name), ['get_scene_info', 'execute_code', 'leave'], 'all pages of them')
  assert.equal(programs.state(d.id), 'on')
  assert.deepEqual(value(await use('tools/call', { name: 'get_scene_info' })), { content: [{ type: 'text', text: 'A cube and a lamp.' }] }, 'what the server asks of us in between is turned down')
  assert.deepEqual(value(await use('tools/call', { name: 'execute_code', arguments: { code: 'bpy.ops.mesh.primitive_cube_add()' } })).content[0].text, 'ran: bpy.ops.mesh.primitive_cube_add()')
  assert.deepEqual(readFileSync(started, 'utf8').trim().split('\n'), [join(dir, 'programs', d.id)], 'started once, not in the person’s folders')
  const no = async (a: Promise<DoorAnswer>, say: RegExp) => { const r = await a; assert.equal(r.ok, false); assert.match((r as { error: string }).error, say) }
  await no(use('tools/call', { name: 'nothing' }), /it says no: Unknown tool: nothing/)
  await no(use('resources/read', { uri: 'file:///etc/passwd' }), /only asked for its tools/)
  await no(use('initialize'), /only asked for its tools/)
  await no(use('tools/list', {}, 'http://other.example'), /that door is closed/)
  // it ends in the middle of a call: nobody knows what was done, and the person reads what it said
  const left = await use('tools/call', { name: 'leave' })
  assert.deepEqual([left.ok, !left.ok && left.unsure, !left.ok && left.error], [false, true, 'its tool server ended (3)'])
  assert.match(programs.state(d.id), /its tool server ended \(3\)\. It said: .*Blender is not open/)
  // the next use starts it again
  assert.equal(value(await use('tools/list')).tools.length, 3)
  assert.deepEqual(doors.used(HOUSE, 2).map((u) => [u.name, u.tool, u.what, u.ok, u.changed]), [['Blender', 'tools/list', 'which tools it has', true, false], ['Blender', 'tools/call', 'the tool leave', false, false]])
  // removed: it is stopped
  programs.stop(d.id)
  assert.equal(programs.state(d.id), 'off')
})

test('a command that is not there, or that starts no tool server, is said in plain words', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'programs-')), doors = new Doors(join(dir, 'doors.json')), programs = new Programs({ dir: join(dir, 'programs'), home: dir, env: { PATH: '/usr/bin' } })
  t.after(() => programs.stopAll())
  const use = async (d: Door) => useDoor(doors, HOUSE, { id: 'x', door: d.id, tool: 'tools/list', inputs: {} }, { trash: async () => {}, program: programs })
  const none = await use(doors.openProgram(HOUSE, 'None', 'no-such-command-here --x', 1))
  assert.deepEqual([none.ok, !none.ok && none.error], [false, 'the command "no-such-command-here" was not found on that computer'])
  const other = await use(doors.openProgram(HOUSE, 'Other', `"${process.execPath}" -e "console.log(1)"`, 1))
  assert.deepEqual([other.ok, !other.ok && /its tool server ended/.test(other.error)], [false, true])
  // a list that somebody changed by hand: a program without a command starts nothing
  assert.equal(new Doors(join(dir, 'doors.json')).of(HOUSE).length, 2)
})
