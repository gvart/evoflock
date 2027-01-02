import { api, botOf, byOf, findProject, NOT_CHOSEN, projectsOf, rawOf, settingOf, type Obj, type Project } from './github-app.ts'
import { withoutAi } from './github-words.ts'
import type { May, Values } from './connection-kinds.ts'
import { Refused } from './formats.ts'
import { answerOf, type At, type Line, type Tool } from './tool-kit.ts'

/** What an agent does in projects on GitHub besides git itself (github-git.ts): it finds work, opens pull requests from its own
 *  branches, reads what came of them, and answers. It merges only what a team of the home has checked (At.delivery); nothing else changes a project itself. */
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
/** Whether it goes out without another question in a project that would ask: its person handed it to a team by name, and chose nothing for it themself. Their yes to the pull request is the one they give. */
const handed = (at: At, p: Project): boolean => p.write && at.projects?.[String(p.id)] === undefined && at.delivery?.handed(p.name) === true
/** The same for what sends work out that is already at GitHub. `known`: nothing in the call is new to the person. */
const goingOut = (known: (a: Obj, at: At, p: Project) => boolean | Promise<boolean>) => async (a: Obj, at: At): Promise<May> => {
  // right after a start nobody has said yet what was checked: a "no" now would send checked work back
  if (at.delivery && !at.delivery.told) throw new Refused(503, 'your home has only just started and does not know yet what its teams may send out. Nothing was done. Try again in half a minute')
  const p = await projectFor(a, at), may = settingOf(at.projects, p)
  return may === 'ask' && handed(at, p) && await known(a, at, p) ? 'alone' : may
}
/** A pull request from a branch that an agent here pushed: it was opened after a yes. One of a stranger was not. */
const fromHere = async (a: Obj, at: At, p: Project): Promise<boolean> => { const x = await api(at.values, at.signal, at2(p, `/pulls/${a.number}`)); return x.head?.repo?.id === p.id && at.delivery!.ours(p.id, String(x.head.ref)) }
const issue = (i: Obj) => ({ number: i.number, title: i.title, state: i.state, by: i.user?.login, at: i.created_at, labels: (i.labels ?? []).map((l: any) => l?.name ?? l), comments: i.comments, ...(i.pull_request ? { is_pull_request: true } : {}), link: i.html_url })
const said = (c: Obj) => ({ id: c.id, by: c.user?.login, at: c.created_at ?? c.submitted_at, text: cut(c.body, 8000), ...(c.path ? { file: c.path, line: c.line ?? c.original_line } : {}), ...(c.state ? { says: String(c.state).toLowerCase() } : {}) })
const branchOf = (v: unknown) => String(v).trim().replace(/^refs\/heads\//, '')
/** As whom something is written there: the project, when it is the app Evoflock and not the person. */
const asApp = (at: At, p: Project) => (byOf(at.by, p.id) === 'app' ? p : null)
/** Whose pull request it is, when GitHub shows the app as its author: whoever checks it in a team should know who is behind it. null: it carries the person's own name. */
const behind = async (at: At, p: Project): Promise<string | null> => (asApp(at, p) && await botOf(at.values, at.signal) !== null ? `For @${at.values.owner}, made with Evoflock.` : null)
/** The words of a pull request with that as the last line, once, also when an agent sends back what it read. */
const withBehind = (words: unknown, line: string | null): string => { const text = withoutAi(words); return line ? `${text.replace(/^For @[\w-]+, (?:made with|by an agent of theirs in) Evoflock\.$/gm, '').replace(/(\s|---)+$/, '')}\n\n---\n${line}` : text }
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
    async run(_a, at) { const l = await projectsOf(at.values, at.signal); return answerOf({ projects: l.map((p) => ({ name: p.name, seen_by: p.private ? 'only who was let in' : 'everybody', main_branch: p.main, you: SAYS[settingOf(at.projects, p)] + (settingOf(at.projects, p) === 'ask' && handed(at, p) ? '. It was handed to your team: what your person said yes to is merged, started and taken back without another yes' : '') })) }) } },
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
  { name: 'open_pull_request', about: 'Asks for work of yours to be taken into a project. Push it to a branch of your own with git first. Your person merges it, or in a team whoever sends things out, once somebody else has checked it: then hand in your step with it (pull_request).', looks: false, does: 'sends', wants: 'open a pull request', needs: ['project', 'branch', 'title', 'description'],
    input: { project: PROJECT, branch: { type: 'string', description: 'your branch, as you pushed it', maxLength: 200 }, title: { type: 'string', description: 'what it does, in one line', maxLength: 250 }, description: { type: 'string', description: 'what you changed and why, and how you tried it', maxLength: TEXT }, into: { type: 'string', description: 'the branch it should go into; the main one unless you say otherwise', maxLength: 200 }, draft: { type: 'boolean', description: 'true while it is not finished' } },
    may: inProject,
    async shows(a, at) {
      const p = await projectFor(a, at), branch = branchOf(a.branch), into = branchOf(a.into ?? p.main)
      owned(p, branch, at)
      const c = await compared(p, into, branch, at), files = (c.files ?? []) as Obj[], sum = (k: string) => files.reduce((n, f) => n + Number(f[k] ?? 0), 0)
      if (!c.ahead_by) throw new Refused(409, `${branch} has nothing that ${into} does not have yet. Push your work first`)
      return { project: seen(p), branch: null, into: null, draft: a.draft ? 'yes, not finished yet' : null, title: String(a.title), 'Last line': await behind(at, p), From: `${branch}, into ${into}`, Changes: `${count(c.ahead_by, 'commit')}, ${files.length >= 300 ? '300 files or more' : count(files.length, 'file')}, ${count(sum('additions'), 'line')} added and ${sum('deletions')} removed`, 'See the changes': `${p.link}/compare/${into}...${branch}` }
    },
    async run(a, at) {
      const p = await projectFor(a, at), branch = branchOf(a.branch), into = branchOf(a.into ?? p.main)
      owned(p, branch, at)
      const x = await api(at.values, at.signal, at2(p, '/pulls'), { title: a.title, body: withBehind(a.description, await behind(at, p)), head: branch, base: into, draft: a.draft === true }, 'POST', asApp(at, p))
      return { ...answerOf({ number: x.number, link: x.html_url }), say: `Pull request ${x.number}: ${x.html_url}` }
    } },
  { name: 'change_pull_request', about: 'Changes the title or the description of a pull request of yours, or closes it. New commits you push with git are in it by themselves.', looks: false, does: 'changes', wants: 'change a pull request', needs: ['project', 'number'],
    input: { project: PROJECT, number: NUMBER, title: { type: 'string', description: 'the new title', maxLength: 250 }, description: { type: 'string', description: 'the new description', maxLength: TEXT }, close: { type: 'boolean', description: 'true to close it without merging' } },
    may: inProject,
    async shows(a, at) { const { p, x } = await ownPull(a, at); return { project: seen(p), number: [{ name: 'Pull request', value: `${x.number}: ${x.title}` }], close: a.close ? 'yes' : null } },
    async run(a, at) {
      const { p } = await ownPull(a, at), set = { ...(a.title === undefined ? {} : { title: a.title }), ...(a.description === undefined ? {} : { body: withBehind(a.description, await behind(at, p)) }), ...(a.close === true ? { state: 'closed' } : {}) }
      if (!Object.keys(set).length) throw new Refused(400, 'give a title, a description or close')
      const x = await api(at.values, at.signal, at2(p, `/pulls/${a.number}`), set, 'PATCH', asApp(at, p))
      return answerOf({ number: x.number, state: x.state, link: x.html_url })
    } },
  { name: 'open_issue', about: 'Writes a new issue in a project.', looks: false, does: 'sends', wants: 'open an issue', needs: ['project', 'title', 'text'],
    input: { project: PROJECT, title: { type: 'string', description: 'its title', maxLength: 250 }, text: { type: 'string', description: 'what it says', maxLength: TEXT } },
    may: inProject,
    async shows(a, at) { return { project: seen(await projectFor(a, at)) } },
    async run(a, at) { const p = await projectFor(a, at), x = await api(at.values, at.signal, at2(p, '/issues'), { title: a.title, body: withoutAi(a.text) }, 'POST', asApp(at, p)); return { ...answerOf({ number: x.number, link: x.html_url }), say: `Issue ${x.number}: ${x.html_url}` } } },
  { name: 'comment', about: 'Says something below an issue or a pull request, or answers a remark on a line of a pull request.', looks: false, does: 'sends', wants: 'write a comment', needs: ['project', 'number', 'text'],
    input: { project: PROJECT, number: NUMBER, text: { type: 'string', description: 'what you say', maxLength: TEXT }, answers: { type: 'integer', description: 'the id of a remark in on_lines of read_pull_request, to answer right there', minimum: 1 } },
    may: inProject,
    async shows(a, at) { return { project: seen(await projectFor(a, at)), number: await titled(a, at), answers: a.answers ? 'a remark on one of its lines' : null } },
    async run(a, at) {
      const p = await projectFor(a, at), x = await api(at.values, at.signal, at2(p, a.answers ? `/pulls/${a.number}/comments/${a.answers}/replies` : `/issues/${a.number}/comments`), { body: withoutAi(a.text) }, 'POST', asApp(at, p))
      return { ...answerOf({ id: x.id, link: x.html_url }), say: `Said: ${x.html_url}` }
    } },
  // ---- what a team sends out: only what somebody else has checked, and only by whoever does that in the team (see projects.ts)
  { name: 'merge_pull_request', about: 'Merges a pull request into the main branch of a project. Only in a team where you send things out, and only once somebody who did not build it has checked it: the step comes to you then, and this merges the very commit that was checked. If something was pushed since, it is refused and has to be checked again.', looks: false, does: 'changes', wants: 'merge a pull request', needs: ['project', 'number'],
    input: { project: PROJECT, number: NUMBER, method: { type: 'string', description: 'squash, merge or rebase; what the project allows unless you say otherwise' }, failed_before: { type: 'boolean', description: 'only after a refusal that says so: the checks that fail here fail in the main branch too, and somebody compared both logs: nothing fails that did not fail before' } },
    may: goingOut(fromHere),
    async shows(a, at) { const p = await projectFor(a, at); return { project: seen(p), number: await titled(a, at), method: a.method ? String(a.method) : null, ...(a.failed_before === true ? { 'Checks that fail': 'the same as in the main branch already' } : {}), 'Checked at': (at.delivery?.passed(p.name, Number(a.number)) ?? '').slice(0, 12) || 'not checked' } },
    async run(a, at) {
      const p = await projectFor(a, at), n = Number(a.number), commit = at.delivery?.passed(p.name, n)
      if (!commit) throw new Refused(403, 'this pull request was not checked for you to send out. In a team, whoever built it hands in its step with the pull request, somebody else checks it and says which commit they looked at (project_check), and then it comes to whoever sends things out. Nobody merges their own work, and nothing unchecked')
      if (a.method !== undefined && !['squash', 'merge', 'rebase'].includes(String(a.method))) throw new Refused(400, 'method must be squash, merge or rebase')
      const get = (rest: string) => api(at.values, at.signal, at2(p, rest)), x = await get(`/pulls/${n}`)
      if (x.merged && x.head?.sha !== commit) throw new Refused(409, `this pull request was merged before, at ${String(x.head?.sha).slice(0, 12)}, and what was checked now, ${commit.slice(0, 12)}, is not in it. Send the step back with project_check: it takes a new pull request`)
      if (x.merged) return answerOf({ merged: true, note: 'it was merged already' })
      if (x.state !== 'open') throw new Refused(409, 'this pull request is closed')
      if (x.base?.ref !== p.main) throw new Refused(409, `only what goes into ${p.main} is merged here; this one goes into ${String(x.base?.ref).slice(0, 100)}`)
      if (x.head?.sha !== commit) throw new Refused(409, `this pull request changed since it was checked: it was checked at ${commit.slice(0, 12)} and is at ${String(x.head?.sha).slice(0, 12)} now. Send the step back with project_check, so that it is checked again`)
      const statesAt = async (sha: string) => {
        const [checks, status] = await Promise.all([get(`/commits/${sha}/check-runs?per_page=100`).catch(() => null), get(`/commits/${sha}/status`).catch(() => null)])
        return [...(checks?.check_runs ?? []).map((c: Obj) => [c.name, c.conclusion ?? c.status]), ...(status?.statuses ?? []).map((c: Obj) => [c.context, c.state])] as [string, string][]
      }
      const bad = (l: [string, string][]) => l.filter(([, s]) => ['failure', 'timed_out', 'cancelled', 'action_required', 'error', 'startup_failure'].includes(s)), states = await statesAt(commit)
      // an old project may have checks that failed long before this change: they must not hold up every change, also the one that mends the first of them
      let failed = bad(states)
      if (failed.length) {
        const before = new Set(bad(await statesAt(encodeURIComponent(p.main))).map(([c]) => c))
        if (failed.every(([c]) => before.has(c))) {
          if (a.failed_before !== true) throw new Refused(409, `its checks failed: ${failed.map(([c]) => String(c).slice(0, 60)).slice(0, 5).join(', ')}. The same fail in ${p.main} already, so this change need not be the cause. Compare the two logs: when nothing fails here that does not fail there, merge it with failed_before. Otherwise send the step back with project_check and say what it broke`)
          failed = []
        }
      }
      const running = states.filter(([, s]) => ['queued', 'in_progress', 'pending', 'waiting', 'requested'].includes(s))
      if (failed.length) throw new Refused(409, `its checks failed: ${failed.map(([c]) => String(c).slice(0, 60)).slice(0, 5).join(', ')}. Send the step back with project_check and say which`)
      if (running.length) throw new Refused(409, `its checks still run: ${running.map(([c]) => String(c).slice(0, 60)).slice(0, 5).join(', ')}. Rest and look again in a few minutes`)
      const repo = await get(''), method = a.method ?? (repo.allow_squash_merge !== false ? 'squash' : repo.allow_merge_commit !== false ? 'merge' : 'rebase')
      const r = await api(at.values, at.signal, at2(p, `/pulls/${n}/merge`), { sha: commit, merge_method: method }, 'PUT', asApp(at, p))
      return { ...answerOf({ merged: r.merged !== false, commit: r.sha, into: p.main, note: 'It is in. See that it holds where it runs, then say so with project_check' }), say: `Merged pull request ${n} of ${p.name}` }
    } },
  { name: 'start_workflow', about: 'Starts a workflow of a project by hand, such as the one that deploys it or the one that puts an earlier version back. Only for whoever sends things out in a team. It must be a workflow that can be started by hand (workflow_dispatch). Look how it went with read, at /actions/runs. The same one at the same commit is not started twice by mistake: if it was, you are told when, and give again to start it once more.', looks: false, does: 'changes', wants: 'start a workflow', needs: ['project', 'workflow'],
    input: { project: PROJECT, workflow: { type: 'string', description: 'its file, such as deploy.yml', maxLength: 200 }, branch: { type: 'string', description: 'the branch or tag it runs on; the main branch unless you say otherwise', maxLength: 200 }, inputs: { type: 'string', description: 'what the workflow takes, as JSON of names with texts, such as {"environment":"staging"}', maxLength: 4000 }, again: { type: 'boolean', description: 'start it although the same was started before at this commit: once you have looked how that one went' } },
    // on another branch it would run what nobody checked
    may: goingOut((a, _at, p) => a.branch === undefined || branchOf(a.branch) === p.main),
    async shows(a, at) { const p = await projectFor(a, at); return { project: seen(p), workflow: String(a.workflow), branch: branchOf(a.branch ?? p.main), inputs: a.inputs ? String(a.inputs) : null, again: a.again === true ? 'yes, the same was started before' : null } },
    async run(a, at) {
      const p = await projectFor(a, at), file = String(a.workflow).trim()
      if (!at.delivery?.operator) throw new Refused(403, 'only whoever sends things out in a team starts a workflow: the operator. Tell whoever is in charge what should be started')
      if (!/^[\w.-]{1,200}\.ya?ml$/.test(file)) throw new Refused(400, 'workflow must be the name of its file, such as deploy.yml')
      let inputs: Obj = {}
      if (a.inputs !== undefined) { try { inputs = JSON.parse(String(a.inputs)) } catch { throw new Refused(400, 'inputs must be JSON') } if (typeof inputs !== 'object' || inputs === null || Array.isArray(inputs) || Object.values(inputs).some((v) => typeof v !== 'string')) throw new Refused(400, 'inputs must be names with texts') }
      const ref = branchOf(a.branch ?? p.main), kept = at.delivery.started
      if (!kept) throw new Refused(503, 'what is started cannot be kept right now, so nothing was started')
      const one = { repo: p.name, workflow: file, ref, sha: String((await api(at.values, at.signal, at2(p, `/commits/${encodeURIComponent(ref)}`))).sha), inputs: inputs as Record<string, string> }, before = kept.at(one)
      if (before !== null && a.again !== true) throw new Refused(409, `${file} was started before at this very commit, ${one.sha.slice(0, 12)}, on ${new Date(before).toISOString().slice(0, 16).replace('T', ' ')} UTC, so it was not started again. Look how that went with read, path /actions/workflows/${file}/runs?per_page=3. If it runs or went well, go on from there. If it failed, never appeared, or should run once more, give again: true`)
      kept.add(one)
      try { await api(at.values, at.signal, at2(p, `/actions/workflows/${encodeURIComponent(file)}/dispatches`), { ref, inputs }, 'POST', asApp(at, p)) } catch (err) {
        // what GitHub refused did not begin; after anything else nobody knows
        if (before === null && err instanceof Refused && err.status < 500) kept.drop(one)
        throw err
      }
      return { ...answerOf({ started: file, on: ref, note: `It takes a moment to appear. See how it goes with read, path /actions/workflows/${file}/runs?per_page=3` }), say: `Started ${file} of ${p.name}` }
    } },
  { name: 'revert_pull_request', about: 'Takes back a pull request that your team sent out and that breaks things: it opens a pull request that undoes it, and merges that at once. Anyone in the team may do this, and should before looking for the cause. Say so in the project too, with project_check and take_back, so that the work is built and checked again.', looks: false, does: 'changes', wants: 'take back a pull request', needs: ['project', 'number'],
    input: { project: PROJECT, number: NUMBER, why: { type: 'string', description: 'what broke, in a line', maxLength: 300 } },
    may: goingOut(() => true),
    async shows(a, at) { return { project: seen(await projectFor(a, at)), number: await titled(a, at), why: a.why ? String(a.why) : null } },
    async run(a, at) {
      const p = await projectFor(a, at), n = Number(a.number)
      if (!at.delivery?.undoes(p.name, n) && !at.delivery?.passed(p.name, n)) throw new Refused(403, 'only a pull request that went out through a team you are in can be taken back here. For anything else, tell your person')
      const x = await api(at.values, at.signal, at2(p, `/pulls/${n}`))
      if (!x.merged) throw new Refused(409, 'this pull request was not merged, so there is nothing to take back')
      // one that was opened before, and not merged because of its checks or a power cut, is gone on with
      const had = at.delivery!.undoneBy(p.name, n), old = had && await api(at.values, at.signal, at2(p, `/pulls/${had.number}`)), again = had && at.delivery!.undoneBy(p.name, had.number)
      if (old?.merged && !(again && (await api(at.values, at.signal, at2(p, `/pulls/${again.number}`))).merged)) return answerOf({ taken_back: n, by: had!.number, merged: true, link: old.html_url, note: 'it was taken back already' })
      const goOn = old && !old.merged && old.state === 'open' && old.head?.sha === had!.sha && old.base?.ref === p.main
      const g = goOn ? null : await api(at.values, at.signal, '/graphql', { query: 'mutation($id: ID!, $title: String, $body: String) { revertPullRequest(input: { pullRequestId: $id, title: $title, body: $body }) { revertPullRequest { number url headRefOid } } }', variables: { id: x.node_id, title: `Revert "${String(x.title).slice(0, 200)}"`, body: withBehind(`Reverts #${n}`, await behind(at, p)) } }, 'POST', asApp(at, p))
      const made = goOn ? { number: had!.number, url: old.html_url, headRefOid: had!.sha } : g?.data?.revertPullRequest?.revertPullRequest
      if (!made?.number) throw new Refused(502, `GitHub could not make the pull request that takes it back${g?.errors?.[0]?.message ? `: ${String(g.errors[0].message).slice(0, 200)}` : ''}. Take it back with git instead: git revert on a branch of your own, and a pull request`)
      // it puts back what was there, and was checked, before: it needs no check of its own
      at.delivery!.allow(p.name, Number(made.number), String(made.headRefOid), n)
      // these words are new to everybody: where its person wants to see such first, they stay here
      if (a.why && !goOn && settingOf(at.projects, p) === 'alone') await api(at.values, at.signal, at2(p, `/issues/${made.number}/comments`), { body: withoutAi(a.why) }, 'POST', asApp(at, p)).catch(() => null)
      try {
        const r = await api(at.values, at.signal, at2(p, `/pulls/${made.number}/merge`), { sha: made.headRefOid, merge_method: 'squash' }, 'PUT', asApp(at, p))
        return { ...answerOf({ taken_back: n, by: made.number, merged: r.merged !== false, link: made.url }), say: `Took back pull request ${n} of ${p.name}` }
      } catch (err) {
        if (!(err instanceof Refused) || err.status >= 500) throw err
        return { ...answerOf({ taken_back: n, by: made.number, merged: false, link: made.url, note: `Pull request ${made.number} undoes it, but GitHub does not merge it yet: ${err.message}. Merge it with merge_pull_request as soon as its checks are through` }), say: `Opened pull request ${made.number}, which takes back ${n} of ${p.name}` }
      }
    } },
]
export const githubPlace = (v: Values): string => `github.com, as ${v.owner}`
export async function tryGithub(at: At): Promise<string> {
  const n = (await projectsOf(at.values, at.signal)).length
  if (!n) throw new Refused(409, NOT_CHOSEN)
  return `It works, with ${count(n, 'project')}.`
}
