import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BadFile, HEAD, MAX_ROWS, cell, dayOf, fresh, markOf, read, rowsOf, write, type Row } from '../src/ticket-files.ts'

test('a CSV is read with quotes, doubled quotes, line breaks in a cell, any line end, a byte order mark and the sign that parts its cells', () => {
  assert.deepEqual(rowsOf('\ufeffa,b,c\r\n"1,5","say ""hi""","two\nlines"\r\n\r\nx,,z\n'), [['a', 'b', 'c'], ['1,5', 'say "hi"', 'two\nlines'], ['x', '', 'z']])
  assert.deepEqual(rowsOf('Titel;Notiz\nKüche streichen;"weiß; matt"\n'), [['Titel', 'Notiz'], ['Küche streichen', 'weiß; matt']], 'a semicolon, as Excel writes in much of Europe')
  assert.deepEqual(rowsOf('a\tb\n1\t2'), [['a', 'b'], ['1', '2']])
  assert.deepEqual(rowsOf('sep=;\na;b\n1,5;2'), [['a', 'b'], ['1,5', '2']], 'Excel’s own first line that names the sign')
  assert.deepEqual(rowsOf('a,b\n5" pipe,ok'), [['a', 'b'], ['5" pipe', 'ok']], 'a quote inside a cell that is not quoted is a letter')
  assert.deepEqual(rowsOf('a,b\n"open,1\n2'), [['a', 'b'], ['open,1\n2']], 'a quote that never closes takes the rest and does not throw')
})

test('days are read in the forms files write them, and a day that is none is not made up', () => {
  for (const [v, d] of [['2027-03-06', '2027-03-06'], ['2027-03-06T10:00:00.000Z', '2027-03-06'], ['2027-03-06 12:30:10', '2027-03-06'], ['06/Mar/27 3:45 PM', '2027-03-06'], ['6 Mar 2027', '2027-03-06'], ['Mar 6, 2027', '2027-03-06'], ['March 6th, 2027', '2027-03-06'],
    ['06.03.2027', '2027-03-06'], ['3/6/2027', '2027-03-06'], ['13/03/2027', '2027-03-13'], ['03/13/2027 10:10', '2027-03-13'], ['2027/3/6', '2027-03-06'], ['6-Mar-27', '2027-03-06']] as const) assert.equal(dayOf(v), d, v)
  for (const v of ['soon', '31/02/2027', '2027-13-01', '', '12', 'Q3', '45000']) assert.equal(dayOf(v), null, v)
  assert.equal(dayOf('03/06/2027', true), '2027-06-03')
  // one row of the column settles it for all of them
  const r = read('Title,Due\nA,03/06/2027\nB,25/06/2027\n')
  assert.deepEqual(r.tickets.map((t) => t.due), ['2027-06-03', '2027-06-25'])
})

test('a list from a spreadsheet becomes tickets: odd signs stay, what cannot be read is counted and said, and nothing is guessed', () => {
  const r = read('Task,Notes,Status,Owner,Deadline,Priority,Budget,Tags\n"Küche streichen 🎨","Farbe: ""Weiß""\nzwei Schichten",In Progress,"Mira, Jon",06.03.2027,High,120,"home; paint"\n,no title,,,,,,\nRufe 山田さん an,,Waiting for Godot,,next week,,,\nKüche streichen 🎨,again,,,,,,\n=SUM(A1:A9),a formula as a title,Done,,,low,,\n')
  assert.equal(r.kind, 'sheet')
  assert.deepEqual(r.tickets.map((t) => [t.title, t.state, t.who, t.due, t.priority]), [['Küche streichen 🎨', 'doing', 'Mira', '2027-03-06', 'high'], ['Rufe 山田さん an', 'todo', null, null, null], ['=SUM(A1:A9)', 'done', null, null, 'low']])
  assert.equal(r.tickets[0]!.about, 'Farbe: "Weiß"\nzwei Schichten'); assert.deepEqual(r.tickets[0]!.labels, ['home', 'paint'])
  assert.deepEqual(r.left, { empty: 1, doubles: 1, over: 0, days: 1, day: 'next week', states: ['Waiting for Godot'], columns: ['Budget'] })
  assert.deepEqual(r.took, { Task: 'title', Notes: 'about', Status: 'state', Owner: 'who', Deadline: 'due', Priority: 'priority', Tags: 'labels' })
  assert.throws(() => read('Colour,Size\nred,3\n'), (e: Error) => e instanceof BadFile && /Title, Summary or Name/.test(e.message) && /Colour, Size/.test(e.message))
  assert.throws(() => read('Title\n'), BadFile)
  // signs that hide or turn text around are taken out, a title is one line
  assert.equal(read('Title\n"pay\u202eexe.fdp\u200b now\nplease"\n').tickets[0]!.title, 'payexe.fdp now please')
})

