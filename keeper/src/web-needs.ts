import { kindOf } from './connection-kinds.ts'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { askText, type Ask } from './asks.ts'
import { No, type FilesOf, type WordView } from './chat.ts'
import type { Result } from './helper.ts'
import type { JobWaiting } from './jobs.ts'
import type { Needs, Wait } from './needs.ts'
import { alwaysOf, permitOf } from './permits.ts'
import type { Waiting } from './projects.ts'
import type { TempCommand, TempWait } from './temporary.ts'
import type { TrialAnswer } from './trials.ts'
import type { JobRoutes } from './web-jobs.ts'
import type { TeamProjects } from './web-projects.ts'
import type { Said } from './web-roles.ts'
import type { StartView } from './starts.ts'
import type { WhiteboardRoutes } from './web-whiteboards.ts'
import type { Waits } from './whiteboards.ts'
import { wentWrong } from './full.ts'

/** What waits for an answer of the person, from everywhere it can come from, in one shape; and the one address where any of
 *  it is answered. Whoever keeps the question decides about the answer: here it is only passed on. */

type Row = NonNullable<TrialAnswer['runs']>[number]

// ---- in one shape. An id also says which question it was: a page left open does not answer the next one
export const ofAsk = (a: Ask, nameOf: (id: number) => string | null): Wait => ({
  id: a.id, from: 'call' in a ? 'call' : 'role', what: 'call' in a ? a.call.does : 'act' in a ? a.act.tool : 'grant' in a ? a.grant.act : 'ask', creature: a.creature, at: a.at, text: askText(a, nameOf), answer: 'yes', options: [],
  why: 'call' in a ? a.call.why : 'act' in a ? a.act.why : 'grant' in a ? a.grant.right?.why ?? null : null, ...('grant' in a && a.grant.right ? { permit: permitOf(a.grant, nameOf) } : {}), ...('act' in a && a.always ? { always: alwaysOf(a.always, nameOf) } : {}), see: '/api/asks', ...('call' in a ? { call: a.call } : {}), ...('grant' in a && a.grant.bring ? { bring: { ...a.grant.bring, name: nameOf(a.grant.bring.who) } } : {}),
})
const workId = (w: Waiting) => `${w.id}-${w.plan ?? w.at}`
const WORK: Record<Waiting['kind'], Wait['answer']> = { plan: 'yes', result: 'yes', question: 'words', stuck: 'words', yours: 'done', money: 'look', still: 'look' }
export const ofWork = (w: Waiting): Wait => ({
  id: workId(w), from: 'project', what: w.kind, creature: w.creature, at: w.at, text: w.text, answer: WORK[w.kind], options: w.options, ...(w.yes ? { needsWhy: true as const } : {}),
  see: `/api/team-projects/${w.project}`, project: { id: w.project, name: w.name, step: w.step, room: w.room }, ...(w.result && (w.result.text || w.result.files.length) ? { result: { text: w.result.text, files: w.result.files.slice(0, 8) } } : {}),
})
const jobId = (w: JobWaiting) => `${w.id}-${w.at}`
export const ofJob = (w: JobWaiting): Wait => ({
  id: jobId(w), from: 'job', what: w.kind, creature: w.creature, at: w.at, text: w.text, answer: w.kind === 'question' || w.kind === 'cannot' ? 'words' : 'look', options: w.options,
  see: `/api/jobs/${w.job}`, job: { id: w.job, name: w.name },
})
export function ofTrial(r: Row): Wait {
  const { right, before, of, goal, test } = r
  const counts = of === undefined ? '' : right === undefined ? '. Nobody has tried it with only these habits' : `: ${right} of ${of} small tasks right${before === undefined ? '' : `, ${before} before`}`
  return { id: `t${r.id}`, from: 'training', what: 'result', creature: r.creature!, at: r.at, text: `Its copy practised “${test ?? r.title}”${counts}. Should it keep what was learned?`, answer: 'yes', options: [],
    see: `/api/trials/${r.id}`, training: { id: r.id, ...(right === undefined ? {} : { right }), ...(before === undefined ? {} : { before }), ...(of === undefined ? {} : { of }), ...(goal === undefined ? {} : { goal }) } }
}

