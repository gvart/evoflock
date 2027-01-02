import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { kindOf } from '../src/connection-kinds.ts'
import type { Extension } from '../src/extension.ts'
import { heldFiles } from '../src/held-files.ts'
import { GOOGLE } from '../src/google-sign.ts'
import { BUFFER, together } from '../src/tool-buffer.ts'
import { PAUSE } from '../src/tool-youtube.ts'
import { FOLLOW, rolePages } from '../src/web-roles.ts'
import { PASSWORD } from './fixtures/seed.ts'
import { plain, world, WORD } from './fixtures/tools-world.ts'

const MB = 1024 * 1024
const CLIENT = '482-abc.apps.googleusercontent.com', PASS = 'SENTINEL-client-secret', GRANT = 'SENTINEL-refresh-token'
const all = async (req: IncomingMessage) => { const l: Buffer[] = []; for await (const c of req) l.push(c as Buffer); return Buffer.concat(l) }
const sum = (b: Buffer) => createHash('sha256').update(b).digest('hex')
/** Not the same byte everywhere, so that a piece in the wrong place is seen. */
const film = (n: number) => { const b = Buffer.alloc(n); for (let i = 0; i + 4 <= n; i += 4) b.writeUInt32LE(i, i); return b }

async function server(t: TestContext, answer: (req: IncomingMessage, res: ServerResponse, url: URL) => Promise<unknown>) {
  const s = createServer((req, res) => { void answer(req, res, new URL(req.url!, 'http://x')).then((v) => { if (v !== undefined && !res.writableEnded) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)) } }, () => res.destroy()) })
  await once(s.listen(0, '127.0.0.1'), 'listening')
  t.after(() => { s.close(); s.closeAllConnections() })
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`
}
const fail = (res: ServerResponse, status: number, v: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)) }

async function google(t: TestContext) {
  const g = { tokens: [] as Record<string, string>[], meta: null as any, got: Buffer.alloc(0), pieces: [] as string[], cover: null as Buffer | null, scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly', reports: [] as Record<string, string>[], noNumbers: null as unknown, days: [] as unknown[][], seen: 'private', /** further videos: how many days old, how long, and their views */ more: [] as { id: string; days: number; length: string; views: number }[], young: false, old: false, broken: 0, slow: 0, ended: false, mute: false, made: 'asked', elsewhere: false }
  const at = await server(t, async (req, res, u) => {
    const body = await all(req), bearer = req.headers.authorization
    if (u.pathname === '/token') {
      const q = Object.fromEntries(new URLSearchParams(body.toString())); g.tokens.push(q)
      if (q.client_secret !== PASS) return fail(res, 401, { error: 'invalid_client', error_description: 'SENTINEL' })
      if (g.ended) return fail(res, 400, { error: 'invalid_grant' })
      return { access_token: 'SENTINEL-access', expires_in: 3599, scope: g.scope, ...(q.grant_type === 'authorization_code' ? { refresh_token: GRANT } : {}) }
    }
    if (bearer !== 'Bearer SENTINEL-access') return fail(res, 401, {})
    if (u.pathname === '/api/channels') return { items: [{ id: 'UC1', snippet: { title: 'Tide and Clock', description: 'd' }, statistics: { subscriberCount: '12', viewCount: '340', videoCount: '1' }, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] }
    if (u.pathname === '/api/playlistItems') { assert.equal(u.searchParams.get('playlistId'), 'UU1'); return { items: ['vid1234', ...(g.old ? ['older12'] : []), ...g.more.map((m) => m.id)].map((videoId) => ({ contentDetails: { videoId } })), nextPageToken: 'n2' } }
    if (u.pathname === '/numbers') {
      const q = Object.fromEntries(u.searchParams); g.reports.push(q)
      if (g.noNumbers) return fail(res, 403, g.noNumbers)
      const table = (names: string[], rows: unknown[][]) => ({ columnHeaders: names.map((name) => ({ name })), ...(rows.length ? { rows } : {}) })
      if (g.young) return table([], [])
      // as YouTube gives it: a hundred points; many leave between 7 and 11 seconds, and one part is watched again
      if (q.dimensions === 'elapsedVideoTimeRatio') return table(['elapsedVideoTimeRatio', 'audienceWatchRatio', 'relativeRetentionPerformance'], Array.from({ length: 100 }, (_, i) => [(i + 1) / 100, i < 7 ? 1 - i * 0.005 : i < 11 ? 0.97 - (i - 6) * 0.08 : i === 60 ? 0.75 : 0.6 - i * 0.002, 0.4]))
      if (q.dimensions === 'day') return table(['day', ...q.metrics!.split(',')], g.days)
      if (q.dimensions === 'video') { const n: Record<string, number> = { views: 1204, engagedViews: 1100, estimatedMinutesWatched: 3230, averageViewDuration: 41, averageViewPercentage: 41.234, likes: 30, comments: 4, shares: 5, subscribersGained: 6, subscribersLost: 1 }, l = q.metrics!.split(','); const more = g.more.find((m) => q.filters === `video==${m.id}`); if (more) n.views = more.views; return table(['video', ...l], [[more?.id ?? (q.filters === 'video==older12' ? 'older12' : 'vid1234'), ...l.map((k) => n[k])]]) }
      if (q.dimensions === 'insightTrafficSourceType') return table(['insightTrafficSourceType', 'views', 'estimatedMinutesWatched'], [['YT_SEARCH', 900, 2000], ['SOMETHING_NEW', 304, 1230]])
      if (q.dimensions === 'insightTrafficSourceDetail') return table(['insightTrafficSourceDetail', 'views'], [['tide clock', 700]])
      return table(['views'], [[1204]])
    }
    if (u.pathname === '/api/videos') return { items: u.searchParams.get('id')!.split(',').filter((id) => id !== 'nobody1').map((id) => ({ id, contentDetails: { duration: g.more.find((m) => m.id === id)?.length ?? 'PT1M40S' }, snippet: { title: id === 'older12' ? 'Before' : 'One', channelTitle: 'Tide and Clock', thumbnails: { medium: { url: 'https://i.ytimg.com/vi/x/mqdefault.jpg' } }, channelId: id === 'others1' ? 'UC2' : 'UC1', publishedAt: new Date(Date.now() - (g.more.find((m) => m.id === id)?.days ?? (id === 'older12' ? 40 : 10)) * 86_400_000 - 5000).toISOString() }, status: { privacyStatus: g.seen, uploadStatus: 'processed' }, statistics: { viewCount: '3' }, processingDetails: { processingStatus: 'succeeded' } })) }
    if (u.pathname === '/upload/videos' && req.method === 'POST') { g.meta = { ...JSON.parse(body.toString()), size: Number(req.headers['x-upload-content-length']), type: req.headers['x-upload-content-type'] }; res.writeHead(200, { location: g.elsewhere ? 'http://127.0.0.2:9/x' : `${at}/upload/videos?upload_id=1` }); return void res.end() }
    if (u.pathname === '/upload/videos') {
      if (g.slow) await new Promise((r) => setTimeout(r, g.slow))
      const range = String(req.headers['content-range']); g.pieces.push(range)
      const done = () => { if (g.mute) { res.destroy(); return undefined } return { id: 'vid1234', status: { privacyStatus: g.made === 'asked' ? g.meta.status.privacyStatus : g.made, ...(g.made === 'asked' && g.meta.status.publishAt ? { publishAt: g.meta.status.publishAt } : {}) } } }
      if (range.startsWith('bytes */')) { if (g.got.length === g.meta.size) return done(); res.writeHead(308, g.got.length ? { range: `bytes=0-${g.got.length - 1}` } : {}); return void res.end() }
      const from = Number(/^bytes (\d+)/.exec(range)![1])
      assert.equal(from, g.got.length)
      // a piece that comes only half
      if (g.broken-- > 0) { g.got = Buffer.concat([g.got, body.subarray(0, 256 * 1024)]); return void res.destroy() }
      g.got = Buffer.concat([g.got, body])
      if (g.got.length === g.meta.size) return done()
      res.writeHead(308, { range: `bytes=0-${g.got.length - 1}` }); return void res.end()
    }
    if (u.pathname === '/upload/thumbnails/set') { g.cover = body; return {} }
    return fail(res, 404, {})
  })
  const was = { ...GOOGLE }, pause = PAUSE.ms
  Object.assign(GOOGLE, { token: `${at}/token`, revoke: `${at}/revoke`, api: `${at}/api`, upload: `${at}/upload`, numbers: `${at}/numbers` }); PAUSE.ms = 5
  t.after(() => { Object.assign(GOOGLE, was); PAUSE.ms = pause })
  return g
}
/** A channel that is signed in, given to creature 2. */
async function tube(t: TestContext, may = 'ask', more: { patient?: number } = {}) {
  const g = await google(t), x = await world(t, 'youtube', { client: CLIENT, pass: PASS }, may, {}, more)
  const sign = async (q: Record<string, string> = { code: 'SENTINEL-code' }, port: number | null = 8080) => {
    const r = await x.send({ do: 'connection-sign', id: x.id, port }), u = new URL(r.connect!.url!)
    return { u, end: () => x.w.m.s.handle({ do: 'connection-signed', address: `${u.searchParams.get('redirect_uri')}?${new URLSearchParams({ state: u.searchParams.get('state')!, ...q })}` }) }
  }
  const file = (name: string, data: Buffer) => { const f = join(x.w.m.root, name); writeFileSync(f, data); return f }
  const until = async (id: string) => { for (let i = 0; ; i++) { const a = (await x.person('')).asks.find((y) => y.id === id)!; if (a.state !== 'running') return a; if (i > 200) throw new Error('it never ends'); await new Promise((r) => setTimeout(r, 20)) } }
  return { ...x, g, sign, file, until, held: () => { try { return readdirSync(join(x.w.m.root, 'files')) } catch { return [] } } }
}
/** Every read of an extension that comes with the app finds what it picks in what the tools really answer. */
async function fills(extension: string, use: (tool: string, input?: object) => Promise<any>, known: Record<string, string>) {
  const p = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'extensions', extension, 'evoflock-extension.json'), 'utf8')) as Extension
  assert.equal(p.connect.sign === 'app' && p.guide, p.connect.sign === 'app' && kindOf(p.connect.kind)!.guide, 'agents are told the same')
  const at = (v: any, path: string) => path.split('.').reduce((o, k) => o?.[k], v)
  for (const [name, r] of Object.entries(p.reads!)) for (const read of [r].flat()) {
    const v = await use(read.tool!, Object.fromEntries(Object.entries(read.input ?? {}).map(([k, x]) => [k, typeof x === 'string' ? x.replace(/\{(\w+)\}/g, (_, n: string) => known[n]!) : x])))
    const from = read.items ? at(v, read.items) as any[] : [v]
    assert.ok(from.length, `${name} has something`)
    for (const [k, path] of Object.entries(read.pick)) assert.ok(from.some((x) => at(x, path) !== undefined), `${name}.${k}: ${path}`)
  }
}
const SAID = { title: 'How a tide clock works', description: 'Here is why.', tags: ['tide', 'clock work'], made_with_ai: true, made_for_kids: false }

test('YouTube: a person signs in at Google with their own key, and nothing of it is ever shown', async (t) => {
  const x = await tube(t)
  await assert.rejects(x.use('my_channel'), /nobody has signed in at Google yet/)
  assert.match((await x.test()).say, /Nobody has signed in at Google yet/)
  const a = await x.sign(), q = a.u.searchParams
  assert.deepEqual([a.u.origin, q.get('redirect_uri'), q.get('client_id'), q.get('access_type'), q.get('prompt'), q.get('code_challenge_method')], ['https://accounts.google.com', 'http://127.0.0.1:8080/auth/google', CLIENT, 'offline', 'consent', 'S256'])
  assert.ok(!a.u.href.includes('SENTINEL'))
  const b = await x.sign()
  assert.match((await a.end()).error!, /another one was started after it/)
  assert.equal((await b.end()).ok, true)
  const t0 = x.g.tokens[0]!
  assert.equal(createHash('sha256').update(t0.code_verifier!).digest('base64url'), b.u.searchParams.get('code_challenge'))
  assert.deepEqual([t0.grant_type, t0.code, t0.redirect_uri], ['authorization_code', 'SENTINEL-code', 'http://127.0.0.1:8080/auth/google'])
  assert.match((await b.end()).error!, /This sign-in is over/)
  const c = (await x.send({ do: 'connection-list' })).connect!.connections![0]!
  assert.deepEqual([c.signs, c.always, c.values], ['google', true, { client: CLIENT, pass: { set: true, end: 'cret' }, grant: { set: true, end: null } }])
  assert.deepEqual(await x.test(), { ok: true, say: 'It works. The channel is “Tide and Clock”.' })
  assert.deepEqual(await x.use('my_channel'), { name: 'Tide and Clock', link: 'https://www.youtube.com/channel/UC1', about: 'd', subscribers: 12, views: 340, videos: 1 })
  const l = await x.use('find_videos')
  assert.deepEqual([l.next, l.videos[0].link, l.videos[0].visibility, l.videos[0].processing], ['n2', 'https://youtu.be/vid1234', 'private', 'succeeded'])
  // on another computer the browser comes to nowhere, and its address is pasted
  assert.match((await x.sign({ code: 'c' }, null)).u.searchParams.get('redirect_uri')!, /^http:\/\/127\.0\.0\.1:1456\/auth\/google$/)
  assert.match((await x.send({ do: 'connection-signed', address: 'https://example.com/?state=1' })).error!, /Paste the whole address/)
})

test('YouTube: what goes wrong with the sign-in is said, and it ends with a changed key', async (t) => {
  const x = await tube(t)
  assert.match((await (await x.sign({ error: 'access_denied' })).end()).error!, /You said no on Google/)
  x.g.scope = 'https://www.googleapis.com/auth/youtube.readonly'
  assert.match((await (await x.sign()).end()).error!, /tick all three boxes/)
  x.g.scope += ' https://www.googleapis.com/auth/youtube.upload'
  assert.match((await (await x.sign()).end()).error!, /tick all three boxes/)
  x.g.scope += ' https://www.googleapis.com/auth/yt-analytics.readonly'
  assert.equal((await (await x.sign()).end()).ok, true)
  assert.match((await x.send({ do: 'connection-change', id: x.id, set: { values: { grant: 'typed in' } } })).error!, /cannot be typed in/)
  const has = async () => (await x.send({ do: 'connection-list' })).connect!.connections![0]!.values.grant !== undefined
  assert.equal((await x.send({ do: 'connection-change', id: x.id, set: { name: 'Mine', values: {} } })).ok, true)
  assert.equal(await has(), true)
  assert.match((await x.send({ do: 'connection-change', id: x.id, set: { values: { client: 'nobody@example.org' } } })).connect!.wrong!.client!, /not a Client ID/)
  // begun with one key, ended with another
  const s = await x.sign()
  assert.equal((await x.send({ do: 'connection-change', id: x.id, set: { values: { client: `9${CLIENT}` } } })).ok, true)
  assert.equal(await has(), false)
  assert.match((await s.end()).error!, /changed meanwhile/)
  assert.equal((await (await x.sign()).end()).ok, true)
  x.g.ended = true
  await assert.rejects(x.use('my_channel'), /sign-in at Google has ended/)
})

test('YouTube: how long people watch, where they leave and how they came, without a yes', async (t) => {
  const x = await tube(t)
  assert.match((await x.sign()).u.searchParams.get('scope')!, /yt-analytics\.readonly/)
  await (await x.sign()).end()
  const n = await x.use('video_numbers'), v = n.videos[0]
  assert.deepEqual([v.id, v.days_old, v.length, v.views, v.engaged_views, v.minutes_watched, v.watched_on_average, v.percent_watched_on_average, v.shares, v.subscribers_won, v.subscribers_lost], ['vid1234', 10, '1:40', 1204, 1100, 3230, '0:41', 41.2, 5, 6, 1])
  const ago = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10), q = x.g.reports.at(-1)!
  assert.deepEqual([q.ids, q.filters, q.startDate, q.endDate], ['channel==MINE', 'video==vid1234', ago(11), ago(0)])
  await x.use('video_numbers', { ids: ['vid1234', 'others1'], days: 7 })
  assert.deepEqual([x.g.reports.at(-1)!.filters, x.g.reports.at(-1)!.startDate], ['video==vid1234', ago(7)], 'only what is on this channel')
  const w = await x.use('where_viewers_leave', { id: 'vid1234' })
  assert.deepEqual(w.percent_still_watching, { after_3_seconds: 99, after_30_seconds: 54.2, halfway: 50.2, at_the_end: 40.2 })
  assert.deepEqual(w.most_leave, [{ from: '0:07', to: '0:12', percent_of_views: 39.2 }], 'the fall after a part that is watched again is nobody leaving')
  assert.deepEqual(w.watched_again, [{ from: '1:00', to: '1:01', percent_of_views: 26.8 }])
  assert.ok(w.curve.length <= 25 && w.curve.at(-1).at === '1:40', 'short enough to read')
  assert.equal(w.curve[0].against_others, 0.4)
  const c = await x.use('how_viewers_came', { id: 'vid1234' })
  assert.deepEqual([c.came_by, c.searched_for], [[{ by: 'YouTube’s search', views: 900, minutes_watched: 2000 }, { by: 'something new', views: 304, minutes_watched: 1230 }], [{ words: 'tide clock', views: 700 }]])
  assert.equal(x.g.reports.at(-1)!.filters, 'video==vid1234;insightTrafficSourceType==YT_SEARCH')
  assert.equal((await x.use('how_viewers_came')).from, ago(28))
  for (const id of ['nobody1', 'others1']) await assert.rejects(x.use('where_viewers_leave', { id }), /no such video on this channel/)
  for (const id of ['a,b,c,d', 'vid1234;country==US']) await assert.rejects(x.use('where_viewers_leave', { id }), /must be the id|at most 20/)
  await assert.rejects(x.use('video_numbers', { ids: ['vid1;a==b'] }), /must be ids/)
  x.g.young = true
  assert.match((await x.use('where_viewers_leave', { id: 'vid1234' })).note, /two to three days late/)
  assert.equal((await x.use('video_numbers')).videos[0].note, 'no numbers yet')
  assert.match((await x.use('how_viewers_came')).note, /no numbers/)
  assert.equal((await x.person('')).asks.length, 0, 'looking needs no yes')
})

test('YouTube: one video at a glance, the channel beside the weeks before, and videos old enough to look at', async (t) => {
  const x = await tube(t)
  await (await x.sign()).end()
  const v = await x.use('one_video', { id: 'vid1234' })
  assert.deepEqual([v.yours, v.link, v.length, v.most_leave, v.percent_who_left_there, v.minutes_watched, v.curve.at(-1)], [true, 'https://youtu.be/vid1234', '1:40', '0:07-0:12', 39.2, 3230, { at: '1:40', value: 40.2 }])
  const before = x.g.reports.length, other = await x.use('one_video', { id: 'others1' })
  assert.deepEqual([other.yours, 'curve' in other, x.g.reports.length], [false, false, before], 'nobody else’s numbers are asked for')
  await assert.rejects(x.use('one_video', { id: 'nobody1' }), /no such video/)
  await assert.rejects(x.use('one_video', { id: 'vid1;a==b' }), /must be the id/)
  const day = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10)
  x.g.days = [[day(3), 100, 120, 5, 1], [day(30), 80, 60, 2, 0], [day(31), 40, 60, 1, 3]]
  const c = await x.use('channel_numbers')
  assert.deepEqual([c.from, c.to, c.views, c.hours_watched, c.subscribers_won, c.before], [day(30), day(3), 180, 3, 6, { views: 40, hours_watched: 1, subscribers_won: -2 }])
  assert.deepEqual([c.per_day.length, c.per_day[0], c.per_day[1].value, c.per_day.at(-1)], [28, { at: day(30), value: 80 }, 0, { at: day(3), value: 100 }])
  assert.equal((await x.use('video_numbers', { days_old: 3 })).videos.length, 0, 'it is private')
  x.g.seen = 'public'
  assert.equal((await x.use('video_numbers', { days_old: 3 })).videos.length, 1)
  assert.equal((await x.use('video_numbers', { days_old: 11 })).videos.length, 0)
  assert.deepEqual([(await x.use('find_videos', { words: 'ONE' })).videos.length, (await x.use('find_videos', { words: 'one two' })).videos.length], [1, 0])
  x.g.old = true
  const two = (await x.use('one_video', { id: 'vid1234' })).before, asked = x.g.reports.find((q) => q.filters === 'video==older12' && q.dimensions === 'video')!
  assert.deepEqual([two.title, two.views_at_the_same_age, two.curve.length > 5], ['Before', 1204, true])
  assert.deepEqual([asked.startDate, asked.endDate], [day(41), day(30)], 'both as old as the newer one is now')
  await fills('youtube', x.use, { id: 'vid1234', q: 'one' })
  x.g.noNumbers = { error: { errors: [{ reason: 'accessNotConfigured' }] } }
  const bare = await x.use('one_video', { id: 'vid1234' })
  assert.deepEqual([bare.title, bare.curve], ['One', []]); assert.match(bare.note, /could not be read/)
})

test('YouTube: videos are put side by side in their own first days, against what is usual', async (t) => {
  const x = await tube(t)
  await (await x.sign()).end()
  assert.match((await x.use('compare_videos', { days: 3 })).note, /^Each video/, 'a private one is not there')
  x.g.seen = 'public'; x.g.reports = []
  x.g.more = [{ id: 'long001', days: 30, length: 'PT8M', views: 400 }, { id: 'long002', days: 60, length: 'PT9M', views: 1000 }, { id: 'long003', days: 90, length: 'PT10M', views: 500 }, { id: 'new0001', days: 9, length: 'PT8M', views: 9 }]
  const r = await x.use('compare_videos'), day = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10)
  assert.deepEqual(r.videos.map((v: any) => [v.id, v.kind, v.views, v.views_against_usual]), [['vid1234', 'short', 1204, undefined], ['long002', 'long', 1000, 2], ['long003', 'long', 500, 1], ['long001', 'long', 400, 0.8]])
  assert.deepEqual(r.usual, { long: { videos: 3, views: 500, percent_watched_on_average: 41.2, percent_still_there_after_30_seconds: 97.5, subscribers_won: 6 } })
  assert.match(r.note, /^One video is left out: not 10 days old yet/)
  assert.deepEqual(x.g.reports.filter((q) => q.filters === 'video==long002').map((q) => [q.startDate, q.endDate]), [[day(61), day(53)], [day(61), day(53)]])
  const n = x.g.reports.length
  await x.use('compare_videos')
  assert.equal(x.g.reports.length, n, 'asked once')
  await assert.rejects(x.use('compare_videos', { ids: ['vid1;a==b'] }), /must be ids/)
})

test('YouTube: without the numbers the channel still works, and it is said what is missing', async (t) => {
  const x = await tube(t)
  await (await x.sign()).end()
  for (const [no, why] of [[{ error: { message: 'x', details: [{ reason: 'SERVICE_DISABLED' }] } }, /“YouTube Analytics API” is not switched on/], [{ error: { errors: [{ reason: 'accessNotConfigured' }] } }, /“YouTube Analytics API” is not switched on/], [{ error: { details: [{ reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }] } }, /signs in again/], [{ error: { errors: [{ reason: 'insufficientPermissions' }] } }, /signs in again/]] as const) {
    x.g.noNumbers = no
    const r = await x.test(); assert.equal(r.ok, true); assert.match(r.say, /^It works\. The channel is “Tide and Clock”\. How long people watch can’t be seen yet: /); assert.match(r.say, why)
    await assert.rejects(x.use('video_numbers'), why)
  }
  assert.equal((await x.use('find_videos')).videos.length, 1)
})

test('YouTube: a video always waits for a yes, is shown as it is, and that very file goes up, also over a bad line', async (t) => {
  const x = await tube(t, 'alone', { patient: 60_000 })
  await (await x.sign()).end(); await x.free()
  const v = film(20 * MB + 5), f = await x.its.hand(x.file('tide.mp4', v))
  assert.match(f.held, /^f[0-9a-f]{24}$/)
  assert.deepEqual(await x.its.hand(x.file('tide.mp4', v)), f, 'the same file is kept once')
  const files = [f, { name: 'cover.png', data: Buffer.from('a picture').toString('base64') }]
  for (const [bad, why] of [[{ ...SAID, title: 'a <b>' }, /no < or >/], [{ ...SAID, visibility: 'friends' }, /private, unlisted or public/], [{ ...SAID, tags: Array(8).fill('x'.repeat(70)) }, /tags are too long/], [{ title: 'x', made_with_ai: true }, /needs made_for_kids/]] as const) await assert.rejects(x.use('upload_video', { ...bad, $files: files }), why)
  await assert.rejects(x.use('upload_video', { ...SAID }), /give one video/)
  await assert.rejects(x.use('upload_video', { ...SAID, $files: [{ name: 'a.mp4', held: `f${'0'.repeat(24)}` }] }), /not here any more/)
  // it may act alone here, and still it waits
  const { waits } = await x.use('upload_video', { ...SAID, $files: files })
  assert.match(waits, /^c/)
  assert.equal(x.g.meta, null)
  const a = (await x.person('')).asks[0]!
  assert.deepEqual([a.shown!.wants, a.does], ['put a video on YouTube', 'sends'])
  assert.deepEqual(new Set(a.shown!.lines.map((l) => `${l.name}: ${l.value}`)), new Set(['Channel: Tide and Clock', `Title: ${SAID.title}`, 'Seen by: Only you', 'Description: Here is why.', 'Tags: tide, clock work', 'Made with AI: Yes, and YouTube is told', 'Made for children: No', 'File: tide.mp4, 21.0 MB', 'File: cover.png, 9 bytes']))
  assert.deepEqual(a.shown!.files, [{ n: 0, name: 'tide.mp4', type: 'video/mp4', size: v.length }, { n: 1, name: 'cover.png', type: 'image/png', size: 9 }])
  const piece = async (n: number, from: number) => { const r = await fetch(`http://127.0.0.1:${x.relay.port}/asks/${waits}/file/${n}?from=${from}`, { headers: { authorization: `Bearer ${WORD}` } }); return { status: r.status, ...await r.json() as { size: number; data: string } } }
  const p = await piece(0, 19 * MB + 3)
  assert.deepEqual([p.size, sum(Buffer.from(p.data, 'base64'))], [v.length, sum(v.subarray(19 * MB + 3, 20 * MB + 3))])
  assert.equal(Buffer.from((await piece(1, 0)).data, 'base64').toString(), 'a picture')
  assert.equal((await piece(2, 0)).status, 404)
  x.g.broken = 2
  const done = (await x.person(`/${waits}`, { yes: true })).ask
  assert.deepEqual([done.state, done.say], ['done', 'https://youtu.be/vid1234 (only you can see it)'])
  assert.equal(sum(x.g.got), sum(v))
  assert.equal(x.g.cover!.toString(), 'a picture')
  assert.deepEqual(x.g.meta, { snippet: { title: SAID.title, description: SAID.description, tags: SAID.tags }, status: { privacyStatus: 'private', selfDeclaredMadeForKids: false, containsSyntheticMedia: true }, size: v.length, type: 'video/mp4' })
  const its = await x.its.answer(waits); plain(its)
  assert.deepEqual(JSON.parse(Buffer.from(its.answer!.body, 'base64').toString()).link, 'https://youtu.be/vid1234')
  assert.deepEqual(x.held(), [], 'nothing is kept once it is up')
})

