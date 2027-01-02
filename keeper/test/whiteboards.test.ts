import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { No, type Life } from '../src/chat.ts'
import { Whiteboards, type Item } from '../src/whiteboards.ts'

const T0 = Date.UTC(2026, 11, 25), MIN = 60_000
function world() {
  const dir = mkdtempSync(join(tmpdir(), 'whiteboards-'))
  const now = { t: T0 }
  const who = new Map<number, { name: string | null; life: number; alone?: boolean; copy?: true }>([[1, { name: 'Alba', life: 1 }], [2, { name: 'Moss', life: 1 }], [3, { name: 'Pip', life: 1 }], [4, { name: 'Fern', life: 1, alone: true }]])
  const people = { ids: () => [...who.keys()], name: (id: number) => who.get(id)?.name ?? null, life: (id: number) => { const w = who.get(id); return !w ? undefined : { id: w.life, bornAt: T0, alone: w.alone === true, ...(w.copy ? { copy: true as const } : {}) } } }
  const told: { to: number; text: string; wakes: boolean }[] = []
  const all = new Whiteboards(join(dir, 'whiteboards.db'), () => now.t, people, (to, d) => told.push({ to: to.creature, text: d.text, wakes: d.wakes }))
  const me = (id: number): Life => ({ creature: id, life: who.get(id)!.life })
  /** what was told since the last look, as [to, woken] */
  const news = () => told.splice(0).map((t) => [t.to, t.wakes])
  return { all, now, who, me, told, news, dir, people }
}
const no = (fn: () => unknown, m: RegExp, status?: number) => assert.throws(fn, (e) => e instanceof No && m.test(e.message) && (status === undefined || e.status === status), String(m))

test('a whiteboard is there for those on it, and for nobody else', () => {
  const w = world(), b = w.all.create({ title: 'The Lighthouse Keeper', about: 'a film', team: [1, 2] }, null)
  assert.deepEqual(b.members.map((m) => m.name), ['Alba', 'Moss'])
  assert.deepEqual(w.news(), [[1, false], [2, false]])
  assert.equal(w.all.list(w.me(1)).length, 1)
  assert.equal(w.all.list(w.me(3)).length, 0)
  // the person's list has a small picture of it: where things lie, and their colour
  w.all.put(b.id, null, { kind: 'note', text: 'a lamp', color: 'pink', x: 10, y: 20 })
  w.all.put(b.id, null, { kind: 'section', title: 'Ideas', x: 0, y: 0 })
  assert.deepEqual(w.all.list(null)[0]!.look!.map((l) => [l.kind, l.x, l.y, l.color]), [['section', 0, 0, undefined], ['note', 10, 20, 'pink']])
  assert.equal(w.all.list(w.me(1))[0]!.look, undefined)
  no(() => w.all.get(b.id, w.me(3)), /no such whiteboard/, 404)
  no(() => w.all.put(b.id, w.me(3), { kind: 'note', text: 'hello' }), /no such whiteboard/, 404)
  no(() => w.all.create({ title: 'x', team: [4] }, null), /cannot be on a whiteboard/, 409)
  no(() => w.all.create({ title: '  ' }, null), /title is empty/)
  w.all.change(b.id, { add: [3], remove: [2], title: 'Lighthouse' })
  assert.deepEqual(w.all.list(null)[0]!.members.map((m) => m.name), ['Alba', 'Pip'])
  assert.equal(w.all.list(w.me(2)).length, 0)
  w.all.change(b.id, { closed: true })
  assert.equal(w.all.list(null).length, 0)
  assert.equal(w.all.list(null, { closed: true }).length, 1)
  no(() => w.all.put(b.id, null, { kind: 'note', text: 'late' }), /archived/, 409)
})

