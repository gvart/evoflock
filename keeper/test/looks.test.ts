import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { arrangeProblems, says, tidyArrange } from '../src/arrange-rules.ts'
import { readsOf, screenProblems, tidyScreens } from '../src/screen-rules.ts'
import { baseOf, contrast, factsOf, problems, READABLE, tidy } from '../src/look-rules.ts'
import { appOf, framed, keepFrom, pageFile, lookPages, proposed, putLook, readLooks, removeOf } from '../src/web-looks.ts'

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

test('screens an extension adds: in the menu, of lists and boards, reading only what the home holds itself', async () => {
  const reads = { team: { own: 'agents' }, open: { own: 'waits' }, far: { tool: 'list_issues' } }
  const screens = [{ id: 'morning', name: 'Morning  round', place: 'menu', parts: [{ name: 'Who is up', read: 'team', show: 'list' }, { name: 'Waits for you', read: 'open', show: 'board', empty: 'Nothing waits.' }] }]
  assert.deepEqual(screenProblems(screens, reads), [])
  const kept = tidyScreens(screens, reads)
  assert.deepEqual(kept, [{ id: 'morning', name: 'Morning round', place: 'menu', parts: [{ name: 'Who is up', own: 'agents', show: 'list' }, { name: 'Waits for you', own: 'waits', show: 'board', empty: 'Nothing waits.' }] }])
  assert.deepEqual(readsOf(kept), ['your agents', 'what waits for you'])
  const one = (s: object, r: unknown = reads) => screenProblems([{ ...screens[0], ...s }], r).join(' ')
  assert.match(one({ place: 'footer' }), /needs a "place": menu, agent, project/)
  assert.deepEqual([one({ place: 'agent' }), tidyScreens([{ ...screens[0], place: 'project' }], reads)[0]!.place], ['', 'project'])
  assert.match(one({ frame: 'page.html' }), /either "parts" or a "frame"/)
  assert.match(one({ frame: 'page.html', parts: undefined }), /one of the files of "frame"/)
  assert.match(one({ replaces: 'access' }), /can stand in for one of these pages: front, work, agents, guide/)
  assert.match(one({ replaces: 'work', place: 'agent' }), /only a screen of the menu/)
  assert.match(screenProblems([{ ...screens[0], replaces: 'work' }, { ...screens[0], id: 'other', replaces: 'work' }], reads).join(' '), /"work" has one/)
  assert.deepEqual([one({ replaces: 'front' }), tidyScreens([{ ...screens[0], replaces: 'front' }], reads)[0]!.replaces], ['', 'front'])
  assert.match(one({ id: 'Morning' }), /an "id" of its own/)
  assert.match(one({ name: '<b>x</b>' }), /a "name" of at most 30/)
  assert.match(one({ parts: [] }), /one to 6 "parts"/)
  assert.match(one({ parts: [{ name: 'Far', read: 'far', show: 'list' }] }), /says only "own"/)
  assert.match(one({ parts: [{ name: 'Gone', read: 'nothing', show: 'list' }] }), /says only "own"/)
  assert.match(one({ parts: [{ name: 'Calls', read: 'team', show: 'list' }] }, { team: { own: 'calls' } }), /says only "own"/)
  assert.match(one({ parts: [{ name: 'Drawn', read: 'team', show: 'curve' }] }), /a "list" or a "board"/)
  assert.match(screenProblems(new Array(6).fill(screens[0]), reads)[0]!, /one to 5 screens/)
  assert.match(screenProblems([screens[0], screens[0]], reads).join(' '), /Screen 2 needs an "id" of its own/)
  const h = await home()
  try {
    const put = await h.ask('POST', '', { name: 'Morning', reads, screens })
    assert.deepEqual([put.status, put.body.list[0].screens[0].parts[1].own, put.body.list[0].reads, put.body.list[0].look], [200, 'waits', ['your agents', 'what waits for you'], {}])
    const bad = await h.ask('POST', '', { name: 'Own page', reads, screens: [{ ...screens[0], frame: 'page.html' }] })
    assert.equal(bad.status, 400); assert.match(bad.body.error, /either "parts" or a "frame"/)
    const none = await h.ask('POST', '', { name: 'Nothing' })
    assert.equal(none.status, 400); assert.match(none.body.error, /adds no screen/)
  } finally { await h.close() }
})

