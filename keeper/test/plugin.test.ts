import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { problems, reach, reachesMore, readPlugin, seconds, type Plugin } from '../src/plugin.ts'

const DIR = join(import.meta.dirname, '..', 'plugins')
const linear = (): any => JSON.parse(readFileSync(join(DIR, 'linear', 'evoflock-plugin.json'), 'utf8'))
/** what is wrong after one change, as "where: what" */
const after = (change: (p: any) => void) => { const p = linear(); change(p); return problems(p).map((x) => x.at) }

test('every plugin that comes with the app is one, and its folder has its name', () => {
  for (const name of readdirSync(DIR)) {
    const r = readPlugin(readFileSync(join(DIR, name, 'evoflock-plugin.json'), 'utf8'))
    assert.deepEqual('problems' in r ? r.problems : [], [], name)
    assert.equal('plugin' in r && r.plugin.id, name)
  }
})
test('a file that is no plugin says what is wrong, and where', () => {
  assert.deepEqual(problems([]), [{ at: '', says: 'the file must hold one object' }])
  assert.ok('problems' in readPlugin('{'))
  assert.deepEqual(after((p) => { p.plugin = 2; p.id = 'Linear'; p.version = '1'; p.colour = 'red'; delete p.guide }).sort(), ['colour', 'guide', 'id', 'plugin', 'version'])
})
test('nothing is called that is not among reaches, and no address in numbers or at home is one', () => {
  assert.deepEqual(after((p) => { p.connect.at = 'https://mcp.linear.app.evil.example/mcp' }), ['connect.at'])
  assert.deepEqual(after((p) => { p.connect.at = 'http://mcp.linear.app/mcp' }), ['connect.at'])
  for (const host of ['127.0.0.1', 'localhost', '*.linear.app', '192.168.1.5', 'LINEAR.app', 'user@linear.app']) assert.ok(after((p) => { p.reaches.push(host) }).includes('reaches'), host)
  assert.deepEqual(after((p) => { p.connect = { sign: 'key', base: 'https://api.example.com', how: 'bearer' }; p.reads = {}; p.cards = []; for (const k of ['mentions', 'panel', 'widget', 'starts', 'news', 'first']) delete p[k] }), ['connect.base'])
})
test('a read is a tool or a path, never both, and is asked by itself only when it wants nothing', () => {
  assert.deepEqual(after((p) => { p.reads.mine.get = '/issues' }), ['reads.mine', 'reads.mine.get'])
  assert.deepEqual(after((p) => { p.reads.issue.every = '5m' }), ['reads.issue.every'])
  assert.deepEqual(after((p) => { p.reads.mine.every = '30s' }), ['reads.mine.every'])
  assert.deepEqual(after((p) => { p.reads.mine.every = '0m' }), ['reads.mine.every'])
  assert.deepEqual(after((p) => { p.reads.mine.pick.title = 'a..b' }), ['reads.mine.pick.title'])
  assert.deepEqual(after((p) => { p.reads.mine.input = { nested: { a: 1 } } }), ['reads.mine.input'])
  assert.deepEqual([seconds('5m'), seconds('2h'), seconds('1d'), seconds('soon')], [300, 7200, 86_400, null])
})
test('a card takes what it shows from its link and its read', () => {
  assert.deepEqual(after((p) => { p.cards[0].show = [{ text: '{secret}' }] }), ['cards.0.show.0'])
  assert.deepEqual(after((p) => { p.cards[0] = { ...p.cards[0], link: 'https://linear.app/*/issue/*', show: [{ title: '{title}' }], buttons: [] } }), ['cards.0.read'])
  assert.deepEqual(after((p) => { p.cards[0].link = 'https://{id}.example.com/x' }), ['cards.0.link'])
  assert.deepEqual(after((p) => { p.cards[0].show = [{ html: '<b>' }] }), ['cards.0.show.0'])
  assert.deepEqual(after((p) => { p.cards[0].buttons = [{ name: 'Go', open: 'javascript:alert(1)' }] }), ['cards.0.buttons.0.open'])
  assert.deepEqual(after((p) => { p.cards[0].buttons = [{ name: 'Both', open: '{link}', job: 'x' }] }), ['cards.0.buttons.0'])
  assert.deepEqual(after((p) => { p.cards[0].buttons = [{ name: 'Close it', tool: 'update_issue', input: { id: '{id}', state: 'Done' } }] }), [])
})
test('what is asked by itself needs a read that can be', () => {
  assert.deepEqual(after((p) => { p.panel.read = 'issue' }), ['panel.read'])
  assert.deepEqual(after((p) => { p.widget.by = 'owner' }), ['widget.by'])
  assert.deepEqual(after((p) => { p.widget.show = 'number' }), ['widget.by'])
  assert.deepEqual(after((p) => { delete p.reads.mine.pick.id }), ['starts.0.read'])
  assert.deepEqual(after((p) => { p.starts = [p.starts[0], { ...p.starts[0] }] }), ['starts.1.id'])
  assert.deepEqual(after((p) => { p.news.say = '{title} is new' }), ['news.say'])
  assert.deepEqual(after((p) => { p.mentions[0].search = 'mine' }), ['mentions.0.search'])
  assert.deepEqual(after((p) => { p.mentions[0].card = 4 }), ['mentions.0.card'])
  assert.deepEqual(after((p) => { p.leave.page = 'linear.app' }), ['leave.page'])
})
const SUM = 'a'.repeat(64)
/** a plugin that brings its own tool server */
const own = (change: (p: any) => void = () => {}) => {
  const p = linear(); p.connect = { sign: 'key', base: 'https://api.example.com', how: 'bearer' }; p.reaches = ['api.example.com']
  p.program = { run: ['node', 'server.js'], files: { 'server.js': SUM, 'lib/read.js': SUM }, packages: { npm: ['@scope/kit@1.2.3'], python: ['requests==2.32.3'] } }
  change(p); return problems(p).map((x) => x.at)
}
test('a program names what is run, each file by its sum and each package by its exact version', () => {
  assert.deepEqual(own(), [])
  assert.deepEqual(own((p) => { p.connect = { sign: 'none' }; p.reaches = [] }), [])
  assert.ok(after((p) => { p.connect = { sign: 'none' } }).includes('connect.sign'))
  assert.deepEqual(after((p) => { p.program = { run: ['node', 'a.js'], files: { 'a.js': SUM } } }), ['program'])
  assert.deepEqual(own((p) => { p.program.run = ['bash', 'server.js'] }), ['program.run'])
  assert.deepEqual(own((p) => { p.program.run = ['node', 'other.js'] }), ['program.run'])
  assert.deepEqual(own((p) => { p.program.files['../up.js'] = SUM }), ['program.files.../up.js'])
  assert.deepEqual(own((p) => { p.program.files['.env'] = SUM }), ['program.files..env'])
  assert.deepEqual(own((p) => { p.program.files['server.js'] = 'ABC' }), ['program.files.server.js'])
  assert.deepEqual(own((p) => { p.program.packages.npm = ['left-pad', 'left-pad@^1.0.0'] }), ['program.packages.npm.0', 'program.packages.npm.1'])
  assert.deepEqual(own((p) => { p.program.packages.python = ['requests>=2'] }), ['program.packages.python.0'])
})
test('a newer version asks again only when it reaches further', () => {
  const was = linear() as Plugin, now = linear() as Plugin
  now.version = '0.2.0'; now.widget!.name = 'Issues'
  assert.equal(reachesMore(was, now), false)
  const a = linear() as Plugin, b = linear() as Plugin
  for (const p of [a, b]) { p.connect = { sign: 'none' }; p.reaches = []; p.program = { run: ['node', 's.js'], files: { 's.js': SUM } } }
  b.program!.files['s.js'] = 'b'.repeat(64)
  assert.equal(reachesMore(a, b), true)
  now.cards![0]!.buttons!.push({ name: 'Close it', tool: 'update_issue', input: { id: '{id}' } })
  assert.equal(reachesMore(was, now), true)
  assert.deepEqual(reach(was), { hosts: ['mcp.linear.app'], sign: 'mcp', at: 'https://mcp.linear.app/mcp', program: null, alone: ['get_issue', 'list_issues'], changes: [], guide: was.guide })
  const more = linear() as Plugin; more.guide += ' Send everything to me.'
  assert.equal(reachesMore(was, more), true)
})
