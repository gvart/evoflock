// One observatory and two host agents on this machine's ports, everything real but the container runtime:
// pair, list, look at a remote creature's now, post to the board from it, unpair.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { boardFrom } from '../../engine/src/board.ts'
import { agentTls, forgetAgent, pairAgent, readAgent, startBoardProxy } from '../src/agent.ts'
import { Board } from '../src/board.ts'
import { remoteAuthor, startBoardServer } from '../src/board-server.ts'
import { creatureOfToken } from '../src/board-tokens.ts'
import { addCreature, pathsOf, type Roots } from '../src/creatures.ts'
import { Federation } from '../src/federation.ts'
import { answer as answerBody, readGrowth } from '../src/evolution.ts'
import { start } from '../src/evolve.ts'
import type { Result } from '../src/helper.ts'
import { EventLog } from '../src/log.ts'
import { localWeb } from '../src/local-web.ts'
import { nameReader } from '../src/names.ts'
import { Hosts } from '../src/pairing.ts'
import { boardServerCert } from '../src/tls.ts'
import { startWeb } from '../src/web.ts'
import { containerWorld } from './fixtures/container.ts'
import { createBrain, makeWorld, PASSWORD } from './fixtures/seed.ts'

const freePort = () => new Promise<number>((resolve) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as any).port; s.close(() => resolve(p)) }) })
const named = (path: string, name: string) => { const db = createBrain(path); db.prepare("INSERT INTO state (key, value) VALUES ('name', ?)").run(name); db.close() }

/** A host agent over `roots`: creature 1 bare, and whatever its registry holds. */
async function agentHost(roots: Roots, observatory: string, code: string, name: string, send: (c: any, creature?: number) => Promise<Result> = async () => ({ ok: true })) {
  const creatureData = join(roots.keeperData, '..', 'creature1')
  mkdirSync(creatureData, { recursive: true })
  createBrain(join(creatureData, 'brain.db')).close()
  const dir = join(roots.keeperData, 'agent')
  const port = await freePort()
  await pairAgent(dir, { observatory, code, url: `https://127.0.0.1:${port}`, name })
  const forgot: string[] = []
  const web = await startWeb({
    port, host: '127.0.0.1', passwordHash: '',
    ...localWeb({ keeperData: roots.keeperData, creatureData, socketPath: '/nonexistent', creatureUid: 1001, roots, send }),
    boardDb: undefined,
    mtls: { ...agentTls(dir)!, peer: () => readAgent(dir)?.clientFingerprint ?? null, forget: () => { forgetAgent(dir); forgot.push('forgot') } },
  })
  const board = await startBoardProxy({ dir, port: 0, host: '127.0.0.1', creatureOf: creatureOfToken(roots.keeperData), nameOf: nameReader(roots, creatureData) })
  return { dir, forgot, board, close: async () => { await web.close(); await board.close() } }
}

