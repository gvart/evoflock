import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chat, No, type Life } from '../src/chat.ts'
import { Projects } from '../src/projects.ts'
import { OVERVIEW, codeFor, codeOf, columnOf, columnsFrom, kindOf, overviewFrom, PLAIN_COLUMNS, TEAM_COLUMNS } from '../src/project-board.ts'

const T0 = Date.UTC(2026, 11, 24), MIN = 60_000, DAY = 24 * 60 * MIN
function world() {
  const dir = mkdtempSync(join(tmpdir(), 'board-')), now = { t: T0 }
  const who = new Map<number, string>([[1, 'Alba'], [2, 'Moss'], [3, 'Pip']])
  const people = { ids: () => [...who.keys()], name: (id: number) => who.get(id) ?? null, comes: () => null, wants: () => null, life: (id: number) => (who.has(id) ? { id: 1, bornAt: T0, alone: false } : undefined) }
  const chat = new Chat(join(dir, 'chat.db'), () => now.t, people)
  const all = new Projects(join(dir, 'projects.db'), () => now.t, people, () => chat)
  chat.lent = (id, by) => all.lends(id, by)
  const me = (id: number): Life => ({ creature: id, life: 1 })
  const act = (id: number, what: string, x: object = {}) => all.act(me(id), { do: what, ...x }, null)
  const seen = new Map<number, number>()
  const news = (id: number) => { const v = chat.next(me(id), seen.get(id) ?? 0, 0); seen.set(id, v.seen); return v.events.filter((e) => e.kind === 'work').map((e) => [e.what, e.step ?? null, e.wakes]) }
  const at = (id: number) => Object.fromEntries(all.get(id).steps.map((s) => [s.n, s.column]))
  return { all, now, act, news, at, me }
}
const no = (fn: () => unknown, m: RegExp, status?: number) => assert.throws(fn, (e) => e instanceof No && m.test(e.message) && (status === undefined || e.status === status), String(m))
/** Alba is in charge; Moss records, Alba draws, and writing rests on both. */
const GUIDE = { name: 'Bird guide for the shop', team: [1, 2], lead: 1, steps: [{ title: 'Record', about: 'Seven birds, a minute each.', who: 2, after: [] }, { title: 'Draw', who: 1, after: [] }, { title: 'Write', who: 1, after: [0, 1] }] }

test('the letters of a ticket come from the name of its project, and a ticket stands where its work is', () => {
  assert.deepEqual(['Tide clock shop', 'A bird guide', 'Ünïcode, the page', '??', 'Go'].map(codeOf), ['TIDE', 'ABG', 'UNIC', 'T', 'G'])
  assert.deepEqual([{ state: 'waits', station: null }, { state: 'ready', station: null }, { state: 'working', station: null }, { state: 'asks', station: null }, { state: 'stuck', station: null }, { state: 'shown', station: null }, { state: 'ready', station: 'check' }, { state: 'working', station: 'out' }, { state: 'done', station: null }].map(kindOf), ['todo', 'todo', 'doing', 'doing', 'doing', 'review', 'review', 'out', 'done'])
  // one that was begun stays with what is worked on while it can go on; one that was put aside rests where it was
  assert.deepEqual([{ state: 'ready', station: null, begun: true }, { state: 'ready', station: null, begun: false }, { state: 'waits', station: 'out', begun: true }, { state: 'waits', station: null, begun: true }].map(kindOf), ['doing', 'todo', 'out', 'todo'])
  // without a column for what goes out, it stands with what is looked at
  assert.equal(columnOf(PLAIN_COLUMNS, { state: 'ready', station: 'out' }, null).id, 'review')
  assert.equal(columnOf(TEAM_COLUMNS, { state: 'ready', station: 'out' }, null).id, 'out')
  // a column it was put into holds only while it is of that kind, and one of work holds before the work began
  const film = columnsFrom([{ name: 'Ideas', kind: 'todo' }, { name: 'Script', kind: 'doing' }, { name: 'Voice and cut', kind: 'doing' }, { name: 'Posted', kind: 'done' }], [])
  assert.deepEqual(film.map((c) => c.id), ['ideas', 'script', 'voice-and-cut', 'posted'])
  assert.equal(columnOf(film, { state: 'working', station: null }, 'voice-and-cut').name, 'Voice and cut')
  assert.equal(columnOf(film, { state: 'ready', station: null }, 'voice-and-cut').name, 'Voice and cut')
  assert.equal(columnOf(film, { state: 'done', station: null }, 'voice-and-cut').name, 'Posted')
  assert.equal(columnOf(film, { state: 'shown', station: null }, null).name, 'Script', 'no column for what is looked at: with the work')
})

