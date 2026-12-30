import { Readable } from 'node:stream'
import { seenAs } from './file-types.ts'
import { Refused } from './formats.ts'
import { answerOf, forgotten, partOf, remembered, sizeOf, sizeOfFile, Unsure, type At, type File, type Line, type Tool } from './tool-kit.ts'

/** Bluesky with an app password. Unlike a sign-in there, which ends after two weeks for programs on a computer of one's own, it lasts until
 *  the person takes it back. It opens a session, and that is kept in memory for an hour. */
export const BLUESKY = { entry: 'https://bsky.social', video: 'https://video.bsky.app', pause: 2000 }
type Obj = Record<string, any>
const MB = 1_000_000, MAX_PICTURE = 2 * MB, MAX_FILM = 300 * MB, MAX_LETTERS = 300, PUBLIC = 'https://bsky.app'
const plain = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 300)
const letters = (s: string) => [...new Intl.Segmenter().segment(s)].length
const OURS = /^[a-z0-9]{4}(-[a-z0-9]{4}){3}$/i
const nameOf = (at: At) => String(at.values.user ?? '').trim().replace(/^@/, '')

type Session = { key: string; did: string; handle: string; /** the server that holds the account */ home: string }
const said = async (r: Response): Promise<Obj> => { const b = await sizeOf(r, 5 * MB); try { const v: unknown = JSON.parse(b.toString('utf8')); return typeof v === 'object' && v ? v as Obj : {} } catch { return {} } }
const session = (at: At): Promise<Session> => remembered(at, 'session', async () => {
  const r = await fetch(`${BLUESKY.entry}/xrpc/com.atproto.server.createSession`, { method: 'POST', redirect: 'error', signal: at.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: nameOf(at), password: String(at.values.secret ?? '').trim() }) }), v = await said(r)
  if (v.error === 'AuthFactorTokenRequired') throw new Refused(401, 'Bluesky wants a code by mail for this password, so it is the one of your account. Make an app password there under Settings, Privacy and security, and use that')
  if (r.status === 401 || r.status === 400) throw new Refused(401, 'Bluesky does not know this name with this password. The name looks like robin.bsky.social, and the password is an app password, made under Settings, Privacy and security')
  if (r.status === 429) throw new Refused(429, 'Bluesky lets nobody sign in this often. Try again later')
  if (!r.ok || typeof v.accessJwt !== 'string' || typeof v.did !== 'string') throw new Refused(502, `Bluesky has trouble (${r.status}). Try again later`)
  if (v.active === false) throw new Refused(409, 'This account is switched off at Bluesky')
  const u = URL.parse(String((v.didDoc?.service as Obj[] | undefined)?.find((s) => String(s?.id).endsWith('#atproto_pds'))?.serviceEndpoint ?? BLUESKY.entry))
  if (!u || (u.protocol !== 'https:' && u.origin !== new URL(BLUESKY.entry).origin)) throw new Refused(502, 'Bluesky did not say where this account is')
  return { key: v.accessJwt, did: v.did, handle: String(v.handle), home: u.origin }
}, 60 * 60_000)

/** One question or act at the server of the account. */
async function ask(at: At, method: string, o: { q?: Record<string, string>; body?: Uint8Array; type?: string; json?: Obj } = {}): Promise<Obj> {
  for (let again = false; ; again = true) {
    const s = await session(at), acts = o.body !== undefined || o.json !== undefined
    const r = await fetch(`${s.home}/xrpc/${method}?${new URLSearchParams(o.q)}`, { method: acts ? 'POST' : 'GET', redirect: 'error', signal: at.signal, headers: { authorization: `Bearer ${s.key}`, ...(acts ? { 'content-type': o.type ?? 'application/json' } : {}) }, ...(acts ? { body: (o.body ?? JSON.stringify(o.json)) as BodyInit } : {}) }), v = await said(r)
    if (r.ok) return v
    // refused before anything was done, so it can be asked again
    if (r.status === 401 || v.error === 'ExpiredToken') { forgotten(at, 'session'); if (!again) continue; throw new Refused(422, 'Bluesky does not accept the app password any more. Your person has to type a new one on the page of this connection') }
    if (r.status === 429) throw new Refused(429, 'Bluesky has had enough from this account for now. Try again later')
    throw r.status >= 500 ? new Unsure(502, `Bluesky has trouble (${r.status})`) : new Refused(422, `Bluesky said no: ${plain(v.message ?? v.error) || r.status}`)
  }
}

