import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AccessCommand } from './access.ts'
import type { TrialCommand } from './trials.ts'
import type { PackCommand } from './shared-packages.ts'
import { firstOf, LANGUAGES, voiceOf } from './voices.ts'
import { askText, type Ask, type AskCommand } from './asks.ts'
import { heardAs, seenAs } from './file-types.ts'
import { No, type Chat, type People } from './chat.ts'
import type { Board } from './board.ts'
import type { Result } from './helper.ts'
import { doYours, type How } from './role-serve.ts'
import { alwaysOf, permitOf } from './permits.ts'
import { PREPARE, TRAIN } from './access.ts'
import { startOf } from './lab-own.ts'
import type { TeamProjects } from './web-projects.ts'
import { HOUSEKEEPER, PRESETS, TOOLS, type ActView, type RoleCommand, type Tool } from './roles.ts'
import { wentWrong } from './full.ts'

/** The addresses for roles, for what waits for a yes, and for commands. The helper decides all of it; here it gets names,
 *  and what the person did is kept in the log. */
type Needs = {
  ask(c: PackCommand | RoleCommand | AskCommand | AccessCommand | TrialCommand): Promise<Result>
  json(res: ServerResponse, status: number, v: unknown): void
  readBody(req: IncomingMessage): Promise<unknown>
  /** in the log of the page for all, and in the one of the creature it was done to */
  log(payload: Record<string, unknown>, creature?: number): void
  house: House
}
/** What an address answers. */
export type Said = { status: number; body: Record<string, unknown> }
export type House = { people: People; /** null when there is none here */ chat(): Chat | null; /** null when there are none */ boards<T>(fn: (b: Board) => T): T | null; how(id: number): How; /** the projects of teams, which have questions too */ work?: TeamProjects; /** the open whiteboards, for the Access page */ whiteboards?(): { id: number; name: string; on: number[]; /** who made it; null: the person */ maker?: number | null; /** one agent's own */ own?: boolean }[] }

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
/** What can be typed. `one`: only for one creature at a time, as it costs money or stops what it does. */
export const COMMANDS: readonly { word: string; tool: Tool; off?: true; one?: true; say: string }[] = [
  { word: 'how', tool: 'how', say: 'How they are. With a name: how that one is.' },
  { word: 'pause', tool: 'pause', say: 'Pauses one, or all.' },
  { word: 'go', tool: 'pause', off: true, say: 'Lets one go on after a pause, or all.' },
  { word: 'wake', tool: 'wake', say: 'Wakes one now, or all.' },
  { word: 'rest', tool: 'rest', say: 'Lets one end what it does and rest, or all.' },
  { word: 'energy', tool: 'energy', one: true, say: 'Gives one more energy until midnight: /energy Alba 20%.' },
  { word: 'restart', tool: 'restart', one: true, say: 'Starts the program of one again.' },
  { word: 'save', tool: 'save', say: 'Saves a version of one, or of all.' },
  { word: 'room', tool: 'room', say: 'More room for the files it sends: /room Alba 20%.' },
]
type Parsed = { tool: Tool; off?: true; who: number[]; percent?: number }
/** What was typed, or why it is no command. Names may have spaces in them. */
export function parseCommand(text: unknown, living: { id: number; name: string | null }[]): Parsed | string {
  const m = typeof text === 'string' && text.length <= 500 ? /^\/([a-z]+)(?:\s+(.*))?$/is.exec(text.trim()) : null
  const c = m && COMMANDS.find((x) => x.word === m[1]!.toLowerCase())
  if (!m || !c) return `there is no such command; there are ${COMMANDS.map((x) => `/${x.word}`).join(', ')}`
  let rest = (m[2] ?? '').trim(), percent: number | undefined
  if (c.tool === 'energy' || (c.tool === 'room' && /\d\s*%\s*$/.test(rest))) {
    const p = /^(.*\S)\s+(\d{1,3})\s*%?$/s.exec(rest)
    if (!p) return `say who and how much, as in /${c.word} Alba 20%`
    rest = p[1]!; percent = Number(p[2])
  }
  const said = { tool: c.tool, ...(c.off ? { off: c.off } : {}), ...(percent === undefined ? {} : { percent }) }
  if (!rest && c.tool !== 'how' && c.tool !== 'room') return `say who, as in /${c.word} ${living.find((l) => l.name)?.name ?? '2'}`
  const name = rest.replace(/^@/, '').toLowerCase(), named = living.filter((l) => l.name?.toLowerCase() === name)
  if (named.length > 1) return `more than one is called ${rest}: say its number, ${named.map((l) => l.id).join(' or ')}`
  if (named.length) return { ...said, who: [named[0]!.id] }
  if (!name || name === 'all') return c.one ? `/${c.word} is for one at a time` : { ...said, who: living.map((l) => l.id) }
  const n = /^#?(\d{1,4})$/.exec(name)?.[1], one = living.find((l) => l.id === Number(n))
  return one ? { ...said, who: [one.id] } : `nobody here is called ${rest}`
}