test('columns of one’s own need something to do, to work on and done, in that order', () => {
  const bad = (v: unknown, m: RegExp) => no(() => columnsFrom(v, TEAM_COLUMNS), m)
  bad([{ name: 'A', kind: 'todo' }, { name: 'B', kind: 'doing' }], /3 to 8 columns/)
  bad([{ name: 'A', kind: 'todo' }, { name: 'B', kind: 'todo' }, { name: 'C', kind: 'done' }], /worked on/)
  bad([{ name: 'A', kind: 'doing' }, { name: 'B', kind: 'todo' }, { name: 'C', kind: 'done' }], /go from what is to do/)
  bad([{ name: 'A', kind: 'todo' }, { name: 'a', kind: 'doing' }, { name: 'C', kind: 'done' }], /same name/)
  bad([{ name: 'A', kind: 'todo' }, { name: 'B', kind: 'later' }, { name: 'C', kind: 'done' }], /kind of a column/)
  bad([{ name: 'x'.repeat(31), kind: 'todo' }, { name: 'B', kind: 'doing' }, { name: 'C', kind: 'done' }], /30 letters/)
  // a column that is renamed keeps its id, so that what stands in it stays
  assert.deepEqual(columnsFrom([{ id: 'todo', name: 'Ideas', kind: 'todo' }, { id: 'doing', name: 'Making', kind: 'doing' }, { name: 'Making it better', kind: 'doing' }, { id: 'done', name: 'Out', kind: 'done' }], TEAM_COLUMNS).map((c) => c.id), ['todo', 'doing', 'making-it-better', 'done'])
})

test('a project has a board: keys, columns by the work, and how soon', () => {
  const { all, act, at } = world()
  let p = all.create(GUIDE)
  assert.deepEqual([p.code, p.ownColumns, p.columns.map((c) => c.name)], ['BIRD', false, ['To do', 'In progress', 'In review', 'Done']])
  assert.deepEqual(p.steps.map((s) => [s.key, s.column, s.priority]), [['BIRD-1', 'todo', null], ['BIRD-2', 'todo', null], ['BIRD-3', 'todo', null]])
  all.start(p.id)
  act(2, 'take', { step: 1 })
  assert.equal(at(p.id)[1], 'doing')
  act(2, 'hand_in', { step: 1, text: 'Seven recordings.' })
  assert.equal(at(p.id)[1], 'review', 'handed in, it waits for a yes')
  all.answer(all.waiting()[0]!.id, true, undefined)
  assert.equal(at(p.id)[1], 'done')
  p = all.change(p.id, { code: 'GUIDE' })
  assert.equal(p.steps[1]!.key, 'GUIDE-2')
  no(() => all.change(p.id, { code: 'guide' }), /capital letters/)
  p = all.stepChange(p.id, p.steps[1]!.id, { priority: 'high' })
  assert.equal(p.steps[1]!.priority, 'high')
  assert.equal(all.stepChange(p.id, p.steps[1]!.id, { priority: 'normal' }).steps[1]!.priority, null)
  no(() => all.stepChange(p.id, p.steps[1]!.id, { priority: 'now' }), /high, normal or low/)
  // whoever is in charge can say it too, and the agents read it
  act(1, 'ticket', { step: 3, priority: 'low' })
  no(() => act(2, 'ticket', { step: 3, priority: 'low' }), /not in charge/, 403)
  const seen = all.seenBy({ creature: 2, life: 1 })!.projects[0] as { board: string[]; steps: { key: string; column: string; priority?: string }[] }
  assert.deepEqual([seen.board, seen.steps.map((s) => [s.key, s.column, s.priority])], [['To do', 'In progress', 'In review', 'Done'], [['GUIDE-1', 'Done', undefined], ['GUIDE-2', 'To do', undefined], ['GUIDE-3', 'To do', 'low']]])
  // a team that sends things out has a column for that
  assert.deepEqual(all.change(p.id, { roles: { 2: 'operator' } }).columns.map((c) => c.id), ['todo', 'doing', 'review', 'out', 'done'])
})

test('moving a ticket into work begins it now; what only the work can do is refused', () => {
  const { all, act, news, at } = world()
  const p = all.create(GUIDE)
  all.start(p.id); news(1); news(2)
  const [record, draw, write] = all.get(p.id).steps.map((s) => s.id) as [number, number, number]
  // it rested on two others: its person wants it now
  assert.equal(all.stepChange(p.id, write, { column: 'doing' }).steps[2]!.state, 'ready')
  assert.deepEqual([at(p.id)[3], news(1)], ['doing', [['step', 3, true]]], 'it stays in the column while it waits for whoever does it')
  // one that was ready already: whoever does it is woken for it
  all.stepChange(p.id, record, { column: 'doing' })
  assert.deepEqual(news(2), [['changed', 1, true]])
  act(2, 'take', { step: 1 })
  no(() => all.stepChange(p.id, record, { column: 'todo' }), /Moss is at it now/, 409)
  no(() => all.stepChange(p.id, record, { column: 'done' }), /done when Moss hands it in/, 409)
  no(() => all.stepChange(p.id, record, { column: 'review' }), /gets there when Moss hands it in/, 409)
  no(() => all.stepChange(p.id, record, { column: 'nowhere' }), /not on the board/, 404)
  no(() => all.stepChange(p.id, record, { column: 'doing', title: 'Other' }), /nothing else/)
  // handed in, it waits for a yes: moving it to Done is that yes
  act(2, 'hand_in', { step: 1, text: 'Seven.' })
  assert.equal(all.waiting().length, 1)
  assert.equal(all.stepChange(p.id, record, { column: 'done' }).steps[0]!.state, 'done')
  assert.equal(all.waiting().length, 0)
  // back to what is to do, before anybody began
  assert.equal(all.stepChange(p.id, draw, { column: 'doing' }).steps[1]!.column, 'doing')
  assert.equal(all.stepChange(p.id, draw, { column: 'todo' }).steps[1]!.column, 'todo')
  // a ticket of one's own: into work, and done by moving it
  const mine = all.stepAdd(p.id, { title: 'Choose the cover', who: null, priority: 'high', column: 'doing' }).steps.at(-1)!
  assert.deepEqual([mine.key, mine.column, mine.priority, mine.who], ['BIRD-4', 'doing', 'high', null])
  assert.equal(all.stepChange(p.id, mine.id, { column: 'done' }).steps.at(-1)!.state, 'done')
})

