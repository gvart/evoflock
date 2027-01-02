import type { IncomingMessage, ServerResponse } from 'node:http'
import { Barred, type Gate } from './access-gate.ts'
import { WB_LEVELS, WB_NEEDS } from './access-rules.ts'
import { No, type Chat, type Life } from './chat.ts'
import { readSmall } from './role-serve.ts'
import { MAY, type Whiteboards } from './whiteboards.ts'
import { wentWrong } from './full.ts'

/** The whiteboards as creatures reach them: under /whiteboard on the board's address, with the same token. What comes back is
 *  told in words, for one that cannot see the surface. What the person allowed (the Access page) is asked first. */
export type WhiteboardServe = { whiteboards: Whiteboards; chat: Chat; access?: (id: number) => Promise<Gate>
  /** Access keeps what one may do on a single whiteboard; null takes it away. Without it nobody can be brought with a level. */
  level?: (creature: number, board: number, level: number | null) => Promise<number | null> }
/** What one may do on a whiteboard where nothing was set for it: who made it manages it, the others change it, as before there were levels. */
export const levelOr = (set: number | undefined | null, maker: boolean): number => set ?? (maker ? 3 : 2)

const MAX_BODY = 1024 * 1024
const send = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)) }

/** Whiteboards hold the pictures on them, and lend them to those who are on the same one. */
export function withPictures(whiteboards: Whiteboards, chat: Chat): void {
  const before = chat.lent
  chat.lent = (id, by) => before?.(id, by) ?? whiteboards.lends(id, by)
}