test('YouTube: a video goes up now and is seen by everyone from the time it says', async (t) => {
  const x = await tube(t, 'ask', { patient: 60_000 })
  await (await x.sign()).end()
  const f = await x.its.hand(x.file('tide.mp4', film(2000))), at = Math.floor(Date.now() / 60_000) * 60_000 + 3 * 86_400_000, put = async (more: object) => x.use('upload_video', { ...SAID, ...more, $files: [f] })
  for (const [bad, why] of [[{ publish_at: '2026-01-01T10:00Z' }, /publish_at is over/], [{ publish_at: '2099-01-01' }, /a day and a time/], [{ publish_at: 'tomorrow' }, /a day and a time/], [{ publish_at: '2099-01-01T10:00Z', visibility: 'unlisted' }, /leave out visibility/]] as const) await assert.rejects(put(bad), why)
  const one = (await put({ publish_at: new Date(at).toISOString() })).waits as string
  assert.match((await x.person('')).asks[0]!.shown!.lines.find((l) => l.name === 'Seen by')!.value, /^Everyone from \d{4}-\d\d-\d\d, \d\d:\d\d, until then only you$/)
  assert.match((await x.person(`/${one}`, { yes: true })).ask.say!, /only you can see it until \d{4}-\d\d-\d\d, \d\d:\d\d, then everyone/)
  assert.deepEqual([x.g.meta.status.privacyStatus, x.g.meta.status.publishAt], ['private', new Date(at).toISOString()])
  const a = JSON.parse(Buffer.from((await x.its.answer(one)).answer!.body, 'base64').toString())
  assert.equal(Date.parse(a.everyone_sees_it_from), at); assert.equal(a.note, undefined)
})