test('own columns: a ticket stands in the one it was put into, while that is what it is', () => {
  const { all, act, at } = world()
  let p = all.create(GUIDE)
  p = all.change(p.id, { columns: [{ name: 'Ideas', kind: 'todo' }, { name: 'Script', kind: 'doing' }, { name: 'Voice and cut', kind: 'doing' }, { name: 'Your look', kind: 'review' }, { name: 'Posted', kind: 'done' }] })
  assert.deepEqual([p.ownColumns, p.columns.map((c) => c.id)], [true, ['ideas', 'script', 'voice-and-cut', 'your-look', 'posted']])
  all.start(p.id)
  act(2, 'take', { step: 1 })
  assert.equal(at(p.id)[1], 'script', 'the first column of work')
  // whoever is in charge says which column of the work it is in, by its name; not one of another kind
  act(1, 'ticket', { step: 1, column: 'voice and cut' })
  assert.equal(at(p.id)[1], 'voice-and-cut')
  no(() => act(1, 'ticket', { step: 1, column: 'Posted' }), /moves on by the work/, 409)
  no(() => act(1, 'ticket', { step: 1, column: 'Nowhere' }), /columns of this board are: Ideas, Script/, 404)
  act(2, 'hand_in', { step: 1, text: 'x' })
  assert.equal(at(p.id)[1], 'your-look')
  // back to the columns every project begins with
  assert.equal(all.change(p.id, { columns: null }).ownColumns, false)
  assert.equal(at(p.id)[1], 'review')
})

test('comments stand on a ticket; whoever does it hears what its person wrote', () => {
  const { all, act, news, now } = world()
  const p = all.create(GUIDE)
  all.start(p.id); news(1); news(2)
  const record = all.get(p.id).steps[0]!
  now.t += MIN
  let v = all.comment(p.id, record.id, { text: 'Please also the wren.' })
  assert.deepEqual(v.steps[0]!.comments.map((c) => [c.who, c.text, c.at]), [[null, 'Please also the wren.', T0 + MIN]])
  assert.deepEqual(news(2), [['comment', 1, true]], 'it is theirs to do: they are woken')
  act(2, 'comment', { step: 1, text: 'I have it from last week.' })
  act(1, 'comment', { step: 1, text: 'Take the one from the garden.' })
  v = all.get(p.id)
  assert.deepEqual(v.steps[0]!.comments.map((c) => c.who?.name ?? 'you'), ['you', 'Moss', 'Alba'])
  assert.deepEqual(news(2), [['comment', 1, false]], 'what another one of the team wrote does not wake')
  assert.deepEqual(news(1), [], 'nobody is told what they wrote themselves')
  no(() => all.comment(p.id, record.id, { text: ' ' }), /what you want to write/)
  no(() => act(2, 'comment', { step: 9, text: 'x' }), /./)
  const seen = all.seenBy({ creature: 2, life: 1 })!.projects[0] as { steps: { comments?: { by: string; text: string }[] }[] }
  assert.deepEqual(seen.steps[0]!.comments, [{ by: 'your person', text: 'Please also the wren.' }, { by: 'you', text: 'I have it from last week.' }, { by: 'Alba', text: 'Take the one from the garden.' }])
  assert.ok(all.log(p.id).some((l) => l.what === 'comment' && l.step === 1))
})

