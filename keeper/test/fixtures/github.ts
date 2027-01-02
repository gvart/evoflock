import type { TestContext } from 'node:test'
import { execFileSync, spawn } from 'node:child_process'
import { createCipheriv, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GITHUB } from '../../src/github-app.ts'

/** A stand-in for GitHub: its API as far as we use it, and real git below it, which takes everything that is pushed. */
export type Repo = { id: number; full_name: string; private: boolean; default_branch: string; html_url: string; /** the person did not choose it */ left?: true; permissions?: { push: boolean } }
const all = async (req: IncomingMessage) => { const l: Buffer[] = []; for await (const c of req) l.push(c as Buffer); return Buffer.concat(l) }
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'P', GIT_AUTHOR_EMAIL: 'p@x', GIT_COMMITTER_NAME: 'P', GIT_COMMITTER_EMAIL: 'p@x' }

export async function github(t: Pick<TestContext, 'after'>) {
  // no two are the same: what is remembered of one is not for the next
  const FIRST = { key: `SENTINEL-key-${randomBytes(4).toString('hex')}`, next: 'SENTINEL-next-0', until: null as number | null }, signed = { owner: 'gvart', user: 4242, choose: 'https://github.com/apps/evoflock/installations/new', grant: JSON.stringify(FIRST) }
  const dir = mkdtempSync(join(tmpdir(), 'github-')), git = (repo: string, ...a: string[]) => execFileSync('git', ['-C', join(dir, `${repo}.git`), ...a], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const g = { repos: [] as Repo[], asked: [] as string[], keys: 0, /** these are good now */ good: new Set<string>([FIRST.key]), next: FIRST.next, /** the site does not answer */ away: false, sent: [] as { path: string; body: any }[], /** the site makes keys of the app itself: for which projects it did, or why not */ app: null as null | { made: string[]; no?: number }, /** as whom each change came: the app in one project, or the person */ as: [] as string[], git, at: '', dir, /** how the checks of the main branch went */ main: null as null | [string, string][], /** what stands in the list of issues, the newest first */ issues: null as null | Record<string, unknown>[], /** pull requests that a team sends out, by number: what each is at, and how its checks went */ pulls: {} as Record<number, { sha: string; merged?: boolean; base?: string; checks?: [string, string][]; /** GitHub does not merge it yet */ held?: string; title?: string; /** its branch: what is pushed there is in it */ ref?: string; text?: string; /** where the main branch was before it came in */ before?: string }>, /** pull requests are made, merged and undone in the real git, and this hears of what is in the main branch then, and of workflows that are started by hand */ lives: null as null | { main(repo: string, commit: string): void; starts(file: string, body: any): void }, /** builds, by number */ runs: {} as Record<number, { name: string; status: string; conclusion: string | null; [more: string]: unknown }> }
  const add = (full_name: string, more: Partial<Repo> = {}) => {
    const path = join(dir, `${full_name}.git`), work = mkdtempSync(join(dir, 'w-'))
    mkdirSync(path, { recursive: true })
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', path], { env })
    execFileSync('git', ['-C', path, 'config', 'http.receivepack', 'true'], { env })
    execFileSync('git', ['init', '-q', '-b', 'main', work], { env })
    writeFileSync(join(work, 'README.md'), 'Hello\n')
    for (const a of [['add', '.'], ['commit', '-qm', 'first'], ['push', '-q', path, 'main', 'main:refs/heads/theirs']]) execFileSync('git', ['-C', work, ...a], { env })
    g.repos.push({ id: 100 + g.repos.length, full_name, private: true, default_branch: 'main', html_url: `${g.at}/${full_name}`, ...more })
  }
  /** What a tree holds, as one commit on top of the main branch. */
  const onMain = (repo: string, tree: string, says: string) => git(repo, 'commit-tree', tree, '-p', 'main', '-m', says)
  const headOf = (repo: string, x: { sha: string; ref?: string; merged?: boolean }) => { if (x.ref && !x.merged) x.sha = git(repo, 'rev-parse', `refs/heads/${x.ref}`); return x.sha }
  const moveMain = (repo: string, commit: string) => { git(repo, 'update-ref', 'refs/heads/main', commit); g.lives!.main(repo, commit) }
  const answer = async (req: IncomingMessage, res: ServerResponse) => {
    const u = new URL(req.url!, 'http://x'), auth = req.headers.authorization ?? '', say = (v: unknown, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)) }
    g.asked.push(`${req.method} ${u.pathname}`)
    const m = /^\/([\w-]+\/[\w.-]+)\.git(\/.*)$/.exec(u.pathname)
    if (m) {
      const key = /^x-access-token:(.+)$/.exec(Buffer.from(auth.replace(/^Basic /, ''), 'base64').toString())?.[1], repo = g.repos.find((r) => r.full_name === m[1])
      if (!repo || (key ? !(g.good.has(key) || key.startsWith(`SENTINEL-app-${repo.id}-`)) || repo.left : repo.private || m[2]!.includes('receive'))) { res.writeHead(401, { 'www-authenticate': 'Basic' }); return void res.end() }
      if (req.method === 'POST' && m[2]!.includes('receive')) g.as.push(key!.startsWith('SENTINEL-app-') ? 'app' : 'me')
      const p = spawn('git', ['http-backend'], { env: { PATH: process.env.PATH, GIT_PROJECT_ROOT: dir, GIT_HTTP_EXPORT_ALL: '1', PATH_INFO: u.pathname, QUERY_STRING: u.search.slice(1), REQUEST_METHOD: req.method, CONTENT_TYPE: req.headers['content-type'] ?? '', REMOTE_USER: 'x', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', ...(req.headers['content-encoding'] ? { HTTP_CONTENT_ENCODING: String(req.headers['content-encoding']) } : {}), ...(req.headers['git-protocol'] ? { GIT_PROTOCOL: String(req.headers['git-protocol']) } : {}) } as NodeJS.ProcessEnv })
      p.stdin.on('error', () => {})
      req.pipe(p.stdin)
      const out: Buffer[] = []
      p.stdout.on('data', (b: Buffer) => out.push(b))
      await once(p, 'close')
      const b = Buffer.concat(out), end = b.indexOf('\r\n\r\n'), head = Object.fromEntries(b.toString('latin1', 0, end).split('\r\n').map((l) => [l.slice(0, l.indexOf(':')).toLowerCase(), l.slice(l.indexOf(':') + 1).trim()]))
      const { status, ...more } = head
      res.writeHead(Number(status?.slice(0, 3) ?? 200), more)
      return void res.end(b.subarray(end + 4))
    }
    const word = auth.replace(/^Bearer /, ''), body = req.method === 'GET' ? null : JSON.parse((await all(req)).toString() || 'null')
    // evoflock.com, which has a new key made
    if (u.pathname === '/connect/github/renew') {
      if (g.away) return void res.destroy()
      if (body.next !== g.next) return say({ error: 'over' }, 422)
      g.keys++; g.next = `SENTINEL-next-${g.keys}`; g.good.clear(); g.good.add(`SENTINEL-key-${g.keys}`)
      return say({ key: `SENTINEL-key-${g.keys}`, next: g.next, until: Date.now() + 8 * 3600_000 })
    }
    if (u.pathname === '/connect/github/app') {
      if (g.away) return void res.destroy()
      if (req.method === 'GET') return g.app ? say({ name: 'evoflock[bot]' }) : say({ error: 'Not found' }, 404)
      if (!g.app) return say({ error: 'not switched on' }, 503)
      if (g.app.no) return say({ error: 'x' }, g.app.no)
      if (!g.good.has(body.key)) return say({ error: 'it is over' }, 422)
      const repo = g.repos.find((r) => r.full_name === body.project)!, key = `SENTINEL-app-${repo.id}-${g.app.made.push(body.project)}`
      g.good.add(key)
      return say({ key, until: Date.now() + 3600_000 })
    }
    if (!g.good.has(word)) return say({ message: 'Bad credentials' }, 401)
    if (u.pathname === '/users/evoflock%5Bbot%5D') return say({ id: 99, login: 'evoflock[bot]', type: 'Bot' })
    if (body) g.as.push(word.startsWith('SENTINEL-app-') ? 'app' : 'me')
    if (u.pathname === '/user/installations') return say({ installations: [{ id: 5 }, { id: 6, suspended_at: 'x' }] })
    if (u.pathname === '/user/installations/5/repositories') return say({ repositories: g.repos.filter((r) => !r.left) })
    const [, name, rest = ''] = /^\/repos\/([^/]+\/[^/]+)(\/.*)?$/.exec(u.pathname) ?? [], repo = g.repos.find((r) => r.full_name === name)
    if (u.pathname === '/graphql') {
      g.sent.push({ path: 'POST /graphql', body })
      const of = Number(String(body.variables.id).slice(3)), sha = 'd'.repeat(40)
      if (!g.pulls[of]?.merged) return say({ errors: [{ message: 'Pull request is not merged' }] })
      if (g.lives) {
        const name = g.repos.find((r) => !r.left)!.full_name, n = Math.max(...Object.keys(g.pulls).map(Number)) + 1, ref = `revert-${of}`, title = String(body.variables.title)
        git(name, 'update-ref', `refs/heads/${ref}`, onMain(name, `${g.pulls[of]!.before}^{tree}`, title))
        g.pulls[n] = { sha: '', ref, title, text: body.variables.body, ...(g.pulls[of]!.held ? { held: g.pulls[of]!.held } : {}) }
        return say({ data: { revertPullRequest: { revertPullRequest: { number: n, url: `https://x/pull/${n}`, headRefOid: headOf(name, g.pulls[n]!) } } } })
      }
      g.pulls[of + 1] = { sha, ...(g.pulls[of]!.held ? { held: g.pulls[of]!.held } : {}) }
      return say({ data: { revertPullRequest: { revertPullRequest: { number: of + 1, url: `https://x/pull/${of + 1}`, headRefOid: sha } } } })
    }
    if (u.pathname === '/search/issues') return say({ total_count: 1, items: [{ number: 3, title: u.searchParams.get('q'), state: 'open', user: { login: 'ann' } }] })
    if (!repo) return say({ message: 'Not Found' }, 404)
    if (body) g.sent.push({ path: `${req.method} ${u.pathname}`, body })
    if (!rest) return say(repo)
    const cmp = /^\/compare\/(.+)\.\.\.(.+)$/.exec(rest)
    if (cmp) { const [a, b] = [cmp[1]!, cmp[2]!].map(decodeURIComponent) as [string, string]; const n = Number(git(repo.full_name, 'rev-list', '--count', `${a}..${b}`)); return say({ ahead_by: n, files: n ? [{ filename: 'x', additions: 3, deletions: 1 }] : [] }) }
    const sent = /^\/pulls\/(\d+)(\/merge)?$/.exec(rest), one = sent ? g.pulls[Number(sent[1])] : undefined
    if (g.lives && rest === '/pulls' && body) {
      const n = Math.max(0, ...Object.keys(g.pulls).map(Number)) + 1
      g.pulls[n] = { sha: '', ref: body.head, title: body.title, text: body.body }; headOf(repo.full_name, g.pulls[n]!)
      return say({ number: n, html_url: `${repo.html_url}/pull/${n}` }, 201)
    }
    if (one && g.lives) headOf(repo.full_name, one)
    if (one && sent![2]) {
      if (one.held) return say({ message: one.held }, 405)
      if (body.sha !== one.sha) return say({ message: 'Head branch was modified. Review and try the merge again.' }, 409)
      one.merged = true
      if (g.lives) {
        one.before = git(repo.full_name, 'rev-parse', 'main')
        const commit = onMain(repo.full_name, git(repo.full_name, 'merge-tree', '--write-tree', 'main', one.sha), `${one.title} (#${sent![1]})`)
        moveMain(repo.full_name, commit)
        return say({ merged: true, sha: commit })
      }
      return say({ merged: true, sha: 'e'.repeat(40) })
    }
    if (one) return say({ number: Number(sent![1]), node_id: `PR_${sent![1]}`, title: one.title ?? 'Show summer time', body: one.text, state: one.merged ? 'closed' : 'open', merged: one.merged === true, merged_at: one.merged ? '2026-12-31T10:00:00Z' : null, mergeable: one.merged ? null : !one.held, head: { ref: one.ref ?? 'fix/clock', sha: one.sha, repo: { id: repo.id } }, base: { ref: one.base ?? 'main' }, html_url: `${repo.html_url}/pull/${sent![1]}` })
    if (rest === `/commits/${repo.default_branch}`) return say({ sha: git(repo.full_name, 'rev-parse', repo.default_branch) })
    const checked = /^\/commits\/([0-9a-f]{40})\/(check-runs|status)$/.exec(rest), its = checked ? Object.values(g.pulls).find((x) => x.sha === checked[1]) : undefined
    if (its) return say(checked![2] === 'status' ? { statuses: [] } : { check_runs: (its.checks ?? [['tests', 'success']]).map(([name, s]) => ({ name, status: ['queued', 'in_progress'].includes(s) ? s : 'completed', conclusion: ['queued', 'in_progress'].includes(s) ? null : s })) })
    // what the extension's cards and lists read by their paths
    const ofPull = /^\/commits\/pull%2F(\d+)%2Fhead\/check-runs$/.exec(rest), pulled = ofPull ? g.pulls[Number(ofPull[1])] : undefined
    if (pulled) return say({ check_runs: (pulled.checks ?? [['tests', 'success']]).map(([name, conclusion]) => ({ name, status: 'completed', conclusion })) })
    if (/^\/pulls\/\d+\/files$/.test(rest)) return say([{ filename: 'clock.ts', additions: 3, deletions: 1 }])
    if (/^\/actions\/runs\/\d+\/jobs$/.test(rest)) return say({ jobs: [{ name: 'tests', status: g.runs[Number(rest.split('/')[3])]?.status, conclusion: g.runs[Number(rest.split('/')[3])]?.conclusion }] })
    if (rest === '/actions/runs') return say({ workflow_runs: Object.entries(g.runs).map(([id, r]) => ({ id: Number(id), display_title: r.name, ...r })) })
    const built = /^\/actions\/runs\/(\d+)(\/rerun-failed-jobs)?$/.exec(rest), build = built ? g.runs[Number(built[1])] : undefined
    if (build && built![2]) Object.assign(build, { status: 'queued', conclusion: null })
    if (build) return built![2] ? say({}, 201) : say({ id: Number(built![1]), ...build })
    if (/^\/actions\/workflows\/[\w.-]+\/dispatches$/.test(rest) && body) { g.lives?.starts(rest.split('/')[3]!, body); res.writeHead(204); return void res.end() }
    if (rest === '/pulls' && body) return say({ number: 12, html_url: `${repo.html_url}/pull/12` }, 201)
    if (rest === '/pulls') return say([{ number: 12, title: 'Show summer time', body: 'It was late', user: { login: 'gvart' }, author_association: 'OWNER', state: 'open', created_at: '2026-12-29T10:00:00Z', head: { ref: 'fix/clock' }, base: { ref: 'main' } }])
    if (rest === '/pulls/12') return say({ number: 12, title: body?.title ?? 'T', state: body?.state ?? 'open', head: { ref: 'fix/clock', sha: 'abc', repo: { id: repo.id } }, base: { ref: 'main' }, html_url: `${repo.html_url}/pull/12` })
    if (rest === '/pulls/13') return say({ number: 13, title: 'T', state: 'open', head: { ref: 'theirs', sha: 'abc', repo: { id: repo.id } }, base: { ref: 'main' } })
    if (/^\/commits\/main\/(check-runs|status)$/.test(rest) && g.main) return say(rest.endsWith('status') ? { statuses: [] } : { check_runs: g.main.map(([name, conclusion]) => ({ name, status: 'completed', conclusion })) })
    if (rest === '/commits/abc/check-runs') return say({ check_runs: [{ name: 'tests', status: 'completed', conclusion: 'failure', html_url: 'l' }] })
    if (rest === '/commits/abc/status') return say({ statuses: [] })
    if (/^\/(pulls|issues)\/\d+\/(comments|reviews)(\/\d+\/replies)?$/.test(rest)) return body ? say({ id: 8, html_url: 'https://x/8' }, 201) : say([{ id: 7, user: { login: 'ann' }, body: 'Please add a test', path: 'x', line: 4 }])
    if (rest === '/issues' && !body && g.issues) return say(u.searchParams.get('page') === '2' ? [] : g.issues)
    if (rest === '/issues' && !body && g.app) return say([{ number: 5, title: 'Seen by an agent', body: 'B', user: { login: 'evoflock[bot]', type: 'Bot' }, author_association: 'NONE', state: 'open', created_at: '2026-12-29T10:00:00Z' }, { number: 4, title: 'S', body: 'B', user: { login: 'other[bot]' }, author_association: 'NONE', state: 'open', created_at: '2026-12-29T10:00:00Z' }])
    if (rest === '/issues') return body ? say({ number: 4, html_url: 'https://x/4' }, 201) : say([{ number: 3, title: 'It is late', body: 'By an hour', user: { login: 'gvart' }, author_association: 'OWNER', state: 'open', created_at: '2026-12-29T10:00:00Z', html_url: 'https://github.com/x/3' }])
    if (/^\/issues\/\d+$/.test(rest)) return say({ number: 3, title: 'It is late', body: 'By an hour', state: 'open', user: { login: 'gvart' } })
    if (rest === '/contents/README.md') { res.writeHead(200, { 'content-type': 'text/plain' }); return void res.end('Hello\n') }
    return say({ message: 'Not Found' }, 404)
  }
  const s = createServer((req, res) => { void answer(req, res).catch((err) => { console.error('stand-in', (err as Error).message); res.destroy() }) })
  await once(s.listen(0, '127.0.0.1'), 'listening')
  g.at = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  const was = { ...GITHUB }
  Object.assign(GITHUB, { web: g.at, api: g.at, site: g.at })
  t.after(() => { Object.assign(GITHUB, was); s.close(); s.closeAllConnections(); rmSync(dir, { recursive: true, force: true }) })
  return { ...g, g, add, signed }
}

/** Locks what a sign-in gave as evoflock.com does (src/github.ts there), and gives the address the browser comes back to. */
export function lockedFor(begun: URL, v: object): string {
  const q = begun.searchParams, state = q.get('state')!, { publicKey, privateKey } = generateKeyPairSync('x25519')
  const key = Buffer.from(hkdfSync('sha256', diffieHellman({ privateKey, publicKey: createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'X25519', x: q.get('lock')! } }) }), Buffer.alloc(0), `evoflock github ${state}`, 32)), iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv)
  const box = Buffer.concat([Buffer.from(String(publicKey.export({ format: 'jwk' }).x), 'base64url'), iv, c.update(JSON.stringify(v), 'utf8'), c.final(), c.getAuthTag()])
  return `${q.get('back')}?${new URLSearchParams({ state, box: box.toString('base64url') })}`
}
