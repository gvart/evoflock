import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { check, tryPages, tryProgram } from '../src/extension-check.ts'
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

const ERRANDS = join(import.meta.dirname, '../../docs/examples/errands')
test('the example with a sign-in is in order, and a try with its written answers fills a card and says what each button would do', async () => {
  const r = await tryProgram(ERRANDS), all = r.lines.join('\n')
  assert.equal(r.ok, true, all)
  assert.match(all, /It changes with a yes: finish_errand/)
  assert.match(all, /Tried with answers\.json, not with the service: list_errands, get_errand, finish_errand \(changes\)/)
  assert.match(all, /reads\.mine: 2 items/)
  assert.match(all, /cards\.0: the link https:\/\/errands\.example\/e\/7 gives .*"id":"7"/)
  assert.match(all, /buttons\.0 “Done”: asks “Done at Errands, in your name\?”, and after the yes uses finish_errand with \{"id":"7"\}\. It is not used here/)
  assert.match(all, /buttons\.1 “Give to an agent”: writes into the chat box: Do the errand “Renew the domain”: https:\/\/errands\.example\/e\/7/)
  assert.match(all, /buttons\.2 “Open in Errands”: opens https:\/\/errands\.example\/e\/7/)
})
test('a try with written answers names a button that is not shown, a tool that is not there, and a count without its field', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-')), file = join(dir, 'evoflock-extension.json')
  cpSync(ERRANDS, dir, { recursive: true })
  const e = JSON.parse(readFileSync(file, 'utf8'))
  // done: the button is not shown, and that is said without calling it wrong
  const answers = JSON.parse(readFileSync(join(dir, 'answers.json'), 'utf8'))
  writeFileSync(join(dir, 'answers.json'), JSON.stringify({ ...answers, get_errand: { ...answers.get_errand, open: false } }))
  let r = await tryProgram(dir)
  assert.equal(r.ok, true, r.lines.join('\n')); assert.match(r.lines.join('\n'), /buttons\.0 “Done”: not shown here, since "open" is empty or no/)
  // the read picks no such field, and the button names a tool nobody has
  e.cards[0].buttons[0] = { name: 'Done', tool: 'close_errand', input: { id: '{id}' } }
  writeFileSync(file, JSON.stringify(e))
  r = await tryProgram(dir)
  assert.equal(r.ok, false)
  assert.match(r.lines.join('\n'), /buttons\.0\.tool: answers\.json has no tool "close_errand"\. It has: list_errands, get_errand, finish_errand/)
  // a button that hangs on a field no read picks is refused before anything is tried
  e.cards[0].buttons[1] = { name: 'Later', job: 'Later: {title}', if: 'waits' }
  writeFileSync(file, JSON.stringify(e))
  assert.match(check(dir).lines.join('\n'), /buttons\.1\.if: a field that is known here: id, link, title, state, owner, due, open/)
  e.cards[0].buttons[1] = { name: 'Later', job: 'Later: {title}' }
  // a count without its field is told what a count is, not what a board is
  delete e.widget.by; writeFileSync(file, JSON.stringify(e))
  assert.match(check(dir).lines.join('\n'), /widget\.by: a count says how many there are of each value of one field/)
  // without answers it says how to write them
  const bare = mkdtempSync(join(tmpdir(), 'ext-'))
  writeFileSync(join(bare, 'evoflock-extension.json'), readFileSync(join(ERRANDS, 'evoflock-extension.json')))
  assert.match((await tryProgram(bare)).lines.join('\n'), /write answers\.json beside it/)
})

