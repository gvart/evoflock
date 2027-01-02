import { createHash, createHmac } from 'node:crypto'
import { request as plain } from 'node:http'
import { request as secure } from 'node:https'
import { setTimeout as sleep } from 'node:timers/promises'
import { getCACertificates } from 'node:tls'

/** A place that keeps small files by name: a bucket of any storage that speaks as Amazon S3 does, MinIO among them, and
 *  another home (s3-serve.ts), which speaks the same. Names are ours: letters, digits and - in parts divided by /. */
export type Kept = { name: string; size: number }
export type Store = {
  put(name: string, data: Buffer): Promise<void>
  /** null when there is none */
  get(name: string): Promise<Buffer | null>
  list(prefix: string): Promise<Kept[]>
  remove(name: string): Promise<void>
}
export type Bucket = { address: string; bucket: string; /** in the bucket; '' for none */ folder: string; key: string; secret: string; region?: string; /** certificates of an authority of one's own (PEM) */ ca?: string }
/** What is wrong with the place, in words for its person. `passing`: it may work the next time. */
export class StoreTrouble extends Error {
  readonly passing: boolean
  constructor(message: string, passing = false) { super(message); this.passing = passing }
}

export const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex')
const mac = (key: Buffer | string, s: string) => createHmac('sha256', key).update(s).digest()
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
export const canonicalPath = (path: string) => path.split('/').map(enc).join('/')
export const canonicalQuery = (q: Record<string, string>) => Object.keys(q).sort().map((k) => `${enc(k)}=${enc(q[k]!)}`).join('&')

/** The signature of a request (AWS Signature Version 4), made by whoever asks and again by whoever answers. `path` and
 *  `query` as canonicalPath and canonicalQuery give them; `headers`: those that are signed, in small letters. */
export function signature(r: { method: string; path: string; query: string; headers: Record<string, string>; hash: string; region: string; secret: string }): string {
  const names = Object.keys(r.headers).sort(), at = r.headers['x-amz-date']!, day = at.slice(0, 8), scope = `${day}/${r.region}/s3/aws4_request`
  const text = [r.method, r.path, r.query, ...names.map((n) => `${n}:${r.headers[n]!.trim().replace(/ +/g, ' ')}`), '', names.join(';'), r.hash].join('\n')
  const key = [r.region, 's3', 'aws4_request'].reduce<Buffer>((k, s) => mac(k, s), mac(`AWS4${r.secret}`, day))
  return createHmac('sha256', key).update(['AWS4-HMAC-SHA256', at, scope, sha(text)].join('\n')).digest('hex')
}

