import type { IncomingMessage, ServerResponse } from 'node:http'
import { Barred, type Gate } from './access-gate.ts'
import { No, type Chat, type Life } from './chat.ts'
import { readSmall } from './role-serve.ts'
import type { Whiteboards } from './whiteboards.ts'

/** The whiteboards as creatures reach them: under /whiteboard on the board's address, with the same token. What comes back is
 *  told in words, for one that cannot see the surface. What the person allowed (the Access page) is asked first. */
export type WhiteboardServe = { whiteboards: Whiteboards; chat: Chat; access?: (id: number) => Promise<Gate> }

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
    const need = async (what: string, board: unknown, named = '') => { await gate?.need(`whiteboard:${what}`, `whiteboard:${typeof board === 'number' ? board : '*'}`, named) }
    const sees = (board: number) => !gate || gate.sees('whiteboard:read', `whiteboard:${board}`)
    const { do: what, board, thing, ...rest } = b
    // without a number it is its own
    const own = () => w.ownOf(me.creature)!.id, at = board === undefined ? own() : board
    switch (what) {
      case 'list': {
        const mine = own(), all = w.list(me).filter((v) => sees(v.id))
        return [w.joins(me.creature) ? 'The whiteboards you are on:' : 'Your whiteboard:', ...all.map((v) => `  ${v.id}: ${JSON.stringify(v.title)}${v.id === mine ? ' (your own: only you and your person see it)' : ` with ${v.members.filter((m) => m.creature !== me.creature).map((m) => m.name ?? `number ${m.creature}`).join(', ') || 'your person'}`}, ${v.things} thing${v.things === 1 ? '' : 's'}${v.fresh ? `, ${v.fresh} change${v.fresh === 1 ? '' : 's'} since you looked` : ''}`)].join('\n')
      }
      case 'look': {
        if (typeof at !== 'number' || !sees(at)) throw new No('there is no such whiteboard', 404)
        const text = thing === undefined ? w.told(at, me) : w.thingTold(at, me, thing)
        w.see(at, me)
        return text
      }
      case 'new': {
        if (!w.joins(me.creature)) throw new No('you have one whiteboard, your own', 409)
        await need('found', undefined, typeof rest.title === 'string' ? rest.title.slice(0, 80) : '')
        const v = w.create({ title: rest.title, about: rest.about, team: rest.team }, me)
        return `The whiteboard ${JSON.stringify(v.title)} is there, with the number ${v.id}. On it: ${v.members.map((m) => m.name ?? `number ${m.creature}`).join(', ')} and your person.`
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
      default: throw new No('do is one of: list, look, new, put, change, remove, comment, ready')
    }
  }
  return async function route(id: number, req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const path = new URL(req.url ?? '/', 'http://board').pathname
    if (path !== '/whiteboard' && !path.startsWith('/whiteboard/')) return false
    try {
      const me = w.me(id)
      if (!me) throw new No('not found', 404)
      if (`${req.method} ${path}` !== 'POST /whiteboard/do') throw new No('not found', 404)
      const gate = o.access ? await o.access(id) : null
      send(res, 200, { say: await act(me, gate, await readSmall(req, MAX_BODY)) })
    } catch (err) {
      const known = err instanceof No || err instanceof Barred
      if (!known) console.error('whiteboard:', err)
      send(res, known ? err.status : 500, { error: known ? err.message : 'that failed' })
    }
    return true
  }
}
