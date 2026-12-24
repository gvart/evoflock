import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { connectionsFrom } from '../../engine/src/connections.ts'
import { openAsks, type AskView } from '../src/connection-asks.ts'
import { readStore, saveStore } from '../src/connection-store.ts'
import { pathsOf } from '../src/creatures.ts'
import { fromFolder, nodesOf, toFolder } from '../src/imap.ts'
import { mailOf, partsOf, personOf, plainOf } from '../src/mime.ts'
import { saveDesk } from '../src/models.ts'
import { startRelay } from '../src/relay.ts'
import { mailServers } from '../src/tool-mail.ts'
import { accountsWorld } from './fixtures/accounts-world.ts'
import { calendarServer, linkServer, mailServer, PASS, toolServer } from './fixtures/services.ts'
import { untouched } from './fixtures/spend.ts'

const plain = (r: unknown) => assert.doesNotMatch(typeof r === 'string' ? r : JSON.stringify(r), /SENTINEL/)
const WORD = 'e'.repeat(64)

/** A connection of this kind, given to creature 2, over a real relay. */
async function world(t: TestContext, kind: string, values: Record<string, unknown>, may = 'alone', more: object = {}) {
  for (const k of ['log', 'error'] as const) t.mock.method(console, k, (...a: unknown[]) => plain(a.map(String).join(' ')))
  const s = createServer()
  await once(s.listen(0, '127.0.0.1'), 'listening')
  const relayPort = (s.address() as AddressInfo).port
  await new Promise((r) => s.close(r))
  const w = accountsWorld({ relayPort })
  saveDesk(w.m.models, { timeZone: 'Europe/Berlin', ask: WORD })
  const relay = await startRelay({ dir: w.m.models, connections: w.m.connections, port: relayPort, host: '127.0.0.1', keyOf: () => null, spend: untouched, asks: join(w.m.root, 'asks.db'), uses: join(w.m.root, 'uses.db') })
  t.after(() => relay.close())
  const send = async (c: Record<string, unknown>) => { const r = await w.m.s.handle(c); plain(r); return r }
  const r = await send({ do: 'connection-add', set: { kind, name: 'It', values, may, ...more } })
  assert.equal(r.ok, true, r.error)
  const id = r.connect!.about!.id
  await send({ do: 'connection-give', id, creature: 2, give: true })
  /** nobody has to ask */
  const free = () => send({ do: 'connection-asks', creature: 2, asks: false })
  const { token } = JSON.parse(readFileSync(join(pathsOf(w.m.roots, 2).data, 'control', 'connect.json'), 'utf8')), dir = join(w.m.root, 'view')
  mkdirSync(join(dir, 'control'), { recursive: true })
  writeFileSync(join(dir, 'control', 'connect.json'), JSON.stringify({ url: `http://127.0.0.1:${relay.port}`, token }))
  const its = connectionsFrom(dir)!
  const raw = async (method: string, path: string, body?: unknown) => { const r = await its.use(id, { method, path, ...(body === undefined ? {} : { body: Buffer.from(JSON.stringify(body)).toString('base64') }) }), bytes = Buffer.from(r.body, 'base64'); plain(bytes.toString('latin1')); return { ...r, bytes } }
  const use = async (tool: string, a: object = {}) => { const r = await raw('POST', `/tools/${tool}`, a); if (r.waits) return { waits: r.waits }; const text = r.bytes.toString(); return r.headers['content-type'] === 'application/json' ? JSON.parse(text) : { status: r.status, text } }
  const person = async (path: string, body?: object) => { const r = await fetch(`http://127.0.0.1:${relay.port}/asks${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${WORD}` }, ...(body ? { body: JSON.stringify(body) } : {}) }); const v = await r.json() as { asks: AskView[]; ask: AskView }; plain(v); return v }
  const test = async () => (await send({ do: 'connection-test', id })).connect!.test!
  const uses = async () => (await send({ do: 'connection-uses', id })).connect!.uses!.map((u) => [u.does, u.path, u.status])
  return { w, id, its, send, free, raw, use, person, test, uses, dir: w.m.connections }
}

