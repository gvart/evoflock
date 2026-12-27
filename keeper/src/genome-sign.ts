import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from 'node:crypto'
import { existsSync, linkSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { canonical, FORMAT, type Genome } from './genes.ts'
import { Invalid } from './settings.ts'

/** Every .genome file that leaves this house is signed with the key of the house. That says two things, and no more: nobody
 *  changed the file since, and two files with the same key are from the same house. Whose house it is, it cannot say. */

const FILE = 'genome-key.pem'
// what was signed began with the name of the format, which was this one while the app was called Wren
const OLD = 'wren-genome'
/** The key stays on the keeper's side and is made when it is needed first. */
function houseKey(keeperData: string): KeyObject {
  const file = join(keeperData, FILE)
  if (!existsSync(file)) {
    const tmp = `${file}.${process.pid}.tmp`
    writeFileSync(tmp, generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flush: true })
    // whoever was first wins: a key is never replaced
    try { linkSync(tmp, file) } catch (err) { if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err } finally { rmSync(tmp, { force: true }) }
  }
  return createPrivateKey(readFileSync(file))
}
const publicOf = (k: KeyObject): string => createPublicKey(k).export({ format: 'jwk' }).x!
/** The public key of this house, or null while it has none. */
export const ownKey = (keeperData: string): string | null => (existsSync(join(keeperData, FILE)) ? publicOf(houseKey(keeperData)) : null)

/** For the site where agents are shared: the key of this house, and that name signed with it, which shows that whoever sends
 *  the key holds it. The words begin unlike what is signed of a file, so the one can never pass for the other. */
export function houseProof(keeperData: string, username: string): { key: string; sig: string } {
  const key = houseKey(keeperData)
  return { key: publicOf(key), sig: sign(null, Buffer.from(`evoflock-house\n${username}`), key).toString('base64url') }
}

/** For the site where agents are shared: what this house got when it took the benchmark of somebody else's agent again, signed.
 *  `words` begin with evoflock-confirm, unlike anything else that is signed here. */
export function houseConfirms(keeperData: string, words: string): { key: string; sig: string } {
  if (!words.startsWith('evoflock-confirm\n')) throw new Error('only a confirmation is signed this way')
  const key = houseKey(keeperData)
  return { key: publicOf(key), sig: sign(null, Buffer.from(words), key).toString('base64url') }
}

/** What is signed: the file without its signature, always written the same way. */
const said = (g: object): Buffer => { const { signed: _, ...rest } = g as { signed?: unknown; format?: unknown }; return Buffer.from(`${rest.format === OLD ? OLD : FORMAT}\n${canonical(rest)}`) }

export function signGenome(keeperData: string, g: Genome): Genome {
  const key = houseKey(keeperData), { signed: _, ...rest } = g
  // as it will be read again: what JSON leaves out is not signed
  const plain = JSON.parse(JSON.stringify(rest)) as Genome
  return { ...plain, signed: { key: publicOf(key), sig: sign(null, said(plain), key).toString('base64url') } }
}

/** Whose key signed a file, as it was brought and before anything of it was tidied; null when nobody did. Throws when the
 *  signature is not right: then somebody changed the file, and what it says of itself is not true. */
export function signerOf(raw: unknown): string | null {
  const s = (raw as { signed?: { key?: unknown; sig?: unknown } }).signed
  if (s === undefined) return null
  let ok = false
  try {
    ok = verify(null, said(raw as object), createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: String(s.key) }, format: 'jwk' }), Buffer.from(String(s.sig), 'base64url'))
  } catch { /* no key, or no signature */ }
  if (!ok) throw new Invalid('this .genome file was changed after it was signed, so it is not what its maker gave away')
  return String(s.key)
}
/** A key as a person can compare it. */
export const keyWords = (key: string): string => createHash('sha256').update(Buffer.from(key, 'base64url')).digest('hex').slice(0, 16).toUpperCase().replace(/(.{4})(?=.)/g, '$1 ')
