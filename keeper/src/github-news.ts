import { Refused } from './formats.ts'

/** What happened in a project on GitHub since somebody looked last: issues, pull requests, labels that were put on, builds that failed.
 *  It is asked again and again, as GitHub cannot reach a home behind a router. It only reads. Whoever calls this says how one
 *  address of GitHub's API is read, because the two ways to sign in do that in different places (connections.ts, connection-call.ts). */
export type NewsAsk = { project: string; what: 'issues' | 'pulls' | 'labels' | 'builds' | /** whether there is this label */ 'label' | /** which parts of one build failed */ 'build'; label?: string; /** '' is the main one, '*' any */ branch?: string; /** up to which event it was looked before */ after?: number; run?: number }
/** One thing that is new, such as an issue. `n` rises, but for builds: one that began earlier may fail later. `belongs`: whoever wrote it is one of the project's own people. */
export type NewsItem = { n: number; at: number; title: string; text: string; by: string; belongs: boolean; open: boolean; link: string | null
  /** of an issue or a pull request, also where `n` is that of the label's event */ number?: number; pull?: true; draft?: true; /** from which branch into which */ from?: string; into?: string
  /** who put the label on */ put?: string; /** of a build: its branch and commit, and which try it was */ branch?: string; commit?: string; attempt?: number; /** the same build went through on that branch since */ mended?: true; /** when it began to fail there, without having gone through since */ red?: number }
/** `upTo`: how far it was looked, also where nothing of it counts */
export type News = { news: NewsItem[]; upTo: number }
type Obj = Record<string, any>
export type Read = (path: string) => Promise<any>

export const PROJECT = /^[\w-][\w.-]{0,99}\/[\w-][\w.-]{0,99}$/
const WHAT = ['issues', 'pulls', 'labels', 'builds', 'label', 'build'], MAX_TEXT = 20_000, EVENTS = 50, PAGES = 4, OWN = ['OWNER', 'MEMBER', 'COLLABORATOR'], FAILED = ['failure', 'timed_out', 'startup_failure']
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown, max: number) => { const s = typeof v === 'string' ? v : ''; return s.length > max ? `${s.slice(0, max)}…` : s }
const login = (v: unknown) => str(isObj(v) ? v.login : '', 100)
const time = (v: unknown) => Date.parse(String(v)) || 0
const link = (v: unknown) => (typeof v === 'string' && /^https?:\/\/[\x21-\x7e]{1,500}$/.test(v) ? v : null)
const listed = (v: unknown): Obj[] => { if (!Array.isArray(v)) throw new Refused(502, 'GitHub answered with something else'); return v.filter(isObj) }

/** What was asked, checked: it comes from one part of this home to another, and becomes part of an address. */
export function newsAsk(v: Record<string, unknown>): NewsAsk {
  const num = (x: unknown) => { if (x === undefined || x === null) return undefined; const n = Number(x); if (!Number.isSafeInteger(n) || n < 0) throw new Refused(400, 'that must be a number'); return n }
  const word = (x: unknown) => { if (x === undefined || x === null) return undefined; if (typeof x !== 'string' || x.length > 250 || /[\u0000-\u001f\u007f]/.test(x)) throw new Refused(400, 'that must be a short text'); return x }
  if (typeof v.project !== 'string' || !PROJECT.test(v.project)) throw new Refused(400, 'the project must be like owner/project')
  const what = v.what ?? 'issues'
  if (!WHAT.includes(what as string)) throw new Refused(400, `what must be one of ${WHAT.join(', ')}`)
  const label = word(v.label), branch = word(v.branch), after = num(v.after), run = num(v.run)
  if ((what === 'labels' || what === 'label') && !label) throw new Refused(400, 'say which label')
  if (what === 'build' && !run) throw new Refused(400, 'say which build')
  return { project: v.project, what: what as NewsAsk['what'], ...(label === undefined ? {} : { label }), ...(branch === undefined ? {} : { branch }), ...(after === undefined ? {} : { after }), ...(run === undefined ? {} : { run }) }
}
export const newsQuery = (a: NewsAsk): string => new URLSearchParams(Object.entries(a).filter(([, v]) => v !== undefined).map(([k, v]): [string, string] => [k, String(v)])).toString()

/** `ours`: what Evoflock is called there. It writes only for people who may change the project themselves. */
const ofIssue = (i: Obj, ours?: string): NewsItem => ({ n: i.number, number: i.number, at: time(i.created_at), title: str(i.title, 300), text: str(i.body, MAX_TEXT), by: login(i.user), belongs: OWN.includes(String(i.author_association)) || (ours !== undefined && login(i.user) === ours), open: i.state === 'open', link: link(i.html_url), ...(i.pull_request ? { pull: true as const } : {}), ...(i.draft === true ? { draft: true as const } : {}) })
const upTo = (l: NewsItem[]) => Math.max(0, ...l.map((x) => x.n))

