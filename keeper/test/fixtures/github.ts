import type { TestContext } from 'node:test'
import { execFileSync, spawn } from 'node:child_process'
import { generateKeyPairSync, verify } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GITHUB } from '../../src/github-app.ts'

/** A stand-in for GitHub: its API as far as we use it, and real git below it, which takes everything that is pushed. */
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs1', format: 'pem' } })
export const PEM = privateKey.trim()
export const APP = { owner: 'gvart', org: false, app: 77, slug: 'evoflock-ab12', bot: 9001, key: PEM }
export type Repo = { id: number; full_name: string; private: boolean; default_branch: string; html_url: string; /** the person did not choose it */ left?: true }
const all = async (req: IncomingMessage) => { const l: Buffer[] = []; for await (const c of req) l.push(c as Buffer); return Buffer.concat(l) }
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'P', GIT_AUTHOR_EMAIL: 'p@x', GIT_COMMITTER_NAME: 'P', GIT_COMMITTER_EMAIL: 'p@x' }

export async function github(t: Pick<TestContext, 'after'>) {
  const dir = mkdtempSync(join(tmpdir(), 'github-')), git = (repo: string, ...a: string[]) => execFileSync('git', ['-C', join(dir, `${repo}.git`), ...a], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const g = { repos: [] as Repo[], asked: [] as string[], keys: 0, /** these are good now */ good: new Set<string>(), installed: true, sent: [] as { path: string; body: any }[], git, at: '', dir, codes: new Map<string, object>() }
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
  const answer = async (req: IncomingMessage, res: ServerResponse) => {
    const u = new URL(req.url!, 'http://x'), auth = req.headers.authorization ?? '', say = (v: unknown, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)) }
    g.asked.push(`${req.method} ${u.pathname}`)
    const m = /^\/([\w-]+\/[\w.-]+)\.git(\/.*)$/.exec(u.pathname)
    if (m) {
      const key = /^x-access-token:(.+)$/.exec(Buffer.from(auth.replace(/^Basic /, ''), 'base64').toString())?.[1], repo = g.repos.find((r) => r.full_name === m[1])
      if (!repo || (key ? !g.good.has(key) || repo.left : repo.private || m[2]!.includes('receive'))) { res.writeHead(401, { 'www-authenticate': 'Basic' }); return void res.end() }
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
    const conversion = /^\/app-manifests\/([\w-]+)\/conversions$/.exec(u.pathname)?.[1]
    if (conversion) { const v = g.codes.get(conversion); g.codes.delete(conversion); return v ? say(v, 201) : say({ message: 'Not Found' }, 404) }
    if (u.pathname.startsWith('/users/')) return say({ id: APP.bot })
    if (/^\/app\//.test(u.pathname)) {
      const [h, c, s] = word.split('.')
      if (!s || !verify('RSA-SHA256', Buffer.from(`${h}.${c}`), publicKey, Buffer.from(s, 'base64url')) || JSON.parse(Buffer.from(c!, 'base64url').toString()).iss !== '77') return say({ message: 'no' }, 401)
      if (u.pathname === '/app/installations') return say(g.installed ? [{ id: 5, account: { login: 'gvart' }, html_url: `${g.at}/settings/installations/5`, suspended_at: null }] : [])
      const key = `SENTINEL-key-${++g.keys}`; g.good.add(key); return say({ token: key }, 201)
    }
    if (!g.good.has(word)) return say({ message: 'Bad credentials' }, 401)
    if (u.pathname === '/installation/repositories') return say({ repositories: g.repos.filter((r) => !r.left) })
    const [, name, rest = ''] = /^\/repos\/([^/]+\/[^/]+)(\/.*)?$/.exec(u.pathname) ?? [], repo = g.repos.find((r) => r.full_name === name)
    if (u.pathname === '/search/issues') return say({ total_count: 1, items: [{ number: 3, title: u.searchParams.get('q'), state: 'open', user: { login: 'ann' } }] })
    if (!repo) return say({ message: 'Not Found' }, 404)
    if (body) g.sent.push({ path: `${req.method} ${u.pathname}`, body })
    if (!rest) return say(repo)
    const cmp = /^\/compare\/(.+)\.\.\.(.+)$/.exec(rest)
    if (cmp) { const [a, b] = [cmp[1]!, cmp[2]!].map(decodeURIComponent) as [string, string]; const n = Number(git(repo.full_name, 'rev-list', '--count', `${a}..${b}`)); return say({ ahead_by: n, files: n ? [{ filename: 'x', additions: 3, deletions: 1 }] : [] }) }
    if (rest === '/pulls' && body) return say({ number: 12, html_url: `${repo.html_url}/pull/12` }, 201)
    if (rest === '/pulls/12') return say({ number: 12, title: body?.title ?? 'T', state: body?.state ?? 'open', head: { ref: 'fix/clock', sha: 'abc', repo: { id: repo.id } }, base: { ref: 'main' }, html_url: `${repo.html_url}/pull/12` })
    if (rest === '/pulls/13') return say({ number: 13, title: 'T', state: 'open', head: { ref: 'theirs', sha: 'abc', repo: { id: repo.id } }, base: { ref: 'main' } })
    if (rest === '/commits/abc/check-runs') return say({ check_runs: [{ name: 'tests', status: 'completed', conclusion: 'failure', html_url: 'l' }] })
    if (rest === '/commits/abc/status') return say({ statuses: [] })
    if (/^\/(pulls|issues)\/\d+\/(comments|reviews)(\/\d+\/replies)?$/.test(rest)) return body ? say({ id: 8, html_url: 'https://x/8' }, 201) : say([{ id: 7, user: { login: 'ann' }, body: 'Please add a test', path: 'x', line: 4 }])
    if (rest === '/issues') return body ? say({ number: 4, html_url: 'https://x/4' }, 201) : say([{ number: 3, title: 'It is late', body: 'By an hour', user: { login: 'gvart' }, author_association: 'OWNER', state: 'open', created_at: '2026-12-29T10:00:00Z', html_url: 'https://github.com/x/3' }])
    if (/^\/issues\/\d+$/.test(rest)) return say({ number: 3, title: 'It is late', body: 'By an hour', state: 'open', user: { login: 'gvart' } })
    if (rest === '/contents/README.md') { res.writeHead(200, { 'content-type': 'text/plain' }); return void res.end('Hello\n') }
    return say({ message: 'Not Found' }, 404)
  }
  const s = createServer((req, res) => { void answer(req, res).catch((err) => { console.error('stand-in', (err as Error).message); res.destroy() }) })
  await once(s.listen(0, '127.0.0.1'), 'listening')
  g.at = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  const was = { ...GITHUB }
  Object.assign(GITHUB, { web: g.at, api: g.at })
  t.after(() => { Object.assign(GITHUB, was); s.close(); s.closeAllConnections(); rmSync(dir, { recursive: true, force: true }) })
  return { ...g, g, add }
}