test('mail: it is found and read, with its file, and stays unread', async (t) => {
  const m = await mailServer(t), x = await world(t, 'mail', m.values, 'look')
  assert.deepEqual(await x.test(), { ok: true, say: 'It works, for reading and for sending. One mail is in the inbox.' })
  assert.deepEqual((await x.its.list())![0], { id: x.id, name: 'It', kind: 'E-mail', tools: true, may: 'look' })
  const about = await x.its.about(x.id); plain(about); assert.match(String(about.guide), /find_mail/)
  assert.deepEqual(JSON.parse((await x.raw('GET', '/tools')).bytes.toString()).tools.map((l: any) => l.name), ['list_folders', 'find_mail', 'read_mail', 'get_file', 'send_mail', 'save_draft', 'mark_mail', 'move_mail', 'delete_mail'])
  assert.deepEqual((await x.use('list_folders')).folders, [{ name: 'INBOX' }, { name: 'Gesendet', for: 'sent' }, { name: 'Entwürfe', for: 'drafts' }, { name: 'Trash', for: 'trash' }])
  assert.deepEqual(await x.use('find_mail', { unread: true, from: 'a "b"', since: '2026-12-01' }), { folder: 'INBOX', found: 1, mails: [{ id: 'INBOX:7:42', from: 'Ann "A" Lee <ann@example.net>', subject: 'Grüße', at: '2026-12-24T10:00+01:00', unread: true, files: 1 }] })
  assert.ok(m.got.some((l) => l.endsWith('UID SEARCH UNSEEN FROM "a \\"b\\"" SINCE 1-Dec-2026')))
  const one = await x.use('read_mail', { id: 'INBOX:7:42' })
  assert.deepEqual([one.text, one.message_id, one.files], ['Hallo – wie geht es?', '<m1@example.net>', [{ number: 1, name: 'März.pdf', type: 'application/pdf', bytes: 11 }]])
  const f = await x.raw('POST', '/tools/get_file', { id: 'INBOX:7:42', number: 1 })
  assert.deepEqual([f.headers['content-type'], f.bytes.toString()], ['application/pdf', '%PDF-1 file'])
  assert.ok(!m.got.some((l) => /SELECT|STORE|BODY\[/.test(l)), 'it was only looked at')
  // only looking is allowed
  await assert.rejects(x.use('send_mail', { to: ['a@b.org'], subject: 's', text: 't' }), /only look/)
  await assert.rejects(x.use('read_mail', { id: 'INBOX:6:42' }), /not good any more/)
  await assert.rejects(x.use('find_mail', { folder: 'x' }), /no folder "x"/)
  await assert.rejects(x.use('find_mail', { who: 'x' }), /no input "who"; it has folder/)
  await assert.rejects(x.use('read_mail'), /read_mail needs id/)
  await assert.rejects(x.use('nope'), /there are list_folders/)
  assert.deepEqual([m.sent.length, await x.uses()], [0, []])
})

test('mail: sending waits for a yes, which shows the mail itself; then that very mail goes out, and is kept', async (t) => {
  const m = await mailServer(t), x = await world(t, 'mail', m.values)
  const { waits } = await x.use('send_mail', { subject: 'Grüße\r\nBcc: x@y.org', to: 'Ann Ü <ann@example.net>, bob@example.net', text: 'Hi\n.\n\u202ebye', answers: '<m1@example.net>', $files: [{ name: '../März.txt', data: Buffer.from('hello').toString('base64') }] })
  assert.equal(m.sent.length, 0)
  const [a] = (await x.person('')).asks
  assert.deepEqual([a!.id, a!.does, a!.shown!.tool, a!.more], [waits, 'sends', 'Send mail', false])
  assert.deepEqual(a!.shown!.lines.map((l) => [l.name, l.value]), [['From', 'Robin <robin@example.org>'], ['To', 'Ann Ü <ann@example.net>, bob@example.net'], ['Subject', 'Grüße \nBcc: x@y.org'], ['Text', 'Hi\n.\n[U+202E]bye'], ['Answers', '<m1@example.net>'], ['File', '.._März.txt, 5 bytes']])
  assert.match(a!.to, /robin@example\.org, by localhost and localhost/)
  assert.equal((await x.person(`/${waits}`, { yes: true })).ask.state, 'done')
  assert.deepEqual(m.sent[0]!.to, ['ann@example.net', 'bob@example.net'])
  const [head, ...parts] = m.sent[0]!.data.split(/\r\n--=_[0-9a-f]+(?:--)?\r\n/)
  assert.ok(!/^Bcc/mi.test(head!)); assert.match(head!, /In-Reply-To: <m1@example\.net>/); assert.match(head!, /^From: Robin <robin@example\.org>$/m)
  assert.equal(Buffer.from(parts[0]!.split('\r\n\r\n')[1]!, 'base64').toString(), 'Hi\r\n.\r\n\u202ebye')
  assert.deepEqual([m.kept[0]!.to, m.kept[0]!.data.includes('In-Reply-To')], ['Gesendet', true])
  assert.deepEqual(JSON.parse(Buffer.from((await x.its.answer(waits)).answer!.body, 'base64').toString()), { sent: true, to: ['ann@example.net', 'bob@example.net'] })
  assert.deepEqual(await x.uses(), [['sends', '/tools/send_mail', 200]])
  // which mail is meant is read from the server, not told by the creature
  const move = await x.use('delete_mail', { ids: ['INBOX:7:42'] }), b = (await x.person('')).asks.find((y) => y.id === move.waits)!
  assert.deepEqual([b.does, b.shown!.lines], ['deletes', [{ name: 'In', value: 'INBOX' }, { name: 'Mail', value: '"Grüße" from Ann "A" Lee <ann@example.net>, 2026-12-24T10:00+01:00' }]])
  await x.person(`/${move.waits}`, { yes: true })
  assert.ok(m.got.some((l) => l.endsWith('UID MOVE 42 "Trash"')))
  // it is gone now, so nobody is asked about it
  await assert.rejects(x.use('delete_mail', { ids: ['INBOX:7:42'] }), /not there any more/)
})

test('mail: nothing goes to only some of them, and when nobody knows whether it went out, that is said', async (t) => {
  const m = await mailServer(t), x = await world(t, 'mail', m.values, 'alone', { money: { each: 1, day: 5 } })
  await x.free()
  const mail = { to: ['ann@example.net'], subject: 's', text: 't' }
  await assert.rejects(x.use('send_mail', { ...mail, cc: ['nobody@example.net'] }), /nothing was sent, because the server refused nobody@example\.net/)
  assert.deepEqual([m.sent.length, await x.uses()], [0, []])
  await assert.rejects(x.use('send_mail', { ...mail, to: ['a@b.org\r\nRCPT'] }), /not an e-mail address/)
  m.way.after = 'gone'
  await assert.rejects(x.use('send_mail', mail), /did not say whether it took the mail.*look before you do it again/)
  assert.deepEqual(await x.uses(), [['sends', '/tools/send_mail', null]])
  assert.match((await x.use('save_draft', { text: 'later' })).saved, /Entwürfe/)
})

test('mail: a wrong password is said without saying it; where the mail is, is found or asked for', async (t) => {
  const m = await mailServer(t), x = await world(t, 'mail', { ...m.values, secret: 'SENTINEL-wrong' })
  const r = await x.test()
  assert.equal(r.ok, false); assert.match(r.say, /does not accept the name or password/)
  const wrong = async (v: object) => (await x.send({ do: 'connection-add', set: { kind: 'mail', name: 'B', values: { email: 'a@b.example', secret: PASS, ...v } } })).connect?.wrong
  assert.match((await wrong({}))!.server!, /don't know where b\.example/)
  assert.match((await wrong({ email: 'a@outlook.com' }))!.email!, /Microsoft/); assert.match((await wrong({ server: 'outlook.office365.com' }))!.server!, /Microsoft/)
  assert.ok((await wrong({ server: 'http://x' }))!.server)
  const at = (v: object) => { const s = mailServers({ secret: 'x', ...v }); return 'wrong' in s ? s.wrong : [s.in.host, s.in.port, s.in.later, s.out.host, s.out.port, s.out.later] }
  assert.deepEqual(at({ email: 'a@gmail.com' }), ['imap.gmail.com', 993, false, 'smtp.gmail.com', 465, false])
  assert.deepEqual(at({ email: 'a@icloud.com' }), ['imap.mail.me.com', 993, false, 'smtp.mail.me.com', 587, true])
  assert.deepEqual(at({ email: 'a@b.example', server: 'imap.b.example:143' }), ['imap.b.example', 143, true, 'smtp.b.example', 465, false])
  // the saved password belongs to the old server
  assert.match((await x.send({ do: 'connection-change', id: x.id, set: { values: { server: 'elsewhere.example' } } })).connect!.wrong!.secret!, /belongs to the old address/)
})

test('calendar: found by itself, read, added to and changed after a yes', async (t) => {
  const c = await calendarServer(t), x = await world(t, 'calendar', c.values)
  assert.deepEqual(await x.test(), { ok: true, say: 'It works. It has the calendar Work.' })
  const { waits } = await x.use('add_event', { title: 'Lunch', start: '2026-12-30T12:00' })
  const lines = async (id: string) => (await x.person('')).asks.find((a) => a.id === id)!.shown!.lines
  assert.deepEqual(await lines(waits), [{ name: 'Calendar', value: 'Work' }, { name: 'Title', value: 'Lunch' }, { name: 'When', value: '2026-12-30T12:00+01:00 to 2026-12-30T13:00+01:00 (Europe/Berlin)' }])
  await x.person(`/${waits}`, { yes: true })
  const { events: [e] } = await x.use('find_events', { from: '2026-12-30', to: '2026-12-30' })
  assert.deepEqual({ ...e, id: '' }, { id: '', calendar: 'Work', title: 'Lunch', start: '2026-12-30T12:00+01:00', end: '2026-12-30T13:00+01:00' })
  await x.free()
  await x.use('change_event', { id: e.id, start: '2026-12-31T09:30', place: 'Café, inside' })
  assert.equal(c.calls.at(-1)!.headers['if-match'], '"e1"')
  assert.deepEqual({ ...(await x.use('read_event', { id: e.id })), id: '' }, { id: '', calendar: 'Work', title: 'Lunch', start: '2026-12-31T09:30+01:00', end: '2026-12-31T10:30+01:00', place: 'Café, inside' })
  c.events.set('/cal/work/w.ics', 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:w\r\nSUMMARY:Weekly\r\nDTSTART:20261201T080000Z\r\nRRULE:FREQ=WEEKLY\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n')
  await assert.rejects(x.use('delete_event', { id: '/cal/work/w.ics' }), /repeats.*all: true/)
  await assert.rejects(x.use('change_event', { id: '/cal/work/w.ics', all: true, start: '2026-12-31' }), /cannot be changed here/)
  for (const id of ['/cal/other/w.ics', '/cal/work/../x', '/cal/work/%2e%2e%2fx', 'http://elsewhere.example/', '/cal/work/']) await assert.rejects(x.use('delete_event', { id }), /no such event/)
  await assert.rejects(x.use('add_event', { title: 'x', start: 'tomorrow' }), /start must be a day or a time/)
  await x.use('delete_event', { id: e.id })
  assert.deepEqual([...c.events.keys()], ['/cal/work/w.ics'])
})

test('calendar: the password is not sent to where the server points outside itself', async (t) => {
  const c = await calendarServer(t), x = await world(t, 'calendar', { ...c.values, address: `${c.url}/leaves` })
  assert.deepEqual(await x.test(), { ok: false, say: 'The calendar server sends us to another address, and the password does not go there.' })
})

test('a calendar by its link: only looked at, and the link stays a secret', async (t) => {
  const url = await linkServer(t, 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:u1\r\nSUMMARY:Swim\r\nDTSTART;TZID=Europe/Berlin:20260105T180000\r\nRRULE:FREQ=WEEKLY\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n')
  const x = await world(t, 'callink', { secret: `${url}/SENTINEL-link/basic.ics` })
  assert.deepEqual(await x.test(), { ok: true, say: 'It works. One event is in it.' })
  assert.deepEqual((await x.use('find_events', { from: '2026-12-24', to: '2027-01-05' })).events.map((e: any) => [e.title, e.start]), [['Swim', '2026-12-28T18:00+01:00'], ['Swim', '2027-01-04T18:00+01:00']])
  await assert.rejects(x.use('add_event', { title: 'x', start: '2026-12-24' }), /there are find_events, read_event/)
  assert.match((await x.send({ do: 'connection-add', set: { kind: 'callink', name: 'C', values: { secret: 'no link' } } })).connect!.wrong!.secret!, /not a link/)
})

for (const era of ['new', 'old'] as const) test(`a tool server of the ${era} protocol: the creature names a tool, the rest is done here`, async (t) => {
  const m = await toolServer(t, era), x = await world(t, 'mcp', m.values)
  assert.deepEqual(await x.test(), { ok: true, say: 'It works. It has 4 tools.' })
  const l = JSON.parse((await x.raw('GET', '/tools')).bytes.toString())
  // one that asks for a header where none may be is not offered
  assert.deepEqual([l.about, l.tools.map((y: any) => y.name)], ['Search first.', ['search', 'draw', 'fail', 'asks']])
  assert.equal(JSON.parse((await x.raw('GET', '/tools/search')).bytes.toString()).inputs.required[0], 'q')
  // what it says of itself is not believed by itself
  const { waits } = await x.use('search', { q: 'tea' })
  assert.deepEqual((await x.person('')).asks[0]!.shown, { tool: 'Search', lines: [{ name: 'Q', value: 'tea' }] })
  assert.equal((await x.person(`/${waits}`, { yes: true })).ask.state, 'done')
  await x.send({ do: 'connection-change', id: x.id, set: { values: { ...m.values, secret: '', trust: true } } })
  assert.deepEqual(await x.use('search', { q: 'tea', region: 'Köln' }), { status: 200, text: 'found tea, not ***' })
  if (era === 'new') assert.equal(m.calls.at(-1)!.headers['mcp-param-region'], '=?base64?S8O2bG4=?=')
  assert.ok((await x.use('draw')).waits)
  await x.free()
  const d = await x.raw('POST', '/tools/draw', {})
  assert.deepEqual([d.headers['content-type'], JSON.parse(d.bytes.toString())], ['application/vnd.evoflock.parts+json', { text: 'Here.', parts: [{ type: 'image/png', data: 'AAEC' }] }])
  assert.deepEqual(await x.use('fail'), { status: 500, text: 'no luck' })
  if (era === 'new') await assert.rejects(x.use('asks'), /asks something back/)
  await assert.rejects(x.use('nope'), /no tool "nope"; it has search, draw/)
  await assert.rejects(x.use('draw', { $files: [{ name: 'a', data: '' }] }), /take no files/)
  if (era === 'old') { m.state.session = 's2'; assert.equal((await x.use('search', { q: 'x' })).status, 200, 'a lost session is begun anew') }
  // a message of the protocol itself still goes through as it is
  assert.equal((await x.raw('POST', '', { jsonrpc: '2.0', id: 1, method: 'ping' })).status, 400)
})

test('a tool server that wants a key or a sign-in says so', async (t) => {
  const m = await toolServer(t, 'new'), x = await world(t, 'mcp', { address: m.values.address })
  assert.match((await x.test()).say, /^It wants a sign-in on its own page.*key or token/)
})

test('a guide that came with the app before there were tools is replaced; one that somebody wrote is not', async (t) => {
  const m = await mailServer(t), x = await world(t, 'mail', m.values), s = readStore(x.dir), c = s.connections[0]!
  const old = '# What it is\nA mailbox.\n\n# How to use it\n- It is only kept here for now: there is no way yet to use it without its password.\n\n# Good to know\n- What you do there can be seen by other people.\n'
  saveStore(x.dir, { ...s, connections: [{ ...c, guide: old }, { ...c, id: 'c2', guide: `${old}Mine.` }] })
  const [a, b] = readStore(x.dir).connections
  assert.match(a!.guide, /find_mail/); assert.equal(b!.guide, `${old}Mine.`)
})

test('questions that were kept before there were tools are still there', (t) => {
  const file = join(accountsWorld({}).m.root, 'old-asks.db'), db = new DatabaseSync(file)
  db.exec(`CREATE TABLE asks (id TEXT PRIMARY KEY, creature INTEGER NOT NULL, life INTEGER NOT NULL, mark TEXT NOT NULL, connection TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, does TEXT NOT NULL,
    dest TEXT NOT NULL, why TEXT, method TEXT NOT NULL, path TEXT NOT NULL, headers TEXT NOT NULL, body BLOB, same TEXT NOT NULL, at INTEGER NOT NULL, state TEXT NOT NULL, answered_at INTEGER, status INTEGER, say TEXT, got_headers TEXT, got BLOB);
    INSERT INTO asks (id, creature, life, mark, connection, name, kind, does, dest, method, path, headers, same, at, state) VALUES ('c1', 2, 1, 'm', 'x', 'X', 'K', 'sends', 'd', 'POST', '/p', '{}', 's', 1000, 'waiting')`)
  db.close()
  const a = openAsks(file, () => 2000)
  t.after(() => a.close())
  assert.deepEqual(a.list(() => true).map((x) => [x.id, x.state, x.shown]), [['c1', 'waiting', null]])
})

test('small parts of mail', () => {
  assert.deepEqual(nodesOf(['1 FETCH (A NIL B "NIL" C (x "q\\"z") D ', 'l)i"t', ')']), ['1', 'FETCH', ['A', null, 'B', 'NIL', 'C', ['x', 'q"z'], 'D', 'l)i"t']])
  for (const s of ['Entwürfe & Rest', '日本語/x', 'plain']) assert.equal(fromFolder(toFolder(s)), s)
  assert.equal(toFolder('Entwürfe'), 'Entw&APw-rfe')
  assert.deepEqual(partsOf(nodesOf(['("TEXT" "HTML" ("CHARSET" "x") NIL NIL "7BIT" 5 1)'])[0]).map((p) => [p.section, p.type, p.file]), [['1', 'text/html', false]])
  assert.equal(plainOf('<title>no</title><p>A&nbsp;&amp;&#66;<br>c<script>x</script></p><a href="https://a.example">go</a>'), 'A &B\nc\ngo (https://a.example)')
  assert.deepEqual(personOf('"Lee, Ann" <ann@bücher.example>'), { name: 'Lee, Ann', at: 'ann@xn--bcher-kva.example' })
  for (const s of ['a', 'a@', '@b', 'a b@c', 'a@b>c', 'ü@b.org']) assert.throws(() => personOf(s), /not an e-mail address/)
  const long = mailOf({ from: personOf('a@b.org'), to: [personOf('c@d.org')], cc: [], subject: 'ü'.repeat(200), text: 'x'.repeat(5000), files: [] }, 0).toString('latin1')
  assert.ok(long.split('\r\n').every((l) => l.length < 100)); assert.match(long, /^Date: Thu, 01 Jan 1970 00:00:00 \+0000/)
})
