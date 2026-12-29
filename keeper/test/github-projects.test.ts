import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gitEnv } from '../../engine/src/connections.ts'
import { APP, github } from './fixtures/github.ts'
import { WORD, world } from './fixtures/tools-world.ts'
import { gitAddress, readPush, readReport } from '../src/github-git.ts'
import { GITHUB } from '../src/github-app.ts'
import { readStore, saveStore } from '../src/connection-store.ts'

/** An agent with a connection to a stand-in GitHub, and git as its shell has it. */
async function agent(t: TestContext, may = 'alone', more: object = {}) {
  const hub = await github(t), x = await world(t, 'githubapp', APP, may, more)
  hub.add('gvart/tide-clock'); hub.add('gvart/evoflock', { private: false }); hub.add('gvart/elsewhere', { left: true }); hub.add('gvart/open', { left: true, private: false })
  const home = join(x.view, 'home'); mkdirSync(home)
  assert.ok(await x.its.list())
  // what is written github.com is the stand-in here
  const file = join(x.view, 'control', 'git.config'), git = async (cwd: string, ...a: string[]) => new Promise<{ ok: boolean; out: string }>((go) => execFile('git', ['-C', cwd, ...a], { env: { PATH: process.env.PATH, HOME: home, GIT_CONFIG_GLOBAL: '/dev/null', ...gitEnv(x.view) } as NodeJS.ProcessEnv, maxBuffer: 1e8 }, (err, out, wrong) => { const all = out + wrong; assert.doesNotMatch(all, /SENTINEL|PRIVATE KEY/); go({ ok: !err, out: all }) }))
  const clone = async (repo: string) => { const r = await git(home, 'clone', '-q', `https://github.com/${repo}`), at = join(home, repo.split('/')[1]!); assert.ok(r.ok, r.out); return at }
  const commit = async (at: string, branch: string, text = 'more\n') => { await git(at, 'switch', '-q', '-C', branch); appendFileSync(join(at, 'README.md'), text); const r = await git(at, 'commit', '-qam', 'Say more'); assert.ok(r.ok, r.out) }
  return { ...x, hub, home, git, clone, commit, file }
}

test('git works as it always does: clone, a branch of its own, push, push again, delete', async (t) => {
  const x = await agent(t), at = await x.clone('gvart/tide-clock')
  assert.equal(readFileSync(join(at, 'README.md'), 'utf8'), 'Hello\n')
  assert.equal(statSync(x.file).mode & 0o777, 0o600)
  // the address stays the one of GitHub, and no key is on its disk
  assert.equal((await x.git(at, 'config', 'remote.origin.url')).out.trim(), 'https://github.com/gvart/tide-clock')
  assert.doesNotMatch(readFileSync(x.file, 'utf8') + readFileSync(join(at, '.git', 'config'), 'utf8'), /SENTINEL|PRIVATE/)
  await x.commit(at, 'fix/clock')
  assert.equal((await x.git(at, 'log', '-1', '--format=%an <%ae>')).out.trim(), 'Moss "the" first <9001+evoflock-ab12[bot]@users.noreply.github.com>')
  let r = await x.git(at, 'push', '-u', 'origin', 'fix/clock'); assert.ok(r.ok, r.out)
  await x.commit(at, 'fix/clock')
  r = await x.git(at, 'push'); assert.ok(r.ok, r.out)
  assert.equal(x.hub.git('gvart/tide-clock', 'rev-list', '--count', 'main..fix/clock'), '2')
  // its own may also be written anew
  await x.git(at, 'reset', '-q', '--hard', 'HEAD~1'); await x.commit(at, 'fix/clock', 'other\n')
  r = await x.git(at, 'push', '--force'); assert.ok(r.ok, r.out)
  r = await x.git(at, 'push', 'origin', ':fix/clock'); assert.ok(r.ok, r.out)
  assert.equal(x.hub.git('gvart/tide-clock', 'branch', '--list', 'fix/clock'), '')
  assert.deepEqual((await x.uses())[0], ['changes', '/gvart/tide-clock: fix/clock', 200])
  // by the other ways to write the address, too
  assert.ok((await x.git(x.home, 'ls-remote', 'git@github.com:gvart/tide-clock.git')).ok)
})

test('a large push goes through whole', async (t) => {
  const x = await agent(t), at = await x.clone('gvart/tide-clock')
  await x.commit(at, 'big')
  writeFileSync(join(at, 'film'), randomBytes(12 * 1024 * 1024)); await x.git(at, 'add', '.'); await x.git(at, 'commit', '-qm', 'film')
  const r = await x.git(at, 'push', 'origin', 'big'); assert.ok(r.ok, r.out)
  assert.equal(x.hub.git('gvart/tide-clock', 'cat-file', '-s', 'big:film'), String(12 * 1024 * 1024))
})

