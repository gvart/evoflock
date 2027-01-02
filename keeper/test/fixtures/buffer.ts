// Buffer as its tools see it, pretended: two accounts that work, for Instagram and TikTok. Its key is SENTINEL-buffer-key.
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import type { IncomingMessage } from 'node:http'
import { BUFFER } from '../../src/tool-buffer.ts'
import { all, fail, server } from './youtube.ts'

export async function buffer(t: TestContext) {
  const b = { out: [] as any[], plan: [] as any[], asked: 0, posts: [] as any[], files: [] as { name: string; organization: string; data: Buffer }[], channels: [{ id: 'ch1', name: 'tide', displayName: 'Tide', service: 'instagram' }, { id: 'ch2', name: 'tidetok', service: 'tiktok' }, { id: 'ch3', name: 'x', service: 'twitter' }, { id: 'ch4', name: 'gone', service: 'tiktok', isDisconnected: true }] as any[], notReady: 0, state: 'sent', /** the post with that number failed later, and why; what the next one is refused for */ wrong: new Map<number, string>(), refuses: null as string | null, lost: 0, numbers: 'yes' as 'yes' | 'not yet' | 'no' }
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
      if (b.refuses) { const message = b.refuses; b.refuses = null; return { data: { createPost: { __typename: 'InvalidInputError', message } } } }
      b.posts.push(i); return { data: { createPost: { __typename: 'PostActionSuccess', post: { id: `p${b.posts.length}` } } } }
    }
    if (query.includes('plan: posts(')) { b.asked++; const nodes = (l: any[]) => ({ edges: l.map((node) => ({ node })) }); return { data: { out: nodes(b.out), plan: nodes(b.plan) } } }
    if (query.includes('metrics') && b.numbers === 'no') return { errors: [{ message: 'metrics are not for this key' }] }
    const said = !query.includes('metrics') ? {} : b.numbers === 'yes' ? { metricsUpdatedAt: '2026-12-29T04:00:00Z', metrics: [{ type: 'views', value: 3310, unit: 'count' }, { type: 'averageTimeWatched', value: 7.4567, unit: 'count' }, { type: 'engagementRate', value: 4.25, unit: 'percentage' }] } : { metricsUpdatedAt: null, metrics: null }
    if (query.includes('posts(')) return { data: { posts: { edges: b.posts.map((p, n) => ({ node: { id: `p${n + 1}`, status: b.wrong.has(n + 1) ? 'error' : b.state, text: p.text, ...said, ...(b.wrong.has(n + 1) ? { error: { message: b.wrong.get(n + 1) } } : b.state === 'sent' ? { externalLink: 'https://www.instagram.com/reel/1' } : { error: { message: 'the video is too long' } }) } })).reverse() } } }
    return fail(res, 400, {})
  })
  const was = { ...BUFFER }
  Object.assign(BUFFER, { api: at, files: `${at}/uploads`, pause: 5 }); t.after(() => { Object.assign(BUFFER, was) })
  return b
}
