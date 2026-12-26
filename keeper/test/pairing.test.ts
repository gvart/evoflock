import { test } from 'node:test'
import assert from 'node:assert/strict'
import { X509Certificate } from 'node:crypto'
import { mkdtempSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hosts, pairRequest, checkReply } from '../src/pairing.ts'
import { boardServerCert, fingerprint, newCsr } from '../src/tls.ts'

function world() {
  const k = mkdtempSync(join(tmpdir(), 'pair-'))
  const now = { t: 1_000_000 }
  return { k, now, hosts: new Hosts(k, () => now.t, { boardPort: 8443 }) }
}

test('a code pairs one host once: each side proves it holds the code without sending it, and pins the other', () => {
  const { k, hosts } = world()
  const { code, expiresAt } = hosts.newCode()
  assert.match(code, /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{2}$/)
  assert.equal(expiresAt, 1_000_000 + 10 * 60_000)
  const agent = newCsr('agent')
  const body = pairRequest(code, agent.csr, 'https://10.0.0.5:8444', 'attic pi')
  assert.ok(!JSON.stringify(body).includes(code) && !JSON.stringify(body).includes(code.replace(/-/g, '')))
  const reply = hosts.accept(body)
  const got = checkReply(code.toLowerCase(), reply)
  assert.equal(got.hostId, 'h1')
  assert.ok(new X509Certificate(got.cert).checkIssued(new X509Certificate(got.ca)))
  assert.equal(got.boardPort, 8443)
  assert.equal(got.boardFingerprint, fingerprint(boardServerCert(join(k, 'tls')).cert))
  assert.equal(got.clientFingerprint, fingerprint(hosts.client().cert))
  const list = hosts.list()
  assert.deepEqual(list.map((h) => [h.id, h.name, h.url, h.fingerprint]), [['h1', 'attic pi', 'https://10.0.0.5:8444', fingerprint(got.cert)]])
  assert.equal(hosts.byFingerprint(fingerprint(got.cert))?.id, 'h1')
  assert.throws(() => hosts.accept(body), /code/, 'once only')
  assert.equal(statSync(join(k, 'hosts.json')).mode & 0o777, 0o640)
  assert.ok(!readFileSync(join(k, 'hosts.json'), 'utf8').includes('PRIVATE'))
})

test('a wrong code, a changed request, an old code, or a reply not from the code holder are all refused', () => {
  const { hosts, now } = world()
  const { code } = hosts.newCode()
  const agent = newCsr('agent')
  assert.throws(() => hosts.accept(pairRequest('AAAA-AAAA-AA', agent.csr, 'https://x:1', 'n')), /code/)
  const body = pairRequest(code, agent.csr, 'https://x:1', 'n')
  assert.throws(() => hosts.accept({ ...body, url: 'https://evil:1' }), /code/)
  assert.throws(() => hosts.accept({ ...body, url: 'http://x:1', mac: pairRequest(code, agent.csr, 'http://x:1', 'n').mac }), /https/)
  const reply = hosts.accept(body)
  assert.throws(() => checkReply('BBBB-BBBB-BB', reply), /not from/)
  assert.throws(() => checkReply(code, { ...reply, ca: reply.cert }), /not from/)
  const late = hosts.newCode()
  now.t += 10 * 60_000 + 1
  assert.throws(() => hosts.accept(pairRequest(late.code, newCsr('a').csr, 'https://y:1', 'n')), /code/)
})

test('a host removed is forgotten: its pin, and its id is never given again', () => {
  const { hosts } = world()
  const pair = () => { const { code } = hosts.newCode(); return checkReply(code, hosts.accept(pairRequest(code, newCsr('a').csr, 'https://x:1', 'n'))) }
  const a = pair()
  assert.equal(hosts.remove('h1'), true)
  assert.equal(hosts.remove('h1'), false)
  assert.equal(hosts.byFingerprint(fingerprint(a.cert)), null)
  assert.equal(pair().hostId, 'h2')
})

test('the same computer paired again, as after it was installed anew, stays who it was; another one at its address does not become it', () => {
  const { hosts } = world()
  const pair = (name: string) => { const { code } = hosts.newCode(); return checkReply(code, hosts.accept(pairRequest(code, newCsr('a').csr, 'https://x:1', name))) }
  const a = pair('attic'), b = pair('attic'), c = pair('cellar')
  assert.deepEqual([a.hostId, b.hostId, c.hostId], ['h1', 'h1', 'h2'])
  assert.equal(hosts.byFingerprint(fingerprint(a.cert)), null, 'the old certificate opens nothing any more')
  assert.equal(hosts.byFingerprint(fingerprint(b.cert))?.id, 'h1')
})

test('a code for several computers pairs each of them, for an hour and no longer', () => {
  const { now, hosts } = world()
  const { code, expiresAt, many } = hosts.newCode({ many: true })
  assert.deepEqual([many, expiresAt, hosts.newCode().many], [true, 1_000_000 + 60 * 60_000, false])
  const join = (name: string, n: number) => checkReply(code, hosts.accept(pairRequest(code, newCsr('agent').csr, `https://10.0.0.${n}:8444`, name))).hostId
  assert.deepEqual([join('rack-01', 1), join('rack-02', 2)], ['h1', 'h2'])
  now.t += 59 * 60_000
  assert.equal(join('rack-03', 3), 'h3')
  now.t += 2 * 60_000
  assert.throws(() => join('rack-04', 4), /wrong, used or too old/)
  assert.deepEqual(hosts.list().map((h) => h.name), ['rack-01', 'rack-02', 'rack-03'])
})
