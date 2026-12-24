import type { IncomingMessage, ServerResponse } from 'node:http'
import { No, type Chat, type People } from './chat.ts'
import { bestFit, type Fit } from './job-fit.ts'
import { plainSteps } from './job-how.ts'
import { Jobs, type JobView, type JobWaiting } from './jobs.ts'
import type { How } from './role-serve.ts'
import type { Step } from './steps.ts'

/** The jobs of single creatures, for the owner: /api/jobs and below. A job for a team is a project (web-projects.ts). */
export type JobContext = {
  jobsDb: string
  now: () => number
  people: People
  chat(): Chat
  /** where the clock of the page's machine is */
  zone: string
  how(id: number): How
  /** what it holds to be true, likes, can do and whom it knows, in its own words; empty when that cannot be read */
  knows(id: number): string[]
  /** what it did from one moment to another, and in which wakes; null when that cannot be read */
  did(id: number, from: number, to: number): { steps: Step[]; wakes: number[] } | null
  json(res: ServerResponse, status: number, body: unknown): void
  readBody(req: IncomingMessage): Promise<unknown>
  /** in the log of the page */
  log(payload: Record<string, unknown>): void
}
export type JobRoutes = ReturnType<typeof jobRoutes>

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {})
const FIT = 'fit'

export function jobRoutes(c: JobContext) {
  let made: Jobs | undefined
  /** Opened when it is first asked for. */
  const jobs = () => (made ??= new Jobs(c.jobsDb, c.now, c.people, c.chat, () => c.zone))

  const candidates = () => jobs().able().map((l) => ({ id: l.creature, name: c.people.name(l.creature), paused: ['paused', 'stopped'].includes(c.how(l.creature).state), ...jobs().record(l), knows: c.knows(l.creature) }))
  function fit(text: unknown): Fit {
    if (typeof text !== 'string' || !text.trim() || text.length > 4000) throw new No('say what should be done')
    const found = bestFit(text, candidates())
    if (!found) throw new No('nobody here can take a job now', 409)
    return found
  }
  /** `who: "fit"` leaves the choice to the app. */
  const chosen = (b: Record<string, unknown>, text: () => unknown): [Record<string, unknown>, string | null] => {
    if (b.who !== FIT) return [b, null]
    const f = fit(text())
    return [{ ...b, who: f.id }, f.why.text]
  }
  /** In plain lines: what it says of how it did it, and what the record shows. */
  function how(id: number, run?: number) {
    const w = jobs().worked(id, run), lines: Step[] = [], wakes: { creature: number; wake: number }[] = []
    let whole = true
    for (const s of w.stretches) {
      // the record of a life that is over is put away with it
      const d = c.people.life(s.creature)?.id === s.life ? c.did(s.creature, s.from, s.to ?? c.now()) : null
      if (!d) { whole = false; continue }
      lines.push(...d.steps)
      for (const wake of d.wakes) if (!wakes.some((x) => x.creature === s.creature && x.wake === wake)) wakes.push({ creature: s.creature, wake })
    }
    return { run: w.run, said: w.said, seen: plainSteps(lines), wakes, whole }
  }

  /** Does it and keeps that in the log. */
  function logged(word: string, id: number | null, fn: () => JobView | { id: number }): JobView | { id: number } {
    try {
      const job = fn()
      if (word !== 'seen') c.log({ do: `job-${word}`, ok: true, job: job.id, ...('who' in job ? { creature: job.who.id } : {}) })
      return job
    } catch (err) {
      if (err instanceof No) c.log({ do: `job-${word}`, ok: false, ...(id === null ? {} : { job: id }), error: err.message })
      throw err
    }
  }

  type Does = [string, (b: Record<string, unknown>) => JobView | { id: number }]
  async function answer(req: IncomingMessage, at: string, q: URLSearchParams): Promise<unknown> {
    const method = req.method ?? 'GET', all = jobs()
    const [, jid, word = ''] = /^\/(\d{1,12})(?:\/([a-z-]{1,12}))?$/.exec(at) ?? []
    const id = Number(jid)
    if (method === 'GET') {
      if (at === '') { const list = all.list(); return { jobs: list, waiting: all.waiting(), fresh: list.filter((j) => j.run?.fresh).length } }
      if (jid && word === '') return { job: all.get(id), runs: all.history(id) }
      if (jid && word === 'how') { const run = q.get('run'); if (run !== null && !/^\d{1,12}$/.test(run)) throw new No('no such time', 404); return how(id, run === null ? undefined : Number(run)) }
      throw new No('not found', 404)
    }
    if (req.headers.origin === undefined) throw new No('cross-origin request refused', 403)
    const body = async () => { try { return obj(await c.readBody(req)) } catch (err) { throw new No((err as Error).message) } }
    // changes nothing: asked while the owner writes
    if (method === 'POST' && at === '/fit') return { ok: true, fit: fit((await body()).text) }
    const does = (): Does | null => {
      if (at === '') return method === 'POST' ? ['given', (b) => all.give(...chosen(b, () => b.text))] : null
      if (!jid) return null
      if (word === '') return method === 'PATCH' ? ['changed', (b) => all.change(id, ...chosen(b, () => b.text ?? all.get(id).text))] : method === 'DELETE' ? ['removed', () => all.remove(id)] : null
      if (method !== 'POST') return null
      const one: Record<string, Does[1]> = { answer: (b) => all.answer(id, b), again: (b) => all.again(id, b), good: () => all.good(id), 'take-back': () => all.takeBack(id), undo: () => all.undo(id), pause: () => all.pause(id), go: () => all.goOn(id), stop: () => all.stop(id), seen: () => all.see(id) }
      return Object.hasOwn(one, word) ? [word, one[word]!] : null
    }
    const d = does()
    if (!d) throw new No('not found', 404)
    const b = method === 'DELETE' ? {} : await body()
    return { ok: true, job: logged(d[0], jid ? id : null, () => d[1](b)) }
  }

  return {
    async route(req: IncomingMessage, res: ServerResponse, path: string, q: URLSearchParams): Promise<boolean> {
      if (path !== '/api/jobs' && !path.startsWith('/api/jobs/')) return false
      try { c.json(res, 200, await answer(req, path.slice('/api/jobs'.length), q)) } catch (err) {
        if (!(err instanceof No)) { console.error('web: jobs', err); c.json(res, 500, { ok: false, error: 'the jobs failed; the log has the details' }) } else c.json(res, err.status, { ok: false, error: err.message, ...err.more })
      }
      return true
    },
    /** What needs the owner, for a list of all such things. */
    waiting: (): JobWaiting[] => jobs().waiting(),
    /** The owner's words to a question, or to why it can't be done. */
    answer: (job: number, b: Record<string, unknown>) => logged('answer', job, () => jobs().answer(job, b)),
    /** The best few for something that more than one works on, the best first. */
    fits(text: string, many: number): Fit[] {
      const out: Fit[] = []
      for (let left = candidates(); out.length < many;) {
        const f = bestFit(text, left)
        if (!f) break
        out.push(f)
        left = left.filter((x) => x.id !== f.id)
      }
      return out
    },
    paces: () => jobs().paces(),
    close: () => { made?.close(); made = undefined },
  }
}