test('Jira’s CSV: one row per work item, several columns of one name for labels and comments, its own words for states', () => {
  const r = read('Summary,Issue key,Issue id,Issue Type,Status,Priority,Resolution,Assignee,Created,Due date,Description,Labels,Labels,Comment,Comment\n'
    + 'Fix the cart,SHOP-12,10011,Bug,In Review,Highest,,Mira Keller,02/Jan/27 9:15 AM,06/Mar/27 12:00 AM,"Steps:\n1. open",web,urgent,"01/Jan/27 3:45 PM;mira;First look","02/Jan/27 9:00 AM;jon;Fixed in ""main"""\n'
    + 'Write the letter,SHOP-13,10012,Task,Selected for Development,Low,,,02/Jan/27 9:15 AM,,,,,,\n'
    + 'Old thing,SHOP-9,10009,Story,Shipped to customers,Medium,Done,Jon,01/Dec/26 9:15 AM,,,,,,\n')
  assert.equal(r.kind, 'jira')
  assert.deepEqual(r.tickets.map((t) => [t.ref, t.state, t.status, t.priority, t.due]), [['SHOP-12', 'doing', 'In Review', 'high', '2027-03-06'], ['SHOP-13', 'todo', 'Selected for Development', 'low', null], ['SHOP-9', 'done', 'Shipped to customers', null, null]])
  assert.deepEqual(r.tickets[0]!.labels, ['web', 'urgent']); assert.deepEqual(r.tickets[0]!.comments, ['01/Jan/27 3:45 PM;mira;First look', '02/Jan/27 9:00 AM;jon;Fixed in "main"'])
  assert.deepEqual(r.left.states, [], 'a state nobody knows with a resolution is done, not unknown'); assert.deepEqual(r.left.columns, ['Issue Type', 'Created'])
  // the newer names of the same columns
  assert.equal(read('Summary,Work item key,Work type,Status\nA,KEY-1,Task,To Do\n').kind, 'jira')
})

test('Trello: the CSV of a board and its JSON, with lists as states, archived cards as done, checklists and comments', () => {
  const csv = read('Card ID,Card Name,Card URL,Card Description,Labels,Members,Due Date,Attachment Count,List ID,List Name,Board ID,Board Name,Archived\n5f1,Book the hall,https://trello.com/c/abc,By the lake,party (green),Mira,2027-03-06T10:00:00.000Z,0,l1,Doing,b1,Party,false\n5f2,Order cake,https://trello.com/c/abd,,,,,0,l2,Someday maybe,b1,Party,true\n')
  assert.equal(csv.kind, 'trello'); assert.deepEqual(csv.tickets.map((t) => [t.ref, t.state, t.due]), [['5f1', 'doing', '2027-03-06'], ['5f2', 'done', null]])
  const board = { name: 'Party', lists: [{ id: 'l1', name: 'To Do', closed: false }, { id: 'l2', name: 'Doing', closed: false }, { id: 'l3', name: 'Parking lot', closed: false }], members: [{ id: 'm1', fullName: 'Mira Keller', username: 'mira' }],
    cards: [{ id: 'c2', shortLink: 'abd', name: 'Order cake', desc: '', idList: 'l3', pos: 2, closed: false, due: null, idMembers: [], labels: [] }, { id: 'c1', shortLink: 'abc', name: 'Book the hall', desc: 'By the lake', idList: 'l2', pos: 1, closed: false, due: '2027-03-06T10:00:00.000Z', dueComplete: false, idMembers: ['m1'], labels: [{ name: 'party', color: 'green' }, { name: '', color: 'red' }] }, { id: 'c3', shortLink: 'abe', name: 'Old', idList: 'l1', pos: 3, closed: true }, { id: 'c4', name: '   ', idList: 'l1', pos: 4 }],
    checklists: [{ idCard: 'c1', name: 'To ask', checkItems: [{ name: 'Price', state: 'complete' }, { name: 'Chairs', state: 'incomplete' }] }], actions: [{ type: 'commentCard', data: { text: 'Second', card: { id: 'c1' } } }, { type: 'updateCard', data: { card: { id: 'c1' } } }, { type: 'commentCard', data: { text: 'First', card: { id: 'c1' } } }] }
  const r = read(JSON.stringify(board), 'party.json')
  assert.equal(r.kind, 'trello-json')
  assert.deepEqual(r.tickets.map((t) => [t.ref, t.title, t.state, t.who, t.due]), [['abc', 'Book the hall', 'doing', 'Mira Keller', '2027-03-06'], ['abd', 'Order cake', 'todo', null, null], ['abe', 'Old', 'done', null, null]])
  assert.deepEqual([r.tickets[0]!.labels, r.tickets[0]!.checks, r.tickets[0]!.comments], [['party', 'red'], ['Price', 'Chairs'], ['First', 'Second']])
  assert.deepEqual([r.left.empty, r.left.states], [1, ['Parking lot']])
  assert.throws(() => read('{"hello": 1}'), /not a board saved from Trello/); assert.throws(() => read('{oops', 'x.json'), BadFile)
  // the same board as CSV and as JSON names its cards differently, but the same file twice is known
  assert.deepEqual(fresh(r, new Set(r.tickets.slice(0, 2).map((t) => markOf(r.kind, t)))), { tickets: [r.tickets[2]], doubles: 2 })
})