test('never the main branch, a tag or a branch of somebody else, and git says why', async (t) => {
  const x = await agent(t), at = await x.clone('gvart/tide-clock'), before = x.hub.git('gvart/tide-clock', 'for-each-ref')
  await x.commit(at, 'mine')
  for (const [to, why] of [['mine:main', /nobody but your person changes main/], ['mine:master', /nobody but your person changes master/], ['mine:theirs', /not yours/], ['mine:refs/tags/v1', /no tags/], ['mine:refs/pull/1/head', /only push branches/], [':theirs', /not yours/], [':main', /nobody but your person/]] as const) {
    const r = await x.git(at, 'push', '--force', 'origin', to); assert.equal(r.ok, false, to); assert.match(r.out, why)
  }
  // one good one beside a bad one is not made either
  const r = await x.git(at, 'push', 'origin', 'mine', 'mine:main'); assert.equal(r.ok, false); assert.match(r.out, /because of the other one/)
  assert.equal(x.hub.git('gvart/tide-clock', 'for-each-ref'), before)
  // the main branch by another name
  x.hub.repos[0]!.default_branch = 'trunk'
  assert.match((await x.git(at, 'push', 'origin', 'mine:trunk')).out, /nobody but your person changes trunk/)
  assert.deepEqual(await x.uses(), [])
  // a new life is another one
  assert.ok((await x.git(at, 'push', 'origin', 'mine')).ok)
  const s = readStore(x.dir); s.connections[0]!.given[0]!.life++; saveStore(x.dir, s)
  await x.commit(at, 'mine')
  assert.match((await x.git(at, 'push', 'origin', 'mine')).out, /not yours/)
})

test('projects that were not chosen, only reading, and a rule that wants a yes', async (t) => {
  const x = await agent(t, 'alone', { projects: { 101: 'look' } })
  assert.match((await x.git(x.home, 'clone', 'https://github.com/gvart/elsewhere')).out, /no project gvart\/elsewhere/)
  // one that everybody can see is read as anybody reads it
  const open = await x.clone('gvart/open'); await x.commit(open, 'mine')
  assert.match((await x.git(open, 'push', 'origin', 'mine')).out, /not one of the projects/)
  const at = await x.clone('gvart/evoflock'); await x.commit(at, 'mine')
  assert.match((await x.git(at, 'push', 'origin', 'mine')).out, /you may only read gvart\/evoflock/)
  assert.match((await x.use('comment', { project: 'evoflock', number: 3, text: 'x' }).catch(String)), /only look/)
  const s = readStore(x.dir)
  saveStore(x.dir, { ...s, access: { all: [{ effect: 'allow', do: ['*'], on: ['*'] }, { effect: 'ask', do: ['connection:act'], on: ['*'] }], of: [] } as never })
  const c = await x.clone('gvart/tide-clock'); await x.commit(c, 'mine')
  assert.match((await x.git(c, 'push', 'origin', 'mine')).out, /cannot wait for a yes/)
})

test('nobody else gets in: another token, nothing given, an address that is not git', async (t) => {
  const x = await agent(t), base = `http://127.0.0.1:${x.relay.port}/connections/git/${x.id}`, { token } = JSON.parse(readFileSync(join(x.view, 'control', 'connect.json'), 'utf8'))
  const get = (p: string, k = token) => fetch(base + p, { headers: { authorization: `Bearer ${k}` } })
  const refs = '/gvart/tide-clock.git/info/refs?service=git-upload-pack'
  assert.equal((await get(refs)).status, 200)
  for (const k of ['nobody', WORD]) assert.equal((await get(refs, k)).status, 401)
  for (const p of ['/gvart/tide-clock.git/config', '/gvart/tide-clock.git/info/refs', '/../user', '/gvart/%2e%2e/info/refs?service=git-upload-pack']) assert.ok((await get(p)).status >= 400, p)
  await x.send({ do: 'connection-give', id: x.id, creature: 2, give: false })
  assert.equal((await get(refs)).status, 404)
  assert.deepEqual(await x.its.list(), [])
  assert.equal(existsSync(x.file), false)
})

