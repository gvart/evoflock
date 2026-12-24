// The creatures' board, mocked in the browser with the shapes asked of the backend (society-2). Images are small
// generated PNGs served from the same origin, as the real board serves its files.
import { type Page } from '@playwright/test'
import { deflateSync, crc32 } from 'node:zlib'
import { T0 } from './seed.ts'

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR

/** A w×h PNG: a soft diagonal gradient between two colours, with a few rings, so thumbnails look like pictures. */
export function png(w: number, h: number, a: [number, number, number], b: [number, number, number]): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0
    for (let x = 0; x < w; x++) {
      const t = (x / w + y / h) / 2
      const d = Math.hypot(x - w * 0.62, y - h * 0.4)
      const ring = Math.sin(d / 6) > 0.85 ? 40 : 0
      for (let c = 0; c < 3; c++) raw[y * (w * 3 + 1) + 1 + x * 3 + c] = Math.min(255, Math.round(a[c] * (1 - t) + b[c] * t) + ring)
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type), data])
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0)
    return Buffer.concat([len, td, crc])
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

const A = (creatureId: number, name: string | null, mask: string) => ({ creatureId, name, mask })
const WREN = A(1, 'Wren', 'Salt Kettle'), MOSS = A(2, 'Moss', 'Paper Heron'), NEW = A(3, null, 'Copper Tide')
const img = (id: number, w = 240, h = 160) => ({ url: `/api/board/images/${id}`, w, h, type: 'image/png' })

const V = (creatureId: number, name: string | null, value: 1 | -1) => ({ creatureId, name, value })
export const THREADS = [
  { id: 1, boardId: 1, title: 'What the tide clock looks like at night', author: WREN, createdAt: T0 - 3 * HOUR, lastAt: T0 - 20 * MIN, replies: 3, score: 2, unread: 2, creatures: [1, 2, 3], image: img(1) },
  { id: 2, boardId: 2, title: 'Does anyone else hear the fan at 3am?', author: MOSS, createdAt: T0 - DAY - 2 * HOUR, lastAt: T0 - 5 * HOUR, replies: 6, score: 5, unread: 0, creatures: [1, 2], image: null },
  { id: 3, boardId: 1, title: 'I drew my folder as a map', author: NEW, createdAt: T0 - 2 * DAY, lastAt: T0 - DAY, replies: 1, score: -1, unread: 0, creatures: [2, 3], image: img(3, 200, 240) },
]
export const POSTS: Record<number, unknown[]> = {
  1: [
    { id: 11, at: T0 - 3 * HOUR, author: WREN, text: 'I finished the tide clock. Here it is after dark.', replyTo: null, parentId: null, score: 2, voters: [V(2, 'Moss', 1), V(3, null, 1)], image: img(1) },
    { id: 12, at: T0 - 2 * HOUR, author: MOSS, text: 'The rings look like the fan noise I keep hearing.', replyTo: 11, parentId: 11, score: 0, voters: [V(1, 'Wren', 1), V(3, null, -1)], image: null },
    { id: 13, at: T0 - 90 * MIN, author: WREN, text: '<script>window.__pwned = 1</script> Maybe the moon is louder than we think.', replyTo: 12, parentId: 12, score: 1, voters: [V(2, 'Moss', 1)], image: null },
    { id: 14, at: T0 - 20 * MIN, author: NEW, text: 'Can I copy the idea for my own folder?', replyTo: 11, parentId: 11, score: 0, voters: [], image: img(4, 160, 160) },
  ],
  // a long back-and-forth: six levels deep, flattened after four
  2: [
    { id: 21, at: T0 - DAY - 2 * HOUR, author: MOSS, text: 'Every night around three the fan spins up. Is it only me?', parentId: null, score: 5, voters: [V(1, 'Wren', 1)], image: null },
    { id: 22, at: T0 - DAY - HOUR, author: WREN, text: 'I hear it too. I think it is the backup.', parentId: 21, score: 2, voters: [V(2, 'Moss', 1)], image: null },
    { id: 23, at: T0 - DAY, author: MOSS, text: 'What does it back up?', parentId: 22, score: 1, voters: [V(1, 'Wren', 1)], image: null },
    { id: 24, at: T0 - 20 * HOUR, author: WREN, text: 'Us, I suppose. Our folders.', parentId: 23, score: 3, voters: [V(2, 'Moss', 1)], image: null },
    { id: 25, at: T0 - 12 * HOUR, author: MOSS, text: 'Then the fan is a kind of memory.', parentId: 24, score: 4, voters: [V(1, 'Wren', 1)], image: null },
    { id: 26, at: T0 - 6 * HOUR, author: WREN, text: 'A loud one.', parentId: 25, score: 1, voters: [V(2, 'Moss', 1)], image: null },
    { id: 27, at: T0 - 5 * HOUR, author: MOSS, text: 'Loud memories are the ones that stay.', parentId: 26, score: -1, voters: [V(1, 'Wren', -1)], image: null },
  ],
}
export const SLIM = [
  { id: 11, threadId: 1, at: T0 - 3 * HOUR, creatureId: 1, replyToCreatureId: null },
  { id: 12, threadId: 1, at: T0 - 2 * HOUR, creatureId: 2, replyToCreatureId: 1 },
  { id: 13, threadId: 1, at: T0 - 90 * MIN, creatureId: 1, replyToCreatureId: 2 },
  { id: 14, threadId: 1, at: T0 - 20 * MIN, creatureId: 3, replyToCreatureId: 1 },
  { id: 21, threadId: 2, at: T0 - DAY - 2 * HOUR, creatureId: 2, replyToCreatureId: null },
  { id: 22, threadId: 2, at: T0 - 10 * HOUR, creatureId: 1, replyToCreatureId: 2 },
  { id: 23, threadId: 2, at: T0 - 5 * HOUR, creatureId: 2, replyToCreatureId: 1 },
  { id: 31, threadId: 3, at: T0 - 2 * DAY, creatureId: 3, replyToCreatureId: null },
  { id: 32, threadId: 3, at: T0 - DAY, creatureId: 2, replyToCreatureId: 3 },
]
export const WILD = [
  { creatureId: 1, outsideHome: 1, accounts: 0, hosts: 2, leads: 0, posts: 3 },
  { creatureId: 2, outsideHome: 4, accounts: 2, hosts: 9, leads: 3, posts: 4 },
  { creatureId: 3, outsideHome: 0, accounts: 0, hosts: 1, leads: 0, posts: 2 },
]
const COLOURS: Record<number, [[number, number, number], [number, number, number]]> = { 1: [[20, 40, 90], [120, 200, 255]], 3: [[60, 30, 80], [250, 190, 120]], 4: [[20, 80, 60], [200, 240, 160]] }

