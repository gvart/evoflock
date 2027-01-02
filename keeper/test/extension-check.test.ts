import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { check, tryProgram } from '../src/extension-check.ts'
import { framed } from '../src/web-looks.ts'
import { screenProblems } from '../src/screen-rules.ts'
import { arrangeProblems } from '../src/arrange-rules.ts'

const EXAMPLE = join(import.meta.dirname, '../../docs/examples/morning-round')
const copy = (change: (v: any) => void = () => {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-'))
  cpSync(EXAMPLE, dir, { recursive: true })
  const at = join(dir, 'evoflock-extension.json'), v = JSON.parse(readFileSync(at, 'utf8'))
  change(v)
  writeFileSync(at, JSON.stringify(v))
  return dir
}

test('the example to copy is in order, for a repository and for a file added by hand', () => {
  const r = check(EXAMPLE)
  assert.equal(r.ok, true, r.lines.join('\n'))
  assert.match(r.lines.join('\n'), /Morning round 0\.1\.0 by Evoflock is in order[\s\S]*reads of the home: waits, work[\s\S]*the screen Who is awake \(its own page round\.html\)[\s\S]*asks to see: agents/)
  const v = JSON.parse(readFileSync(join(EXAMPLE, 'evoflock-extension.json'), 'utf8')), page = readFileSync(join(EXAMPLE, 'round.html'))
  const mine = framed(v.frame, { 'round.html': page.toString('base64') })
  assert.deepEqual([mine.problems, arrangeProblems(v.arrange), screenProblems(v.screens, v.reads, [...mine.files.keys()])], [[], [], []])
})

test('a writer is told what to write, not only that something is wrong', () => {
  const says = (change: (v: any) => void) => { const r = check(copy(change)); assert.equal(r.ok, false); return r.lines.join('\n') }
  assert.match(check(mkdtempSync(join(tmpdir(), 'ext-'))).lines[0]!, /There is no evoflock-extension\.json in .*docs\/examples/)
  assert.match(says((v) => { v.about = 'x'.repeat(93) }), /about: a text of up to 80 letters is needed, and this one has 93/)
  assert.match(says((v) => { v.screen = v.screens; delete v.screens }), /screen: this is not known\. Is it misspelled\? What can stand here: .*screens/)
  assert.match(says((v) => { v.connect = { sign: 'key', base: 'https://api.example.com', how: 'bearer' }; v.reaches = ['api.example.com']; v.reads.waits = { get: '/waits' } }), /reads\.waits\.pick: say which fields of each item you use: "pick": \{ "title": "name" \}/)
  assert.match(says((v) => { v.screens[0].parts[1].by = 'state' }), /parts\.1\.by: the home’s own things are laid out by how they stand: leave "by" out/)
  // the page changed after its sha256 was written down: the right one is printed, and with it the folder is in order again
  const dir = copy()
  writeFileSync(join(dir, 'round.html'), '<!doctype html><title>Other</title>')
  const told = check(dir).lines.join('\n'), sum = /Put this in its place: "([0-9a-f]{64})"/.exec(told)?.[1]
  assert.ok(sum, told)
  const v = JSON.parse(readFileSync(join(dir, 'evoflock-extension.json'), 'utf8'))
  v.frame.files['round.html'] = sum
  writeFileSync(join(dir, 'evoflock-extension.json'), JSON.stringify(v))
  assert.equal(check(dir).ok, true)
  assert.match(says((v) => { v.frame.files['gone.html'] = 'a'.repeat(64) }), /frame\.files\.gone\.html: there is no such file beside evoflock-extension\.json/)
})

const SHELF = join(import.meta.dirname, '../../docs/examples/shelf')
test('the example with a program is in order, and a try of its program says what a home would get', async () => {
  const r = await tryProgram(SHELF), all = r.lines.join('\n')
  assert.equal(r.ok, true, all)
  assert.match(all, /Its program answers\. Tools: list_books \(reads\), get_book \(reads\)/)
  assert.match(all, /reads\.all: 4 items, the first is \{"id":"tides","title":"The Book of Tides"/)
  assert.match(all, /reads\.book: wants \{id\}/)
  assert.match(all, /cards\.0: the link https:\/\/shelf\.example\/book\/tides gives .*"id":"tides".*filled from \{"title":"The Book of Tides","author":"William Thomson","state":"reading","share":0\.7\}/)
})

test('a try of the program names what a home would miss: a field that never comes, a tool that is not there or does not say that it reads', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-'))
  cpSync(SHELF, dir, { recursive: true })
  const at = join(dir, 'evoflock-extension.json'), v = JSON.parse(readFileSync(at, 'utf8'))
  v.reads.all.pick.owner = 'writer'; v.reads.open.tool = 'list_open'
  const code = readFileSync(join(dir, 'server.js'), 'utf8').replace("{ name: 'get_book', description: 'One book by its id.', annotations: { readOnlyHint: true },", "{ name: 'get_book', description: 'One book by its id.',")
  writeFileSync(join(dir, 'server.js'), code); v.program.files['server.js'] = createHash('sha256').update(code).digest('hex')
  writeFileSync(at, JSON.stringify(v))
  const r = await tryProgram(dir), all = r.lines.join('\n')
  assert.equal(r.ok, false, all)
  assert.match(all, /reads\.all\.pick\.owner: no item has "writer"\. An item has: id, title, author, state, pages, read, link, share/)
  assert.match(all, /reads\.open\.tool: the program has no tool "list_open"\. It has: list_books, get_book/)
  assert.match(all, /reads\.book\.tool: "get_book" does not say that it only reads.*"annotations": \{ "readOnlyHint": true \}/)
})

test('a block with a strange name, and a kind that belongs to the other place, are named', () => {
  const says = (change: (v: any) => void) => { const dir = mkdtempSync(join(tmpdir(), 'ext-')); cpSync(SHELF, dir, { recursive: true }); const at = join(dir, 'evoflock-extension.json'), v = JSON.parse(readFileSync(at, 'utf8')); change(v); writeFileSync(at, JSON.stringify(v)); const r = check(dir); assert.equal(r.ok, false); return r.lines.join('\n') }
  assert.match(says((v) => { v.cards[0].show[3].of = '{pages}' }), /cards\.0\.show\.3\.of: this is not known beside "progress"\. A block is one kind with its text, such as \{ "progress": "\{field\}" \}, and beside it may stand: name, mark/)
  assert.match(says((v) => { v.cards[0].show[0].chip = '{state}' }), /one block shows one thing: "title" and "chip" are two blocks/)
  assert.match(says((v) => { v.panel.parts[1].show = 'count'; v.panel.parts[1].by = 'state' }), /panel\.parts\.1\.show: "count" is for the tile on Home \(widget\)\. A part of a panel shows one of list, board/)
  assert.match(says((v) => { v.widget.show = 'board' }), /widget\.show: "board" is for a project's panel\. The tile on Home shows one of/)
})
