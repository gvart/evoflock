import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { arrangeProblems, says, tidyArrange } from '../src/arrange-rules.ts'
import { baseOf, contrast, factsOf, problems, READABLE, tidy } from '../src/look-rules.ts'
import { lookPages, putLook, readLooks, removeOf } from '../src/web-looks.ts'

const CSS = readFileSync(join(import.meta.dirname, '../public/tokens.css'), 'utf8'), base = baseOf(CSS)
const PAPER = { light: { bg: '#F4EFE4', surface: '#FBF7EE', raised: '#E9E1D0', t1: '#2B2A26', t2: '#45423B', t3: '#5C574D', acc: '#1F5F78', key: '#2B2A26', 'r-3': '12px' } }

test('the app’s own values are read from its tokens, for dark and for light', () => {
  assert.equal(base.dark.bg, '#0C0F14'); assert.equal(base.light.bg, '#F7F6F2')
  assert.equal(base.light['r-3'], '22px'); assert.equal(base.dark['r-1'], '8px')
  // what the light look does not say of itself is as in the dark one
  assert.equal(base.light['sky-1'] !== undefined, true)
  assert.deepEqual(problems({ dark: { bg: base.dark.bg } }, base), [], 'the app’s own colours pass its own rules')
  assert.deepEqual(problems({ light: { bg: base.light.bg } }, base), [])
})

test('a look that reads well is taken, with what a card says of it', () => {
  assert.deepEqual(problems(PAPER, base), [])
  const f = factsOf(tidy(PAPER), base)
  assert.equal(f.changes, 9); assert.ok(f.contrast >= READABLE); assert.equal(f.shows.light[0], '#F4EFE4'); assert.equal(f.shows.dark[0], base.dark.bg); assert.equal(f.shows.light.length, 6)
})

test('only colours and bounded lengths of names the app has are values', () => {
  const says = (look: unknown) => problems(look, base).join(' ')
  assert.match(says({ dark: { bg: 'url(https://example.com/x.png)' } }), /needs a colour/)
  assert.match(says({ dark: { bg: 'red' } }), /needs a colour/)
  assert.match(says({ dark: { bg: '#fff; background: url(x)' } }), /needs a colour/)
  assert.match(says({ dark: { 'r-3': '400px' } }), /needs a length/)
  assert.match(says({ dark: { 'r-3': '40px' } }), /32px at most/)
  assert.match(says({ dark: { 'f-text': 'Comic Sans' } }), /no colour or corner called "f-text"/)
  assert.match(says({ dark: { '__proto__x': '#000000' } }), /no colour or corner/)
  assert.match(says({ night: { bg: '#000000' } }), /not "night"/)
  assert.match(says({}), /changes nothing/)
  assert.match(says('body{display:none}'), /list of values/)
  assert.match(says({ dark: [] }), /list of names/)
})