test('things are put, find a free place, change, and go with their arrows', () => {
  const w = world(), b = w.all.create({ title: 'Plan', team: [1, 2] }, null).id
  const s = w.all.put(b, w.me(1), { kind: 'section', title: 'Ideas', x: 0, y: 0, w: 500, h: 300 })
  const a = w.all.put(b, w.me(1), { kind: 'note', text: 'An old keeper', color: 'pink', in: s.id })
  const c = w.all.put(b, w.me(2), { kind: 'note', text: 'A storm', in: s.id })
  assert.deepEqual([a.x, a.y, a.data.color, c.data.color], [30, 30, 'pink', 'yellow'])
  assert.ok(c.x >= a.x + a.w + 16, 'the second does not lie on the first')
  no(() => w.all.put(b, w.me(1), { kind: 'note', text: 'three' , in: s.id }), /section is full/, 409)
  const out = w.all.put(b, w.me(1), { kind: 'shape', text: 'Act 1', shape: 'pill' })
  assert.ok(out.x >= 560, 'outside a section it goes to the right of everything')
  const line = w.all.put(b, w.me(2), { kind: 'line', from: a.id, to: out.id, label: 'then' })
  no(() => w.all.put(b, w.me(2), { kind: 'line', from: a.id, to: 999 }), /from one thing/)
  no(() => w.all.put(b, w.me(2), { kind: 'note', text: 'x', color: 'mauve' }), /colour is one of/)
  no(() => w.all.put(b, w.me(2), { kind: 'page', creature: 2 }), /kind is one of/)
  // a section takes what lies in it along
  w.all.alter(b, null, s.id, { x: 1000, y: 100 })
  const now = w.all.get(b, null)!
  assert.deepEqual(now.items.filter((i) => i.kind === 'note').map((i) => [i.x, i.y]), [[1030, 130], [c.x + 1000, 130]])
  assert.equal(w.all.alter(b, w.me(2), a.id, { text: 'A very old keeper' }).data.color, 'pink')
  no(() => w.all.alter(b, w.me(2), a.id, {}), /what should change/)
  w.all.thingTold(b, w.me(1), a.id)
  w.all.remove(b, w.me(1), a.id)
  assert.deepEqual(w.all.get(b, null)!.items.map((i) => i.id), [s.id, c.id, out.id], 'the arrow went with it')
  const all = w.all.get(b, null)!.items.length
  assert.equal(w.all.putBack(b, null, a.id).data.text, 'A very old keeper')
  assert.ok(w.all.get(b, null)!.items.some((i) => i.id === line.id), 'and comes back with it')
  assert.equal(w.all.get(b, null)!.items.length, all + 2)
  no(() => w.all.putBack(b, null, 999), /no such thing/, 404)
  w.all.remove(b, null, line.id); w.all.remove(b, null, a.id)
  no(() => w.all.putBack(b, null, line.id), /no longer here/)
  no(() => w.all.alter(b, null, line.id, { label: 'x' }), /no such thing/, 404)
})

test('a document keeps its drafts', () => {
  const w = world(), b = w.all.create({ title: 'Plan', team: [1] }, null).id
  const d = w.all.put(b, w.me(1), { kind: 'doc', title: 'Scenario', text: 'EXT. LIGHTHOUSE' })
  w.all.alter(b, w.me(1), d.id, { text: 'EXT. LIGHTHOUSE. NIGHT' })
  assert.equal(w.all.alter(b, w.me(1), d.id, { text: 'Second ending', draft: true }).data.draft, 2)
  assert.deepEqual(w.all.drafts(b, null, d.id).map((x) => [x.n, x.text]), [[2, 'Second ending'], [1, 'EXT. LIGHTHOUSE. NIGHT']])
  assert.match(w.all.thingTold(b, w.me(1), d.id), /draft 2:\nSecond ending/)
})

test('an app is one page; each change is a version, and its page is not handed out with the whiteboard', () => {
  const w = world(), b = w.all.create({ title: 'Plan', team: [1] }, null).id
  no(() => w.all.put(b, w.me(1), { kind: 'app', title: 'Tide clock' }), /one HTML page/)
  no(() => w.all.put(b, w.me(1), { kind: 'app', title: 'Tide clock', html: 'x'.repeat(300_001) }), /at most 300000/)
  const a = w.all.put(b, w.me(1), { kind: 'app', title: 'Tide clock', html: '<h1>one</h1>' })
  assert.deepEqual(a.data, { title: 'Tide clock', version: 1, size: 12 })
  assert.equal(w.all.alter(b, w.me(1), a.id, { x: 10 }).data.version, 1, 'moving it is no new version')
  assert.equal(w.all.alter(b, w.me(1), a.id, { html: '<h1>two</h1>', title: 'Tide clock 2' }).data.version, 2)
  assert.equal(JSON.stringify(w.all.get(b, null)).includes('<h1>'), false)
  assert.deepEqual(w.all.drafts(b, null, a.id).map((x) => [x.n, x.text]), [[2, ''], [1, '']])
  assert.deepEqual(w.all.appPage(b, null, a.id), { version: 2, html: '<h1>two</h1>' })
  assert.equal(w.all.appPage(b, null, a.id, 1)!.html, '<h1>one</h1>')
  assert.equal(w.all.appPage(b, null, a.id, 7), null)
  assert.match(w.all.thingTold(b, w.me(1), a.id), /version 2\. Nothing was kept in it yet\.\nIts page:\n<h1>two<\/h1>/)
  assert.match(w.all.told(b, w.me(1)), /app "Tide clock 2", version 2, 12 characters of HTML/)
  // back to the first one, and the next change does not write over the second
  assert.equal(w.all.alter(b, null, a.id, { version: 1 }).data.version, 1)
  no(() => w.all.alter(b, null, a.id, { version: 9 }), /no such version/, 404)
  w.all.thingTold(b, w.me(1), a.id)
  assert.equal(w.all.alter(b, w.me(1), a.id, { html: '<h1>three</h1>' }).data.version, 3)
  assert.equal(w.all.appPage(b, null, a.id, 2)!.html, '<h1>two</h1>')
  no(() => w.all.alter(b, w.me(1), w.all.put(b, w.me(1), { kind: 'note', text: 'n' }).id, { html: '<p>' }), /only an app has html/)
  no(() => w.all.appPage(b, w.me(2), a.id), /no such whiteboard/, 404)
})

