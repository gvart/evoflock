import type { IncomingMessage, ServerResponse } from 'node:http'
import { No, type Chat } from './chat.ts'
import type { AnyCommand } from './helper-client.ts'
import type { Result } from './helper.ts'
import type { Jobs } from './jobs.ts'
import { MAX_CALL, type Cost, type Projects, type Stretch, type ToCall } from './projects.ts'
import type { Waiting } from './on-task.ts'
import { stretchUse, type StretchUse } from './plan-use.ts'
import { openBrain } from './brain-read.ts'
import { readSmall, type How } from './role-serve.ts'
import { wentWrong } from './full.ts'

/** The projects of a team as its creatures reach them: under /project on the board's address, with the same token. One that is
 *  in none gets the answer of any address that is not there. */
export type ProjectServe = { projects: Projects; chat: Chat; how(id: number): How; /** something was done in a project: who may send out what can be different now */ changed?: () => Promise<unknown>; /** whether it is the one that looks after the home */ home?(id: number): boolean; /** the lab, for a step that waits for it */ ask?: (c: AnyCommand) => Promise<Result> }

const MAX_BODY = 256 * 1024
const send = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)) }

export function projectForCreature(o: ProjectServe) {
  /** The drafts of its own among these that have no result yet. */
  async function inLab(id: number, drafts: unknown): Promise<string[]> {
    if (!o.ask) throw new No('a step cannot wait for the lab here', 409)
    if (!Array.isArray(drafts) || !drafts.length || drafts.length > 20) throw new No('say in drafts which of your drafts it waits for: 1 to 20 names')
    const r = await o.ask({ do: 'training-waits', by: id, drafts })
    if (!r.ok) throw new No(r.status && r.status < 500 ? r.error ?? 'that was refused' : 'the lab does not answer right now', r.status ?? 503)
    const l = r.training!.waits!, no = l.find((x) => /^the lab does not know it/.test(x.says)), left = l.filter((x) => x.open)
    if (no) throw new No(`${JSON.stringify(no.draft)}: ${no.says}`, 404)
    if (!left.length) throw new No(`there is nothing to wait for: ${l.map((x) => `${JSON.stringify(x.draft)}: ${x.says}`).join('; ')}. my_training shows the results`, 409)
    return [...new Set(left.map((x) => x.draft))]
  }
  /** When the person was asked about a call that this one made with a connection, which they said yes to and which is done. */
  async function saidYes(id: number, call: unknown): Promise<number> {
    const r = await o.ask?.({ do: 'ask-list' }), a = r?.ok ? r.ask?.asks?.find((x) => 'call' in x && x.id === call && x.creature === id) : undefined
    if (!r?.ok) throw new No('whether your person said yes to that cannot be looked up right now: leave yes_to out, or try again', 503)
    if (a?.state !== 'done') throw new No('yes_to is the id of a call of yours that your person said yes to, and that was done: connection_answers shows them', 409)
    return a.at
  }
  o.chat.lent = (id, by) => o.projects.lends(id, by)
  return async function route(id: number, req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const path = new URL(req.url ?? '/', 'http://board').pathname
    if (path !== '/project' && !path.startsWith('/project/')) return false
    try {
      const me = o.chat.me(id)
      if (me && req.method === 'POST' && path === '/project/begin') {
        const b = await readSmall(req, MAX_BODY), h = o.how(id)
        const { id: project, room, name, ...r } = o.projects.startOwn(me, b, h.state === 'awake' && h.since ? Date.parse(h.since) : null)
        // it stands in their talk from then on, at the time it began
        o.chat.keepCommand(room, name as string, { project })
        send(res, 200, r)
        return true
      }
      // also for one that is in none: what it handed over
      if (me && req.method === 'GET' && path === '/project/handed') { send(res, 200, { projects: o.projects.handedBy(me, o.home?.(id) === true) }); return true }
      const seen = me && o.projects.seenBy(me)
      if (me && !seen && path === '/project/do') throw new No('you are in no project. For what your person asked of you alone use start_project; with others, propose_project', 409)
      if (!me || !seen) throw new No('not found', 404)
      const what = `${req.method} ${path}`
      if (what === 'GET /project') send(res, 200, seen)
      else if (what === 'POST /project/do') {
        const b = await readSmall(req, MAX_BODY), h = o.how(id)
        if (b.do === 'wait') b.drafts = await inLab(id, b.drafts)
        delete b.agreedAt
        if (b.do === 'hand_in' && b.yes_to !== undefined) b.agreedAt = await saidYes(id, b.yes_to)
        const r = o.projects.act(me, b, h.state === 'awake' && h.since ? Date.parse(h.since) : null)
        // before it hears that it worked: whoever is told next may act on it at once
        await o.changed?.()
        send(res, 200, r)
      } else throw new No('not found', 404)
    } catch (err) {
      if (!(err instanceof No)) console.error('project:', err)
      send(res, err instanceof No ? err.status : 500, { error: err instanceof No ? err.message : wentWrong(err, 'that failed') })
    }
    return true
  }
}