test('a page an extension wrote itself: its files come along, are checked by their sha256, kept as data and gone with the extension', async () => {
  const page = Buffer.from('<!doctype html><h1>Tide table</h1><script src="tide.js"></script>'), js = Buffer.from('document.title = "tide"')
  const sum = (b: Buffer) => createHash('sha256').update(b).digest('hex'), b64 = (b: Buffer) => b.toString('base64')
  const frame = { files: { 'tide.html': sum(page), 'tide.js': sum(js) } }, pages = { 'tide.html': b64(page), 'tide.js': b64(js) }
  const screens = [{ id: 'tide', name: 'Tide table', place: 'menu', frame: 'tide.html' }]
  assert.deepEqual([framed(frame, pages).problems, framed(frame, pages).files.size], [[], 2])
  assert.match(framed(frame, { 'tide.html': b64(page) }).problems[0]!, /tide\.js did not come along/)
  assert.match(framed(frame, { ...pages, 'tide.js': b64(Buffer.from('fetch("/api/needs")')) }).problems[0]!, /sha256 differs/)
  assert.deepEqual(framed({ ...frame, rights: ['agents', 'work'] }, pages).problems, [])
  for (const rights of [['cards'], ['job'], ['agents', 'agents'], 'agents']) assert.match(framed({ ...frame, rights }, pages).problems[0]!, /can ask to see agents and work/)
  assert.match(framed({ files: { '../x.html': sum(page) } }, { '../x.html': b64(page) }).problems[0]!, /no file a page can have/)
  assert.match(framed({ files: { 'run.sh': sum(page) } }, { 'run.sh': b64(page) }).problems[0]!, /no file a page can have/)
  assert.match(framed({ files: { 'big.html': sum(Buffer.alloc(1_000_001)) } }, { 'big.html': b64(Buffer.alloc(1_000_001)) }).problems[0]!, /at most 1 MB/)
  const h = await home()
  try {
    const put = await h.ask('POST', '', { name: 'Tide', frame, pages, screens })
    assert.deepEqual([put.status, put.body.list[0].pages, put.body.list[0].screens[0].frame, put.body.list[0].screens[0].parts], [200, ['tide.html', 'tide.js'], 'tide.html', []])
    const id = put.body.added as string
    assert.equal(pageFile(h.dir, id, 'tide.js')?.toString(), 'document.title = "tide"')
    assert.deepEqual([pageFile(h.dir, id, '../app-looks.json'), pageFile(h.dir, id, 'other.html'), pageFile(h.dir, '0'.repeat(16), 'tide.html')], [null, null, null])
    // in the menu only, in place of nothing, and not a tab of an agent
    for (const more of [{ place: 'agent' }, { replaces: 'front' }]) { const r = await h.ask('POST', '', { name: 'Tide', frame, pages, screens: [{ ...screens[0], ...more }] }); assert.equal(r.status, 400); assert.match(r.body.error, /stands in the menu only/) }
    const lost = await h.ask('POST', '', { name: 'Tide', frame, pages, screens: [{ ...screens[0], frame: 'gone.html' }] })
    assert.equal(lost.status, 400); assert.match(lost.body.error, /one of the files of "frame"/)
    // what its page asks to see: nothing is allowed until the person says so, and the home writes it down
    assert.deepEqual([put.body.list[0].rights, put.body.list[0].allowed], [undefined, undefined])
    assert.equal((await h.ask('PUT', `/${id}/rights`, { allow: true })).status, 404)
    const asks = await h.ask('POST', '', { name: 'Tide that asks', frame: { ...frame, rights: ['agents'] }, pages, screens })
    const a = asks.body.added as string, of = (r: { body: Record<string, any> }) => r.body.list.find((x: any) => x.id === a)
    assert.deepEqual([of(asks).rights, of(asks).allowed], [['agents'], false])
    assert.equal((await h.ask('PUT', `/${a}/rights`, { allow: 'yes' })).status, 404)
    assert.equal(of(await h.ask('PUT', `/${a}/rights`, { allow: true })).allowed, true)
    assert.deepEqual(h.logged.at(-1), { do: 'look-rights', id: a, name: 'Tide that asks', rights: ['agents'], allow: true })
    assert.equal(of(await h.ask('PUT', `/${a}/rights`, { allow: false })).allowed, false)
    await h.ask('DELETE', `/${id}`)
    assert.equal(pageFile(h.dir, id, 'tide.html'), null); assert.equal(existsSync(join(h.dir, 'app-look-pages', id)), false)
  } finally { await h.close() }
})