test('what is made in an app is kept with it, read by its maker, and changed by either', () => {
  const w = world(), b = w.all.create({ title: 'Plan', team: [1] }, null).id
  const a = w.all.put(b, w.me(1), { kind: 'app', title: 'Shapes', html: '<p>shapes</p>' })
  assert.deepEqual(w.all.appState(b, null, a.id), { state: null, rev: 0 })
  assert.match(w.all.thingTold(b, w.me(1), a.id), /Nothing was kept in it yet\.\nIts page:/)
  const before = w.all.get(b, null)!.cursor
  assert.equal(w.all.setAppState(b, null, a.id, { boxes: [{ id: 1, x: 10 }] }), 1)
  assert.equal(w.all.get(b, null)!.cursor, before, 'what the person keeps as they work is no news')
  assert.match(w.all.thingTold(b, w.me(1), a.id), /kept \(its state, as JSON\):\n\{"boxes":\[\{"id":1,"x":10\}\]\}\nIts page:\n<p>shapes/)
  assert.equal(w.all.setAppState(b, w.me(1), a.id, '{"boxes": []}'), 2)
  const now = w.all.get(b, null)!
  assert.notEqual(now.cursor, before)
  assert.equal(now.items.find((i) => i.id === a.id)!.data.kept, 2)
  assert.match(now.changes[0]!.label, /what is in the app: Shapes/)
  assert.deepEqual(w.all.appState(b, null, a.id), { state: '{"boxes":[]}', rev: 2 })
  // it stays with the app through its versions
  w.all.alter(b, w.me(1), a.id, { html: '<p>better shapes</p>' })
  assert.equal(w.all.appState(b, w.me(1), a.id).rev, 2)
  no(() => w.all.setAppState(b, w.me(1), a.id, 'not json'), /could not be read as JSON/)
  no(() => w.all.setAppState(b, null, a.id, 'x'.repeat(200_001)), /at most 200000/)
  no(() => w.all.setAppState(b, w.me(2), a.id, '{}'), /no such whiteboard/, 404)
  no(() => w.all.setAppState(b, null, w.all.put(b, null, { kind: 'note', text: 'n' }).id, {}), /only an app keeps a state/)
})

test('a comment of the person that names nobody wakes the one it concerns, who is told where to answer', () => {
  const w = world(), b = w.all.create({ title: 'Plan', team: [1, 2, 3] }, null).id
  const doc = w.all.put(b, w.me(2), { kind: 'doc', title: 'Scenario', text: 'The lamp turns.' })
  w.news()
  const t = w.all.comment(b, null, { item: doc.id, text: 'Too short.' })
  assert.deepEqual(t.told, [2], 'who put it')
  const [one, two] = [w.told.find((x) => x.to === 1)!, w.told.find((x) => x.to === 2)!]
  assert.match(two.text, new RegExp(`Answer in that thread: whiteboard with do: comment, board: ${b}, thread: ${t.id}\\.`))
  assert.doesNotMatch(one.text, /Answer in that thread/)
  assert.deepEqual(w.news(), [[1, false], [2, true], [3, false]])
  assert.match(w.all.thingTold(b, w.me(2), doc.id), /Comments on it[^]*your person: Too short\./)
  // it answers there, which wakes nobody; the next word of the person wakes it again
  assert.deepEqual(w.all.comment(b, w.me(2), { thread: t.id, text: 'Longer now.' }).told, [])
  assert.deepEqual(w.all.comment(b, null, { thread: t.id, text: 'Better.' }).told, [2])
  w.all.thingTold(b, w.me(3), doc.id)
  w.all.alter(b, w.me(3), doc.id, { text: 'The lamp turns. The sea is dark.' })
  assert.deepEqual(w.all.comment(b, null, { item: doc.id, text: 'Good.' }).told, [3], 'who changed it last')
  assert.deepEqual(w.all.comment(b, null, { item: doc.id, text: 'Good.' }, [3]).told, [2], 'one that may not comment cannot answer')
  assert.deepEqual(w.all.comment(b, null, { item: doc.id, text: '@Alba look' }).told, [1])
  assert.deepEqual(w.all.comment(b, null, { x: 1, y: 1, text: 'Hello' }).told, [1], 'nobody made anything here: the first on it')
  assert.deepEqual(w.all.comment(w.all.create({ title: 'Mine' }, null).id, null, { x: 1, y: 1, text: 'Note' }).told, [])
})