test('the Overview: the home’s layout, changed by its person or the team, and taken back', () => {
  const { all, act } = world()
  let p = all.create(GUIDE)
  assert.deepEqual([p.overview.own, p.overview.by, p.overview.undo, p.overview.numbers, p.overview.panels], [false, null, false, OVERVIEW.numbers, OVERVIEW.panels])
  p = all.change(p.id, { overview: { numbers: ['waiting', 'done'] } })
  // a second device that began from the layout before is refused, and one that saw this one is not
  assert.throws(() => all.change(p.id, { overview: { numbers: ['open'] }, overviewWas: { numbers: OVERVIEW.numbers, panels: OVERVIEW.panels } }), /arranged somewhere else meanwhile/)
  assert.deepEqual(all.change(p.id, { overview: { numbers: ['waiting', 'done'] }, overviewWas: { numbers: ['waiting', 'done'], panels: OVERVIEW.panels } }).overview.numbers, ['waiting', 'done'])
  assert.deepEqual([p.overview.own, p.overview.by, p.overview.undo, p.overview.numbers, p.overview.panels], [true, null, true, ['waiting', 'done'], OVERVIEW.panels])
  all.start(p.id)
  // one of the team arranges it, with names as it knows them
  act(2, 'overview', { overview: { panels: [[{ kind: 'note', text: 'Recording week.' }, { kind: 'tickets', who: 'Alba' }], [{ kind: 'board' }, { kind: 'tickets', column: 'in progress' }], [{ kind: 'bars', number: 'done' }]] } })
  p = all.get(p.id)
  assert.deepEqual(p.overview.panels, [[{ kind: 'note', text: 'Recording week.' }, { kind: 'tickets', who: 1 }], [{ kind: 'board' }, { kind: 'tickets', column: 'doing' }], [{ kind: 'bars', number: 'done' }]])
  assert.deepEqual([p.overview.numbers, p.overview.by?.who.name, p.overview.undo], [['waiting', 'done'], 'Moss', true])
  // its person takes that back, once
  p = all.change(p.id, { overview: 'undo' })
  assert.deepEqual([p.overview.panels, p.overview.numbers, p.overview.by, p.overview.undo], [OVERVIEW.panels, ['waiting', 'done'], null, false])
  no(() => all.change(p.id, { overview: 'undo' }), /nothing to take back/, 409)
  assert.equal(all.change(p.id, { overview: null }).overview.own, false)
  const bad = (o: unknown, m: RegExp) => no(() => overviewFrom(o, OVERVIEW, TEAM_COLUMNS, [1, 2]), m)
  bad({ numbers: ['done', 'done'] }, /different ones/)
  bad({ numbers: ['money'] }, /numbers are up to 6/)
  bad({ panels: [[], []] }, /3 columns/)
  bad({ panels: [[{ kind: 'board' }], [{ kind: 'board' }], []] }, /only once/)
  bad({ panels: [[{ kind: 'tickets' }], [], []] }, /one column, or those of one of the team/)
  bad({ panels: [[{ kind: 'tickets', who: 9 }], [], []] }, /somebody in the team/)
  bad({ panels: [[{ kind: 'tickets', column: 'x' }], [], []] }, /not on the board/)
  bad({ panels: [[{ kind: 'note', text: '' }], [], []] }, /600 letters/)
  bad({ panels: [[{ kind: 'bars', number: 'pace' }], [], []] }, /done or came/)
  bad({ panels: [[{ kind: 'team', text: 'x' }], [], []] }, /takes nothing else/)
  bad({ panels: [[{ kind: 'chart' }], [], []] }, /kind of a panel/)
  bad({ layout: 1 }, /unexpected fields/)
  no(() => act(2, 'overview', { overview: 'undo' }), /numbers, panels or both/)
})

test('the numbers of a project are held against the week before, or against their whole', () => {
  const { all, act, now } = world()
  const p = all.create({ ...GUIDE, mostWeek: 0.25 })
  all.start(p.id)
  act(2, 'take', { step: 1 }); now.t += 30 * MIN
  act(2, 'hand_in', { step: 1, text: 'x' })
  all.answer(all.waiting()[0]!.id, true, undefined)
  now.t += 8 * DAY
  act(1, 'take', { step: 2 }); now.t += 90 * MIN
  act(1, 'hand_in', { step: 2, text: 'y' })
  all.answer(all.waiting()[0]!.id, false, 'Bigger.')
  act(1, 'take', { step: 2 }); now.t += 30 * MIN
  act(1, 'hand_in', { step: 2, text: 'y' })
  const v = all.get(p.id), n = Object.fromEntries(v.numbers.map((x) => [x.id, [x.value, x.than, x.against]]))
  assert.deepEqual(n.done, [0, 1, 'before'])
  assert.deepEqual(n.sentBack, [1, 0, 'before'])
  assert.deepEqual(n.waiting, [1, 2, 'of'], 'one waits for a yes, of two that are open')
  assert.deepEqual(n.open, [2, 3, 'of'])
  assert.deepEqual([n.plan![1], n.plan![2], n.spent![1]], [0.25, 'limit', null])
  assert.deepEqual(n.pace, [null, 30 * MIN, 'before'])
  all.answer(all.waiting()[0]!.id, true, undefined)
  const w = all.get(p.id)
  assert.deepEqual(w.numbers.find((x) => x.id === 'pace')!.value, 120 * MIN)
  assert.deepEqual(w.days.done, [0, 0, 0, 0, 0, 0, 1])
})