test('a look that can’t be read, or that mixes up what colours mean, is refused', () => {
  const says = (look: unknown) => problems(look, base).join(' ')
  assert.match(says({ dark: { t1: '#20252B' } }), /"t1" can't be read well on "bg"/)
  // a ground that is fine by itself, but not under the app's own grey text
  assert.match(says({ dark: { surface: '#8A9198' } }), /can't be read well on "surface"/)
  assert.match(says({ dark: { 'key-t': '#EEEEEE' } }), /words on a button/)
  assert.match(says({ dark: { ok: '#FFB040' } }), /"ok" and "warn" look alike/)
  assert.match(says({ dark: { danger: '#9A9A9A' } }), /look alike/)
  assert.ok(contrast('#000000', '#FFFFFF') > 20.9)
})

async function home() {
  const dir = mkdtempSync(join(tmpdir(), 'looks-')), logged: Record<string, unknown>[] = []
  const json = (res: ServerResponse, status: number, v: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)) }
  const readBody = async (req: IncomingMessage) => { let t = ''; for await (const c of req) t += c; return JSON.parse(t) as unknown }
  const route = lookPages({ dir, tokens: () => CSS, now: () => 1000, json, readBody, log: (p) => { logged.push(p) } })
  const server = createServer((req, res) => { void route(req, res, new URL(req.url!, 'http://x').pathname).then((mine) => { if (!mine) json(res, 404, {}) }) })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const at = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/looks`
  const ask = async (method: string, path = '', body?: unknown) => { const r = await fetch(at + path, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) }); return { status: r.status, body: await r.json() as Record<string, any> } }
  return { dir, ask, logged, close: () => server.close() }
}

test('the home keeps a look switched off until it is switched on, and one is on at a time', async () => {
  const h = await home()
  try {
    assert.deepEqual((await h.ask('GET')).body, { list: [], on: null })
    const a = await h.ask('POST', '', { extension: 1, name: '  Paper   look ', look: PAPER, guide: 'ignored here' })
    assert.equal(a.status, 200); assert.equal(a.body.on, null); assert.equal(a.body.list[0].name, 'Paper look')
    assert.deepEqual(a.body.list[0].by, { kind: 'file' }); assert.equal(a.body.list[0].facts.changes, 9); assert.equal(a.body.added, a.body.list[0].id)
    const b = await h.ask('POST', '', { name: 'Soft', look: { dark: { 'r-3': '12px' } } })
    const [one, two] = b.body.list.map((x: { id: string }) => x.id)
    assert.equal((await h.ask('PUT', '/on', { id: one })).body.on, one)
    assert.equal((await h.ask('PUT', '/on', { id: two })).body.on, two)
    assert.equal(readLooks(h.dir).on, two)
    assert.equal((await h.ask('PUT', '/on', { id: 'ffffffffffffffff' })).status, 404)
    // removing the one that is on brings the app's own look back
    const gone = await h.ask('DELETE', `/${two}`)
    assert.equal(gone.body.on, null); assert.equal(gone.body.list.length, 1)
    assert.equal((await h.ask('PUT', '/on', { id: null })).body.on, null)
    assert.deepEqual(h.logged.map((x) => x.do), ['look-add', 'look-add', 'look-on', 'look-on', 'look-remove', 'look-on'])
  } finally { h.close() }
})

test('what is not a look is refused with sentences, and nothing of it is kept', async () => {
  const h = await home()
  try {
    const bad = await h.ask('POST', '', { name: 'Ghost', look: { dark: { t1: '#111111', bg: 'url(x)' } } })
    assert.equal(bad.status, 400); assert.ok(bad.body.problems.length >= 2); assert.equal(bad.body.error, bad.body.problems[0])
    assert.match((await h.ask('POST', '', { look: PAPER })).body.error, /no name/)
    assert.match((await h.ask('POST', '', { name: 'No look' })).body.error, /no look/)
    assert.equal((await h.ask('POST', '', 'not json')).status, 400)
    assert.equal((await h.ask('POST', '', [1])).status, 400)
    assert.equal((await h.ask('DELETE', '/nope')).status, 404)
    assert.deepEqual(readLooks(h.dir), { list: [], on: null })
  } finally { h.close() }
})

test('an installer keeps the look of an extension, replaces it with a newer one, and takes it away with the extension', () => {
  const dir = mkdtempSync(join(tmpdir(), 'looks-')), who = { name: 'Paper look', by: 'repository' as const, from: 'mira-k/evoflock-paper@0a1b2c3', extension: 'paper', now: 5 }
  const a = putLook(dir, base, PAPER, who)
  assert.ok('id' in a)
  assert.deepEqual(readLooks(dir).list[0]!.by, { kind: 'repository', name: 'mira-k/evoflock-paper@0a1b2c3' })
  assert.ok('problems' in putLook(dir, base, { dark: { bg: 'url(x)' } }, { ...who, extension: 'bad' }))
  // a newer version of the same extension takes the place of the old one
  const b = putLook(dir, base, { dark: { 'r-3': '12px' } }, { ...who, now: 9 })
  assert.deepEqual(b, a); assert.equal(readLooks(dir).list.length, 1); assert.deepEqual(readLooks(dir).list[0]!.look, { dark: { 'r-3': '12px' } })
  putLook(dir, base, PAPER, { ...who, extension: 'other', name: 'Other' })
  assert.equal(removeOf(dir, 'paper'), 1); assert.equal(removeOf(dir, 'paper'), 0)
  assert.deepEqual(readLooks(dir).list.map((x) => x.extension), ['other'])
})

test('an arrangement: the menu, Home and the first page, with only names the app knows; what waits is never hidden', async () => {
  const a = { menu: { order: ['agents', 'projects', 'later-page'], hide: ['guide', 'access'], names: { work: '  All   work ', nope: 'x' } }, home: { order: ['projects', 'waits'], hide: ['trainings'] }, first: 'work' }
  assert.deepEqual(arrangeProblems(a), [])
  assert.deepEqual(tidyArrange(a), { menu: { order: ['agents', 'projects'], hide: ['guide'], names: { work: 'All work' } }, home: { order: ['projects', 'waits'], hide: ['trainings'] }, first: 'work' })
  assert.deepEqual(says(tidyArrange(a)), ['the menu', 'Home', 'the first page'])
  assert.match(arrangeProblems({ home: { hide: ['waits'] } })[0]!, /always stands on Home/)
  assert.match(arrangeProblems({ first: 'access' })[0]!, /can open on one of/)
  assert.match(arrangeProblems({ words: { Agents: 'Robots' } })[0]!, /does not change its words/)
  assert.match(arrangeProblems({ menu: { names: { work: '<b>x</b>' } } })[0]!, /a name of at most 30 letters/)
  assert.match(arrangeProblems({ menu: { order: 'agents' } })[0]!, /a list of page names/)
  assert.match(arrangeProblems({ menu: { order: ['later-page'] } })[0]!, /changes nothing this app knows/)
  assert.match(arrangeProblems('x')[0]!, /says nothing of that/)
  // the home keeps it with or without a look, and says on its card what it arranges
  const h = await home()
  try {
    const kept = await h.ask('POST', '', { name: 'Agents first', arrange: a })
    assert.deepEqual([kept.status, kept.body.list[0].moves, kept.body.list[0].look, kept.body.list[0].arrange.first, kept.body.list[0].facts.changes], [200, ['the menu', 'Home', 'the first page'], {}, 'work', 0])
    const both = await h.ask('POST', '', { name: 'Paper, agents first', look: PAPER, arrange: { menu: { order: ['agents'] } } })
    assert.deepEqual([both.status, both.body.list[1].moves], [200, ['the menu']])
    const bad = await h.ask('POST', '', { name: 'Hides what waits', look: PAPER, arrange: { home: { hide: ['waits'] } } })
    assert.equal(bad.status, 400); assert.match(bad.body.error, /always stands on Home/)
    assert.equal((await h.ask('GET')).body.list.length, 2)
  } finally { await h.close() }
})
