import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { BLUESKY, shapeOf } from '../src/tool-bluesky.ts'
import { world } from './fixtures/tools-world.ts'

const PASS = 'SENTINEL-my-own-password', APP = 'abcd-efgh-ijkl-mnop'
/** The head of a film as a camera writes it: `turned` on its side. */
function mp4(width: number, height: number, turned = false, more = 0): Buffer {
  const box = (name: string, b: Buffer) => { const h = Buffer.alloc(8); h.writeUInt32BE(b.length + 8); h.write(name, 4, 'latin1'); return Buffer.concat([h, b]) }
  const head = (w: number, h: number) => { const b = Buffer.alloc(84); b.writeInt32BE(turned ? 0 : 0x10000, 40); b.writeUInt32BE(w * 65536, 76); b.writeUInt32BE(h * 65536, 80); return box('trak', box('tkhd', b)) }
  return Buffer.concat([box('ftyp', Buffer.from('isom0000')), box('mdat', Buffer.alloc(more, 7)), box('moov', Buffer.concat([head(0, 0), head(width, height)]))])
}
test('the shape of a film comes from its head, also when it was turned', () => {
  const at = (data: Buffer) => shapeOf({ name: 'a.mp4', data })
  assert.deepEqual([at(mp4(1920, 1080)), at(mp4(1920, 1080, true)), at(Buffer.from('nothing at all, only words')), at(Buffer.alloc(40))], [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, null, null])
})

async function sky(t: TestContext) {
  const b = { logins: 0, old: false, records: [] as any[], blobs: [] as string[], film: null as null | { size: number; q: Record<string, string>; auth?: string }, aud: '', asked: 0, bad: false }
  const fail = (res: ServerResponse, status: number, v: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)) }
  const s = createServer((req, res) => void (async () => {
    const parts: Buffer[] = []; for await (const c of req) parts.push(c as Buffer)
    const body = Buffer.concat(parts), u = new URL(req.url!, 'http://x'), q = Object.fromEntries(u.searchParams), what = u.pathname.replace('/xrpc/', ''), give = (v: unknown) => fail(res, 200, v)
    if (what === 'com.atproto.server.createSession') {
      const v = JSON.parse(body.toString()); b.logins++
      if (v.identifier !== 'robin.bsky.social' || ![PASS, APP].includes(v.password)) return fail(res, 401, { error: 'AuthenticationRequired', message: 'Invalid identifier or password' })
      return give({ accessJwt: `SENTINEL-${b.logins}`, refreshJwt: 'SENTINEL-r', did: 'did:plc:robin', handle: 'robin.bsky.social', didDoc: { service: [{ id: '#atproto_pds', serviceEndpoint: at }] } })
    }
    if (what === 'app.bsky.video.uploadVideo') { b.film = { size: body.length, q, auth: req.headers.authorization }; return give({ jobId: 'j1', state: 'JOB_STATE_CREATED' }) }
    if (what === 'app.bsky.video.getJobStatus') return give({ jobStatus: ++b.asked < 3 ? { jobId: 'j1', state: 'JOB_STATE_ENCODING' } : b.bad ? { jobId: 'j1', state: 'JOB_STATE_FAILED', error: 'too long' } : { jobId: 'j1', state: 'JOB_STATE_COMPLETED', blob: { $type: 'blob', ref: 'film' } } })
    if (b.old || req.headers.authorization !== `Bearer SENTINEL-${b.logins}`) { b.old = false; return fail(res, 400, { error: 'ExpiredToken', message: 'Token has expired' }) }
    const post = (id: string, by: string, text: string, more = {}) => ({ uri: `at://did:plc:${by}/app.bsky.feed.post/${id}`, cid: `cid-${id}`, author: { handle: `${by}.bsky.social` }, record: { text, createdAt: '2026-12-30T10:00:00Z', ...more }, likeCount: 4, replyCount: 1, repostCount: 2 })
    if (what === 'app.bsky.actor.getProfile') return give({ handle: 'robin.bsky.social', displayName: 'Robin', followersCount: 12 })
    if (what === 'app.bsky.feed.getAuthorFeed') return give({ feed: [{ post: post('a1', 'robin', 'Hello') }, { reason: {}, post: post('zz', 'moss', 'shared') }] })
    if (what === 'com.atproto.identity.resolveHandle') return /^(moss|robin)\.bsky\.social$/.test(q.handle!) ? give({ did: `did:plc:${q.handle!.split('.')[0]}` }) : fail(res, 400, { error: 'InvalidRequest', message: 'Unable to resolve handle' })
    if (what === 'app.bsky.feed.getPosts') return give({ posts: q.uris === 'at://did:plc:moss/app.bsky.feed.post/m2' ? [post('m2', 'moss', 'What tide clock is it?', { reply: { root: { uri: 'at://root', cid: 'cid-root' } } })] : [] })
    if (what === 'app.bsky.feed.getPostThread') return give({ thread: { replies: [{ post: post('r1', 'pip', 'Nice') }, { notFound: true }] } })
    if (what === 'com.atproto.server.getServiceAuth') { b.aud = q.aud!; return give({ token: 'SENTINEL-film' }) }
    if (what === 'com.atproto.repo.uploadBlob') { b.blobs.push(`${req.headers['content-type']} ${body}`); return give({ blob: { $type: 'blob', ref: `b${b.blobs.length}` } }) }
    if (what === 'com.atproto.repo.createRecord') { b.records.push(JSON.parse(body.toString())); return give({ uri: `at://did:plc:robin/app.bsky.feed.post/n${b.records.length}`, cid: 'c' }) }
    fail(res, 404, { error: 'XRPCNotSupported' })
  })())
  await once(s.listen(0, '127.0.0.1'), 'listening')
  const at = `http://127.0.0.1:${(s.address() as AddressInfo).port}`, was = { ...BLUESKY }
  Object.assign(BLUESKY, { entry: at, video: at, pause: 5 })
  t.after(() => { Object.assign(BLUESKY, was); s.close(); s.closeAllConnections() })
  return { b, at }
}

