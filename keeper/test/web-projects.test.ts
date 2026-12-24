import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makeWorld, PASSWORD, T0 } from './fixtures/seed.ts'
import { handle, type Command, type HelperEnv } from '../src/helper.ts'

const MIN = 60_000
async function world(o: { many?: number } = {}) {
  const sizes: number[] = []
  const h = join(mkdtempSync(join(tmpdir(), 'wp-')), 'creature')
  const f = (p: string, data: string | Buffer = 'x') => { mkdirSync(join(h, p, '..'), { recursive: true }); writeFileSync(join(h, p), data) }
  f('home/poems/README.md', '# Night Poems\n')
  f('home/poems/one.txt', 'one')
  f('home/poems/page.html', '<script>alert(1)</script>')
  f('home/poems/pic.png', Buffer.from('89504e470d0a1a0a', 'hex'))
  f('home/poems/data.bin', Buffer.from([0, 1, 2, 255]))
  f('home/poems/.env', 'SECRET=1')
  f('face/index.html', '<p>me</p>')
  f('home/gone-soon/a.txt')
  symlinkSync('/etc', join(h, 'home/poems/etc'))
  for (let i = 0; i < (o.many ?? 0); i++) f(`home/${'p'.repeat(200)}${i}/a.txt`)
  const env = { dataDir: h, backupDir: h, creatureHome: h, clock: () => 0, service() {}, isEnabled: () => false, owner: { uid: process.getuid!(), gid: process.getgid!() } } as HelperEnv
  const w = await makeWorld({ web: () => ({ send: async (c) => { sizes.push(JSON.stringify(c).length); return handle(c as Command, env) } }) })
  // wake 1 (seeded) writes poems; the file sensor sees face change in wake 2's time
  const tool = (at: number, wake: number, name: string, input: unknown) => w.log.append({ at, wakeId: wake, source: 'creature', type: 'model-tool_call', payload: { name, input } })
  tool(T0 - 170 * MIN, 1, 'Write', { file_path: '/home/creature/home/poems/README.md', content: 'x' })
  tool(T0 - 160 * MIN, 1, 'Edit', { file_path: 'poems/one.txt' })
  tool(T0 - 160 * MIN, 1, 'Read', { file_path: '/home/creature/home/readonly/x.txt' })
  tool(T0 - 150 * MIN, 1, 'Write', { file_path: '/home/creature/home/.cache/x' })
  tool(T0 - 150 * MIN, 1, 'Write', { file_path: '/home/creature/home/gone/x' })
  w.log.append({ at: T0 - 100 * MIN, wakeId: null, source: 'host', type: 'host-file', payload: { root: 'home', changes: [{ path: 'face/index.html', change: 'changed' }, { path: 'home/poems/one.txt', change: 'removed' }, { path: '.ssh/id', change: 'added' }], more: 0, capped: [], blind: [] } })
  const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const get = (p: string) => fetch(w.base + p, { headers: { cookie } })
  for (let i = 0; i < (o.many ?? 0); i++) tool(T0 - 120 * MIN, 1, 'Write', { file_path: `/home/creature/home/${'p'.repeat(200)}${i}/a.txt` })
  return { w, get, sizes, cookie, f }
}

test('projects come from what it wrote, newest first, titled from a README, with their wakes and file counts', async () => {
  const { w, get } = await world()
  try {
    const { projects } = await (await get('/api/projects')).json() as any
    // nothing tells of the last but the folder itself
    assert.deepEqual(projects.map((p: any) => [p.id, p.title, p.files]).sort(), [['face', 'face', 1], ['home/gone-soon', 'gone-soon', 1], ['home/poems', 'Night Poems', 5]])
    const known = projects.filter((p: any) => p.id !== 'home/gone-soon'), poems = known[1]
    assert.equal(known[0].id, 'face')
    assert.deepEqual([poems.firstAt, poems.lastAt, poems.wakes.map((x: any) => x.id)], [T0 - 170 * MIN, T0 - 160 * MIN, [1]])
    assert.equal(typeof poems.wakes[0].startedAt, 'number')
  } finally { await w.close() }
})

test('the log is read once: what is written after the first look still counts at the next', async () => {
  const { w, get } = await world()
  try {
    await get('/api/projects')
    w.log.append({ at: T0 - 90 * MIN, wakeId: 2, source: 'creature', type: 'model-tool_call', payload: { name: 'Edit', input: { file_path: '/home/creature/home/poems/one.txt' } } })
    const { projects } = await (await get('/api/projects')).json() as any
    const poems = projects.find((p: any) => p.id === 'home/poems')
    assert.deepEqual([poems.firstAt, poems.lastAt, poems.wakes.map((x: any) => x.id)], [T0 - 170 * MIN, T0 - 90 * MIN, [1, 2]])
    assert.deepEqual((await (await get('/api/projects')).json() as any).projects, projects)
  } finally { await w.close() }
})