test('screens an agent proposes: only the app\'s own lists, never a page it wrote itself or one in place of a page of the app', () => {
  const dir = mkdtempSync(join(tmpdir(), 'looks-')), o = { file: 'f1', from: 'Pip', keep: false, now: 7 }
  const file = (more: object) => Buffer.from(JSON.stringify({ format: 'evoflock-look', v: 1, name: 'Morning', reads: { team: { own: 'agents' } }, ...more }))
  const screen = { id: 'morning', name: 'Morning', place: 'menu', parts: [{ name: 'Who is up', read: 'team', show: 'list' }] }
  const seen = proposed(dir, CSS, file({ screens: [screen] }), o)
  assert.deepEqual([seen.problems, seen.kept, seen.reads, seen.screens![0]!.parts[0]!.own, readLooks(dir).list.length], [[], null, ['your agents'], 'agents', 0])
  assert.match(proposed(dir, CSS, file({ screens: [{ ...screen, replaces: 'front' }] }), o).problems[0]!, /none in place of a page/)
  assert.match(proposed(dir, CSS, file({ screens: [{ id: 'x', name: 'X', place: 'menu', frame: 'x.html' }] }), o).problems[0]!, /own lists and boards/)
  assert.match(proposed(dir, CSS, file({ screens: [{ ...screen, parts: [{ name: 'Far', read: 'far', show: 'list' }] }] }), o).problems[0]!, /says only "own"/)
  const kept = proposed(dir, CSS, file({ screens: [screen] }), { ...o, keep: true })
  assert.deepEqual([typeof kept.kept, readLooks(dir).list[0]!.screens![0]!.id, readLooks(dir).list[0]!.by, readLooks(dir).on], ['string', 'morning', { kind: 'agent', name: 'Pip' }, null])
})

test('an arrangement an agent proposes is checked like one from a file: what waits is never hidden', () => {
  const dir = mkdtempSync(join(tmpdir(), 'looks-')), o = { file: 'f2', from: 'Pip', keep: false, now: 7 }
  const file = (arrange: unknown) => Buffer.from(JSON.stringify({ format: 'evoflock-look', v: 1, name: 'Work first', arrange }))
  assert.deepEqual([proposed(dir, CSS, file({ menu: { order: ['work'] }, first: 'work' }), o).problems, proposed(dir, CSS, file({ menu: { order: ['work'] }, first: 'work' }), o).moves], [[], ['the menu', 'the first page']])
  assert.match(proposed(dir, CSS, file({ home: { hide: ['waits'] } }), o).problems[0]!, /always stands on Home/)
  assert.match(proposed(dir, CSS, file({ first: 'access' }), o).problems[0]!, /can open on one of/)
  const kept = proposed(dir, CSS, file({ menu: { order: ['work'] } }), { ...o, keep: true })
  assert.deepEqual([typeof kept.kept, readLooks(dir).list[0]!.arrange, readLooks(dir).list[0]!.look], ['string', { menu: { order: ['work'] } }, {}])
})

test('an extension from a repository that changes the app: its look, arrangement and screens of parts are kept switched off, its own pages never, and all of it goes with it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'looks-'))
  const e = JSON.parse(readFileSync(join(import.meta.dirname, '../../docs/examples/morning-round/evoflock-extension.json'), 'utf8'))
  const a = appOf({ ...e, look: PAPER }, base)
  assert.deepEqual(a.says, ['colours and corners of its own', 'another order of Home', 'the screen “Morning” in the menu, which shows what waits for you and your work'])
  assert.deepEqual(a.off, ['“Who is awake”: pages it wrote itself stay off. From a repository only screens made of the app’s own parts are taken.'])
  assert.deepEqual(a.screens!.map((x) => x.id), ['round'])
  // what the home would refuse from a file is left out with the reason, and the rest is kept
  const bad = appOf({ ...e, arrange: { home: { hide: ['waits'] } }, look: { dark: { t1: '#111111' } } }, base)
  assert.match(bad.off.join('\n'), /Its look stays off: .*\nIts arrangement stays off: .*always stands on Home/)
  assert.equal(bad.says.length, 1)
  assert.deepEqual(keepFrom(dir, base, { ...e, look: PAPER }, 'dana/morning-round', 5), { kept: true })
  let s = readLooks(dir)
  assert.deepEqual([s.on, s.list.length, s.list[0]!.by, s.list[0]!.extension, s.list[0]!.screens!.length, (s.list[0] as { pages?: unknown }).pages], [null, 1, { kind: 'repository', name: 'dana/morning-round' }, 'morning-round', 1, undefined])
  // a newer version is the same entry, and one that changes nothing of the app any more takes the changes away
  assert.deepEqual(keepFrom(dir, base, { ...e, name: 'Morning round 2' }, 'dana/morning-round', 6), { kept: true })
  s = readLooks(dir)
  assert.deepEqual([s.list.length, s.list[0]!.name, s.list[0]!.look], [1, 'Morning round 2', {}])
  assert.deepEqual(keepFrom(dir, base, { id: e.id, name: e.name }, 'dana/morning-round', 7), { kept: false })
  assert.equal(readLooks(dir).list.length, 0)
})

