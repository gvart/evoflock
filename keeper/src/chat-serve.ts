import { readWants } from './wants.ts'
import { readRoom } from './room.ts'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, renameSync, rmSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname, join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { Barred, type Gate } from './access-gate.ts'
import { openBrain, type BrainDb } from './brain-read.ts'
import { Chat, No, type BrainWord, type FileRef, type Life, type People } from './chat.ts'
import { pathsOf, readRegistry, type Roots } from './creatures.ts'
import { cleanName } from './brain-as.ts'
import { canvasPath } from './canvas-serve.ts'
import { howIs } from './role-serve.ts'
import { roleNameOf } from './role-names.ts'
import { draftName } from './genomes.ts'
import { readLives } from './lives.ts'
import { readOnTask } from './on-task.ts'

/** How files go in and out of the chat, and the chat as the creatures reach it: under /chat on the board's address, with the
 *  same token. */

const send = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

const PAGE = 300
/** The words between a creature and its owner alone, from its brain back to what is in the chat already; the first time all of
 *  them. `talk`: so many of them before one, oldest first; null when its brain cannot be read. */
export function syncTalk(chat: Chat, id: number, talk: (count: number, before: number) => BrainWord[] | null): void {
  const have = chat.syncedTo(id), rows: BrainWord[] = []
  for (let before = Number.MAX_SAFE_INTEGER; ;) {
    const page = talk(PAGE, before)
    if (!page) return
    rows.unshift(...page)
    if (page.length < PAGE || page[0]!.at < have) break
    before = page[0]!.id
  }
  chat.sync(id, rows)
}
export function talkIn(db: BrainDb, count: number, before: number): BrainWord[] {
  const has = new Set((db.prepare("SELECT name FROM pragma_table_info('messages')").all() as { name: string }[]).map((r) => r.name))
  return db.prepare(`SELECT id, direction, text, at, read_at AS readAt${has.has('chat_n') ? ', chat_n AS n, files, answers' : ''}${has.has('ask') ? ', ask' : ''}${has.has('brief') ? ', brief' : ''} FROM messages WHERE id < ? ORDER BY id DESC LIMIT ?`).all(before, count).reverse() as BrainWord[]
}

/** So much more than it may send is read, and dropped. */
const READ_ON = 400 * 1024 * 1024
/** From this size on the same content is kept once. */
const ONCE_FROM = 64 * 1024
/** Takes the body of a request as one file. */
export async function takeFile(chat: Chat, req: IncomingMessage, by: Life | null, name: string | null): Promise<FileRef> {
  const { most: room, why } = chat.roomFor(by)
  const tooBig = () => new No(why, 413)
  const id = chat.newFileId(), part = `${chat.fileAt(id)}.part`
  let size = 0
  const sum = createHash('blake2b512')
  const count = new Transform({ transform(b: Buffer, _e, done) {
    size += b.length
    if (size <= room) sum.update(b)
    // one that is too big is read on and dropped, so whoever sends it hears why; but not for ever
    if (size > Math.max(0, room) + READ_ON) return done(tooBig())
    done(null, size > room ? undefined : b)
  } })
  try {
    await pipeline(req, count, createWriteStream(part, { mode: 0o640, flags: 'wx' }))
    if (size > room) throw tooBig()
    if (size === 0) throw new No('the file is empty')
    renameSync(part, chat.fileAt(id))
    const kept = chat.keep(id, by, name, size)
    if (size >= ONCE_FROM) chat.once(id, sum.digest('hex'))
    return kept
  } catch (err) { rmSync(part, { force: true }); throw err }
}

