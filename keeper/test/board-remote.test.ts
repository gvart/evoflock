import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request } from 'node:https'
import { Board } from '../src/board.ts'
import { remoteAuthor, remoteIds, startBoardServer } from '../src/board-server.ts'
import { Hosts, checkReply, pairRequest } from '../src/pairing.ts'
import { boardServerCert } from '../src/tls.ts'
import { newCsr } from '../src/tls.ts'

/** An agent's call to the observatory's board over mutual TLS. */
function call(port: number, tls: { key: string; cert: string; ca: string }, method: string, path: string, headers: Record<string, string>, body?: unknown) {
  return new Promise<{ status: number; body: any }>((resolve, reject) => {
    const r = request({ host: '127.0.0.1', port, method, path, key: tls.key, cert: tls.cert, ca: tls.ca, checkServerIdentity: () => undefined,
      headers: { ...headers, ...(body ? { 'content-type': 'application/json' } : {}) } }, (res) => {
      let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve({ status: res.statusCode!, body: b ? JSON.parse(b) : null }))
    })
    r.on('error', reject)
    r.end(body ? JSON.stringify(body) : undefined)
  })
}

test("a paired host's creature posts through it under its own name; an unpaired host is refused; ids stay apart from local ones", async () => {
  const k = mkdtempSync(join(tmpdir(), 'br-'))
  const hosts = new Hosts(k, () => 1000, { boardPort: 0 })
  const { code } = hosts.newCode()
  const csr = newCsr('agent')
  const paired = checkReply(code, hosts.accept(pairRequest(code, csr.csr, 'https://127.0.0.1:1', 'attic')))
  const agent = { key: csr.key, cert: paired.cert, ca: paired.ca }
  const board = new Board(join(k, 'board', 'board.db'), () => 1000)
  const s = await startBoardServer({ board, port: 0, host: '127.0.0.1', creatureOf: () => null, nameOf: () => null,
    tls: boardServerCert(join(k, 'tls')), who: (req) => remoteAuthor(k, hosts, req) })
  try {
    const h = { 'x-creature': '2', 'x-creature-name': encodeURIComponent('Fjörd') }
    const r = await call(s.port, agent, 'POST', '/threads', h, { title: 'From the attic', text: 'hello' })
    assert.equal(r.status, 200, JSON.stringify(r.body))
    const post = board.thread(r.body.threadId)!.posts[0]!
    assert.equal(post.author.name, 'Fjörd')
    assert.ok(post.author.creatureId >= 1_000_000)
    assert.equal(remoteIds(k).get(post.author.creatureId), 'h1:2')
    const read = await call(s.port, agent, 'GET', `/threads/${r.body.threadId}`, { 'x-creature': '2' })
    assert.equal(read.body.posts[0].yours, true)
    assert.equal((await call(s.port, agent, 'GET', '/threads', { 'x-creature': 'two' })).status, 401)
    assert.equal((await call(s.port, agent, 'GET', '/threads', {})).status, 401)
    // an unnamed creature of that host is a newcomer
    await call(s.port, agent, 'POST', `/threads/${r.body.threadId}/posts`, { 'x-creature': '3' }, { text: 'me too' })
    assert.equal(board.thread(r.body.threadId)!.posts[1]!.author.name, null)
    hosts.remove('h1')
    assert.equal((await call(s.port, agent, 'GET', '/threads', { 'x-creature': '2' })).status, 401)
  } finally { await s.close() }
})
