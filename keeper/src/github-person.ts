import { api, findProject, type Obj, type Project } from './github-app.ts'
import { Refused } from './formats.ts'
import { checkState } from './extension-read.ts'
import { answerOf, type At, type Tool } from './tool-kit.ts'

/** What the buttons of a GitHub card do when the person presses them: merge, try a build again, take back what was merged. It is
 *  done in the person's own name, with their sign-in. These are not tools of an agent: they are not in GITHUB_TOOLS, so no agent
 *  sees them, and what an agent may merge stays as tool-github.ts says it. Only a press of the signed-in person may lead here.
 *  A merge names the commit that the card showed: what was pushed since is never merged unseen. */
const PROJECT = { type: 'string', description: 'the project, like owner/project', maxLength: 200 } as const
const NUMBER = { type: 'integer', description: 'its number, such as 12', minimum: 1 } as const
const names = (l: Obj[]) => l.map((c) => String(c.name).slice(0, 60)).slice(0, 5).join(', ')

async function projectOf(a: Obj, at: At): Promise<Project> {
  const p = await findProject(at.values, at.signal, String(a.project))
  if (!p) throw new Refused(404, 'this project is not one of those you chose for this connection')
  if (!p.write) throw new Refused(403, `you may only read ${p.name} at GitHub`)
  return p
}
const ask = (at: At, p: Project, rest: string, body?: Obj, method?: string): Promise<any> => api(at.values, at.signal, `/repos/${p.name}${rest}`, body, method)

/** Refuses while a check of this commit failed or still runs, and when nobody can tell. */
async function checked(at: At, p: Project, commit: string): Promise<void> {
  const unread = () => { throw new Refused(409, 'its checks could not be read, so nothing was merged. Look at GitHub') }
  const [runs, status] = await Promise.all([ask(at, p, `/commits/${commit}/check-runs?per_page=100`).catch(unread), ask(at, p, `/commits/${commit}/status`).catch(unread)])
  if (Number(runs.total_count ?? 0) > 100) throw new Refused(409, 'it has more than 100 checks. Merge it at GitHub')
  const all: Obj[] = [...(runs.check_runs ?? []), ...(status.statuses ?? []).map((s: Obj) => ({ name: s.context, state: s.state }))]
  const failed = all.filter((c) => checkState(c) === 'failed'), running = all.filter((c) => checkState(c) === 'running')
  if (failed.length) throw new Refused(409, `a check failed: ${names(failed)}`)
  if (running.length) throw new Refused(409, `its checks still run: ${names(running)}`)
}

export const GITHUB_PERSON: Tool[] = [
  { name: 'merge', about: 'Merges a pull request, at the commit that the card shows.', looks: false, does: 'changes', wants: 'merge a pull request', needs: ['project', 'number', 'commit'],
    input: { project: PROJECT, number: NUMBER, commit: { type: 'string', description: 'the whole commit that the card shows', maxLength: 64 } },
    async run(a, at) {
      const p = await projectOf(a, at), n = Number(a.number), commit = String(a.commit)
      if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(commit)) throw new Refused(400, 'the whole commit is needed')
      const x = await ask(at, p, `/pulls/${n}`)
      if (x.merged) return answerOf({ merged: true, note: 'it was merged already' })
      if (x.state !== 'open') throw new Refused(409, 'this pull request is closed')
      if (x.draft) throw new Refused(409, 'this pull request is still a draft')
      if (x.head?.sha !== commit) throw new Refused(409, 'something was pushed since you looked. Look at it again, then merge')
      await checked(at, p, commit)
      const repo = await ask(at, p, ''), method = repo.allow_squash_merge !== false ? 'squash' : repo.allow_merge_commit !== false ? 'merge' : 'rebase'
      const r = await ask(at, p, `/pulls/${n}/merge`, { sha: commit, merge_method: method }, 'PUT')
      return { ...answerOf({ merged: r.merged !== false, commit: r.sha, into: x.base?.ref }), say: `Merged pull request ${n} of ${p.name}` }
    } },
  { name: 'try_again', about: 'Runs the failed jobs of a build once more.', looks: false, does: 'changes', wants: 'run a build again', needs: ['project', 'run'],
    input: { project: PROJECT, run: { type: 'integer', description: 'the number of the build, from its address', minimum: 1 } },
    async run(a, at) {
      const p = await projectOf(a, at), n = Number(a.run), x = await ask(at, p, `/actions/runs/${n}`), state = checkState(x)
      if (state !== 'failed') throw new Refused(409, state === 'running' ? 'this build still runs' : 'this build did not fail')
      await ask(at, p, `/actions/runs/${n}/rerun-failed-jobs`, {}, 'POST')
      return { ...answerOf({ started: true, run: n }), say: `Started the failed jobs of “${String(x.name).slice(0, 100)}” again` }
    } },
  { name: 'take_back', about: 'Opens a pull request that undoes a merged one. It is merged like any other, once its checks passed.', looks: false, does: 'changes', wants: 'take back a pull request', needs: ['project', 'number'],
    input: { project: PROJECT, number: NUMBER },
    async run(a, at) {
      const p = await projectOf(a, at), n = Number(a.number), x = await ask(at, p, `/pulls/${n}`)
      if (!x.merged) throw new Refused(409, 'this pull request was not merged, so there is nothing to take back')
      const g = await api(at.values, at.signal, '/graphql', { query: 'mutation($id: ID!, $title: String) { revertPullRequest(input: { pullRequestId: $id, title: $title }) { revertPullRequest { number url } } }', variables: { id: x.node_id, title: `Revert "${String(x.title).slice(0, 200)}"` } }, 'POST')
      const made = g?.data?.revertPullRequest?.revertPullRequest
      if (!made?.number) throw new Refused(502, `GitHub could not undo it${g?.errors?.[0]?.message ? `: ${String(g.errors[0].message).slice(0, 200)}` : ''}`)
      return { ...answerOf({ number: made.number, link: made.url }), say: `Pull request ${made.number} takes back ${n} of ${p.name}. Merge it when its checks passed` }
    } },
]
