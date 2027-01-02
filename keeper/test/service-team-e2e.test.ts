import { DatabaseSync } from 'node:sqlite'
// A small service from one sentence in Talk: a team writes down what it must do, builds it, tries it, puts it online, and looks after it. The service
// is a real one: it is written, tested and run here, by the same commands an agent uses. Only the models, GitHub's site and where it is deployed are pretended.
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { gitEnv } from '../../engine/src/connections.ts'
import { github } from './fixtures/github.ts'
import { faultsAt } from '../src/site-visit.ts'
import { MINUTE, teamWorld } from './fixtures/team-world.ts'
import { world as toolsWorld } from './fixtures/tools-world.ts'

const REPO = 'gvart/lend-it', SITE = 'https://lend.example.org/', run = promisify(execFile)
const freePort = async () => { const s = createServer().listen(0, '127.0.0.1'); await once(s, 'listening'); const { port } = s.address() as { port: number }; s.close(); await once(s, 'close'); return port }

/** The service as its builder writes it: first the list, then lending, which breaks on a thing that is not there. */
const STORE = `import { DatabaseSync } from 'node:sqlite'
export function open(path) {
  const db = new DatabaseSync(path)
  db.exec('CREATE TABLE IF NOT EXISTS things (id INTEGER PRIMARY KEY, name TEXT NOT NULL, of TEXT NOT NULL, lent TEXT)')
  db.exec('CREATE TABLE IF NOT EXISTS errors (n INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, text TEXT NOT NULL)')
  return {
    all: () => db.prepare('SELECT * FROM things ORDER BY id').all(),
    add: (name, of) => Number(db.prepare('INSERT INTO things (name, of) VALUES (?, ?)').run(name, of).lastInsertRowid),
    one: (id) => db.prepare('SELECT * FROM things WHERE id = ?').get(id),
    broke: (title, text) => { db.prepare('INSERT INTO errors (title, text) VALUES (?, ?)').run(title, text); db.exec('DELETE FROM errors WHERE n <= (SELECT max(n) FROM errors) - 200') },
    errors: (after) => ({ newest: db.prepare('SELECT coalesce(max(n), 0) AS n FROM errors').get().n, errors: db.prepare('SELECT * FROM errors WHERE n > ? ORDER BY n LIMIT 100').all(after) }),
    lend: (id, to) => db.prepare('UPDATE things SET lent = ? WHERE id = ?').run(to, id),
  }
}
`
const TELLS = "      if (req.method === 'GET' && req.url.startsWith('/errors?')) { const after = new URL(req.url, 'http://x').searchParams.get('after'), at = req.headers['x-evoflock-at']; return fromHome(at, after, req.headers['x-evoflock-sign']) ? say(200, store.errors(Number(after))) : say(401, { error: 'only for the home' }) }\n"
const server = (lending: string, /** the key it was told under readErrors */ key = '') => `import { createServer } from 'node:http'
import { createPublicKey, verify } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { open } from './store.js'
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => '&#' + c.charCodeAt(0) + ';')
const KEY = '${key}', now = () => (process.env.CLOCK ? Number(readFileSync(process.env.CLOCK, 'utf8')) : Date.now())
const fromHome = (at, after, sign) => Math.abs(now() - Number(at)) < 300000 && verify(null, Buffer.from(at + ' ' + after), createPublicKey({ key: Buffer.from(KEY, 'base64'), format: 'der', type: 'spki' }), Buffer.from(String(sign), 'base64'))
export function service(path) {
  const store = open(path)
  return createServer(async (req, res) => {
    const say = (status, v) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)) }
    try {
      let body = ''; for await (const c of req) body += c
      const v = body ? JSON.parse(body) : {}, lend = /^\\/things\\/(\\d+)\\/lend$/.exec(req.url)
      if (req.method === 'GET' && req.url === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end('<h1>Lend it</h1><ul>' + store.all().map((t) => '<li>' + esc(t.name) + ', from ' + esc(t.of) + (t.lent ? ', lent to ' + esc(t.lent) : '') + '</li>').join('') + '</ul>') }
      if (req.method === 'GET' && req.url === '/things') return say(200, store.all())
      if (req.method === 'POST' && req.url === '/things') return v.name && v.of ? say(201, { id: store.add(v.name, v.of) }) : say(400, { error: 'name and of are needed' })
${key ? TELLS : ''}${lending}
      say(404, { error: 'not found' })
    } catch (err) { say(500, { error: 'that failed' }); store.broke(String(err), req.method + ' ' + req.url + '\\n' + err.stack.split('\\n').slice(1, 3).join('\\n')) }
  })
}
if (process.argv[1] === import.meta.filename) service(process.env.DATA ?? ':memory:').listen(Number(process.env.PORT), '127.0.0.1')
`
const LEND = `      if (req.method === 'POST' && lend) { const t = store.one(Number(lend[1])); if (t.lent) return say(409, { error: 'lent to ' + t.lent }); store.lend(t.id, v.to); return say(200, { ...t, lent: v.to }) }`
const MENDED = LEND.replace('if (t.lent)', "if (!t) return say(404, { error: 'there is no such thing' }); if (t.lent)")
const tests = (more = '') => `import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { service } from './server.js'
const s = service(':memory:').listen(0, '127.0.0.1'); await once(s, 'listening'); s.unref()
const ask = async (path, body) => { const r = await fetch('http://127.0.0.1:' + s.address().port + path, body ? { method: 'POST', body: JSON.stringify(body) } : {}); return [r.status, await r.text()] }
test('a thing is put on the list', async () => { assert.equal((await ask('/things', { name: 'Drill', of: 'Ann' }))[0], 201); assert.match((await ask('/'))[1], /Drill, from Ann/); assert.equal((await ask('/things', {}))[0], 400) })
${more}`
const LENDS = `test('it is lent once', async () => { assert.equal((await ask('/things/1/lend', { to: 'Ben' }))[0], 200); assert.equal((await ask('/things/1/lend', { to: 'Cy' }))[0], 409) })
`
const GONE = `test('what is not there is not lent', async () => { assert.equal((await ask('/things/99/lend', { to: 'Ben' }))[0], 404) })
`

