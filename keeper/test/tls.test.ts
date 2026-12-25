import { test } from 'node:test'
import assert from 'node:assert/strict'
import { X509Certificate } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request, createServer } from 'node:https'
import { ensureCa, fingerprint, newCsr, signCsr } from '../src/tls.ts'

test('the observatory is its own CA; a CSR made elsewhere is signed by it; peers are told by fingerprint', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tls-'))
  const ca = ensureCa(dir)
  assert.deepEqual(ensureCa(dir), ca, 'made once')
  assert.equal(statSync(join(dir, 'ca.key')).mode & 0o777, 0o600)
  const server = newCsr('h1')
  const client = newCsr('observatory')
  const sc = signCsr(dir, server.csr)
  const cc = signCsr(dir, client.csr)
  assert.ok(new X509Certificate(sc).checkIssued(new X509Certificate(ca.cert)))
  assert.match(fingerprint(sc), /^[0-9A-F]{2}(:[0-9A-F]{2}){31}$/)
  assert.notEqual(fingerprint(sc), fingerprint(cc))
  // a real mutual TLS handshake between the two
  const s = createServer({ key: server.key, cert: sc, ca: ca.cert, requestCert: true, rejectUnauthorized: true }, (req, res) => {
    res.end(fingerprint((req.socket as any).getPeerCertificate(true).raw))
  })
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  try {
    const port = (s.address() as any).port
    const got = await new Promise<string>((resolve, reject) => {
      const r = request({ host: '127.0.0.1', port, key: client.key, cert: cc, ca: ca.cert, checkServerIdentity: () => undefined }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve(b)) })
      r.on('error', reject); r.end()
    })
    assert.equal(got, fingerprint(cc))
    // without a client certificate the handshake fails
    await assert.rejects(new Promise((resolve, reject) => {
      const r = request({ host: '127.0.0.1', port, ca: ca.cert, checkServerIdentity: () => undefined }, resolve)
      r.on('error', reject); r.end()
    }))
  } finally { s.close() }
})

test('a CA whose certificate was never made, since its maker was stopped, is made whole', { timeout: 60_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'tls-'))
  const whole = join(dir, 'a'), half = join(dir, 'b')
  ensureCa(whole)
  mkdirSync(half)
  copyFileSync(join(whole, 'ca.key'), join(half, 'ca.key'))
  assert.match(ensureCa(half).cert, /BEGIN CERTIFICATE/)
  assert.deepEqual(readdirSync(half).sort(), ['ca.crt', 'ca.key'])
})
