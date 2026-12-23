import { test } from 'node:test'
import assert from 'node:assert/strict'
import { habitKey, habitsFrom, projectsFrom, words, type GoalRow } from '../src/origins.ts'
import type { Event } from '../src/log.ts'

const H = 3_600_000
const wakes = [
  { id: 3, kind: 'wake', startedAt: 1000 * H },
  { id: 4, kind: 'wake', startedAt: 1010 * H },
  { id: 5, kind: 'wake', startedAt: 1020 * H },
]
const goal = (text: string, sourceWake: number | null = 5): GoalRow => ({ id: 1, text, status: 'active', createdAt: 1020 * H + 60_000, sourceWake })

test('a goal that shares a word with a message in its wake or the one before is prompted', () => {
  const [p] = projectsFrom([goal('Study lichens on the wall')], wakes, [{ at: 1010 * H, text: 'learn about lichens' }], [])
  assert.equal(p.origin, 'prompted')
  assert.deepEqual(p.message, { at: 1010 * H, text: 'learn about lichens' })
  assert.equal(p.wakeId, 5)
  const [q] = projectsFrom([goal('Study lichens on the wall')], wakes, [{ at: 1000 * H, text: 'learn about lichens' }], [])
  assert.equal(q.origin, 'own')
  assert.equal(q.message, null)
  const [r] = projectsFrom([goal('Study lichens on the wall', null)], wakes, [{ at: 1010 * H, text: 'learn about lichens' }], [])
  assert.equal(r.origin, 'own')
  assert.equal(r.wakeId, null)
})

test('stopwords and short words never make a goal prompted', () => {
  assert.deepEqual([...words('I think about rivers')], ['rivers'])
  const [p] = projectsFrom([goal('think about it')], wakes, [{ at: 1015 * H, text: 'I think about rivers' }], [])
  assert.equal(p.origin, 'own')
})

test('a project shows the first episode of its wake', () => {
  const eps = [{ id: 9, text: 'later', sourceWake: 5 }, { id: 7, text: 'I saw lichens.', sourceWake: 5 }, { id: 2, text: 'other', sourceWake: 4 }]
  const [p] = projectsFrom([goal('Study lichens')], wakes, [], eps)
  assert.deepEqual(p.episode, { id: 7, text: 'I saw lichens.' })
  const [q] = projectsFrom([goal('Study lichens', 3)], wakes, [], eps)
  assert.equal(q.episode, null)
})

test('habitKey strips sudo, env assignments and pipes', () => {
  const bash = (command: string) => habitKey({ name: 'Bash', input: { command } })
  assert.equal(bash('FOO=1 sudo git status | head'), 'cmd:git status')
  assert.equal(bash('ls -la'), 'cmd:ls')
  assert.equal(bash('cd x && make'), 'cmd:cd x')
  assert.equal(bash('/usr/bin/python3 -u run.py'), 'cmd:python3 run.py')
  assert.equal(bash('timeout 5 curl -s example'), 'cmd:curl example')
  assert.equal(habitKey({ name: 'mcp__self__remember', input: {} }), 'tool:remember')
  assert.equal(habitKey({ name: 'Read', input: {} }), 'tool:Read')
  assert.equal(habitKey({ name: 'mcp__my_server__fetch', input: {} }), 'tool:fetch')
})

test('habitKey skips the options of sudo and env', () => {
  const bash = (command: string) => habitKey({ name: 'Bash', input: { command } })
  assert.equal(bash('sudo -u wren git status'), 'cmd:git status')
  assert.equal(bash('env -i git log'), 'cmd:git log')
  assert.equal(bash('env -i A=1 python3 x.py'), 'cmd:python3 x.py')
  assert.equal(bash('sudo -n apt update'), 'cmd:apt update')
})

test('rest and check_energy are not habits', () => {
  assert.equal(habitKey({ name: 'mcp__self__rest', input: {} }), null)
  assert.equal(habitKey({ name: 'mcp__self__check_energy', input: {} }), null)
  assert.equal(habitKey({ name: 'Bash', input: {} }), null)
})

test('a key on three different local days is a habit with its first use and counts', () => {
  let seq = 0
  const call = (at: number, command: string, wakeId: number | null = 1, source: Event['source'] = 'creature'): Event =>
    ({ seq: ++seq, at, wakeId, source, type: 'model-tool_call', payload: { name: 'Bash', input: { command } }, prev: '', hash: '' })
  // Berlin is UTC+1 in January: 22:30Z is 23:30 local on the 1st, 23:30Z is 00:30 local on the 2nd
  const d = (iso: string) => Date.parse(iso)
  const events = [
    call(d('2027-01-01T22:30:00Z'), 'git status', 7),
    call(d('2027-01-01T23:30:00Z'), 'git status'),
    call(d('2027-01-03T10:00:00Z'), 'git status --short'),
    call(d('2027-01-03T11:00:00Z'), 'git status'),
    // the same instants in UTC are only two days for `ls`: 22:30Z and 23:30Z the 1st, plus one forged host row
    call(d('2027-01-01T22:30:00Z'), 'ls'), call(d('2027-01-01T23:30:00Z'), 'ls'), call(d('2027-01-05T10:00:00Z'), 'ls', 1, 'host'),
    call(d('2027-01-02T10:00:00Z'), 'make'), call(d('2027-01-03T10:00:00Z'), 'make'),
  ]
  const hs = habitsFrom(events, 'Europe/Berlin')
  assert.deepEqual(hs, [{ key: 'cmd:git status', firstAt: d('2027-01-01T22:30:00Z'), firstWakeId: 7, days: 3, count: 4 }])
  assert.deepEqual(habitsFrom(events, 'UTC'), [])
})

test('reading a page is one habit, whatever it thinks with', () => {
  assert.equal(habitKey({ name: 'mcp__web__read_page', input: { url: 'https://example.com' } }), 'tool:WebFetch')
  assert.equal(habitKey({ name: 'WebFetch', input: { url: 'https://example.com' } }), 'tool:WebFetch')
})
