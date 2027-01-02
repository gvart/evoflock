import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { StartView } from '../src/starts.ts'
import { gaveBy, ofRoom, ofStarts, saidTo } from '../src/web-needs.ts'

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

test('an agent whose files take nearly all its room is told of once, until it has more', () => {
  const GB = 1e9, of = (size: number, most: number | null = 5 * GB, creature: number | null = 2) => ofRoom([{ creature, files: 3, at: 7, size, most }])
  assert.deepEqual([of(4 * GB), of(9 * GB, null), of(9 * GB, 5 * GB, null), of(4.5 * GB, 7.5 * GB)], [[], [], [], []])
  const [w] = of(4.6 * GB)
  assert.deepEqual([w!.id, w!.what, w!.at, w!.answer, w!.text, w!.why], ['f2-5000000000', 'tight', 7, 'look', 'There is room for 400 MB more of its files. Then it can’t send any.', 'They take 4.6 GB of 5.0 GB.'])
  assert.deepEqual([of(4.7 * GB)[0]!.id, of(5 * GB)[0]!.what, of(6 * GB)[0]!.text], ['f2-5000000000', 'full', 'There is no room for more of its files: it can’t send any.'])
})

test('an automatic job that starts nothing is told of only once it lasts', () => {
  const s = (more: Partial<StartView>) => ({ id: 4, name: 'Shop', kind: 'call', gone: false, trouble: 'it began 10 jobs in the last 24 hours, which is the most you allowed', since: 7, stuck: true, refused: 2, ...more }) as StartView
  assert.deepEqual(ofStarts([s({ stuck: false }), s({ trouble: null, since: null, stuck: false })]), [])
  const [w] = ofStarts([s({})]), [g] = ofStarts([s({ gone: true })])
  assert.deepEqual([w!.id, w!.from, w!.answer, w!.start], ['o4-7', 'start', 'look', { id: 4, name: 'Shop' }])
  assert.equal(w!.text, '“Shop” starts nothing now: it began 10 jobs in the last 24 hours, which is the most you allowed. Since then 2 calls were refused.')
  assert.equal(g!.text, '“Shop” starts nothing: whoever did it is not there any more.')
})