const linkOf = (handle: unknown, uri: unknown) => `${PUBLIC}/profile/${handle}/post/${String(uri).split('/').pop()}`
/** A post by its link or by its own address. */
async function postAt(at: At, given: unknown): Promise<Obj> {
  const m = /^(?:https:\/\/bsky\.app\/profile\/([\w.:-]{3,253})\/post\/|at:\/\/([\w.:-]{3,253})\/app\.bsky\.feed\.post\/)([\w-]{1,64})\/?$/.exec(String(given).trim()), who = m?.[1] ?? m?.[2]
  if (!m || !who) throw new Refused(400, 'give the link of a post, such as https://bsky.app/profile/robin.bsky.social/post/3k…')
  const did = who.startsWith('did:') ? who : String((await ask(at, 'com.atproto.identity.resolveHandle', { q: { handle: who } })).did)
  const p = (await ask(at, 'app.bsky.feed.getPosts', { q: { uris: `at://${did}/app.bsky.feed.post/${m[3]}` } })).posts?.[0]
  if (!p) throw new Refused(404, 'there is no such post, or it was deleted')
  return p
}
const viewOf = (p: Obj) => ({ by: p.author?.handle, text: p.record?.text ?? '', at: p.record?.createdAt ?? p.indexedAt, link: linkOf(p.author?.handle, p.uri), numbers: { likes: p.likeCount ?? 0, answers: p.replyCount ?? 0, reposts: p.repostCount ?? 0, quotes: p.quoteCount ?? 0 } })