test('YouTube: a long upload goes on after the yes; one that broke at its very end is not called undone', async (t) => {
  const x = await tube(t, 'ask', { patient: 30 })
  await (await x.sign()).end()
  const put = async (n: number, more: object = {}) => { const f = await x.its.hand(x.file(`v${n}.mp4`, film(4 * MB + n * 4))); x.g.got = Buffer.alloc(0); return (await x.use('upload_video', { ...SAID, ...more, $files: [f] })).waits as string }
  x.g.slow = 150; x.g.made = 'private'
  const one = await put(1, { visibility: 'public' })
  assert.equal((await x.person('')).asks[0]!.shown!.lines.find((l) => l.name === 'Seen by')!.value, 'Everyone')
  assert.equal((await x.person(`/${one}`, { yes: true })).ask.state, 'running')
  assert.equal((await x.until(one)).say, 'https://youtu.be/vid1234 (only you can see it)', 'as YouTube made it, not as it was asked')
  x.g.slow = 0; x.g.mute = true
  const two = await put(2)
  await x.person(`/${two}`, { yes: true })
  const r = await x.until(two)
  assert.equal(r.state, 'failed'); assert.match(r.say!, /It may have been done, or not/)
  x.g.mute = false; x.g.elsewhere = true
  const three = await put(3)
  await x.person(`/${three}`, { yes: true })
  assert.match((await x.until(three)).say!, /gave no address for the video/)
  const four = await put(4)
  assert.equal((await x.person(`/${four}`, { yes: false })).ask.state, 'no')
  assert.deepEqual(x.held(), [], 'a no takes the file away')
})

