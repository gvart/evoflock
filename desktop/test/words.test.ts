import { test } from 'node:test'
import assert from 'node:assert/strict'
import { creatureFrom, type Creature } from '../src/observatory.ts'
import { allPaused, heading, heads, news, waiting } from '../src/words.ts'

const T = Date.UTC(2026, 11, 24, 12, 0)
const one = (id: string, over: Partial<Creature> = {}): Creature => ({ id, name: `N${id}`, awake: false, paused: false, tint: 'unknown', line: '', unread: 0, talks: true, reachable: true, needs: [], wrote: null, ...over })
const ok = (...creatures: Creature[]) => ({ status: 'ok' as const, creatures })

test('a creature is read from its two answers, with a time in its own zone', () => {
  const now = { at: T, timeZone: 'Europe/Berlin', paused: false, nextWakeAt: T + 3_600_000, mood: { valence: 1, arousal: -1 }, goals: [{ status: 'done', text: 'a' }, { status: 'active', text: 'Draws the fourth bird' }], message: { direction: 'out', at: 5, text: 'hello' }, alerts: [{ kind: 'gap', level: 'warn', text: 'x' }, { kind: 'login', level: 'warn', text: 'It cannot think' }, { kind: 'chain', level: 'danger', security: true, text: 'broken' }] }
  const asleep = creatureFrom({ id: 1, name: 'Alba', awake: false, mode: 'with' }, now, 2)
  assert.equal(asleep.line, 'Sleeps until 14:00')
  assert.equal(asleep.tint, 'pleasant-calm')
  assert.deepEqual(asleep.wrote, { text: 'hello', at: 5 })
  assert.deepEqual(asleep.needs.map((n) => n.kind), ['login', 'chain'])
  assert.equal(creatureFrom({ id: 1, awake: true }, now, 0).line, 'Draws the fourth bird')
  const paused = creatureFrom({ id: 1, awake: true }, { ...now, paused: true }, 0)
  assert.deepEqual([paused.awake, paused.line, paused.name], [false, 'Paused', 'Creature 1'])
  assert.equal(creatureFrom({ id: 1, awake: false }, { ...now, nextWakeAt: T - 1 }, 0).line, 'Asleep')
  assert.equal(creatureFrom({ id: 1, awake: true, mode: 'alone' }, null, 0).talks, false)
  // an answer of another shape breaks nothing
  assert.equal(creatureFrom({ id: 1 }, { mood: 'x', goals: 3, alerts: null, message: [] }, 0).line, 'Asleep')
})

test('the heading says who is awake', () => {
  assert.equal(heading({ status: 'none' }), 'No observatory yet')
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