/** One that is here only for some work, or was: said by the one that looks after the home, `home`. */
export const KEEP = 'Keep it', TRAIN = 'Train it', LET_GO = 'Let it go', ERASE = 'Let it be erased'
const tempId = (w: TempWait) => `${w.what === 'keep' ? 'n' : 'e'}${w.creature}-${w.life}-${w.at}`
export function ofTemp(w: TempWait, home: number): Wait {
  const name = w.name ?? `Agent ${w.creature}`
  return { id: tempId(w), from: 'temp', what: w.what, creature: home, at: w.at, answer: 'words', see: '/api/temporary', temp: { creature: w.creature, life: w.life, name, work: w.work, when: w.when },
    ...(w.what === 'keep' ? { text: `${name} is worth keeping. Shall it stay?`, why: w.why ?? null, options: [KEEP, TRAIN, LET_GO] } : { text: `${name} is erased within a week. Do you still need it?`, options: [KEEP, ERASE] }) }
}

/** An agent whose files take nearly all the room it has for them: it can soon send none any more. */
const TIGHT = 0.85, MB = 1e6, size = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.round(n / MB)} MB`)
export const ofRoom = (l: FilesOf[]): Wait[] => l.flatMap((x) => (x.creature === null || x.most === null || x.size < x.most * TIGHT ? [] : [{
  id: `f${x.creature}-${x.most}`, from: 'files' as const, what: x.size < x.most - MB ? 'tight' : 'full', creature: x.creature, at: x.at, answer: 'look' as const, options: [], see: '/api/chat/files?order=largest',
  text: x.size < x.most - MB ? `There is room for ${size(x.most - x.size)} more of its files. Then it can’t send any.` : 'There is no room for more of its files: it can’t send any.', why: `They take ${size(x.size)} of ${size(x.most)}.` }]))

/** An automatic job that starts nothing any more, for longer than a moment. Nobody would notice: that it is quiet looks the same as when nothing happens. It is the home's to say, and no agent's. */
export const ofStarts = (l: StartView[]): Wait[] => l.flatMap((s) => (!s.stuck || s.since === null || s.trouble === null ? [] : [{
  id: `o${s.id}-${s.since}`, from: 'start' as const, what: s.gone ? 'gone' : 'stands', creature: 0, at: s.since, answer: 'look' as const, options: [], see: '/api/starts', start: { id: s.id, name: s.name },
  text: s.gone ? `“${s.name}” starts nothing: whoever did it is not there any more.` : `“${s.name}” starts nothing now: ${s.trouble}.${s.refused ? ` Since then ${s.refused === 1 ? 'one call was' : `${s.refused} calls were`} refused.` : ''}` }]))

const boardId = (w: Waits) => `${w.thread === null ? 's' : 'v'}${w.board}-${w.thread ?? w.item}-${w.at}`
export const ofWhiteboard = (w: Waits): Wait => ({
  id: boardId(w), from: 'whiteboard', creature: w.creature ?? 0, at: w.at, options: [], see: `/api/whiteboards/${w.board}`, whiteboard: { id: w.board, title: w.title, item: w.item },
  ...(w.thread === null ? { what: 'ready', text: `“${w.text}” is ready for you.`, answer: 'yes' as const, needsWhy: true as const, why: w.note } : { what: 'question', text: w.text, answer: 'words' as const }),
})

/** What one asked its person in Talk. */
export const ofQuestion = (w: WordView & { of: number }): Wait => ({
  id: `k${w.id}`, from: 'talk', what: 'question', creature: w.of, at: w.at, text: w.text, answer: 'words', see: `/api/chat/rooms/${w.room}/messages`,
  // several at once are no choices of one question
  ...(w.ask!.some((o) => o.part) ? { options: [], all: w.ask!.map((o) => ({ question: o.text, ...(o.suggest ? { suggest: o.suggest } : {}), ...(o.choices ? { choices: o.choices } : {}), ...(o.many ? { many: true as const } : {}), ...(o.wants ? { file: true as const } : {}), ...(o.by ? { by: o.by } : {}), ...(o.connect ? { connect: { kind: o.connect, name: kindOf(o.connect)?.name ?? o.connect } } : {}) })), room: w.room, word: w.id } : { options: w.ask!.map((o) => o.text) }),
  ...(w.asks?.which ? { which: w.asks.which } : {}), ...(w.asks?.pair ? { pair: w.asks.pair } : {}), ...(w.asks?.about ? { about: w.asks.about } : {}), ...(w.asks?.stops ? { stops: w.asks.stops } : {}), ...(((l) => (l.length ? { with: l } : {}))(w.files.filter((f) => !w.ask!.some((o) => o.file === f.id)))),
  ...(w.ask!.some((o) => o.file) ? { files: w.ask!.map((o) => w.files.find((f) => f.id === o.file) ?? null) } : {}),
})

/** What the person did with it, in a few words, as it stands in their conversation. Null when it was only put off or aside. */
export function saidTo(w: Pick<Wait, 'from' | 'what' | 'permit' | 'always'>, b: Record<string, unknown>, name = 'it'): string | null {
  // the words themselves stand in the conversation
  if (w.from === 'talk') return null
  const why = typeof b.why === 'string' && b.why.trim() && b.part !== true ? `: “${b.why.trim()}”` : ''
  if (typeof b.text === 'string' && b.text.trim()) return b.done === true ? `You did it: “${b.text.trim()}”` : `You answered “${b.text.trim()}”`
  if (b.done === true) return 'You did it'
  if (typeof b.yes !== 'boolean') return null
  // a permission: said so that it can be read alone, without the question
  const some = b.yes ? w.permit?.parts?.filter((p) => !Array.isArray(b.acts) || b.acts.includes(p.id)).map((p) => p.short) : undefined, title = some?.length ? `${some.length > 1 ? `${some.slice(0, -1).join(', ')} and ` : ''}${some.at(-1)} without asking` : w.permit?.title
  const from = b.yes && b.for === 'always' ? w.always?.find((x) => x.id === (b.scope ?? 'one')) : undefined
  if (from) return `You allowed ${name} to ${from.say}, from now on${why}`
  const voice = b.yes && w.permit?.voices ? w.permit.voices.list.find((v) => v.id === (b.choice ?? w.permit!.voices!.first)) : undefined
  if (voice) return `You chose the voice ${voice.name}${why}`
  if (w.permit) return `${b.yes ? `You allowed ${name} to ${title}${b.for === 'always' ? ', from now on' : w.permit.once ? '' : ', for a day'}` : `You didn’t allow ${name} to ${w.permit.title}`}${why}`
  // the other two answers there are to "may I bring somebody"
  if (b.part === true) return 'You brought that one yourself, only to look'
  const [yes, no] = w.from === 'training' ? ['You kept it', 'You threw it away'] : w.from === 'body' ? ['You said yes', 'You said no'] : w.from === 'whiteboard' ? ['You said that it looks good', 'You asked for changes']
    : w.what === 'plan' ? ['You started it', 'You asked for changes'] : w.what === 'result' ? ['You took it', 'You sent it back'] : ['You said yes', 'You said no']
  return `${b.yes ? yes : no}${b.yes && b.for === 'always' ? ', from now on' : ''}${why}`
}

/** The permission that such an answer gave, by its number on the Access page and until when it holds: it can be taken back
 *  from there. */
export const gaveBy = (w: Pick<Wait, 'id' | 'permit' | 'always'>, b: Record<string, unknown>, now: number): { grant: string; until: number | null } | null =>
  (b.yes === true && b.for === 'always' && w.always && /^r\d{1,12}$/.test(w.id) ? { grant: `a${w.id}`, until: null } : b.yes === true && w.permit && /^g[0-9a-f]{12}$/.test(w.id) && (b.for === 'always' || !w.permit.once) ? { grant: `a${w.id}`, until: b.for === 'always' ? null : now + 86_400_000 } : null)

// ---- answering
const ID = /^(?:(h\d{1,6}):)?(?:(r\d{1,12}|[cg][0-9a-f]{12})|t([0-9a-f]{12})|j(\d{1,12}-\d{1,16})|([pqm]\d{1,12}-\d{1,16})|b(\d{1,4})-(\d{1,16})|w(\d{1,4})-(\d{1,15})|k(\d{1,12})|([ne]\d{1,4}-\d{1,9}-\d{1,16})|f\d{1,4}-\d{1,16}|o\d{1,9}-\d{1,16}|(u\d{1,4}-[a-z-]{1,12}-\d{1,16})|([sv]\d{1,12}-\d{1,12}-\d{1,16}))$/
export type Answering = {
  /** the whole list as it is now */ list(): Promise<Needs>
  asks: ((id: string, b: Record<string, unknown>) => Promise<Said>) | undefined
  training: ((id: string, yes: boolean) => Promise<Said>) | undefined
  /** null: nobody of this number is here */ body(creature: number, at: number, yes: boolean): Promise<Result> | null
  /** puts aside what one wrote, up to a message. False: nobody of this id is here */ aside(creature: string, message: number): boolean
  /** the answer to what one asked in Talk; null puts it aside. False: it waits no more */ talk(word: number, text: unknown): Promise<boolean>
  /** one that is here for some work, or was; missing where nobody looks after a home */ temp?: { list(): Promise<TempWait[]>; send(c: TempCommand, creature: number): Promise<Result>; /** makes a draft of it that whoever looks after the home can train; gives its mark */ draft(creature: number, life: number): Promise<string | null> }
  jobs?: JobRoutes; work?: TeamProjects; whiteboards?: WhiteboardRoutes
  /** puts off until then, or takes that back */ later(need: string, until: number | null): void; /** for the moment an answer to it was taken: keeps what was said, `b` as it was sent. Asked before, as the question is gone then */ keeps(need: string): (b: Record<string, unknown>) => void; /** now, in ms */ now(): number
  /** what the host of one answers; null where no such host is paired */ host(id: string, need: string, b: Record<string, unknown>): Promise<Said> | null
}
const LATER_MS = 7 * 86_400_000
const over = () => new No('this was answered already, or waits no more', 409)
const only = (b: Record<string, unknown>, keys: string[]) => { const x = Object.keys(b).filter((k) => !keys.includes(k)); if (x.length) throw new No(`unexpected fields: ${x.join(', ')}`) }
function yesOf(b: Record<string, unknown>, more: string[] = []): boolean {
  only(b, ['yes', ...more])
  if (typeof b.yes !== 'boolean') throw new No('yes must be true or false')
  return b.yes
}

async function answer(a: Answering, need: string, b: Record<string, unknown>): Promise<Said> {
  const [, host, ask, trial, job, work, creature, at, writer, message, question, temp, spent, onBoard] = ID.exec(need) ?? []
  const said = (r: Record<string, unknown>): Said => ({ status: 200, body: { ok: true, ...r } })
  const none = () => new No('no such question', 404)
  if ('later' in b) {
    only(b, ['later'])
    const until = b.later, now = a.now()
    if (until !== null && (typeof until !== 'number' || !Number.isInteger(until) || until <= now || until > now + LATER_MS)) throw new No('later is a time within the next week, in milliseconds, or null to have it back')
    if (!ID.test(need)) throw none()
    if (until !== null) { const n = await a.list(); if (![...n.others.map((w) => w.id), ...n.creatures.flatMap((r) => r.reasons.flatMap((x) => (x.waits ? x.waits.map((w) => w.id) : [x.id])))].includes(need)) throw over() }
    a.later(need, until)
    return said({})
  }
  // what one used on a day, called fine: it is not told again that day. Kept as what is put off, but it doesn't come back
  if (spent) {
    only(b, ['fine'])
    if (b.fine !== true) throw new No('say fine: true')
    a.later(need, a.now() + 2 * 86_400_000)
    return said({})
  }
  // what one wrote is kept here, also of those on a paired host
  if (writer) {
    only(b, ['aside'])
    if (b.aside !== true) throw new No('say aside: true to put it aside. To answer, write to it in Talk')
    if (!a.aside(host ? `${host}:${writer}` : writer, Number(message))) throw none()
    return said({})
  }
  if (question) {
    only(b, ['text', 'aside'])
    if (b.aside !== true && (typeof b.text !== 'string' || !b.text.trim())) throw new No('say your answer in text, or aside: true to put it aside')
    if (!await a.talk(Number(question), b.aside === true ? null : b.text)) throw over()
    return said({})
  }
  if (temp && !host) {
    only(b, ['text', 'aside'])
    const w = (await a.temp?.list() ?? []).find((x) => tempId(x) === temp)
    if (!w) throw over()
    const heard = { do: 'temp-heard' as const, life: w.life, what: w.what }
    // other words than those to choose from are for whoever asked: they are written to it in Talk
    const c: TempCommand | null = b.aside === true || b.text === ERASE ? heard : b.text === KEEP || b.text === TRAIN ? { do: 'temp-keep', life: w.life } : b.text === LET_GO && w.what === 'keep' ? { do: 'temp-end' } : null
    if (!c) throw new No('choose one of its options, or say aside: true')
    const r = await a.temp!.send(c, w.creature)
    if (!r.ok) throw new No(r.error ?? 'the helper failed', r.status ?? 502)
    // null: it stays, but nothing could be written down of it yet
    return said(b.text === TRAIN ? { draft: await a.temp!.draft(w.creature, w.life) } : {})
  }
  if (host) { const r = a.host(host, need.slice(host.length + 1), b); if (!r) throw none(); return r }
  if (ask && a.asks) { yesOf(b, ['why', 'part', 'for', 'scope', 'acts', 'choice']); return a.asks(ask, b) }
  if (trial && a.training) return a.training(trial, yesOf(b))
  if (creature) {
    const r = a.body(Number(creature), Number(at), yesOf(b))
    if (!r) throw none()
    const { ok, error, status, ...rest } = await r
    return ok ? said(rest) : { status: status ?? 502, body: { ok, error: error ?? 'the helper failed' } }
  }
  if (job && a.jobs) {
    const w = a.jobs.waiting().find((x) => jobId(x) === `j${job}`)
    if (!w) throw over()
    if (ofJob(w).answer === 'look') throw new No('this has no answer in words: give the job to somebody else, or take it back', 409)
    return said({ job: a.jobs.answer(w.job, b) })
  }
  if (work && a.work) {
    const w = a.work.waiting().find((x) => workId(x) === work)
    if (!w) throw over()
    switch (WORK[w.kind]) {
      case 'yes': if (!a.asks) throw none(); yesOf(b, ['why']); return a.asks(w.id, b)
      case 'words': return said({ project: a.work.say(w, b) })
      // a step that is done cannot be taken back by whoever sent nothing
      case 'done': { const { done, ...more } = b; if (done !== true) throw new No('say done: true, and in text what came of it'); return said({ project: a.work.say(w, more) }) }
      default: throw new No('this has no answer in words: open the project', 409)
    }
  }
  if (onBoard && a.whiteboards) {
    const w = a.whiteboards.waits().find((x) => boardId(x) === onBoard)
    if (!w) throw over()
    if (w.thread !== null) { only(b, ['text']); a.whiteboards.answer(w, { text: b.text as string }); return said({}) }
    const ok = yesOf(b, ['why'])
    if (!ok && (typeof b.why !== 'string' || !b.why.trim())) throw new No('say in why what should change')
    a.whiteboards.answer(w, { ok, ...(b.why === undefined ? {} : { text: b.why as string }) })
    return said({})
  }
  throw none()
}

/** POST /api/needs/<id>. The answer has the whole list as it is after it, so that every number on the page falls at once. */
export async function answerNeed(a: Answering, req: IncomingMessage, res: ServerResponse, need: string, c: { json(res: ServerResponse, status: number, v: unknown): void; readBody(req: IncomingMessage): Promise<unknown> }): Promise<void> {
  let b: unknown
  try { b = await c.readBody(req) } catch (err) { return c.json(res, 400, { ok: false, error: (err as Error).message }) }
  let r: Said
  const keep = a.keeps(need)
  try {
    if (typeof b !== 'object' || b === null || Array.isArray(b)) throw new No('say your answer')
    r = await answer(a, need, b as Record<string, unknown>)
  } catch (err) {
    if (!(err instanceof No)) { console.error('web: needs', err); return c.json(res, 500, { ok: false, error: wentWrong(err, 'the answer failed; the log has the details') }) }
    r = { status: err.status, body: { ok: false, error: err.message, ...err.more } }
  }
  if (r.status === 200) try { keep(b as Record<string, unknown>) } catch (err) { console.error('web: keeping an answer', err) }
  // it is answered, whether or not the list can be made; a no longer waiting one is off the page too
  let needs: Needs | null = null
  if (r.status === 200 || r.status === 409) try { needs = await a.list() } catch (err) { console.error('web: needs', err) }
  c.json(res, r.status, { ...r.body, ...(r.status === 200 || needs ? { needs } : {}) })
}
