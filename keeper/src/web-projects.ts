import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Ask } from './asks.ts'
import { No, type Chat, type People } from './chat.ts'
import { Projects, type Waiting } from './projects.ts'

/** The projects of a team, for the owner: /api/team-projects and below. (/api/projects is what one creature made in its home.) */
export type ProjectContext = {
  projectsDb: string
  now: () => number
  people: People
  chat(): Chat
  json(res: ServerResponse, status: number, body: unknown): void
  readBody(req: IncomingMessage): Promise<unknown>
  /** in the log of the page */
  log(payload: Record<string, unknown>): void
}
export type TeamProjects = ReturnType<typeof projectRoutes>

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {})
const asAsk = (w: Waiting): Ask => ({ id: w.id, creature: w.creature, at: w.at, state: 'waiting', answeredAt: null, say: null, work: w })

export function projectRoutes(c: ProjectContext) {
  let made: Projects | undefined
  /** Opened when it is first asked for. */
  const projects = () => (made ??= new Projects(c.projectsDb, c.now, c.people, c.chat))

  async function answer(req: IncomingMessage, at: string): Promise<unknown> {
    const method = req.method ?? 'GET', all = projects()
    const [, pid, rest = ''] = /^(?:\/(\d{1,12})(\/.*)?)?$/.exec(at) ?? [undefined, undefined, '?']
    const id = Number(pid), step = /^\/steps\/(\d{1,12})(\/done)?$/.exec(rest)
    if (method === 'GET') {
      if (at === '') return { projects: all.list(), waiting: all.waiting() }
      if (pid && rest === '') return { project: all.get(id), waiting: all.waiting().filter((w) => w.project === id) }
      if (pid && rest === '/log') return { log: all.log(id) }
      throw new No('not found', 404)
    }
    if (req.headers.origin === undefined) throw new No('cross-origin request refused', 403)
    const does = (): [string, (b: Record<string, unknown>) => unknown] | null => {
      if (at === '') return method === 'POST' ? ['made', (b) => all.create(b)] : null
      if (rest === '' && pid) return method === 'PATCH' ? ['changed', (b) => all.change(id, b)] : null
      if (rest === '/steps') return method === 'POST' ? ['step-add', (b) => all.stepAdd(id, b)] : null
      if (step?.[2]) return method === 'POST' ? ['step-done', (b) => all.stepDone(id, Number(step[1]), b)] : null
      if (step) return method === 'PATCH' ? ['step-change', (b) => all.stepChange(id, Number(step[1]), b)] : method === 'DELETE' ? ['step-drop', () => all.stepDrop(id, Number(step[1]))] : null
      const word = method === 'POST' && pid ? rest : ''
      return word === '/start' ? ['start', () => all.start(id)] : word === '/pause' ? ['pause', () => { all.pause(id); return all.get(id) }] : word === '/go' ? ['go', () => all.go(id)] : word === '/end' ? ['end', () => all.end(id)] : null
    }
    const d = does()
    if (!d) throw new No('not found', 404)
    let body: Record<string, unknown> = {}
    if (method !== 'DELETE') try { body = obj(await c.readBody(req)) } catch (err) { throw new No((err as Error).message) }
    try {
      const project = d[1](body) as { id: number }
      c.log({ do: `team-project-${d[0]}`, ok: true, project: project.id })
      return { ok: true, project }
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