async function world(t: TestContext) {
  const now = { t: Date.UTC(2027, 0, 5, 9) }, hub = await github(t), g = hub.g, clock = { now: () => now.t, mono: () => performance.now() }
  hub.add(REPO, { private: true })
  const x = await toolsWorld(t, 'githubapp', hub.signed, 'alone', {}, { clock })
  // where it is deployed: what the main branch holds is fetched and run, its data stays
  const at = mkdtempSync(join(tmpdir(), 'deployed-')), port = await freePort(), live = { child: null as ChildProcess | null, deploys: 0 }
  const stop = async () => { const c = live.child; live.child = null; if (c && c.exitCode === null) { c.kill(); await once(c, 'exit') } }
  t.after(async () => { await stop(); rmSync(at, { recursive: true, force: true }) })
  const ask = async (path: string, body?: unknown) => { const r = await fetch(`http://127.0.0.1:${port}${path}`, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }); return { status: r.status, text: await r.text() } }
  const deploy = async () => {
    await stop()
    const to = join(at, String(++live.deploys)); mkdirSync(to)
    hub.git(REPO, '--work-tree', to, 'checkout', '-f', 'main', '--', '.')
    live.child = spawn(process.execPath, ['server.js'], { cwd: to, env: { PATH: process.env.PATH, PORT: String(port), DATA: join(at, 'things.db'), CLOCK: join(at, 'clock') }, stdio: 'ignore' })
    for (let i = 0; i < 100; i++) { if (await ask('/').then(() => true, () => false)) return; await new Promise((r) => setTimeout(r, 50)) }
  }
  g.lives = { main: () => {}, starts: () => {} }
  const look = async () => { try { const r = await ask('/'); return { ok: r.status < 500, why: `error ${r.status}` } } catch { return { ok: false, why: 'it does not answer' } } }
  const spent = { usd: 0 }
  const w = await teamWorld(t, x, now, { Evo: 3, Lena: 2, Bo: 4, Cleo: 5, Otto: 6, Pia: 7 }, { home: 3, price: () => spent.usd, outside: { every: 1e9, askEvery: 0, watch: false } as never,
    async also({ projects }) { for (const l of projects.dueLooks()) { const r = await look(); projects.looked(l.id, r.ok, r.why) } for (const l of projects.dueSites()) { const r = await look(); projects.siteLooked(l.project, l.url, r.ok, r.why) }
      for (const l of projects.dueFaults()) { writeFileSync(join(at, 'clock'), String(now.t)); projects.faultsRead(l.project, l.url, await faultsAt(l.ask.replace(SITE, `http://127.0.0.1:${port}/`), l.headers, { self: true })) } } })
  for (const creature of [4, 5, 6]) await x.send({ do: 'connection-give', id: x.id, creature, give: true })
  for (const c of [2, 4, 5, 6]) await x.send({ do: 'connection-asks', creature: c, asks: false })
  const { Bo: bo, Cleo: cleo, Otto: otto } = w.who
  type One = typeof bo
  const sh = (who: One, cwd: string, cmd: string, ...a: string[]) => run(cmd, a, { cwd, env: { PATH: process.env.PATH, HOME: who.home, GIT_CONFIG_GLOBAL: '/dev/null', ...gitEnv(who.dataDir) } as NodeJS.ProcessEnv, encoding: 'utf8' })
  const hubUse = (who: One, tool: string, inputs: object) => who.use('connection_tool', { connection: x.id, tool, inputs: { project: REPO, ...inputs }, why: 'The step asks for it.' })
  const build = async (branch: string, files: Record<string, string>, step: number) => {
    const to = join(bo.home, branch)
    await sh(bo, bo.home, 'git', 'clone', '-q', `https://github.com/${REPO}`, branch); await sh(bo, to, 'git', 'switch', '-qc', `bo/${branch}`)
    for (const [f, s] of Object.entries(files)) { mkdirSync(dirname(join(to, f)), { recursive: true }); writeFileSync(join(to, f), s) }
    await sh(bo, to, process.execPath, '--test')
    await sh(bo, to, 'git', 'add', '.'); await sh(bo, to, 'git', 'commit', '-qm', branch); await sh(bo, to, 'git', 'push', '-q', '-u', 'origin', `bo/${branch}`)
    const n = JSON.parse((await hubUse(bo, 'open_pull_request', { branch: `bo/${branch}`, title: branch, description: 'As the step asks' })).match(/\{[\s\S]*\}/)![0]).number
    await bo.use('project_step', { do: 'hand_in', step, text: `It is pull request ${n}; node --test passes.`, pull_request: `${REPO}#${n}` })
  }
  /** Gets that very branch, runs its tests, and starts it to try it by hand. */
  const check = async (branch: string, step: number, tries: (ask: (path: string, body?: unknown) => Promise<number>) => Promise<void>) => {
    const to = join(cleo.home, branch), p = await freePort()
    await sh(cleo, cleo.home, 'git', 'clone', '-q', '-b', `bo/${branch}`, `https://github.com/${REPO}`, branch)
    await sh(cleo, to, process.execPath, '--test')
    const c = spawn(process.execPath, ['server.js'], { cwd: to, env: { PATH: process.env.PATH, PORT: String(p) }, stdio: 'ignore' })
    try {
      const one = async (path: string, body?: unknown) => (await fetch(`http://127.0.0.1:${p}${path}`, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) })).status
      for (let i = 0; i < 100 && !await one('/').catch(() => 0); i++) await new Promise((r) => setTimeout(r, 50))
      await tries(one)
    } finally { c.kill(); await once(c, 'exit') }
    await cleo.use('project_check', { do: 'pass', step, text: 'Its tests pass, and I ran it and tried it by hand.', commit: (await sh(cleo, to, 'git', 'rev-parse', 'HEAD')).stdout.trim() })
  }
  const out = async (n: number, step: number) => { await hubUse(otto, 'merge_pull_request', { number: n }); await hubUse(otto, 'start_workflow', { workflow: 'deploy.yml' }); await deploy(); assert.equal((await ask('/')).status, 200); await otto.use('project_check', { do: 'pass', step, text: 'It is merged and deployed, and answers.', look_in: 2 }) }
  /** Minutes go by until each has woken and done its part. */
  async function play(acts: Partial<Record<keyof typeof w.who, () => Promise<unknown>>>, most = 15) {
    const left = { ...acts } as Record<string, () => Promise<unknown>>, told: Record<string, string> = {}, idle: string[] = []
    for (let i = 0; i < most && Object.keys(left).length; i++) {
      const at = Object.fromEntries(Object.entries(left).map(([n, act]) => [n, async () => { delete left[n]; await act() }]))
      for (const [n, said] of Object.entries(await w.minute(at))) if (!(n in at)) idle.push(`${n}: ${said}`); else told[n] = said
    }
    assert.deepEqual(Object.keys(left), [], `somebody never woke; besides: ${idle.join('\n')}`)
    return { told, idle: idle.map((l) => l.split(':')[0]) }
  }
  /** an error of another kind, as the service keeps it */
  const fails = (title: string, text: string) => { const db = new DatabaseSync(join(at, 'things.db')); db.prepare('INSERT INTO errors (title, text) VALUES (?, ?)').run(title, text); db.close() }
  return { ...w, fails, play, build, check, out, ask, live, stop, deploy, spent, hub, g, hubUse }
}

