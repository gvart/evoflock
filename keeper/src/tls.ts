import { execFileSync } from 'node:child_process'
import { generateKeyPairSync, randomBytes, X509Certificate } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, linkSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Mutual TLS between the observatory and its host agents. The observatory is the CA; every peer is also pinned by the
 *  SHA-256 fingerprint of its certificate, so a certificate the CA signed for someone else is not enough. */
const DAYS = '3650'
const newKey = () => generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' }) as string

function withTmp<T>(fn: (dir: string) => T): T {
  const d = mkdtempSync(join(tmpdir(), 'tls-'))
  try { return fn(d) } finally { rmSync(d, { recursive: true, force: true }) }
}
const openssl = (args: string[]) => execFileSync('openssl', args, { stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000, encoding: 'utf8' })
const cn = (s: string) => {
  if (!/^[a-z0-9-]{1,40}$/i.test(s)) throw new Error('a certificate name is letters, digits and dashes')
  return `/CN=${s}`
}

/** The CA under dir (ca.key 0600, ca.crt), made the first time. */
export function ensureCa(dir: string): { cert: string } {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const key = join(dir, 'ca.key'), crt = join(dir, 'ca.crt')
  if (!existsSync(crt)) {
    // the web and the board may both start first: whoever makes the key makes the certificate, the other waits for it
    let mine = true
    // the first certificate stays, if two make one
    const make = () => {
      const tmp = `${crt}.${process.pid}`
      openssl(['req', '-x509', '-new', '-key', key, '-subj', cn('observatory-ca'), '-days', DAYS, '-out', tmp])
      try { linkSync(tmp, crt) } catch (err) { if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err } finally { rmSync(tmp, { force: true }) }
    }
    try { writeFileSync(key, newKey(), { mode: 0o600, flag: 'wx' }) } catch (err) { if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err; mine = false }
    if (mine) {
      chmodSync(key, 0o600)
      make()
    } else {
      for (let i = 0; i < 300 && !existsSync(crt); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
      if (!existsSync(crt)) make() // the other was stopped between the two
    }
  }
  return { cert: readFileSync(crt, 'utf8') }
}

/** A new key and a signing request for it, made where the key will stay. */
export function newCsr(name: string): { key: string; csr: string } {
  const key = newKey()
  const csr = withTmp((d) => {
    writeFileSync(join(d, 'k'), key, { mode: 0o600 })
    return openssl(['req', '-new', '-key', join(d, 'k'), '-subj', cn(name)])
  })
  return { key, csr }
}

/** The CA's signature on a request; the request's name is kept, nothing else it asks for. */
export function signCsr(dir: string, csr: string): string {
  if (!/^-----BEGIN CERTIFICATE REQUEST-----\n[A-Za-z0-9+/=\n]+-----END CERTIFICATE REQUEST-----\n?$/.test(csr)) throw new Error('that is not a certificate request')
  return withTmp((d) => {
    writeFileSync(join(d, 'r'), csr)
    return openssl(['x509', '-req', '-in', join(d, 'r'), '-CA', join(dir, 'ca.crt'), '-CAkey', join(dir, 'ca.key'), '-set_serial', `0x${randomBytes(16).toString('hex')}`, '-days', DAYS])
  })
}

/** A certificate's SHA-256 fingerprint, from PEM or DER. */
export const fingerprint = (cert: string | Buffer) => new X509Certificate(cert).fingerprint256

/** The certificate the board shows paired hosts, signed by the CA under dir; made the first time. */
export function boardServerCert(dir: string): { key: string; cert: string; ca: string } {
  const ca = ensureCa(dir).cert
  const key = join(dir, 'board.key'), crt = join(dir, 'board.crt')
  if (!existsSync(crt)) {
    const c = newCsr('board')
    writeFileSync(key, c.key, { mode: 0o600 })
    writeFileSync(crt, signCsr(dir, c.csr))
  }
  return { key: readFileSync(key, 'utf8'), cert: readFileSync(crt, 'utf8'), ca }
}