test('large files: only for who may, within limits, and gone when nothing waits for them', async (t) => {
  const x = await tube(t)
  const send = (q: string, body: Buffer, token?: string) => fetch(`http://127.0.0.1:${x.relay.port}/connections/files?${q}`, { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: new Uint8Array(body) })
  assert.equal((await send('name=a.mp4&size=3', Buffer.from('abc'))).status, 401)
  await assert.rejects(x.use('my_channel', { $files: [await x.its.hand(x.file('a.mp4', film(8)))] }), /takes no files/)
  let time = 1000
  const kept = new Set<string>(), h = heldFiles(join(x.w.m.root, 'h'), () => kept, () => time, { one: 10, own: 15, all: 20 })
  const req = (b: string) => Object.assign(Readable.from([Buffer.from(b)]), {}) as unknown as IncomingMessage, me = { creature: 2, mark: 'm' }
  await assert.rejects(h.take(req('x'.repeat(11)), me, 'a', 11), /up to 0 MB/)
  await assert.rejects(h.take(req('abc'), me, 'a', 5), /did not come whole/)
  await assert.rejects(h.take(req('abcdef'), me, 'a', 3), /longer than was said/)
  const a = await h.take(req('0123456789'), me, '../a.mp4', 10)
  assert.equal(a.name, '.._a.mp4')
  assert.equal(h.find(3, a.id), null, 'nobody else has it')
  kept.add(a.id); time += 11 * 60_000
  await assert.rejects(h.take(req('0123456789'), me, 'b', 10), /wait for a yes/)
  h.done([a.id]); assert.ok(h.find(2, a.id), 'something waits for it')
  kept.clear()
  const b = await h.take(req('0123456789'), me, 'b', 10)
  assert.equal(h.find(2, a.id), null); assert.ok(h.find(2, b.id))
  time += 25 * 3_600_000; h.sweep(); assert.equal(h.find(2, b.id), null)
})