// the browser of the page tests; where there is none, the check says how to get one, and these tests have nothing to open
const BROWSER = process.env.CHROMIUM ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : '')
test('a page of one’s own is opened as the app would: what it says before and after it is told, what it asks the network for, what it throws', { skip: !BROWSER && 'no browser here' }, async () => {
  process.env.CHROMIUM = BROWSER
  const ok = await tryPages(EXAMPLE), all = ok.lines.join('\n')
  assert.equal(ok.ok, true, all)
  assert.match(all, /screens\.1 “Who is awake” \(round\.html\): opened\. Before it is told anything it says: “Who is awake Waiting for the home/)
  assert.match(all, /told 3 agents, as after the person's yes, it says: “Who is awake Echo awake Moss asleep Pip working”/)
  // a page that does not listen, fetches something and throws: each is named
  const dir = mkdtempSync(join(tmpdir(), 'ext-')), file = join(dir, 'evoflock-extension.json')
  cpSync(EXAMPLE, dir, { recursive: true })
  const page = '<!doctype html><title>x</title><p>Always the same</p><script>fetch("https://elsewhere.example/data").catch(() => {}); undefinedThing()</script>'
  writeFileSync(join(dir, 'round.html'), page)
  const e = JSON.parse(readFileSync(file, 'utf8')); e.frame.files['round.html'] = createHash('sha256').update(page).digest('hex'); writeFileSync(file, JSON.stringify(e))
  const bad = await tryPages(dir), said = bad.lines.join('\n')
  assert.equal(bad.ok, false, said)
  assert.match(said, /it looks the same after it was told its agents\. A page listens with addEventListener\('message'/)
  assert.match(said, /it asked for https:\/\/elsewhere\.example\/data\. A page has no network/)
  assert.match(said, /it threw “undefinedThing is not defined”/)
  // an extension without a page of its own has none to open
  assert.match((await tryPages(ERRANDS)).lines.join('\n'), /brings no page of its own/)
})

test('the example with a choice: a try takes the first that the service names for the choice, and says what the tile and the board would show', async () => {
  const at = join(import.meta.dirname, '../../docs/examples/greenhouse')
  const r = await tryProgram(at), all = r.lines.join('\n')
  assert.equal(r.ok, true, all)
  assert.match(all, /choose\.house: a person is asked “House\?” with 2 to choose from \(North house, Glass house\)\. Tried here with "North house", as \{house\} = "north"/)
  assert.match(all, /reads\.plants: 3 items/)
  assert.doesNotMatch(all, /reads\.plants: wants/)
  assert.match(all, /widget “Plants”: counts 1 thirsty, 2 fine/)
  assert.match(all, /panel “Beds”: a board with the columns 2 Bed 1, 1 Bed 2/)
  assert.match(all, /cards\.0: the link https:\/\/greenhouse\.example\/p\/4 gives .*"house":"north".*"id":"4"/)
  assert.match(all, /buttons\.0 “Water it”: asks “Water it at Greenhouse, in your name\?”, and after the yes uses water_plant with \{"id":"4"\}/)
  // a choice whose value the service never gives is named
  const dir = mkdtempSync(join(tmpdir(), 'ext-')); cpSync(at, dir, { recursive: true })
  const file = join(dir, 'evoflock-extension.json'), v = JSON.parse(readFileSync(file, 'utf8'))
  v.reads.houses.pick.id = 'number'; writeFileSync(file, JSON.stringify(v))
  const bad = await tryProgram(dir)
  assert.equal(bad.ok, false)
  assert.match(bad.lines.join('\n'), /reads\.houses\.pick\.id: no item has "number"\. An item has: id, name/)
})

test('what a home does with a key, and what it does not use yet (starts and news), is said with the check', () => {
  const at = join(import.meta.dirname, '../../docs/examples/greenhouse')
  const dir = mkdtempSync(join(tmpdir(), 'ext-')); cpSync(at, dir, { recursive: true })
  const file = join(dir, 'evoflock-extension.json'), v = JSON.parse(readFileSync(file, 'utf8'))
  assert.doesNotMatch(check(dir).lines.join('\n'), /yet/)
  delete v.choose; delete v.cards; delete v.widget; delete v.panel
  v.connect = { sign: 'key', base: 'https://greenhouse.example/v1', how: 'bearer' }
  v.reads = { plants: { get: '/plants', items: 'plants', pick: { title: 'name' } } }
  v.reads = { plants: { get: '/plants', items: 'plants', pick: { title: 'name' }, every: '15m' } }
  v.news = { read: 'plants', say: '{new} new plants' }
  writeFileSync(file, JSON.stringify(v))
  const r = check(dir), all = r.lines.join('\n')
  assert.equal(r.ok, true, all)
  assert.match(all, /A home asks its person for the key and uses it only to read from https:\/\/greenhouse\.example\/v1/)
  assert.match(all, /A home hands "news" of an extension to no agent/)
  assert.doesNotMatch(all, /"starts"/)
  v.reads.plants.pick.id = 'id'; v.starts = [{ id: 'fresh', name: 'New plants', read: 'plants', when: 'new' }]
  writeFileSync(file, JSON.stringify(v))
  assert.match(check(dir).lines.join('\n'), /A home shows each of "starts" on the extension’s row with a switch, and all are off/)
  // the shape of "leave" is said, not only that something is missing
  v.leave = 'https://greenhouse.example/settings'; delete v.news; writeFileSync(file, JSON.stringify(v))
  assert.match(check(dir).lines.join('\n'), /leave: the page where a person removes Evoflock at the service, as \{ "page": "https:\/\/…" \}/)
})

test('the example for a service with a key (docs/examples/harbour-weather) is in order, and its run fills tile and card from answers by path', async () => {
  const at = join(import.meta.dirname, '../../docs/examples/harbour-weather')
  const r = await tryProgram(at), all = r.lines.join('\n')
  assert.equal(r.ok, true, all)
  assert.match(all, /Tried with answers\.json, not with the service: \/harbours\/now, \/harbours\/\{id\}\. In a home each is a GET below the address, with the person’s key\./)
  assert.match(all, /reads\.now: 2 items/)
  assert.match(all, /widget “Wind now”: 2 lines, the first says "Kiel"/)
  assert.match(all, /cards\.0: the link https:\/\/weather\.example\/h\/kiel gives .*"id":"kiel".*its card is filled from \{"title":"Kiel","value":14,"state":"gale from 18:00"\}/)
  assert.match(all, /“Explain it to me”: writes into the chat box: Explain the weather at Kiel\./)
  // without answers it says how to write them for paths; an answer that is missing is named by its path
  const dir = mkdtempSync(join(tmpdir(), 'ext-')); cpSync(join(at, 'evoflock-extension.json'), join(dir, 'evoflock-extension.json'))
  assert.match((await tryProgram(dir)).lines.join('\n'), /write answers\.json beside it: \{ "<path of a read>": <what the service answers there> \}/)
  writeFileSync(join(dir, 'answers.json'), JSON.stringify({ '/harbours/today': {} }))
  const bad = await tryProgram(dir)
  assert.equal(bad.ok, false); assert.match(bad.lines.join('\n'), /reads\.now\.get: answers\.json has no answer for "\/harbours\/now"\. It has: \/harbours\/today/)
})
