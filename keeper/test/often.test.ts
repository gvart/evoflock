import assert from 'node:assert/strict'
import { test } from 'node:test'
// @ts-expect-error a module of the page, without types
import { often } from '../public/lib/often.js'

const all = 'mon,tue,wed,thu,fri,sat,sun'
test('what somebody writes says that a job comes back, and when', () => {
  for (const [text, days, time] of [
    ['Count the birds every morning and tell me which are new', all, '07:30'],
    ['Every evening at 8 send me the news', all, '20:00'],
    ['Look at the site each Monday at 9', 'mon', '09:00'],
    ['Every Friday afternoon, sum up the week', 'fri', '15:00'],
    ['Check the prices on weekdays, at 6:45 pm', 'mon,tue,wed,thu,fri', '18:45'],
    ['Water report, daily at 18:30.', all, '18:30'],
    ['Plan something every weekend', 'sat,sun', '07:30'],
    ['On Sundays at 12 am back it up', 'sun', '00:00'],
    ['Every day look at 5 shops', all, '07:30'],
  ] as const) assert.deepEqual(often(text), { days, time }, text)
})
test('and says nothing of the kind elsewhere', () => {
  for (const text of ['', 'Read the daily news and sum it up', 'Every page needs a title', 'Find a train on Monday at 9', 'Everyday words, please', 'Look at each day-old post'])
    assert.equal(often(text), null, text)
})
