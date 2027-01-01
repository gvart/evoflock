import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { May, Values } from './connection-kinds.ts'
import { Refused } from './formats.ts'
import { aiLine, commitReader } from './github-words.ts'
import { api, byOf, findProject, GITHUB, projectOf, settingOf, stricter, withKey, type Bys, type Project, type Projects } from './github-app.ts'

/** git over the relay: an agent clones, fetches and pushes with the git it knows, and the key is added here. What it pushes is read before
 *  it goes on. It may make branches and change those it made. The main branch, tags and the branches of others stay as they are,
 *  whatever it was told and whatever a project is set to. */
export type Branches = { ownerOf(repo: number, branch: string): { creature: number; life: number } | null; own(repo: number, branch: string, by: { creature: number; life: number }): void; drop(repo: number, branch: string): void }
export type GitCall = { values: Values; projects: Projects | undefined; /** as whom it works in single projects */ by?: Bys | undefined; /** by the connection and the policies */ may: May; me: { creature: number; life: number }; branches: Branches | null; /** told before a push goes on; it gives back who hears how that went */ count(what: string): (status: number | null) => void }
const ADDRESS = /^\/([\w-]{1,100})\/([\w.-]{1,100}?)(?:\.git)?\/(info\/refs|git-upload-pack|git-receive-pack)$/
const MAX_HEAD = 1024 * 1024, MAX_SAID = 4 * 1024 * 1024
/** So much of a push is looked through for the words of its commits. */
const MAX_LOOK = 16 * 1024 * 1024
const LONG_MS = 60 * 60_000
const NONE = /^0+$/

const pkt = (b: Buffer | string) => { const x = Buffer.from(b as string); return Buffer.concat([Buffer.from((x.length + 4).toString(16).padStart(4, '0')), x]) }
const FLUSH = Buffer.from('0000')
/** The next line of git at `from`. null: it is not all there yet. */
function lineAt(b: Buffer, from: number): { line: Buffer | null; next: number } | null {
  if (b.length < from + 4) return null
  const head = b.toString('latin1', from, from + 4)
  if (!/^[0-9a-f]{4}$/i.test(head)) throw new Refused(400, 'that is not what git sends')
  const n = parseInt(head, 16)
  if (n < 4) return { line: null, next: from + 4 }
  return b.length < from + n ? null : { line: b.subarray(from + 4, from + n), next: from + n }
}
export type Push = { old: string; new: string; ref: string }
/** What a push wants to change, from its beginning. null: more has to come first. */
export function readPush(b: Buffer): { all: Push[]; caps: string[]; /** where the commits and files begin */ end: number } | null {
  const all: Push[] = []
  let caps: string[] = []
  for (let at = 0; ;) {
    const l = lineAt(b, at)
    if (!l) return null
    if (!l.line) return { all, caps, end: l.next }
    at = l.next
    const [text, more] = l.line.toString('utf8').replace(/\n$/, '').split('\0')
    if (more !== undefined) caps = more.trim().split(' ')
    if (/^shallow [0-9a-f]{40,64}$/.test(text!)) continue
    const m = /^([0-9a-f]{40,64}) ([0-9a-f]{40,64}) (refs\/[^\s\0]+)$/.exec(text!)
    // such as a signed push, whose lines stand in another place
    if (!m) throw new Refused(400, 'this way of pushing is not possible here')
    all.push({ old: m[1]!, new: m[2]!, ref: m[3]! })
  }
}
/** The branches that GitHub says it changed. */
export function readReport(b: Buffer): Set<string> {
  const inner: Buffer[] = [], ok = new Set<string>()
  let banded = false
  const lines = (x: Buffer, each: (l: Buffer) => void) => { for (let at = 0; at < x.length;) { const l = lineAt(x, at); if (!l) return; if (l.line) each(l.line); at = l.next } }
  const note = (l: Buffer) => { const m = /^ok (refs\/\S+)/.exec(l.toString('utf8')); if (m) ok.add(m[1]!) }
  lines(b, (l) => { if (l[0]! <= 3) { banded = true; if (l[0] === 1) inner.push(l.subarray(1)) } else note(l) })
  if (banded) lines(Buffer.concat(inner), note)
  return ok
}
/** Says no in the words of git, so that each branch has its reason beside it. */
function sayNo(res: ServerResponse, push: { all: Push[]; caps: string[] }, why: (p: Push) => string): void {
  const report = Buffer.concat([pkt('unpack ok\n'), ...push.all.map((p) => pkt(`ng ${p.ref} ${why(p)}\n`)), FLUSH]), pieces: Buffer[] = []
  if (push.caps.some((c) => c.startsWith('side-band'))) { for (let i = 0; i < report.length; i += 900) pieces.push(pkt(Buffer.concat([Buffer.from([1]), report.subarray(i, i + 900)]))); pieces.push(FLUSH) } else pieces.push(report)
  res.writeHead(200, { 'content-type': 'application/x-git-receive-pack-result', 'cache-control': 'no-cache' })
  res.end(Buffer.concat(pieces))
}
/** Why one change of a push may not be made, or null. */
export function notAllowed(x: Push, p: Project, o: Pick<GitCall, 'me' | 'branches'>): string | null {
  const branch = /^refs\/heads\/(.+)$/.exec(x.ref)?.[1]
  if (!branch) return 'you may only push branches, no tags'
  if (branch === p.main || branch === 'main' || branch === 'master') return `nobody but your person changes ${branch}; push to a branch of your own and open a pull request`
  const by = o.branches!.ownerOf(p.id, branch)
  if (NONE.test(x.old) || (by?.creature === o.me.creature && by.life === o.me.life)) return null
  return 'this branch is not yours; push to a new one of your own'
}

