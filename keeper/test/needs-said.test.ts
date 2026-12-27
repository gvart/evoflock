import assert from 'node:assert/strict'
import { test } from 'node:test'
import { saidTo } from '../src/web-needs.ts'

test('what you answered is said in a few words, as it stands in the conversation', () => {
  const said = (from: string, what: string, b: Record<string, unknown>) => saidTo({ from, what } as Parameters<typeof saidTo>[0], b)
  assert.equal(said('role', 'pause', { yes: true }), 'You said yes')
  assert.equal(said('role', 'pause', { yes: false, why: ' Not today ' }), 'You said no: “Not today”')
  assert.equal(said('role', 'access', { yes: true, for: 'always' }), 'You said yes, from now on')
  assert.equal(said('job', 'plan', { yes: true }), 'You started it')
  assert.equal(said('job', 'result', { yes: false, why: 'Too long' }), 'You sent it back: “Too long”')
  assert.equal(said('training', 'result', { yes: false }), 'You threw it away')
  assert.equal(said('job', 'question', { text: 'A book' }), 'You answered “A book”')
  assert.equal(said('project', 'step', { done: true }), 'You did it')
  // putting it off or aside is no answer
  assert.equal(said('job', 'question', { later: 1 }), null)
  assert.equal(said('job', 'question', { aside: true }), null)
})
