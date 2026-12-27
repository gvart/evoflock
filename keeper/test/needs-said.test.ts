import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gaveBy, saidTo } from '../src/web-needs.ts'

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

test('what you allowed is said whole, and can be taken back while it holds', () => {
  const w = (o: object = {}) => ({ id: 'g00000000000a', from: 'role', what: 'agent:wake', permit: { title: 'wake Moss early', can: [], not: '', always: true, ...o } }) as unknown as Parameters<typeof saidTo>[0] & Parameters<typeof gaveBy>[0]
  assert.equal(saidTo(w(), { yes: true, for: 'always' }, 'Alba'), 'You allowed Alba to wake Moss early, from now on')
  assert.equal(saidTo(w(), { yes: true, why: 'Be kind' }, 'Alba'), 'You allowed Alba to wake Moss early, for a day: “Be kind”')
  assert.equal(saidTo(w(), { yes: false }, 'Alba'), 'You didn’t allow Alba to wake Moss early')
  assert.equal(saidTo(w({ once: true }), { yes: true }, 'Alba'), 'You allowed Alba to wake Moss early')
  assert.deepEqual(gaveBy(w(), { yes: true, for: 'always' }, 5), { grant: 'ag00000000000a', until: null })
  assert.deepEqual(gaveBy(w(), { yes: true }, 5), { grant: 'ag00000000000a', until: 86_400_005 })
  // a yes to one project alone gives nothing that could be taken back
  assert.equal(gaveBy(w({ once: true }), { yes: true }, 5), null)
  assert.equal(gaveBy(w(), { yes: false }, 5), null)
})