test('comments: the person wakes whom they name, creatures wake nobody', () => {
  const w = world(), b = w.all.create({ title: 'Plan', team: [1, 2, 3] }, null).id
  const n = w.all.put(b, w.me(3), { kind: 'note', text: 'Dark enough?' })
  w.news()
  const t = w.all.comment(b, w.me(3), { item: n.id, text: 'Is this dark enough?', asks: true })
  assert.deepEqual(w.news(), [[1, false], [2, false]])
  assert.equal(w.all.list(null)[0]!.waiting, 1)
  w.all.comment(b, null, { thread: t.id, text: 'Darker.' })
  assert.deepEqual(w.news(), [[1, false], [2, false], [3, true]], 'an answer wakes who wrote in the thread')
  assert.equal(w.all.list(null)[0]!.waiting, 0)
  w.all.comment(b, null, { x: 10, y: 20, text: '@Moss please draw the structure' })
  assert.deepEqual(w.news(), [[1, false], [2, true], [3, false]])
  assert.match(w.told[0]?.text ?? '', /^$/)
  const v = w.all.get(b, w.me(1))!
  assert.deepEqual(v.threads.map((x) => x.words.length), [2, 1])
  w.all.settle(b, null, t.id, true)
  assert.equal(w.all.get(b, null)!.threads[0]!.done, true)
  w.all.remove(b, null, n.id)
  assert.equal(w.all.get(b, null)!.threads.length, 1, 'a thread goes with its thing')
})

test('the person asks from the whiteboard, and answers what is ready', () => {
  const w = world(), b = w.all.create({ title: 'Plan', team: [1, 2] }, null).id
  w.news()
  assert.deepEqual(w.all.ask(b, { text: 'Plan the shooting days' }).told, [1, 2])
  assert.deepEqual(w.news(), [[1, true], [2, true]])
  assert.deepEqual(w.all.ask(b, { text: '@Alba write the ending' }).told, [1])
  assert.deepEqual(w.news(), [[1, true], [2, false]])
  no(() => w.all.ask(b, { text: 'x', to: [3] }), /on this whiteboard/)
  const s = w.all.put(b, w.me(1), { kind: 'section', title: 'Scenes' }), n = w.all.put(b, w.me(1), { kind: 'note', text: 'x' })
  no(() => w.all.ready(b, w.me(1), n.id), /only a section/)
  w.all.ready(b, w.me(1), s.id)
  assert.equal(w.all.list(null)[0]!.waiting, 1)
  w.news()
  no(() => w.all.answer(b, s.id, { ok: false }), /must be text/)
  w.all.answer(b, s.id, { ok: false, text: 'Scene 3 is too long' })
  assert.deepEqual(w.news(), [[1, true], [2, false]])
  assert.equal(w.all.list(null)[0]!.waiting, 0)
  no(() => w.all.answer(b, s.id, { ok: true }), /nothing here waits/, 409)
  w.all.ready(b, w.me(1), s.id)
  assert.ok(w.all.answer(b, s.id, { ok: true }).data.good)
})

test('what changed since one looked, who is here, and nothing new with the same cursor', () => {
  const w = world(), b = w.all.create({ title: 'Plan', team: [1, 2] }, null).id
  w.all.see(b, null)
  const n = w.all.put(b, w.me(1), { kind: 'note', text: 'one' })
  for (let i = 0; i < 5; i++) w.all.alter(b, w.me(1), n.id, { x: i * 10, y: 0 })
  w.all.put(b, null, { kind: 'note', text: 'mine' })
  const v = w.all.get(b, null)!
  assert.deepEqual(v.changes.map((c) => [c.by.name, c.what]), [['Alba', 'moved'], ['Alba', 'put']], 'my own are not new to me, and five moves are one line')
  assert.equal(v.fresh, 2)
  assert.deepEqual(v.here.map((h) => [h.name, h.doing]), [['Alba', 'moves a note']])
  w.all.see(b, null)
  assert.equal(w.all.get(b, null)!.fresh, 0)
  w.now.t += 3 * MIN
  assert.equal(w.all.get(b, null, v.cursor), null)
  assert.deepEqual(w.all.get(b, null)!.here, [])
  w.all.alter(b, w.me(2), n.id, { text: 'two' })
  assert.equal(w.all.get(b, null, v.cursor)!.items[0]!.data.text, 'two')
})

test('as it was: an earlier state can be looked at and put back', () => {
  const w = world(), b = w.all.create({ title: 'Plan', team: [1] }, null).id
  const a = w.all.put(b, w.me(1), { kind: 'note', text: 'first' })
  w.now.t += 11 * MIN
  w.all.put(b, w.me(1), { kind: 'note', text: 'second' })
  w.now.t += 11 * MIN
  w.all.remove(b, w.me(1), a.id)
  const st = w.all.states(b)
  assert.deepEqual(st.map((s) => s.things), [2, 1])
  assert.deepEqual(w.all.state(b, st[1]!.id).items.map((i) => i.data.text), ['first'])
  w.all.back(b, st[0]!.id)
  assert.deepEqual(w.all.get(b, null)!.items.map((i) => i.data.text), ['first', 'second'])
  assert.equal(w.all.states(b).length, 3, 'how it was before putting back is kept too')
})

