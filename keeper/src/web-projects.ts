import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Ask } from './asks.ts'
import { No, type Chat, type People } from './chat.ts'
import type { Fit } from './job-fit.ts'
import type { Day } from './project-hours.ts'
import { timeOf, type Pace, type Time } from './project-time.ts'
import { Projects, type ProjectView, type StepView, type Waiting } from './projects.ts'
import { write } from './ticket-files.ts'

/** The projects of a team, for the owner: /api/team-projects and below. (/api/projects is what one creature made in its home.) */
export type ProjectContext = {
  projectsDb: string
  now: () => number
  people: People
  chat(): Chat
  /** the hours it works in; null when that cannot be read */
  day(id: number): Day | null
  /** what single jobs took, which says as much about somebody as steps do */
  paces(): Pace[]
  /** whom this fits best, the best first */
  fits(text: string, many: number): Promise<Fit[]>
  json(res: ServerResponse, status: number, body: unknown): void
  readBody(req: IncomingMessage, max?: number): Promise<unknown>
  /** in the log of the page */
  log(payload: Record<string, unknown>): void
  /** who may use a connection of which kind now; null when that cannot be asked */
  kinds?(): Promise<Map<number, Set<string>> | null>
}
export type TeamProjects = ReturnType<typeof projectRoutes>

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {})
const FIT = 'fit'
/** So many the app puts into a team. */
const TEAM = 3
const asAsk = (w: Waiting): Ask => ({ id: w.id, creature: w.creature, at: w.at, state: 'waiting', answeredAt: null, say: null, work: w })

