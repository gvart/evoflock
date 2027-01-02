import { existsSync, readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { isQuiet } from './about-me.ts'
import type { Afar } from './afar.ts'
import { Board } from './board.ts'
import { REMOTE_BASE } from './board-server.ts'
import { quotes, type CatchAnswer, type Heard } from './catch-up.ts'
import { Chat, KINDS, No, type BrainWord, type FileAsk, type Kind, type Life, type People, type RoomView, type WordView } from './chat.ts'
import { pageOf, sendFile, syncTalk, takeFile } from './chat-serve.ts'
import type { CatchCommand, Command, Result } from './helper.ts'
import { tiesOf, type Feelings } from './ties.ts'
import { isFull, wentWrong } from './full.ts'

/** The one chat, for the owner: /api/chat and below. */
export type ChatContext = {
  chatDb: string
  /** where creatures met before there were rooms */
  boardDb?: string
  now: () => number
  people: People
  /** the creatures of paired hosts, which are in `people` too */
  afar?: { of: Afar; /** as talk, from its host, with the life it is of; throws when that does not answer */ talk(id: number, count: number, before: number): Promise<{ life: number | null; rows: BrainWord[] }>
    /** whether its host answers now */ here(host: string): boolean; pairedAt(host: string): number }
  /** what a creature and its owner said to each other alone, from its brain, up to `count` before the message `before`, in
   *  order; null when that cannot be read */
  talk(id: number, count: number, before: number): BrainWord[] | null
  /** what it said of how it feels, from its brain; null when that cannot be read */
  feelings(id: number): Feelings | null
  talkUnread(id: number): number
  markTalk(id: number): void
  /** a command to the helper for one creature, kept in its log */
  tell(id: number, c: Command, note: Record<string, unknown>): Promise<Result>
  /** asks the helper for something about the chat itself; `note`: kept in the log */
  ask(c: CatchCommand, note?: Record<string, unknown>): Promise<Result>
  /** how long a page waits to hear that words got through; 2 seconds if left out */ patience?: number
  /** the name of a project that needs this room as it is */
  uses?(room: number): string | null
  /** who leads the project of this room */
  leads?(room: number): number | null
  /** an address to run a page at, closed in, for the app itself and a short time; null: whoever asks is not the app */
  live?(req: IncomingMessage, read: (rel: string) => Promise<Buffer | null>, page: string): string | null
  /** what a look is like that an agent proposed in a file, and with `keep` the home keeps it (web-looks.ts proposed) */
  look?(raw: Buffer, o: { file: string; from: string | null; keep: boolean }): unknown
  json(res: ServerResponse, status: number, body: unknown): void
  readBody(req: IncomingMessage): Promise<unknown>
}
const PAGE = 300
/** How long the page waits to hear that it got through, and when it is tried again. */
const PATIENCE = 2000, AGAIN = [3000, 10_000, 30_000, 60_000, 60_000, 60_000, 300_000]
const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {})

/** Creatures that wrote in the same thread under their own names, in the lives they live now. */
function metOnBoards(boardDb: string, now: () => number, people: People): [Life, Life][] {
  if (!existsSync(boardDb)) return []
  const lives = new Map(people.ids().flatMap((id) => { const l = people.life(id), name = people.name(id); return l && name ? [[id, { ...l, name }] as const] : [] }))
  const b = new Board(boardDb, now, { readOnly: true })
  try {
    const threads = new Map<number, Set<number>>()
    for (const p of b.db.prepare('SELECT thread_id AS thread, creature_id AS creature, name, at FROM posts').all() as { thread: number; creature: number; name: string | null; at: number }[]) {
      const l = lives.get(p.creature)
      if (l && l.bornAt !== null && p.at >= l.bornAt && p.name === l.name) threads.set(p.thread, (threads.get(p.thread) ?? new Set()).add(p.creature))
    }
    return [...threads.values()].flatMap((s) => { const ids = [...s]; return ids.flatMap((x, i) => ids.slice(i + 1).map((y): [Life, Life] => [{ creature: x, life: lives.get(x)!.id }, { creature: y, life: lives.get(y)!.id }])) })
  } finally { b.close() }
}