/** Whether it is a call of git, and for what. */
export const gitAddress = (rest: string) => { const m = ADDRESS.exec(rest); return m && m[2] !== '.' && m[2] !== '..' ? { name: `${m[1]}/${m[2]}`, what: m[3]! } : null }

/** One call of git. */
export async function gitRoute(req: IncomingMessage, res: ServerResponse, to: { name: string; what: string }, query: string, o: GitCall): Promise<string> {
  const asked = new URLSearchParams(query).get('service'), service = to.what === 'info/refs' ? asked : to.what
  if (service !== 'git-upload-pack' && service !== 'git-receive-pack') throw new Refused(403, 'use git itself for this')
  if (req.method !== (to.what === 'info/refs' ? 'GET' : 'POST')) throw new Refused(405, 'use git itself for this')
  const gone = new AbortController()
  res.on('close', () => gone.abort())
  const signal = AbortSignal.any([gone.signal, AbortSignal.timeout(LONG_MS)])
  let p = await findProject(o.values, signal, to.name)
  const pushes = service === 'git-receive-pack'
  if (pushes) {
    if (!p) throw new Refused(403, `${to.name} is not one of the projects your person chose for this connection`)
    // as it is now: another branch may be the main one since
    p = projectOf(await api(o.values, signal, `/repos/${p.name}`))
    const may = stricter(o.may, settingOf(o.projects, p))
    if (o.may === 'ask') throw new Refused(403, 'a push cannot wait for a yes, and a rule wants one from your person for each change with this connection')
    if (may === 'look') throw new Refused(403, `you may only read ${p.name}`)
    if (!o.branches) throw new Refused(503, 'whose branches there are cannot be read right now')
  }
  const url = `${GITHUB.web}/${p?.name ?? to.name}.git/${to.what}${to.what === 'info/refs' ? `?service=${service}` : ''}`
  const said = (h: string) => { const v = req.headers[h]; return typeof v === 'string' && /^[\x20-\x7e]{1,500}$/.test(v) ? v : undefined }
  const send = (body?: AsyncIterable<Uint8Array>) => {
    const call = (key: string | null) => fetch(url, { method: req.method!, redirect: 'manual', signal, headers: { 'user-agent': 'git/2.0 (evoflock)', accept: said('accept') ?? '*/*', ...(/^version=\d$/.test(said('git-protocol') ?? '') ? { 'git-protocol': said('git-protocol')! } : {}),
      ...(body ? { 'content-type': said('content-type') ?? `application/x-${service}-request`, ...(said('content-encoding') === 'gzip' ? { 'content-encoding': 'gzip' } : {}) } : {}), ...(key ? { authorization: `Basic ${Buffer.from(`x-access-token:${key}`).toString('base64')}` } : {}) }, ...(body ? { body: body as any, duplex: 'half' } : {}) } as RequestInit)
    // one that everybody can see, and that was not chosen here, is read as anybody reads it. What is sent can be sent only once: the first
    // question, a moment before, has seen to it that the key is good
    const as = pushes && p && byOf(o.by, p.id) === 'app' ? p : null
    return !p ? call(null) : body ? withKey(o.values, once(call), as) : withKey(o.values, call, as)
  }
  const refused = async (r: Response) => {
    await r.body?.cancel()
    throw r.status >= 500 ? new Refused(502, `GitHub has trouble (${r.status})`) : r.status === 403 && p ? new Refused(403, 'GitHub does not allow this with this connection') : new Refused(404, `there is no project ${to.name} that you may see. It may have another name now`)
  }
  const back = (r: Response) => res.writeHead(200, { 'content-type': r.headers.get('content-type') ?? 'application/octet-stream', 'cache-control': 'no-cache' })
  if (!pushes || to.what === 'info/refs') {
    const r = await send(to.what === 'info/refs' ? undefined : req)
    if (r.status !== 200) return refused(r)
    back(r)
    if (r.body) await pipeline(Readable.fromWeb(r.body as any), res)
    else res.end()
    return `git ${service.slice(4)} ${p?.name ?? 'one that everybody can see'}`
  }
  // a push: its beginning says what it wants to change
  if (req.headers['content-encoding']) throw new Refused(415, 'a push must not be packed twice')
  const all = req[Symbol.asyncIterator]() as AsyncIterator<Buffer>
  let head: Buffer = Buffer.alloc(0), push: ReturnType<typeof readPush> = null
  while (!(push = readPush(head))) {
    const n = await all.next()
    if (n.done) throw new Refused(400, 'the push is not complete')
    head = Buffer.concat([head, n.value])
    if (head.length > MAX_HEAD && !readPush(head)) throw new Refused(413, 'that are too many branches at once')
  }
  const rest = async function* () { yield head; for (;;) { const n = await all.next(); if (n.done) return; yield n.value } }
  const wrong = new Map(push.all.flatMap((x) => { const w = notAllowed(x, p!, o); return w ? [[x.ref, w]] : [] }))
  if (wrong.size) {
    // git hears no answer before it has sent everything
    for await (const _ of rest()) { /* thrown away */ }
    sayNo(res, push, (x) => wrong.get(x.ref) ?? 'nothing was pushed, because of the other one')
    return 'git push: refused'
  }
  // what its commits say, which git sends first. Nothing has gone on to GitHub yet
  if (push.all.some((x) => !NONE.test(x.new))) {
    const look = commitReader(), got = [head.subarray(push.end)]
    let size = got[0]!.length, next = 0
    for (;;) {
      // looked at each time it has grown by half, so that a large one is not read over and over
      if (size >= next) { const b = Buffer.concat(got.splice(0)); got.push(b); next = size * 1.5; if (look.read(b) || size > MAX_LOOK) break }
      const n = await all.next()
      if (n.done) { look.read(Buffer.concat(got)); break }
      got.push(n.value); size += n.value.length
    }
    head = Buffer.concat([head.subarray(0, push.end), ...got])
    const bad = look.commits.flatMap((c) => { const l = aiLine(c.text); return l ? [{ id: c.id.slice(0, 7), l }] : [] })
    if (bad.length) {
      for await (const _ of rest()) { /* thrown away */ }
      sayNo(res, push, () => `commit ${bad[0]!.id}${bad.length > 1 ? ` and ${bad.length - 1} more` : ''} says "${bad[0]!.l.replace(/[^\x20-\x7e]/g, '').trim().slice(0, 80)}"; take such lines out of the message and push again, nobody is named here but Evoflock or your person`)
      return 'git push: refused'
    }
  }
  const ended = push.all.length ? o.count(`/${p!.name}: ${push.all.map((x) => x.ref.slice(11)).join(', ')}`) : () => {}
  const r = await send(rest())
  if (r.status !== 200) { ended(r.status); return refused(r) }
  const parts: Buffer[] = []
  let size = 0
  for await (const b of r.body ?? []) { size += b.length; if (size > MAX_SAID) throw new Refused(502, 'the answer of GitHub is too long'); parts.push(Buffer.from(b)) }
  const answer = Buffer.concat(parts), ok = readReport(answer)
  for (const x of push.all) if (ok.has(x.ref)) { const branch = x.ref.slice(11); if (NONE.test(x.new)) o.branches!.drop(p!.id, branch); else o.branches!.own(p!.id, branch, o.me) }
  ended(ok.size || !push.all.length ? 200 : 422)
  back(r)
  res.end(answer)
  return `git push ${p!.name}`
}
/** What can be sent only one time is never sent again: then the answer says it. */
function once(call: (key: string) => Promise<Response>): (key: string) => Promise<Response> {
  let sent: Promise<Response> | null = null
  return (key) => (sent ? Promise.reject(new Refused(503, 'GitHub wanted another key; try again')) : (sent = call(key)))
}
