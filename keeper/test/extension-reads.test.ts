import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { builtIn, cardItem, cardOf, LIMITS, Reads, type Asking, type Kept, whyOf } from '../src/extension-reads.ts'
import type { Extension } from '../src/extension.ts'

const { extensions, bad } = builtIn(join(import.meta.dirname, '..', 'extensions'))
const linear = extensions.find((p) => p.id === 'linear')!
const MIN = 60_000

function home(answer: (a: Asking) => unknown, was?: Kept) {
  const t = { now: 1_800_000_000_000 }, asked: Asking[] = [], saved: Kept[] = []
  const reads = new Reads({ ask: async (_c, a) => { asked.push(a); return answer(a) }, now: () => t.now, was, save: (k) => saved.push(structuredClone(k)) })
  return { t, asked, saved, reads }
}
const issues = (...titles: string[]) => ({ structuredContent: { issues: titles.map((title, i) => ({ id: `TID-${i + 1}`, title, status: 'Todo', statusType: 'unstarted', url: `https://linear.app/t/issue/TID-${i + 1}` })) } })

test('every extension that comes with the app holds', () => {
  assert.deepEqual(bad, [])
  assert.ok(extensions.length >= 13)
})
test('a read is asked once within its time, and two at once share one asking', async () => {
  const h = home(() => issues('One', 'Two'))
  const [a, b] = await Promise.all([h.reads.get('c1', linear, 'mine'), h.reads.get('c1', linear, 'mine')])
  assert.equal(h.asked.length, 1)
  assert.deepEqual(h.asked[0], { tool: 'list_issues', input: { assignee: 'me', limit: 50, orderBy: 'updatedAt' } })
  assert.equal(a, b)
  assert.deepEqual(a.items.map((x) => x.title), ['One', 'Two'])
  h.t.now += 4 * MIN; await h.reads.get('c1', linear, 'mine'); assert.equal(h.asked.length, 1)
  h.t.now += 2 * MIN; await h.reads.get('c1', linear, 'mine'); assert.equal(h.asked.length, 2)
  // asked for now: still not more often than once a minute
  h.t.now += 30_000; await h.reads.get('c1', linear, 'mine', {}, { fresh: true }); assert.equal(h.asked.length, 2)
  h.t.now += 31_000; await h.reads.get('c1', linear, 'mine', {}, { fresh: true }); assert.equal(h.asked.length, 3)
  // another connection, and another input, are other askings
  await h.reads.get('c2', linear, 'mine'); await h.reads.get('c1', linear, 'issue', { id: 'TID-1' }); await h.reads.get('c1', linear, 'issue', { id: 'TID-2' })
  assert.equal(h.asked.length, 6)
})
test('a failure gives what stood there before, says so, and waits longer each time', async () => {
  let down = false
  const h = home(() => { if (down) throw new Error('it could not be reached'); return issues('One') })
  await h.reads.get('c1', linear, 'mine'); down = true
  for (const [wait, failed] of [[6 * MIN, 1], [MIN / 2, 1], [MIN / 2, 2], [2 * MIN, 3]] as const) {
    h.t.now += wait
    const got = await h.reads.get('c1', linear, 'mine')
    assert.deepEqual([got.items.length, got.old, got.failed, got.says], [1, true, failed, 'it could not be reached'])
  }
  assert.equal(h.asked.length, 4)
  assert.deepEqual(h.reads.failing(), [{ connection: 'c1', read: 'linear/mine', failed: LIMITS.failures, says: 'it could not be reached' }])
  down = false; h.t.now += 4 * MIN
  const got = await h.reads.get('c1', linear, 'mine')
  assert.deepEqual([got.old, got.failed], [undefined, undefined]); assert.deepEqual(h.reads.failing(), [])
  // the failures were never kept
  assert.ok(h.saved.every((k) => Object.values(k.answers.c1 ?? {}).every((g) => !g.old)))
})
test('what was kept is there after a restart, and gone with the connection', async () => {
  const h = home(() => issues('One'))
  await h.reads.get('c1', linear, 'mine'); await h.reads.get('c2', linear, 'mine')
  const again = home(() => { throw new Error('down') }, h.saved.at(-1))
  again.t.now += 10 * MIN
  assert.deepEqual((await again.reads.get('c1', linear, 'mine')).items.map((x) => x.title), ['One'])
  again.reads.erase('c1')
  assert.deepEqual(Object.keys(again.saved.at(-1)!.answers), ['c2'])
  again.t.now += 10 * MIN
  assert.deepEqual((await again.reads.get('c1', linear, 'mine')).items, [])
})
test('a read that may not be kept stays out of what is saved', async () => {
  const p = { ...linear, reads: { ...linear.reads, mine: { ...(linear.reads!.mine as object), keep: false } } } as unknown as Extension
  const h = home(() => issues('One'))
  await h.reads.get('c1', p, 'mine')
  assert.deepEqual(h.saved, [])
})
test('the first look only notes what is there; later ones tell what is new and what changed', async () => {
  const h = home(() => issues('One'))
  const a = (await h.reads.get('c1', linear, 'mine')).items
  assert.deepEqual(h.reads.since('c1', 'start given', a), { fresh: [], changed: [] })
  const b = [{ ...a[0]!, state: 'Done' }, { id: 'TID-9', title: 'New' }]
  assert.deepEqual(h.reads.since('c1', 'start given', b), { fresh: [b[1]], changed: [b[0]] })
  assert.deepEqual(h.reads.since('c1', 'start given', b), { fresh: [], changed: [] })
  // somebody else who looks has a look of their own
  assert.deepEqual(h.reads.since('c1', 'agent robin', b), { fresh: [], changed: [] })
})
test('of several ways to ask, the first that the server has is used', () => {
  const p = { ...linear, reads: { mine: [{ tool: 'new_list', pick: { id: 'id' } }, { tool: 'list_issues', pick: { id: 'id' } }] } } as Extension
  const reads = new Reads({ ask: async () => ({}), tools: (c) => (c === 'old' ? ['list_issues'] : c === 'new' ? ['new_list', 'list_issues'] : undefined) })
  assert.deepEqual(['old', 'new', 'unknown'].map((c) => reads.way(c, p, 'mine').tool), ['list_issues', 'new_list', 'new_list'])
  assert.throws(() => reads.way('new', p, 'nothing'), /no read called nothing/)
})
test('a connection is asked only so often in a day', async () => {
  const h = home(() => issues('One'))
  for (let i = 0; i < LIMITS.day + 5; i++) await h.reads.get('c1', linear, 'issue', { id: `TID-${i}` })
  assert.equal(h.asked.length, LIMITS.day)
  assert.equal((await h.reads.get('c1', linear, 'issue', { id: 'TID-x' })).says, 'it was asked too often today')
  h.t.now += 86_400_000; await h.reads.get('c1', linear, 'issue', { id: 'TID-y' })
  assert.equal(h.asked.length, LIMITS.day + 1)
})
test('a link finds its card, and the card gets all its reads gave, a later one with what an earlier one picked', async () => {
  const found = cardOf(extensions, 'https://linear.app/tide/issue/TID-31/clock-is-one-hour-late')!
  assert.deepEqual([found.extension.id, found.card, found.vars.id], ['linear', 0, 'TID-31'])
  assert.equal(cardOf(extensions, 'https://example.com/tide/issue/TID-31'), null)
  assert.equal(cardOf(extensions, 'http://linear.app/tide/issue/TID-31/x'), null)
  const p = structuredClone(linear) as any
  p.reads.issue.pick.team = 'team'; p.reads.states = { tool: 'list_issue_statuses', input: { team: '{team}' }, items: 'statuses', pick: { name: 'name' } }
  p.reads.more = { tool: 'get_more', input: { id: '{id}' }, pick: { title: 'title', extra: 'extra' } }
  p.cards[0].read = ['issue', 'more']; p.cards[0].lists = { all: 'states' }
  let down = ''
  const h = home((a) => { const t = (a as any).tool; if (t === down) throw new Error('down'); return t === 'get_issue' ? { title: 'Clock is one hour late', status: 'Todo', team: 'TID' } : t === 'get_more' ? { title: '', extra: 'x' } : { statuses: [{ name: 'Todo' }, { name: 'Done' }] } })
  const got = (await cardItem(h.reads, 'c1', p, 0, found.vars))!
  assert.deepEqual([got.item.title, got.item.extra, got.item.all, got.old], ['Clock is one hour late', 'x', [{ name: 'Todo' }, { name: 'Done' }], false])
  assert.deepEqual(h.asked.at(-1), { tool: 'list_issue_statuses', input: { team: 'TID' } })
  // a later read that fails takes nothing away; a first one that gives nothing means no card
  down = 'get_more'; h.t.now += 10 * MIN
  assert.equal((await cardItem(h.reads, 'c2', p, 0, found.vars))!.item.extra, undefined)
  down = 'get_issue'
  assert.equal(await cardItem(h.reads, 'c3', p, 0, found.vars), null)
})
test('why a service gave nothing is told: its sign-in ended, it refuses, it asks to wait, it is down', async () => {
  const no = (status: number, says: string) => Object.assign(new Error(says), { status })
  for (const [err, why] of [[no(422, 'the sign-in at Linear has ended. Your person has to sign in again on the page of this connection'), 'ended'], [no(409, 'nobody has signed in at Linear for this connection yet'), 'ended'], [no(403, 'Linear answered 403'), 'refused'], [no(401, 'it answered 401'), 'refused'], [no(429, 'it answered 429'), 'busy'], [no(504, 'Linear took too long'), 'slow'], [new Error('it could not be reached'), 'down'], [no(502, 'Linear answered 500'), 'down'],
    // the home's own sentences, as connection-call.ts and extension-ask.ts say them
    [no(502, 'it answered with an error (403)'), 'refused'], [no(502, 'it answered with an error (429)'), 'busy'], [no(502, 'it took too long to answer'), 'slow'], [no(502, 'it could not be reached'), 'down'], [no(503, 'it cannot be asked right now'), 'down'], [no(422, 'The sign-in at GitHub has ended. Sign in again on the page of this connection'), 'ended']] as const) {
    assert.equal(whyOf(err), why, err.message)
    let fails = false
    const h = home(() => { if (fails) throw err; return issues('One') })
    await h.reads.get('c1', linear, 'mine'); fails = true; h.t.now += 6 * MIN
    const got = await h.reads.get('c1', linear, 'mine')
    assert.deepEqual([got.items.length, got.old, got.why], [1, true, why], 'what stood there is kept, with the reason')
  }
})
test('a screen does not wait for a slow service: it gets what stood there, and the answer is there at its next look', async () => {
  const open: ((v: unknown) => void)[] = []
  let slow = false
  const h = home(() => (slow ? new Promise((yes) => { open.push(yes) }) : issues('One')))
  await h.reads.get('c1', linear, 'mine'); slow = true; h.t.now += 6 * MIN
  const t0 = Date.now(), got = await h.reads.get('c1', linear, 'mine', {}, { within: 60 })
  assert.ok(Date.now() - t0 < 1000)
  assert.deepEqual([got.items.map((x) => x.title), got.old, got.why], [['One'], true, 'slow'])
  // a second look while it is still asked starts no second asking, and does not wait either
  const again = await h.reads.get('c1', linear, 'mine', {}, { within: 30 })
  assert.deepEqual([again.why, h.asked.length], ['slow', 2])
  // one that has nothing yet gets nothing, said to be slow, rather than an error
  const first = await h.reads.get('c9', linear, 'mine', {}, { within: 30 })
  assert.deepEqual([first.items, first.old, first.why], [[], true, 'slow'])
  open[0]!(issues('One', 'Two')); await new Promise((r) => setTimeout(r, 10))
  const then = await h.reads.get('c1', linear, 'mine', {}, { within: 30 })
  assert.deepEqual([then.items.map((x) => x.title), then.old], [['One', 'Two'], undefined])
})
test('after the person mended a connection it is asked at once, not after the wait that failures built up', async () => {
  let ended = false
  const h = home(() => { if (ended) throw Object.assign(new Error('the sign-in at Linear has ended'), { status: 422 }); return issues('One') })
  await h.reads.get('c1', linear, 'mine'); ended = true
  for (const wait of [6 * MIN, MIN, 2 * MIN, 4 * MIN]) { h.t.now += wait; await h.reads.get('c1', linear, 'mine') }
  const n = h.asked.length
  ended = false; h.t.now += MIN
  assert.equal((await h.reads.get('c1', linear, 'mine')).why, 'ended', 'still waiting: it failed four times')
  // the connection's own page and the settings say it too, and no other connection is blamed
  assert.deepEqual([h.reads.wants('c1'), h.reads.wants('c2')], ['ended', undefined])
  h.reads.mended('c1')
  const got = await h.reads.get('c1', linear, 'mine')
  assert.deepEqual([got.old, got.why, h.asked.length], [undefined, undefined, n + 1])
  assert.equal(h.reads.wants('c1'), undefined, 'it answered again: nothing is wanted any more')
})
