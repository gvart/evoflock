import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gitEnv } from '../../engine/src/connections.ts'
import { github, lockedFor } from './fixtures/github.ts'
import { plain, WORD, world } from './fixtures/tools-world.ts'
import { gitAddress, readPush, readReport } from '../src/github-git.ts'
import { GITHUB } from '../src/github-app.ts'
import { keepKeysIn } from '../src/grants.ts'
import { keyFor } from '../src/seal.ts'
import { aiLine, withoutAi } from '../src/github-words.ts'
import { readStore, saveStore } from '../src/connection-store.ts'

/** An agent with a connection to a stand-in GitHub, and git as its shell has it. */
async function agent(t: TestContext, may = 'alone', more: object = {}) {
  const hub = await github(t), x = await world(t, 'githubapp', hub.signed, may, more)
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
  assert.equal((await x.git(at, 'log', '-1', '--format=%an <%ae>')).out.trim(), 'gvart <4242+gvart@users.noreply.github.com>')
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
  assert.equal(x.hub.g.keys, 1)
  // before it ends, once for all who ask at the same time, and kept over a new start
  const s = readStore(x.dir), grant = (key: string, next: string, until: number) => { s.connections[0]!.values.grant = JSON.stringify({ key, next, until }); saveStore(x.dir, s) }
  grant('SENTINEL-key-1', 'SENTINEL-next-1', Date.now() + 60_000)
  await Promise.all([1, 2].map((number) => x.use('read_issue', { project: 'tide-clock', number })))
  assert.equal(x.hub.g.keys, 2)
  const kept = join(x.w.m.root, 'github.sealed'), place = { file: kept, key: keyFor(x.dir, 'connections'), what: 'newest keys for GitHub' }
  assert.doesNotMatch(readFileSync(kept, 'utf8'), /SENTINEL/)
  keepKeysIn(null); keepKeysIn(place)
  assert.equal((await x.use('read_issue', { project: 'tide-clock', number: 3 })).number, 3)
  assert.equal(x.hub.g.keys, 2)
  // the site is away: the old one does as long as it is good, and then it is said what is missing
  x.hub.g.away = true
  grant('SENTINEL-key-2', 'SENTINEL-next-2', Date.now() + 5 * 60_000)
  assert.equal((await x.use('read_issue', { project: 'tide-clock', number: 3 })).number, 3)
  grant('SENTINEL-key-2', 'SENTINEL-next-2', Date.now() - 1)
  await assert.rejects(x.use('read_issue', { project: 'tide-clock', number: 3 }), /evoflock.com cannot be reached/)
  x.hub.g.away = false; x.hub.g.next = 'another'
  assert.match((await x.test()).say, /The sign-in at GitHub has ended/)
  x.hub.g.next = 'SENTINEL-next-2'
  const r = await x.send({ do: 'connection-news', id: x.id, repo: 'gvart/tide-clock' })
  assert.deepEqual(r.connect!.news!.map((n) => [n.n, n.belongs]), [[3, true]])
  const p = await x.send({ do: 'connection-news', id: x.id, repo: 'gvart/tide-clock', what: 'pulls' })
  assert.deepEqual([p.connect!.upTo, p.connect!.news!.map((n) => [n.number, n.from, n.into])], [12, [[12, 'fix/clock', 'main']]])
  assert.match((await x.send({ do: 'connection-news', id: x.id, repo: 'gvart/tide-clock', what: 'label', label: 'nope' })).error!, /there is no label "nope" in gvart\/tide-clock/)
  assert.equal((await x.send({ do: 'connection-add', set: { kind: 'githubapp', name: 'x', values: {} } })).ok, false)
})