type Ask = (c: AnyCommand, creature?: number) => Promise<Result>
/** Tells the relay, which makes the calls at GitHub, what the teams allow there now, through the helper: only that one has the word the relay takes it by. The relay keeps it only in its head, so it is said again and again. It never throws: a relay that is not there is told the next time. */
export function tellDelivery(projects: Pick<Projects, 'delivery'>, ask: Ask): () => Promise<boolean> {
  let was = ''
  return async () => {
    let wrong = ''
    try { const r = await ask({ do: 'project-delivery', set: projects.delivery() }); if (!r.ok) wrong = r.error ?? 'no answer' } catch (err) { wrong = (err as Error).message }
    // it is tried again in moments: the same fault is said once
    if (wrong && wrong !== was) console.error('projects: the relay did not take what the teams may send out:', wrong)
    was = wrong
    return !wrong
  }
}
/** What a stretch took of a plan, or of its time, by the brain of the one who worked; null when that cannot be read. */
export type Use = (w: Stretch) => StretchUse | null
export const useFrom = (brainOf: (creature: number) => string, now: () => number): Use => (w) => {
  let db
  try { db = openBrain(brainOf(w.creature)); return stretchUse(db, w, now()) } catch { return null } finally { db?.close() }
}
/** What stretches of work cost: from the relay through the helper, and what no price says from `use`. */
export const costsFrom = (ask: Ask, use: Use = () => null) => async (of: Stretch[]): Promise<Cost[]> => {
  const r = await ask({ do: 'project-spent', of })
  if (!r.ok || !r.workCosts) throw new Error(r.error ?? 'the helper failed')
  const by = new Map(of.map((w) => [w.id, w]))
  return r.workCosts.map((c) => {
    const w = by.get(c.id), u = w ? use(w) : null
    if (!u) return c
    // whoever has a price now can have worked on a plan before
    return { id: c.id, usd: c.usd + u.usd, counted: !u.plan && u.ms === 0 && (c.counted || u.usd > 0), week: u.week, ms: u.ms, ...(u.open ? { open: true } : {}) }
  })
}

/** Steps that wait for the lab go on when all their drafts have a result, or never will. */
export async function lookAtLab(projects: Projects, ask: Ask): Promise<void> {
  for (const w of projects.labWaits()) {
    const r = await ask({ do: 'training-waits', by: w.by.creature, drafts: w.drafts })
    if (!r.ok) { console.error(`step ${w.step}: the lab did not say how its drafts stand:`, r.error); continue }
    const l = r.training!.waits!
    if (!l.some((x) => x.open)) projects.labThere(w.step, l.map((x) => `${x.draft}: ${x.says}`).join('; '))
  }
}
/** What is looked at every minute: who is gone, what is still owed, what the work costs. */
export async function lookAfter(projects: Projects, ask: Ask, use?: Use, asking?: () => Promise<Waiting>): Promise<void> {
  if (asking) projects.waitFor(await asking().catch(() => new Set<number | string>()))
  projects.settle()
  projects.turns()
  projects.again()
  await lookAtLab(projects, ask)
  const stopped = await projects.count(costsFrom(ask, use))
  for (const { project, who } of stopped) for (const l of who) {
    // its engine tells it as well; one from before that goes on until its own limit
    const r = await ask({ do: 'project-rest', why: `sent it to rest: what the project ${JSON.stringify(project)} may use is used up` }, l.creature)
    if (!r.ok) console.error(`creature ${l.creature} could not be sent to rest:`, r.error)
  }
}

/** What is between two that are called is told by the one who looks at it, in short: lists of times or of sources get lost there. So the
 *  next one gets the words of the one before it, too. */
function withSaid(c: ToCall, jobs: Jobs): string {
  let text = c.text
  for (const b of c.behind) {
    const said = jobs.cameOf(b.job)?.trim(), head = `\n\nWhat the one who made ${JSON.stringify(b.title)} wrote with it, whole:\n`, room = MAX_CALL - text.length - head.length
    if (said && !b.said.includes(said) && room > 200) text += head + (said.length > room ? `${said.slice(0, room - 1)}…` : said)
  }
  return text
}
/** A step of a project that somebody who comes for a task is to do: it is called once the step can begin, in the name of whoever checks it. */
export function callForSteps(projects: Projects, jobs: Jobs): void {
  for (const c of projects.toCallOff()) projects.calledOff(c.step, c.job, jobs.callOff(c.job))
  for (const c of projects.toCall()) {
    // it has as much to do as it can take: called when something of that is done
    if (jobs.full(c.who)) continue
    let job: number
    try { job = jobs.callFor(c.by, c.who, withSaid(c, jobs), c.files) } catch (err) {
      console.error(`step ${c.step}: nobody could be called for it:`, (err as Error).message)
      // what went wrong here passes, and it is tried again. One that cannot be called any more: whoever does the step is told
      if (!(err instanceof No)) continue
      job = 0
    }
    projects.calledFor(c.step, job)
  }
}