export function projectRoutes(c: ProjectContext) {
  let made: Projects | undefined
  /** Opened when it is first asked for. */
  const projects = () => (made ??= new Projects(c.projectsDb, c.now, c.people, c.chat))

  type Whole = ProjectView & { /** null when it is over, or there is no plan yet */ time: Time | null }
  /** With how long it will take. Hours and earlier work are read once for one answer. */
  /** What a page is sent of a project: without the tickets that were put away, and how many those are. They are kept, and the home counts and finds them as before. */
  function lean<V>(v: V): V { const x = v as unknown as ProjectView; return x !== null && typeof x === 'object' && Array.isArray(x.steps) && x.steps.some((s) => s.away !== null) ? ({ ...x, steps: x.steps.filter((s) => s.away === null), away: x.steps.filter((s) => s.away !== null).length } as unknown as V) : v }
  function timed(views: ProjectView[]): Whole[] {
    const days = new Map<number, Day | null>()
    const day = (id: number) => { if (!days.has(id)) days.set(id, c.day(id)); return days.get(id)! }
    let paces: Pace[] | undefined
    return views.map(lean).map((v) => ({ ...v, time: !v.endless && ['planned', 'running', 'paused'].includes(v.state) && v.of > v.done ? timeOf(projects().tasks(v.id), paces ??= [...projects().paces(), ...c.paces()], day, c.now()) : null }))
  }
  const whole = (v: ProjectView): Whole => timed([v])[0]!
  async function fit(text: unknown): Promise<{ team: Fit[]; lead: number }> {
    if (typeof text !== 'string' || !text.trim() || text.length > 4000) throw new No('say what they should make')
    const team = await c.fits(text, TEAM)
    if (!team.length) throw new No('nobody here can be in a team now', 409)
    return { team, lead: team[0]!.id }
  }
  /** `team: "fit"` leaves the choice to the app, and `lead: "fit"` who is in charge of it. */
  async function chosen(b: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (b.team !== FIT && b.lead !== FIT) return b
    if (b.team !== FIT) throw new No('the app can choose who is in charge only when it chooses the team')
    const f = await fit([b.name, b.about].filter((x) => typeof x === 'string').join('\n'))
    return { ...b, team: f.team.map((x) => x.id), lead: b.lead === undefined || b.lead === FIT ? f.lead : b.lead }
  }

  /** Does it and keeps that in the log. */
  function logged(word: string, id: number | null, fn: () => unknown): Whole {
    try {
      const project = fn() as ProjectView
      if (word !== 'seen') c.log({ do: `team-project-${word}`, ok: true, project: project.id })
      return whole(project)
    } catch (err) {
      if (err instanceof No) c.log({ do: `team-project-${word}`, ok: false, ...(id === null ? {} : { project: id }), error: err.message })
      throw err
    }
  }

  async function answer(req: IncomingMessage, at: string, q: URLSearchParams): Promise<unknown> {
    const method = req.method ?? 'GET', all = projects()
    const [, pid, rest = ''] = /^(?:\/(\d{1,12})(\/.*)?)?$/.exec(at) ?? [undefined, undefined, '?']
    const id = Number(pid), step = /^\/steps\/(\d{1,12})(?:\/(done|answer|comments))?$/.exec(rest)
    if (method === 'GET') {
      if (at === '/costs') { const from = q.get('from') ?? ''; if (!/^\d{1,15}$/.test(from)) throw new No('from must be a time in milliseconds'); return { projects: all.costsSince(Number(from)) } }
      if (at === '') return { projects: timed(all.list()), waiting: all.waiting() }
      if (pid && rest === '' && c.kinds && c.people.ids().some((i) => c.people.wants?.(i))) { const k = await c.kinds().catch(() => null); all.has = (i) => (k ? k.get(i) ?? new Set() : null) }
      // the tickets that were put away: the newest first, those with the words, and one of them in full
      // every ticket of it as a file for a spreadsheet, those put away too: one line each, as the person reads them on the board
      if (pid && rest === '/tickets.csv') {
        const v = all.get(id), key = new Map(v.steps.map((s) => [s.n, s.key])), col = new Map(v.columns.map((c) => [c.id, c.name])), day = (ms: number) => new Date(ms).toISOString().slice(0, 10)
        const back = (a: NonNullable<StepView['again']>) => (a.every === 'week' ? `Every ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][a.on]}` : a.every === 'month' ? `Every month on day ${a.on}` : `${a.on} days after it was done`)
        const rows = v.steps.filter((s) => s.state !== 'dropped').map((s) => ({ key: s.key, title: s.title, about: s.about, status: col.get(s.column) ?? '', who: s.who?.name ?? 'You', priority: s.priority ?? 'normal', due: s.due?.on ?? null, comesBack: s.again ? back(s.again) : null, costs: s.cost?.amount ?? null, paid: s.cost ? s.cost.paid : null,
          after: s.after.map((n) => key.get(n) ?? '').filter(Boolean), result: s.result, done: s.state === 'done' ? day(s.since) : null, comments: s.comments.map((c) => `${c.who?.name ?? 'You'}: ${c.text}`) }))
        return { name: `${v.name.replace(/[^\p{L}\p{N} ,.-]+/gu, '').trim().slice(0, 60) || 'Tickets'}.csv`, tickets: rows.length, csv: write(rows) }
      }
      if (pid && rest === '/away') { const words = (q.get('q') ?? '').trim().toLowerCase(), l = all.get(id).steps.filter((s) => s.away !== null).filter((s) => !words || `${s.key} ${s.title} ${s.about} ${s.result ?? ''} ${s.who?.name ?? 'you'}`.toLowerCase().includes(words)).sort((a, b) => b.since - a.since); return { total: l.length, steps: l.slice(0, 200).map((s) => ({ id: s.id, key: s.key, title: s.title, who: s.who, state: s.state, since: s.since })) } }
      if (pid && step && !step[2]) { const s = all.get(id).steps.find((x) => x.id === Number(step[1])); if (!s) throw new No('no such step', 404); return { step: s } }
      if (pid && rest === '') return { project: whole(all.get(id)), waiting: all.waiting().filter((w) => w.project === id) }
      if (pid && rest === '/log') return { log: all.log(id) }
      throw new No('not found', 404)
    }
    if (req.headers.origin === undefined) throw new No('cross-origin request refused', 403)
    const read = async () => { try { return obj(await c.readBody(req)) } catch (err) { throw new No((err as Error).message) } }
    // changes nothing: asked while the owner writes
    // tickets of a file: without `add` it says what would come, with it they come, put aside
    if (method === 'POST' && pid && rest === '/tickets-file') {
      let b: Record<string, unknown>
      try { b = obj(await c.readBody(req, 12_000_000)) } catch (err) { throw new No((err as Error).message) }
      try {
        const r = all.bringIn(id, b)
        if (r.project) c.log({ do: 'team-project-brought-in', ok: true, project: id, tickets: r.came.added })
        return { ok: true, came: r.came, ...(r.project ? { project: lean(whole(r.project)) } : {}) }
      } catch (err) { if (err instanceof No && b.add === true) c.log({ do: 'team-project-brought-in', ok: false, project: id, error: err.message }); throw err }
    }
    if (method === 'POST' && at === '/fit') return { ok: true, fit: await fit((await read()).text) }
    const does = (): [string, (b: Record<string, unknown>) => unknown] | null => {
      if (at === '') return method === 'POST' ? ['made', (b) => all.create(b)] : null
      if (rest === '' && pid) return method === 'PATCH' ? ['changed', (b) => all.change(id, b)] : null
      if (rest === '/steps') return method === 'POST' ? ['step-add', (b) => all.stepAdd(id, b)] : null
      if (step?.[2] === 'answer') return method === 'POST' ? ['step-answer', (b) => all.stepAnswer(id, Number(step[1]), b, q.get('seen'))] : null
      if (step?.[2] === 'comments') return method === 'POST' ? ['step-comment', (b) => all.comment(id, Number(step[1]), b)] : null
      if (step?.[2]) return method === 'POST' ? ['step-done', (b) => all.stepDone(id, Number(step[1]), b)] : null
      if (step) return method === 'PATCH' ? ['step-change', (b) => all.stepChange(id, Number(step[1]), b)] : method === 'DELETE' ? ['step-drop', () => all.stepDrop(id, Number(step[1]))] : null
      const word = method === 'POST' && pid ? rest : ''
      return word === '/start' ? ['start', (b) => all.start(id, b)] : word === '/pause' ? ['pause', () => { all.pause(id); return all.get(id) }] : word === '/go' ? ['go', () => all.go(id)] : word === '/end' ? ['end', () => all.end(id)] : word === '/seen' ? ['seen', () => all.see(id)] : word === '/looked' ? ['seen', () => all.sawAll(id)] : word === '/yes-all' ? ['answer', (b) => all.yesAll(id, b)] : null
    }
    const d = does()
    if (!d) throw new No('not found', 404)
    let body: Record<string, unknown> = {}
    if (method !== 'DELETE') body = await read()
    // a choice that can't be made is a refusal like the others, and kept in the log
    const given = at === '' ? await chosen(body).then((b) => () => b, (err) => () => { throw err }) : () => body
    return { ok: true, project: lean(logged(d[0], pid ? id : null, () => d[1](given()))) }
  }

  return {
    async route(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
      if (path !== '/api/team-projects' && !path.startsWith('/api/team-projects/')) return false
      try { c.json(res, 200, c.chat().asNow(await answer(req, path.slice('/api/team-projects'.length), new URL(req.url ?? '', 'http://x').searchParams))) } catch (err) {
        if (!(err instanceof No)) { console.error('web: projects', err); c.json(res, 500, { ok: false, error: 'the projects failed; the log has the details' }) } else c.json(res, err.status, { ok: false, error: err.message, ...err.more })
      }
      return true
    },
    /** What a yes or no answers, as one of the questions, the newest first. */
    asks: (): Ask[] => projects().waiting().filter((w) => w.yes).map(asAsk).reverse(),
    answer(id: string, yes: unknown, why: unknown, seen?: string | null): Ask {
      const { state, ...w } = projects().answer(id, yes, why, seen)
      return { ...asAsk(w), state, answeredAt: c.now(), say: state === 'no' ? String(why) : null }
    },
    /** One that an agent asked to start and to lead, after the person's yes. */
    startFor: (by: number, p: { name: string; about: string; team: number[]; most: number; lead?: number; files?: { id: string; name: string }[] }): Whole => logged('made', null, () => { const { files, lead, ...rest } = p; return projects().create({ ...rest, lead: lead ?? by, namesOk: true, ...(files?.length ? { files: files.map((f) => f.id) } : {}) }) }),
    all: projects,
    waiting: (): Waiting[] => projects().waiting(),
    list: (): ProjectView[] => projects().list(),
    /** The owner's words about a step: to a question, to one that is stuck, or what came of a step of the owner's own. */
    say(w: Waiting, b: Record<string, unknown>): Whole {
      const p = projects(), step = w.step!.id
      return w.kind === 'yours' ? logged('step-done', w.project, () => p.stepDone(w.project, step, b))
        : w.kind === 'question' ? logged('step-answer', w.project, () => p.stepAnswer(w.project, step, b))
        : logged('step-change', w.project, () => { const { text, ...more } = b; return p.stepChange(w.project, step, { ...more, words: text }) })
    },
    /** The project that needs this room, by name. */
    leads: (room: number): number | null => projects().leads(room),
    uses: (room: number): string | null => projects().uses(room),
    close: () => { made?.close(); made = undefined },
  }
}