test('agents work as the app Evoflock, and in the name of the person where that is set', async (t) => {
  const x = await agent(t), by = async (cwd: string) => (await x.git(cwd, 'log', '-1', '--format=%an <%ae>')).out.trim(), pr = { branch: 'fix/clock', title: 'fix: summer time', description: 'It was late.' }
  x.hub.g.app = { made: [] }
  // from here on another sign-in, so that nothing is remembered of the site before
  const s = readStore(x.dir); s.connections[0]!.values.grant = JSON.stringify({ key: 'SENTINEL-second', next: null, until: null }); x.hub.good.add('SENTINEL-second'); saveStore(x.dir, s)
  assert.ok(await x.its.list())
  const at = await x.clone('gvart/tide-clock'); await x.commit(at, 'fix/clock')
  assert.equal(await by(at), 'evoflock[bot] <99+evoflock[bot]@users.noreply.github.com>')
  assert.ok((await x.git(at, 'push', 'origin', 'fix/clock')).ok)
  assert.equal((await x.use('open_pull_request', { project: 'tide-clock', ...pr })).number, 12)
  // who is behind it stands in it, once, and stays when the agent writes it anew
  const line = 'For @gvart, made with Evoflock.', words = `It was late.\n\n---\n${line}`
  assert.equal(x.hub.sent.at(-1)!.body.body, words)
  for (const description of ['It was late.', words, words.replace('made with', 'by an agent of theirs in'), 'It was late.\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)']) { await x.use('change_pull_request', { project: 'tide-clock', number: 12, description }); assert.equal(x.hub.sent.at(-1)!.body.body, words) }
  await x.use('change_pull_request', { project: 'tide-clock', number: 12, title: 'T' }); assert.deepEqual(x.hub.sent.at(-1)!.body, { title: 'T' })
  x.hub.g.as.splice(2)
  await x.use('comment', { project: 'tide-clock', number: 12, text: 'Hi' })
  assert.deepEqual([x.hub.g.as, x.hub.g.app.made], [['app', 'app', 'app'], ['gvart/tide-clock']], 'one key for an hour')
  assert.match((await x.git(at, 'push', 'origin', 'fix/clock:main')).out, /nobody but your person changes main/)
  // what the app wrote counts as the person's own, what another program wrote does not
  assert.deepEqual((await x.send({ do: 'connection-news', id: x.id, repo: 'gvart/tide-clock' })).connect!.news!.map((n) => [n.n, n.belongs]), [[4, false], [5, true]])
  // in the name of the person: the commit, the push and the pull request
  for (const bad of [{ 100: 'x' }, { a: 'me' }, []]) assert.equal((await x.send({ do: 'connection-change', id: x.id, set: { by: bad } })).ok, false)
  assert.ok((await x.send({ do: 'connection-change', id: x.id, set: { by: { 100: 'me' } } })).ok)
  const seen = (await x.send({ do: 'connection-projects', id: x.id })).connect!
  assert.deepEqual([seen.bot, seen.projects!.map((p) => [p.name, p.by])], ['evoflock[bot]', [['gvart/evoflock', 'app'], ['gvart/tide-clock', 'me']]])
  assert.ok(await x.its.list()); x.hub.g.as.length = 0
  await x.commit(at, 'fix/clock')
  assert.equal(await by(at), 'gvart <4242+gvart@users.noreply.github.com>')
  assert.ok((await x.git(at, 'push', 'origin', 'fix/clock')).ok); await x.use('change_pull_request', { project: 'tide-clock', number: 12, description: 'Mine' })
  assert.equal(x.hub.sent.at(-1)!.body.body, 'Mine')
  const other = await x.clone('gvart/evoflock'); await x.commit(other, 'mine')
  assert.equal(await by(other), 'evoflock[bot] <99+evoflock[bot]@users.noreply.github.com>')
  assert.ok((await x.git(other, 'push', 'origin', 'mine')).ok)
  assert.deepEqual(x.hub.g.as, ['me', 'me', 'app'])
  // where the person is asked first, they read that line before they say yes
  const r = await x.use('open_pull_request', { project: 'evoflock', branch: 'mine', title: 'T', description: 'D' }), ask = (await x.person('')).asks.find((a) => a.id === r.waits)!
  assert.equal(ask.shown!.lines.find((l) => l.name === 'Last line')?.value, line)
})

test('no key of the app: without the site nothing is done in another name, and a site that makes none leaves it as it was', async (t) => {
  const x = await agent(t), at = await x.clone('gvart/tide-clock'), say = () => x.use('comment', { project: 'tide-clock', number: 3, text: 'Hi' })
  await x.commit(at, 'mine'); assert.ok((await x.git(at, 'push', 'origin', 'mine')).ok); await say()
  assert.deepEqual(x.hub.g.as, ['me', 'me'])
  x.hub.g.app = { made: [], no: 403 }
  await assert.rejects(say(), /may not work in gvart\/tide-clock under its own name.*in their name, on the page of this connection/)
  x.hub.g.app.no = 502; await assert.rejects(say(), /only it can give you the key/)
  x.hub.g.away = true; await assert.rejects(say(), /only it can give you the key/)
  assert.match((await x.git(at, 'push', 'origin', 'mine:mine2')).out, /only it can give you the key/)
  assert.deepEqual(x.hub.g.as, ['me', 'me'])
  // a key that GitHub takes no more is asked for anew, once
  x.hub.g.away = false; delete x.hub.g.app.no; await say(); x.hub.good.delete('SENTINEL-app-100-1'); await say()
  assert.deepEqual([x.hub.g.app.made.length, x.hub.g.as.at(-1)], [2, 'app'])
})

