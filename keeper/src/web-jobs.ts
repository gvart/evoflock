import { readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { No, type Chat, type FileRef, type Life, type People } from './chat.ts'
import { bestFit, goodAt, type Candidate, type Fit, type Good, type Tested } from './job-fit.ts'
import { plainSteps } from './job-how.ts'
import { Jobs, type Came, type Finished, type JobView, type JobWaiting, type Proof, type Who } from './jobs.ts'
import type { How } from './role-serve.ts'
import type { Looked } from './search.ts'
import type { Step } from './steps.ts'
import { fromJobs, JOBS } from './trial-marks.ts'
import type { Test, WorkFile } from './trial-tasks.ts'
import { wentWrong } from './full.ts'

/** The jobs of single creatures, for the owner: /api/jobs and below. A job for a team is a project (web-projects.ts). */
export type JobContext = {
  jobsDb: string
  now: () => number
  people: People
  chat(): Chat
  /** where the clock of the page's machine is */
  /** the clock of the home */
  zone: () => string
  how(id: number): How
  /** what it holds to be true, likes, can do and whom it knows, in its own words; empty when that cannot be read */
  knows(id: number): string[]
  /** how each did in tests, last; empty when the lab does not answer */
  tests(): Promise<Map<number, Tested[]>>
  /** those on paired hosts, and what they know: null when their host does not say */
  afar(): Promise<{ id: string; name: string | null; paused: boolean; knows: string[] | null }[]>
  /** what it did from one moment to another, and in which wakes; null when that cannot be read */
  did(id: number, from: number, to: number): { steps: Step[]; wakes: number[] } | null
  json(res: ServerResponse, status: number, body: unknown): void
  readBody(req: IncomingMessage): Promise<unknown>
  /** in the log of the page */
  log(payload: Record<string, unknown>): void
}
export type JobRoutes = ReturnType<typeof jobRoutes>
/** A finished job that could be done anew as a task of a test. `not`: why it can't be. */
export type Again = { job: number; text: string; who: Who; at: number; /** how often something had to be different */ changes: number; not?: 'internet' | 'files' }
/** So many of the newest are looked at, and so large may a file be that a copy is given. */
const LOOKED = 60, MAX_FILE = 200_000, MAX_FILES = 10

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {})
const FIT = 'fit'