/** The newest of it, the oldest first. */
export async function githubNews(read: Read, a: NewsAsk, ours?: string): Promise<News> {
  /** Page after page until what was seen before: after a while away, or with more than may begin in a day, what waits goes over one page. */
  const pages = async (path: string, per: number, key: string): Promise<Obj[]> => {
    const all = new Map<number, Obj>()
    for (let page = 1; page <= PAGES; page++) {
      const l = numbered(listed(await read(`${path}${path.includes('?') ? '&' : '?'}per_page=${per}&page=${page}`)), key)
      for (const x of l) all.set(x[key], x)
      if (l.length < per || a.after === undefined || l.some((x) => x[key] <= a.after!)) break
    }
    return [...all.values()].sort((x, y) => y[key] - x[key])
  }
  const at = `/repos/${a.project}`, newest = 'state=all&sort=created&direction=desc', numbered = (l: Obj[], key = 'number') => l.filter((i) => Number.isSafeInteger(i[key]))
  // pull requests are counted among the issues there
  if (a.what === 'issues') { const l = await pages(`${at}/issues?${newest}`, 50, 'number'); return { news: l.filter((i) => i.pull_request === undefined).map((i) => ofIssue(i, ours)).reverse(), upTo: Math.max(0, ...l.map((i) => i.number)) } }
  if (a.what === 'pulls') {
    const news = (await pages(`${at}/pulls?${newest}`, 50, 'number')).map((p): NewsItem => ({ ...ofIssue(p, ours), pull: true, from: str(p.head?.label ?? p.head?.ref, 250), into: str(p.base?.ref, 250) })).reverse()
    return { news, upTo: upTo(news) }
  }
  if (a.what === 'label') { await read(`${at}/labels/${encodeURIComponent(a.label!)}`); return { news: [], upTo: 0 } }
  if (a.what === 'labels') {
    const want = a.label!.toLowerCase(), all = await pages(`${at}/issues/events`, EVENTS, 'id')
    const news = all.filter((e) => e.event === 'labeled' && String(e.label?.name ?? '').toLowerCase() === want && isObj(e.issue) && Number.isSafeInteger(e.issue.number)).map((e): NewsItem => {
      const i = ofIssue(e.issue, ours), put = login(e.actor)
      // only the project's own people can put one on, but for a form that gives its label to whatever a stranger writes with it
      return { ...i, n: e.id, at: time(e.created_at), put, belongs: i.belongs || put !== i.by }
    })
    return { news: [...new Map(news.map((x) => [x.n, x])).values()].sort((x, y) => x.n - y.n), upTo: Math.max(0, ...all.map((e) => e.id)) }
  }
  if (a.what === 'build') {
    const jobs = listed((await read(`${at}/actions/runs/${a.run}/jobs?filter=latest&per_page=100`))?.jobs).filter((j) => FAILED.includes(j.conclusion)).slice(0, 20)
    const text = jobs.map((j) => { const steps = (Array.isArray(j.steps) ? j.steps : []).filter((s: Obj) => isObj(s) && FAILED.includes(s.conclusion)).map((s: Obj) => str(s.name, 200)).slice(0, 10); return `- ${str(j.name, 200)}${steps.length ? `, at: ${steps.join(', ')}` : ''}` }).join('\n')
    return { news: [{ n: a.run!, at: 0, title: '', text, by: '', belongs: true, open: true, link: null }], upTo: a.run! }
  }
  const branch = a.branch === '*' ? null : a.branch || str((await read(at))?.default_branch, 250)
  const own = (r: Obj) => String(r.head_repository?.full_name ?? '').toLowerCase() === String(r.repository?.full_name ?? '').toLowerCase()
  const runs = numbered(listed((await read(`${at}/actions/runs?status=completed&per_page=50${branch ? `&branch=${encodeURIComponent(branch)}` : ''}`))?.workflow_runs), 'id')
  const key = (r: Obj) => JSON.stringify([r.workflow_id ?? r.name, r.head_branch, own(r)]), well = new Map<string, number>()
  for (const r of runs) if (r.conclusion === 'success') well.set(key(r), Math.max(well.get(key(r)) ?? 0, r.id))
  const red = new Map<string, number>(), since = new Map<number, number>()
  for (const r of [...runs].sort((x, y) => x.id - y.id)) { if (r.conclusion === 'success') red.delete(key(r)); else if (FAILED.includes(r.conclusion)) { if (!red.has(key(r))) red.set(key(r), time(r.updated_at)); since.set(r.id, red.get(key(r))!) } }
  const news = runs.filter((r) => FAILED.includes(r.conclusion)).map((r): NewsItem => ({ n: r.id, at: time(r.updated_at), title: str(r.name, 200), text: str(r.head_commit?.message, 2000), by: login(r.triggering_actor ?? r.actor),
    // a change from a copy of the project is a stranger's: they decide how often it fails, and what is said of it
    belongs: own(r), open: true, link: link(r.html_url), branch: str(r.head_branch, 250), commit: str(r.head_sha, 64), attempt: Number(r.run_attempt) || 1, red: since.get(r.id)!, ...((well.get(key(r)) ?? 0) > r.id ? { mended: true as const } : {}) })).sort((x, y) => x.at - y.at || x.n - y.n)
  return { news, upTo: upTo(news) }
}
