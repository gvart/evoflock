import { test } from 'node:test'
import assert from 'node:assert/strict'
import { asksFrom, creatureFrom, doneFrom, type Creature } from '../src/observatory.ts'
import { allPaused, heading, heads, news, plain, stillSo, together, waiting } from '../src/words.ts'

const T = Date.UTC(2026, 11, 24, 12, 0)
const one = (id: string, over: Partial<Creature> = {}): Creature => ({ id, name: `N${id}`, awake: false, paused: false, tint: 'unknown', line: '', unread: 0, talks: true, reachable: true, needs: [], wrote: null, drew: null, body: { lifeId: 1, colours: null, pattern: null, body: null }, ...over })
const ok = (...creatures: Creature[]) => ({ status: 'ok' as const, creatures, asks: null, done: null })

test('a creature is read from its two answers, with a time in its own zone', () => {
  const now = { at: T, timeZone: 'Europe/Berlin', paused: false, nextWakeAt: T + 3_600_000, mood: { valence: 1, arousal: -1 }, goals: [{ status: 'done', text: 'a' }, { status: 'active', text: 'Draws the fourth bird' }], message: { direction: 'out', at: 5, text: 'hello' }, alerts: [{ kind: 'gap', level: 'warn', text: 'x' }, { kind: 'login', level: 'warn', text: 'It cannot think' }, { kind: 'chain', level: 'danger', security: true, text: 'broken' }] }
  const asleep = creatureFrom({ id: 1, name: 'Alba', awake: false, mode: 'with' }, now, 2)
  assert.equal(asleep.line, 'Sleeps until 14:00')
  assert.equal(asleep.tint, 'pleasant-calm')
  assert.deepEqual(asleep.wrote, { text: 'hello', at: 5 })
  assert.deepEqual(asleep.needs.map((n) => n.kind), ['login', 'chain'])
  assert.equal(creatureFrom({ id: 1, awake: true }, now, 0).line, 'Draws the fourth bird')
  const paused = creatureFrom({ id: 1, awake: true }, { ...now, paused: true }, 0)
  assert.deepEqual([paused.awake, paused.line, paused.name], [false, 'Paused', 'Agent 1'])
  assert.equal(creatureFrom({ id: 1, awake: false }, { ...now, nextWakeAt: T - 1 }, 0).line, 'Asleep')
  assert.equal(creatureFrom({ id: 1, awake: true, mode: 'alone' }, null, 0).talks, false)
  // an answer of another shape breaks nothing
  assert.equal(creatureFrom({ id: 1 }, { mood: 'x', goals: 3, alerts: null, message: [] }, 0).line, 'Asleep')
})

test('the heading says who is awake', () => {
  assert.equal(heading({ status: 'none' }), 'Not connected yet')
  assert.equal(heading(ok()), 'Nobody lives here yet')
  assert.equal(heading(ok(one('1'))), 'Nobody is awake')
  assert.equal(heading(ok(one('1', { awake: true }), one('2'))), 'One is awake')
  assert.equal(heading(ok(one('1', { awake: true }), one('2', { awake: true }))), 'Two are awake')
  assert.equal(heading(ok(one('1', { paused: true }), one('2', { paused: true }))), 'Everybody is paused')
  // one that can't be reached can't be paused, and does not keep the others from counting
  assert.equal(allPaused([one('1', { paused: true }), one('2', { reachable: false })]), true)
  assert.equal(allPaused([one('2', { reachable: false })]), false)
})

test('an alert can be put away until its words change; a security alert never', () => {
  const c = one('1', { needs: [{ kind: 'login', text: 'a', security: false }, { kind: 'chain', text: 'b', security: true }] })
  const all = waiting([c], [])
  assert.equal(all.length, 2)
  assert.deepEqual(waiting([c], all.map((w) => w.key)).map((w) => w.text), ['b'])
  assert.equal(waiting([one('1', { needs: [{ kind: 'login', text: 'new words', security: false }] })], all.map((w) => w.key)).length, 1)
})

test('only what is new is told, and nothing at the first look', () => {
  const need = { kind: 'login', text: 'It cannot think', security: false }
  const before = ok(one('1', { wrote: { text: 'old', at: 1 } }), one('2'), one('3', { reachable: false }))
  const after = ok(one('1', { wrote: { text: 'old', at: 2 } }), one('2', { needs: [need] }), one('3', { wrote: { text: 'long ago', at: 1 }, needs: [need] }), one('4', { needs: [need] }))
  assert.deepEqual(news({ status: 'looking' }, after), [])
  assert.deepEqual(news(before, after).map((n) => [n.kind, n.id, n.body]), [['wrote', '1', 'old'], ['needs', '2', 'It cannot think']])
  assert.deepEqual(news(after, after), [])
})