/** Links, hashtags and names in a text do nothing by themselves: their places are told in bytes. */
async function facets(at: At, text: string): Promise<Obj[]> {
  const out: Obj[] = [], add = (from: number, words: string, feature: Obj) => { const byteStart = Buffer.byteLength(text.slice(0, from)); out.push({ index: { byteStart, byteEnd: byteStart + Buffer.byteLength(words) }, features: [feature] }) }
  for (const m of text.matchAll(/https?:\/\/[^\s<>"]+/g)) { const url = m[0].replace(/[.,;:!?'’”)\]]+$/, ''); if (URL.canParse(url)) add(m.index, url, { $type: 'app.bsky.richtext.facet#link', uri: url }) }
  for (const m of text.matchAll(/(?<=^|\s)#([\p{L}\p{N}_]{1,64})/gu)) if (!/^\d+$/.test(m[1]!)) add(m.index, m[0], { $type: 'app.bsky.richtext.facet#tag', tag: m[1] })
  for (const m of text.matchAll(/(?<=^|[\s(])@((?:[a-z0-9-]{1,63}\.)+[a-z]{2,63})/gi)) {
    // somebody who is not there stays plain text
    const did = await ask(at, 'com.atproto.identity.resolveHandle', { q: { handle: m[1]! } }).then((v) => v.did, (err) => { if (err instanceof Refused && err.status === 422) return null; throw err })
    if (typeof did === 'string') add(m.index, m[0], { $type: 'app.bsky.richtext.facet#mention', did })
  }
  return out
}

/** How wide and high a film is shown, read from its own head (mp4). null: it does not say. */
export function shapeOf(f: File): { width: number; height: number } | null {
  const size = sizeOfFile(f)
  for (let at = 0, n = 0; at + 16 <= size && n < 50; n++) {
    const h = partOf(f, at, 16), small = h.readUInt32BE(0), long = small === 1 ? Number(h.readBigUInt64BE(8)) : small || size - at
    if (long < 8) return null
    if (h.toString('latin1', 4, 8) === 'moov') {
      if (long > 32 * MB) return null
      const b = partOf(f, at, long)
      for (let i = b.indexOf('tkhd', 0, 'latin1'); i > 0; i = b.indexOf('tkhd', i + 4, 'latin1')) {
        const end = i - 4 + b.readUInt32BE(i - 4)
        if (end > b.length || end - i < 80) continue
        const width = b.readUInt32BE(end - 8) >>> 16, height = b.readUInt32BE(end - 4) >>> 16
        // a film from a phone is often turned: the first number of its matrix is 0 then. A track of sound has no size
        if (width && height) return b.readInt32BE(end - 44) === 0 ? { width: height, height: width } : { width, height }
      }
      return null
    }
    at += long
  }
  return null
}

function check(a: Obj, files: File[]): boolean {
  const kinds = files.map((f) => seenAs(f.name)), film = kinds.some((k) => k?.startsWith('video/')), alt = (a.alt ?? []) as string[]
  if (letters(String(a.text ?? '')) > MAX_LETTERS) throw new Refused(400, `a post may have ${MAX_LETTERS} letters, this has ${letters(String(a.text))}. Make it shorter, or go on in an answer to it`)
  if (!String(a.text ?? '').trim() && !files.length) throw new Refused(400, 'a post needs a text, pictures or a video')
  if (film ? files.length > 1 || kinds[0] !== 'video/mp4' : files.length > 4 || kinds.some((k) => !k?.startsWith('image/'))) throw new Refused(400, 'give one video (mp4), or up to 4 pictures, in files')
  for (const f of files) if (!sizeOfFile(f) || sizeOfFile(f) > (film ? MAX_FILM : MAX_PICTURE)) throw new Refused(413, film ? 'the video may be up to 300 MB, and not empty' : 'a picture may be up to 2 MB, and not empty. Make it smaller first')
  if (alt.length !== files.length || alt.some((x) => !x.trim())) throw new Refused(400, 'say in alt what is to be seen, once for each file and in their order: people who can’t see it hear that')
  return film
}
async function filmAt(at: At, f: File): Promise<Obj> {
  const s = await session(at), { token } = await ask(at, 'com.atproto.server.getServiceAuth', { q: { aud: `did:web:${new URL(s.home).host.replace(':', '%3A')}`, lxm: 'com.atproto.repo.uploadBlob', exp: String(Math.floor(Date.now() / 1000) + 30 * 60) } })
  const size = sizeOfFile(f), step = 4 * MB
  async function* pieces() { for (let from = 0; from < size; from += step) { const p = partOf(f, from, Math.min(step, size - from)); if (!p.length) throw new Refused(410, `${f.name} is not here any more`); yield p } }
  const r = await fetch(`${BLUESKY.video}/xrpc/app.bsky.video.uploadVideo?${new URLSearchParams({ did: s.did, name: f.name })}`, { method: 'POST', redirect: 'error', signal: at.signal, headers: { authorization: `Bearer ${token}`, 'content-type': 'video/mp4', 'content-length': String(size) }, body: Readable.toWeb(Readable.from(pieces(), { objectMode: false })) as unknown as BodyInit, duplex: 'half' } as RequestInit).catch(() => { throw new Refused(502, 'the connection to Bluesky broke. Nothing was posted') }), first = await said(r)
  let job: Obj = first.jobStatus ?? first
  // one that was put up before is there already, and it says so with the job of then
  if (!r.ok && !(r.status === 409 && job.jobId)) throw new Refused(r.status === 429 ? 429 : 422, `Bluesky did not take the video: ${plain(job.message ?? job.error) || r.status}. Nothing was posted`)
  while (!job.blob) {
    if (job.state === 'JOB_STATE_FAILED') throw new Refused(422, `Bluesky cannot use the video: ${plain(job.message ?? job.error) || 'it gave no reason'}. Nothing was posted`)
    await new Promise((go) => setTimeout(go, BLUESKY.pause))
    at.signal.throwIfAborted()
    const v = await said(await fetch(`${BLUESKY.video}/xrpc/app.bsky.video.getJobStatus?${new URLSearchParams({ jobId: String(job.jobId) })}`, { redirect: 'error', signal: at.signal }))
    if (v.jobStatus) job = v.jobStatus as Obj
  }
  return job.blob as Obj
}

const line = (name: string, value: string): Line[] => [{ name, value }]
export const ON_BLUESKY: Tool[] = [
  { name: 'my_account', about: 'Shows your person’s account: its name, how it describes itself, how many follow it.', looks: true, input: {}, needs: [], async run(_a, at) { const p = await ask(at, 'app.bsky.actor.getProfile', { q: { actor: (await session(at)).did } }); return answerOf({ handle: p.handle, name: p.displayName ?? '', about: p.description ?? '', followers: p.followersCount ?? 0, follows: p.followsCount ?? 0, posts: p.postsCount ?? 0, link: `${PUBLIC}/profile/${p.handle}` }) } },
  { name: 'find_posts', about: 'Shows the newest 30 posts of your person’s account, or of another one, with their likes, answers, reposts and quotes. Bluesky does not count views.', looks: true, input: { account: { type: 'string', description: 'such as robin.bsky.social. Leave it out for your person’s own', maxLength: 253 } }, needs: [],
    async run(a, at) { const v = await ask(at, 'app.bsky.feed.getAuthorFeed', { q: { actor: a.account ? String(a.account).replace(/^@/, '') : (await session(at)).did, limit: '30', filter: 'posts_with_replies' } }); return answerOf({ posts: ((v.feed ?? []) as Obj[]).filter((x) => !x.reason).map((x) => viewOf(x.post)) }) } },
  { name: 'read_answers', about: 'Shows what people answered to a post.', looks: true, input: { post: { type: 'string', description: 'the link of the post', maxLength: 500 } }, needs: ['post'],
    async run(a, at) { const p = await postAt(at, a.post), v = await ask(at, 'app.bsky.feed.getPostThread', { q: { uri: String(p.uri), depth: '1', parentHeight: '0' } }); return answerOf({ post: viewOf(p), answers: ((v.thread?.replies ?? []) as Obj[]).filter((x) => x?.post).slice(0, 100).map((x) => viewOf(x.post)) }) } },
  { name: 'post', about: 'Posts a text of up to 300 letters, also with up to 4 pictures or one video, for everyone to see, or answers a post. Links, #tags and @names in the text work. Your person sees it whole, and it goes out only after their yes.', looks: false, does: 'sends', files: true, large: true, always: true, wants: 'post on Bluesky',
    input: { text: { type: 'string', description: 'up to 300 letters. Only with files it can be left out', maxLength: 3000 }, answers: { type: 'string', description: 'the link of the post this answers. Leave it out for a new post', maxLength: 500 }, alt: { type: 'array', items: { type: 'string', maxLength: 2000 }, maxItems: 4, description: 'with files: what is to be seen in each, for people who can’t see it' }, language: { type: 'string', description: 'of the text, such as en or de', maxLength: 10 } }, needs: [],
    async shows(a, at, files) {
      check(a, files)
      const p = a.answers ? await postAt(at, a.answers) : null
      return { account: [...line('Account', (await session(at)).handle), ...line('Seen by', 'Everyone')], ...(p ? { answers: line('Answers', `${p.author?.handle}: ${plain(p.record?.text)}`) } : {}), language: null }
    },
    async run(a, at, files) {
      const film = check(a, files), alt = (a.alt ?? []) as string[], text = String(a.text ?? '').trim(), s = await session(at), to = a.answers ? await postAt(at, a.answers) : null
      const record: Obj = { $type: 'app.bsky.feed.post', text, createdAt: new Date().toISOString(), facets: await facets(at, text) }
      if (/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(String(a.language ?? ''))) record.langs = [a.language]
      if (to) { const parent = { uri: to.uri, cid: to.cid }; record.reply = { root: to.record?.reply?.root ?? parent, parent } }
      if (film) { const shape = shapeOf(files[0]!); record.embed = { $type: 'app.bsky.embed.video', video: await filmAt(at, files[0]!), alt: alt[0], ...(shape ? { aspectRatio: shape } : {}) } }
      else if (files.length) {
        const images: Obj[] = []
        for (const [i, f] of files.entries()) images.push({ alt: alt[i], image: (await ask(at, 'com.atproto.repo.uploadBlob', { body: partOf(f, 0, sizeOfFile(f)), type: seenAs(f.name)! })).blob })
        record.embed = { $type: 'app.bsky.embed.images', images }
      }
      const made = await ask(at, 'com.atproto.repo.createRecord', { json: { repo: s.did, collection: 'app.bsky.feed.post', record } })
      if (typeof made.uri !== 'string') throw new Unsure(502, 'Bluesky’s answer cannot be read')
      const link = linkOf(s.handle, made.uri)
      return { ...answerOf({ link }), say: link }
    } },
]
export const blueskyPlace = () => 'bsky.app'
export async function tryBluesky(at: At): Promise<string> {
  // what was typed now counts, not the session of before
  forgotten(at, 'session')
  const s = await session(at)
  return `It works, for ${s.handle}.${OURS.test(String(at.values.secret ?? '').trim()) ? '' : ' But this looks like the password of your account. An app password can do less and is taken back by itself: make one at Bluesky under Settings, Privacy and security.'}`
}
