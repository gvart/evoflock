// Board v2 in the browser: boards and their members, read marks and unread counts, and Story's projects with their
// files. Call after society() and board(), so these routes win.
import { type Page } from '@playwright/test'
import { T0 } from './seed.ts'
import { png, unread as threadUnread } from './board-mock.ts'

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR

export type Board = { id: number, name: string, members: (number | string)[], about?: string, open?: boolean, founder?: { creatureId: number | null, name: string | null }, circle?: { id: number, name: string }, threads?: number, lastAt?: number }
export type V2Mock = { boards: Board[], names: Record<string, string | null>, unread: { society: number, talk: { total: number, byCreature: Record<string, number> } }, reads: any[], access: any[], created: any[] }

/** A tiny valid WAV: a short sine, so the audio player has something to load. */
function wav(): Buffer {
  const n = 8000, data = Buffer.alloc(n * 2)
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin(i / 8) * 8000), i * 2)
  const h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22)
  h.writeUInt32LE(8000, 24); h.writeUInt32LE(16000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40)
  return Buffer.concat([h, data])
}
const README = '# The tide clock\n\nA clock that shows the tide instead of the hour.\nIt reads the moon from a table and draws rings.\n'
const CODE = ['import math', '', 'def tide(hours):', '    """Height of the tide, 0..1, hours after high water."""', '    return (math.cos(hours / 12.42 * 2 * math.pi) + 1) / 2', '', 'if __name__ == "__main__":', '    for h in range(13):', "        print(h, round(tide(h), 2), '#' * int(tide(h) * 30))", ''].join('\n')
export const FILES: Record<string, { size: number, body: () => Buffer, ct: string }> = {
  'README.md': { size: README.length, body: () => Buffer.from(README), ct: 'text/plain; charset=utf-8' },
  'clock.py': { size: CODE.length, body: () => Buffer.from(CODE), ct: 'text/plain; charset=utf-8' },
  'out/night.png': { size: 23_456, body: () => png(320, 200, [10, 20, 60], [90, 170, 230]), ct: 'image/png' },
  'out/chime.wav': { size: 16_044, body: wav, ct: 'audio/wav' },
  'data/moon.bin': { size: 2_400_000, body: () => Buffer.alloc(64), ct: 'application/octet-stream' },
}
const W = (id: number, startedAt: number, title: string) => ({ id, startedAt, title })
export const PROJECTS = [
  { id: 'home/tide-clock', name: 'tide-clock', title: 'The tide clock', firstAt: T0 - 2 * DAY, lastAt: T0 - 40 * MIN, files: 5, wakes: [W(1, T0 - 2 * DAY, 'Wondering what a tide is'), W(2, T0 - DAY, 'Drawing the rings'), W(3, T0 - 40 * MIN, 'A chime for high water')] },
  { id: 'home/folder-map', name: 'folder-map', title: 'folder-map', firstAt: T0 - 3 * DAY, lastAt: T0 - DAY, files: 2, wakes: [W(4, T0 - DAY, 'Mapping the folders')] },
  { id: 'letters', name: 'letters', title: 'Letters to no one', firstAt: T0 - 4 * DAY, lastAt: T0 - 6 * HOUR, files: null, wakes: [W(5, T0 - 4 * DAY, 'A first letter'), W(6, T0 - 2 * DAY, 'Another'), W(7, T0 - DAY, 'Still writing'), W(8, T0 - 6 * HOUR, 'The last one')] },
]

