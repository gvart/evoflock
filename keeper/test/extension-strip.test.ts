import { test } from 'node:test'
import assert from 'node:assert/strict'
// @ts-expect-error a page's file, without types
import { chooseHere, forgetStrips, stripCard, stripsNow } from '../public/lib/extension-strip.js'
// @ts-expect-error a page's file, without types
import { text } from '../public/lib/view.js'

const NOW = Date.parse('2026-12-31T10:00:00Z')
const strip = (extension: string, name: string, panel: object, parts: object[], needs: object[] = []) => ({ extension, name, connection: { id: `c-${extension}`, name: extension === 'github' ? 'gvart' : name, icon: extension }, panel, needs, parts })
const part = (name: string, show: string, items: object[], more: object = {}) => ({ name, show, items, more: false, old: false, ...more })
const GITHUB = strip('github', 'GitHub', { name: 'Code', empty: 'Nothing waits for you, and the last builds are fine' }, [
  part('Wait for you', 'list', [{ id: 1, number: 48, title: 'fix: the clock shows <summer> time', by: 'robin', at: '2026-12-31T09:54:00Z', link: 'https://github.com/gvart/tide-clock/pull/48' }, { id: 2, number: 47, title: 'feat: a tide table', by: 'echo', at: '2026-12-31T08:00:00Z', link: 'javascript:alert(1)' }], { empty: 'Nothing waits for your review' }),
  part('Failed builds', 'list', [], { empty: 'The last builds are fine' })])
const LINEAR = strip('linear', 'Linear', { name: 'Issues', empty: 'No issues in this project yet.' }, [part('Issues', 'board', [{ id: 'a', title: 'Clock is one hour late', state: 'In Progress', owner: 'Robin' }, { id: 'b', title: 'Page about low tide', state: 'Todo' }, { id: 'c', title: 'Zone', state: 'Todo' }], { by: 'state' }), part('Open per day', 'burn', [])])

test('a project’s strip: each part with its count and its lines, links only to https, words of a service stay words', () => {
  const t = text(stripCard([GITHUB, LINEAR], { now: NOW, sign: (icon: string) => `[${icon}]` }))
  assert.match(t, /<h2>Code<\/h2>/); assert.match(t, /aria-pressed="true"[^>]*>\[github\]GitHub/)
  assert.match(t, /Wait for you<span>2<\/span>/)
  assert.match(t, /#48<\/span><a href="https:\/\/github\.com\/gvart\/tide-clock\/pull\/48"[^>]*>fix: the clock shows &lt;summer&gt; time<\/a><small>robin, 6 min ago<\/small>/)
  assert.match(t, /<span>feat: a tide table<\/span>/); assert.doesNotMatch(t, /javascript:/)
  assert.match(t, /The last builds are fine/)
  // the other tab: a board says how many stand in each column, then its lines with their state
  const l = text(stripCard([GITHUB, LINEAR], { now: NOW, tab: 'c-linear' }))
  assert.match(l, /Issues<span>3<\/span>/); assert.match(l, />1 In Progress<[^]*>2 Todo</); assert.match(l, /Clock is one hour late<\/span><small>In Progress, Robin<\/small>/)
  assert.doesNotMatch(l, /Open per day/, 'a kind that is not drawn yet is left out')
})

test('a strip that is empty or waits says so in one sentence', () => {
  assert.equal(stripCard([]), ''); assert.equal(stripCard(null), '')
  const none = text(stripCard([{ ...GITHUB, parts: GITHUB.parts.map((p) => ({ ...p, items: [] })) }]))
  assert.match(none, /Nothing waits for you, and the last builds are fine/); assert.doesNotMatch(none, /<ul/)
  assert.match(text(stripCard([{ ...GITHUB, parts: [] }])), /gvart did not answer\./)
  assert.match(text(stripCard([{ ...GITHUB, parts: [{ ...GITHUB.parts[0], old: true }] }], { now: NOW })), /As it was/)
  // what must be chosen for this project first
  const waits = { ...LINEAR, parts: [], needs: [{ key: 'project', name: 'Project in Linear' }] }
  assert.match(text(stripCard([waits])), /Asking Linear what there is/)
  const chosen: unknown[] = [], asked = text(stripCard([waits], { choices: { 'c-linear': [{ key: 'project', name: 'Project in Linear', options: [{ value: 'p1', show: 'Tide <clock>' }], chosen: null, old: false }] }, choose: (...a: unknown[]) => chosen.push(a) }))
  assert.match(asked, /Which project in linear belongs to this project\?[^]*<option value="p1">Tide &lt;clock&gt;<\/option>/)
  assert.match(text(stripCard([{ ...waits, needs: [{ key: 'team', name: 'Team' }] }], { choices: { 'c-linear': [] } })), /Choose the team of Linear first, <a href="#\/connections\/c-linear">on its page<\/a>/)
})

test('the strips of a project are asked once, what can be chosen only where a choice waits, and again after a choice', async () => {
  forgetStrips()
  const waits = { ...LINEAR, parts: [], needs: [{ key: 'project', name: 'Project in Linear' }] }
  let asks = 0, lists: string[] = [], drew = 0
  const o = { ask: async () => { asks++; return { strips: [GITHUB, waits] } }, list: async (id: string) => { lists.push(id); return { choices: [{ key: 'project', name: 'Project in Linear', options: [], chosen: null, old: false }] } } }
  assert.deepEqual(stripsNow(7, null, () => drew++, o).strips, [])
  await new Promise((r) => setTimeout(r, 10))
  const h = stripsNow(7, null, () => drew++, o)
  assert.deepEqual([h.strips.length, asks, lists, Object.keys(h.choices), drew], [2, 1, ['c-linear'], ['c-linear'], 2])
  const sent: unknown[] = []
  await chooseHere(7, waits, 'project', 'p1', () => drew++, { send: async (b: unknown) => { sent.push(b) } })
  assert.deepEqual(sent, [{ connection: 'c-linear', project: 7, name: 'project', value: 'p1' }])
  stripsNow(7, null, () => drew++, o); await new Promise((r) => setTimeout(r, 10))
  assert.equal(asks, 2)
})