async function buffer(t: TestContext) {
  const b = { out: [] as any[], plan: [] as any[], asked: 0, posts: [] as any[], files: [] as { name: string; organization: string; data: Buffer }[], channels: [{ id: 'ch1', name: 'tide', displayName: 'Tide', service: 'instagram' }, { id: 'ch2', name: 'tidetok', service: 'tiktok' }, { id: 'ch3', name: 'x', service: 'twitter' }, { id: 'ch4', name: 'gone', service: 'tiktok', isDisconnected: true }] as any[], notReady: 0, state: 'sent', lost: 0, numbers: 'yes' as 'yes' | 'not yet' | 'no' }
  let open: { size: number; name: string; organization: string; data: Buffer } | null = null
  const about = (req: IncomingMessage) => { const m = Object.fromEntries(String(req.headers['upload-metadata']).split(',').map((x) => x.split(' ')).map(([k, v]) => [k, Buffer.from(v!, 'base64').toString()])); return { size: Number(req.headers['upload-length']), name: m.filename!, organization: m.organizationId! } }
  const at = await server(t, async (req, res, u) => {
    const body = await all(req)
    if (req.headers.authorization !== 'Bearer SENTINEL-buffer-key') return fail(res, 401, { errors: [{ message: 'SENTINEL-buffer-key is wrong' }] })
    const asset = (f: { name: string; organization: string; data: Buffer }) => { b.files.push(f); return { id: `as${b.files.length}`, status: b.notReady ? 'processing' : 'ready' } }
    if (u.pathname === '/uploads' && req.headers['content-type'] === 'application/offset+octet-stream') { const f = about(req); assert.equal(f.size, body.length); fail(res, 201, asset({ ...f, data: body })); return undefined }
    if (u.pathname === '/uploads') { open = { ...about(req), data: Buffer.alloc(0) }; res.writeHead(201, { location: '/uploads/1' }); return void res.end() }
    if (u.pathname === '/uploads/1' && req.method === 'HEAD') { res.writeHead(200, { 'upload-offset': String(open!.data.length) }); return void res.end() }
    if (u.pathname === '/uploads/1') {
      assert.equal(Number(req.headers['upload-offset']), open!.data.length)
      if (b.lost-- > 0) return fail(res, 500, {})
      open!.data = Buffer.concat([open!.data, body])
      if (open!.data.length < open!.size) { res.writeHead(204, { 'upload-offset': String(open!.data.length) }); return void res.end() }
      return asset(open!)
    }
    const { query, variables: { i } = {} as any } = JSON.parse(body.toString())
    if (query.includes('account {')) return { data: { account: { organizations: [{ id: 'org1' }] } } }
    if (query.includes('channels(')) { assert.equal(i.organizationId, 'org1'); return { data: { channels: b.channels } } }
    if (query.includes('createPost(')) {
      if (b.notReady && b.notReady-- > 1) return { data: { createPost: { __typename: 'InvalidInputError', message: 'asset is still processing' } } }
      b.posts.push(i); return { data: { createPost: { __typename: 'PostActionSuccess', post: { id: `p${b.posts.length}` } } } }
    }
    if (query.includes('plan: posts(')) { b.asked++; const nodes = (l: any[]) => ({ edges: l.map((node) => ({ node })) }); return { data: { out: nodes(b.out), plan: nodes(b.plan) } } }
    if (query.includes('metrics') && b.numbers === 'no') return { errors: [{ message: 'metrics are not for this key' }] }
    const said = !query.includes('metrics') ? {} : b.numbers === 'yes' ? { metricsUpdatedAt: '2026-12-29T04:00:00Z', metrics: [{ type: 'views', value: 3310, unit: 'count' }, { type: 'averageTimeWatched', value: 7.4567, unit: 'count' }, { type: 'engagementRate', value: 4.25, unit: 'percentage' }] } : { metricsUpdatedAt: null, metrics: null }
    if (query.includes('posts(')) return { data: { posts: { edges: b.posts.map((p, n) => ({ node: { id: `p${n + 1}`, status: b.state, text: p.text, ...said, ...(b.state === 'sent' ? { externalLink: 'https://www.instagram.com/reel/1' } : { error: { message: 'the video is too long' } }) } })).reverse() } } }
    return fail(res, 400, {})
  })
  const was = { ...BUFFER }
  Object.assign(BUFFER, { api: at, files: `${at}/uploads`, pause: 5 }); t.after(() => { Object.assign(BUFFER, was) })
  return b
}