test('at most five heads, six when that is everybody; whoever wrote is among them', () => {
  const many = Array.from({ length: 50 }, (_, i) => one(String(i + 1)))
  assert.deepEqual([heads(many.slice(0, 6), null).shown.length, heads(many.slice(0, 6), null).more], [6, 0])
  many[40] = one('41', { unread: 1 }); many[30] = one('31', { awake: true })
  const h = heads(many, '50')
  assert.equal(h.more, 45)
  assert.deepEqual(h.shown.map((c) => c.id), ['1', '2', '31', '41', '50'])
})

test('a question, a finished job and a new picture are told once, and a question waits until it is answered', () => {
  const asks = asksFrom({
    creatures: [{ id: 2, name: 'Moss', reasons: [{ kind: 'wrote', text: 'hi' }, { kind: 'asks', waits: [{ id: 'r1', text: 'May I send it?', answer: 'yes' }, { text: 'no id' }] }] }],
    others: [{ id: 'q3-9', text: 'Which one?', creature: null }],
  })
  assert.deepEqual(asks, [{ id: 'r1', creature: '2', name: 'Moss', text: 'May I send it?' }, { id: 'q3-9', creature: null, name: null, text: 'Which one?' }])
  const run = (over: object) => ({ id: 5, text: 'Find a train', run: { id: 8, state: 'ready', fresh: true, who: { id: 2, name: 'Moss' }, result: { title: 'The 9:06' }, ...over } })
  const done = doneFrom({ jobs: [run({}), run({ state: 'asks' }), run({ fresh: false }), { id: 6, run: null }] })
  assert.deepEqual(done, [{ job: 5, run: 8, creature: '2', name: 'Moss', text: 'The 9:06' }])
  assert.deepEqual([asksFrom({}), doneFrom({ jobs: 'x' })], [[], []])

  const before = { ...ok(one('2', { name: 'Moss', drew: 1 })), asks: [], done: [] }, after = { ...ok(one('2', { name: 'Moss', drew: 2 })), asks, done }
  assert.deepEqual(news(before, after).map((n) => [n.kind, n.id, n.job, n.title, n.body]), [
    ['drew', '2', undefined, 'Moss drew something new', 'It is on its canvas.'],
    ['asks', '2', undefined, 'Moss asks you', 'May I send it?'], ['asks', '', undefined, 'Somebody asks you', 'Which one?'],
    ['done', '2', 5, 'Moss is done', 'The 9:06'],
  ])
  assert.deepEqual(news(after, after), [])
  assert.deepEqual(news({ ...before, asks: null, done: null }, { ...after, creatures: before.creatures }), []) // nothing to compare with
  assert.deepEqual(waiting([], ['ask r1'], asks).map((w) => [w.id, w.key, w.canPutAway]), [['2', 'ask r1', false], ['', 'ask q3-9', false]])
})

test('a notice shows formatted words as plain letters', () => {
  assert.equal(plain('**Done:** see [the film](https://example.com/f).\n\n# End\n`x`'), 'Done: see the film.\nEnd\nx')
})

test('a sign-in that ended waits for the person until it is mended: it can’t be put away, and only what the home calls ended counts', async () => {
  const { signedOutFrom } = await import('../src/observatory.ts'), { signKey } = await import('../src/words.ts')
  const out = signedOutFrom({ connections: [{ id: 'c1', name: 'GitHub', silent: 'ended' }, { id: 'c2', name: 'Notion' }, { id: 'c3', name: 'Linear', silent: 'refused' }, { id: '../x', name: 'Odd', silent: 'ended' }, { id: 'c4', silent: 'ended' }] })
  assert.deepEqual(out, [{ id: 'c1', name: 'GitHub' }, { id: 'c4', name: 'An extension' }])
  assert.deepEqual([signedOutFrom({}), signedOutFrom({ connections: 'x' })], [[], []])
  const w = waiting([], [signKey('c1')], [], out)
  assert.deepEqual(w.map((x) => [x.name, x.key, x.canPutAway]), [['GitHub', 'sign c1', false], ['An extension', 'sign c4', false]])
  assert.match(w[0]!.text, /sign-in has ended\. Sign in again/)
  assert.deepEqual(waiting([], [], [], []), [])
})