test('each creature has a whiteboard of its own, and reads one in words', () => {
  const w = world(), own = w.all.ownOf(1)!
  assert.equal(own.title, 'Alba’s own')
  assert.equal(w.all.ownOf(1)!.id, own.id)
  no(() => w.all.change(own.id, { add: [2] }), /own/, 409)
  no(() => w.all.get(own.id, w.me(2)), /no such/, 404)
  const s = w.all.put(own.id, w.me(1), { kind: 'section', title: 'Ideas' })
  w.all.put(own.id, w.me(1), { kind: 'note', text: 'A tide clock', in: s.id })
  w.all.put(own.id, null, { kind: 'table', title: 'Days', cols: ['Day', 'What'], rows: [['1', 'Stairs'], ['2']] })
  const t = w.all.told(own.id, w.me(1))
  assert.match(t, /Section \[1\] "Ideas"/)
  assert.match(t, /\[2\] note \(yellow\): A tide clock at 90,230/)
  assert.match(t, /In no section:\n  \[3\] table "Days": Day \| What\n      1 \| Stairs\n      2 \| /)
})

test('one that lives alone has its own whiteboard and no other, and its person only looks', () => {
  const w = world(), own = w.all.ownOf(4)!
  assert.equal(own.title, 'Fern’s own')
  assert.equal(own.watched, true)
  assert.equal(w.all.ownOf(1)!.watched, undefined)
  assert.equal(w.all.joins(4), false)
  assert.equal(w.all.joins(1), true)
  // it works on its own
  const n = w.all.put(own.id, w.me(4), { kind: 'note', text: 'A tide clock' })
  const app = w.all.put(own.id, w.me(4), { kind: 'app', title: 'Counter', html: '<p>1</p>' })
  w.all.comment(own.id, w.me(4), { item: n.id, text: 'for later' })
  assert.match(w.all.told(own.id, w.me(4)), /A tide clock/)
  // nobody puts it on a whiteboard with others
  no(() => w.all.create({ title: 'Plan', team: [1, 4] }, null), /Fern cannot be on a whiteboard/, 409)
  const shared = w.all.create({ title: 'Plan', team: [1, 2] }, null)
  no(() => w.all.change(shared.id, { add: [4] }), /cannot be on a whiteboard/, 409)
  no(() => w.all.get(shared.id, w.me(4)), /no such/, 404)
  // one that goes to live alone leaves those it was on, and is back on them when it lives with others again
  w.who.get(2)!.alone = true
  no(() => w.all.get(shared.id, w.me(2)), /no such/, 404)
  assert.deepEqual(w.all.list(null).find((b) => b.id === shared.id)!.members.map((m) => m.creature), [1])
  w.who.get(2)!.alone = false
  assert.deepEqual(w.all.list(null).find((b) => b.id === shared.id)!.members.map((m) => m.creature), [1, 2])
  // its person looks, and runs what is there, and writes nothing
  assert.equal(w.all.get(own.id, null)!.items.length, 2)
  assert.equal(w.all.appPage(own.id, null, app.id)!.html, '<p>1</p>')
  for (const write of [
    () => w.all.put(own.id, null, { kind: 'note', text: 'hello' }), () => w.all.alter(own.id, null, n.id, { x: 5 }), () => w.all.remove(own.id, null, n.id),
    () => w.all.comment(own.id, null, { item: n.id, text: 'nice' }), () => w.all.ask(own.id, { text: 'draw more' }),
  ]) no(write, /nobody writes to it/, 409)
  // the page it had as a canvas is still laid there
  assert.equal(w.all.put(own.id, null, { kind: 'page', creature: 4 }).kind, 'page')
  assert.deepEqual(w.news().filter(([to]) => to === 4), [])
  // a copy has none
  w.who.set(5, { name: 'Twin', life: 1, copy: true })
  assert.equal(w.all.ownOf(5), null)
})

test('what waits for the person is told with who waits, until it is answered or closed', () => {
  const w = world(), b = w.all.create({ title: 'Plan', team: [1, 2] }, null).id
  const s = w.all.put(b, w.me(1), { kind: 'section', title: 'Scenes' }), n = w.all.put(b, w.me(1), { kind: 'note', text: 'x' })
  assert.deepEqual(w.all.waits(), [])
  w.all.ready(b, w.me(1), s.id, 'two ideas')
  w.now.t += MIN
  const t = w.all.comment(b, w.me(1), { item: n.id, text: 'I am here' })
  w.all.comment(b, w.me(2), { thread: t.id, text: 'Rain or snow?', asks: true })
  w.all.comment(b, w.me(1), { thread: t.id, text: 'Good question.' })
  assert.deepEqual(w.all.waits(), [
    { board: b, title: 'Plan', item: n.id, thread: t.id, creature: 2, at: T0 + MIN, text: 'Rain or snow?', note: null },
    { board: b, title: 'Plan', item: s.id, thread: null, creature: 1, at: T0, text: 'Scenes', note: 'two ideas' },
  ])
  // somebody else lives in its place now
  w.who.set(1, { name: 'Bram', life: 2 })
  assert.deepEqual(w.all.waits().map((x) => x.creature), [2, null])
  w.all.comment(b, null, { thread: t.id, text: 'Snow' })
  assert.deepEqual(w.all.waits().map((x) => x.text), ['Scenes'])
  w.all.change(b, { closed: true })
  assert.deepEqual(w.all.waits(), [])
})

