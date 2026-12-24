import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { changeMe, isQuiet, NOBODY } from '../src/about-me.ts'
import { Chat } from '../src/chat.ts'

const at = (t: string) => Date.parse(`2026-01-05T${t}:00Z`)

test('what is sent changes, the rest stays', () => {
  const hours = { start: '09:00', end: '18:00', zone: 'Europe/Berlin' }
  const me = changeMe(changeMe(NOBODY, { name: ' Kim ', about: 'Birds,\nand tea.' }), { hours })
  assert.deepEqual(me, { name: 'Kim', about: 'Birds, and tea.', hours })
  assert.deepEqual(changeMe(me, { name: null, about: '  ', hours: null }), NOBODY)
  for (const v of [{ name: 'x'.repeat(81) }, { name: 3 }, { mail: 'x' }, { hours: { start: '9', end: '18:00', zone: 'UTC' } }, { hours: { start: '09:00', end: '09:00', zone: 'UTC' } }, { hours: { start: '09:00', end: '18:00', zone: 'Moon' } }, { hours: 'day' }]) assert.throws(() => changeMe(me, v), JSON.stringify(v))
})

test('the quiet time is by the clock of where they live, also over midnight', () => {
  const day = changeMe(NOBODY, { hours: { start: '09:00', end: '18:00', zone: 'Europe/Berlin' } })
  assert.deepEqual(['07:59', '08:00', '16:59', '17:00'].map((t) => isQuiet(day, at(t))), [true, false, false, true])
  const late = changeMe(NOBODY, { hours: { start: '20:00', end: '02:00', zone: 'UTC' } })
  assert.deepEqual(['19:59', '20:00', '00:30', '02:00'].map((t) => isQuiet(late, at(t))), [true, false, false, true])
  assert.equal(isQuiet(NOBODY, at('03:00')), false)
})

test('each creature hears it with its next question, and it stays', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'me-')), 'chat.db')
  const people = { ids: () => [2], name: () => 'Moss', life: () => ({ id: 1, bornAt: 1, alone: false }) }
  const chat = new Chat(file, () => 1000, people as ConstructorParameters<typeof Chat>[2])
  assert.deepEqual(chat.next(chat.me(2)!, 0, 0).person, NOBODY)
  chat.setAboutMe({ name: 'Kim' })
  assert.throws(() => chat.setAboutMe({ name: 7 }), /name must be/)
  chat.close()
  const again = new Chat(file, () => 1000, people as ConstructorParameters<typeof Chat>[2])
  assert.equal(again.next(again.me(2)!, 0, 0).person.name, 'Kim')
  again.close()
})