test('a sign-in that ends is told once, several together as one notice, and never from a list that could not be read', async () => {
  const { news } = await import('../src/words.ts')
  const look = (signedOut: { id: string; name: string }[] | null) => ({ status: 'ok' as const, creatures: [], asks: [], done: [], signedOut })
  const hub = { id: 'c1', name: 'GitHub' }, notion = { id: 'c2', name: 'Notion' }, linear = { id: 'c3', name: 'Linear' }, more = { id: 'c4', name: 'Sentry' }
  assert.deepEqual(news(look([]), look([hub])), [{ kind: 'needs', id: '', to: '#/connections/c1', who: 'GitHub', title: 'GitHub needs you', body: 'Its sign-in has ended. Sign in again, so agents can use it.' }])
  // still ended at the next look: nothing again
  assert.deepEqual(news(look([hub]), look([hub])), [])
  // several at once are one notice that opens the list
  const many = news(look([hub]), look([hub, notion, linear]))
  assert.deepEqual(many.map((n) => [n.to, n.title, n.body]), [['#/connections', '2 extensions need you', 'The sign-ins of Notion and Linear have ended. Sign in again, so agents can use them.']])
  assert.match(news(look([]), look([hub, notion, linear, more]))[0]!.body, /GitHub, Notion and 2 more/)
  // what could not be read, before or now, is no news; nor is one that was mended
  assert.deepEqual([news(look(null), look([hub])), news(look([hub]), look(null)), news(look([hub]), look([]))], [[], [], []])
  // mended and ended again later: told again
  assert.equal(news(look([]), look([hub])).length, 1)
})

test('a question is told once, as a question, and opens where it stands; what only has to be looked at asks nothing', () => {
  const before = { ...ok(one('2', { name: 'Moss' })), asks: [] }
  const asks = asksFrom({ creatures: [{ id: 2, name: 'Moss', reasons: [{ waits: [{ id: 'k7', text: 'Which **one**?', answer: 'words' }, { id: 'q3-9', text: 'The plan is ready.', answer: 'yes', project: { name: 'Tide clock' } }, { id: 'f2-5', text: 'No room.', answer: 'look' }] }] }], others: [{ id: 's1-2-3', text: 'It is ready.', answer: 'yes', whiteboard: { title: 'Map' } }] })
  const l = news(before, { ...ok(one('2', { name: 'Moss', unread: 1, wrote: { text: 'Which **one**?', at: 5 } })), asks })
  assert.deepEqual(l.map((n) => [n.kind, n.title, n.to]), [['asks', 'Moss asks you', '#/needs/k7'], ['asks', 'Moss asks you in “Tide clock”', '#/needs/q3-9'], ['asks', 'Moss needs you', '#/needs/f2-5'], ['asks', 'Map asks you', '#/needs/s1-2-3']])
  // what it wrote besides is told too
  assert.deepEqual(news(before, { ...ok(one('2', { name: 'Moss', wrote: { text: 'Good morning', at: 5 } })), asks: asks.slice(0, 1) }).map((n) => n.kind), ['wrote', 'asks'])
})

test('what was read or answered elsewhere is not told, and its notice goes', () => {
  const before = ok(one('1')), wrote = { text: 'hello', at: 2 }
  assert.deepEqual(news(before, ok(one('1', { wrote, read: true }))), [])
  const told = news({ ...before, asks: [] }, { ...ok(one('1', { wrote, unread: 1 })), asks: [{ id: 'k1', creature: '1', name: 'N1', text: 'Tea?' }] }), keys = told.map((n) => n.key!)
  assert.deepEqual(keys, ['wrote 1', 'ask k1'])
  assert.deepEqual(stillSo({ ...ok(one('1', { wrote, read: true })), asks: [] }, keys), [])
  assert.deepEqual(stillSo({ ...ok(one('1', { wrote, unread: 1 })), asks: null }, keys), keys) // not known: they stay
  assert.deepEqual(stillSo({ status: 'offline' }, keys), keys)
})

test('many at once are one notice that says what they are', () => {
  const n = (kind: 'wrote' | 'asks' | 'done' | 'needs', who?: string) => ({ kind, id: '1', title: '', body: '', ...(who ? { who } : {}) })
  const four = [n('wrote', 'Ada'), n('asks', 'Pip'), n('done'), n('done')]
  assert.equal(together(four), four)
  assert.deepEqual(together([...four, n('asks', 'Pip'), n('wrote', 'Mira')]), [{ kind: 'asks', id: '', to: '#/work', title: '6 new things for you', body: 'Pip asks you, 2 jobs are done, Ada and Mira wrote.' }])
  assert.equal(together([...four, n('asks')])[0]!.body, '2 things ask you, 2 jobs are done, Ada wrote.')
  assert.equal(together(['A', 'B', 'C', 'D', 'E'].map((x) => n('wrote', x)))[0]!.body, 'A, B and 3 more wrote.')
  assert.equal(together(['A', 'B', 'C', 'D', 'E'].map((x) => n('wrote', x)))[0]!.to, '#/')
})