test('an archived one is kept as it is and comes back; those on it are told, and nobody is woken', () => {
  const w = world(), b = w.all.create({ title: 'Plan', team: [1, 2] }, null).id
  w.all.put(b, w.me(1), { kind: 'note', text: 'A tide clock' })
  w.news()
  w.all.change(b, { closed: true })
  assert.match(w.told[0]!.text, /archived the whiteboard "Plan"/)
  assert.deepEqual(w.news(), [[1, false], [2, false]])
  assert.equal(w.all.list(w.me(1)).length, 0)
  no(() => w.all.put(b, w.me(1), { kind: 'note', text: 'late' }), /archived/, 409)
  assert.equal(w.all.get(b, null)!.items.length, 1, 'the person can look at it')
  w.all.change(b, { closed: false })
  assert.deepEqual(w.news(), [[1, false], [2, false]])
  assert.equal(w.all.list(w.me(1)).length, 1)
})

test('a copy has all that lies on the first, and nothing that was said on it; neither changes the other', () => {
  const w = world(), b = w.all.create({ title: 'Plan', about: 'Spring', team: [1, 2] }, null).id
  const n = w.all.put(b, w.me(1), { kind: 'note', text: 'A tide clock', x: 10, y: 20 }), m = w.all.put(b, null, { kind: 'note', text: 'A dial' }), doc = w.all.put(b, w.me(1), { kind: 'doc', title: 'Why', text: 'Because.' })
  w.all.put(b, null, { kind: 'line', from: n.id, to: m.id, label: 'needs' }); const app = w.all.put(b, w.me(1), { kind: 'app', title: 'Counter', html: '<p>1</p>' }); w.all.setAppState(b, null, app.id, { n: 1 })
  w.all.comment(b, w.me(1), { item: n.id, text: 'like this?', asks: true }); w.news()
  const v = w.all.copy(b), c = w.all.get(v.id, null)!
  assert.deepEqual([v.title, v.about, v.members.length, c.threads.length, w.news()], ['Copy of Plan', 'Spring', 0, 0, []])
  const of = (kind: string) => c.items.filter((i) => i.kind === kind), [n2, m2] = of('note') as [Item, Item]
  assert.deepEqual([n2.data.text, n2.x, n2.y, n2.by.creature, m2.by.creature], ['A tide clock', 10, 20, 1, null])
  assert.deepEqual([of('line')[0]!.data.from, of('line')[0]!.data.to, of('line')[0]!.data.label], [n2.id, m2.id, 'needs'])
  assert.equal(w.all.drafts(v.id, null, of('doc')[0]!.id)[0]!.text, 'Because.')
  assert.match(w.all.appPage(v.id, null, of('app')[0]!.id)!.html, /<p>1<\/p>/); assert.equal(w.all.appState(v.id, null, of('app')[0]!.id).state, w.all.appState(b, null, app.id).state)
  w.all.alter(v.id, null, n2.id, { text: 'A sun clock' }); w.all.drop(b)
  assert.equal(w.all.get(v.id, null)!.items.length, 5)
  // in a room of Talk the same people are on it, and a long name is cut
  const r = w.all.create({ title: 'x'.repeat(80), team: [1, 2], room: 7 }, null).id, again = w.all.copy(r)
  assert.deepEqual([again.room, again.members.map((x) => x.creature), again.title.length], [7, [1, 2], 80])
})

test('a deleted one is gone with all that was on it, and its numbers are not given again', () => {
  const w = world(), keep = w.all.create({ title: 'Kept', team: [1] }, null).id, b = w.all.create({ title: 'Plan', team: [1, 2] }, null).id
  const k = w.all.put(keep, null, { kind: 'note', text: 'stays' })
  const n = w.all.put(b, w.me(1), { kind: 'note', text: 'A tide clock' }), app = w.all.put(b, w.me(1), { kind: 'app', title: 'Counter', html: '<p>1</p>' })
  w.all.setAppState(b, null, app.id, { n: 1 })
  const t = w.all.comment(b, w.me(1), { item: n.id, text: 'like this?', asks: true })
  w.all.remove(b, null, n.id); w.all.see(b, null)
  w.news()
  assert.deepEqual(w.all.drop(b), { title: 'Plan', members: [1, 2], things: [n.id, app.id] })
  assert.deepEqual(w.news(), [[1, false], [2, false]])
  no(() => w.all.get(b, null), /no such whiteboard/, 404)
  no(() => w.all.drop(b), /no such whiteboard/, 404)
  assert.equal(w.all.waits().length, 0)
  assert.equal(w.all.get(keep, null)!.items[0]!.id, k.id)
  const next = w.all.create({ title: 'Next', team: [1] }, null).id
  assert.ok(next > b)
  assert.ok(w.all.put(next, null, { kind: 'note', text: 'new' }).id > app.id)
  assert.ok(w.all.comment(next, w.me(1), { text: 'new' }).id > t.id)
  // an agent's own stays as long as it lives, and can go after that
  const own = w.all.ownOf(3)!
  no(() => w.all.drop(own.id), /own/, 409)
  no(() => w.all.change(own.id, { closed: true }), /own/, 409)
  w.who.delete(3)
  assert.equal(w.all.list(null).find((v) => v.id === own.id)!.left, true)
  w.all.drop(own.id)
})