export function jobRoutes(c: JobContext) {
  let made: Jobs | undefined
  /** Opened when it is first asked for. */
  const jobs = () => (made ??= new Jobs(c.jobsDb, c.now, c.people, c.chat, c.zone))

  type Marks = Map<number, Tested[]>
  const candidate = (l: Life, tests: Marks): Candidate => ({ id: l.creature, name: c.people.name(l.creature), paused: ['paused', 'stopped'].includes(c.how(l.creature).state), ...jobs().record(l), knows: c.knows(l.creature), tests: tests.get(l.creature) ?? [] })
  const candidates = (tests: Marks) => jobs().able().map((l) => candidate(l, tests))
  function fit(text: unknown, tests: Marks): Fit {
    if (typeof text !== 'string' || !text.trim() || text.length > 4000) throw new No('say what should be done')
    const found = bestFit(text, candidates(tests))
    if (!found) throw new No('nobody here can take a job now', 409)
    return found
  }
  /** Who here is good at something, the best first, by the same rule. Those who take no jobs are looked at too. */
  async function skilled(q: unknown): Promise<unknown> {
    if (typeof q !== 'string' || !q.trim() || q.length > 200) throw new No('say in a few words what they should be good at')
    const [tests, far] = await Promise.all([c.tests(), c.afar()]), able = new Set(jobs().able().map((l) => l.creature)), ids: (number | string)[] = []
    // numbers of their own while they are compared: one on a paired host is known by a text
    const all = c.people.ids().flatMap((id): Candidate[] => {
      const life = c.people.life(id)
      return !life || life.copy ? [] : [{ ...candidate({ creature: id, life: life.id }, tests), id: ids.push(id) - 1 }]
    })
    for (const f of far) if (f.knows) all.push({ id: ids.push(f.id) - 1, name: f.name, paused: f.paused, open: 0, did: [], knows: f.knows })
    const found = goodAt(q, all)
    if (!found) throw new No('say in a word or two what they should be good at, such as contracts')
    return { found: found.map((g: Good) => ({ ...g, id: ids[g.id]!, job: able.has(ids[g.id] as number) })), looked: all.length, unread: far.filter((f) => !f.knows).map(({ id, name }) => ({ id, name })) }
  }
  /** `who: "fit"` leaves the choice to the app. */
  const chosen = (b: Record<string, unknown>, text: () => unknown, tests: Marks): [Record<string, unknown>, string | null] => {
    if (b.who !== FIT) return [b, null]
    const f = fit(text(), tests)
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

  /** The files of a job as text; null when one is none, or too large. */
  function texts(f: Finished): WorkFile[] | null {
    const out = new Map<string, string>()
    for (const { id, name } of f.files) {
      const at = c.chat().file(id, null)
      if (!at || at.size > MAX_FILE) return null
      let text: string
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(c.chat().fileAt(id))) } catch { return null }
      // the last of one name is the one it worked with
      if (text.includes('\0')) return null
      out.set(name.replace(/[/\\\p{C}]+/gu, ' ').trim().replace(/^\.+/, '').slice(-100) || 'file', text)
    }
    return out.size > MAX_FILES ? null : [...out].map(([name, text]) => ({ name, text }))
  }
  /** A copy in a test has no internet and no connections, so it could not do again what was done with them. */
  const outside = (f: Finished): boolean => jobs().worked(f.job).stretches.some((s) => c.people.life(s.creature)?.id === s.life && c.did(s.creature, s.from, s.to ?? c.now())?.steps.some((x) => x.act === 'searched' || x.act === 'fetched' || (x.act === 'used' && x.exact.startsWith('connection_use'))))
  const again = (f: Finished): Again => { const not = texts(f) === null ? 'files' as const : outside(f) ? 'internet' as const : null; return { job: f.job, text: f.text, who: f.who, at: f.at, changes: f.changed.length, ...(not ? { not } : {}) } }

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

  type Does = [string, (b: Record<string, unknown>, tests: Marks) => JobView | { id: number }]
  async function answer(req: IncomingMessage, at: string, q: URLSearchParams): Promise<unknown> {
    const method = req.method ?? 'GET', all = jobs()
    const [, jid, word = ''] = /^\/(\d{1,12})(?:\/([a-z-]{1,12}))?$/.exec(at) ?? []
    const id = Number(jid)
    if (method === 'GET') {
      if (at === '' && q.has('before')) { const b = q.get('before')!; if (!/^\d{1,15}$/.test(b)) throw new No('before must be the number of a job'); return all.older(Number(b)) }
      if (at === '') { const list = all.list(); return { jobs: list, older: all.olderThanList(), waiting: all.waiting(), fresh: list.filter((j) => j.run?.fresh).length } }
      if (at === '/costs') { const from = q.get('from') ?? ''; if (!/^\d{1,15}$/.test(from)) throw new No('from must be a time in milliseconds'); return { jobs: all.costsSince(Number(from)) } }
      if (jid && word === '') return { job: all.get(id), runs: all.history(id) }
      if (jid && word === 'how') { const run = q.get('run'); if (run !== null && !/^\d{1,12}$/.test(run)) throw new No('no such time', 404); return how(id, run === null ? undefined : Number(run)) }
      throw new No('not found', 404)
    }
    if (req.headers.origin === undefined) throw new No('cross-origin request refused', 403)
    const body = async () => { try { return obj(await c.readBody(req)) } catch (err) { throw new No((err as Error).message) } }
    // changes nothing: asked while the owner writes
    if (method === 'POST' && at === '/fit') return { ok: true, fit: fit((await body()).text, await c.tests()) }
    const does = (): Does | null => {
      if (at === '') return method === 'POST' ? ['given', (b, t) => all.give(...chosen(b, () => b.text, t))] : null
      if (!jid) return null
      if (word === '') return method === 'PATCH' ? ['changed', (b, t) => all.change(id, ...chosen(b, () => b.text ?? all.get(id).text, t))] : method === 'DELETE' ? ['removed', () => all.remove(id)] : null
      if (method !== 'POST') return null
      const seen = q.get('seen')
      const one: Record<string, Does[1]> = { answer: (b) => all.answer(id, b, seen), again: (b) => all.again(id, b, seen), good: () => all.good(id, seen), 'take-back': () => all.takeBack(id, seen), undo: () => all.undo(id, seen), pause: () => all.pause(id), go: () => all.goOn(id), stop: () => all.stop(id), once: () => all.once(id), seen: () => all.see(id) }
      return Object.hasOwn(one, word) ? [word, one[word]!] : null
    }
    const d = does()
    if (!d) throw new No('not found', 404)
    const b = method === 'DELETE' ? {} : await body()
    if (d[0] === 'given' && Array.isArray(b.who)) {
      let given: JobView[]
      try { given = all.giveEach(b) } catch (err) { if (err instanceof No) c.log({ do: 'job-given', ok: false, error: err.message }); throw err }
      for (const j of given) c.log({ do: 'job-given', ok: true, job: j.id, creature: j.who.id })
      return { ok: true, jobs: given }
    }
    const tests: Marks = b.who === FIT ? await c.tests() : new Map()
    return { ok: true, job: logged(d[0], jid ? id : null, () => d[1](b, tests)) }
  }

  return {
    async route(req: IncomingMessage, res: ServerResponse, path: string, q: URLSearchParams): Promise<boolean> {
      const skills = path === '/api/skills' && req.method === 'GET'
      if (!skills && path !== '/api/jobs' && !path.startsWith('/api/jobs/')) return false
      try { c.json(res, 200, skills ? await skilled(q.get('q')) : c.chat().asNow(await answer(req, path.slice('/api/jobs'.length), q))) } catch (err) {
        if (!(err instanceof No)) { console.error('web: jobs', err); c.json(res, 500, { ok: false, error: wentWrong(err, 'the jobs failed; the log has the details') }) } else c.json(res, err.status, { ok: false, error: err.message, ...err.more })
      }
      return true
    },
    /** The home goes by another clock: see Jobs. */
    moved: (from: string, to: string) => jobs().moved(from, to),
    /** What needs the owner, for a list of all such things. */
    waiting: (): JobWaiting[] => jobs().waiting(),
    /** The owner's words to a question, or to why it can't be done. */
    answer: (job: number, b: Record<string, unknown>) => logged('answer', job, () => jobs().answer(job, b)),
    /** For something that starts jobs by itself (starts.ts): whom its words can go to, all of them when the app is to choose. Throws what has to be said first. */
    check(text: string, who: unknown, namesOk: unknown): Life | null {
      if (who !== FIT) return jobs().check(text, who, namesOk)
      for (const l of jobs().able()) jobs().check(text, l.creature, namesOk)
      return null
    },
    /** A job that began by itself. Who fits best is judged by the owner's words alone, not by what came from outside. */
    async begin(v: { text: string; who: number | 'fit'; files: FileRef[] }, came: Came): Promise<JobView> {
      const f = v.who === FIT ? fit(v.text, await c.tests()) : null
      return logged('started', null, () => jobs().give({ text: v.text, who: f ? f.id : v.who, ...(v.files.length ? { files: v.files.map((x) => x.id) } : {}) }, f?.why.text ?? null, came)) as JobView
    },
    begunBy: (start: number, key: string): number | null => jobs().begunBy(start, key),
    get: (id: number): JobView => jobs().get(id),
    list: (): JobView[] => jobs().list(),
    olderLike: (l: Looked, most: number): JobView[] => jobs().olderLike(l, most),
    /** Everyone who lives here and is no copy, also who takes no jobs, with what tells how good they are at something. */
    everyone: (tests: Marks): Candidate[] => c.people.ids().flatMap((id) => { const life = c.people.life(id); return !life || life.copy ? [] : [candidate({ creature: id, life: life.id }, tests)] }),
    /** The best few for something that more than one works on, the best first. */
    async fits(text: string, many: number): Promise<Fit[]> {
      const out: Fit[] = []
      // who comes only for a task is in no team
      for (let left = candidates(await c.tests()).filter((x) => !c.people.comes?.(x.id)); out.length < many;) {
        const f = bestFit(text, left)
        if (!f) break
        out.push(f)
        left = left.filter((x) => x.id !== f.id)
      }
      return out
    },
    paces: () => jobs().paces(),
    /** What finished jobs show of everybody who lives here, by number. */
    proofs: (): Record<number, Proof> => Object.fromEntries(c.people.ids().flatMap((id) => { const l = c.people.life(id); return l && !l.copy ? [[id, jobs().proof({ creature: id, life: l.id })]] : [] })),
    finished: (): Again[] => jobs().finished(LOOKED).map(again),
    /** A test in which these jobs are done anew. */
    asTest(ids: unknown, name: string): Pick<Test, 'name' | 'about' | 'tasks' | 'more'> {
      if (!Array.isArray(ids) || ids.length < JOBS.least || ids.length > JOBS.most || new Set(ids).size < ids.length) throw new No(`choose ${JOBS.least} to ${JOBS.most} finished jobs`)
      const all = jobs().finished(LOOKED)
      return fromJobs(name, ids.map((id) => {
        const f = all.find((x) => x.job === id)
        if (!f) throw new No('one of these is not a job that you were content with', 409)
        const files = texts(f)
        if (!files) throw new No('one of these jobs has a file that is no text, or too large', 409)
        return { text: f.text, files, changed: f.changed, answers: f.answers }
      }))
    },
    close: () => { made?.close(); made = undefined },
  }
}