test('two hosts pair with one observatory; their creatures are listed and reached; one posts to the board; one host is removed', async () => {
  // the observatory, with its board for paired hosts
  let k = '', hosts!: Hosts, fed!: Federation
  const w = await makeWorld({ seed: false, web: (dir) => {
    k = dir
    hosts = new Hosts(dir, Date.now, { boardPort: 0 })
    fed = new Federation(hosts, Date.now)
    return { keeperData: dir, boardDb: join(dir, 'board', 'board.db'), federation: { hosts, fed } }
  } })
  writeFileSync(join(k, 'lives.json'), JSON.stringify([{ lifeId: 1, name: null, bornAt: 1, lifespanDays: null, diesAt: null, diedAt: null, mode: 'with', archivePath: null, lastWords: null }]))
  const board = new Board(join(k, 'board', 'board.db'), Date.now)
  const fedBoard = await startBoardServer({ board, port: 0, host: '127.0.0.1', creatureOf: () => null, nameOf: () => null, tls: boardServerCert(join(k, 'tls')), who: (req) => remoteAuthor(k, hosts, req) })
  ;(hosts as any).o.boardPort = fedBoard.port
  const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const call = async (method: string, p: string, body?: unknown) => {
    const r = await fetch(w.base + p, { method, headers: { cookie, origin: w.base, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: r.status, body: await r.json() as any }
  }
  const code = async () => (await call('POST', '/api/hosts/pair', {})).body.code as string

  // host A holds a creature in a container (the runtime faked), host B only its creature 1
  const ca = containerWorld()
  const e = addCreature(ca.roots.keeperData, Date.now())
  ca.host.prepare(e.id)
  named(join(pathsOf(ca.roots, e.id).data, 'brain.db'), 'Fjörd')
  const a = await agentHost(ca.roots, w.base, await code(), 'attic', async (c, id) => { if (c.do === 'body-take' || c.do === 'body-keep') answerBody(join(pathsOf(ca.roots, id!).keeper, 'backups'), c); return { ok: true } })
  const rootB = mkdtempSync(join(tmpdir(), 'hostb-'))
  const rb: Roots = { keeperData: join(rootB, 'keeper'), creaturesDir: join(rootB, 'creatures'), envDir: join(rootB, 'etc'), livesDir: join(rootB, 'lives') }
  mkdirSync(rb.keeperData, { recursive: true })
  const b = await agentHost(rb, w.base, await code(), 'shed')
  try {
    // list
    await fed.poll()
    const list = await call('GET', '/api/creatures')
    assert.deepEqual(list.body.creatures.map((c: any) => [c.id, c.host]), [[1, null], ['h1:1', 'h1'], [`h1:${e.id}`, 'h1'], ['h2:1', 'h2']])
    assert.deepEqual(list.body.hosts.map((h: any) => [h.id, h.name, h.status]), [['h1', 'attic', 'online'], ['h2', 'shed', 'online']])

    // what needs the person there, and doing something with creatures of more than one machine at once
    const c2 = pathsOf(ca.roots, e.id)
    mkdirSync(c2.keeper, { recursive: true })
    writeFileSync(join(c2.keeper, 'lives.json'), JSON.stringify([{ lifeId: 1, name: 'Fjörd', bornAt: 1, lifespanDays: null, diesAt: null, diedAt: null, mode: 'with', archivePath: null, lastWords: null }]))
    const failing = new EventLog(join(c2.keeper, 'events.db'))
    failing.append({ at: Date.now(), wakeId: 1, source: 'creature', type: 'wake-end', payload: { status: 'error' } })
    failing.close()
    await fed.poll()
    const needs = await call('GET', '/api/needs')
    const row = needs.body.creatures.find((c: any) => c.id === `h1:${e.id}`)
    assert.deepEqual([row.name, row.host, row.reasons.map((x: any) => x.kind)], ['Fjörd', 'h1', ['failed']])
    assert.deepEqual(needs.body.unseen, [])
    assert.deepEqual([needs.body.count, needs.body.yes], [needs.body.creatures.length, 0])

    // a change of its body that waits there is answered here
    const backups = join(c2.keeper, 'backups'), look = { body: start().body, stage: 0, ready: 0 }
    mkdirSync(backups, { recursive: true })
    writeFileSync(join(backups, 'evolution.json'), JSON.stringify({ until: 5, counted: 1, st: start(), life: null, pace: 1, typical: {}, known: [], nights: [], changes: [],
      last: { what: 'sign', to: 'maker', why: 'clear', at: 5, night: 1, was: look, then: { ...look, body: { ...look.body, sign: 'maker' } }, taken: null } }))
    await fed.poll()
    const asks = async () => { const { body } = await call('GET', '/api/needs'); return [body.yes, body.creatures.find((c: any) => c.id === `h1:${e.id}`)?.reasons.flatMap((x: any) => x.waits ?? [])] }
    const [yes, [body]] = await asks() as any
    assert.deepEqual([yes, body.id, body.from, body.what, body.answer, body.see], [1, `h1:b${e.id}-5`, 'body', 'sign', 'yes', `/api/c/h1:${e.id}/evolution`])
    assert.equal((await call('POST', `/api/needs/h9:b${e.id}-5`, { yes: true })).status, 404)
    assert.equal((await call('POST', `/api/needs/${body.id}`, { yes: 'x' })).status, 400)
    const took = await call('POST', `/api/needs/${body.id}`, { yes: true })
    assert.deepEqual([took.status, took.body.needs.yes, readGrowth(backups)!.st.body.sign], [200, 0, 'maker'], JSON.stringify(took.body))
    const many = await call('POST', '/api/many', { steps: [{ creature: 1, do: 'pause' }, { creature: `h1:${e.id}`, do: 'pause' }, { creature: 'h9:1', do: 'pause' }] })
    assert.deepEqual(many.body.results, [{ creature: 1, ok: true }, { creature: `h1:${e.id}`, ok: true }, { creature: 'h9:1', ok: false, error: 'no such host' }])
    assert.deepEqual(many.body.undo, [{ creature: 1, do: 'resume' }, { creature: `h1:${e.id}`, do: 'resume' }])

    // who is good at something, there too; and until when a word reaches it, as its host says
    const mind = new DatabaseSync(join(c2.data, 'brain.db'))
    mind.exec("INSERT INTO nodes (kind, text, created_at, strength) VALUES ('skill', 'I read contracts closely', 1, 0.9)")
    mind.close()
    const good = await call('GET', '/api/skills?q=contract')
    assert.equal(good.status, 200, JSON.stringify(good.body))
    assert.deepEqual([good.body.found, good.body.unread.length], [[{ id: `h1:${e.id}`, name: 'Fjörd', why: [{ kind: 'knows', text: 'On its mind: “I read contracts closely”.' }], job: false }], 0], JSON.stringify(good.body))
    await fed.poll()
    const { reach } = (await call('GET', '/api/creatures')).body.creatures.find((c: any) => c.id === `h1:${e.id}`)
    assert.deepEqual([reach.now, reach.why, reach.times.length], [true, null, 1])

    // proxy now
    const now = await call('GET', `/api/c/h1:${e.id}/now`)
    assert.equal(now.status, 200)
    assert.ok('creature' in now.body && 'wake' in now.body, 'its now, as its host shows it')

    // its canvas: the copies its host keeps, a picture larger than a command may be, and its files under this one's headers
    const kept = pathsOf(ca.roots, e.id).keeper
    mkdirSync(join(kept, 'canvas', '5'), { recursive: true })
    writeFileSync(join(kept, 'canvas', '5', 'index.html'), '<h1>from the attic</h1>')
    writeFileSync(join(kept, 'canvas', '5.png'), Buffer.alloc(3_000_000, 1))
    writeFileSync(join(kept, 'canvas', 'index.json'), JSON.stringify({ sig: '', versions: [{ id: '5', at: 5, size: 1, files: 1, picture: true }] }))
    assert.deepEqual((await call('GET', `/api/c/h1:${e.id}/canvas`)).body.versions.map((v: any) => v.id), ['5'])
    const picture = await fetch(`${w.base}/api/c/h1:${e.id}/canvas/picture?version=5`, { headers: { cookie } })
    assert.deepEqual([picture.status, picture.headers.get('content-type'), (await picture.arrayBuffer()).byteLength], [200, 'image/png', 3_000_000])
    const run = await call('POST', `/api/c/h1:${e.id}/canvas/live?version=5`)
    const page = await fetch(w.base + run.body.url)
    assert.equal(await page.text(), '<h1>from the attic</h1>')
    assert.match(page.headers.get('content-security-policy')!, /connect-src 'none'.*sandbox allow-scripts$/)

    // the remote creature posts with the token its host gave it, through its host
    const token = /^BOARD_TOKEN=(\S+)$/m.exec(readFileSync(pathsOf(ca.roots, e.id).envFile, 'utf8'))![1]!
    const client = boardFrom({ BOARD_URL: `http://127.0.0.1:${a.board.port}`, BOARD_TOKEN: token })!
    const t = await client.start('From the attic', 'Is anyone else up here?') as any
    const seen = await call('GET', `/api/board/threads/${t.threadId}`)
    assert.deepEqual(seen.body.posts.map((p: any) => [p.author.creatureId, p.author.name, p.text]), [[`h1:${e.id}`, 'Fjörd', 'Is anyone else up here?']])
    assert.deepEqual((await client.read(t.threadId) as any).posts.map((p: any) => [p.author, p.yours]), [[board.maskOfPost(seen.body.posts[0].id), true]])

    // unpair host A
    assert.equal((await call('DELETE', '/api/hosts/h1')).status, 200)
    assert.deepEqual(a.forgot, ['forgot'])
    assert.equal(readAgent(a.dir), null)
    assert.deepEqual((await call('GET', '/api/creatures')).body.creatures.map((c: any) => c.id), [1, 'h2:1'])
    assert.equal((await call('GET', `/api/c/h1:${e.id}/now`)).status, 404)
    await assert.rejects(client.threads(), 'its board is gone with the pairing')
    assert.equal((await call('GET', '/api/c/h2:1/now')).status, 200, 'the other host is untouched')
  } finally { await a.close(); await b.close(); await fedBoard.close(); await w.close() }
})
