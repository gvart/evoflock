import { api, findProject, NOT_CHOSEN, projectsOf, rawOf, settingOf, type Obj, type Project } from './github-app.ts'
import type { May, Values } from './connection-kinds.ts'
import { Refused } from './formats.ts'
import { answerOf, type At, type Line, type Tool } from './tool-kit.ts'

/** What an agent does in projects on GitHub besides git itself (github-git.ts): it finds work, opens pull requests from its own
 *  branches, reads what came of them, and answers. Nothing here merges, and nothing changes a project itself. */
const MB = 1024 * 1024, PAGE = 30
const PROJECT = { type: 'string', description: 'the project, like owner/project', maxLength: 200 } as const
const NUMBER = { type: 'integer', description: 'its number, such as 12', minimum: 1 } as const
const TEXT = 60_000
const cut = (v: unknown, max = 20_000) => { const s = typeof v === 'string' ? v : ''; return s.length > max ? `${s.slice(0, max)}… [cut here]` : s }
const seen = (p: Project) => `${p.name}, ${p.private ? 'private' : 'public'}`
const SAYS: Record<May, string> = { alone: 'you may push to branches of your own and open pull requests', ask: 'you may push to branches of your own; a pull request, an issue or a comment waits for a yes from your person', look: 'you may only read' }