test('a ticket that was begun stays in progress when it comes back, is left for a moment, or the project pauses', () => {
  const { all, act, at } = world()
  const p = all.start(all.create({ ...GUIDE, show: 'each' }).id)
  assert.deepEqual(at(p.id), { 1: 'todo', 2: 'todo', 3: 'todo' })
  act(2, 'take', { step: 1 })
  act(2, 'hand_in', { step: 1, text: 'Seven birds.' })
  assert.equal(at(p.id)[1], 'review')
  // its person wants it different: it is worked on again, and no new ticket
  all.answer(all.waiting().find((w) => w.kind === 'result')!.id, false, 'The robin is too quiet.')
  const s = all.get(p.id).steps[0]!
  assert.deepEqual([s.state, s.column, s.said], ['ready', 'doing', 'The robin is too quiet.'])
  // left for a moment, and while the project rests, it stays where it was; one nobody began with stays to do
  act(2, 'take', { step: 1 })
  act(2, 'leave', { step: 1 })
  assert.deepEqual([all.get(p.id).steps[0]!.state, at(p.id)], ['ready', { 1: 'doing', 2: 'todo', 3: 'todo' }])
  act(1, 'take', { step: 2 })
  all.pause(p.id)
  assert.deepEqual([all.get(p.id).steps[1]!.state, at(p.id)], ['ready', { 1: 'doing', 2: 'doing', 3: 'todo' }])
  // put aside with a reason, it rests with what is to do, and says why
  all.go(p.id)
  act(2, 'leave', { step: 1, text: 'The robin is away until spring.' })
  const r = all.get(p.id).steps[0]!
  assert.deepEqual([r.state, r.column, r.aside], ['waits', 'todo', 'The robin is away until spring.'])
})

test('a stuck ticket waits for whoever is in charge, and what waits for the person counts everything that does', () => {
  const { all, act } = world()
  const p = all.start(all.create({ ...GUIDE, most: 5 }).id), waiting = () => all.get(p.id).numbers.find((n) => n.id === 'waiting')!.value
  act(2, 'take', { step: 1 })
  act(2, 'stuck', { step: 1, text: 'The recorder is broken.' })
  const s = all.get(p.id).steps[0]!
  assert.deepEqual([s.state, s.up, s.column, waiting(), all.waiting().length], ['stuck', false, 'doing', 0, 0], 'Alba is in charge and sees to it')
  // what it may use is used up: that waits for the person too, though it is no ticket
  all.pause(p.id, 'money')
  assert.deepEqual([waiting(), all.waiting().map((w) => w.kind)], [1, ['money']])
})

test('its person can ask to be asked first: then one of the team suggests an Overview, and they take it or not', () => {
  const { all, act } = world()
  const p = all.start(all.create(GUIDE).id), ov = () => all.get(p.id).overview
  no(() => all.change(p.id, { overviewAsks: 'yes' }), /true or false/)
  no(() => all.change(p.id, { overview: 'take' }), /nobody suggested/, 409)
  assert.equal(all.change(p.id, { overviewAsks: true }).overview.asks, true)
  // nothing changes; the newest suggestion stands, with who made it
  assert.match(String(act(1, 'overview', { overview: { numbers: ['open'] } }).say), /wants to be asked before this page changes/)
  assert.match(String(act(2, 'overview', { overview: { numbers: ['open', 'came'] } }).say), /Nothing changed yet/)
  assert.deepEqual([ov().own, ov().numbers, ov().wants?.numbers, ov().wants?.who.name, ov().by], [false, OVERVIEW.numbers, ['open', 'came'], 'Moss', null])
  assert.match(String(act(2, 'overview', { overview: { numbers: OVERVIEW.numbers } }).say), /shows exactly that already/)
  // no: it is gone, and the page is as it was
  all.change(p.id, { overview: 'no' })
  assert.deepEqual([ov().wants, ov().numbers, all.log(p.id).some((l) => l.what === 'overview no')], [null, OVERVIEW.numbers, true])
  // yes: it is that agent's change, and can be taken back as any other
  act(2, 'overview', { overview: { numbers: ['open', 'came'] } })
  all.change(p.id, { overview: 'take' })
  assert.deepEqual([ov().wants, ov().numbers, ov().by?.who.name, ov().undo], [null, ['open', 'came'], 'Moss', true])
  all.change(p.id, { overview: 'undo' })
  assert.deepEqual(ov().numbers, OVERVIEW.numbers)
  // switched off again, the team arranges it without asking
  all.change(p.id, { overviewAsks: false })
  assert.match(String(act(1, 'overview', { overview: { numbers: ['open'] } }).say), /shows it now/)
  assert.deepEqual([ov().numbers, ov().asks], [['open'], false])
})