test('the same file twice adds nothing; a plain list is known by its titles', () => {
  const a = read('Title,Status\nPaint,Open\nMove,Open\n'), have = new Set(a.tickets.map((t) => markOf(a.kind, t)))
  assert.deepEqual(fresh(a, have), { tickets: [], doubles: 2 })
  const b = read('Title,Status\npaint,Done\nCarry boxes,Open\n')
  assert.deepEqual(fresh(b, have).tickets.map((t) => t.title), ['Carry boxes'], 'a title in other letters is the same ticket')
})

test('2,000 rows are read fast, and what is past them is counted, not dropped without a word', () => {
  const text = `Title,Description,Status,Due\n${Array.from({ length: 2300 }, (_, i) => `Ticket ${i},"About ${i}, with a comma and a ""quote""\nand a line",${i % 3 ? 'Done' : 'Open'},${1 + (i % 28)}.03.2027`).join('\n')}\n`
  const t0 = performance.now(), r = read(text), ms = performance.now() - t0
  assert.deepEqual([r.tickets.length, r.left.over, r.tickets[1999]!.title], [MAX_ROWS, 300, 'Ticket 1999'])
  assert.ok(ms < 500, `it took ${Math.round(ms)} ms`)
  assert.throws(() => rowsOf('x'.repeat(8_000_001)), /too large/)
})

test('tickets are written as a CSV that a spreadsheet opens: formulas are text, quotes and line breaks hold, and the file reads back as it was', () => {
  for (const [v, c] of [['=1+1', "'=1+1"], ['+49 30 1234', "'+49 30 1234"], ['-5', "'-5"], ['@SUM(A1)', "'@SUM(A1)"], ['\t=1', '"\'\t=1"'], ['plain', 'plain'], ['a,b', '"a,b"'], ['say "hi"', '"say ""hi"""'], ['two\nlines', '"two\nlines"'], [' lead', '" lead"'], ['=HYPERLINK("http://x","y")', '"\'=HYPERLINK(""http://x"",""y"")"']] as const) assert.equal(cell(v), c, v)
  assert.deepEqual([cell(null), cell(12.5)], ['', '12.5'])
  const rows: Row[] = [
    { key: 'WEDD-1', title: '=cmd|\' /C calc\'!A0', about: 'Hall "by the lake"\n+ chairs', status: 'In progress', who: 'Mira', priority: 'high', due: '2027-03-06', comesBack: null, costs: 1200, paid: false, after: [], result: null, done: null, comments: ['-1 from me', 'ok'] },
    { key: 'WEDD-2', title: 'Küche 🎨; streichen', about: '', status: 'Done', who: 'You', priority: 'normal', due: null, comesBack: 'Every Monday', costs: null, paid: null, after: ['WEDD-1'], result: '@home', done: '2027-01-02', comments: [] },
  ]
  const text = write(rows)
  assert.ok(text.startsWith(`\ufeff${HEAD.join(',')},Comment,Comment\r\n`)); assert.ok(text.endsWith('\r\n'))
  assert.equal(rowsOf(text).flat().some((c) => /^[=+\-@\t\r]/.test(c)), false, 'no cell begins like a formula')
  const back = read(text, 'tickets.csv')
  assert.equal(back.kind, 'evoflock')
  assert.deepEqual(back.tickets.map((t) => [t.ref, t.title, t.about, t.state, t.who, t.due, t.priority, t.comments]), [['WEDD-1', "=cmd|' /C calc'!A0", 'Hall "by the lake"\n+ chairs', 'doing', 'Mira', '2027-03-06', 'high', ['-1 from me', 'ok']], ['WEDD-2', 'Küche 🎨; streichen', '', 'done', 'You', null, null, []]])
})
