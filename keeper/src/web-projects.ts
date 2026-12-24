import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Ask } from './asks.ts'
import { No, type Chat, type People } from './chat.ts'
import type { Fit } from './job-fit.ts'
import type { Day } from './project-hours.ts'
import { timeOf, type Pace, type Time } from './project-time.ts'
import { Projects, type ProjectView, type Waiting } from './projects.ts'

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
  fits(text: string, many: number): Fit[]
  json(res: ServerResponse, status: number, body: unknown): void
  readBody(req: IncomingMessage): Promise<unknown>
  /** in the log of the page */
  log(payload: Record<string, unknown>): void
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
  function timed(views: ProjectView[]): Whole[] {
    const days = new Map<number, Day | null>()
    const day = (id: number) => { if (!days.has(id)) days.set(id, c.day(id)); return days.get(id)! }
    let paces: Pace[] | undefined
    return views.map((v) => ({ ...v, time: ['planned', 'running', 'paused'].includes(v.state) && v.of > v.done ? timeOf(projects().tasks(v.id), paces ??= [...projects().paces(), ...c.paces()], day, c.now()) : null }))
  }
  const whole = (v: ProjectView): Whole => timed([v])[0]!
  function fit(text: unknown): { team: Fit[]; lead: number } {
    if (typeof text !== 'string' || !text.trim() || text.length > 4000) throw new No('say what they should make')
    const team = c.fits(text, TEAM)
    if (!team.length) throw new No('nobody here can be in a team now', 409)
    return { team, lead: team[0]!.id }
  }
  /** `team: "fit"` leaves the choice to the app, and `lead: "fit"` who is in charge of it. */
  function chosen(b: Record<string, unknown>): Record<string, unknown> {
    if (b.team !== FIT && b.lead !== FIT) return b
    if (b.team !== FIT) throw new No('the app can choose who is in charge only when it chooses the team')
    const f = fit([b.name, b.about].filter((x) => typeof x === 'string').join('\n'))
    return { ...b, team: f.team.map((x) => x.id), lead: b.lead === undefined || b.lead === FIT ? f.lead : b.lead }
  }

  async function answer(req: IncomingMessage, at: string): Promise<unknown> {
    const method = req.method ?? 'GET', all = projects()
    const [, pid, rest = ''] = /^(?:\/(\d{1,12})(\/.*)?)?$/.exec(at) ?? [undefined, undefined, '?']
    const id = Number(pid), step = /^\/steps\/(\d{1,12})(?:\/(done|answer))?$/.exec(rest)
    if (method === 'GET') {
      if (at === '') return { projects: timed(all.list()), waiting: all.waiting() }
      if (pid && rest === '') return { project: whole(all.get(id)), waiting: all.waiting().filter((w) => w.project === id) }
      if (pid && rest === '/log') return { log: all.log(id) }
      throw new No('not found', 404)
    }
    if (req.headers.origin === undefined) throw new No('cross-origin request refused', 403)
    const read = async () => { try { return obj(await c.readBody(req)) } catch (err) { throw new No((err as Error).message) } }
    // changes nothing: asked while the owner writes
    if (method === 'POST' && at === '/fit') return { ok: true, fit: fit((await read()).text) }
    const does = (): [string, (b: Record<string, unknown>) => unknown] | null => {
      if (at === '') return method === 'POST' ? ['made', (b) => all.create(chosen(b))] : null
      if (rest === '' && pid) return method === 'PATCH' ? ['changed', (b) => all.change(id, b)] : null
      if (rest === '/steps') return method === 'POST' ? ['step-add', (b) => all.stepAdd(id, b)] : null
      if (step?.[2] === 'answer') return method === 'POST' ? ['step-answer', (b) => all.stepAnswer(id, Number(step[1]), b)] : null
      if (step?.[2]) return method === 'POST' ? ['step-done', (b) => all.stepDone(id, Number(step[1]), b)] : null
      if (step) return method === 'PATCH' ? ['step-change', (b) => all.stepChange(id, Number(step[1]), b)] : method === 'DELETE' ? ['step-drop', () => all.stepDrop(id, Number(step[1]))] : null
      const word = method === 'POST' && pid ? rest : ''
      return word === '/start' ? ['start', (b) => all.start(id, b)] : word === '/pause' ? ['pause', () => { all.pause(id); return all.get(id) }] : word === '/go' ? ['go', () => all.go(id)] : word === '/end' ? ['end', () => all.end(id)] : word === '/seen' ? ['seen', () => all.see(id)] : null
    }
    const d = does()
    if (!d) throw new No('not found', 404)
    let body: Record<string, unknown> = {}
    if (method !== 'DELETE') body = await read()
    try {
      const project = d[1](body) as ProjectView
      if (d[0] !== 'seen') c.log({ do: `team-project-${d[0]}`, ok: true, project: project.id })
      return { ok: true, project: whole(project) }
    } catch (err) {
      if (err instanceof No) c.log({ do: `team-project-${d[0]}`, ok: false, ...(pid ? { project: id } : {}), error: err.message })
      throw err
    }
  }

  return {
    async route(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
      if (path !== '/api/team-projects' && !path.startsWith('/api/team-projects/')) return false
      try { c.json(res, 200, await answer(req, path.slice('/api/team-projects'.length))) } catch (err) {
        if (!(err instanceof No)) { console.error('web: projects', err); c.json(res, 500, { ok: false, error: 'the projects failed; the log has the details' }) } else c.json(res, err.status, { ok: false, error: err.message, ...err.more })
      }
      return true
    },
    /** What needs the owner, as one of the questions; with `yes`, only those a yes or no answers. */
    asks: (yes: boolean): Ask[] => projects().waiting().filter((w) => !yes || w.yes).map(asAsk).reverse(),
    answer(id: string, yes: unknown, why: unknown): Ask {
      const { state, ...w } = projects().answer(id, yes, why)
      return { ...asAsk(w), state, answeredAt: c.now(), say: state === 'no' ? String(why) : null }
    },
    /** The project that needs this room, by name. */
    uses: (room: number): string | null => projects().uses(room),
    close: () => { made?.close(); made = undefined },
  }
}
