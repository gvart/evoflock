import { test } from 'node:test'
import assert from 'node:assert/strict'
import { answerOf, at, checkState, fill, fillPath, linked, merged, news, shape, wants } from '../src/extension-read.ts'

test('braces are filled: a whole value as it is, a part of a text only with safe letters', () => {
  assert.deepEqual(fill({ id: '{id}', filter: { state: ['{state}', 'x'] }, n: 3, q: 'key = "{key}"' }, { id: 12, state: { open: true }, key: 'ENG-12' }), { id: 12, filter: { state: [{ open: true }, 'x'] }, n: 3, q: 'key = "ENG-12"' })
  assert.throws(() => fill({ q: 'key = "{key}"' }, { key: 'A" OR 1=1 --' }), /cannot be put into a text/)
  assert.throws(() => fill({ q: 'text ~ "{q}"' }, { q: 'a\\' }), /cannot be put/)
  assert.throws(() => fill({ id: '{id}' }, {}), /nothing is known for \{id\}/)
  assert.equal(fill('{q}', { q: 'anything "at all"' }), 'anything "at all"')
  assert.equal(fillPath('/repos/{repo}/pulls/{n}', { repo: 'gvart/evoflock', n: 7 }), '/repos/gvart/evoflock/pulls/7')
  assert.throws(() => fillPath('/repos/{repo}', { repo: '../../user?x' }), /nothing fitting/)
  assert.deepEqual(wants({ input: { a: '{x}', b: [{ c: '{y} {x}' }] }, get: '/p/{z}' }), ['x', 'y', 'z'])
})
test('a path walks through lists and has a second place to look', () => {
  const v = { videos: [{ title: 'One' }], start: { date: '2026-12-31' }, empty: '' }
  assert.deepEqual([at(v, 'videos.0.title'), at(v, 'start.dateTime|start.date'), at(v, 'videos.1.title'), at(v, 'empty|videos.0.title'), at(v, 'videos.title')], ['One', '2026-12-31', undefined, 'One', undefined])
  assert.equal(at({ __proto__: { evil: 1 } }, 'evil'), undefined)
})
test('an answer is its structured content first, then its text as JSON', () => {
  assert.deepEqual(answerOf({ structuredContent: { a: 1 }, content: [{ type: 'text', text: '{"a":2}' }] }), { a: 1 })
  assert.deepEqual(answerOf({ content: [{ type: 'text', text: '{"a":2}' }] }), { a: 2 })
  assert.equal(answerOf({ content: [{ type: 'text', text: 'plain words' }] }), 'plain words')
})
test('the items of an answer: the list or the one thing, picked, cut, some left out', () => {
  const read = { items: 'issues', pick: { id: 'id', title: 'title', owner: 'assignee.name' }, not: { title: ['Done one'] } }
  assert.deepEqual(shape(read, { issues: [{ id: 1, title: 'A', assignee: { name: 'Robin' }, secret: 'x' }, { id: 2, title: 'Done one' }, { id: 3, title: '' }] }), { items: [{ id: 1, title: 'A', owner: 'Robin' }, { id: 3 }], more: false })
  assert.deepEqual(shape({ items: '.', pick: { id: 'number' } }, [{ number: 5 }]), { items: [{ id: 5 }], more: false })
  assert.deepEqual(shape({ items: '.', pick: { title: 'title' } }, { title: 'One page' }), { items: [{ title: 'One page' }], more: false })
  assert.deepEqual(shape({ pick: { title: 'title' } }, { title: 'x'.repeat(5000) }).items[0]!.title, `${'x'.repeat(4000)}…`)
  const many = shape({ items: '.', pick: { id: 'id' } }, Array.from({ length: 250 }, (_, id) => ({ id })))
  assert.deepEqual([many.items.length, many.more], [200, true])
  assert.deepEqual(shape(read, 'no JSON at all'), { items: [], more: false })
})
test('a link is the card it belongs to, or none', () => {
  const issue = { link: 'https://linear.app/*/issue/{id}/*' }
  assert.deepEqual(linked(issue, 'https://linear.app/tide/issue/TID-48/clock-is-late'), { link: 'https://linear.app/tide/issue/TID-48/clock-is-late', id: 'TID-48' })
  assert.equal(linked(issue, 'https://linear.app/tide/issue/TID-48')?.id, 'TID-48')
  assert.equal(linked(issue, 'https://linear.app.evil.example/tide/issue/TID-48/x'), null)
  assert.equal(linked(issue, 'http://linear.app/tide/issue/TID-48/x'), null)
  assert.equal(linked(issue, 'https://linear.app/tide/project/TID-48/x'), null)
  assert.equal(linked({ link: 'https://*.atlassian.net/browse/{key}' }, 'https://tide.atlassian.net/browse/TID-7')?.key, 'TID-7')
  assert.equal(linked({ link: 'https://*.atlassian.net/browse/{key}' }, 'https://atlassian.net/browse/TID-7'), null)
  assert.equal(linked({ link: 'https://fal.ai/models/{id}' }, 'https://fal.ai/models/fal-ai/flux/dev')?.id, 'fal-ai/flux/dev')
  assert.equal(linked({ link: 'https://github.com/{owner}/{name}/pull/{number}' }, 'https://github.com/gvart/evoflock/pull/352')?.number, '352')
  assert.equal(linked({ link: 'https://github.com/{owner}/{name}/pull/{number}' }, 'https://github.com/gvart/evoflock/issues/352'), null)
  const eid = Buffer.from('abc123 someone@m').toString('base64url')
  assert.deepEqual(linked({ link: 'https://calendar.google.com/calendar/event?eid={eid}', decode: { eid: ['event', 'calendar'] } }, `https://calendar.google.com/calendar/event?eid=${eid}`), { link: `https://calendar.google.com/calendar/event?eid=${eid}`, eid, event: 'abc123', calendar: 'someone@m' })
  assert.equal(linked({ link: 'https://calendar.google.com/calendar/event?eid={eid}' }, 'https://calendar.google.com/calendar/event'), null)
})
test('what is new since the last asking, and nothing the first time', () => {
  const a = [{ id: 1, state: 'Todo' }, { id: 2, state: 'Todo' }]
  const first = news(null, a)
  assert.deepEqual([first.fresh, first.changed], [[], []])
  const next = news(first.mark, [{ id: 1, state: 'Done' }, { id: 2, state: 'Todo' }, { id: 3, state: 'Todo' }, { id: 3, state: 'twice' }, { state: 'no id' }])
  assert.deepEqual([next.fresh, next.changed, Object.keys(next.mark)], [[{ id: 3, state: 'Todo' }], [{ id: 1, state: 'Done' }], ['1', '2', '3']])
})
test('a check passed, failed or runs, however the service says it; a later answer never takes a value away', () => {
  const of = (x: Record<string, unknown>) => checkState(x)
  assert.deepEqual([of({ status: 'completed', conclusion: 'success' }), of({ status: 'completed', conclusion: 'skipped' }), of({ status: 'completed', conclusion: 'timed_out' }), of({ status: 'in_progress', conclusion: null }), of({ status: 'queued' }), of({ state: 'READY' }), of({ state: 'ERROR' }), of({ state: 'BUILDING' }), of({})], ['passed', 'passed', 'failed', 'running', 'running', 'passed', 'failed', 'running', 'running'])
  assert.deepEqual(merged({ film: 'a.mp4', state: 'done' }, undefined, { film: '', state: 'final', picture: null }), { film: 'a.mp4', state: 'final' })
})
test('a list inside an item gets its own names, and only named fields count for what changed', () => {
  const read = { items: 'items', pick: { id: 'id', title: 'summary' }, lists: { people: { from: 'attendees', pick: { name: 'displayName|email', state: 'responseStatus' } } } }
  assert.deepEqual(shape(read, { items: [{ id: 'e1', summary: 'Call', attendees: [{ email: 'mira@example.com', responseStatus: 'accepted', secret: 1 }, { displayName: 'Jon' }] }, { id: 'e2', summary: 'Alone' }] }).items,
    [{ id: 'e1', title: 'Call', people: [{ name: 'mira@example.com', state: 'accepted' }, { name: 'Jon' }] }, { id: 'e2', title: 'Alone' }])
  const a = news(null, [{ id: 'p', edited: '10:00', cover: 'https://x.example/a?sig=1' }], ['edited']).mark
  assert.deepEqual(news(a, [{ id: 'p', edited: '10:00', cover: 'https://x.example/a?sig=2' }], ['edited']).changed, [])
  assert.equal(news(a, [{ id: 'p', edited: '11:00', cover: 'https://x.example/a?sig=2' }], ['edited']).changed.length, 1)
})

test('entries that are no things, or have none of the fields asked for, are no items', () => {
  const read = { items: 'all', pick: { id: 'id', title: 'title' } }
  assert.deepEqual(shape(read, { all: [null, 'words', 7, ['a'], {}, { other: 1 }, { id: '8', title: 'Eight' }] }), { items: [{ id: '8', title: 'Eight' }], more: false })
  assert.deepEqual(shape({ pick: { title: 'title' } }, 'not what was asked for'), { items: [], more: false })
})