test('a project tree and its files: text as plain text, images inline, anything else a download; nothing out of bounds', async () => {
  const { w, get } = await world()
  try {
    const t = await (await get('/api/projects/tree?project=home/poems')).json() as any
    assert.deepEqual(t.entries.map((e: any) => e.path), ['README.md', 'data.bin', 'one.txt', 'page.html', 'pic.png'])
    const file = async (p: string) => { const r = await get(`/api/projects/file?project=home/poems&path=${encodeURIComponent(p)}`); return { status: r.status, type: r.headers.get('content-type'), disp: r.headers.get('content-disposition'), csp: r.headers.get('content-security-policy'), body: Buffer.from(await r.arrayBuffer()) } }
    const one = await file('one.txt')
    assert.deepEqual([one.status, one.type, one.body.toString()], [200, 'text/plain; charset=utf-8', 'one'])
    const page = await file('page.html')
    assert.equal(page.type, 'text/plain; charset=utf-8', 'html is never served as html')
    assert.match(page.csp!, /sandbox/)
    const pic = await file('pic.png')
    assert.deepEqual([pic.type, pic.disp!.startsWith('inline')], ['image/png', true])
    const bin = await file('data.bin')
    assert.deepEqual([bin.type, bin.disp!.startsWith('attachment')], ['application/octet-stream', true])
    assert.equal((await file('.env')).status, 404)
    assert.equal((await file('etc/passwd')).status, 404)
    assert.equal((await file('../../../etc/passwd')).status, 400)
    assert.equal((await file('/etc/passwd')).status, 400)
    assert.equal((await file('nothere.txt')).status, 404)
    assert.equal((await get('/api/projects/file?project=home/poems&path=..%2F..%2Fx')).status, 400)
    assert.equal((await get('/api/projects/file?project=..&path=etc/passwd')).status, 404)
    assert.equal((await get('/api/projects/file?project=%2Fetc&path=passwd')).status, 404)
    assert.equal((await get('/api/projects/tree?project=home/..')).status, 404)
    assert.equal((await get('/api/projects/tree?project=home/nothere')).status, 404)
    assert.equal((await fetch(w.base + '/api/projects')).status, 401)
  } finally { await w.close() }
})

test('many projects are asked of the helper in parts it accepts', async () => {
  const { w, get, sizes } = await world({ many: 300 })
  try {
    const { projects } = await (await get('/api/projects')).json() as any
    assert.equal(projects.length, 303)
    assert.ok(projects.every((p: any) => p.files !== null))
    assert.ok(sizes.length > 1 && sizes.every((n) => n < 16 * 1024), String(sizes))
  } finally { await w.close() }
})

test('one part of a file is sent when only that is asked for', async () => {
  const { w, cookie } = await world()
  try {
    const part = async (range: string) => { const r = await fetch(`${w.base}/api/projects/file?project=home/poems&path=README.md`, { headers: { cookie, range } }); return [r.status, r.headers.get('content-range'), await r.text()] }
    const all = '# Night Poems\n', n = all.length
    assert.deepEqual(await part('bytes=2-6'), [206, `bytes 2-6/${n}`, 'Night'])
    assert.deepEqual(await part('bytes=8-'), [206, `bytes 8-${n - 1}/${n}`, 'Poems\n'])
    assert.deepEqual(await part('bytes=-6'), [206, `bytes 8-${n - 1}/${n}`, 'Poems\n'])
    assert.deepEqual(await part('bytes=0-999'), [206, `bytes 0-${n - 1}/${n}`, all])
    assert.deepEqual(await part('bytes=99-'), [416, `bytes */${n}`, ''])
    for (const odd of ['bytes=0-1,3-4', 'lines=1-2', 'bytes=-', 'bytes=6-2']) assert.deepEqual(await part(odd), [200, null, all], odd)
  } finally { await w.close() }
})

test('a page in one of its folders is shown as it looks, closed in as a canvas is, and nothing outside that folder', async () => {
  const { w, cookie, f } = await world()
  try {
    f('home/poems/sub/a page.html', '<link rel=stylesheet href="../s.css">'); f('home/poems/s.css', 'b{}')
    const ask = async (q: string, headers: Record<string, string> = { cookie, origin: w.base }) => { const r = await fetch(`${w.base}/api/projects/live?${q}`, { method: 'POST', headers }); return { status: r.status, v: await r.json() as any } }
    assert.equal((await ask('project=home/poems&path=page.html', { origin: w.base })).status, 401)
    assert.equal((await ask('project=home/poems&path=page.html', { cookie })).status, 403)
    for (const q of ['project=home/poems', 'project=home/poems&path=one.txt', 'project=home/poems&path=../../face/index.html', 'project=home/poems&path=none.html', 'project=../x&path=index.html', 'path=index.html']) assert.equal((await ask(q)).status, 404, q)
    const { v } = await ask('project=home/poems&path=sub/a%20page.html')
    assert.match(v.url, /^\/canvas\/[0-9a-f]{32}\/1\/sub\/a%20page\.html$/)
    const page = await fetch(w.base + v.url, { headers: { 'sec-fetch-dest': 'iframe' } }), base = v.url.replace('sub/a%20page.html', '')
    assert.deepEqual([page.status, page.headers.get('content-type')], [200, 'text/html; charset=utf-8'])
    assert.match(page.headers.get('content-security-policy')!, /default-src 'none'.*connect-src 'none'.*sandbox allow-scripts$/)
    assert.equal(await (await fetch(`${w.base}${base}s.css`)).text(), 'b{}')
    assert.equal((await fetch(w.base + v.url, { headers: { 'sec-fetch-dest': 'document' } })).status, 404)
    for (const p of ['.env', 'etc/passwd', '..%2f..%2fface/index.html', 'none.html']) assert.equal((await fetch(w.base + base + p)).status, 404, p)
    // a folder that has a page to begin with
    assert.equal((await ask('project=face')).status, 200)
  } finally { await w.close() }
})
