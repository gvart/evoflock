import { test } from 'node:test'
import assert from 'node:assert/strict'
// @ts-expect-error a page's module, plain JavaScript
import { hashIn, ticketFrom, standsAs, ticketsIn, ticketsLike } from '../public/lib/tickets.js'

const step = (n: number, key: string, title: string, more: object = {}) => ({ id: n * 10, n, key, title, state: 'ready', who: { id: 1, name: 'Alba' }, station: null, column: 'todo', since: n, ...more })
const COLS = [{ id: 'todo', name: 'To do', kind: 'todo' }, { id: 'doing', name: 'In progress', kind: 'doing' }, { id: 'done', name: 'Done', kind: 'done' }]
const TIDE = { id: 1, code: 'TIDE', name: 'Tide clock film', room: 7, state: 'running', columns: COLS, steps: [step(1, 'TIDE-1', 'Write the script', { state: 'done', column: 'done' }), step(2, 'TIDE-2', 'Record the voice', { state: 'working', column: 'doing' }), step(3, 'TIDE-3', 'Old idea', { state: 'dropped' }), step(14, 'TIDE-14', 'Cut the film')] }
const BIRD = { id: 2, code: 'B2', name: 'Birds', room: 9, state: 'running', columns: COLS, steps: [step(1, 'B2-1', 'List the birds'), step(2, 'B2-2', 'Film the robin', { who: null })] }
const ALL = [TIDE, BIRD]

test('a text names tickets by their key: each once, in their order, three at most, and nothing that only looks like one', () => {
  const keys = (t: string) => ticketsIn(t, ALL).map((x: { step: { key: string } }) => x.step.key)
  assert.deepEqual(keys('See TIDE-14, then B2-1. (TIDE-14 again)'), ['TIDE-14', 'B2-1'])
  assert.deepEqual(keys('TIDE-2'), ['TIDE-2'])
  assert.deepEqual(keys('TIDE-3 was left out, TIDE-99 never was, UTF-8 and ISO-8601 are no tickets'), [])
  assert.deepEqual(keys('https://x.test/TIDE-1 and a-TIDE-1 and TIDE-1-b and #TIDE-1 and tide-1'), [], 'not inside an address or another word')
  assert.deepEqual(keys('TIDE-1 TIDE-2 TIDE-14 B2-1 B2-2'), ['TIDE-1', 'TIDE-2', 'TIDE-14'])
  assert.deepEqual([ticketsIn('TIDE-1', undefined), ticketsIn(null, ALL)], [[], []])
})

test('"#" at the end of what is typed offers tickets: those of this room’s project first, open before done, by key or title', () => {
  const keys = (t: string, room: number) => ticketsLike(t, room, ALL).map((x: { step: { key: string } }) => x.step.key)
  assert.deepEqual([hashIn('see #'), hashIn('#ti'), hashIn('see #1 now'), hashIn('a#b'), hashIn('')], ['', 'ti', null, null, null])
  assert.deepEqual(keys('see #', 7), ['TIDE-14', 'TIDE-2', 'TIDE-1', 'B2-2', 'B2-1'])
  assert.deepEqual(keys('#', 9), ['B2-2', 'B2-1', 'TIDE-14', 'TIDE-2', 'TIDE-1'])
  assert.deepEqual(keys('#tide-1', 9), ['TIDE-14', 'TIDE-1'])
  assert.deepEqual(keys('look at #robin', 7), ['B2-2'])
  assert.deepEqual(keys('nothing typed', 7), [])
  assert.deepEqual(keys('#nothing-like-it', 7), [])
})

test('what was said becomes a ticket: its first sentence is what is to do, all of it what matters', () => {
  const flat = (t: string) => t.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()
  assert.deepEqual(ticketFrom('Make the button larger.', flat), { title: 'Make the button larger', about: '' })
  assert.deepEqual(ticketFrom('**Version 2.1** is slow. It takes\n9 s.', flat, ['a.md']), { title: 'Version 2.1 is slow', about: '**Version 2.1** is slow. It takes\n9 s.\n\nCame with it: a.md' })
  const long = ticketFrom('word '.repeat(600), flat)
  assert.ok(long.title.length <= 120 && long.title.endsWith('word…') && long.about.length === 2000)
})

test('how a ticket stands is said in a word, and what needs its person says so', () => {
  assert.deepEqual(standsAs(TIDE, TIDE.steps[1]), { words: 'In progress', need: false, live: true, column: 'In progress' })
  assert.deepEqual(standsAs({ ...TIDE, state: 'paused' }, TIDE.steps[1]).live, false)
  assert.deepEqual(standsAs(BIRD, BIRD.steps[1]), { words: 'Your turn', need: true, column: 'To do' })
  assert.deepEqual(['asks', 'shown', 'stuck'].map((state) => standsAs(TIDE, { ...TIDE.steps[3], state }).words), ['Asks you', 'Shows you', 'Is stuck'])
  // a stuck one goes to whoever is in charge, and waits for the person only where nobody is
  assert.deepEqual(standsAs({ ...TIDE, lead: { id: 1, name: 'Alba' } }, { ...TIDE.steps[3], state: 'stuck' }), { words: 'Is stuck, Alba sees to it', need: false, column: 'To do' })
  assert.equal(standsAs(TIDE, { ...TIDE.steps[3], state: 'stuck' }).need, true)
  // why one rests or came back is said in place of its column
  assert.deepEqual([{ state: 'waits', aside: 'Later.' }, { state: 'waits', lab: ['a'] }, { rounds: 1 }, { rounds: 3, state: 'working' }, { rounds: 1, station: 'check' }, { state: 'done', rounds: 2, aside: 'x' }].map((x) => standsAs(TIDE, { ...TIDE.steps[3], ...x }).words), ['Put aside', 'Waits for the Lab', 'Sent back', 'Sent back 3 times', 'To do', 'To do'])
})