test('Bluesky: reads without a yes, and posts, answers, pictures and films go out after one', async (t) => {
  const { b, at } = await sky(t), x = await world(t, 'bluesky', { user: '@robin.bsky.social', secret: APP }, 'alone', {}, { patient: 60_000 })
  await x.free()
  assert.deepEqual(await x.test(), { ok: true, say: 'It works, for robin.bsky.social.' })
  assert.equal((await x.use('my_account')).followers, 12)
  const n = b.logins
  // the session ends in between: a new one is opened by itself
  b.old = true
  assert.deepEqual((await x.use('find_posts')).posts, [{ by: 'robin.bsky.social', text: 'Hello', at: '2026-12-30T10:00:00Z', link: 'https://bsky.app/profile/robin.bsky.social/post/a1', numbers: { likes: 4, answers: 1, reposts: 2, quotes: 0 } }])
  assert.equal(b.logins, n + 1)
  const MOSS = 'https://bsky.app/profile/moss.bsky.social/post/m2'
  assert.deepEqual((await x.use('read_answers', { post: MOSS })).answers.map((y: any) => y.text), ['Nice'])
  const pic = (i: number, data = `picture ${i}`) => ({ name: `${i}.jpg`, data: Buffer.from(data).toString('base64') })
  for (const [a, why] of [[{ text: 'x'.repeat(301) }, /may have 300 letters, this has 301/], [{ text: ' ' }, /needs a text/], [{ text: 'a', $files: [pic(1)] }, /say in alt/], [{ text: 'a', alt: ['a', 'b', 'c', 'd'], $files: [1, 2, 3, 4, 5].map((i) => pic(i)) }, /up to 4 pictures/], [{ text: 'a', answers: 'https://example.org/1' }, /give the link of a post/], [{ text: 'a', answers: MOSS.replace('m2', 'm3') }, /no such post/]] as const) await assert.rejects(x.use('post', a), why)
  const say = async (a: object) => { const { waits } = await x.use('post', a), shown = (await x.person('')).asks[0]!.shown!, done = (await x.person(`/${waits}`, { yes: true })).ask; return { shown, done } }

  const text = 'Grüße 🌊 @moss.bsky.social and @nobody.example: https://evoflock.com/docs. #tide', one = await say({ text, answers: MOSS, language: 'en' })
  assert.deepEqual([one.shown.wants, new Set(one.shown.lines.map((l) => `${l.name}: ${l.value}`))], ['post on Bluesky', new Set(['Account: robin.bsky.social', 'Seen by: Everyone', 'Answers: moss.bsky.social: What tide clock is it?', `Text: ${text}`])])
  assert.deepEqual([one.done.state, one.done.say], ['done', 'https://bsky.app/profile/robin.bsky.social/post/n1'])
  const r = b.records[0].record, said = Buffer.from(text)
  assert.deepEqual(r.facets.map((f: any) => [said.subarray(f.index.byteStart, f.index.byteEnd).toString(), f.features[0].uri ?? f.features[0].tag ?? f.features[0].did]), [['https://evoflock.com/docs', 'https://evoflock.com/docs'], ['#tide', 'tide'], ['@moss.bsky.social', 'did:plc:moss']])
  assert.deepEqual([b.records[0].repo, r.langs, r.reply], ['did:plc:robin', ['en'], { root: { uri: 'at://root', cid: 'cid-root' }, parent: { uri: 'at://did:plc:moss/app.bsky.feed.post/m2', cid: 'cid-m2' } }])

  await say({ text: 'Two', alt: ['A clock', 'The sea'], $files: [pic(1), pic(2)] })
  assert.deepEqual([b.blobs, b.records[1].record.embed.images.map((i: any) => [i.alt, i.image.ref])], [['image/jpeg picture 1', 'image/jpeg picture 2'], [['A clock', 'b1'], ['The sea', 'b2']]])

  const clip = mp4(1080, 1920, false, 9_000_000), f = join(x.w.m.root, 'clip.mp4'); writeFileSync(f, clip)
  const film = { alt: ['The tide comes in'], $files: [await x.its.hand(f)] }
  assert.equal((await say(film)).done.state, 'done')
  assert.deepEqual([b.film, b.aud], [{ size: clip.length, q: { did: 'did:plc:robin', name: 'clip.mp4' }, auth: 'Bearer SENTINEL-film' }, `did:web:${new URL(at).host.replace(':', '%3A')}`])
  assert.deepEqual(b.records[2].record.embed, { $type: 'app.bsky.embed.video', video: { $type: 'blob', ref: 'film' }, alt: 'The tide comes in', aspectRatio: { width: 1080, height: 1920 } })
  b.asked = 0; b.bad = true
  const no = (await say({ ...film, $files: [await x.its.hand(f)] })).done
  assert.equal(no.state, 'failed'); assert.equal(b.records.length, 3)
})

test('Bluesky: a wrong password is said when it is tried, and so is the one of the account', async (t) => {
  await sky(t)
  const wrong = await world(t, 'bluesky', { user: 'robin.bsky.social', secret: 'SENTINEL-wrong' })
  const r = await wrong.test()
  assert.equal(r.ok, false); assert.match(r.say, /does not know this name with this password/)
})
test('Bluesky: the password of the account works, but is not what it should be', async (t) => {
  await sky(t)
  const r = await (await world(t, 'bluesky', { user: 'robin.bsky.social', secret: PASS })).test()
  assert.equal(r.ok, true); assert.match(r.say, /password of your account/)
})