export function chatRoutes(c: ChatContext) {
  let made: Chat | undefined
  /** Opened when it is first asked for: a page that never does makes no file. */
  const chat = (): Chat => {
    if (!made) {
      made = new Chat(c.chatDb, c.now, c.people)
      made.leads = (room) => c.leads?.(room) ?? null
      made.before(() => { try { return c.boardDb ? metOnBoards(c.boardDb, c.now, c.people) : [] } catch (err) { console.error('chat: whom they met on boards', err); return [] } })
    }
    return made
  }
  /** What is only brought up to date before the chat is read: with a full disk it is read as it was. */
  function ifRoom(fn: () => void): void { try { fn() } catch (err) { if (!isFull(err)) throw err; console.error('chat: the disk is full, so it is shown as it was') } }
  /** Its brain back to what is here already; the first time all of it. */
  function sync(ch: Chat, id: number): void { ifRoom(() => syncTalk(ch, id, (count, before) => c.talk(id, count, before))) }
  const isAfar = (id: number) => id >= REMOTE_BASE
  /** The same for one on a paired host, asked there. */
  async function syncAfar(ch: Chat, id: number): Promise<void> {
    const life = c.people.life(id)?.id, at = c.afar!.of.at(id), have = ch.syncedTo(id), rows: BrainWord[] = []
    if (life === undefined || !at) return
    for (let before = Number.MAX_SAFE_INTEGER; ;) {
      const page = await c.afar!.talk(id, PAGE, before)
      // somebody else lives there by now
      if (page.life !== null && page.life !== life) return
      rows.unshift(...page.rows)
      if (page.rows.length < PAGE || page.rows[0]!.at < have) break
      before = page.rows[0]!.id
    }
    if (c.people.life(id)?.id !== life) return
    ch.sync(id, rows)
    // what it said before this was kept here is not new to the owner
    if (have === 0) ch.seeUntil(ch.roomWith(id), Math.max(c.afar!.of.since, c.afar!.pairedAt(at.host)))
  }
  /** The same for a page that waits: with what is here already when the host is away. */
  async function fresh(ch: Chat, id: number): Promise<void> {
    if (!c.afar!.here(c.afar!.of.at(id)?.host ?? '')) return
    try { await syncAfar(ch, id) } catch (err) { console.error('chat: asking a paired host:', (err as Error).message) }
  }
  // by creature: its newest question that is here already
  const askedAt = new Map<number, string>()
  // by creature: up to which of its messages this has been done
  const taken = new Map<number, string>()
  /** What a paired host said of its creatures: who lives there. Of each, how much it wrote that still waits for an answer. */
  async function fromHost(host: string, creatures: Record<string, unknown>[]): Promise<Map<number, number>> {
    const { of } = c.afar!, out = new Map<number, number>(), living: { id: number; n: number; said: unknown }[] = []
    for (const x of creatures) {
      const n = Number(x.id), life = x.lifeId
      // no life is no answer: nobody is put out of a room for that
      if (!Number.isInteger(n) || n < 1 || n > 9999 || typeof life !== 'number') continue
      const id = of.heard(host, n, { name: typeof x.name === 'string' ? x.name : null, life, dead: x.alive !== true, alone: x.mode === 'alone', copy: x.copy === true })
      if (x.alive === true) living.push({ id, n, said: x.said })
    }
    // a house without them makes no chat here
    if (living.length === 0 && !made) return out
    const ch = chat()
    ifRoom(() => ch.settle())
    for (const { id, n, said } of living) {
      const mark = `${c.people.life(id)?.id} ${said}`
      if (typeof said === 'number' && taken.get(id) !== mark) try { await syncAfar(ch, id); taken.set(id, mark) } catch { /* the next time */ }
      out.set(n, ch.unansweredFrom(id))
    }
    return out
  }

  // ---- as the page has it: a creature of a paired host is "h1:2" there
  const id_ = (n: number): number | string => (c.afar ? c.afar.of.global(n) : n)
  const local = (v: unknown): unknown => (c.afar ? c.afar.of.local(v) : v)
  const locals = (v: unknown): unknown => (Array.isArray(v) ? v.map(local) : v)
  const wordOut = (w: WordView) => ({ ...w, creature: w.creature === null ? null : id_(w.creature), readBy: w.readBy.map(id_), to: w.to && w.to.map(id_), only: w.only && { ...w.only, creature: id_(w.only.creature) }, faces: w.faces.map((f) => ({ ...f, who: f.who.map(id_) })), ask: w.ask && w.ask.map((o) => ({ ...o, who: o.who.map(id_) })) })
  const unreadIn = (r: RoomView) => (r.kind === 'one' && !r.closed && !isAfar(r.creature!) ? c.talkUnread(r.creature!) : r.unread)
  const unread = (r: RoomView) => ({ ...r, unread: Math.max(unreadIn(r), r.again), creature: r.creature === null ? null : id_(r.creature), lead: r.lead === null ? null : id_(r.lead), ...(r.asked ? { asked: r.asked.map((a) => ({ ...a, by: id_(a.by), who: a.who.map(id_), open: a.open.map(id_) })) } : {}), members: r.members.map((m) => ({ ...m, creature: id_(m.creature) })), last: r.last && wordOut(r.last) })

  // ---- words for one alone. They are taken at once and kept until its place has them, however busy its computer is
  const waiting = new Map<number, (r: Result) => void>(), going = new Set<number>(), tries = new Map<number, number>(), timers = new Map<number, NodeJS.Timeout>()
  let closed = false
  /** It did not get through now, but may later. The last ones are said here, or by a paired house from before `later`. */
  const isLater = (r: Result) => r.later === true || /did not answer|cannot (be )?reach|unreadable reply|not answer properly/.test(r.error ?? '')
  function again(ch: Chat, creature: number, ms: number): void {
    clearTimeout(timers.get(creature))
    timers.set(creature, setTimeout(() => void bring(ch, creature), ms).unref())
  }
  /** Brings one creature what it has still to get, in order. */
  async function bring(ch: Chat, creature: number): Promise<void> {
    if (closed || going.has(creature)) return
    going.add(creature)
    clearTimeout(timers.get(creature))
    try {
      for (let id = ch.nextPost(creature); id !== null; id = ch.nextPost(creature)) {
        const whole = ch.parcel(id)
        // the host of one afar may be from before a message had more than its words
        const p = isAfar(creature) && !ch.hears(creature) ? { text: whole.text } : whole
        const r = await c.tell(creature, { do: 'message', ...p }, { length: p.text.length, ...(whole.files.length ? { files: whole.files.length } : {}) })
        if (closed) return
        const heard = waiting.get(id)
        if (r.ok) { ch.posted(id); tries.delete(creature) } else if (isLater(r)) {
          const n = tries.get(creature) ?? 0
          tries.set(creature, n + 1)
          again(ch, creature, AGAIN[Math.min(n, AGAIN.length - 1)]!)
          heard?.(r)
          return
        } else if (heard) ch.unsay(id)
        else ch.lost(id, r.error ?? 'it could not be sent')
        heard?.(r)
      }
    } catch (err) {
      if (closed) return
      console.error('chat: words that wait:', err)
      again(ch, creature, AGAIN.at(-1)!)
    } finally { going.delete(creature) }
  }
  /** Into a room with one creature. What it does not take at all was not said; what it can't take now is brought later. */
  async function deliver(ch: Chat, id: number, roomId: number): Promise<void> {
    const r = ch.rooms().find((x) => x.id === roomId)!
    if (r.kind !== 'one') return
    ch.post(id)
    let timer: NodeJS.Timeout | undefined
    const first = new Promise<Result | null>((done) => { waiting.set(id, done); timer = setTimeout(() => done(null), c.patience ?? PATIENCE) })
    void bring(ch, r.creature!)
    const sent = await first
    clearTimeout(timer); waiting.delete(id)
    if (!sent || sent.ok || isLater(sent)) return
    throw new No(sent.error ?? 'it could not be sent', /Talk is closed|nobody lives here/.test(sent.error ?? '') ? 409 : 502)
  }
  // what waited when this program ended
  setTimeout(() => { if (closed || !existsSync(c.chatDb)) return; try { const ch = chat(); for (const id of ch.postsFor()) void bring(ch, id) } catch (err) { console.error('chat: words that wait:', err) } }, 2000).unref()

  const pairs = (l: [number, number][]) => l.map(([a, b]) => [id_(a), id_(b)])
  // ---- what the owner missed
  function missed(ch: Chat, room: RoomView, after: unknown, upTo: unknown) {
    for (const v of [after, upTo]) if (v !== undefined && !(typeof v === 'number' && Number.isSafeInteger(v) && v >= 0)) throw new No('after and upTo must be numbers of messages')
    return ch.missed(room.id, { ...(after === undefined ? {} : { after: after as number }), ...(upTo === undefined ? {} : { upTo: upTo as number }), ...(room.kind === 'one' && !isAfar(room.creature!) ? { unread: room.closed ? 0 : c.talkUnread(room.creature!) } : {}) })
  }
  const heard = (w: WordView): Heard => ({ n: w.id, by: w.creature === null ? null : w.name ?? 'a newcomer', text: w.text.slice(0, 1000), ...(w.files.length ? { files: w.files.slice(0, 5).map((f) => f.name) } : {}), ...(w.answers ? { answers: w.answers.id } : {}) })
  /** What was taken back since is in no line either. */
  const summaryOut = (ch: Chat, s: CatchAnswer) => ({ ...s, ...(s.lines ? { lines: s.lines.filter((l) => ch.still(l.message)) } : {}) })

  async function answer(req: IncomingMessage, res: ServerResponse, path: string, q: URLSearchParams): Promise<unknown> {
    const ch = chat(), method = req.method ?? 'GET'
    const body = async () => { try { return obj(await c.readBody(req)) } catch (err) { throw new No((err as Error).message) } }
    const num = (k: string) => { const v = q.get(k); return v !== null && /^\d{1,15}$/.test(v) ? Number(v) : undefined }
    const at = path.slice('/api/chat'.length)
    ifRoom(() => ch.settle())
    if (method === 'GET' && at === '') {
      const creatures = c.people.ids().flatMap((id) => {
        const l = c.people.life(id)
        if (!l) return []
        // one that has no room yet gets none on a full disk, and the others are shown
        try { ch.roomWith(id) } catch (err) { if (isFull(err)) return []; throw err }
        const at = c.afar && isAfar(id) ? c.afar.of.at(id) : null
        if (!at) sync(ch, id)
        return [{ id: id_(id), ...(at ? { host: at.host, away: !c.afar!.here(at.host) } : {}), name: c.people.name(id) ?? c.people.role?.(id) ?? null, alone: l.alone, hears: ch.hears(id) }]
      })
      return { rooms: ch.rooms().map(unread), creatures, known: ch.known().map((k) => ({ ...k, a: id_(k.a), b: id_(k.b) })) }
    }
    if (method === 'GET' && at === '/ties') {
      const t = tiesOf(ch, c.people, (id) => (isAfar(id) ? null : c.feelings(id)), c.now())
      return { creatures: t.creatures.map((x) => ({ ...x, id: id_(x.id) })), ties: t.ties.map((x) => ({ ...x, a: id_(x.a), b: id_(x.b) })) }
    }
    if (method === 'GET' && at === '/find') {
      const kind = q.get('kind') || undefined, limit = Math.min(200, num('limit') || 50)
      if (kind !== undefined && !Object.hasOwn(KINDS, kind)) throw new No(`kind must be one of ${Object.keys(KINDS).join(', ')}`)
      for (const id of c.people.ids()) if (!isAfar(id) && c.people.life(id)) sync(ch, id)
      const l = ch.find((q.get('q') ?? '').slice(0, 200), { kind: kind as Kind | undefined, room: num('room'), before: num('before'), limit: limit + 1, names: true })
      return { messages: l.slice(0, limit).map(wordOut), more: l.length > limit }
    }
    if (at === '/me' && (method === 'GET' || method === 'PUT')) { const me = method === 'PUT' ? ch.setAboutMe(await body()) : ch.aboutMe(); return { ok: true, me, quiet: isQuiet(me, c.now()) } }
    if (method === 'POST' && at === '/strangers') return { strangers: pairs(ch.strangers(locals((await body()).members))) }
    if (method === 'POST' && at === '/rooms') {
      const b = await body(), members = locals(b.members)
      // counted before it is open: from then on they know each other
      const strangers = pairs(ch.strangers(members)), id = ch.openRoom(b.name, members, local(b.lead))
      return { ok: true, room: unread(ch.rooms().find((r) => r.id === id)!), strangers }
    }
    if (method === 'GET' && at === '/files') {
      const kind = q.get('kind') || undefined, from = q.get('from') || undefined
      if (kind !== undefined && !['pictures', 'sounds', 'films', 'other'].includes(kind)) throw new No('kind must be pictures, sounds, films or other')
      const who = from === undefined ? undefined : from === 'you' ? 0 : Number(local(from))
      if (who !== undefined && !Number.isInteger(who)) throw new No('from must be you or an agent')
      for (const id of c.people.ids()) if (!isAfar(id) && c.people.life(id)) sync(ch, id)
      const key = <T extends { creature: number | null }>(x: T) => ({ ...x, creature: x.creature === null ? null : id_(x.creature) }), l = ch.allFiles((q.get('q') ?? '').slice(0, 200), { kind: kind as FileAsk['kind'], from: who, largest: q.get('order') === 'largest', skip: num('skip'), limit: num('limit') })
      const room = ch.filesRoom()
      return { files: l.files.map(key), more: l.more, room: { ...room, of: room.of.map(key) } }
    }
    // half as much again as everyone has, as often as the person wants it
    if (method === 'POST' && at === '/files/room') { const id = local((await body()).creature); if (typeof id !== 'number') throw new No('creature must be an agent of this home'); ch.giveRoom(id, 50, 1000); return { ok: true } }
    if (method === 'POST' && at === '/files/erase') return { ok: true, ...ch.eraseFiles((await body()).ids) }
    if (method === 'POST' && at === '/files') return { ok: true, file: await takeFile(ch, req, null, q.get('name')) }
    const f = /^\/files\/([a-f0-9]{24})$/.exec(at)
    if (method === 'GET' && f) {
      const file = ch.file(f[1]!, null)
      if (!file) throw new No('no such file', 404)
      sendFile(ch, req, res, file)
      return undefined
    }
    const lk = /^\/files\/([a-f0-9]{24})\/look$/.exec(at)
    if ((method === 'GET' || method === 'POST') && lk && c.look) {
      const file = ch.file(lk[1]!, null), from = ch.fileFrom(lk[1]!)
      if (!file || from === null || !/\.look$/i.test(file.name)) throw new No('no such look', 404)
      if (file.size > 64 * 1024) throw new No('that file is too large for a look', 413)
      const by = c.people.name(from)
      return { ok: true, from: by, creature: from, ...(c.look(readFileSync(ch.fileAt(file.id)), { file: file.id, from: by, keep: method === 'POST' }) as object) }
    }
    const fed = /^\/views\/(\d{1,9})$/.exec(at)
    if (method === 'GET' && fed) { const v = ch.fed(Number(fed[1])); return { ok: true, fed: v && { data: v.data, n: v.n, at: v.at, done: v.done } } }
    const run = /^\/files\/([a-f0-9]{24})\/live$/.exec(at)
    if (method === 'POST' && run && c.live) {
      const page = pageOf(ch, run[1]!, (await body()).with), url = c.live(req, page.read, page.name)
      if (url === null) throw new No('cross-origin request refused', 403)
      return { ok: true, url }
    }
    const r = /^\/rooms\/(\d{1,15})(\/messages|\/read|\/again|\/catch-up)?$/.exec(at)
    if (r) {
      const id = Number(r[1]), room = ch.rooms().find((x) => x.id === id)
      if (!room) throw new No('no such room', 404)
      const now = () => ({ ok: true, room: unread(ch.rooms().find((x) => x.id === id)!) })
      const project = () => { const p = c.uses?.(id); if (p) throw new No(`the project ${JSON.stringify(p)} needs this room: change its team, or end it first`, 409) }
      if (!r[2] && method === 'PATCH') { const b = await body(); if (b.remove !== undefined) project(); ch.changeRoom(id, { ...b, ...(b.add === undefined ? {} : { add: locals(b.add) }), ...(b.remove === undefined ? {} : { remove: locals(b.remove) }), ...(b.lead === undefined ? {} : { lead: local(b.lead) }) }); return now() }
      if (!r[2] && method === 'DELETE') { project(); ch.closeRoom(id); return now() }
      if (r[2] === '/messages' && method === 'GET') {
        if (room.kind === 'one' && !room.closed) { if (isAfar(room.creature!)) await fresh(ch, room.creature!); else sync(ch, room.creature!) }
        return { messages: ch.words(id, { before: num('before'), after: num('after'), limit: num('limit'), pinned: q.get('pinned') === '1' }).map(wordOut) }
      }
      if (r[2] === '/messages' && method === 'POST') {
        const b = await body(), said = ch.say(id, { ...b, only: local(b.only) })
        if (!said.before) await deliver(ch, said.id, id)
        return { ok: true, ...said }
      }
      if (r[2] === '/read' && method === 'POST') {
        const b = await body()
        ch.see(id, b.message)
        if (room.kind === 'one' && !room.closed && !isAfar(room.creature!)) c.markTalk(room.creature!)
        return { ok: true }
      }
      if (r[2] === '/again' && method === 'POST') { ch.seeAgain(id, (await body()).message); return { ok: true } }
      if (r[2] === '/catch-up' && (method === 'GET' || method === 'POST')) {
        if (room.kind === 'one' && !room.closed && !isAfar(room.creature!)) sync(ch, room.creature!)
        const b = method === 'POST' ? await body() : { after: num('after'), upTo: num('upTo') }
        const of = missed(ch, room, b.after, b.upTo), { after, upTo } = of
        const from = { after, upTo, missed: of.theirs }
        if (method === 'GET') return { ...from, lines: quotes(of.words) }
        if (from.missed === 0) throw new No('nothing new was said here', 409)
        const start = b.start === true
        const a = await c.ask({ do: 'catch-up', model: b.model, ...(b.start === undefined ? {} : { start: b.start }), words: of.words.map(heard) }, start ? { room: id } : undefined)
        if (!a.ok) throw new No(a.error ?? 'the helper failed', a.status ?? 502)
        return { ok: true, ...from, estimate: a.estimate, ...(a.catch ? { summary: summaryOut(ch, a.catch) } : {}) }
      }
    }
    const s = /^\/catch-up\/([a-f0-9]{16})$/.exec(at)
    if (s && (method === 'GET' || method === 'DELETE')) {
      const a = await c.ask({ do: method === 'GET' ? 'catch-get' : 'catch-stop', id: s[1]! })
      if (!a.ok || !a.catch) throw new No(a.error ?? 'the helper failed', a.status ?? 502)
      return { summary: summaryOut(ch, a.catch) }
    }
    const m = /^\/messages\/(\d{1,15})(\/undo|\/pin|\/face|\/answer|\/pass)?$/.exec(at)
    if (m) {
      const id = Number(m[1]), on = method !== 'DELETE'
      if (!m[2] && method === 'PATCH') { const b = await body(); ch.edit(id, b.text, b.namesOk); return { ok: true } }
      if (!m[2] && method === 'DELETE') { ch.takeBack(id); return { ok: true } }
      if (m[2] === '/undo' && method === 'POST') { ch.bringBack(id); return { ok: true } }
      if (m[2] === '/pin' && (method === 'PUT' || !on)) { ch.pin(id, on); return { ok: true } }
      if (m[2] === '/face' && (method === 'PUT' || !on)) { ch.face(id, on ? (await body()).face : q.get('face'), on); return { ok: true } }
      if (m[2] === '/answer' && (method === 'PUT' || !on)) {
        const a = on ? (await body()).answer : null
        if (on && typeof a !== 'number') throw new No('answer must be the number of an answer, from 0')
        ch.stand(id, a)
        return { ok: true }
      }
      if (m[2] === '/pass' && method === 'POST') {
        const to = (await body()).room, made = ch.pass(id, to)
        await deliver(ch, made, to as number)
        return { ok: true, id: made }
      }
    }
    throw new No('not found', 404)
  }

  return {
    chat,
    /** What was said in private since, from the brains of those who live here. */
    fresh(): void { const ch = chat(); ifRoom(() => ch.settle()); for (const id of c.people.ids()) if (!isAfar(id) && c.people.life(id)) sync(ch, id) },
    key: id_,
    /** For Federation: called with what a paired host has. */
    fromHost,
    /** What the owner has not read of those on paired hosts, by their ids on the page. */
    unreadAfar: (): Record<string, number> => (made || c.afar?.of.people.ids().length ? Object.fromEntries(c.afar?.of.people.ids().map((id) => [String(id_(id)), chat().unreadFrom(id)]) ?? []) : {}),
    /** What they wrote that was neither answered nor put aside, the same way. */
    unansweredAfar: (): Record<string, number> => (made || c.afar?.of.people.ids().length ? Object.fromEntries(c.afar?.of.people.ids().map((id) => [String(id_(id)), chat().unansweredFrom(id)]) ?? []) : {}),
    /** When the owner last wrote to one alone; 0 for never, or without a chat. */
    lastSaidTo: (id: number): number => (made || existsSync(c.chatDb) ? chat().lastSaidTo(id) : 0),
    /** What they asked their person in Talk that still waits. `last`: the newest question in the brain of one here, null for none;
     *  a new one is brought over first. */
    questions(ids: number[], last: (id: number) => string | null): (WordView & { of: number })[] {
      const news = ids.flatMap((id) => { const mark = last(id); return mark !== null && askedAt.get(id) !== mark ? [{ id, mark }] : [] })
      if (!news.length && !made && !existsSync(c.chatDb)) return []
      const ch = chat()
      for (const { id, mark } of news) { sync(ch, id); askedAt.set(id, mark) }
      return ch.questions().map((w) => ({ ...w, of: w.creature! }))
    },
    /** The person's answer to one of these, or `null` to put it aside. False: it doesn't wait any more. */
    async answerQuestion(word: number, text: unknown): Promise<boolean> {
      const ch = chat(), w = ch.question(word)
      if (!w) return false
      if (text === null) { ch.keepCommand(w.room, w.text, { ok: true, say: 'You put it aside', answered: true }, word); return true }
      const said = ch.say(w.room, { text, answers: word, namesOk: true })
      await deliver(ch, said.id, w.room)
      return true
    },
    /** What the person answered to a question of one stands in their conversation, for the person alone. */
    keepAnswer(global: string, text: string, did: Record<string, unknown>): void {
      const id = c.people.ids().find((x) => String(id_(x)) === global)
      if (id === undefined || !c.people.life(id)) return
      const ch = chat()
      ch.keepCommand(ch.roomWith(id), text, did)
    },
    /** Puts aside what one on a paired host wrote. False: nobody of this id is there. */
    putAsideAfar(global: string, message: number): boolean {
      const id = local(global)
      if (typeof id !== 'number' || !isAfar(id) || !c.people.life(id)) return false
      chat().putAside(id, message)
      return true
    },
    /** What is still being tried and switched on: every engine is told with its next call. */
    tries(l: readonly string[]): void { if (JSON.stringify(chat().tries()) !== JSON.stringify(l)) chat().setTries(l) },
    /** Whether the owner does not want to be written to now. Without a chat nobody said so. */
    quiet: (): boolean => (made || existsSync(c.chatDb) ? isQuiet(chat().aboutMe(), c.now()) : false),
    /** The owner has read all that one on a paired host wrote. */
    async readAfar(global: string): Promise<boolean> {
      const id = local(global)
      if (typeof id !== 'number' || !isAfar(id) || !c.people.life(id)) return false
      await fresh(chat(), id)
      chat().see(chat().roomWith(id))
      return true
    },
    /** Whether a request brings a file, and not JSON as every other does. */
    takesFile: (req: IncomingMessage, path: string) => req.method === 'POST' && path === '/api/chat/files' && /^application\/octet-stream\b/i.test(req.headers['content-type'] ?? ''),
    async route(req: IncomingMessage, res: ServerResponse, path: string, q: URLSearchParams): Promise<boolean> {
      if (path !== '/api/chat' && !path.startsWith('/api/chat/')) return false
      try {
        const v = await answer(req, res, path, q)
        if (v !== undefined) c.json(res, 200, v)
      } catch (err) {
        if (res.headersSent) { res.destroy(); return true }
        if (!(err instanceof No)) { console.error('web: chat', err); c.json(res, 500, { ok: false, error: wentWrong(err, 'the chat failed; the log has the details') }) } else c.json(res, err.status, { ok: false, error: err.message, ...err.more })
      }
      return true
    },
    close: () => { closed = true; for (const t of timers.values()) clearTimeout(t); made?.close(); made = undefined },
  }
}
