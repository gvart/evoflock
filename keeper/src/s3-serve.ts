import { randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { networkInterfaces } from 'node:os'
import { dirname, join } from 'node:path'
import { canonicalPath, canonicalQuery, sha, signature, type Bucket, type Kept } from './s3.ts'

/** A home that keeps the copies of another one. It speaks as S3 storage does, as much of it as s3.ts needs, so that a home
 *  has one way to save itself wherever that is. What it keeps is sealed: this home cannot read it. Whoever has the code of
 *  it can store, fetch and delete there, and nothing else of this home. */
export const KEEP = '/keep', BUCKET = 'copies'
const MOST = 16 * 1024 * 1024, SPARE = 1024 ** 3, PAGE = 5000, CLOCKS = 15 * 60_000
const NAME = /^[a-z0-9][a-z0-9-]{0,80}(\/[a-z0-9][a-z0-9-]{0,80}){0,3}$/
type Keys = { key: string; secret: string }
const CODE = 'evoflock-copies:'

export const codeOf = (b: Pick<Bucket, 'address' | 'key' | 'secret'>) => CODE + Buffer.from(JSON.stringify([b.address, b.key, b.secret])).toString('base64url')
export function fromCode(code: string): Bucket | null {
  try {
    const t = code.replace(/\s+/g, '')
    if (!t.startsWith(CODE)) return null
    const [address, key, secret] = JSON.parse(Buffer.from(t.slice(CODE.length), 'base64url').toString()) as unknown[]
    if (typeof address !== 'string' || typeof key !== 'string' || typeof secret !== 'string' || !/^https?:$/.test(new URL(address).protocol)) return null
    return { address, key, secret, bucket: BUCKET, folder: '' }
  } catch { return null }
}
/** This computer as others in the network reach it, from the address the page was opened at. */
export function addressHere(origin: string): string {
  const u = new URL(origin)
  if (/^(localhost|127\..*|\[::1\])$/.test(u.hostname)) { const own = Object.values(networkInterfaces()).flat().find((i) => i && !i.internal && i.family === 'IPv4' && !i.address.startsWith('172.17.')); if (own) u.hostname = own.address }
  return u.origin + KEEP
}

export function keepFor(dir: string, now: () => number, o: { spare?: number } = {}) {
  const keysFile = join(dir, 'keys.json'), files = join(dir, 'files')
  const keys = (): Keys | null => { try { const k = JSON.parse(readFileSync(keysFile, 'utf8')) as Keys; return typeof k.key === 'string' && typeof k.secret === 'string' ? k : null } catch { return null } }
  let seen: { at: number; size: number; last: number | null } | null = null
  /** All that is kept, by name. */
  function all(sub = ''): (Kept & { at: number })[] {
    const d = join(files, sub)
    if (!existsSync(d)) return []
    return readdirSync(d, { withFileTypes: true }).flatMap((e) => {
      const name = sub ? `${sub}/${e.name}` : e.name
      if (e.isDirectory()) return all(name)
      if (!e.isFile() || !NAME.test(name)) return []
      try { const s = statSync(join(files, name)); return [{ name, size: s.size, at: s.mtimeMs }] } catch { return [] }
    })
  }
  const say = (res: ServerResponse, status: number, code: string) => { res.writeHead(status, { 'content-type': 'application/xml', connection: 'close' }); res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<Error><Code>${code}</Code></Error>`) }

  /** Whether it was signed with the secret of this place, for this very request. */
  function signed(req: IncomingMessage, path: string, q: Record<string, string>, hash: string): string | null {
    const k = keys(), one = (n: string) => (typeof req.headers[n] === 'string' ? req.headers[n] as string : '')
    const m = /^AWS4-HMAC-SHA256 Credential=([\w-]+)\/(\d{8})\/([a-z0-9-]+)\/s3\/aws4_request, ?SignedHeaders=([a-z0-9;-]+), ?Signature=([0-9a-f]{64})$/.exec(one('authorization'))
    if (!k || !m || m[1] !== k.key) return 'InvalidAccessKeyId'
    const names = m[4]!.split(';'), at = one('x-amz-date'), t = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(at)
    if (!t || !at.startsWith(m[2]!) || !['host', 'x-amz-date', 'x-amz-content-sha256'].every((n) => names.includes(n))) return 'AccessDenied'
    if (Math.abs(now() - Date.UTC(+t[1]!, +t[2]! - 1, +t[3]!, +t[4]!, +t[5]!, +t[6]!)) > CLOCKS) return 'RequestTimeTooSkewed'
    const mine = signature({ method: req.method!, path: canonicalPath(path), query: canonicalQuery(q), headers: Object.fromEntries(names.map((n) => [n, one(n)])), hash, region: m[3]!, secret: k.secret })
    return timingSafeEqual(Buffer.from(mine), Buffer.from(m[5]!)) ? null : 'SignatureDoesNotMatch'
  }

  return {
    /** What the page shows of it; null when it keeps nothing for anybody. */
    view(): { last: number | null; size: number } | null {
      if (!keys()) return null
      if (!seen || now() - seen.at > 30_000) { const l = all(); seen = { at: now(), size: l.reduce((n, f) => n + f.size, 0), last: l.filter((f) => f.name.startsWith('days/')).reduce<number | null>((n, f) => Math.max(n ?? 0, f.at), null) } }
      return { last: seen.last, size: seen.size }
    },
    code(address: string): string {
      let k = keys()
      if (!k) {
        k = { key: `home-${randomBytes(6).toString('hex')}`, secret: randomBytes(32).toString('hex') }
        mkdirSync(dir, { recursive: true, mode: 0o700 })
        writeFileSync(keysFile, JSON.stringify(k), { mode: 0o600 })
      }
      return codeOf({ address, ...k })
    },
    end(): void { rmSync(dir, { recursive: true, force: true }); seen = null },

    async route(req: IncomingMessage, res: ServerResponse, path: string, params: URLSearchParams): Promise<boolean> {
      if (path !== KEEP && !path.startsWith(`${KEEP}/`)) return false
      const q = Object.fromEntries(params), claimed = String(req.headers['x-amz-content-sha256'] ?? ''), name = path.slice(`${KEEP}/${BUCKET}/`.length)
      // before anything of it is read: who sent it
      const no = signed(req, path, q, claimed)
      if (no) { say(res, 403, no); return true }
      if (path === `${KEEP}/${BUCKET}` && req.method === 'GET') {
        const prefix = q.prefix ?? '', after = q['continuation-token'] ?? ''
        const l = all().filter((f) => f.name.startsWith(prefix) && f.name > after).sort((a, b) => (a.name < b.name ? -1 : 1)), page = l.slice(0, PAGE), more = l.length > page.length
        res.writeHead(200, { 'content-type': 'application/xml' })
        res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<ListBucketResult><IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${page.at(-1)!.name}</NextContinuationToken>` : ''}${page.map((f) => `<Contents><Key>${f.name}</Key><Size>${f.size}</Size></Contents>`).join('')}</ListBucketResult>`)
        return true
      }
      if (!path.startsWith(`${KEEP}/${BUCKET}/`) || !NAME.test(name)) { say(res, 400, 'InvalidArgument'); return true }
      const file = join(files, name)
      if (req.method === 'GET') {
        let data: Buffer
        try { data = readFileSync(file) } catch { say(res, 404, 'NoSuchKey'); return true }
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': data.length }); res.end(data)
      } else if (req.method === 'DELETE') {
        rmSync(file, { force: true }); seen = null
        res.writeHead(204); res.end()
      } else if (req.method === 'PUT') {
        const parts: Buffer[] = []
        let n = 0
        for await (const b of req) { n += (b as Buffer).length; if (n > MOST) { say(res, 413, 'EntityTooLarge'); return true } parts.push(b as Buffer) }
        const data = Buffer.concat(parts)
        if (!req.complete || sha(data) !== claimed) { say(res, 400, 'XAmzContentSHA256Mismatch'); return true }
        // it was switched off while this came
        if (!keys()) { say(res, 403, 'InvalidAccessKeyId'); return true }
        const s = statfsSync(dir)
        if (s.bavail * s.bsize < (o.spare ?? SPARE)) { say(res, 507, 'QuotaExceeded'); return true }
        const half = `${file}.${randomBytes(4).toString('hex')}.tmp`
        try {
          mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
          writeFileSync(half, data, { mode: 0o600, flush: true })
          renameSync(half, file)
        } catch (err) { rmSync(half, { force: true }); if ((err as NodeJS.ErrnoException).code !== 'ENOSPC') console.error('web: a copy of another home', (err as Error).message); say(res, (err as NodeJS.ErrnoException).code === 'ENOSPC' ? 507 : 500, 'InternalError'); return true }
        if (name.startsWith('days/')) seen = null
        res.writeHead(200); res.end()
      } else say(res, 405, 'MethodNotAllowed')
      return true
    },
  }
}
export type Keeping = ReturnType<typeof keepFor>