test('Instagram and TikTok: through Buffer, each post after a yes, with its files handed over whole', async (t) => {
  const b = await buffer(t), x = await world(t, 'buffer', { secret: 'SENTINEL-buffer-key' }, 'alone', {}, { patient: 60_000 })
  await x.free()
  assert.deepEqual(await x.test(), { ok: true, say: 'It works. You can post to Tide on Instagram, tidetok on TikTok, gone on TikTok.' })
  assert.deepEqual((await x.use('list_accounts')).accounts, [{ id: 'ch1', name: 'Tide', on: 'Instagram' }, { id: 'ch2', name: 'tidetok', on: 'TikTok' }, { id: 'ch4', name: 'gone', on: 'TikTok', trouble: 'it has to be connected again at Buffer' }])
  const file = (name: string, data: Buffer) => { const f = join(x.w.m.root, name); writeFileSync(f, data); return f }, pic = (n: number) => ({ name: `${n}.jpg`, data: Buffer.from(`picture ${n}`).toString('base64') })
  const v = film(33 * MB), clip = await x.its.hand(file('clip.mp4', v))
  for (const [a, why] of [[{ account: 'ch3', $files: [clip] }, /no such account/], [{ account: 'ch4', $files: [clip] }, /connected again at Buffer/], [{ account: 'ch1' }, /give one video/], [{ account: 'ch1', $files: [clip, pic(1)] }, /give one video/], [{ account: 'ch1', as: 'post', $files: [clip] }, /a reel or a story/], [{ account: 'ch2', as: 'story', $files: [clip] }, /only for Instagram/]] as const) await assert.rejects(x.use('post', { made_with_ai: true, ...a }), why)
  const { waits } = await x.use('post', { account: 'ch1', text: 'A tide clock #tide', made_with_ai: true, $files: [clip] })
  const a = (await x.person('')).asks[0]!
  assert.deepEqual([a.shown!.wants, new Set(a.shown!.lines.map((l) => `${l.name}: ${l.value}`))], ['post on Instagram or TikTok', new Set(['Account: Tide on Instagram', 'Seen by: Everyone', 'As: reel', 'Text: A tide clock #tide', 'Made with AI: Yes, and Instagram is told', 'File: clip.mp4, 34.6 MB'])])
  assert.equal(b.files.length + b.posts.length, 0)
  b.lost = 1; b.notReady = 3
  const done = (await x.person(`/${waits}`, { yes: true })).ask
  assert.deepEqual([done.state, done.say], ['done', 'https://www.instagram.com/reel/1'])
  assert.deepEqual([b.files[0]!.name, b.files[0]!.organization, sum(b.files[0]!.data)], ['clip.mp4', 'org1', sum(v)])
  assert.deepEqual(b.posts, [{ channelId: 'ch1', text: 'A tide clock #tide', schedulingType: 'automatic', mode: 'shareNow', needsApproval: false, aiAssisted: true, assets: [{ video: { id: 'as1' } }], metadata: { instagram: { type: 'reel', shouldShareToFeed: true, isAiGenerated: true } } }])
  assert.deepEqual((await x.use('find_posts', { account: 'ch1' })).posts[0].numbers, { views: 3310, seconds_watched_on_average: 7.5, percent_who_reacted: 4.3, as_of: '2026-12-29T04:00:00Z' })
  b.numbers = 'not yet'
  assert.equal((await x.use('find_posts', { account: 'ch1' })).posts[0].numbers, null)
  b.numbers = 'no'
  const bare = await x.use('find_posts', { account: 'ch1' })
  assert.deepEqual([bare.posts[0].link, 'numbers' in bare.posts[0]], ['https://www.instagram.com/reel/1', false]); assert.match(bare.note, /could not be read: Buffer said no: metrics are not for this key/)
  // pictures on TikTok, which it does not take
  b.state = 'error'
  const two = (await x.use('post', { account: 'ch2', made_with_ai: false, $files: [pic(1), pic(2)] })).waits
  const no = (await x.person(`/${two}`, { yes: true })).ask
  assert.deepEqual([no.state, no.say], ['failed', 'tidetok on TikTok did not take it: the video is too long'])
  assert.deepEqual([b.posts[1].assets, b.posts[1].metadata, b.files.length], [[{ image: { id: 'as2' } }, { image: { id: 'as3' } }], { tiktok: { isAiGenerated: false } }, 3])
  assert.equal((await x.use('find_posts', { account: 'ch1' })).posts[0].error, 'the video is too long')
  // one that is planned: Buffer posts it then
  await assert.rejects(x.use('post', { account: 'ch2', made_with_ai: false, publish_at: '2026-01-01T10:00Z', $files: [pic(3)] }), /publish_at is over/)
  const later = new Date(Math.floor(Date.now() / 60_000) * 60_000 + 2 * 86_400_000).toISOString(), three = (await x.use('post', { account: 'ch2', made_with_ai: false, publish_at: later, $files: [pic(3)] })).waits
  assert.match((await x.person('')).asks.find((y) => y.id === three)!.shown!.lines.find((l) => l.name === 'Seen by')!.value, /^Everyone from \d{4}-\d\d-\d\d, \d\d:\d\d$/)
  assert.match((await x.person(`/${three}`, { yes: true })).ask.say!, /^planned for \d{4}-\d\d-\d\d, \d\d:\d\d on tidetok on TikTok$/)
  assert.deepEqual(((p: any) => [p.mode, p.dueAt, p.schedulingType])(b.posts[2]), ['customScheduled', later, 'automatic'])
})

