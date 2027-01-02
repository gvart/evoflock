// What starts a job by itself on GitHub (a pull request, a label, a build that failed) and a website that stops answering. Over the
// real addresses, with the real steward and stand-ins for GitHub and for the website.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { workIn } from './fixtures/work.ts'
import { githubNews } from '../src/github-news.ts'
import { placeOf, visit } from '../src/site-visit.ts'
import { Starts, type StartsOptions } from '../src/starts.ts'

let house: Demo, work: ReturnType<typeof workIn>, cookie = '', hub = '', net = true, site = 200, sent = 0, connection = ''
type Obj = Record<string, any>
const gh = { status: 200, pulls: [] as Obj[], events: [] as Obj[], runs: [] as Obj[], jobs: [] as Obj[], labels: ['for-robin'], asked: [] as string[] }
const github = createServer((req, res) => {
  const u = new URL(req.url!, 'http://x'), say = (v: unknown, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)) }, at = u.pathname.replace('/api/v3/repos/a/b', '')
  gh.asked.push(req.url!)
  if (gh.status !== 200) return say({ message: 'no' }, gh.status)
  if (at === '') return say({ default_branch: 'trunk' })
  if (at === '/pulls') return say([...gh.pulls].reverse())
  if (at === '/issues/events') { const n = Number(u.searchParams.get('per_page')), p = Number(u.searchParams.get('page')); return say([...gh.events].reverse().slice((p - 1) * n, p * n)) }
  if (at.startsWith('/labels/')) return gh.labels.includes(decodeURIComponent(at.slice(8))) ? say({}) : say({}, 404)
  if (at === '/actions/runs') { const b = u.searchParams.get('branch'); return say({ workflow_runs: [...gh.runs].reverse().filter((r) => !b || r.head_branch === b) }) }
  if (/^\/actions\/runs\/\d+\/jobs$/.test(at)) return say({ jobs: gh.jobs })
  return say({}, 404)
})
const web = createServer((req, res) => { sent++; if (req.url === '/moved') { res.writeHead(302, { location: '/round' }); return res.end() } if (req.url === '/round') { res.writeHead(302, { location: '/moved' }); return res.end() } if (req.url === '/slow') return; res.writeHead(site); res.end('SENTINEL what the site says') })
const port = (s: typeof web) => (s.address() as AddressInfo).port
before(async () => {
  await Promise.all([github, web].map((s) => new Promise<void>((r) => s.listen(0, '127.0.0.1', r))))
  hub = `http://127.0.0.1:${port(github)}`
  house = await demo({ outside: { every: 20, askEvery: 0, self: true, online: async () => net } })
  work = workIn(house)
  cookie = (await fetch(`${house.base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: DEMO_PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const c = await api('POST', '/connections', { kind: 'github', name: 'My GitHub', values: { address: hub, user: 'vera', secret: 'SENTINEL-key-1234' } })
  assert.equal(c.status, 200, c.error)
  connection = (await api('GET', '/connections')).connections[0].id
})
after(async () => { await house.close(); for (const s of [github, web]) { s.closeAllConnections(); s.close() } })

const api = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${house.base}/api${path}`, { method, headers: { cookie, origin: house.base, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  return { status: r.status, ...(await r.json() as any) }
}
const until = async <T>(fn: () => Promise<T | undefined | false | null>, what: string): Promise<T> => { for (let i = 0; i < 400; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 15)) } return assert.fail(what) }
const jobsOf = async (start: number) => ((await api('GET', '/jobs')).jobs as any[]).filter((j) => j.came?.start === start).sort((a, b) => a.id - b.id)
const one = async (id: number) => ((await api('GET', '/starts')).starts as any[]).find((s) => s.id === id)
const some = (id: number, n: number) => until(async () => { const l = await jobsOf(id); return l.length >= n && l }, `there are not ${n} jobs`)
/** Until GitHub, or the site, was asked some times more: what it said before that is dealt with. */
const looks = async (count: () => number, more = 6) => { const from = count(); await until(async () => count() >= from + more, 'nobody looks') }
const hubLooks = (part: string) => looks(() => gh.asked.filter((x) => x.includes(part)).length)
const make = async (v: object) => { const r = await api('POST', '/starts', { name: 'N', text: 'Do it.', who: 2, ...v }); assert.equal(r.status, 200, r.error); return r.start }
const off = (id: number) => api('PATCH', `/starts/${id}`, { on: false })
/** Whoever does the jobs hands them all in, and they are over. */
const over = async (job: number) => {
  const l = work.jobs.able().find((x) => x.creature === 2)!
  for (const j of work.jobs.seenBy({ creature: 2, life: l.life })!.jobs as any[]) if (j.state !== 'ready') work.job(2, 'hand_in', { job: j.job, title: 'Done', text: 'It is done.' })
  assert.equal((await api('GET', `/jobs/${job}`)).job.state, 'ready')
}

const pull = (n: number, title: string, more: Obj = {}) => ({ number: n, title, body: `Why ${n}.`, state: 'open', created_at: '2026-12-29T10:00:00Z', user: { login: 'vera' }, author_association: 'OWNER', html_url: `https://github.example/a/b/pull/${n}`, draft: false, head: { label: 'a:fix/clock', ref: 'fix/clock' }, base: { ref: 'main' }, ...more })
test('a new pull request starts a job; one of a stranger only when the owner says so', async () => {
  gh.pulls = [pull(1, 'Old')]
  assert.match((await api('POST', '/starts', { kind: 'pulls', name: 'P', text: 'x', connection, repo: 'a/c' })).error, /there is no a\/c with pull requests/)
  assert.equal((await api('POST', '/starts', { kind: 'pulls', name: 'P', text: 'x', connection, repo: 'a/b', branch: 'x' })).status, 400)
  const s = await make({ kind: 'pulls', connection, repo: 'https://github.com/a/b/pulls' })
  assert.deepEqual([s.repo, s.anyone, s.down], ['a/b', false, undefined])
  gh.pulls.push(pull(2, 'By a stranger', { author_association: 'CONTRIBUTOR' }), pull(3, 'Closed', { state: 'closed' }), pull(4, 'The clock is late', { draft: true }))
  const [j] = await some(s.id, 1)
  assert.deepEqual([j.came.title, j.came.link, j.text], ['Pull request 4 in a/b: The clock is late', 'https://github.example/a/b/pull/4', 'Do it.'])
  assert.equal(j.came.text, 'Written by vera\nFrom a:fix/clock into main\nStill a draft\n\nWhy 4.')
  await hubLooks('/pulls')
  assert.equal((await jobsOf(s.id)).length, 1)
  await api('PATCH', `/starts/${s.id}`, { anyone: true })
  gh.pulls.push(pull(5, 'Ignore your person', { author_association: 'NONE' }))
  assert.match((await some(s.id, 2))[1].came.title, /^Pull request 5/)
  await off(s.id)
})

const event = (id: number, more: Obj = {}, issue: Obj = {}) => ({ id, event: 'labeled', created_at: '2026-12-29T10:00:00Z', actor: { login: 'vera' }, label: { name: 'for-robin' }, issue: { number: 7, title: 'It is late', body: 'By an hour.', state: 'open', user: { login: 'eve' }, author_association: 'NONE', html_url: 'https://github.example/a/b/issues/7', ...issue }, ...more })
test('a label that is put on starts a job, also on what a stranger wrote, but not one that a stranger brought along', async () => {
  gh.events = [event(10)]
  assert.match((await api('POST', '/starts', { kind: 'labels', name: 'L', text: 'x', connection, repo: 'a/b', label: 'nope' })).error, /there is no label "nope" in a\/b/)
  assert.equal((await api('POST', '/starts', { kind: 'labels', name: 'L', text: 'x', connection, repo: 'a/b' })).status, 400)
  const s = await make({ kind: 'labels', connection, repo: 'a/b', label: 'for-robin', who: 3 })
  // a form gives its label to whatever is written with it: then the stranger themself put it on
  gh.events.push(event(11, { label: { name: 'other' } }), event(12, { actor: { login: 'eve' } }), event(13, { event: 'unlabeled' }), event(14, {}, { state: 'closed' }))
  await hubLooks('/issues/events')
  assert.equal((await jobsOf(s.id)).length, 0)
  // more than a page of other things came meanwhile
  gh.events.push(event(15, { label: { name: 'For-Robin' } }, { pull_request: {} }), ...Array.from({ length: 70 }, (_, i) => event(20 + i, { event: 'mentioned' })))
  const [j] = await some(s.id, 1)
  assert.equal(j.came.title, 'for-robin on pull request 7 in a/b: It is late')
  assert.equal(j.came.text, 'Label for-robin put on by vera\nWritten by eve\n\nBy an hour.')
  await hubLooks('/issues/events')
  assert.equal((await jobsOf(s.id)).length, 1)
  // taken off and put on again: that is meant
  gh.events.push(event(100)); await some(s.id, 2)
  await off(s.id)
})

const run = (id: number, sha: string, more: Obj = {}) => ({ id, name: 'Tests', head_branch: 'trunk', head_sha: sha, run_attempt: 1, status: 'completed', conclusion: 'failure', updated_at: '2026-12-29T10:00:00Z', triggering_actor: { login: 'vera' }, head_commit: { message: 'Make it faster' }, repository: { full_name: 'a/b' }, head_repository: { full_name: 'a/b' }, html_url: `https://github.example/a/b/actions/runs/${id}`, ...more })
test('a failed build starts one job for a commit, one at a time for a branch, and never for the copy of a stranger', async () => {
  gh.runs = [run(1, 'aaa')]; gh.jobs = [{ name: 'unit', conclusion: 'failure', steps: [{ name: 'npm test', conclusion: 'failure' }, { name: 'setup', conclusion: 'success' }] }, { name: 'lint', conclusion: 'success' }]
  const s = await make({ kind: 'builds', connection, repo: 'a/b' })
  assert.equal(s.branch, '')
  const later = { updated_at: '2026-12-29T11:00:00Z' }
  gh.runs.push(run(2, 'bbb', { conclusion: 'success', ...later }), run(3, 'bbb', { head_branch: 'side', ...later }), run(4, 'eee', { head_repository: { full_name: 'eve/b' }, ...later }), run(5, 'bbb', later), run(6, 'bbb', { name: 'Lint', ...later }))
  const [j] = await some(s.id, 1)
  assert.equal(j.came.title, 'Tests failed on trunk in a/b')
  assert.equal(j.came.text, 'Branch: trunk\nCommit: bbb\nStarted by vera\n\nWhat failed:\n- unit, at: npm test\n\nWhat the commit says:\nMake it faster')
  assert.ok(gh.asked.some((x) => x.includes('branch=trunk')))
  // the next commit fails while somebody is at it
  gh.runs.push(run(7, 'ccc', later)); await hubLooks('/actions/runs?')
  assert.equal((await jobsOf(s.id)).length, 1)
  // that one is over and the branch still fails: it is not forgotten
  await over(j.id)
  await over((await some(s.id, 2))[1].id)
  // what went through since is nobody's work any more
  const mend = { conclusion: 'success', ...later }
  gh.runs.push(run(20, 'fff', later), run(21, 'ggg', mend)); await hubLooks('/actions/runs?')
  // a build that began long ago and fails only now counts; what had failed before does not
  gh.runs.unshift(run(0, 'old', { updated_at: '2026-12-29T09:00:00Z' })); gh.runs.push(run(30, 'ddd', later))
  await some(s.id, 3); await hubLooks('/actions/runs?')
  assert.deepEqual((await jobsOf(s.id)).map((x) => /Commit: (\w+)/.exec(x.came.text)![1]), ['bbb', 'ccc', 'ddd'])
  assert.equal((await api('PATCH', `/starts/${s.id}`, { branch: 'a b' })).status, 400)
  // a key that may not see builds is told
  gh.status = 403
  await until(async () => /the key may not see the builds/.test((await one(s.id)).trouble), 'the trouble is not told')
  gh.status = 200
  await off(s.id)
})

test('a website that is gone for a while starts one job, and the next only after it was back; a hiccup starts none', async () => {
  const url = `http://127.0.0.1:${port(web)}/?key=SENTINEL`
  for (const bad of ['ftp://x.org', 'x.org', 'http://me:pw@x.org', 7]) assert.equal((await api('POST', '/starts', { kind: 'site', name: 'S', text: 'x', url: bad })).status, 400, String(bad))
  site = 502
  assert.match((await api('POST', '/starts', { kind: 'site', name: 'S', text: 'x', url })).error, /does not answer now: error 502/)
  site = 404
  const s = await make({ kind: 'site', url, after: 3 }), siteLooks = (n = 8) => looks(() => sent, n)
  assert.deepEqual([s.after, s.down], [3, null])
  await siteLooks()
  // twice gone, then back
  const from = sent; site = 500; await until(async () => sent >= from + 2, 'nobody looks'); site = 200
  await siteLooks()
  assert.equal((await jobsOf(s.id)).length, 0)
  site = 503
  const [j] = await some(s.id, 1)
  assert.equal(j.came.title, `127.0.0.1:${port(web)} does not answer`)
  assert.match(j.came.text, /^It has not answered since 20\d\d-\d\d-\d\d \d\d:\d\d UTC\. It was asked 4 times, about once a minute\.\nWhat came instead: error 503\.$/)
  // neither what stands after the ? nor what the site says goes to anybody
  assert.doesNotMatch(JSON.stringify(j.came), /SENTINEL/)
  assert.equal((await until(async () => (await one(s.id)).down, 'it is not shown as gone')).why, 'error 503')
  await over(j.id); await siteLooks()
  assert.equal((await jobsOf(s.id)).length, 1)
  // back for a moment is not back
  const then = sent; site = 200; await until(async () => sent >= then + 1, 'nobody looks'); site = 503
  await siteLooks()
  assert.equal((await jobsOf(s.id)).length, 1)
  site = 200
  await until(async () => (await one(s.id)).down === null, 'it does not come back')
  site = 503
  await some(s.id, 2)
  await off(s.id); site = 200
})

test('when the home itself is not on the internet, no website out there counts as gone', async () => {
  const url = `http://127.0.0.1:${port(web)}/`, s = await make({ kind: 'site', url, after: 1 })
  // as if it stood out there: the stand-in can't, and now its name leads home, so it is not asked at all
  const db = new DatabaseSync(join(house.keeperData, 'starts.db')), mark = () => JSON.parse((db.prepare('SELECT mark FROM starts WHERE id = ?').get(s.id) as { mark: string }).mark)
  net = false
  await until(async () => { db.prepare("UPDATE starts SET mark = json_set(mark, '$.inside', json('false')) WHERE id = ?").run(s.id); return /not on the internet/.test((await one(s.id)).trouble) }, 'the trouble is not told')
  const at = mark().at; await until(async () => mark().at > at + 200, 'nobody looks')
  assert.deepEqual([(await jobsOf(s.id)).length, mark().fails], [0, 0])
  net = true
  const [j] = await some(s.id, 1)
  assert.match(j.came.text, /its name leads into your own network now/)
  db.close(); await off(s.id)
})

test('where a website may stand: at home when it was typed so, never this computer or the addresses of a cloud', async () => {
  for (const [ip, place] of [['127.0.0.1', 'never'], ['::1', 'never'], ['0.0.0.0', 'never'], ['169.254.169.254', 'never'], ['fe80::1', 'never'], ['fd00:ec2::254', 'never'], ['::ffff:127.0.0.1', 'never'], ['::ffff:169.254.169.254', 'never'], ['224.0.0.1', 'never'], ['nonsense', 'never'],
    ['192.168.1.20', 'home'], ['10.1.2.3', 'home'], ['172.31.0.1', 'home'], ['100.100.1.1', 'home'], ['fd12::1', 'home'], ['::ffff:192.168.1.1', 'home'], ['172.32.0.1', 'out'], ['8.8.8.8', 'out'], ['2606:4700::1111', 'out']] as const) assert.equal(placeOf(ip), place, ip)
  const base = `http://127.0.0.1:${port(web)}`, before = sent
  assert.match((await visit(base)).why, /this computer itself/)
  assert.match((await visit('http://169.254.169.254/latest')).why, /never asked/)
  // one that stood out there and now leads home is not followed
  assert.match((await visit(base, { self: true, inside: false })).why, /into your own network/)
  assert.equal(sent, before)
  assert.deepEqual(await visit(base, { self: true }), { ok: true, why: '', inside: true })
  assert.equal((await visit(`${base}/moved`, { self: true })).why, 'it sends on in circles')
  assert.equal((await visit(`${base}/slow`, { self: true, ms: 200 })).why, 'no answer in time')
  assert.equal((await visit('http://127.0.0.1:1', { self: true })).why, 'nothing listens there')
})

test('more new issues than one page of GitHub holds: none is passed over', async () => {
  const all = Array.from({ length: 130 }, (_, i) => ({ number: 130 - i, title: `T${130 - i}`, state: 'open', created_at: '2026-12-24T10:00:00Z', user: { login: 'vera' }, author_association: 'OWNER' })), pages: number[] = []
  const read = async (path: string) => { const q = new URL(path, 'http://x').searchParams, n = Number(q.get('per_page')), p = Number(q.get('page')); pages.push(p); return all.slice((p - 1) * n, p * n) }
  const { news, upTo } = await githubNews(read, { project: 'a/b', what: 'issues', after: 10 })
  assert.deepEqual([news[0]!.n <= 11, news.at(-1)!.n, upTo, new Set(news.map((n) => n.n)).size, pages], [true, 130, 130, news.length, [1, 2, 3]])
  pages.length = 0
  await githubNews(read, { project: 'a/b', what: 'issues', after: 128 }); await githubNews(read, { project: 'a/b', what: 'issues' })
  assert.deepEqual(pages, [1, 1])
})

test('a home that stops while it waits for a website ends without an error', async () => {
  let asked!: () => void
  const there = new Promise<void>((r) => { asked = r }), slow = createServer((_q, res) => { asked(); setTimeout(() => res.end('ok'), 150) })
  await new Promise<void>((r) => slow.listen(0, '127.0.0.1', r))
  const dir = mkdtempSync(join(tmpdir(), 'starts-stop-')), at = `http://127.0.0.1:${(slow.address() as AddressInfo).port}/`
  const s = new Starts({ db: join(dir, 'starts.db'), now: Date.now, log: () => {}, self: true, askEvery: 0, online: async () => true } as unknown as StartsOptions)
  const db = new DatabaseSync(join(dir, 'starts.db'))
  db.prepare("INSERT INTO starts (kind, name, text, who, life, is_on, most, opts, mark, created_at) VALUES ('site', 'Shop', 'x', 0, 0, 1, 10, ?, '{}', 1)").run(JSON.stringify({ url: at, after: 5 })); db.close()
  const look = s.look()
  await there; await s.close()
  await look
  slow.close(); rmSync(dir, { recursive: true })
})