/** how often it looks whether a long call is over; only for tests */
export const FOLLOW = { ms: 30_000 }

export function rolePages({ ask, json, readBody, log, house }: Needs) {
  const named = (id: number) => ({ id, name: house.people.name(id) })
  const act = (a: ActView) => ({ ...a, by: a.by === null ? null : named(a.by), target: a.target === null ? null : named(a.target) })
  const asked = (a: Ask) => ({ ...a, creature: named(a.creature), ...('act' in a ? { act: act(a.act) } : {}), ...('grant' in a && a.grant.right ? { permit: permitOf(a.grant, house.people.name) } : {}) })
  const living = () => house.people.ids().filter((id) => house.people.life(id)).map(named)
  /** The words for what was done, as the page for one creature writes them to its log. A pause of the person's own has to be
   *  there: without it, its end would look as if somebody else had ended it. */
  const wordFor = (a: Pick<ActView, 'tool' | 'off'>, undo = false) => (a.tool === 'pause' ? ((a.off === true) !== undo ? 'resume' : 'pause') : a.tool === 'wake' ? 'wake-now' : `role-${undo ? 'undo' : 'do'}`)
  async function yours(r: Result, a: ActView | undefined): Promise<Result> {
    if (!a) return r
    const chat = house.chat()
    return chat ? doYours(a, { chat, people: house.people, boards: house.boards, tell: ask }) : ask({ do: 'role-done', id: a.id, ok: false, error: 'there is no chat here' })
  }
  /** The body of a request that changes something. `undefined`: it was answered. */
  async function said(req: IncomingMessage, res: ServerResponse): Promise<Record<string, unknown> | undefined> {
    if (req.headers.origin === undefined) { json(res, 403, { ok: false, error: 'cross-origin request refused' }); return undefined }
    if (req.method === 'DELETE') return {}
    try { return obj(await readBody(req)) } catch (err) { json(res, 400, { ok: false, error: (err as Error).message }); return undefined }
  }
  const failure = (r: Result): Said => ({ status: r.status ?? 502, body: { ok: false, error: r.error ?? 'the helper failed' } })
  const failed = (res: ServerResponse, r: Result) => { const f = failure(r); json(res, f.status, f.body) }

  async function command(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const b = await said(req, res)
    if (!b) return
    const p = parseCommand(b.text, living())
    if (typeof p === 'string') return json(res, 400, { ok: false, error: p })
    // typed in a room, it is kept there for the person; looked at first, so that nothing is done that cannot be kept
    const chat = b.room === undefined ? null : house.chat()
    try { if (b.room !== undefined) { if (!chat) throw new No('there is no chat here', 404); chat.mayCommand(b.room) } } catch (err) {
      if (!(err instanceof No)) throw err
      return json(res, err.status, { ok: false, error: err.message })
    }
    const done = (v: Record<string, unknown>) => {
      let message: number | undefined
      // it was done, whether it can be written down or not
      try { message = chat?.keepCommand(b.room, String(b.text).trim(), v) } catch (err) { console.error('web: keeping a command', err) }
      json(res, 200, { ...v, ...(message === undefined ? {} : { message }) })
    }
    if (p.tool === 'room' && p.percent === undefined) return done({ ok: true, do: 'room', say: 'Nobody here has a limit for room on the disk: each may use what is free on this machine. Only the files it sends in the chat have one, of 5 GB; /room Alba 20% gives more.', results: [] })
    if (p.tool === 'how') return done({ ok: true, do: 'how', results: p.who.map((id) => ({ creature: named(id), ok: true, how: house.how(id) })) })
    const results = []
    // one after the other: a save of many at once would keep the disk busy for all
    for (const id of p.who) {
      let r = await ask({ do: 'role-do', act: { tool: p.tool, target: id, ...(p.off ? { off: true } : {}), ...(p.percent === undefined ? {} : { percent: p.percent }) } })
      if (r.ok && r.role?.yours) { r = await yours(r, r.role.act); if (r.role?.act?.state === 'failed') r = { ok: false, error: r.role.act.say ?? 'it could not be done' } }
      log({ do: wordFor({ tool: p.tool, off: p.off }), ok: r.ok, command: true, ...(p.tool === 'pause' || p.tool === 'wake' ? {} : { tool: p.tool, ...(p.percent === undefined ? {} : { percent: p.percent }) }), ...(r.error ? { error: r.error } : {}) }, id)
      results.push({ creature: named(id), ok: r.ok, ...(r.ok ? { log: r.role?.act?.id, canUndo: r.role?.act?.canUndo ?? false } : { error: r.error ?? 'the helper failed' }) })
    }
    done({ ok: results.every((r) => r.ok), do: p.tool === 'pause' && p.off ? 'go' : p.tool, results })
  }

  /** A picture or a film that waits for a yes, or the part of it that the page asks for: a player goes to any place in it. */
  async function fileTo(req: IncomingMessage, res: ServerResponse, id: string, n: number): Promise<void> {
    const [, a, z] = /^bytes=(\d{1,12})-(\d{0,12})$/.exec(req.headers.range ?? '') ?? [], start = Number(a ?? 0)
    const piece = async (from: number) => { const r = await ask({ do: 'ask-file', id, n, from }); return r.ok && r.ask?.piece ? { got: { ...r.ask.piece, data: Buffer.from(r.ask.piece.data, 'base64') } } : { got: null, r } }
    const first = await piece(start)
    if (!first.got) return failed(res, first.r)
    let p = first.got
    const { size, name } = p, end = Math.min(z ? Number(z) : size - 1, size - 1), type = seenAs(name) ?? heardAs(name)
    if (!type) return json(res, 415, { ok: false, error: 'this file can only be saved' })
    if (a !== undefined && start > end) { res.writeHead(416, { 'content-range': `bytes */${size}` }); return void res.end() }
    // a creature made it: shown only as what it is by its name
    res.writeHead(a === undefined ? 200 : 206, { 'content-type': type, 'content-length': String(end - start + 1), 'accept-ranges': 'bytes', ...(a === undefined ? {} : { 'content-range': `bytes ${start}-${end}/${size}` }), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" })
    for (let at = start; ;) {
      const part = p.data.subarray(0, end + 1 - at)
      if (!part.length) return void res.destroy()
      if (!res.write(part)) await new Promise<void>((go) => { const on = () => { res.off('drain', on); res.off('close', on); go() }; res.on('drain', on); res.on('close', on) })
      at += part.length
      if (res.destroyed) return
      if (at > end) return void res.end()
      const next = (await piece(at)).got
      if (!next || next.size !== size) return void res.destroy()
      p = next
    }
  }
  /** A call with a large file goes on after the yes: whoever asked is told when it is over. */
  async function follow(id: string): Promise<void> {
    for (let i = 0; i < 100; i++) {
      await new Promise((go) => setTimeout(go, FOLLOW.ms).unref())
      const a = (await ask({ do: 'ask-list' })).ask?.asks?.find((x) => x.id === id)
      if (a && a.state !== 'running') { owed(id, false); if (a.state !== 'waiting' && a.state !== 'no') tell(a, true, undefined); return }
    }
  }
  /** Notes that whoever asked this is still to be told what came of a yes, or that it was. */
  function owed(id: string, yes: boolean): boolean { try { return house.chat()?.owesAnswer(id, yes) ?? false } catch (err) { console.error('web: noting a yes', err); return false } }
  /** At the start: what was said yes to before this program stopped, and whose end nobody was told. */
  async function resume(): Promise<void> {
    let left: string[] = []
    try { left = house.chat()?.owedAnswers() ?? [] } catch (err) { console.error('web: a yes from before', err) }
    for (let i = 0; i < 100 && left.length; i++) {
      const all = await ask({ do: 'ask-list' }).then((r) => (r.ok && !r.ask?.away ? r.ask?.asks : undefined)).catch(() => undefined)
      if (all) left = left.filter((id) => {
        const a = all.find((x) => x.id === id)
        if (a?.state === 'running') return true
        owed(id, false)
        // one that waits still has its question; a no was told when it was said
        if (a && a.state !== 'waiting' && a.state !== 'no') tell(a, true, undefined)
        return false
      })
      if (left.length) await new Promise((go) => setTimeout(go, FOLLOW.ms).unref())
    }
  }

  async function asks(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    const [, id, body, file] = /^\/api\/asks(?:\/([a-z0-9]{1,20})(?:(\/body)|\/file\/(\d{1,2}))?)?$/.exec(path) ?? []
    if (req.method === 'GET' && path === '/api/asks') {
      const r = await ask({ do: 'ask-list' })
      if (!r.ok || !r.ask?.asks) failed(res, r)
      else json(res, 200, { asks: [...house.work?.asks() ?? [], ...r.ask.asks].map(asked), ...(r.ask.away ? { away: true } : {}) })
      return true
    }
    if (!id) return false
    if (req.method === 'GET' && body) {
      const r = await ask({ do: 'ask-body', id })
      if (!r.ok || r.ask?.body === undefined) { failed(res, r); return true }
      const data = Buffer.from(r.ask.body, 'base64')
      // a creature wrote it: only ever saved, never shown as a page of this one
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(data.length), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox", 'content-disposition': `attachment; filename="asked-${id}"` })
      res.end(data)
      return true
    }
    if (req.method === 'GET' && file !== undefined) { await fileTo(req, res, id, Number(file)); return true }
    if (req.method !== 'POST' || body || file !== undefined) return false
    const b = await said(req, res)
    if (!b) return true
    const r = await answer(id, b, new URL(req.url ?? '', 'http://x').searchParams.get('seen'))
    json(res, r.status, r.body)
    return true
  }
  /** Whoever asked is told at once, also in the middle of a wake; a yes wakes it, so that it can go on, and also a no one that comes for a task: its time for that runs on from here. */
  function tell(a: Ask, yes: boolean, why: unknown, scope?: unknown, choice?: unknown): void {
    const words = typeof why === 'string' && why.trim() ? ` In their words: ${JSON.stringify(why.trim())}` : ''
    const asked = `You asked to ${askText(a, house.people.name).replace(/^It wants to /, '').replace(/ A yes holds for a day\.$/, '')}`
    const right = 'grant' in a ? a.grant.right : undefined
    // a project has news of its own
    if (yes && right?.project && !words) return
    if (yes && 'grant' in a && a.grant.act === TRAIN) { try { house.chat()?.tellAnswer(a.creature, `${asked} Your person said yes, and it holds until they take it back.${words} The lab takes what you handed in, one after another, and you are told how each did. my_training shows where they stand.`, words !== '') } catch (err) { console.error('web: telling an answer', err) } return }
    if (yes && 'grant' in a && a.grant.act === PREPARE) { try { house.chat()?.tellAnswer(a.creature, `${asked} Your person said yes, and it holds until they take it back.${words} Nothing was kept the first time: hand it in again with prepare_publication, with the same words.`, true) } catch (err) { console.error('web: telling an answer', err) } return }
    if (yes && right?.packages?.voice) { const v = voiceOf(choice) ?? firstOf(right.packages.voice[0]!); try { house.chat()?.tellAnswer(a.creature, `${asked} Your person said yes, and chose ${v.name}, who speaks ${LANGUAGES[v.lang]}.${words} The home downloads it now, which takes some minutes: then call speak again.`, true) } catch (err) { console.error('web: telling an answer', err) } return }
    if (yes && right?.packages) { try { house.chat()?.tellAnswer(a.creature, `${asked} Your person said yes${right.always ? ', and it holds until they take it back' : ''}.${words} The home fetches ${right.packages.browser ? 'it' : 'them'} now: ${right.packages.browser ? 'call the same tool again in some minutes to have it' : 'call use_packages with the same names again to have them'}.`, true) } catch (err) { console.error('web: telling an answer', err) } return }
    if (yes && right?.lab) { try { house.chat()?.tellAnswer(a.creature, `${asked} Your person said yes, and it has begun.${words} It takes a while: go on with something else, and look with my_tests how it went.`, words !== '') } catch (err) { console.error('web: telling an answer', err) } return }
    const then = !yes ? ` Your person said no.${words}${words ? '' : ' Do not ask for it again today.'}`
      : 'grant' in a ? ` Your person said yes${right?.project ? '' : right?.always ? ', and it holds until they take it back' : ', for a day from now'}.${words} Go on with it.`
      : a.state === 'failed' || a.state === 'gone' ? ` Your person said yes, but it could not be done${a.say ? `: ${a.say}` : '.'}${words}`
      : a.state === 'running' ? ` Your person said yes, and it is on its way now, which can take some minutes. You are told when it is over; do not send it again.${words}`
      : ` Your person said yes, and it is done${a.say ? `: ${a.say}` : '.'}${words}`
    const from = yes && scope !== undefined && 'act' in a && a.always ? alwaysOf(a.always, house.people.name).find((x) => x.id === scope) : undefined
    try { house.chat()?.tellAnswer(a.creature, asked + then + (from ? ` From now on you may ${from.say}, without a question each time, until they take it back.` : ''), yes || words !== '' || 'call' in a || !!house.people.comes?.(a.creature)) } catch (err) { console.error('web: telling an answer', err) }
  }
  /** Questions that need no answer any more, as the person allowed the same in another way: they close, whoever asked goes on,
   *  and a line in the conversation says so. */
  async function settle(): Promise<void> {
    try {
      const chat = house.chat()
      for (const a of (await ask({ do: 'ask-met' })).ask?.asks ?? []) {
        const text = askText(a, house.people.name).replace(/ A yes holds for a day\.$/, '')
        log({ do: 'ask-met', ok: true, creature: a.creature })
        chat?.tellAnswer(a.creature, `You asked to ${text.replace(/^It wants to /, '')} Your person allows that now, without a yes each time. Go on with it.`, true)
        if (chat) chat.keepCommand(chat.roomWith(a.creature), text, { ok: true, say: 'You allowed that another way', answered: true })
      }
    } catch (err) { console.error('web: questions that need no answer any more', err) }
  }
  /** The person's yes or no to one of them. */
  async function answer(id: string, b: Record<string, unknown>, seen: string | null = null): Promise<Said> {
    if (house.work && /^[pq]/.test(id)) {
      try {
        const one = house.work.answer(id, b.yes, b.why, seen)
        log({ do: 'ask-answer', ok: true, yes: b.yes === true, creature: one.creature, ...('work' in one ? { project: one.work.project } : {}) })
        return { status: 200, body: { ok: true, ask: asked(one) } }
      } catch (err) {
        if (!(err instanceof No)) throw err
        return { status: err.status, body: { ok: false, error: err.message, ...err.more } }
      }
    }
    // what a yes sets off may outlive this program: whoever asked is then told at the next start
    if (/^g/.test(id) && b.choice !== undefined && !voiceOf(b.choice)) return { status: 400, body: { ok: false, error: 'choose one of the voices that were offered' } }
    const mine = b.yes === true && /^[cr]/.test(id) && owed(id, true)
    let r = await ask({ do: 'ask-answer', id, yes: b.yes, ...(b.why === undefined ? {} : { why: b.why }), ...(b.choice === undefined ? {} : { choice: b.choice }), ...(b.part === true ? { part: true } : {}), ...(b.for === undefined ? {} : { for: b.for }), ...(b.scope === undefined ? {} : { scope: b.scope }), ...(b.acts === undefined ? {} : { acts: b.acts }) })
    let one = r.ask?.one
    const project = r.ok && b.yes === true && one && 'grant' in one ? one.grant.right?.project : undefined
    if (project) try {
      if (!house.work) throw new No('there are no projects here', 409)
      house.work.startFor(one!.creature, project)
    } catch (err) {
      // the yes came to nothing, so the question waits as before
      await ask({ do: 'access-right-again', id })
      if (!(err instanceof No)) { console.error('web: a project that was asked for', err); return { status: 500, body: { ok: false, error: wentWrong(err, 'the project could not be started; the log has the details') } } }
      return { status: err.status, body: { ok: false, error: err.message } }
    }
    const lab = r.ok && b.yes === true && one && 'grant' in one ? one.grant.right?.lab : undefined
    if (lab) {
      const begun = await ask(startOf(one!.creature, lab, true))
      if (!begun.ok) { await ask({ do: 'access-right-again', id }); return failure(begun) }
    }
    const packs = r.ok && b.yes === true && one && 'grant' in one ? one.grant.right?.packages : undefined
    if (packs) {
      const { each: _, ...want } = packs, begun = await ask({ do: 'packages-fetch', by: one!.creature, ...want, ...(packs.voice ? { voice: b.choice ?? firstOf(packs.voice[0]!).id } : {}) })
      if (!begun.ok) { await ask({ do: 'access-right-again', id }); return failure(begun) }
    }
    if (r.ok && r.ask?.yours && one && 'act' in one) {
      r = await yours(r, one.act)
      const a = r.role?.act
      if (a) one = { ...one, state: a.state, say: a.say, act: a }
    }
    log({ do: 'ask-answer', ok: r.ok, yes: b.yes === true, ...(one ? { creature: one.creature, ...('call' in one ? { connection: one.call.connection.name } : 'act' in one ? { tool: one.act.tool, target: one.act.target } : {}) } : {}), ...(r.error ? { error: r.error } : {}) })
    // the service asks for one more yes: whoever asked is told after that
    if (r.ok && one && !r.ask?.next) tell(one, b.yes === true, b.why, b.for === 'always' ? b.scope ?? 'one' : undefined, b.choice)
    // no answer came: it may have been done all the same, and whoever asked hears of that
    const unsure = mine && !r.ok && (r.status ?? 502) >= 502
    if (mine && one?.state !== 'running' && !unsure) owed(id, false)
    if (unsure || (r.ok && one?.state === 'running')) void follow(id).catch((err) => console.error('web: a call that goes on', err))
    if (r.ok && b.yes === true && one && ('grant' in one || b.for === 'always')) await settle()
    return r.ok && one ? { status: 200, body: { ok: true, ask: asked(one) } } : failure(r)
  }

  async function route(req: IncomingMessage, res: ServerResponse, path: string, q: URLSearchParams): Promise<boolean> {
    const method = req.method ?? 'GET'
    if (path === '/api/asks' || path.startsWith('/api/asks/')) return asks(req, res, path)
    if (path === '/api/commands') {
      if (method === 'GET') json(res, 200, { commands: COMMANDS.map(({ word, one, say }) => ({ word, one: one === true, say })) })
      else if (method === 'POST') await command(req, res)
      else return false
      return true
    }
    if (!/^\/api\/(roles|groups)(\/|$)/.test(path)) return false
    if (method === 'GET' && path === '/api/roles') {
      const r = await ask({ do: 'role-list' })
      if (!r.ok || !r.role?.roles) failed(res, r)
      else json(res, 200, {
        roles: r.role.roles.map((x) => ({ ...x, who: named(x.who), over: { ...x.over, creatures: x.over.creatures.map(named) } })),
        groups: r.role.groups!.map((g) => ({ ...g, members: g.members.map(named) })),
        stopped: r.role.stopped, tools: TOOLS, cannot: r.role.cannot ?? [], presets: PRESETS, housekeeper: HOUSEKEEPER, creatures: living(),
      })
      return true
    }
    if (method === 'GET' && path === '/api/roles/log') {
      const before = q.get('before')
      const r = await ask({ do: 'role-log', ...(before && /^\d{1,15}$/.test(before) ? { before: Number(before) } : {}) })
      if (!r.ok || !r.role?.log) failed(res, r)
      else json(res, 200, { log: r.role.log.map(act) })
      return true
    }
    const undo = /^\/api\/roles\/log\/(\d{1,15})\/undo$/.exec(path)?.[1]
    const [, list, id] = /^\/api\/(role|group)s(?:\/([rg][0-9a-f]{8}))?$/.exec(path) ?? []
    const commandOf = (b: Record<string, unknown>): RoleCommand | null => {
      if (undo) return method === 'POST' ? { do: 'role-undo', id: Number(undo) } : null
      if (path === '/api/roles/stop') return method === 'POST' ? { do: 'role-stop', stop: b.stop } : null
      const { birth, ...set } = b
      if (list === 'role') return !id ? (method === 'POST' ? { do: 'role-add', set, ...(birth === undefined ? {} : { birth }) } : null) : method === 'PATCH' ? { do: 'role-change', id, set: b } : method === 'DELETE' ? { do: 'role-remove', id } : null
      if (list === 'group') return !id ? (method === 'POST' ? { do: 'group-add', set: b } : null) : method === 'PATCH' ? { do: 'group-change', id, set: b } : method === 'DELETE' ? { do: 'group-remove', id } : null
      return null
    }
    if (!commandOf({})) return false
    const b = await said(req, res)
    if (!b) return true
    const c = commandOf(b)!, r = await ask(c), a = r.role?.act
    if (c.do === 'role-undo' && r.ok) try { house.chat()?.commandUndone(c.id as number) } catch (err) { console.error('web: a command that was undone', err) }
    if (c.do === 'role-undo') log({ do: a ? wordFor(a, true) : c.do, ok: r.ok, undo: true, ...(a && a.tool !== 'pause' ? { tool: a.tool } : {}), ...(r.error ? { error: r.error } : {}) }, a?.target ?? undefined)
    else log({ do: c.do, ok: r.ok, ...('id' in c ? { id: c.id } : r.role?.id ? { id: r.role.id } : {}), ...(c.do === 'role-stop' ? { stop: c.stop === true } : {}), ...(r.error ? { error: r.error } : {}) })
    if (r.ok && c.do !== 'role-undo' && c.do !== 'role-stop') await settle()
    if (!r.ok) failed(res, r)
    else json(res, 200, { ok: true, ...(r.role?.id ? { id: r.role.id } : {}), ...(r.role?.stopped === undefined ? {} : { stopped: r.role.stopped }), ...(a ? { act: act(a) } : {}) })
    return true
  }
  return { route, answer, settle, resume }
}