const TIMEOUT = 60_000, TRIES = 4, PATIENT = 12, LONGEST = 30, MOST = 64 * 1024 * 1024
type Answer = { status: number; body: Buffer; region: string | null }
const tag = (xml: string, name: string) => new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1] ?? null
const text = (s: string) => s.replace(/&(lt|gt|quot|apos|amp|#(\d+)|#x([0-9a-f]+));/gi, (_, w: string, d?: string, x?: string) => (d ? String.fromCodePoint(Number(d)) : x ? String.fromCodePoint(parseInt(x, 16)) : ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[w.toLowerCase()]!))
const authorities = (own?: string) => (own ? [...getCACertificates('default'), ...getCACertificates('system'), own] : [...getCACertificates('default'), ...getCACertificates('system')])

function unreachable(err: NodeJS.ErrnoException): StoreTrouble {
  const c = err.code ?? ''
  if (/CERT|SIGN|ISSUER|ALTNAME/.test(c)) return new StoreTrouble(c === 'CERT_HAS_EXPIRED' ? 'The certificate of the storage has expired.' : c === 'ERR_TLS_CERT_ALTNAME_INVALID' ? 'The certificate of the storage is for another address.' : 'The certificate of the storage is not known here. If it comes from your own authority, add that one under “Folder, region, own certificate”.')
  if (c === 'EPROTO' || /^ERR_SSL/.test(c)) return new StoreTrouble('The storage does not speak https at this address. Try it with http.')
  if (c === 'ENOTFOUND' || c === 'EAI_AGAIN') return new StoreTrouble('The address of the storage was not found from this computer.', true)
  return new StoreTrouble('The storage does not answer. Is it switched on, and is the address right?', true)
}
function refused(a: Answer): StoreTrouble {
  const xml = a.body.toString('utf8', 0, 4000), code = tag(xml, 'Code') ?? ''
  if (code === 'NoSuchBucket') return new StoreTrouble('There is no bucket of this name. Make it first.')
  if (code === 'InvalidAccessKeyId') return new StoreTrouble('The storage does not know this access key.')
  if (code === 'SignatureDoesNotMatch') return new StoreTrouble('The secret key is not the one of this access key.')
  if (code === 'RequestTimeTooSkewed') return new StoreTrouble('The clocks of this computer and of the storage are too far apart.')
  if (code === 'XMinioStorageFull' || code === 'QuotaExceeded' || a.status === 507) return new StoreTrouble('The storage is full.')
  if (a.status === 401 || a.status === 403) return new StoreTrouble('The storage refuses this key. It must be allowed to list, read, write and delete in this bucket.')
  if (a.status === 400 && /HTTP request to an HTTPS server/i.test(xml)) return new StoreTrouble('The storage speaks https at this address. Begin it with https://.')
  if (a.status >= 300 && a.status < 400) return new StoreTrouble(`The storage says that the bucket is somewhere else${a.region ? `, in ${a.region}` : ''}. Use the address for that.`)
  return new StoreTrouble(a.status >= 500 || a.status === 429 ? 'The storage has a problem of its own.' : `The storage refused it (${code || a.status}).`, a.status >= 500 || a.status === 429)
}

/** The same when the place is another home of theirs: nobody there knows of a storage, a bucket or an access key. */
function atHome(t: StoreTrouble): StoreTrouble {
  const said = ([[/^The storage does not answer/, 'The other home does not answer. Is it switched on, and does it still have the address it had? If not, make a new code there.'],
    [/access key|refuses this key/, 'The other home no longer keeps copies for this one. Make a new code there, under Backup, and choose the place again.'],
    [/^The storage is full/, 'The disk of the other home is full.'], [/^The clocks/, 'The clocks of the two homes are too far apart.'], [/^The storage has a problem/, 'The other home has a problem of its own.']] as const).find(([re]) => re.test(t.message))
  return said ? new StoreTrouble(said[1], t.passing) : t
}

export function s3(b: Bucket, o: { signal?: AbortSignal; now?: () => number; waitMs?: number; /** work that takes long: once the place has answered, a break of a few minutes is waited out */ patient?: boolean } = {}): Store {
  const base = new URL(b.address), amazon = /^s3[.-](?:([a-z0-9-]+)\.)?amazonaws\.com$/.exec(base.hostname)
  const home = base.pathname.replace(/\/+$/, '').endsWith('/keep') && b.bucket === 'copies'
  let answered = false
  let region = b.region || amazon?.[1] || 'us-east-1'
  const ca = base.protocol === 'https:' ? authorities(b.ca) : undefined
  // the name of the bucket is in the path, which all of them understand
  const root = `${base.pathname.replace(/\/+$/, '')}/${b.bucket}`
  const nameOf = (name: string) => (b.folder ? `${b.folder}/${name}` : name)

  function once(method: string, path: string, q: Record<string, string>, body: Buffer): Promise<Answer> {
    const hash = sha(body), query = canonicalQuery(q), p = canonicalPath(path)
    const headers: Record<string, string> = { host: base.host, 'x-amz-content-sha256': hash, 'x-amz-date': new Date((o.now ?? Date.now)()).toISOString().replace(/[-:]|\.\d+/g, '') }
    const auth = `AWS4-HMAC-SHA256 Credential=${b.key}/${headers['x-amz-date']!.slice(0, 8)}/${region}/s3/aws4_request, SignedHeaders=${Object.keys(headers).sort().join(';')}, Signature=${signature({ method, path: p, query, headers, hash, region, secret: b.secret })}`
    return new Promise((resolve, reject) => {
      const r = (base.protocol === 'https:' ? secure : plain)({ host: base.hostname.replace(/^\[|\]$/g, ''), port: base.port || undefined, method, path: query ? `${p}?${query}` : p, headers: { ...headers, authorization: auth, 'content-length': body.length }, ...(ca ? { ca } : {}), ...(o.signal ? { signal: o.signal } : {}) }, (res) => {
        const parts: Buffer[] = []
        let n = 0
        res.on('data', (x: Buffer) => { n += x.length; if (n > MOST) r.destroy(new Error('too much')); else parts.push(x) })
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(parts), region: typeof res.headers['x-amz-bucket-region'] === 'string' ? res.headers['x-amz-bucket-region'] : null }))
        res.on('error', reject)
      })
      r.setTimeout(TIMEOUT, () => r.destroy(new Error('timed out')))
      r.on('error', reject)
      r.end(body)
    })
  }
  async function ask(method: string, path: string, q: Record<string, string> = {}, body: Buffer = Buffer.alloc(0)): Promise<Answer> {
    for (let n = 1, moved = false; ; n++) {
      let a: Answer | null = null, bad: StoreTrouble
      try { a = await once(method, path, q, body) } catch (err) { o.signal?.throwIfAborted(); bad = unreachable(err as NodeJS.ErrnoException) }
      if (a) {
        if (a.status < 500) answered = true
        if (a.status < 300 || a.status === 404 && tag(a.body.toString('utf8', 0, 4000), 'Code') !== 'NoSuchBucket') return a
        // it says itself which region it wants to be called with
        const other = tag(a.body.toString('utf8', 0, 4000), 'Region')
        if (!moved && other && other !== region && /^[a-z0-9-]{2,40}$/.test(other)) { moved = true; region = other; continue }
        bad = refused(a)
      }
      if (!bad!.passing || n >= (o.patient && answered ? PATIENT : TRIES)) throw home ? atHome(bad!) : bad!
      await sleep((o.waitMs ?? 1000) * Math.min(2 ** (n - 1), LONGEST), undefined, o.signal ? { signal: o.signal } : {})
    }
  }
  const at = (name: string) => `${root}/${nameOf(name)}`
  return {
    async put(name, data) { const a = await ask('PUT', at(name), {}, data); if (a.status === 404) throw refused(a) },
    async get(name) { const a = await ask('GET', at(name)); return a.status === 404 ? null : a.body },
    async remove(name) { await ask('DELETE', at(name)) },
    async list(prefix) {
      const out: Kept[] = [], start = nameOf('')
      for (let next: string | null = null; ;) {
        const a = await ask('GET', root, { 'list-type': '2', prefix: nameOf(prefix), ...(next ? { 'continuation-token': next } : {}) }), xml = a.body.toString('utf8')
        if (a.status === 404 || !/<ListBucketResult/.test(xml)) throw new StoreTrouble('This address does not answer as S3 storage does. Is it the address for programs, and not the one of its web page?')
        for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) { const k = text(tag(m[1]!, 'Key') ?? ''); if (k.startsWith(start)) out.push({ name: k.slice(start.length), size: Number(tag(m[1]!, 'Size')) || 0 }) }
        const more = tag(xml, 'IsTruncated') === 'true' ? text(tag(xml, 'NextContinuationToken') ?? '') : ''
        if (!more) return out
        // one that says the same again would never end
        if (more === next) throw new StoreTrouble('The list of the storage does not end.')
        next = more
      }
    },
  }
}