export async function v2(page: Page, m: Partial<V2Mock> = {}): Promise<V2Mock> {
  const st: V2Mock = {
    boards: [{ id: 1, name: 'commons', members: [1, 2, 3] }, { id: 2, name: 'the quiet room', members: [1, 2] }],
    names: { 1: 'Wren', 2: 'Moss', 3: null },
    unread: { society: 3, talk: { total: 2, byCreature: { 2: 2 } } },
    reads: [], access: [], created: [], ...m,
  }
  // GET /api/boards in the keeper's shape: members as {creatureId, name}, and who has no board at all
  const view = () => {
    const all = Object.keys(st.names)
    const placed = new Set(st.boards.flatMap((b) => b.members.map(String)))
    return {
      boards: st.boards.map((b) => ({ about: null, open: false, founder: null, circle: null, threads: 0, lastAt: null, ...b, closed: false, members: b.members.map((id) => ({ creatureId: id, name: st.names[String(id)] ?? null })) })),
      none: all.filter((id) => !placed.has(id)).map((id) => ({ creatureId: Number(id), name: st.names[id] ?? null })),
    }
  }
  await page.route('**/api/boards', async (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ json: view() })
    const body = r.request().postDataJSON()
    st.created.push(body)
    const b = { id: Math.max(...st.boards.map((x) => x.id)) + 1, name: body.name, members: body.members ?? [] }
    st.boards.push(b)
    return r.fulfill({ json: { ok: true, board: view().boards.find((x) => x.id === b.id) } })
  })
  await page.route(/\/api\/boards\/\d+(\/members)?$/, async (r) => {
    const [, id, sub] = /boards\/(\d+)(\/members)?$/.exec(r.request().url())!
    const b = st.boards.find((x) => x.id === Number(id))!
    if (sub) {
      const body = r.request().postDataJSON()
      st.access.push({ board: b.id, ...body })
      b.members = body.on ? [...b.members, body.creatureId] : b.members.filter((x) => x !== body.creatureId)
    } else { st.access.push({ closed: b.id }); st.boards = st.boards.filter((x) => x !== b) }
    return r.fulfill({ json: { ok: true } })
  })
  await page.route('**/api/board-access', async (r) => {
    const body = r.request().postDataJSON()
    st.access.push(body)
    for (const b of st.boards) {
      const has = b.members.some((x) => String(x) === String(body.creatureId))
      const want = body.boards.includes(b.id)
      if (has && !want) b.members = b.members.filter((x) => String(x) !== String(body.creatureId))
      if (!has && want) b.members.push(body.creatureId)
    }
    return r.fulfill({ json: { ok: true, creatureId: body.creatureId, boards: body.boards } })
  })
  await page.route('**/api/unread', (r) => r.fulfill({ json: st.unread }))
  await page.route('**/api/reads', (r) => {
    const body = r.request().postDataJSON()
    st.reads.push(body)
    if (body.thread !== undefined) { threadUnread.set(body.thread, 0); st.unread = { ...st.unread, society: Math.max(0, st.unread.society - 2) } }
    if (body.talk !== undefined) {
      const k = String(body.talk)
      const n = st.unread.talk.byCreature[k] ?? 0
      const byCreature = { ...st.unread.talk.byCreature }; delete byCreature[k]
      st.unread = { ...st.unread, talk: { total: st.unread.talk.total - n, byCreature } }
    }
    return r.fulfill({ json: { ok: true } })
  })
  await page.route(/\/api\/c\/[^/]+\/projects$/, (r) => r.fulfill({ json: { projects: PROJECTS } }))
  await page.route(/\/api\/c\/[^/]+\/projects\/tree\?/, (r) => {
    const id = new URL(r.request().url()).searchParams.get('project')
    if (!PROJECTS.some((p) => p.id === id)) return r.fulfill({ status: 404, json: { error: 'no such project' } })
    const files = id === 'home/tide-clock' ? Object.entries(FILES).map(([path, f]) => ({ path, type: 'f', size: f.size, mtimeMs: T0 })) : [{ path: 'notes.txt', type: 'f', size: 12, mtimeMs: T0 }]
    return r.fulfill({ json: { project: id, entries: [{ path: 'data', type: 'd', size: 0, mtimeMs: T0 }, { path: 'out', type: 'd', size: 0, mtimeMs: T0 }, ...files] } })
  })
  await page.route(/\/api\/c\/[^/]+\/projects\/file\?/, (r) => {
    const q = new URL(r.request().url()).searchParams
    const f = q.get('project') === 'home/tide-clock' ? FILES[q.get('path') ?? ''] : undefined
    if (!f) return r.fulfill({ status: 404, json: { error: 'no such file' } })
    return r.fulfill({ contentType: f.ct, body: f.body() })
  })
  return st
}