test('a service from one sentence: written down, built, put online, broken, mended, and told of in the weekly report', { timeout: 180_000, skip: process.platform === 'win32' }, async (t) => {
  const w = await world(t), { Evo: evo, Lena: lena, Pia: pia, Otto: otto } = w.who, { play, build, check, out } = w
  for (let i = 0; i < 2; i++) await w.minute()
  await w.call('POST', `/chat/rooms/${w.chat.roomWith(evo.id)}/messages`, { text: `I want a small service where the neighbours in our house lend each other things. Build it, put it online and look after it. The code goes into ${REPO}. Ask me before anything costs money.` })
  let r = await play({
    Evo: async () => {
      await evo.use('find_agents', { words: 'build a web service' })
      await evo.use('hand_over_project', { name: 'Lend it', about: 'A small service where the neighbours in our house lend each other things, built, online and looked after.', repo: REPO, endless: true, rhythm: { days: ['mon', 'wed', 'fri'], time: '09:00', zone: 'UTC', report: 'mon' }, involve: ['Ask me before anything costs money'],
        team: [{ who: 'Lena', role: 'lead' }, { who: 'Pia', role: 'product' }, { who: 'Bo', role: 'builder' }, { who: 'Cleo', role: 'checker' }, { who: 'Otto', role: 'operator' }] })
    },
    Lena: async () => {
      await lena.use('project_page', { how: 'node server.js runs it, node --test tries it.', places: [{ name: 'production', url: SITE, deploys: 'start deploy.yml', look: 'the list is there', back: 'revert the pull request and start deploy.yml' }] })
      await lena.use('project_plan', { steps: [{ title: 'Write down what the first version must do', about: 'As tickets that can be built and checked one by one.', who: 'Pia', hope: 'Everyone builds the same thing' }] })
    },
    // who turns the wish into tickets puts them on the list itself
    Pia: async () => {
      assert.match(await pia.use('project_ticket', { title: 'The list of things', about: 'Each with its name and whose it is. Done when a new one is on the page, and one without a name is refused.', hope: 'The neighbours see what there is' }), /number 2 on the list, for "Bo"/)
      await pia.use('project_ticket', { title: 'Lend a thing', about: 'Once. Done when the second one is told to whom it is lent.', hope: 'Nobody asks around' })
      await pia.use('project_step', { do: 'hand_in', step: 1, text: 'Two tickets are on the list: the list of things, then lending.' })
    },
    Cleo: () => w.who.Cleo.use('project_check', { do: 'pass', step: 1, text: 'Each can be built and checked by itself.' }),
    Bo: () => build('list', { 'server.js': server(''), 'store.js': STORE, 'server.test.js': tests(), 'package.json': '{ "type": "module" }\n' }, 2),
  })
  assert.match(r.told.Pia!, /wants you to look after what is worth building\./)
  assert.match(r.told.Bo!, /step 2, "The list of things"\. "Each with its name/)
  assert.deepEqual(r.idle, ['Cleo'], 'only who has the next one to check by now: nothing is online yet, and what was written down is not sent out')
  r = await play({ Cleo: () => check('list', 2, async (ask) => { assert.deepEqual([await ask('/things', { name: 'Ladder', of: 'Ann' }), await ask('/')], [201, 200]) }), Otto: () => out(1, 2) })
  assert.deepEqual(r.idle, [])
  // the home reads the errors of the service: its team builds that in, and nobody else has to do anything for it
  const key = / in the code\): (\S+) In node/.exec(await w.who.Bo.use('project_look', { project: 1 }))![1]!
  const PAGE = [{ name: 'production', url: SITE, deploys: 'start deploy.yml', look: 'the list is there', back: 'revert the pull request and start deploy.yml' }]
  r = await play({ Bo: () => build('lend', { 'server.js': server(LEND, key), 'server.test.js': tests(LENDS) }, 3), Cleo: () => check('lend', 3, async (ask) => { await ask('/things', { name: 'Ladder', of: 'Ann' }); assert.deepEqual([await ask('/things/1/lend', { to: 'Ben' }), await ask('/things/1/lend', { to: 'Cy' })], [200, 409]) }), Otto: async () => { assert.match(otto.prompts.at(-1)!, /Nobody hears yet when something goes wrong inside it/); await out(2, 3); await otto.use('project_page', { places: [{ ...PAGE[0]!, errors: `${SITE}errors` }] }) } })
  assert.deepEqual(r.idle, [])
  assert.deepEqual([(await w.ask('/things', { name: 'Drill', of: 'Ann' })).status, (await w.ask('/things/1/lend', { to: 'Ben' })).status], [201, 200])

  // a neighbour asks for what is not there, again and again, and the service breaks over it: that is one ticket
  const steps = async () => (await w.call('GET', '/team-projects/1')).project.steps as any[], breaks = async (times: number) => {
    for (let i = 0; i < times; i++) assert.equal((await w.ask('/things/99/lend', { to: 'Ben' })).status, 500)
  }
  assert.equal((await w.ask('/errors?after=0')).status, 401, 'nobody else reads them')
  await breaks(12)
  // within ten minutes, and as one ticket
  for (let i = 0; i < 11 && (await steps()).length < 4; i++) await w.minute()
  assert.deepEqual([(await steps()).length, (await steps()).find((s) => s.n === 4).title.slice(0, 9)], [4, 'TypeError'])
  r = await play({
    Lena: async () => { await lena.use('project_lead', { do: 'give', step: 4, who: 'Bo', text: 'It is true: a thing that is not there. It should say so.' }) },
    Bo: () => build('gone', { 'server.js': server(MENDED, key), 'server.test.js': tests(LENDS + GONE) }, 4),
    Cleo: () => check('gone', 4, async (ask) => { assert.equal(await ask('/things/99/lend', { to: 'Ben' }), 404) }), Otto: () => out(3, 4),
  })
  assert.match(r.told.Lena!, /Something came in .*step 4, "TypeError/); assert.match(r.told.Bo!, /POST \/things\/99\/lend.*It came 12 times by now.*It is true: a thing/)
  assert.deepEqual(r.idle, [])
  assert.equal((await w.ask('/things/99/lend', { to: 'Ben' })).status, 404)
  assert.match((await w.ask('/')).text, /Drill, from Ann, lent to Ben/, 'what was in it is still there')
  assert.deepEqual(await w.needs(), [], 'nothing was asked so far')

  // the person hears of the one thing they named, and of nothing else
  await play({ Lena: async () => { await lena.use('project_lead', { do: 'add', title: 'An address of its own', about: 'Short enough to say it on the stairs.', who: 'Otto', hope: 'More neighbours come' }) } })
  await play({ Otto: async () => {
    await otto.use('project_step', { do: 'take', step: 5 })
    await assert.rejects(otto.use('project_step', { do: 'ask', step: 5, text: 'Which colour do you like?' }), /decide it yourself/)
    await otto.use('project_step', { do: 'ask', step: 5, text: 'lend-it.example costs $12 a year. Shall I buy it?', rule: 1 })
  } })
  const [asked, ...more] = await w.needs()
  assert.deepEqual([more, /\$12 a year/.test(asked.text)], [[], true])
  await w.call('POST', '/team-projects/1/steps/5/answer', { text: 'No, the one we have is fine.' })
  r = await play({ Otto: async () => { await otto.use('project_step', { do: 'leave', step: 5, text: 'Our person wants no address that costs money.' }) } })
  assert.match(r.told.Otto!, /No, the one we have is fine/)

  // the days go by. Who sent things out measures them, and the week ends with a report
  const measured = new Set<number>()
  let reported = false
  for (let i = 0; i < 9 * 24 && !reported; i++) await w.minute({
    Otto: async () => { const l = [...w.who.Otto.prompts.at(-1)!.matchAll(/Look now how it did, as you sent it out: step (\d+)/g)].map((x) => Number(x[1])); for (const step of l) { measured.add(step); await otto.use('project_next', { do: 'outcome', step, helped: 'yes', learned: '1 thing is on the list, and it was lent once.' }) } },
    Lena: async () => { if (/First: your person's weekly report is due/.test(lena.prompts.at(-1)!)) { await lena.use('project_next', { do: 'report', text: 'The service is online. A drill was lent. It broke once over a thing that was not there, 12 times, and was mended within minutes.' }); reported = true } },
  }, 60 * MINUTE)
  assert.deepEqual([...measured].sort(), [2, 3, 4], 'what was only written down is not measured')
  assert.match(lena.prompts.at(-1)!, /weekly report is due, for 2027-01-05 to 2027-01-11\. 4 tried, 3 helped/)
  assert.match((await w.call('GET', `/chat/rooms/${(await w.call('GET', '/team-projects/1')).project.room}/messages`)).messages.at(-1).text, /^\*\*Weekly report: Lend it\*\*[\s\S]*It broke once/)
  assert.deepEqual(await w.needs(), [])

  // the next week costs more than it may: the team stops, and what comes in meanwhile is kept
  w.spent.usd = 11
  const p = async () => (await w.call('GET', '/team-projects/1')).project
  let stood = false
  for (let i = 0; i < 4 * 24 && !stood; i++) {
    await w.minute({ Lena: async () => { if ((await steps()).length < 6) await lena.use('project_lead', { do: 'add', title: 'Give a thing back', who: 'Bo', hope: 'The list stays true' }) }, Bo: async () => { if ((await steps()).some((s) => s.n === 6 && s.state === 'ready')) await w.who.Bo.use('project_step', { do: 'take', step: 6 }) } }, 60 * MINUTE)
    stood = (await p()).state === 'paused'
  }
  assert.deepEqual([(await p()).why, await w.needs()], ['money', []], 'it rests until its next week, and nobody is asked')
  w.fails('The disk is full', '1% left')
  for (let i = 0; i < 4; i++) await w.minute({}, 5 * MINUTE)
  assert.deepEqual([(await steps()).find((s) => s.n === 7)?.title, await w.needs()], ['The disk is full', []])
  await w.stop()
  for (let i = 0; i < 6; i++) await w.minute({}, 5 * MINUTE)
  // the service is gone meanwhile, and nobody may mend it: that the person has to know
  const gone = await w.needs()
  assert.deepEqual([gone.length, gone[0]?.what], [1, 'money']); assert.match(gone[0].text, /“Lend it” does not answer at .*what it may use this week is used up/)
  await w.deploy()
  for (let i = 0; i < 4; i++) await w.minute({}, 5 * MINUTE)
  assert.deepEqual(await w.needs(), [], 'it answers again')
  // with the next week everybody goes on where they were
  w.spent.usd = 0.1
  for (let i = 0; i < 40 && (await p()).state === 'paused'; i++) await w.minute({}, 6 * 60 * MINUTE)
  r = await play({ Lena: async () => {}, Bo: async () => { await w.who.Bo.use('project_step', { do: 'take', step: 6 }) } })
  assert.match(r.told.Lena!, /weekly report is due, for 2027-01-11 to 2027-01-18[\s\S]*To try next, in this order: 7, "The disk is full"/); assert.match(r.told.Bo!, /you can begin with step 6, "Give a thing back"/)
})