test('a table is as large as its words need, whoever makes or changes it, and so are those from before', () => {
  const w = world(), b = w.all.create({ title: 'Plan', team: [1] }, null).id, words = 'extremely good, ten languages, slow here '.repeat(6)
  const s = w.all.put(b, w.me(1), { kind: 'section', title: 'Voices', x: 0, y: 0, w: 500, h: 300 })
  const t = w.all.put(b, w.me(1), { kind: 'table', title: 'Ways', cols: ['Way', 'State'], rows: [['This computer', 'Free']], in: s.id })
  const under = w.all.put(b, w.me(1), { kind: 'note', text: 'below', x: 40, y: t.y + t.h + 10 })
  const more = w.all.alter(b, w.me(1), t.id, { rows: [['This computer', words], ['A service', words]] })
  assert.ok(more.h > t.h)
  assert.equal(more.data.kept, undefined)
  const now = () => w.all.get(b, null)!.items, it = (id: number) => now().find((i) => i.id === id)!
  assert.ok(it(under.id).y >= more.y + more.h, 'what lay under it moved down')
  assert.ok(it(s.id).h > 300, 'the section grew')
  // the person pulls it narrower: it becomes higher, and the height cannot be made too small
  const slim = w.all.alter(b, null, t.id, { w: 100, h: 40 })
  assert.ok(slim.w < more.w && slim.w > 100 && slim.h > more.h)
  // a full section takes one more table and grows
  w.all.put(b, w.me(1), { kind: 'table', title: 'More', cols: ['A'], rows: [[words], [words], [words]], in: s.id })
  // as it was kept before
  const db = new DatabaseSync(join(w.dir, 'whiteboards.db'))
  db.prepare('UPDATE items SET w = 300, h = 120 WHERE id = ?').run(t.id); db.exec('PRAGMA user_version = 0'); db.close()
  const again = new Whiteboards(join(w.dir, 'whiteboards.db'), () => w.now.t, w.people), old = again.get(b, null)!.items.find((i) => i.id === t.id)!
  assert.ok(old.h > 120 && old.w > 300)
  assert.ok(!JSON.stringify(again.told(b, w.me(1))).includes('fit'))
  again.close()
})

// ---- several at once
const shared = () => { const w = world(), id = w.all.create({ title: 'Plan', team: [1, 2] }, null).id; return { ...w, id, a: w.me(1), b: w.me(2), look: (who: Life, thing?: number) => (thing === undefined ? w.all.told(id, who) : w.all.thingTold(id, who, thing)), at: (n: number) => w.all.get(id, null)!.items.find((i) => i.id === n)! } }

test('nobody writes over words of another they never saw', () => {
  const w = shared(), n = w.all.put(w.id, w.a, { kind: 'note', text: 'a storm' }).id
  w.look(w.b)
  w.all.alter(w.id, w.a, n, { text: 'a storm at night' })
  no(() => w.all.alter(w.id, w.b, n, { text: 'a calm sea' }), /Alba changed this since you looked.*a storm at night/, 409)
  assert.equal(w.at(n).data.text, 'a storm at night')
  // it knows now, so the same again is meant
  w.all.alter(w.id, w.b, n, { text: 'a calm sea' })
  // another colour or place does not touch the words
  w.all.alter(w.id, w.a, n, { color: 'pink', x: 5 })
  assert.deepEqual([w.at(n).data.text, w.at(n).data.color], ['a calm sea', 'pink'])
  // what the person wrote is not taken away by one that never read it
  w.all.alter(w.id, null, n, { text: 'keep this' })
  no(() => w.all.remove(w.id, w.b, n), /Your person changed this.*not taken away/, 409)
  w.all.remove(w.id, w.b, n)
  // the person's page says how it was when they began
  const m = w.all.put(w.id, w.a, { kind: 'note', text: 'one' }).id
  w.all.alter(w.id, w.a, m, { text: 'two' })
  no(() => w.all.alter(w.id, null, m, { text: 'mine', saw: { text: 'one' } }), /Alba changed it meanwhile/, 409)
  w.all.alter(w.id, null, m, { text: 'mine', saw: { text: 'two' } })
  assert.equal(w.at(m).data.text, 'mine')
})