test('no model is named at GitHub: a commit that does it is not pushed, and texts go without such lines', async (t) => {
  const x = await agent(t), at = await x.clone('gvart/tide-clock'), say = (m: string) => x.git(at, 'commit', '-q', '--amend', '-m', m)
  await x.commit(at, 'fix/clock'); await x.commit(at, 'fix/clock')
  for (const m of ['Say more\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>', 'Say more\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)', 'Say more\n\nCo-authored-by: Codex <codex@openai.com>']) {
    await say(m)
    const r = await x.git(at, 'push', 'origin', 'fix/clock')
    assert.equal(r.ok, false); assert.match(r.out, /commit [0-9a-f]{7} says ".*(Claude|Codex).*take such lines out/)
    assert.match(r.out, new RegExp((await x.git(at, 'rev-parse', '--short=7', 'HEAD')).out.trim()))
  }
  assert.equal(x.hub.git('gvart/tide-clock', 'branch', '--list', 'fix/clock'), '', 'nothing of it went on')
  await say('Say more\n\nCo-authored-by: Claude Dupont <claude@example.org>'); const r = await x.git(at, 'push', 'origin', 'fix/clock'); assert.ok(r.ok, r.out)
  // many at once, which git writes as changes of one another, and large files behind them
  for (let i = 0; i < 40; i++) await x.git(at, 'commit', '-q', '--allow-empty', '-m', `Step ${i}\n\n${'The same long words as before. '.repeat(40)}${i === 7 ? '\n\nCo-Authored-By: Claude <noreply@anthropic.com>' : ''}`)
  writeFileSync(join(at, 'film'), randomBytes(3 * 1024 * 1024)); await x.git(at, 'add', '.'); await x.git(at, 'commit', '-qm', 'film'); await x.git(at, 'gc', '-q', '--aggressive')
  assert.match((await x.git(at, 'push', 'origin', 'fix/clock')).out, /take such lines out/)
  await x.use('comment', { project: 'tide-clock', number: 3, text: 'Done.\n\nGenerated with Claude Code' }); assert.equal(x.hub.sent.at(-1)!.body.body, 'Done.')
})

test('which lines name a model', () => {
  for (const l of ['Co-Authored-By: Claude <noreply@anthropic.com>', 'co-authored-by: Claude Sonnet 5 <x@y.z>', 'Co-authored-by: Copilot <1+Copilot@users.noreply.github.com>', 'Assisted-by: Gemini', 'Claude-Session: https://claude.ai/code/x', '_Generated by [Claude Code](https://claude.ai/code)_', 'Made with ChatGPT', 'Written by an AI']) assert.equal(aiLine(`Fix it\n\n${l}`), l)
  for (const l of ['Co-authored-by: Claude Dupont <claude@example.org>', 'Co-authored-by: Ann <ann@example.org>', 'Add Claude as a model', 'The list is generated by a script', 'Made with care', 'feat: sign in to Gemini']) assert.equal(aiLine(l), null, l)
  assert.equal(withoutAi('A\n\nB\n\n---\nGenerated with Claude Code\n'), 'A\n\nB'); assert.equal(withoutAi('A \n\n\n\nB'), 'A \n\n\n\nB')
})

test('what git sends is read as git writes it', () => {
  const o = 'a'.repeat(40), z = '0'.repeat(40), line = (s: string) => (s.length + 4).toString(16).padStart(4, '0') + s
  const b = Buffer.from(`${line(`${z} ${o} refs/heads/x\0 report-status side-band-64k`)}${line(`${o} ${z} refs/heads/y`)}0000PACK`)
  assert.deepEqual(readPush(b), { all: [{ old: z, new: o, ref: 'refs/heads/x' }, { old: o, new: z, ref: 'refs/heads/y' }], caps: ['report-status', 'side-band-64k'], end: b.length - 4 })
  assert.equal(readPush(b.subarray(0, 60)), null)
  assert.throws(() => readPush(Buffer.from('zzzz')), /not what git/)
  assert.throws(() => readPush(Buffer.from(line('push-cert\0x'))), /not possible/)
  assert.deepEqual([...readReport(Buffer.from(line(`\x01${line('unpack ok\n')}${line('ok refs/heads/x\n')}${line('ng refs/heads/y no\n')}0000`)))], ['refs/heads/x'])
  assert.equal(gitAddress('/a/../info/refs'), null)
})

test('signing in: what comes back opens only here and once, the same account stays one connection, another is a second one', async (t) => {
  const x = await agent(t), begin = async (more: object = {}) => { const r = await x.send({ do: 'connection-github', origin: 'http://evoflock.local:8080', ...more }); assert.ok(r.ok, r.error); return { state: r.connect!.state!, u: new URL(r.connect!.url!) } }
  const end = (u: URL, v: object) => x.w.m.s.handle({ do: 'connection-signed', address: lockedFor(u, v) })
  const as = (login: string, id: number, key: string) => ({ login, id, choose: `${GITHUB.web}/apps/evoflock/installations/new`, grant: { key, next: null, until: null } })
  const a = await begin()
  assert.equal(a.u.pathname, '/connect/github')
  assert.equal(a.u.searchParams.get('back'), 'http://evoflock.local:8080/auth/github')
  assert.equal((await x.send({ do: 'connection-github-state', state: a.state })).connect!.made, null)
  // what was locked for another time, or changed on the way, does not open
  const b = await begin(), other = lockedFor(b.u, as('northwind', 5, 'SENTINEL-n')).replace(b.state, a.state)
  assert.match((await x.w.m.s.handle({ do: 'connection-signed', address: other })).error!, /not complete/)
  let r = await end(a.u, as('northwind', 5, 'SENTINEL-n')); assert.ok(r.ok, r.error); plain(r)
  assert.equal(r.connect!.about!.name, 'northwind')
  assert.equal((await x.send({ do: 'connection-github-state', state: a.state })).connect!.made, r.connect!.about!.id)
  assert.match((await end(a.u, as('northwind', 5, 'SENTINEL-n'))).error!, /connected already/)
  // the account that is there already is signed in anew, with all that was set
  r = await end(b.u, as('gvart', 4242, 'SENTINEL-key-0')); assert.equal(r.connect!.about!.id, x.id)
  const l = (await x.send({ do: 'connection-list' })).connect!.connections!
  assert.deepEqual(l.map((c) => [c.name, c.who, c.values.grant]), [['It', [2], { set: true, end: null }], ['northwind', [], { set: true, end: null }]])
  // on its page another account does not take the place of this one
  assert.match((await end((await begin({ id: x.id })).u, as('northwind', 5, 'SENTINEL-n'))).error!, /connected already as northwind/)
  assert.match((await end((await begin({ id: x.id })).u, as('third', 6, 'SENTINEL-n'))).error!, /for gvart/)
  const no = await begin()
  assert.match((await x.send({ do: 'connection-signed', address: `http://x/auth/github?error=access_denied&state=${no.state}` })).error!, /said no/)
  assert.match((await x.send({ do: 'connection-github-state', state: no.state })).connect!.told!, /said no/)
  for (const address of ['http://x/auth/github?state=nobody&box=x', 'http://x/auth/github?box=x', `http://x/auth/github?state=${no.state}`]) assert.equal((await x.send({ do: 'connection-signed', address })).ok, false)
})

// ---- what a team sends out
const SHA = 'a'.repeat(40)
/** What the home's projects tell the relay, through the helper: creature 2, in its first life, is who the test's agent is. */
const tells = async (x: { send(c: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> }, d: object) => { const r = await x.send({ do: 'project-delivery', set: d }); assert.equal(r.ok, true, r.error) }
const me = { creature: 2, life: 1 }

test('only what somebody else checked is merged, at the commit that was checked, and only by whoever it came to', async (t) => {
  const x = await agent(t), pr = { project: 'gvart/tide-clock', number: 20 }
  x.hub.g.pulls[20] = { sha: SHA }
  // right after a start nobody knows yet: that is no "not checked", or checked work would be sent back
  await assert.rejects(x.use('merge_pull_request', pr), /only just started.*Try again/)
  await tells(x, { passes: [], undo: [], operators: [] })
  await assert.rejects(x.use('merge_pull_request', pr), /was not checked for you to send out.*Nobody merges their own work/)
  // nobody but the home says what was checked
  assert.equal((await fetch(`http://127.0.0.1:${x.relay.port}/delivery`, { method: 'PUT', headers: { authorization: 'Bearer wrong' }, body: '{}' })).status, 401)
  await tells(x, { passes: [{ ...pr, repo: 'gvart/tide-clock', commit: SHA, creature: 3, life: 1 }, { repo: 'gvart/tide-clock', number: 20, commit: 'short', ...me }], undo: [], operators: [] })
  await assert.rejects(x.use('merge_pull_request', pr), /was not checked for you/, 'it came to another one, and a commit that is not whole counts for nothing')
  await tells(x, { passes: [{ repo: 'gvart/tide-clock', number: 20, commit: SHA, ...me }], undo: [], operators: [] })
  // something was pushed after the check
  x.hub.g.pulls[20] = { sha: 'b'.repeat(40) }
  await assert.rejects(x.use('merge_pull_request', pr), /changed since it was checked: it was checked at aaaaaaaaaaaa and is at bbbbbbbbbbbb now.*checked again/)
  x.hub.g.pulls[20] = { sha: SHA, checks: [['tests', 'failure'], ['lint', 'success']] }
  await assert.rejects(x.use('merge_pull_request', pr), /its checks failed: tests\. Send the step back/)
  // what fails in the main branch too is no reason to hold it up, once somebody compared; one check more that fails is
  x.hub.g.main = [['tests', 'success']]
  await assert.rejects(x.use('merge_pull_request', { ...pr, failed_before: true }), /its checks failed: tests\. Send the step back/, 'a word of its own is not enough')
  x.hub.g.main = [['tests', 'failure']]
  await assert.rejects(x.use('merge_pull_request', pr), /The same fail in main already.*Compare the two logs.*failed_before/)
  x.hub.g.pulls[20] = { sha: SHA, checks: [['tests', 'failure'], ['lint', 'failure']] }
  await assert.rejects(x.use('merge_pull_request', { ...pr, failed_before: true }), /its checks failed: tests, lint\. Send the step back/)
  x.hub.g.main = null
  x.hub.g.pulls[20] = { sha: SHA, checks: [['tests', 'in_progress']] }
  await assert.rejects(x.use('merge_pull_request', pr), /its checks still run: tests\. Rest/)
  x.hub.g.pulls[20] = { sha: SHA, base: 'release' }
  await assert.rejects(x.use('merge_pull_request', pr), /only what goes into main/)
  x.hub.g.pulls[20] = { sha: SHA }
  await assert.rejects(x.use('merge_pull_request', { ...pr, method: 'force' }), /squash, merge or rebase/)
  const done = await x.use('merge_pull_request', pr)
  assert.deepEqual([done.merged, done.into], [true, 'main'])
  assert.deepEqual(x.hub.sent.at(-1), { path: 'PUT /repos/gvart/tide-clock/pulls/20/merge', body: { sha: SHA, merge_method: 'squash' } })
  assert.equal((await x.use('merge_pull_request', pr)).note, 'it was merged already')
  // what was built and checked after that is not in it, and nobody must take it for sent out
  await tells(x, { passes: [{ repo: 'gvart/tide-clock', number: 20, commit: 'c'.repeat(40), ...me }], undo: [], operators: [] })
  await assert.rejects(x.use('merge_pull_request', pr), /was merged before.*takes a new pull request/)
  assert.deepEqual((await x.uses()).filter((u) => u[0] === 'changes').map((u) => u[2]), [200, 200], 'what was refused changed nothing')
})

test('in a public project that was handed over, only the pull request waits for a yes', async (t) => {
  const x = await agent(t), repo = 'gvart/evoflock', pr = { project: repo, number: 20 }, handed = [{ repo, ...me }], waits = async (tool: string, a: object) => { const r = await x.use(tool, a); return r.waits !== undefined }
  const d = { passes: [{ repo, number: 20, commit: SHA, ...me }], undo: [{ repo, number: 20, ...me }], operators: [me], handed }
  await tells(x, d)
  assert.match(JSON.stringify(await x.use('my_projects', {})), /gvart\/evoflock[^}]*waits for a yes from your person\. It was handed to your team/)
  // one that no agent here made was never shown to its person
  x.hub.g.pulls[20] = { sha: SHA }
  assert.equal(await waits('merge_pull_request', pr), true)
  assert.equal(await waits('start_workflow', { project: repo, workflow: 'deploy.yml', branch: 'mine' }), true, 'another branch was checked by nobody')
  assert.equal(await waits('start_workflow', { project: repo, workflow: 'deploy.yml' }), false)
  assert.equal(await waits('open_issue', { project: repo, title: 'A', text: 'B' }), true)
  // for the others, and where nobody handed it over, it stays as it was
  await tells(x, { ...d, handed: [{ repo, creature: 3, life: 1 }, { repo: 'gvart/other', ...me }] })
  assert.equal(await waits('start_workflow', { project: repo, workflow: 'deploy.yml' }), true)
})

test('a public project asks its person before a merge, and a workflow is started only by whoever sends things out', async (t) => {
  const x = await agent(t), pr = { project: 'gvart/evoflock', number: 20 }
  x.hub.g.pulls[20] = { sha: SHA }
  await tells(x, { passes: [{ repo: 'gvart/evoflock', number: 20, commit: SHA, ...me }], undo: [], operators: [] })
  const { waits } = await x.use('merge_pull_request', pr)
  const ask = (await x.person('')).asks.find((a) => a.id === waits)!
  assert.match(JSON.stringify(ask.shown), /Checked at.*aaaaaaaaaaaa/)
  const run = { project: 'gvart/tide-clock', workflow: 'deploy.yml', inputs: '{"environment":"staging"}' }
  await assert.rejects(x.use('start_workflow', run), /only whoever sends things out in a team/)
  await tells(x, { passes: [], undo: [], operators: [me] })
  await assert.rejects(x.use('start_workflow', { ...run, workflow: '../x.yml' }), /name of its file/)
  await assert.rejects(x.use('start_workflow', { ...run, inputs: '[1]' }), /names with texts/)
  assert.equal((await x.use('start_workflow', run)).started, 'deploy.yml')
  assert.deepEqual(x.hub.sent.at(-1), { path: 'POST /repos/gvart/tide-clock/actions/workflows/deploy.yml/dispatches', body: { ref: 'main', inputs: { environment: 'staging' } } })
  // the same once more is taken for a mistake, whoever asks; with other inputs, or on purpose, it is another one
  const sent = () => x.hub.sent.filter((s) => s.path.endsWith('/dispatches')).length
  await assert.rejects(x.use('start_workflow', { ...run, inputs: '{ "environment": "staging" }' }), /was started before at this very commit/)
  assert.equal(sent(), 1)
  await x.use('start_workflow', { ...run, inputs: '{"environment":"production"}' })
  await x.use('start_workflow', { ...run, again: true })
  assert.equal(sent(), 3)
})

test('anyone in the team takes back what went out: a pull request undoes it and is merged at once, or as soon as GitHub lets it', async (t) => {
  const x = await agent(t), pr = { project: 'gvart/tide-clock', number: 20 }
  x.hub.g.pulls[20] = { sha: SHA, merged: true }
  await tells(x, { passes: [], undo: [], operators: [] })
  await assert.rejects(x.use('revert_pull_request', pr), /went out through a team you are in/)
  await tells(x, { passes: [], undo: [{ repo: 'gvart/tide-clock', number: 20, ...me }], operators: [] })
  const r = await x.use('revert_pull_request', { ...pr, why: 'The page shows an error.' })
  assert.deepEqual([r.taken_back, r.by, r.merged], [20, 21, true])
  assert.deepEqual(x.hub.sent.slice(-3).map((s) => s.path), ['POST /graphql', 'POST /repos/gvart/tide-clock/issues/21/comments', 'PUT /repos/gvart/tide-clock/pulls/21/merge'])
  assert.equal(x.hub.sent.at(-3)!.body.variables.id, 'PR_20')
  assert.equal(x.hub.sent.at(-3)!.body.variables.body, 'Reverts #20')
  // one that is not merged has nothing to take back
  x.hub.g.pulls[30] = { sha: SHA }
  await tells(x, { passes: [], undo: [{ repo: 'gvart/tide-clock', number: 30, ...me }], operators: [] })
  await assert.rejects(x.use('revert_pull_request', { ...pr, number: 30 }), /was not merged/)
  // GitHub wants its checks first: then it can be merged later without a check of its own, and by nobody else
  x.hub.g.pulls[30] = { sha: SHA, merged: true, held: 'Required status check "tests" is expected.' }
  const late = await x.use('revert_pull_request', { ...pr, number: 30 })
  assert.deepEqual([late.by, late.merged], [31, false])
  assert.match(late.note, /does not merge it yet.*merge_pull_request/)
  delete x.hub.g.pulls[31]!.held
  assert.equal((await x.use('merge_pull_request', { ...pr, number: 31 })).merged, true)
})