test('its person makes one Overview the layout of all projects, without what belongs to one project alone', () => {
  const { all, act } = world()
  const a = all.start(all.create(GUIDE).id), ov = (id: number) => all.get(id).overview
  no(() => act(1, 'overview', { overview: 'all' }), /give numbers, panels or both/)
  const b = all.create({ ...GUIDE, name: 'Another guide' })
  all.change(a.id, { columns: [{ name: 'Ideas', kind: 'todo' }, { name: 'Doing', kind: 'doing', id: 'doing' }, { name: 'Done', kind: 'done', id: 'done' }] })
  all.change(a.id, { overview: { numbers: ['open', 'came'], panels: [[{ kind: 'waits' }, { kind: 'note', text: 'Friday.' }], [{ kind: 'tickets', column: 'ideas' }, { kind: 'tickets', column: 'done' }, { kind: 'tickets', who: 2 }, { kind: 'tickets', who: 0 }], [{ kind: 'bars', number: 'done' }]] } })
  assert.deepEqual([ov(b.id).all, ov(b.id).numbers], [false, OVERVIEW.numbers])
  all.change(a.id, { overview: 'all' })
  // the other project shows it, without the note, the tickets of Moss, and the column it does not have; it is not its own
  assert.deepEqual([ov(b.id).all, ov(b.id).own, ov(b.id).numbers, ov(b.id).panels], [true, false, ['open', 'came'], [[{ kind: 'waits' }], [{ kind: 'tickets', column: 'done' }, { kind: 'tickets', who: 0 }], [{ kind: 'bars', number: 'done' }]]])
  // this one keeps its own, with all of it; a new project begins with the layout of all
  assert.deepEqual([ov(a.id).own, ov(a.id).panels[0]!.length, ov(all.create({ ...GUIDE, name: 'A third' }).id).numbers], [true, 2, ['open', 'came']])
  // one that arranges its own keeps that; back from it leads to the layout of all
  all.change(b.id, { overview: { numbers: ['done'] } })
  assert.deepEqual([ov(b.id).own, ov(b.id).numbers, ov(b.id).panels[2]], [true, ['done'], [{ kind: 'bars', number: 'done' }]])
  all.change(b.id, { overview: null })
  assert.deepEqual(ov(b.id).numbers, ['open', 'came'])
  // and Evoflock's for all again
  all.change(b.id, { overview: 'all-off' })
  assert.deepEqual([ov(b.id).all, ov(b.id).numbers, ov(a.id).numbers], [false, OVERVIEW.numbers, ['open', 'came']])
})

test('a panel of an extension names the extension and one part of its panel, and nothing else', () => {
  const from = (x: unknown) => overviewFrom({ panels: [[x], [], []] }, OVERVIEW, TEAM_COLUMNS, [1, 2]).panels[0]
  assert.deepEqual(from({ kind: 'extension', extension: 'linear', part: ' Issues ' }), [{ kind: 'extension', extension: 'linear', part: 'Issues' }])
  const bad = (x: unknown, m: RegExp) => assert.throws(() => from(x), m)
  bad({ kind: 'extension', part: 'Issues' }, /by its id/)
  bad({ kind: 'extension', extension: '../x', part: 'Issues' }, /by its id/)
  bad({ kind: 'extension', extension: 'linear' }, /one part of its panel/)
  bad({ kind: 'extension', extension: 'linear', part: 'x'.repeat(61) }, /one part of its panel/)
  bad({ kind: 'extension', extension: 'linear', part: 'Issues', text: 'more' }, /takes nothing else/)
  bad({ kind: 'note', text: 'Words', extension: 'linear' }, /only a panel of an extension/)
  // two parts of one extension may stand, the same part twice not; the older kinds are checked as before
  assert.equal(overviewFrom({ panels: [[{ kind: 'extension', extension: 'linear', part: 'Issues' }, { kind: 'extension', extension: 'linear', part: 'Cycle' }], [{ kind: 'tickets', column: 'done' }], [{ kind: 'bars', number: 'came' }]] }, OVERVIEW, TEAM_COLUMNS, [1, 2]).panels[0]!.length, 2)
  assert.throws(() => overviewFrom({ panels: [[{ kind: 'extension', extension: 'linear', part: 'Issues' }], [{ kind: 'extension', extension: 'linear', part: 'Issues' }], []] }, OVERVIEW, TEAM_COLUMNS, [1, 2]), /only once/)
  assert.throws(() => from({ kind: 'team', who: 1 }), /takes nothing else/)
})

test('a number of an extension names the extension and a part of its panel', () => {
  const from = (numbers: unknown) => overviewFrom({ numbers }, OVERVIEW, TEAM_COLUMNS, [1, 2]).numbers
  assert.deepEqual(from(['done', 'extension:linear:Issues']), ['done', 'extension:linear:Issues'])
  for (const bad of ['extension:linear:', 'extension:../x:Issues', 'extension:linear', 'linear:Issues', `extension:linear:${'x'.repeat(61)}`, 'extension:linear:Issues ']) assert.throws(() => from([bad]), /of a connected extension/, bad)
  assert.throws(() => from(['extension:linear:Issues', 'extension:linear:Issues']), /different ones/)
})

test('a project takes tickets as long as fewer than fifty are open: what is done or left out does not count', () => {
  const { all } = world(), p = all.create({ ...GUIDE, name: 'A long one' }).id
  for (let i = 0; i < 47; i++) all.stepAdd(p, { title: `Ticket ${i + 1}`, who: null })
  assert.throws(() => all.stepAdd(p, { title: 'One too many', who: null }), /50 open tickets already/)
  const open = all.get(p).steps.filter((s) => s.state !== 'done' && s.state !== 'dropped')
  all.stepDrop(p, open[0]!.id)
  assert.equal(all.stepAdd(p, { title: 'Fits again', who: null }).steps.some((s) => s.title === 'Fits again'), true)
})