test('a table two write in is put together, cell by cell', () => {
  const w = shared(), t = w.all.put(w.id, w.a, { kind: 'table', title: 'Scenes', cols: ['Scene', 'Who', 'State'], rows: [['1', '', ''], ['2', '', '']] }).id
  w.look(w.b)
  w.all.alter(w.id, w.a, t, { rows: [['1', 'Alba', ''], ['2', '', ''], ['3', '', '']] })
  w.all.alter(w.id, w.b, t, { rows: [['1', '', 'done'], ['2', 'Moss', ''], ['4', '', '']] })
  assert.deepEqual(w.at(t).data.rows, [['1', 'Alba', 'done'], ['2', 'Moss', ''], ['3', '', ''], ['4', '', '']])
  const saw = { title: 'Scenes', cols: ['Scene', 'Who', 'State'], rows: w.at(t).data.rows }
  w.look(w.a); w.all.alter(w.id, w.a, t, { rows: [['1', 'Pip', 'done'], ['2', 'Moss', ''], ['3', '', ''], ['4', '', '']] })
  w.all.alter(w.id, null, t, { ...saw, rows: [['1', 'Alba', 'done'], ['2', 'Moss', 'late'], ['3', '', ''], ['4', '', '']], saw })
  assert.deepEqual((w.at(t).data.rows as string[][]).slice(0, 2), [['1', 'Pip', 'done'], ['2', 'Moss', 'late']])
  no(() => w.all.alter(w.id, null, t, { ...saw, rows: [['1', 'Fern', 'done'], ['2', 'Moss', ''], ['3', '', ''], ['4', '', '']], saw }), /meanwhile/, 409)
})

test('a document written in by two keeps the words of both', () => {
  const w = shared(), d = w.all.put(w.id, w.a, { kind: 'doc', title: 'Script', text: 'Act one' }).id
  // a look at the whole whiteboard does not show its words
  w.look(w.b)
  no(() => w.all.alter(w.id, w.b, d, { text: 'Mine' }), /Alba changed this/, 409)
  w.look(w.b, d); w.all.alter(w.id, w.b, d, { text: 'Act one, longer' })
  const saw = { title: 'Script', text: 'Act one' }, i = w.all.alter(w.id, null, d, { title: 'Script', text: 'Act one, by me', saw })
  assert.deepEqual([i.data.draft, i.beside?.name], [2, 'Moss'])
  assert.deepEqual(w.all.drafts(w.id, null, d).map((x) => x.text), ['Act one, by me', 'Act one, longer'])
  // only its name was changed: the words of the other stay
  w.look(w.a, d); w.all.alter(w.id, w.a, d, { text: 'Act two' })
  const j = w.all.alter(w.id, null, d, { title: 'The script', text: 'Act one, by me', saw: { title: 'Script', text: 'Act one, by me' } })
  assert.deepEqual([j.data.title, j.data.text, j.data.draft, j.beside], ['The script', 'Act two', 2, undefined])
})

test('an app used by the person and changed by two', () => {
  const w = shared(), p = w.all.put(w.id, w.a, { kind: 'app', title: 'Game', html: '<p>one</p>' }).id
  w.look(w.b)
  no(() => w.all.alter(w.id, w.b, p, { html: '<p>b</p>' }), /Look at it with thing/, 409)
  w.look(w.b, p); w.all.alter(w.id, w.b, p, { html: '<p>b</p>' })
  assert.equal(w.at(p).data.version, 2)
  w.all.setAppState(w.id, null, p, { score: 3 })
  no(() => w.all.setAppState(w.id, w.b, p, '{"score":0}'), /Your person changed what is kept/, 409)
  w.look(w.b, p); const rev = w.all.setAppState(w.id, w.b, p, '{"score":0}'); w.told.splice(0)
  w.all.setAppState(w.id, null, p, { score: 4 }, rev - 1)
  assert.deepEqual(w.told.map((t) => [t.to, t.wakes, /was lost/.test(t.text)]), [[2, false, true]])
  w.all.setAppState(w.id, null, p, { score: 5 }, rev + 1)
  assert.equal(w.told.length, 1)
})

test('what is sent twice is there once, and a change after a look is news', () => {
  const w = shared(), put = () => w.all.put(w.id, w.a, { kind: 'note', text: 'once' }).id, n = put()
  assert.equal(put(), n)
  w.now.t += 2 * MIN; assert.notEqual(put(), n)
  const say = () => w.all.comment(w.id, w.b, { item: n, text: 'nice' }); say(); say()
  assert.equal(w.all.get(w.id, null)!.threads[0]!.words.length, 1)
  w.all.alter(w.id, w.a, n, { text: 'twice' }); w.all.see(w.id, w.b)
  w.all.alter(w.id, w.a, n, { text: 'three times' })
  assert.equal(w.all.list(w.b)[0]!.fresh, 1)
})