async function projectFor(a: Obj, at: At): Promise<Project> {
  const p = await findProject(at.values, at.signal, String(a.project))
  if (!p) throw new Refused(404, `${JSON.stringify(String(a.project).slice(0, 100))} is not one of the projects your person chose for this connection; my_projects lists them`)
  return p
}
/** How far it may go there, for what is seen by others. */
const inProject = async (a: Obj, at: At): Promise<May> => settingOf(at.projects, await projectFor(a, at))
const issue = (i: Obj) => ({ number: i.number, title: i.title, state: i.state, by: i.user?.login, at: i.created_at, labels: (i.labels ?? []).map((l: any) => l?.name ?? l), comments: i.comments, ...(i.pull_request ? { is_pull_request: true } : {}), link: i.html_url })
const said = (c: Obj) => ({ id: c.id, by: c.user?.login, at: c.created_at ?? c.submitted_at, text: cut(c.body, 8000), ...(c.path ? { file: c.path, line: c.line ?? c.original_line } : {}), ...(c.state ? { says: String(c.state).toLowerCase() } : {}) })
const branchOf = (v: unknown) => String(v).trim().replace(/^refs\/heads\//, '')
const at2 = (p: Project, rest: string) => `/repos/${p.name}${rest}`
const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`

/** What a pull request would bring, and whether there is anything. */
async function compared(p: Project, into: string, branch: string, at: At): Promise<Obj> {
  return api(at.values, at.signal, at2(p, `/compare/${encodeURIComponent(into)}...${encodeURIComponent(branch)}?per_page=100`))
}
function owned(p: Project, branch: string, at: At): void {
  if (!at.mine?.(p.id, branch)) throw new Refused(403, `${JSON.stringify(branch.slice(0, 100))} is not a branch that you pushed. Push your work to a branch of your own first, with git`)
}
async function ownPull(a: Obj, at: At): Promise<{ p: Project; x: Obj }> {
  const p = await projectFor(a, at), x = await api(at.values, at.signal, at2(p, `/pulls/${a.number}`))
  if (x.head?.repo?.id !== p.id) throw new Refused(403, 'this pull request is not from a branch of yours')
  owned(p, String(x.head.ref), at)
  return { p, x }
}
const titled = async (a: Obj, at: At): Promise<Line[]> => { const p = await projectFor(a, at), i = await api(at.values, at.signal, at2(p, `/issues/${a.number}`)); return [{ name: i.pull_request ? 'Pull request' : 'Issue', value: `${a.number}: ${i.title}` }] }

export const GITHUB_TOOLS: Tool[] = [
  { name: 'my_projects', about: 'The projects you may work on, with what you may do in each. Get one with git: git clone https://github.com/<owner>/<project>', looks: true, input: {}, needs: [],
    async run(_a, at) { const l = await projectsOf(at.values, at.signal); return answerOf({ projects: l.map((p) => ({ name: p.name, seen_by: p.private ? 'only who was let in' : 'everybody', main_branch: p.main, you: SAYS[settingOf(at.projects, p)] })) }) } },
  { name: 'find_issues', about: 'Issues or pull requests of a project, the newest first.', looks: true, needs: ['project'],
    input: { project: PROJECT, words: { type: 'string', description: 'only those with these words', maxLength: 200 }, state: { type: 'string', description: 'open, closed or all; open unless you say otherwise' }, pull_requests: { type: 'boolean', description: 'pull requests instead of issues' }, label: { type: 'string', description: 'only those with this label', maxLength: 100 }, page: { type: 'integer', description: 'from 1', minimum: 1, maximum: 30 } },
    async run(a, at) {
      const p = await projectFor(a, at), state = a.state ?? 'open'
      if (!['open', 'closed', 'all'].includes(state as string)) throw new Refused(400, 'state must be open, closed or all')
      // no word of it may turn the search to another project
      const words = String(a.words ?? '').replace(/[":]/g, ' '), label = String(a.label ?? '').replace(/"/g, '')
      const q = [words, `repo:${p.name}`, a.pull_requests ? 'is:pr' : 'is:issue', ...(state === 'all' ? [] : [`state:${state}`]), ...(label ? [`label:"${label}"`] : [])].filter(Boolean).join(' ')
      const r = await api(at.values, at.signal, `/search/issues?${new URLSearchParams({ q, sort: 'created', order: 'desc', per_page: String(PAGE), page: String(a.page ?? 1) })}`)
      return answerOf({ all: r.total_count, found: (r.items ?? []).map(issue) })
    } },
  { name: 'read_issue', about: 'An issue whole, with what was said below it.', looks: true, needs: ['project', 'number'], input: { project: PROJECT, number: NUMBER },
    async run(a, at) {
      const p = await projectFor(a, at), [i, c] = await Promise.all([api(at.values, at.signal, at2(p, `/issues/${a.number}`)), api(at.values, at.signal, at2(p, `/issues/${a.number}/comments?per_page=100`))])
      return answerOf({ ...issue(i), text: cut(i.body), said: c.map(said) })
    } },
  { name: 'read_pull_request', about: 'A pull request: what it says, whether its checks passed, and what reviewers want changed. For the changes themselves use git, or read with form diff.', looks: true, needs: ['project', 'number'], input: { project: PROJECT, number: NUMBER },
    async run(a, at) {
      const p = await projectFor(a, at), get = (rest: string) => api(at.values, at.signal, at2(p, rest)), x = await get(`/pulls/${a.number}`), sha = x.head?.sha
      const [reviews, lines, words, checks, status] = await Promise.all([get(`/pulls/${a.number}/reviews?per_page=100`), get(`/pulls/${a.number}/comments?per_page=100`), get(`/issues/${a.number}/comments?per_page=100`), get(`/commits/${sha}/check-runs?per_page=100`).catch(() => null), get(`/commits/${sha}/status`).catch(() => null)])
      return answerOf({ number: x.number, title: x.title, state: x.merged ? 'merged' : x.draft ? 'draft' : x.state, by: x.user?.login, from: x.head?.ref, into: x.base?.ref, can_be_merged: x.mergeable, commits: x.commits, files: x.changed_files, added: x.additions, removed: x.deletions, link: x.html_url, text: cut(x.body),
        checks: [...(checks?.check_runs ?? []).map((c: Obj) => ({ name: c.name, state: c.conclusion ?? c.status, link: c.html_url })), ...(status?.statuses ?? []).map((c: Obj) => ({ name: c.context, state: c.state, link: c.target_url }))], ...(checks ? {} : { note: 'the checks could not be read' }),
        reviews: reviews.map(said), on_lines: lines.map((c: Obj) => ({ ...said(c), ...(c.in_reply_to_id ? { answers: c.in_reply_to_id } : {}) })), said: words.map(said) })
    } },
  { name: 'read', about: 'Read anything else of a project over the GitHub REST API, such as /commits/main, /actions/runs or /contents/README.md. It only reads.', looks: true, needs: ['project', 'path'],
    input: { project: PROJECT, path: { type: 'string', description: 'what follows /repos/{owner}/{project}, beginning with /, with anything after a ?', maxLength: 1000 }, form: { type: 'string', description: 'json, or raw for what is in a file, or diff for a pull request or a commit; json unless you say otherwise' } },
    async run(a, at) {
      const p = await projectFor(a, at), path = String(a.path), form = String(a.form ?? 'json')
      const top = `/repos/${p.name}`, u = URL.parse(`https://x${top}${path}`)
      if (!/^\/[^\\#]*$/.test(path) || !u || !u.pathname.startsWith(`${top}/`) || /%(2e|2f|5c)/i.test(u.pathname)) throw new Refused(400, 'path must begin with / and stay inside the project')
      if (!['json', 'raw', 'diff'].includes(form)) throw new Refused(400, 'form must be json, raw or diff')
      return rawOf(at.values, at.signal, u.pathname + u.search, form === 'json' ? 'application/vnd.github+json' : `application/vnd.github.${form}`, 4 * MB)
    } },
  { name: 'open_pull_request', about: 'Asks for work of yours to be taken into a project. Push it to a branch of your own with git first. Only your person merges it.', looks: false, does: 'sends', wants: 'open a pull request', needs: ['project', 'branch', 'title', 'description'],
    input: { project: PROJECT, branch: { type: 'string', description: 'your branch, as you pushed it', maxLength: 200 }, title: { type: 'string', description: 'what it does, in one line', maxLength: 250 }, description: { type: 'string', description: 'what you changed and why, and how you tried it', maxLength: TEXT }, into: { type: 'string', description: 'the branch it should go into; the main one unless you say otherwise', maxLength: 200 }, draft: { type: 'boolean', description: 'true while it is not finished' } },
    may: inProject,
    async shows(a, at) {
      const p = await projectFor(a, at), branch = branchOf(a.branch), into = branchOf(a.into ?? p.main)
      owned(p, branch, at)
      const c = await compared(p, into, branch, at), files = (c.files ?? []) as Obj[], sum = (k: string) => files.reduce((n, f) => n + Number(f[k] ?? 0), 0)
      if (!c.ahead_by) throw new Refused(409, `${branch} has nothing that ${into} does not have yet. Push your work first`)
      return { project: seen(p), branch: null, into: null, draft: a.draft ? 'yes, not finished yet' : null, title: String(a.title), From: `${branch}, into ${into}`, Changes: `${count(c.ahead_by, 'commit')}, ${files.length >= 300 ? '300 files or more' : count(files.length, 'file')}, ${count(sum('additions'), 'line')} added and ${sum('deletions')} removed`, 'See the changes': `${p.link}/compare/${into}...${branch}` }
    },
    async run(a, at) {
      const p = await projectFor(a, at), branch = branchOf(a.branch), into = branchOf(a.into ?? p.main)
      owned(p, branch, at)
      const x = await api(at.values, at.signal, at2(p, '/pulls'), { title: a.title, body: a.description, head: branch, base: into, draft: a.draft === true })
      return { ...answerOf({ number: x.number, link: x.html_url }), say: `Pull request ${x.number}: ${x.html_url}` }
    } },
  { name: 'change_pull_request', about: 'Changes the title or the description of a pull request of yours, or closes it. New commits you push with git are in it by themselves.', looks: false, does: 'changes', wants: 'change a pull request', needs: ['project', 'number'],
    input: { project: PROJECT, number: NUMBER, title: { type: 'string', description: 'the new title', maxLength: 250 }, description: { type: 'string', description: 'the new description', maxLength: TEXT }, close: { type: 'boolean', description: 'true to close it without merging' } },
    may: inProject,
    async shows(a, at) { const { p, x } = await ownPull(a, at); return { project: seen(p), number: [{ name: 'Pull request', value: `${x.number}: ${x.title}` }], close: a.close ? 'yes' : null } },
    async run(a, at) {
      const { p } = await ownPull(a, at), set = { ...(a.title === undefined ? {} : { title: a.title }), ...(a.description === undefined ? {} : { body: a.description }), ...(a.close === true ? { state: 'closed' } : {}) }
      if (!Object.keys(set).length) throw new Refused(400, 'give a title, a description or close')
      const x = await api(at.values, at.signal, at2(p, `/pulls/${a.number}`), set, 'PATCH')
      return answerOf({ number: x.number, state: x.state, link: x.html_url })
    } },
  { name: 'open_issue', about: 'Writes a new issue in a project.', looks: false, does: 'sends', wants: 'open an issue', needs: ['project', 'title', 'text'],
    input: { project: PROJECT, title: { type: 'string', description: 'its title', maxLength: 250 }, text: { type: 'string', description: 'what it says', maxLength: TEXT } },
    may: inProject,
    async shows(a, at) { return { project: seen(await projectFor(a, at)) } },
    async run(a, at) { const p = await projectFor(a, at), x = await api(at.values, at.signal, at2(p, '/issues'), { title: a.title, body: a.text }); return { ...answerOf({ number: x.number, link: x.html_url }), say: `Issue ${x.number}: ${x.html_url}` } } },
  { name: 'comment', about: 'Says something below an issue or a pull request, or answers a remark on a line of a pull request.', looks: false, does: 'sends', wants: 'write a comment', needs: ['project', 'number', 'text'],
    input: { project: PROJECT, number: NUMBER, text: { type: 'string', description: 'what you say', maxLength: TEXT }, answers: { type: 'integer', description: 'the id of a remark in on_lines of read_pull_request, to answer right there', minimum: 1 } },
    may: inProject,
    async shows(a, at) { return { project: seen(await projectFor(a, at)), number: await titled(a, at), answers: a.answers ? 'a remark on one of its lines' : null } },
    async run(a, at) {
      const p = await projectFor(a, at), x = await api(at.values, at.signal, at2(p, a.answers ? `/pulls/${a.number}/comments/${a.answers}/replies` : `/issues/${a.number}/comments`), { body: a.text })
      return { ...answerOf({ id: x.id, link: x.html_url }), say: `Said: ${x.html_url}` }
    } },
]
export const githubPlace = (v: Values): string => `github.com, as ${v.owner}`
export async function tryGithub(at: At): Promise<string> {
  const n = (await projectsOf(at.values, at.signal)).length
  if (!n) throw new Refused(409, NOT_CHOSEN)
  return `It works, with ${count(n, 'project')}.`
}