/** Sends a file so that nothing in it runs. A part of it can be asked for, as films are. */
export function sendFile(chat: Chat, req: IncomingMessage, res: ServerResponse, f: FileRef): void {
  const path = chat.fileAt(f.id), { size } = statSync(path)
  const shown = f.type !== 'application/octet-stream'
  // what is in a file that was sent never changes: a browser that has it asks only whether it may still show it, and a chat full
  // of pictures is not brought anew each time it is opened
  const etag = `"${f.id}"`, rules = { etag, 'cache-control': 'private, no-cache' }
  if (!req.headers.range && req.headers['if-none-match']?.split(',').some((t) => t.trim().replace(/^W\//, '') === etag)) { res.writeHead(304, rules); res.end(); return }
  const head: Record<string, string> = {
    'content-type': f.type, ...rules, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox", 'accept-ranges': 'bytes',
    'content-disposition': `${shown ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
  }
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
  let start = 0, end = size - 1
  if (m && (m[1] || m[2])) {
    start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
    if (m[1] && m[2]) end = Math.min(end, Number(m[2]))
    if (start > end) { res.writeHead(416, { 'content-range': `bytes */${size}` }); res.end(); return }
    head['content-range'] = `bytes ${start}-${end}/${size}`
  }
  res.writeHead(head['content-range'] ? 206 : 200, { ...head, 'content-length': String(end - start + 1) })
  pipeline(createReadStream(path, { start, end }), res).catch(() => res.destroy())
}

/** The largest file that a page, or what it loads, may be. */
const MAX_PAGE = 20_000_000
/** At the end of a page that was sent: its frame can't lead anywhere, so a link out of it is told to the app, which asks the person.
 *  A link to a file that came along stays in the frame. */
const LINKS = `\n<script>addEventListener('click', (e) => {
  const a = e.defaultPrevented ? null : e.composedPath().find((x) => x.localName === 'a' && x.href)
  if (!a || typeof a.href !== 'string') return
  if (a.href.startsWith(location.href.replace(/[^/]*([?#].*)?$/, ''))) return a.removeAttribute('target')
  e.preventDefault()
  if (/^https?:/.test(a.href)) parent.postMessage({ evoflock: 'open', url: a.href }, '*')
})</script>\n`
/** A web page that was sent, to be run closed in (canvas-serve.ts). `along`: the files sent with it, which it finds by their names;
 *  a folder it writes before one is left out, since files are sent without theirs. */
export function pageOf(chat: Chat, id: string, along: unknown): { name: string; read(rel: string): Promise<Buffer | null> } {
  const page = chat.file(id, null)
  if (!page) throw new No('no such file', 404)
  if (!/\.html?$/i.test(page.name)) throw new No('it is not a web page')
  if (page.size > MAX_PAGE) throw new No('it is too large to be shown', 413)
  const name = canvasPath(encodeURIComponent(page.name)) === page.name ? page.name : 'page.html'
  const files = new Map((Array.isArray(along) ? along.slice(0, 50) : []).flatMap((x) => { const f = typeof x === 'string' ? chat.file(x, null) : null; return f ? [[f.name, f] as const] : [] }))
  return { name, async read(rel) {
    const last = rel.split('/').at(-1)!, f = last === name ? page : files.get(last)
    if (!f || f.size > MAX_PAGE) return null
    try {
      const data = await readFile(chat.fileAt(f.id))
      return /\.html?$/i.test(last) ? Buffer.concat([data, Buffer.from(LINKS)]) : data
    } catch { return null }
  } }
}

const BODY = 64 * 1024
async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const c of req) { size += (c as Buffer).length; if (size > BODY) throw new No('that is too long', 413); chunks.push(c as Buffer) }
  let v: unknown
  try { v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch { throw new No('the body must be JSON') }
  return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}
}

/** The chat for the creature `id`, known by its token. False when the address is none of the chat's. */
export async function chatForCreature(chat: Chat, id: number, req: IncomingMessage, res: ServerResponse, access?: (id: number) => Promise<Gate>): Promise<boolean> {
  const url = new URL(req.url ?? '/', 'http://board'), path = url.pathname
  if (!path.startsWith('/chat/')) return false
  try {
    chat.settle()
    const me = chat.me(id)
    if (!me) throw new No('Talk is closed for you now', 409)
    const what = `${req.method} ${path.slice('/chat'.length)}`
    // what the policies say (access.ts). Reading is for Talk as a whole; writing is asked for the room it is written in
    const gate = access ? await access(id) : null
    if (gate && req.method === 'GET' && !gate.sees('chat:read', 'room:any')) throw new No('your person has not allowed you to read in Talk', 403)
    const need = async (act: string, n?: unknown) => { const room = n === undefined ? null : chat.roomOfN(me, n); await gate?.need(`chat:${act}`, `room:${room?.id ?? 'any'}`, room?.name ?? '') }
    if (what === 'GET /next') {
      const num = (k: string) => { const v = url.searchParams.get(k) ?? '0'; return /^\d{1,15}$/.test(v) ? Number(v) : 0 }
      chat.knows(me, (url.searchParams.get('can') ?? '').split(' ').filter((w) => /^[a-z]{1,20}$/.test(w)).slice(0, 20).join(' '))
      send(res, 200, chat.next(me, num('after'), num('read')))
    } else if (what === 'POST /files') { await need('files'); send(res, 200, await takeFile(chat, req, me, url.searchParams.get('name'))) }
    else if (what.startsWith('GET /files/')) {
      const f = chat.file(path.slice('/chat/files/'.length), me)
      if (!f) throw chat.wasErased(path.slice('/chat/files/'.length)) ? new No('your person erased this file; ask for it again if you need it', 410) : new No('no such file', 404)
      sendFile(chat, req, res, f)
    } else if (what === 'POST /say') { const b = await readBody(req); await need('write', b.room); send(res, 200, chat.sayAs(me, b)) }
    else if (what === 'POST /face') { const b = await readBody(req); await need('write'); chat.faceAs(me, b.message, b.face); send(res, 200, { ok: true }) }
    else if (what === 'POST /view') { const b = await readBody(req); await need('write'); send(res, 200, chat.feedAs(me, b)) }
    else if (what === 'POST /answer') { const b = await readBody(req); await need('write'); send(res, 200, { answers: chat.standAs(me, b.message, b.answer) }) }
    else throw new No('not found', 404)
  } catch (err) {
    if (res.headersSent) { res.destroy(); return true }
    if (!(err instanceof No) && !(err instanceof Barred)) console.error('chat:', err)
    send(res, err instanceof No || err instanceof Barred ? err.status : 500, { error: err instanceof No || err instanceof Barred ? err.message : 'the chat failed' })
  }
  return true
}

/** Who lives on this host, from the keeper's own records and each creature's brain. */
export function peopleOf(o: { ids(): number[]; /** its keeper's folder and its brain */ place(id: number): { keeper: string; brain: string } | null; clock(): number; /** the folder of the house, where the names of the roles are */ house?: string }): People {
  const last = (id: number) => { const p = o.place(id); return p ? readLives(p.keeper).at(-1) : undefined }
  // asked for each member again and again within one answer
  const names = new Map<number, { at: number; name: string | null }>()
  return {
    ids: o.ids,
    name(id) {
      const had = names.get(id)
      if (had && Math.abs(o.clock() - had.at) < 2000) return had.name
      const l = last(id)
      let name: string | null = null, db
      if (l?.diedAt === null) try {
        db = openBrain(o.place(id)!.brain)
        name = cleanName((db.prepare("SELECT value FROM state WHERE key = 'name'").get() as { value: string } | undefined)?.value ?? null)
      } catch { /* no brain yet, or none that can be read */ } finally { db?.close() }
      // the record has the name it had, for one whose brain cannot be read
      name ??= l?.name ?? null
      names.set(id, { at: o.clock(), name })
      return name
    },
    role(id) {
      const l = o.house ? last(id) : undefined
      return l?.diedAt === null ? roleNameOf(o.house!, id, l.lifeId) : null
    },
    bornAs(id) {
      const p = o.place(id), l = last(id)
      return p && l?.diedAt === null ? draftName(p.keeper, l.lifeId) : null
    },
    life(id) {
      const l = last(id)
      // no record is no answer: nobody is put out of a room for that
      return !l ? undefined : l.diedAt !== null ? null : { id: l.lifeId, bornAt: l.bornAt, alone: l.mode === 'alone', ...(l.copyOf ? { copy: true as const } : {}) }
    },
    comes(id) {
      const p = o.place(id), l = last(id), t = p && l?.diedAt === null && !l.copyOf ? readOnTask(p.keeper, l.lifeId) : null
      return t && { agents: t.agents === true }
    },
    off(id) {
      const p = o.place(id), l = last(id)
      if (!p || l?.diedAt !== null) return false
      const t = readOnTask(p.keeper, l.lifeId)
      return ['paused', 'stopped'].includes(howIs(p.brain, t ? t.held === true : existsSync(join(dirname(p.brain), 'control', 'pause')), o.clock(), t?.ready).state)
    },
    room(id) { const p = id === 1 ? null : o.place(id); return p ? readRoom(p.keeper) : null },
    wants(id) {
      const p = o.place(id), l = last(id)
      return p && l?.diedAt === null ? readWants(p.keeper, l.lifeId) : null
    },
  }
}
export const peopleHere = (roots: Roots, creatureData: string, bareHost: boolean, clock: () => number): People => peopleOf({
  ids: () => [...(bareHost ? [1] : []), ...readRegistry(roots.keeperData).map((c) => c.id)], clock, house: roots.keeperData,
  place: (id) => id === 1 ? { keeper: roots.keeperData, brain: join(creatureData, 'brain.db') } : { keeper: pathsOf(roots, id).keeper, brain: join(pathsOf(roots, id).data, 'brain.db') },
})
