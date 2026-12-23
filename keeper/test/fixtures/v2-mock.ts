// Board v2 in the browser: boards and their members, read marks and unread counts, and Story's projects with their
// files. Call after society() and board(), so these routes win.
import { type Page } from '@playwright/test'
import { T0 } from './seed.ts'
import { png } from './board-mock.ts'

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR

export type Board = { id: number, name: string, members: (number | string)[] }
export type V2Mock = { boards: Board[], unread: { society: number, talk: { total: number, creatures: Record<string, number> } }, reads: string[], puts: { path: string, body: any }[], created: any[] }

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
export const FILES: Record<string, { size: number, type?: string, body: () => Buffer, ct: string }> = {
  'tide-clock/README.md': { size: README.length, body: () => Buffer.from(README), ct: 'text/markdown; charset=utf-8' },
  'tide-clock/clock.py': { size: CODE.length, body: () => Buffer.from(CODE), ct: 'text/plain; charset=utf-8' },
  'tide-clock/out/night.png': { size: 23_456, body: () => png(320, 200, [10, 20, 60], [90, 170, 230]), ct: 'image/png' },
  'tide-clock/out/chime.wav': { size: 16_044, body: wav, ct: 'audio/wav' },
  'tide-clock/data/moon.bin': { size: 2_400_000, body: () => Buffer.alloc(64), ct: 'application/octet-stream' },
}
export const PROJECTS = [
  { name: 'tide-clock', title: 'The tide clock', firstAt: T0 - 2 * DAY, lastAt: T0 - 40 * MIN, wakes: 3, files: 5 },
  { name: 'folder-map', title: 'folder-map', firstAt: T0 - 3 * DAY, lastAt: T0 - DAY, wakes: 1, files: 2 },
  { name: 'letters', title: 'Letters to no one', firstAt: T0 - 4 * DAY, lastAt: T0 - 6 * HOUR, wakes: 4, files: 9 },
]

export async function v2(page: Page, m: Partial<V2Mock> = {}): Promise<V2Mock> {
  const st: V2Mock = {
    boards: [{ id: 1, name: 'commons', members: [1, 2, 3] }, { id: 2, name: 'the quiet room', members: [1, 2] }],
    unread: { society: 3, talk: { total: 2, creatures: { 2: 2 } } },
    reads: [], puts: [], created: [], ...m,
  }
  await page.route('**/api/boards', async (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ json: { boards: st.boards } })
    const body = r.request().postDataJSON()
    st.created.push(body)
    const b = { id: Math.max(...st.boards.map((x) => x.id)) + 1, name: body.name, members: body.members ?? [] }
    st.boards.push(b)
    return r.fulfill({ json: { ok: true, board: b } })
  })
  await page.route(/\/api\/boards\/\d+$/, async (r) => {
    const id = Number(new URL(r.request().url()).pathname.split('/').pop())
    const body = r.request().postDataJSON()
    st.puts.push({ path: `/api/boards/${id}`, body })
    const b = st.boards.find((x) => x.id === id)
    if (b) b.members = body.members
    return r.fulfill({ json: { ok: true } })
  })
  await page.route('**/api/unread', (r) => r.fulfill({ json: st.unread }))
  await page.route(/\/api\/board\/threads\/\d+\/read$/, (r) => {
    st.reads.push(new URL(r.request().url()).pathname)
    st.unread = { ...st.unread, society: Math.max(0, st.unread.society - 2) }
    return r.fulfill({ json: { ok: true } })
  })
  await page.route(/\/api\/c\/[^/]+\/talk\/read$/, (r) => {
    const id = decodeURIComponent(new URL(r.request().url()).pathname.split('/')[3])
    st.reads.push(new URL(r.request().url()).pathname)
    const n = st.unread.talk.creatures[id] ?? 0
    const creatures = { ...st.unread.talk.creatures }; delete creatures[id]
    st.unread = { ...st.unread, talk: { total: st.unread.talk.total - n, creatures } }
    return r.fulfill({ json: { ok: true } })
  })
  await page.route(/\/api\/c\/[^/]+\/projects$/, (r) => r.fulfill({ json: { projects: PROJECTS } }))
  await page.route(/\/api\/c\/[^/]+\/projects\/[^/]+$/, (r) => {
    const name = decodeURIComponent(new URL(r.request().url()).pathname.split('/').pop()!)
    const p = PROJECTS.find((x) => x.name === name)
    if (!p) return r.fulfill({ status: 404, json: { error: 'no such project' } })
    const files = Object.entries(FILES).filter(([k]) => k.startsWith(`${name}/`)).map(([path, f]) => ({ path, size: f.size }))
    return r.fulfill({ json: { project: { ...p, summary: 'It began as a way to tell the time by the sea, and became a clock of rings it drew after dark.', wakes: [{ id: 1, at: T0 - 2 * DAY, title: 'Wondering what a tide is' }, { id: 2, at: T0 - DAY, title: 'Drawing the rings' }, { id: 3, at: T0 - 40 * MIN, title: 'A chime for high water' }] }, files } })
  })
  await page.route(/\/api\/c\/[^/]+\/files\?/, (r) => {
    const path = new URL(r.request().url()).searchParams.get('path') ?? ''
    const f = FILES[path]
    if (!f) return r.fulfill({ status: 404, json: { error: 'no such file' } })
    return r.fulfill({ contentType: f.ct, body: f.body() })
  })
  return st
}
