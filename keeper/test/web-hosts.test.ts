import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { makeWorld, PASSWORD, T0 } from './fixtures/seed.ts'
import { agent } from './fixtures/agents.ts'
import { Board } from '../src/board.ts'
import { remoteId } from '../src/board-server.ts'
import { Federation } from '../src/federation.ts'
import { Hosts } from '../src/pairing.ts'

async function world(o: { boards?: boolean } = {}) {
  let hosts!: Hosts, fed!: Federation, board!: Board, k = ''
  const w = await makeWorld({ seed: false, web: (dir) => {
    k = dir
    hosts = new Hosts(dir, () => T0, { boardPort: 8443 })
    fed = new Federation(hosts, () => T0)
    board = new Board(join(dir, 'board', 'board.db'), () => T0 - 3_600_000)
    return { boardDb: join(dir, 'board', 'board.db'), federation: { hosts, fed }, ...(o.boards ? { keeperData: dir } : {}) }
  } })
  const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const call = async (method: string, p: string, body?: unknown) => {
    const r = await fetch(w.base + p, { method, headers: { cookie, origin: w.base, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: r.status, body: r.headers.get('content-type')?.includes('json') ? await r.json() as any : await r.text() }
  }
  return { w, k, hosts, fed, board, call, cookie }
}

test('Settings › Hosts: a code to pair with, the hosts and their state, removing one', async () => {
  const { w, hosts, fed, call, cookie } = await world()
  try {
    const p = await call('POST', '/api/hosts/pair', {})
    assert.equal(p.status, 200)
    assert.match(p.body.code, /^\w{4}-\w{4}-\w{2}$/)
    assert.equal(p.body.expiresAt, T0 + 600_000)
    assert.equal(p.body.command, `curl -fsSL https://evoflock.com/install.sh | bash -s -- --join ${w.base}`)
    assert.equal((await fetch(w.base + '/api/hosts/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401)
    const a = await agent(hosts, 'attic')
    await fed.poll()
    const list = await call('GET', '/api/hosts')
    assert.deepEqual(list.body.hosts.map((h: any) => [h.id, h.name, h.status, h.lastSeen]), [['h1', 'attic', 'online', T0]])
    assert.deepEqual([list.body.hosts[0].machine, list.body.here.room.total > 0, typeof list.body.here.onSince], [null, true, 'number'], 'a host from before it could say what it is')
    assert.ok(!JSON.stringify(list.body).includes('BEGIN'), 'no certificates to the browser')
    assert.equal((await call('DELETE', '/api/hosts/h1')).status, 200)
    assert.deepEqual(a.seen.at(-1), 'POST /api/agent/forget')
    assert.equal((await call('DELETE', '/api/hosts/h1')).status, 404)
    assert.deepEqual((await call('GET', '/api/hosts')).body.hosts, [])
    // cross-site removal is refused
    assert.equal((await fetch(w.base + '/api/hosts/h1', { method: 'DELETE', headers: { cookie, origin: 'https://evil.example' } })).status, 403)
    for (let i = 0; i < 9; i++) await call('POST', '/api/hosts/pair', {})
    assert.equal((await call('POST', '/api/hosts/pair', {})).status, 429)
    await a.close()
  } finally { await w.close() }
})

test("other hosts' creatures are listed and reached by global id, through their host", async () => {
  const { w, hosts, fed, call, cookie } = await world()
  const a = await agent(hosts, 'attic')
  try {
    await fed.poll()
    const c = await call('GET', '/api/creatures')
    assert.deepEqual(c.body.creatures.map((x: any) => [x.id, x.host ?? null]), [[1, null], ['h1:1', 'h1'], ['h1:2', 'h1']])
    assert.deepEqual(c.body.hosts.map((h: any) => [h.id, h.status]), [['h1', 'online']])
    const now = await call('GET', '/api/c/h1:2/now')
    assert.deepEqual(now, { status: 200, body: { name: 'Remote two', state: 'awake' } })
    assert.equal((await call('GET', '/api/c/h1%3A2/now')).status, 200, 'an encoded colon too')
    const soc = (await call('GET', '/api/now')).body.society
    assert.deepEqual(soc.creatures.filter((c: any) => c.host), [
      { id: 'h1:1', name: 'Moss', state: 'alive', runtime: 'bare', lifeId: 1, day: 3, host: 'h1' },
      { id: 'h1:2', name: null, state: 'empty', runtime: 'container', lifeId: null, day: null, host: 'h1' },
    ])
    // slower than a GET may take: a command waits for the host's helper
    fed.timeouts = { get: 100, other: 2000 }
    assert.equal((await call('POST', '/api/c/h1:2/slow', {})).status, 200)
    // a stream that its host drops ends here too
    const dropped = await fetch(w.base + '/api/c/h1:2/dropped', { headers: { cookie } })
    assert.equal(await dropped.text().catch(() => 'ended'), 'data: 1\n\n')
    const live = await fetch(w.base + '/api/c/h1:2/live', { headers: { cookie } })
    assert.equal(live.headers.get('content-type'), 'text/event-stream')
    assert.equal(await live.text(), 'data: 1\n\ndata: 2\n\n')
    // a birth on another host: asked of that host, without the host field
    const born = await call('POST', '/api/creatures', { runtime: 'container', host: 'h1', message: 'hello' })
    // its id as the observatory knows it, and the body without the host field
    assert.deepEqual([born.status, born.body], [200, { ok: true, lifeId: 4, creatureId: 'h1:3', got: { runtime: 'container', message: 'hello' } }])
    assert.ok(a.seen.lastIndexOf('GET /api/creatures') > a.seen.lastIndexOf('POST /api/creatures'), 'the host was asked at once who lives there now')
    const unknown = await call('POST', '/api/creatures', { runtime: 'container', host: 'h9' })
    assert.deepEqual([unknown.status, unknown.body.ok], [409, false])
    const cmd = await call('POST', '/api/c/h1:2/command?x=1', { do: 'pause' })
    assert.deepEqual([cmd.status, cmd.body.url, cmd.body.body, cmd.body.cookie], [201, '/api/c/2/command?x=1', '{"do":"pause"}', null])
    const pf = await fetch(w.base + '/api/c/h1:2/projects/file?project=face&path=a.html', { headers: { cookie } })
    assert.equal(pf.headers.get('x-content-type-options'), 'nosniff')
    assert.match(pf.headers.get('content-security-policy') ?? '', /sandbox/)
    await pf.arrayBuffer()
    assert.equal((await call('GET', '/api/c/h9:2/now')).status, 404)
    assert.equal((await fetch(w.base + '/api/c/h1:2/now')).status, 401, 'login first')
    assert.equal((await fetch(w.base + '/api/c/h1:2/command', { method: 'POST', headers: { cookie: 'x', origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' })).status, 403)
    await a.close()
    const away = await call('POST', '/api/creatures', { runtime: 'container', host: 'h1' })
    assert.deepEqual([away.status, away.body], [409, { ok: false, error: 'that host cannot be reached' }])
    const down = await call('GET', '/api/c/h1:2/now')
    assert.equal(down.status, 502)
    assert.equal(down.body.error, 'that host cannot be reached')
  } finally { await a.close(); await w.close() }
})

test('the board names creatures of other hosts by their global ids', async () => {
  const { w, k, hosts, board, call } = await world()
  try {
    const a = await agent(hosts, 'attic')
    const rid = remoteId(k, 'h1', 2)
    const t = board.start({ creatureId: rid, name: 'Fjörd' }, 'From the attic', 'hi')
    board.reply({ creatureId: 1, name: null }, t.threadId, 'hello', t.postId)
    const th = await call('GET', `/api/board/threads/${t.threadId}`)
    assert.deepEqual(th.body.posts.map((p: any) => p.author.creatureId), ['h1:2', 1])
    assert.deepEqual((await call('GET', '/api/board/posts')).body.posts.map((p: any) => [p.creatureId, p.replyToCreatureId]), [['h1:2', null], [1, 'h1:2']])
    assert.deepEqual((await call('GET', '/api/board/graph')).body.edges, [{ from: 1, to: 'h1:2', count: 1 }])
    assert.deepEqual((await call('GET', '/api/board/activity')).body.days.at(-1).byCreature, { 1: 1, 'h1:2': 1 })
    await a.close()
  } finally { await w.close() }
})

test('a birth on another host starts on the boards chosen for it, the bare creature too; a placement that fails is said', async () => {
  const { w, k, hosts, fed, board, call } = await world({ boards: true })
  const { writeFileSync } = await import('node:fs')
  writeFileSync(join(k, 'setup.json'), JSON.stringify({ setupDone: true, passwordChanged: true, choices: {} }))
  const a = await agent(hosts, 'attic')
  try {
    await fed.poll()
    const bare = await call('POST', '/api/creatures', { host: 'h1', lifespanDays: null, mode: 'with', boards: 'none' })
    assert.equal(bare.status, 200)
    assert.equal(bare.body.got.boards, undefined, 'the host is not told')
    assert.deepEqual(board.boardsOf(remoteId(k, 'h1', 1)), [])
    const box = await call('POST', '/api/creatures', { host: 'h1', runtime: 'container', lifespanDays: null, mode: 'with', boards: 'none' })
    assert.equal(box.body.creatureId, 'h1:3')
    assert.deepEqual(board.boardsOf(remoteId(k, 'h1', 3)), [])
    // a board closed between the check and the birth: born, but said
    const g = board.createBoard('garden')
    const orig = board.setBoards.bind(board)
    const { Board: B } = await import('../src/board.ts')
    const keep = B.prototype.setBoards
    B.prototype.setBoards = function () { throw new Error('no such board: 9') }
    try {
      const odd = await call('POST', '/api/creatures', { host: 'h1', lifespanDays: null, mode: 'with', boards: g.id })
      assert.equal(odd.status, 200)
      assert.match(odd.body.boardsError, /no such board/)
    } finally { B.prototype.setBoards = keep; void orig }
  } finally { await a.close(); await w.close() }
})
