// What is said before an agent's life ends: what it is at, and what waits for somebody else then.
import assert from 'node:assert/strict'
import { test } from 'node:test'

const { countsOnIt } = await import('../public/lib/counts-on.js' as string)
const PIP = { id: 3, name: 'Pip', awake: false }, who = { id: 3 }

test('nothing counts on it: nothing is said', () => {
  const over = { jobs: [{ who, state: 'good' }, { who: { id: 2 }, state: 'given' }, { who, state: 'later', repeat: {}, series: 'stopped' }], projects: [{ name: 'Old', state: 'done', lead: who, team: [who] }], starts: [{ who: 3, on: false, gone: false }, { who: 'fit', on: true, gone: false }] }
  assert.equal(countsOnIt(PIP, 'Pip', over), '')
  assert.equal(countsOnIt(PIP, 'Pip'), '')
})

test('its jobs, what repeats, what begins by itself and its projects are named', () => {
  assert.equal(countsOnIt({ ...PIP, awake: true }, 'Pip'), 'Pip is at work right now. ')
  assert.equal(countsOnIt(PIP, 'Pip', { jobs: [{ who: { id: 1 }, run: { who }, state: 'working' }] }), 'Pip has 1 open job. That waits for somebody else then. ')
  assert.equal(countsOnIt(PIP, 'Pip', {
    jobs: [{ who, state: 'given' }, { who, state: 'asks' }, { who, state: 'later', repeat: {}, series: 'on' }], starts: [{ who: 3, on: true, gone: false }],
    projects: [{ name: 'Tide clock', state: 'running', lead: who, team: [who] }, { name: 'Garden', state: 'paused', lead: { id: 1 }, team: [{ id: 1 }, who] }],
  }), 'Pip has 2 open jobs, 1 job that repeats and 1 automatic job, is in charge of “Tide clock” and works on “Garden”. That waits for somebody else then. ')
})