test('Instagram and TikTok: one post on two accounts is one, and all parts of the app ask Buffer once', async (t) => {
  const b = await buffer(t), x = await world(t, 'buffer', { secret: 'SENTINEL-buffer-key' }, 'look')
  const ago = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString(), n = (views: number) => ({ metricsUpdatedAt: ago(0), metrics: [{ type: 'views', value: views }, { type: 'averageTimeWatched', value: 7 }] })
  b.out = [
    { id: 'a1', status: 'sent', channelId: 'ch1', text: 'Low tide in one minute #reels', sentAt: ago(2), externalLink: 'https://www.instagram.com/reel/Cx_1-a/', assets: [{ thumbnail: 'https://files.example/a.jpg' }], ...n(100) },
    { id: 'a2', status: 'sent', channelId: 'ch2', text: 'Low tide in one minute #fyp', sentAt: ago(1.5), externalLink: 'https://www.tiktok.com/@tide/video/73', ...n(300) },
    { id: 'a3', status: 'sent', channelId: 'ch1', text: 'Low tide in one minute', sentAt: ago(20), ...n(5000) },
    { id: 'a4', status: 'error', channelId: 'ch2', text: 'Moon', dueAt: ago(1), error: { message: 'too long' } },
  ]
  b.plan = [{ id: 'p1', status: 'scheduled', channelId: 'ch1', text: 'Spring tide', dueAt: ago(-1) }, { id: 'p2', status: 'scheduled', channelId: 'ch1', text: 'Neap tide', dueAt: ago(-3) }]
  const l = (await x.use('recent_posts')).posts
  const old = (id: string, views: number, d: number) => ({ id, status: 'sent', channelId: 'ch1', text: id, sentAt: ago(d), ...n(views) }), x1 = { id: 'ch1', name: 'tide', service: 'instagram' } as never
  assert.deepEqual([together([old('m1', 10, 4), old('m2', 30, 5), old('m3', 90, 6)].map((p) => ({ p, x: x1 })))[0]!.places[0]!.usual, together([old('m1', 10, 4), old('m2', 30, 5), old('m3', 90, 6), old('m4', 500, 7)].map((p) => ({ p, x: x1 })))[0]!.places[0]!.usual], [null, 90], 'usual wants three others')
  assert.deepEqual(l.map((p: any) => [p.id, p.state, p.on, p.views]), [['p2', 'planned', 'Instagram', null], ['p1', 'planned', 'Instagram', null], ['a4', 'failed', 'TikTok', null], ['a1', 'out', 'Instagram, TikTok', 400], ['a3', 'out', 'Instagram', 5000]])
  assert.deepEqual([l[3].cover, l[3].places.map((p: any) => [p.place, p.number, p.seconds_watched])], ['https://files.example/a.jpg', [['Instagram', 100, 7], ['TikTok', 300, 7]]])
  assert.deepEqual((await x.use('recent_posts', { days_old: 1 })).posts.map((p: any) => p.id), ['a1', 'a3'])
  assert.deepEqual((await x.use('recent_posts', { words: 'moon' })).posts.map((p: any) => p.id), ['a4'])
  for (const code of ['Cx_1-a', '73']) assert.equal((await x.use('one_post', { code })).id, 'a1')
  assert.equal((await x.use('one_post', { id: 'a2' })).id, 'a1', 'the id at any of its places')
  await assert.rejects(x.use('one_post', {}), /not among the latest posts/)
  await assert.rejects(x.use('one_post', { code: 'other' }), /not among the latest posts/)
  const w = await x.use('this_week')
  assert.deepEqual([w.posts, w.views, w.best.text, w.next.text], [1, 400, 'Low tide in one minute #reels', 'Spring tide'])
  await fills('buffer', x.use, { id: 'a1', code: '73', q: 'tide' })
  assert.equal(b.asked, 1, 'its free plan answers about a thousand times a month')
})