test('after an update of the app a kept look that no longer reads well, or a kept file of another shape, is off and says why, and can be removed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'looks-')), said: [number, any][] = []
  let css = CSS
  const make = () => lookPages({ dir, tokens: () => css, now: () => 5, json: (_r: unknown, s: number, b: unknown) => void said.push([s, b]), readBody: async (req: any) => req.body, log: () => {} } as any)
  let route = make()
  const call = async (method: string, path: string, body?: unknown) => { assert.equal(await route({ method, headers: {}, body } as any, {} as any, path), true); return said.at(-1)! }
  // a look that sets only the dark ground, with an arrangement: it reads well on the app's text of today
  const [, a] = await call('POST', '/api/looks', { name: 'Ink', look: { dark: { bg: '#101418', surface: '#161B21', raised: '#1E252D' } }, arrange: { menu: { order: ['work', 'front'], hide: ['guide'] }, first: 'work' } })
  const [, on] = await call('PUT', '/api/looks/on', { id: a.added })
  assert.deepEqual([on.on, on.list[0].unfit], [a.added, undefined], 'what was just checked fits')

  // the app is updated and its own dark text is another: on that ground nobody could read it
  css = CSS.replace(/(--t1:\s*)#[0-9A-Fa-f]{6}/g, '$1#15181D').replace(/(--t2:\s*)#[0-9A-Fa-f]{6}/g, '$1#1B2027').replace(/(--t3:\s*)#[0-9A-Fa-f]{6}/g, '$1#222831')
  route = make()
  const [, after] = await call('GET', '/api/looks')
  assert.equal(after.on, null, 'the app is not left with a look nobody can read')
  assert.deepEqual([after.list[0].id, after.list[0].name, after.list[0].look, after.list[0].arrange, after.list[0].facts], [a.added, 'Ink', {}, undefined, null])
  assert.match(after.list[0].unfit[0], /4\.5|read/i)
  assert.equal((await call('PUT', '/api/looks/on', { id: a.added }))[0], 409)
  // nothing was thrown away: with the colours it was made for it is on again
  css = CSS; route = make()
  assert.equal((await call('GET', '/api/looks'))[1].on, a.added)

  // a kept file that holds what this version cannot read: each is answered, off, and the rest of the list stands
  const good = readLooks(dir).list[0]!, other = { ...good, id: 'b'.repeat(16), name: 'Other' }
  for (const bad of [{ ...good, screens: { a: 1 } }, { ...good, screens: [{ id: 'x' }] }, { id: good.id, name: 'Ink' }, { ...good, look: null }, { ...good, arrange: { menu: 'all', first: 7 } }, { ...good, look: { dark: { bg: 'url(x)' } } }]) {
    writeFileSync(join(dir, 'app-looks.json'), JSON.stringify({ list: [bad, 'a word', null, other], on: good.id }))
    const [status, got] = await call('GET', '/api/looks')
    assert.equal(status, 200); assert.equal(got.on, null, JSON.stringify(bad))
    assert.deepEqual(got.list.map((x: any) => [x.id, !!x.unfit]), [[good.id, true], [other.id, false]], JSON.stringify(bad))
  }
  // and it can be removed
  assert.equal((await call('DELETE', `/api/looks/${good.id}`))[0], 200)
  assert.deepEqual((await call('GET', '/api/looks'))[1].list.map((x: any) => x.id), [other.id])
})