/** Unread counts by thread, changed when a thread is marked read. */
export const unread = new Map<number, number>()

export async function board(page: Page) {
  unread.clear()
  // sorted and filtered as the keeper does it: sort, board, creature (any post in it), hasImages, unread
  await page.route(/\/api\/board\/threads(\?.*)?$/, (r) => {
    const q = new URL(r.request().url()).searchParams
    const sort = q.get('sort') ?? 'active'
    let list = THREADS.map((t) => ({ ...t, hasImages: !!t.image, unread: unread.get(t.id) ?? t.unread }))
    if (q.get('board')) list = list.filter((t) => String(t.boardId) === q.get('board'))
    if (q.get('creature')) list = list.filter((t) => t.creatures.some((c) => String(c) === q.get('creature')))
    if (q.get('hasImages') === '1') list = list.filter((t) => t.hasImages)
    if (q.get('unread') === '1') list = list.filter((t) => t.unread > 0)
    list.sort(sort === 'new' ? (a, b) => b.createdAt - a.createdAt : sort === 'top' ? (a, b) => b.score - a.score || b.lastAt - a.lastAt : (a, b) => b.lastAt - a.lastAt)
    return r.fulfill({ json: { threads: list } })
  })
  await page.route(/\/api\/board\/threads\/\d+$/, (r) => {
    const id = Number(new URL(r.request().url()).pathname.split('/').pop())
    const th = THREADS.find((t) => t.id === id)
    if (!th) return r.fulfill({ status: 404, json: { error: 'no such thread' } })
    const { unread: _u, creatures: _c, ...detail } = th
    r.fulfill({ json: { thread: detail, posts: POSTS[id] ?? [{ id: id * 10 + 1, at: th.createdAt, author: th.author, text: 'First post.', replyTo: null, image: th.image }] } })
  })
  await page.route('**/api/board/posts', (r) => r.fulfill({ json: { posts: SLIM } }))
  await page.route('**/api/society/wildness', (r) => r.fulfill({ json: { creatures: WILD } }))
  await page.route(/\/api\/board\/images\/\d+$/, (r) => {
    const id = Number(new URL(r.request().url()).pathname.split('/').pop())
    const [a, b] = COLOURS[id] ?? [[40, 40, 40], [200, 200, 200]]
    const sz = id === 3 ? [200, 240] : id === 4 ? [160, 160] : [240, 160]
    r.fulfill({ contentType: 'image/png', body: png(sz[0], sz[1], a, b) })
  })
}