test('a private project: it opens the pull request by itself, reads what came of it and answers', async (t) => {
  const x = await agent(t), at = await x.clone('gvart/tide-clock'), pr = { project: 'gvart/tide-clock', branch: 'fix/clock', title: 'fix: summer time', description: 'It was late.' }
  assert.deepEqual((await x.use('my_projects')).projects.map((p: any) => [p.name, p.you.slice(0, 40)]), [['gvart/evoflock', 'you may push to branches of your own; a '], ['gvart/tide-clock', 'you may push to branches of your own and']])
  await assert.rejects(x.use('open_pull_request', pr), /not a branch that you pushed/)
  await x.commit(at, 'fix/clock'); await x.git(at, 'push', 'origin', 'fix/clock')
  await assert.rejects(x.use('open_pull_request', { ...pr, branch: 'theirs' }), /not a branch that you pushed/)
  assert.equal((await x.use('open_pull_request', pr)).number, 12)
  assert.deepEqual(x.hub.sent.at(-1), { path: 'POST /repos/gvart/tide-clock/pulls', body: { title: pr.title, body: pr.description, head: 'fix/clock', base: 'main', draft: false } })
  const got = await x.use('read_pull_request', { project: 'tide-clock', number: 12 })
  assert.deepEqual([got.checks[0].state, got.on_lines[0].text], ['failure', 'Please add a test'])
  assert.equal((await x.use('comment', { project: 'tide-clock', number: 12, text: 'Done.', answers: 7 })).id, 8)
  assert.equal(x.hub.sent.at(-1)!.path, 'POST /repos/gvart/tide-clock/pulls/12/comments/7/replies')
  assert.equal((await x.use('change_pull_request', { project: 'tide-clock', number: 12, close: true })).state, 'closed')
  await assert.rejects(x.use('change_pull_request', { project: 'tide-clock', number: 13, close: true }), /not a branch that you pushed/)
  assert.equal((await x.use('read', { project: 'tide-clock', path: '/contents/README.md', form: 'raw' })).text, 'Hello\n')
  for (const path of ['/../../user', '/%2e%2e/x', 'contents', '/a#b', '/..']) await assert.rejects(x.use('read', { project: 'tide-clock', path }), /stay inside|nothing there/)
  assert.match((await x.use('find_issues', { project: 'tide-clock', words: 'late repo:other/one' })).found[0].title, /repo other\/one repo:gvart\/tide-clock/)
})

test('a public project: the pull request waits, the person reads what it is, and it is made after the yes', async (t) => {
  const x = await agent(t), at = await x.clone('gvart/evoflock')
  await x.commit(at, 'fix/clock'); assert.ok((await x.git(at, 'push', 'origin', 'fix/clock')).ok)
  const r = await x.use('open_pull_request', { project: 'evoflock', branch: 'fix/clock', title: 'fix: summer time', description: 'It was late.' })
  assert.equal(x.hub.sent.length, 0)
  const ask = (await x.person('')).asks.find((a) => a.id === r.waits)!, lines = Object.fromEntries(ask.shown!.lines.map((l) => [l.name, l.value]))
  assert.equal(ask.shown!.wants, 'open a pull request')
  assert.deepEqual(lines, { From: 'fix/clock, into main', Changes: '1 commit, 1 file, 3 lines added and 1 removed', 'See the changes': `${GITHUB.web}/gvart/evoflock/compare/main...fix/clock`, Project: 'gvart/evoflock, public', Title: 'fix: summer time', Description: 'It was late.' })
  const done = (await x.person(`/${r.waits}`, { yes: true })).ask
  assert.deepEqual([done.state, x.hub.sent.length], ['done', 1])
  assert.match(done.say!, /Pull request 12/)
  // the other way round by the person's word
  assert.equal((await x.send({ do: 'connection-change', id: x.id, set: { projects: { 101: 'alone', 100: 'ask' } } })).ok, true)
  assert.equal((await x.use('comment', { project: 'evoflock', number: 3, text: 'Hi' })).id, 8)
  assert.ok((await x.use('comment', { project: 'tide-clock', number: 3, text: 'Hi' })).waits)
  assert.deepEqual((await x.send({ do: 'connection-projects', id: x.id })).connect!.projects!.map((p) => [p.name, p.may]), [['gvart/evoflock', 'alone'], ['gvart/tide-clock', 'ask']])
})

test('a key that ended is made new, and the jobs hear of new issues', async (t) => {
  const x = await agent(t)
  assert.equal((await x.test()).say, 'It works, with 2 projects.')
  x.hub.good.clear()
  assert.equal((await x.use('read_issue', { project: 'tide-clock', number: 3 })).text, 'By an hour')
  assert.equal(x.hub.g.keys, 2)
  const r = await x.send({ do: 'connection-news', id: x.id, repo: 'gvart/tide-clock' })
  assert.deepEqual(r.connect!.news!.map((n) => [n.n, n.belongs]), [[3, true]])
  assert.equal((await x.send({ do: 'connection-add', set: { kind: 'githubapp', name: 'x', values: {} } })).ok, false)
})

test('what git sends is read as git writes it', () => {
  const o = 'a'.repeat(40), z = '0'.repeat(40), line = (s: string) => (s.length + 4).toString(16).padStart(4, '0') + s
  const b = Buffer.from(`${line(`${z} ${o} refs/heads/x\0 report-status side-band-64k`)}${line(`${o} ${z} refs/heads/y`)}0000PACK`)
  assert.deepEqual(readPush(b), { all: [{ old: z, new: o, ref: 'refs/heads/x' }, { old: o, new: z, ref: 'refs/heads/y' }], caps: ['report-status', 'side-band-64k'] })
  assert.equal(readPush(b.subarray(0, 60)), null)
  assert.throws(() => readPush(Buffer.from('zzzz')), /not what git/)
  assert.throws(() => readPush(Buffer.from(line('push-cert\0x'))), /not possible/)
  assert.deepEqual([...readReport(Buffer.from(line(`\x01${line('unpack ok\n')}${line('ok refs/heads/x\n')}${line('ng refs/heads/y no\n')}0000`)))], ['refs/heads/x'])
  assert.equal(gitAddress('/a/../info/refs'), null)
})