test('a ticket that is finished and only waits for a yes does not count towards the fifty', () => {
  const { all } = world(), p = all.create({ ...GUIDE, name: 'A fast one' }).id
  while (true) { try { all.stepAdd(p, { title: 'Fill', who: null }) } catch { break } }
  assert.throws(() => all.stepAdd(p, { title: 'One too many', who: null }), /50 open tickets already/)
  all.start(p)
  const mine = (all.seenBy({ creature: 1, life: 1 })!.projects as { project: number; name: string; steps: { step: number; who: string; state: string }[] }[]).find((x) => x.name === 'A fast one')!
  const s = mine.steps.find((x) => x.who === 'you' && x.state === 'ready')!
  all.act({ creature: 1, life: 1 }, { do: 'take', project: mine.project, step: s.step }, null)
  all.act({ creature: 1, life: 1 }, { do: 'hand_in', project: mine.project, step: s.step, text: 'Here.' }, null)
  assert.equal(all.get(p).steps.find((x) => x.n === s.step)!.state, 'shown')
  assert.equal(all.stepAdd(p, { title: 'Fits while that one waits', who: null }).steps.some((x) => x.title === 'Fits while that one waits'), true)
})

test('a home that is updated keeps the keys of its tickets, also when a project is renamed; only a new project skips a leading article', () => {
  const dir = mkdtempSync(join(tmpdir(), 'board-keys-')), who = new Map<number, string>([[1, 'Alba'], [2, 'Moss']])
  const people = { ids: () => [...who.keys()], name: (id: number) => who.get(id) ?? null, comes: () => null, wants: () => null, life: (id: number) => (who.has(id) ? { id: 1, bornAt: T0, alone: false } : undefined) }
  const open = () => { const chat = new Chat(join(dir, 'chat.db'), () => T0, people), all = new Projects(join(dir, 'projects.db'), () => T0, people, () => chat); chat.lent = (id, by) => all.lends(id, by); return { all, chat } }
  let h = open()
  const old = h.all.create({ ...GUIDE, name: 'The bakery’s month' }).id, bird = h.all.create({ ...GUIDE, name: 'A bird guide' }).id
  h.all.close(); h.chat.close()
  // as such a home was before: no letters kept, they came from the name each time
  const db = new DatabaseSync(join(dir, 'projects.db')); db.exec('UPDATE projects SET code = NULL'); db.close()
  h = open()
  assert.deepEqual([h.all.get(old).steps[0]!.key, h.all.get(bird).steps[0]!.key], ['THE-1', 'ABG-1'])
  assert.equal(h.all.change(old, { name: 'Month of the bakery' }).steps[0]!.key, 'THE-1')
  // a new one: past the article, and kept from the first day
  const fresh = h.all.create({ ...GUIDE, name: 'The bakery’s year' })
  assert.deepEqual([fresh.code, h.all.change(fresh.id, { name: 'Another name' }).code], ['BAKE', 'BAKE'])
  // letters of one's own stay, and "from the name again" takes the name of now
  assert.equal(h.all.change(fresh.id, { code: 'YEAR' }).code, 'YEAR')
  assert.equal(h.all.change(fresh.id, { code: null }).code, 'ANOT')
  assert.deepEqual(['The bakery’s month', 'A guide', 'An', 'The', 'Tide clock'].map(codeFor), ['BAKE', 'GUID', 'A', 'THE', 'TIDE'])
  // a wish written as a sentence: the letters come from what it is about, not from its verb
  assert.deepEqual(['Plan my flat move on 28 March', 'I want to write a book about birds', 'Make', 'Help me plan', 'Please organise our wedding'].map(codeFor), ['FLAT', 'BOOK', 'MAKE', 'PLAN', 'WEDD'])
})

test('with several projects at once: a ready ticket says what its doer is at, and a goal changed halfway reaches the team', () => {
  const { all, act, news } = world()
  const guide = all.start(all.create(GUIDE).id), shop = all.start(all.create({ name: 'The shop page', team: [1, 2], lead: 1, steps: [{ title: 'Cart', who: 2, after: [] }, { title: 'Prices', who: 1, after: [] }] }).id)
  const step = (id: number, n: number) => all.get(id).steps.find((s) => s.n === n)!
  // Moss is at the shop's cart: its ticket in the guide is ready, and says why it does not move
  all.act({ creature: 2, life: 1 }, { do: 'take', project: shop.id, step: 1 }, null)
  assert.deepEqual(step(guide.id, 1).busyWith, { project: 'The shop page', title: 'Cart' })
  // Alba is at one of her two tickets in the guide: the other names it, with no project
  all.act({ creature: 1, life: 1 }, { do: 'take', project: guide.id, step: 2 }, null)
  assert.deepEqual(step(shop.id, 2).busyWith, { project: 'Bird guide for the shop', title: 'Draw' })
  assert.equal(step(guide.id, 2).busyWith, null)
  assert.equal(step(shop.id, 1).busyWith, null)
  news(1); news(2)
  // the person changes what the shop is for while Moss is at it: whoever is in charge and whoever is at a step are woken with the new words
  all.change(shop.id, { about: 'Bank transfer only, no cards.' })
  assert.deepEqual(news(2).filter((e) => e[0] === 'goal'), [['goal', 1, true]], 'with the step it is at')
  assert.deepEqual(news(1).filter((e) => e[0] === 'goal'), [['goal', null, true]])
  // nothing of that kind for a change of its limit, or of a project that has not begun
  all.change(shop.id, { most: 20 }); all.change(all.create({ ...GUIDE, name: 'Another guide' }).id, { about: 'Other birds.' })
  assert.deepEqual([...news(1), ...news(2)].filter((e) => e[0] === 'goal'), [])
  void act
})