export function whiteboardForCreature(o: WhiteboardServe) {
  const w = o.whiteboards
  withPictures(w, o.chat)
  /** What one act comes to, in words. */
  async function act(me: Life, gate: Gate | null, b: Record<string, unknown>): Promise<string> {
    /** What it may do on one it is on: look (0), comment (1), edit (2) or manage (3). Its own it manages. */
    const levelOn = (board: number, who = me.creature, g = gate): number => (w.isOwn(board) ? 3 : levelOr(g?.level?.(board), w.makerOf(board) === who))
    const need = async (what: string, board: unknown, named = '', bring?: { who: number; board: number }) => {
      const least = WB_NEEDS[what]
      if (least !== undefined && typeof board === 'number' && w.isOn(board, me) && levelOn(board) < least) throw new Barred(`on this whiteboard you may ${MAY[levelOn(board)]}. Whoever manages it, or your person, can let you do more`)
      await gate?.need(`whiteboard:${what}`, `whiteboard:${typeof board === 'number' ? board : '*'}`, named || (typeof board === 'number' ? JSON.stringify(w.titleOf(board)).slice(0, 200) : ''), bring)
    }
    const asLevel = (v: unknown, or: number): number => { if (v === undefined) return or; const i = (WB_LEVELS as readonly unknown[]).indexOf(v); if (i < 0) throw new No(`as is one of: ${WB_LEVELS.join(', ')}`); return i }
    const called = (id: number) => w.called(id)
    /** The whiteboard it manages, and the other one that this is about. */
    const managed = async (board: unknown, whom: unknown, doing: (title: string, name: string) => string, brings = false) => {
      if (typeof board !== 'number' || !w.isOn(board, me) || !sees(board)) throw new No('there is no such whiteboard', 404)
      if (w.isOwn(board)) throw new No('this one is your own: only you and your person see it', 409)
      const other = w.lifeFor(whom)
      if (other.creature === me.creature) throw new No('that is you')
      const title = w.list(me).find((v) => v.id === board)!.title
      // somebody who is on it already is not asked for
      if (brings && w.isOn(board, other)) throw new No(`${called(other.creature)} is on it already; say what it may do with level`, 409)
      await need('manage', board, doing(title, called(other.creature)), brings ? { who: other.creature, board } : undefined)
      return { board, other, title }
    }
    const sees = (board: number) => !gate || gate.sees('whiteboard:read', `whiteboard:${board}`)
    const { do: what, board, thing, ...rest } = b
    // without a number it is its own
    const own = () => w.ownOf(me.creature)!.id, at = board === undefined ? own() : board
    switch (what) {
      case 'list': {
        const mine = own(), all = w.list(me).filter((v) => sees(v.id))
        return [w.joins(me.creature) ? 'The whiteboards you are on:' : 'Your whiteboard:', ...all.map((v) => `  ${v.id}: ${JSON.stringify(v.title)}${v.id === mine ? ' (your own: only you and your person see it)' : ` with ${v.members.filter((m) => m.creature !== me.creature).map((m) => m.name ?? `number ${m.creature}`).join(', ') || 'your person'}`}, ${v.things} thing${v.things === 1 ? '' : 's'}${v.fresh ? `, ${v.fresh} change${v.fresh === 1 ? '' : 's'} since you looked` : ''}${v.id === mine ? '' : `; you may ${MAY[levelOn(v.id)]}`}${v.about ? `. For: ${JSON.stringify(v.about.length > 160 ? `${v.about.slice(0, 159)}…` : v.about)}` : ''}`)].join('\n')
      }
      case 'look': {
        if (typeof at !== 'number' || !sees(at)) throw new No('there is no such whiteboard', 404)
        const text = thing === undefined ? w.told(at, me) : w.thingTold(at, me, thing)
        // one thing read is not the whole whiteboard looked at
        if (thing === undefined) w.see(at, me)
        return thing === undefined && !w.isOwn(at) ? `${text}\nHere you may ${MAY[levelOn(at)]}.` : text
      }
      case 'new': {
        if (!w.joins(me.creature)) throw new No('you have one whiteboard, your own', 409)
        await need('found', undefined, typeof rest.title === 'string' ? rest.title.slice(0, 80) : '')
        const v = w.create({ title: rest.title, about: rest.about, team: rest.team }, me)
        return `The whiteboard ${JSON.stringify(v.title)} is there, with the number ${v.id}. On it: ${v.members.map((m) => m.name ?? `number ${m.creature}`).join(', ')} and your person. You made it, so you manage it: bring others with bring, and say what each may do with level.`
      }
      case 'put': {
        await need('write', at)
        if (rest.kind === 'picture' && rest.file !== undefined) { const [f] = o.chat.filesBy([rest.file], me); rest.name ??= f!.name }
        const i = w.put(at, me, rest)
        if (i.kind === 'picture') o.chat.hold(o.chat.filesBy([i.data.file], null), `whiteboard:${i.id}`)
        return i.kind === 'line' ? `The arrow is there, as number ${i.id}.` : i.kind === 'app' ? `The app is there, as number ${i.id}, at ${i.x},${i.y}, ${i.w} wide and ${i.h} high. It runs closed in: it reaches neither the network nor anything outside itself.` : `It is there, as number ${i.id}, at ${i.x},${i.y}, ${i.w} wide and ${i.h} high.`
      }
      case 'change': {
        await need('write', at)
        if (rest.state !== undefined) {
          const { state, ...other } = rest
          w.setAppState(at, me, thing, state)
          if (!Object.keys(other).length) return 'Kept. An app that runs gets it at once, as a message {evoflock: "state", state}.'
          return `Kept, and ${(w.alter(at, me, thing, other), 'changed')}.`
        }
        const i = w.alter(at, me, thing, rest)
        return i.kind === 'doc' ? `Changed. The document is at draft ${i.data.draft}.` : i.kind === 'app' ? `Changed. The app is at version ${i.data.version}; your person sees it when they run it again.` : 'Changed.'
      }
      case 'remove': await need('write', at); w.remove(at, me, thing); return 'It is taken away. Your person can bring it back.'
      case 'comment': {
        await need('comment', at)
        const t = w.comment(at, me, { item: thing, thread: rest.thread, text: rest.text, asks: rest.asks, x: rest.x, y: rest.y })
        return `Your comment is there, in thread ${t.id}.${!w.joins(me.creature) ? ' Your person can read it there.' : t.asks ? ' It waits for your person.' : at === own() ? ' Your person reads it there.' : ' The others on the whiteboard read it when they are next awake.'}`
      }
      case 'ready': if (!w.joins(me.creature)) throw new No('your person looks at your whiteboard as it is; nothing has to be handed over', 409); await need('write', at); w.ready(at, me, thing, rest.note); return 'Your person is shown that this section is ready for them. You are told what they say.'
      case 'bring': {
        const as = asLevel(rest.as, 1)
        const { board: b, other, title } = await managed(at, rest.who, (t, n) => `bring ${n} onto the whiteboard ${JSON.stringify(t)}, to ${WB_LEVELS[as]}`, true)
        if (!w.joins(other.creature)) throw new No(`${called(other.creature)} lives on its own for now and is on no whiteboard but its own`, 409)
        if (w.isOn(b, other)) throw new No(`${called(other.creature)} is on it already; say what it may do with level`, 409)
        // only one it has met: in a room of Talk, or on another whiteboard
        if (!w.together(me, other) && !o.chat.known().some((k) => (k.a === me.creature && k.b === other.creature) || (k.b === me.creature && k.a === other.creature))) throw new No('you can only bring one you know: from a room of Talk or from another whiteboard', 403)
        if (!o.level) throw new No('nobody can be brought here; ask your person', 409)
        await o.level(other.creature, b, as)
        w.change(b, { add: [other.creature], level: as }, me)
        return `${called(other.creature)} is on the whiteboard ${JSON.stringify(title)} now and may ${MAY[as]}. Your person sees that you did this and can undo it.`
      }
      case 'level': {
        const as = asLevel(rest.as, -1)
        if (as < 0) throw new No(`say as: one of ${WB_LEVELS.join(', ')}`)
        const { board: b, other, title } = await managed(at, rest.who, (t, n) => `let ${n} ${WB_LEVELS[as]} on the whiteboard ${JSON.stringify(t)}`)
        if (!w.isOn(b, other)) throw new No(`${called(other.creature)} is not on it; bring it first`, 404)
        if (w.makerOf(b) === other.creature) throw new No(`${called(other.creature)} made this whiteboard: only your person changes what it may do`, 403)
        if (!o.level) throw new No('that cannot be changed here; ask your person', 409)
        const was = await o.level(other.creature, b, as)
        w.apart(b, other.creature)
        w.levelSet(b, me, other.creature, as, levelOr(was ?? undefined, false))
        return `${called(other.creature)} may ${MAY[as]} on the whiteboard ${JSON.stringify(title)} now.`
      }
      case 'off': {
        const { board: b, other, title } = await managed(at, rest.who, (t, n) => `take ${n} off the whiteboard ${JSON.stringify(t)}`)
        if (!w.isOn(b, other)) throw new No(`${called(other.creature)} is not on it`, 404)
        if (w.makerOf(b) === other.creature) throw new No(`${called(other.creature)} made this whiteboard: only your person takes it off`, 403)
        w.change(b, { remove: [other.creature] }, me)
        await o.level?.(other.creature, b, null)
        return `${called(other.creature)} is not on the whiteboard ${JSON.stringify(title)} any more.`
      }
      case 'leave': {
        if (typeof at !== 'number' || !w.isOn(at, me) || !sees(at)) throw new No('there is no such whiteboard', 404)
        if (w.isOwn(at)) throw new No('this one is your own; it stays with you', 409)
        w.change(at, { remove: [me.creature] }, me)
        await o.level?.(me.creature, at, null)
        return 'You are not on that whiteboard any more. What you put there stays.'
      }
      default: throw new No('do is one of: list, look, new, put, change, remove, comment, ready, bring, level, off, leave')
    }
  }
  return async function route(id: number, req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const path = new URL(req.url ?? '/', 'http://board').pathname
    if (path !== '/whiteboard' && !path.startsWith('/whiteboard/')) return false
    try {
      const me = w.me(id)
      if (!me) throw new No('not found', 404)
      if (`${req.method} ${path}` !== 'POST /whiteboard/do') throw new No('not found', 404)
      // a room of Talk it came into is on some whiteboards as one row: it is on them too, with what the room may do there
      if (o.level && o.access && w.joins(id)) for (const { board, room } of w.ofRooms(o.chat.roomIdsOf(me))) {
        if (w.isOn(board, me) || w.keptOut(board, id)) continue
        const first = w.withRoom(board)[0], level = first === undefined ? 0 : (await o.access(first)).level?.(board) ?? 0
        await o.level(id, board, level)
        w.change(board, { add: [id], level, via: room })
      }
      const gate = o.access ? await o.access(id) : null
      send(res, 200, { say: await act(me, gate, await readSmall(req, MAX_BODY)) })
    } catch (err) {
      const known = err instanceof No || err instanceof Barred
      if (!known) console.error('whiteboard:', err)
      send(res, known ? err.status : 500, { error: known ? err.message : wentWrong(err, 'that failed') })
    }
    return true
  }
}
