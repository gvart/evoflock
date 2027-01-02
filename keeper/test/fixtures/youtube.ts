// YouTube as its tools see it, pretended, and a channel of it that is signed in and given to creature 2.
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { readdirSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { GOOGLE } from '../../src/google-sign.ts'
import { PAUSE } from '../../src/tool-youtube.ts'
import { world } from './tools-world.ts'

export const MB = 1024 * 1024
export const CLIENT = '482-abc.apps.googleusercontent.com', PASS = 'SENTINEL-client-secret', GRANT = 'SENTINEL-refresh-token'
export const all = async (req: IncomingMessage) => { const l: Buffer[] = []; for await (const c of req) l.push(c as Buffer); return Buffer.concat(l) }
export const sum = (b: Buffer) => createHash('sha256').update(b).digest('hex')
/** Not the same byte everywhere, so that a piece in the wrong place is seen. */
export const film = (n: number) => { const b = Buffer.alloc(n); for (let i = 0; i + 4 <= n; i += 4) b.writeUInt32LE(i, i); return b }

export async function server(t: TestContext, answer: (req: IncomingMessage, res: ServerResponse, url: URL) => Promise<unknown>) {
  const s = createServer((req, res) => { void answer(req, res, new URL(req.url!, 'http://x')).then((v) => { if (v !== undefined && !res.writableEnded) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)) } }, () => res.destroy()) })
  await once(s.listen(0, '127.0.0.1'), 'listening')
  t.after(() => { s.close(); s.closeAllConnections() })
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`
}
export const fail = (res: ServerResponse, status: number, v: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)) }

export async function google(t: TestContext) {
  const g = { /** what the next film is called there */ id: 'vid1234', /** taken down, or turned down with that reason, and every film that went up */ gone: new Set<string>(), no: new Map<string, string>(), up: [] as { id: string; meta: any }[], tokens: [] as Record<string, string>[], meta: null as any, got: Buffer.alloc(0), pieces: [] as string[], cover: null as Buffer | null, scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly', reports: [] as Record<string, string>[], noNumbers: null as unknown, days: [] as unknown[][], seen: 'private', /** further videos: how many days old, how long, and their views */ more: [] as { id: string; days: number; length: string; views: number }[], young: false, old: false, broken: 0, slow: 0, ended: false, mute: false, made: 'asked', elsewhere: false }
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
    if (u.pathname === '/api/videos') return { items: u.searchParams.get('id')!.split(',').filter((id) => id !== 'nobody1' && !g.gone.has(id)).map((id) => ({ id, contentDetails: { duration: g.more.find((m) => m.id === id)?.length ?? 'PT1M40S' }, snippet: { title: id === 'older12' ? 'Before' : 'One', channelTitle: 'Tide and Clock', thumbnails: { medium: { url: 'https://i.ytimg.com/vi/x/mqdefault.jpg' } }, channelId: id === 'others1' ? 'UC2' : 'UC1', publishedAt: new Date(Date.now() - (g.more.find((m) => m.id === id)?.days ?? (id === 'older12' ? 40 : 10)) * 86_400_000 - 5000).toISOString() }, status: { privacyStatus: g.seen, uploadStatus: g.no.has(id) ? 'rejected' : 'processed', ...(g.no.has(id) ? { rejectionReason: g.no.get(id) } : {}) }, statistics: { viewCount: '3' }, processingDetails: { processingStatus: 'succeeded' } })) }
    if (u.pathname === '/upload/videos' && req.method === 'POST') { g.got = Buffer.alloc(0); g.meta = { ...JSON.parse(body.toString()), size: Number(req.headers['x-upload-content-length']), type: req.headers['x-upload-content-type'] }; res.writeHead(200, { location: g.elsewhere ? 'http://127.0.0.2:9/x' : `${at}/upload/videos?upload_id=1` }); return void res.end() }
    if (u.pathname === '/upload/videos') {
      if (g.slow) await new Promise((r) => setTimeout(r, g.slow))
      const range = String(req.headers['content-range']); g.pieces.push(range)
      const done = () => { if (g.mute) { res.destroy(); return undefined } g.up.push({ id: g.id, meta: g.meta }); return { id: g.id, status: { privacyStatus: g.made === 'asked' ? g.meta.status.privacyStatus : g.made, ...(g.made === 'asked' && g.meta.status.publishAt ? { publishAt: g.meta.status.publishAt } : {}) } } }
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
export async function tube(t: TestContext, may = 'ask', more: Parameters<typeof world>[5] = {}) {
  const g = await google(t), x = await world(t, 'youtube', { client: CLIENT, pass: PASS }, may, {}, more)
  const sign = async (q: Record<string, string> = { code: 'SENTINEL-code' }, port: number | null = 8080) => {
    const r = await x.send({ do: 'connection-sign', id: x.id, port }), u = new URL(r.connect!.url!)
    return { u, end: () => x.w.m.s.handle({ do: 'connection-signed', address: `${u.searchParams.get('redirect_uri')}?${new URLSearchParams({ state: u.searchParams.get('state')!, ...q })}` }) }
  }
  const file = (name: string, data: Buffer) => { const f = join(x.w.m.root, name); writeFileSync(f, data); return f }
  const until = async (id: string) => { for (let i = 0; ; i++) { const a = (await x.person('')).asks.find((y) => y.id === id)!; if (a.state !== 'running') return a; if (i > 200) throw new Error('it never ends'); await new Promise((r) => setTimeout(r, 20)) } }
  return { ...x, g, sign, file, until, held: () => { try { return readdirSync(join(x.w.m.root, 'files')) } catch { return [] } } }
}