test('a ticket that is taken out is told to whoever it was given to, also before they began', () => {
  const { all, news } = world()
  const p = all.start(all.create(GUIDE).id)
  news(1); news(2)
  // Moss was woken for "Record" and has not taken it yet
  all.stepDrop(p.id, p.steps[0]!.id)
  assert.deepEqual(news(2).filter((e) => e[0] === 'taken'), [['taken', 1, false]])
})

test('tickets of a file come into a project put aside: nobody is woken, a name is a note, and the same file adds nothing twice', () => {
  const { all, act, news, now } = world()
  const p = all.create(GUIDE); all.start(p.id)
  const told = news.length
  const file = ['Issue key,Summary,Status,Assignee,Due date,Labels,Comment,Comment', 'SHOP-1,Fix the cart,In Progress,Dana Smith,2027-03-06,web,First look,"Second, with a comma"', 'SHOP-2,Write the welcome letter,To Do,,,,,', 'SHOP-3,Old prices,Done,Jon,,,,', 'SHOP-4,Spring stock,Shipped to customers,,,,,', ',,To Do,,,,,'].join('\n')
  // first only what would come
  const would = all.bringIn(p.id, { name: 'work.csv', text: file }).came
  assert.deepEqual([would.kind, would.would, would.done, would.doing, would.todo, would.have, would.left.empty, would.names, would.added], ['jira', 4, 1, 1, 2, 0, 1, 2, 0])
  assert.deepEqual(would.ask, [{ word: 'Shipped to customers', n: 1, to: null }])
  assert.equal(all.get(p.id).steps.length, 3)
  // then they come, the unknown word where its person says
  const r = all.bringIn(p.id, { name: 'work.csv', text: file, add: true, states: { 'Shipped to customers': 'done' } })
  assert.deepEqual([r.came.added, r.came.done], [4, 2])
  const v = r.project!, by = (t: string) => v.steps.find((s) => s.title === t)!, col = (id: string) => v.columns.find((c) => c.id === id)!.kind
  assert.deepEqual(['Fix the cart', 'Write the welcome letter', 'Old prices', 'Spring stock'].map((t) => [by(t).state, col(by(t).column)]), [['waits', 'doing'], ['waits', 'todo'], ['done', 'done'], ['done', 'done']])
  assert.equal(by('Fix the cart').who?.name, 'Alba')
  assert.equal(by('Fix the cart').due?.on, '2027-03-06')
  assert.deepEqual(by('Fix the cart').comments.map((c) => c.text), ['From work.csv, there SHOP-1. Dana Smith had it. It stood in “In Progress”. Labels: web.', 'First look', 'Second, with a comma'])
  // nothing started: nobody heard of it, and settling hands none of them out
  now.t += 5 * MIN; all.settle()
  assert.equal(news.length, told)
  assert.ok(all.get(p.id).steps.filter((s) => s.title === 'Fix the cart' || s.title === 'Write the welcome letter').every((s) => s.state === 'waits'))
  assert.ok(all.log(p.id).some((l) => l.what === 'brought in' && l.words === '4 from work.csv'))
  // nor does whoever leads take one up by itself
  assert.throws(() => act(1, 'take', { step: by('Write the welcome letter').n }), /rests until your person takes it up/)
  // the same file again adds nothing; one more line adds only that
  assert.throws(() => all.bringIn(p.id, { name: 'work.csv', text: file, add: true }), /all of them from this file already/)
  const more = all.bringIn(p.id, { name: 'work.csv', text: `${file}\nSHOP-5,Count the boxes,To Do,,,,,`, add: true }).came
  assert.deepEqual([more.added, more.have], [1, 4])
  // its person takes one up: then whoever leads has it
  const up = all.stepChange(p.id, by('Write the welcome letter').id, { on: true })
  assert.notEqual(up.steps.find((s) => s.title === 'Write the welcome letter')!.state, 'waits')
  // a file that is none is refused in words
  assert.throws(() => all.bringIn(p.id, { name: 'x.csv', text: 'a,b\n1,2' }), /no column says what a ticket is called/)
  assert.throws(() => all.bringIn(p.id, { name: 'x.csv', text: file, states: { x: 'later' } }), /todo, doing or done/)
})

test('a large file: what is open past 50 still comes, as it rests, and a board takes no more than it holds', () => {
  const { all } = world()
  const p = all.create(GUIDE); all.start(p.id)
  const file = ['Title,Status', ...Array.from({ length: 600 }, (_, i) => `Ticket ${i + 1},${i % 3 === 0 ? 'Done' : 'To do'}`)].join('\n')
  const t0 = Date.now(), r = all.bringIn(p.id, { name: 'big.csv', text: file, add: true })
  assert.deepEqual([r.came.added, r.came.full], [497, 103])
  assert.ok(Date.now() - t0 < 5_000)
  // the team can still add one of its own: what rests from a file is not counted as open
  assert.equal(all.stepAdd(p.id, { title: 'One more', who: 2 }).steps.filter((s) => s.title === 'One more').length, 1)
})