test('Instagram and TikTok: a wrong key is said without saying it', async (t) => {
  await buffer(t)
  const x = await world(t, 'buffer', { secret: 'SENTINEL-wrong' })
  const r = await x.test(); assert.equal(r.ok, false); assert.match(r.say, /Buffer does not accept the key/)
})

test('over the web: the browser comes back from Google, and what waits is played in parts', async (t) => {
  const x = await tube(t), { x: site } = await x.w.web()
  t.after(() => site.close())
  const cookie = (await fetch(site.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const post = async (path: string, body: unknown = {}, h: Record<string, string> = {}) => { const r = await fetch(site.base + path, { method: 'POST', headers: { cookie, origin: site.base, 'content-type': 'application/json', ...h }, body: JSON.stringify(body) }), text = await r.text(); plain(text); return { status: r.status, body: JSON.parse(text) } }
  assert.equal((await post(`/api/connections/${x.id}/sign`, {}, { cookie: '' })).status, 401)
  const s = await post(`/api/connections/${x.id}/sign`), u = new URL(s.body.url)
  assert.deepEqual([s.body.direct, u.searchParams.get('redirect_uri')], [true, `http://127.0.0.1:${new URL(site.base).port}/auth/google`])
  // another browser may come back, which nobody is logged in to
  const back = (state: string) => fetch(`${u.searchParams.get('redirect_uri')}?${new URLSearchParams({ state, code: 'SENTINEL-code' })}`)
  assert.equal((await back('guessed')).status, 400)
  const r = await back(u.searchParams.get('state')!); assert.equal(r.status, 200); assert.match(await r.text(), /You are signed in/)
  const v = film(3 * MB + 11), { waits } = await x.use('upload_video', { ...SAID, $files: [await x.its.hand(x.file('tide.mp4', v))] })
  const get = (range?: string, n = 0, c = cookie) => fetch(`${site.base}/api/asks/${waits}/file/${n}`, { headers: { cookie: c, ...(range ? { range } : {}) } })
  assert.equal((await get(undefined, 0, '')).status, 401)
  const whole = await get()
  assert.deepEqual([whole.status, whole.headers.get('content-type'), whole.headers.get('accept-ranges'), sum(Buffer.from(await whole.arrayBuffer()))], [200, 'video/mp4', 'bytes', sum(v)])
  const some = await get(`bytes=${MB - 7}-${2 * MB + 9}`)
  assert.deepEqual([some.status, some.headers.get('content-range'), sum(Buffer.from(await some.arrayBuffer()))], [206, `bytes ${MB - 7}-${2 * MB + 9}/${v.length}`, sum(v.subarray(MB - 7, 2 * MB + 10))])
  assert.equal((await get(`bytes=${v.length}-`)).status, 416)
  assert.equal((await get(undefined, 1)).status, 404)
  const list = await (await fetch(`${site.base}/api/asks`, { headers: { cookie } })).json() as { asks: { id: string }[] }
  assert.equal(list.asks[0]!.id, waits)
})

test('whoever asked is told that a long upload began, and how it ended', async (t) => {
  const was = FOLLOW.ms; FOLLOW.ms = 5; t.after(() => { FOLLOW.ms = was })
  const told: string[] = [], one = (state: string, say: string | null) => ({ id: 'c1', creature: 2, at: 1, state, answeredAt: 1, say, call: { does: 'sends', connection: { id: 'x', name: 'Tube', kind: 'YouTube' }, shown: { wants: 'put a video on YouTube', lines: [] } } })
  let looks = 0
  const p = rolePages({ ask: async (c: any) => (c.do === 'ask-answer' ? { ok: true, ask: { one: one('running', null) } } : { ok: true, ask: { asks: [++looks < 3 ? one('running', null) : one('done', 'https://youtu.be/vid1234')] } }), json() {}, readBody: async () => ({}), log() {}, house: { people: { name: () => 'Robin' }, chat: () => ({ tellAnswer: (_: number, text: string) => { told.push(text) } }) } } as never)
  await p.answer('c1', { yes: true })
  for (let i = 0; told.length < 2 && i < 100; i++) await new Promise((r) => setTimeout(r, 10))
  assert.match(told[0]!, /^You asked to put a video on YouTube\. Your person said yes, and it is on its way now/)
  assert.match(told[1]!, /and it is done: https:\/\/youtu\.be\/vid1234$/)
})
