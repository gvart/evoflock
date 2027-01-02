// A team that looks after a program, from one sentence in Talk over a pull request that breaks the site, and the way back, to an error that
// is reported from outside. Only the models, GitHub's site and the page on the internet are pretended; git is the real one.
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gitEnv } from '../../engine/src/connections.ts'
import { github } from './fixtures/github.ts'
import { teamWorld } from './fixtures/team-world.ts'
import { world as toolsWorld } from './fixtures/tools-world.ts'

const REPO = 'gvart/tide-clock', SITE = 'https://tide.example.org/'

/** Evo looks after the home; Lena leads, Bo builds, Cleo checks and Otto sends things out. All four reach the project at GitHub. */
async function world(t: TestContext, o: { private?: boolean; /** what comes in from GitHub is looked for so often, in ms */ looks?: number } = {}) {
  const now = { t: Date.now() }, hub = await github(t), clock = { now: () => now.t, mono: () => performance.now() }
  hub.add(REPO, { private: o.private ?? true })
  const x = await toolsWorld(t, 'githubapp', hub.signed, 'alone', {}, { clock })
  /** the site shows what is in the main branch, and is down when that says so */
  const site = { up: true, deploys: 0, looks: 0, /** it is deployed only by a workflow that somebody starts */ byHand: false, started: [] as string[] }, g = hub.g
  let run = 100
  const live = (repo: string, commit: string) => {
    const ok = !/BROKEN/.test(hub.git(repo, 'show', `${commit}:README.md`)); site.up = ok; site.deploys++
    g.runs[++run] = { name: 'Deploy', status: 'completed', conclusion: ok ? 'success' : 'failure', run_attempt: 1, updated_at: new Date(now.t).toISOString(), head_branch: 'main', head_sha: commit, html_url: `https://github.com/${repo}/actions/runs/${run}`, actor: { login: 'gvart' }, head_repository: { full_name: repo }, repository: { full_name: repo }, head_commit: { message: 'A change' } }
  }
  g.lives = {
    main: (repo, commit) => { if (!site.byHand) live(repo, commit) },
    starts: (_file, body) => { site.started.push(body.ref); if (site.byHand) live(REPO, hub.git(REPO, 'rev-parse', 'main')) },
  }
  const w = await teamWorld(t, x, now, { Evo: 3, Lena: 2, Bo: 4, Cleo: 5, Otto: 6 }, { home: 3, outside: { every: o.looks ?? 1e9, askEvery: 0, watch: false } as never,
    async also({ projects }) { for (const l of projects.dueLooks()) { assert.equal(l.url, SITE); site.looks++; projects.looked(l.id, site.up, site.up ? '' : 'error 500') } for (const l of projects.dueSites()) projects.siteLooked(l.project, l.url, site.up, site.up ? '' : 'error 500') } })
  for (const creature of [4, 5, 6]) await x.send({ do: 'connection-give', id: x.id, creature, give: true })
  for (const c of [2, 4, 5, 6]) await x.send({ do: 'connection-asks', creature: c, asks: false })
  const { Evo: evo, Lena: lena, Bo: bo, Cleo: cleo, Otto: otto } = w.who
  const git = (who: typeof bo, ...a: string[]) => promisify(execFile)('git', ['-C', who.home, ...a], { env: { PATH: process.env.PATH, HOME: who.home, GIT_CONFIG_GLOBAL: '/dev/null', ...gitEnv(who.dataDir) } as NodeJS.ProcessEnv, encoding: 'utf8' })
  const hubUse = async (who: typeof bo, tool: string, inputs: object) => who.use('connection_tool', { connection: x.id, tool, inputs: { project: REPO, ...inputs }, why: 'The step asks for it.' })
  /** Minutes go by until each of these has woken and done its part. `told`: what each was told then; `idle`: who woke besides, with nothing to do here. */
  async function play(acts: Partial<Record<'Evo' | 'Lena' | 'Bo' | 'Cleo' | 'Otto', () => Promise<unknown>>>, most = 12) {
    const left = { ...acts }, told: Record<string, string> = {}, idle: string[] = []
    for (let i = 0; i < most && Object.keys(left).length; i++) {
      const at = Object.fromEntries(Object.entries(left).map(([n, act]) => [n, async () => { delete left[n as 'Bo']; await act!() }]))
      for (const [n, said] of Object.entries(await w.minute(at))) if (!(n in at)) idle.push(`${n}: ${said}`); else told[n] = said
    }
    assert.deepEqual(Object.keys(left), [], 'somebody never woke')
    return { told, idle }
  }
  const quiet = async (n: number) => { for (let i = 0; i < n; i++) assert.deepEqual(Object.keys(await w.minute()), [], `nobody has anything to do after ${i} minutes`) }
  const build = async (branch: string, file: string, text: string, step: number) => {
    const at = join(bo.home, branch)
    await git(bo, 'clone', '-q', `https://github.com/${REPO}`, branch); await git(bo, '-C', at, 'switch', '-qc', `bo/${branch}`); writeFileSync(join(at, file), text); await git(bo, '-C', at, 'add', '.'); await git(bo, '-C', at, 'commit', '-qm', branch); await git(bo, '-C', at, 'push', '-q', '-u', 'origin', `bo/${branch}`)
    const r = JSON.parse((await hubUse(bo, 'open_pull_request', { branch: `bo/${branch}`, title: branch, description: 'As the step asks' })).match(/\{[\s\S]*\}/)![0])
    await bo.use('project_step', { do: 'hand_in', step, text: `It is pull request ${r.number}.`, pull_request: `${REPO}#${r.number}` })
  }
  const pass = async (n: number, step: number) => cleo.use('project_check', { do: 'pass', step, text: 'I read it and tried it.', commit: g.pulls[n]!.sha })
  const out = async (n: number, step: number) => { await hubUse(otto, 'merge_pull_request', { number: n }); await otto.use('project_check', { do: 'pass', step, text: 'It is merged, and the page answers.' }) }
  return { ...w, play, quiet, build, pass, out, x, hub, g, site, evo, lena, bo, cleo, otto, git, hubUse }
}

const names = (x: { idle: string[] }) => x.idle.map((l) => l.split(':')[0])
const TEAM = [{ who: 'Lena', role: 'lead' }, { who: 'Bo', role: 'builder' }, { who: 'Cleo', role: 'checker' }, { who: 'Otto', role: 'operator' }]

test('a team takes over a project and keeps it running', { timeout: 120_000, skip: process.platform === 'win32' }, async (t) => {
  const w = await world(t), { evo, lena, otto, hubUse, site, play, quiet, build, pass, out } = w
  for (let i = 0; i < 2; i++) await w.minute()
  await w.call('POST', `/chat/rooms/${w.chat.roomWith(evo.id)}/messages`, { text: `I have a project at GitHub, ${REPO}. Keep it running and make it better.` })
  let r = await play({
    Evo: async () => {
      assert.match(await evo.use('find_agents', { words: 'code' }), /Lena \(lives here\)[\s\S]*Otto \(lives here\)/, 'it shares no room with any of them, and puts the team together from all')
      await evo.use('hand_over_project', { name: 'The tide clock', about: 'Keep it running and make it better.', repo: REPO, endless: true, rhythm: { days: ['mon'], time: '09:00', zone: 'UTC', report: 'mon' }, team: TEAM })
    },
    Lena: async () => {
      await lena.use('project_page', { how: 'README.md is the whole site. A merge deploys it.', places: [{ name: 'production', url: SITE, deploys: 'by itself after a merge', look: 'it answers', back: 'revert the pull request' }], errors: 'Sentry, project tide' })
      await lena.use('project_plan', { steps: [{ title: 'Show summer time', about: 'The clock is an hour late.', who: 'Bo', hope: 'The clock is right in summer' }, { title: 'A darker page', who: 'Bo', hope: 'Nobody is blinded at night' }] })
    },
    Bo: () => build('summer', 'README.md', 'Summer time BROKEN\n', 1), Cleo: () => pass(1, 1), Otto: () => out(1, 1),
  })
  // whoever plans knows where the code is, who does what, and that nobody has to say yes
  assert.match(r.told.Lena!, /Its code: github\.com\/gvart\/tide-clock/); assert.match(r.told.Lena!, /they are told, not asked/); assert.match(r.told.Lena!, /"Bo" builds, "Cleo" checks, "Otto" sends out/)
  assert.match(r.told.Lena!, /begins by itself as soon as you have made it/); assert.doesNotMatch(r.told.Lena!, /before anything begins\./)
  assert.match(r.told.Cleo!, /\*\*Show summer time\*\* is built and goes to its check \(step 1\)/)
  assert.deepEqual([names(r), site.up], [[], false], 'nobody is woken without something to do')

  // the deploy broke the page. It is said first and undone then, as it comes to mind: both orders work
  r = await play({ Otto: async () => {
    await otto.use('project_check', { do: 'take_back', step: 1, text: 'The page answers with an error since it went out.' })
    await hubUse(otto, 'revert_pull_request', { number: 1, why: 'The page answers with an error.' })
  } })
  assert.match(r.told.Otto!, /does not answer since this went out: error 500\. It went out as pull request gvart\/tide-clock#1/)
  assert.deepEqual([names(r), site.up], [['Bo'], true], 'who builds was given the next step meanwhile')
  r = await play({ Bo: async () => { await assert.rejects(w.bo.use('project_step', { do: 'hand_in', step: 1, text: 'The same again.', pull_request: `${REPO}#1` }), /was taken back.*Open a new one/); await build('summer-again', 'README.md', 'Summer time\n', 1) }, Cleo: () => pass(3, 1), Otto: () => out(3, 1) })
  assert.match(r.told.Bo!, /was out as the pull request gvart\/tide-clock#1 and was taken back.*hand in a new pull request/)
  // the step that lay there while the other one was mended is not forgotten
  r = await play({ Bo: () => build('dark', 'README.md', 'Summer time\nDark\n', 2), Cleo: () => pass(4, 2), Otto: () => out(4, 2) })
  r = await play({ Lena: async () => {} })
  assert.match(r.told.Lena!, /Nothing is left on the list/)
  await quiet(40)

  // an error that visitors met comes in from outside
  const { start, key } = await w.call('POST', '/starts', { kind: 'call', name: 'Sentry', text: 'An error that visitors met.', who: lena.id, project: 1 })
  const sent = await fetch(`${w.base}/api/call/${start.id}`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ title: 'TypeError: tide is undefined', text: 'clock.js:12, 14 visitors in an hour' }) })
  assert.equal(sent.status, 202)
  r = await play({ Lena: async () => { await lena.use('project_lead', { do: 'give', step: 3, who: 'Bo', text: 'It is true. Mend it.' }) }, Bo: () => build('tide', 'clock.js', 'let tide = 1\n', 3), Cleo: () => pass(5, 3), Otto: () => out(5, 3) })
  assert.match(r.told.Lena!, /Something came in/); assert.doesNotMatch(r.told.Lena!, /It is time to go on/, 'one thing is told once')
  assert.match(r.told.Bo!, /clock\.js:12, 14 visitors in an hour.*It is true\. Mend it/)
  await play({ Lena: async () => {} })
  await quiet(40)

  // long after anything went out the page is gone: who sends things out is woken, then who is in charge, and nobody again and again
  site.up = false
  r = await play({ Otto: async () => {} }, 15)
  assert.match(r.told.Otto!, /has not answered since .*error 500\. What went out last: step 3, pull request gvart\/tide-clock#5/)
  r = await play({ Lena: async () => {} }, 20)
  assert.match(r.told.Lena!, /has not answered since/); assert.deepEqual(names(r), [])
  await quiet(90)
  site.up = true
  for (let i = 0; i < 70; i++) await w.minute()
  const log = (await w.call('GET', '/team-projects/1/log')).log.map((x: any) => x.what)
  assert.deepEqual(['taken back', 'came in', 'down', 'answers again'].filter((x) => !log.includes(x)), [])
  assert.deepEqual(await w.needs(), [], 'the person was asked nothing at all')
})

test('a team builds a new idea, and is still there when the last step breaks', { timeout: 120_000, skip: process.platform === 'win32' }, async (t) => {
  const w = await world(t), { evo, lena, otto, hubUse, site, play, quiet, build, pass, projects } = w, state = () => projects.list()[0]!.state
  // here somebody has to start the workflow that puts it online
  site.byHand = true
  const deploy = () => hubUse(otto, 'start_workflow', { workflow: 'deploy.yml' }), out = async (n: number, step: number) => { await hubUse(otto, 'merge_pull_request', { number: n }); await deploy(); assert.equal(site.up, true); await otto.use('project_check', { do: 'pass', step, text: 'It is online.' }) }
  for (let i = 0; i < 2; i++) await w.minute()
  await w.call('POST', `/chat/rooms/${w.chat.roomWith(evo.id)}/messages`, { text: `I want a small page where people book a table, built and put online. The code goes into ${REPO}.` })
  let r = await play({
    Evo: async () => { await evo.use('hand_over_project', { name: 'Book a table', about: 'A small page where people book a table.', repo: REPO, team: TEAM }) },
    Lena: async () => {
      await lena.use('project_page', { how: 'README.md is the page.', places: [{ name: 'production', url: SITE, deploys: 'start deploy.yml' }] })
      await lena.use('project_plan', { steps: [{ title: 'The page', who: 'Bo' }, { title: 'Booking', who: 'Bo' }], gives: 'A page where people book a table' })
    },
    Bo: () => build('page', 'README.md', 'A page BROKEN\n', 1), Cleo: () => pass(1, 1),
    // merged, and the deploy fails: back to who built it, and the main branch as it was
    Otto: async () => { await hubUse(otto, 'merge_pull_request', { number: 1 }); await deploy(); assert.equal(site.up, false); await otto.use('project_check', { do: 'send_back', step: 1, text: 'The deploy failed.' }); await hubUse(otto, 'revert_pull_request', { number: 1 }); await deploy() },
  })
  assert.match(r.told.Lena!, /begins by itself as soon as you have made it/)
  assert.deepEqual([names(r), site.up], [[], true])
  r = await play({ Bo: () => build('page2', 'README.md', 'A page\n', 1), Cleo: () => pass(3, 1), Otto: () => out(3, 1) })
  assert.match(r.told.Bo!, /gvart\/tide-clock#1 passed the check before: if it was merged already, that one is over/)
  r = await play({ Bo: () => build('booking', 'README.md', 'A page\nBook\n', 2), Cleo: () => pass(4, 2), Otto: () => out(4, 2) })
  // the last step is out, and the team stays until that held
  assert.equal(state(), 'running')
  site.up = false
  r = await play({ Otto: async () => { await hubUse(otto, 'revert_pull_request', { number: 4 }); await otto.use('project_check', { do: 'take_back', step: 2, text: 'The page is gone.' }) } })
  assert.match(r.told.Otto!, /pull request gvart\/tide-clock#4/)
  // the way back did not arrive: nobody started the workflow. That is seen too
  r = await play({ Otto: deploy, Lena: async () => {} })
  assert.match(r.told.Otto!, /does not answer although this was taken back/); assert.doesNotMatch(r.told.Otto!, /step 1/, 'what went out before is not taken for the cause')
  assert.deepEqual(names(r), ['Bo'])
  assert.equal(site.up, true)
  r = await play({ Bo: () => build('booking2', 'README.md', 'A page\nBook it\n', 2), Cleo: () => pass(6, 2), Otto: () => out(6, 2) }, 20)
  assert.equal(state(), 'running')
  r = await play({ Lena: async () => { await lena.use('say', { room: 'Book a table', text: `The page is online: ${SITE}` }) } }, 20)
  assert.match(r.told.Lena!, /All steps of .* are done\. Your person handed it over.*tell them now/)
  assert.deepEqual([state(), names(r)], ['done', []])
  await quiet(30)
  assert.deepEqual(await w.needs(), [], 'the person was asked nothing at all')
})

test('in a public project the person says yes to the pull request, and to nothing after it', { timeout: 120_000, skip: process.platform === 'win32' }, async (t) => {
  const w = await world(t, { private: false }), { evo, lena, bo, otto, g, site, play, pass, hubUse, git } = w
  for (let i = 0; i < 2; i++) await w.minute()
  await w.call('POST', `/chat/rooms/${w.chat.roomWith(evo.id)}/messages`, { text: 'My tide clock is at GitHub. Keep it running and make it better.' })
  await play({
    Evo: async () => { await evo.use('hand_over_project', { name: 'The tide clock', about: 'Keep it running.', repo: REPO, endless: true, rhythm: { days: ['mon'], time: '09:00', zone: 'UTC', report: 'mon' }, team: TEAM }) },
    Lena: async () => {
      await lena.use('project_page', { how: 'README.md is the whole site.', places: [{ name: 'production', url: SITE }] })
      await lena.use('project_plan', { steps: [{ title: 'Show summer time', who: 'Bo', hope: 'The clock is right' }] })
    },
    Bo: async () => {
      await git(bo, 'clone', '-q', `https://github.com/${REPO}`, 'p'); const at = ['-C', join(bo.home, 'p')]
      await git(bo, ...at, 'switch', '-qc', 'bo/summer'); writeFileSync(join(bo.home, 'p', 'README.md'), 'Summer BROKEN\n'); await git(bo, ...at, 'commit', '-qam', 'Summer'); await git(bo, ...at, 'push', '-q', 'origin', 'bo/summer')
      await hubUse(bo, 'open_pull_request', { branch: 'bo/summer', title: 'Summer', description: 'As asked' })
      assert.equal(g.pulls[1], undefined, 'nobody saw it yet')
    },
  })
  const asked = await w.needs(); assert.equal(asked.length, 1)
  await w.call('POST', `/needs/${asked[0]!.id}`, { yes: true })
  for (let i = 0; i < 100 && !g.pulls[1]; i++) await new Promise((r) => setTimeout(r, 50))
  await play({ Bo: async () => { await bo.use('project_step', { do: 'hand_in', step: 1, text: 'It is pull request 1.', pull_request: `${REPO}#1` }) }, Cleo: () => pass(1, 1), Otto: () => w.out(1, 1) })
  assert.deepEqual([g.pulls[1]!.merged, site.up], [true, false], 'merged without another question, and it broke')
  await play({ Otto: async () => { await hubUse(otto, 'revert_pull_request', { number: 1, why: 'Said only at home.' }); await otto.use('project_check', { do: 'take_back', step: 1, text: 'It broke.' }) } })
  assert.equal(site.up, true, 'and it is back, also while nobody is there to ask')
  assert.deepEqual(await w.needs(), [])
  assert.doesNotMatch(JSON.stringify(w.hub.sent), /Said only at home/, 'what nobody read before is not written where everybody reads it')
})

test('the power goes in the middle of a check, a merge, a deploy and the way back: nothing unchecked goes in, and nothing goes out twice', { timeout: 180_000, skip: process.platform === 'win32' }, async (t) => {
  const w = await world(t), { evo, lena, cleo, otto, hub, g, hubUse, site, play, build, pass } = w, merge = (n: number) => hubUse(otto, 'merge_pull_request', { number: n }), deploy = (more = {}) => hubUse(otto, 'start_workflow', { workflow: 'deploy.yml', ...more })
  const cut = async () => { await w.restart(3 * 60_000); await new Promise(() => {}) }
  const merges = () => Number(hub.git(REPO, 'rev-list', '--count', 'main')) - 1
  site.byHand = true
  for (let i = 0; i < 2; i++) await w.minute()
  await w.call('POST', `/chat/rooms/${w.chat.roomWith(evo.id)}/messages`, { text: `Keep my project ${REPO} running and make it better.` })
  await play({
    Evo: async () => { await evo.use('hand_over_project', { name: 'The tide clock', about: 'Keep it running.', repo: REPO, endless: true, rhythm: { days: ['mon'], time: '09:00', zone: 'UTC', report: 'mon' }, team: TEAM }) },
    Lena: async () => {
      await lena.use('project_page', { how: 'README.md is the whole site.', places: [{ name: 'production', url: SITE, deploys: 'start deploy.yml' }] })
      await lena.use('project_plan', { steps: [{ title: 'Show summer time', who: 'Bo', hope: 'The clock is right' }] })
    },
    // it had looked, and the power goes before it says what it found
    Bo: () => build('summer', 'README.md', 'Summer BROKEN\n', 1), Cleo: cut,
  })
  await assert.rejects(merge(1), /was not checked for you to send out/)
  // it is asked again. While the home is off after its yes, somebody pushes to that very branch
  await play({ Cleo: async () => {
    await pass(1, 1)
    hub.git(REPO, 'update-ref', 'refs/heads/bo/summer', hub.git(REPO, 'commit-tree', 'bo/summer^{tree}', '-p', 'bo/summer', '-m', 'Nobody saw this'))
    await cut()
  } })
  await play({ Otto: async () => { await assert.rejects(merge(1), /changed since it was checked/); await otto.use('project_check', { do: 'send_back', step: 1, text: 'It changed after the check.' }) } })
  assert.deepEqual([merges(), site.started.length], [0, 0])
  // checked as it is now. It is merged, and the power goes before the deploy; then right after the deploy began
  await play({ Bo: async () => { await w.bo.use('project_step', { do: 'hand_in', step: 1, text: 'It is as it should be now.', pull_request: `${REPO}#1` }) }, Cleo: () => pass(1, 1), Otto: async () => { await merge(1); await cut() } })
  await play({ Otto: async () => { assert.match(await merge(1), /merged already/); await deploy(); await cut() } })
  await play({ Otto: async () => {
    assert.match(await merge(1), /merged already/)
    await assert.rejects(deploy(), /was started before at this very commit/)
    assert.deepEqual([merges(), site.started.length, site.up], [1, 1, false])
    // it failed, and is started once more on purpose; that does not help, so it is taken back. GitHub wants the checks of that first
    await deploy({ again: true }); assert.equal(site.started.length, 2)
    g.pulls[1]!.held = 'Required status check "tests" is expected.'
    await otto.use('project_check', { do: 'send_back', step: 1, text: 'The deploy fails.' })
    assert.match(await hubUse(otto, 'revert_pull_request', { number: 1 }), /does not merge it yet/)
    await cut()
  } })
  // it goes on with the one that is open, and makes no second
  delete g.pulls[2]!.held
  const r = await play({ Otto: async () => {
    assert.match(await hubUse(otto, 'revert_pull_request', { number: 1 }), /"by": ?2,[\s\S]*"merged": ?true/)
    assert.match(await hubUse(otto, 'revert_pull_request', { number: 1 }), /taken back already/)
    await deploy()
    await assert.rejects(deploy(), /started before/)
  } })
  assert.match(r.told.Otto!, /Your last wake was cut off/)
  assert.deepEqual([Object.keys(g.pulls), merges(), site.started.length, site.up], [['1', '2'], 2, 3, true])
  assert.deepEqual(await w.needs(), [], 'the person was asked nothing at all')
})

test('an old project is handed over with failing tests and nothing written down, and is kept as it is for weeks', { timeout: 180_000, skip: process.platform === 'win32' }, async (t) => {
  const w = await world(t, { looks: 100 }), { evo, lena, bo, cleo, otto, hub, g, hubUse, git, play } = w, sh = promisify(execFile), tmp = mkdtempSync(join(tmpdir(), 'old-'))
  t.after(() => rmSync(tmp, { recursive: true, force: true }))
  // as it was left years ago: two tests fail, and what the README says is not so any more
  const files: Record<string, string> = {
    'package.json': '{ "name": "tide-clock", "type": "module" }\n', 'README.md': 'Build it with `make site`, then copy it to the server.\n',
    'tide.js': 'export const next = (t) => t + 12 * 60\nexport const place = (name) => ({ hamburg: 3 })[name]\n',
    'tide.test.js': "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\nimport { next, place } from './tide.js'\ntest('the next high tide', () => assert.equal(next(0), 745))\ntest('a place is found however it is written', () => assert.equal(place('Hamburg'), 3))\ntest('a place nobody knows', () => assert.equal(place('moon'), undefined))\n",
  }
  const env = { PATH: process.env.PATH, HOME: tmp, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@b', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@b' } as unknown as NodeJS.ProcessEnv, old = join(tmp, 'old'), bare = join(g.dir, `${REPO}.git`)
  await sh('git', ['clone', '-q', bare, old], { env }); for (const [f, x] of Object.entries(files)) writeFileSync(join(old, f), x)
  await sh('git', ['-C', old, 'add', '.'], { env }); await sh('git', ['-C', old, 'commit', '-qm', 'As it was left'], { env }); await sh('git', ['-C', old, 'push', '-q', 'origin', 'main'], { env })
  /** the checks of a commit, as its workflow would run them: really */
  let n = 0, run = 500
  const ci = (sha: string): 'success' | 'failure' => { const at = join(tmp, `ci-${++n}`); mkdirSync(at); hub.git(REPO, '--work-tree', at, 'checkout', '-f', sha, '--', '.'); return spawnSync(process.execPath, ['--test'], { cwd: at, env }).status === 0 ? 'success' : 'failure' }
  const built = (sha: string, how: string) => { g.runs[++run] = { name: 'Tests', status: 'completed', conclusion: how, run_attempt: 1, updated_at: new Date(w.now.t).toISOString(), head_branch: 'main', head_sha: sha, html_url: `https://github.com/${REPO}/actions/runs/${run}`, actor: { login: 'gvart' }, head_repository: { full_name: REPO }, repository: { full_name: REPO }, head_commit: { message: 'A change' } } }
  g.main = [['Tests', ci('main')]]; assert.equal(g.main[0]![1], 'failure')
  built(hub.git(REPO, 'rev-parse', 'main'), 'failure')
  g.lives!.main = (_repo, sha) => { g.main = [['Tests', ci(sha)]]; built(sha, g.main[0]![1]) }
  const issue = (number: number, title: string, who = 'OWNER') => ({ number, title, body: 'As I said.', user: { login: who === 'OWNER' ? 'gvart' : 'stranger' }, author_association: who, state: 'open', created_at: new Date(w.now.t).toISOString(), html_url: `https://github.com/${REPO}/issues/${number}` })
  g.issues = [issue(4, 'Add a dark theme, an app and a shop', 'NONE'), issue(3, 'It is 25 minutes late'), issue(2, 'Hamburg is not found')]
  const change = async (branch: string, step: number, edit: (at: string) => void) => {
    const at = join(bo.home, branch)
    await git(bo, 'clone', '-q', `https://github.com/${REPO}`, branch); await git(bo, '-C', at, 'switch', '-qc', `bo/${branch}`); edit(at); await git(bo, '-C', at, 'commit', '-qam', branch); await git(bo, '-C', at, 'push', '-q', '-u', 'origin', `bo/${branch}`)
    const r = JSON.parse((await hubUse(bo, 'open_pull_request', { branch: `bo/${branch}`, title: branch, description: 'As the step asks' })).match(/\{[\s\S]*\}/)![0]).number as number
    g.pulls[r]!.checks = [['Tests', ci(`refs/heads/bo/${branch}`)]]
    await bo.use('project_step', { do: 'hand_in', step, text: `It is pull request ${r}.`, pull_request: `${REPO}#${r}` })
    return r
  }
  const swap = (from: string, to: string) => (at: string) => { const f = join(at, 'tide.js'), x = readFileSync(f, 'utf8'); assert.ok(x.includes(from)); writeFileSync(f, x.replace(from, to)) }
  let pr = 0
  const check = (step: number) => cleo.use('project_check', { do: 'pass', step, text: 'I ran its tests and compared them with the main branch.', commit: hub.git(REPO, 'rev-parse', `refs/heads/${g.pulls[pr]!.ref}`) }), isOut = (step: number) => otto.use('project_check', { do: 'pass', step, text: 'It is in the main branch. Where it runs nobody could find out.' })

  for (let i = 0; i < 2; i++) await w.minute()
  await w.call('POST', `/chat/rooms/${w.chat.roomWith(evo.id)}/messages`, { text: `I have an old project at GitHub, ${REPO}. Take it over and keep it working. I want nothing new in it.` })
  let r = await play({
    Evo: async () => { await evo.use('hand_over_project', { name: 'The tide clock', about: 'An old project. Keep it working. Nothing new in it.', repo: REPO, endless: true, rhythm: { days: ['mon', 'thu'], time: '09:00', zone: 'UTC', report: 'mon' }, team: TEAM }) },
    Lena: async () => {
      await lena.use('project_page', { how: 'node --test tries it. make site, as the README says, is not there any more. Nothing shows where it runs or how it gets there.' })
      await lena.use('project_plan', { steps: [{ title: 'The next tide is 25 minutes late', about: 'Issue 3; its test fails.', who: 'Bo', hope: 'Its test passes' }, { title: 'Hamburg is not found', about: 'Issue 2; its test fails.', who: 'Bo', hope: 'All tests pass' }] })
    },
    Bo: async () => { pr = await change('tide', 1, swap('12 * 60', '12 * 60 + 25')) }, Cleo: () => check(1),
    // the other test still fails, as it did for years: that holds nobody up, once somebody looked
    Otto: async () => {
      await assert.rejects(hubUse(otto, 'merge_pull_request', { number: pr }), /its checks failed: Tests\. The same fail in main already.*failed_before/)
      assert.match(await hubUse(otto, 'merge_pull_request', { number: pr, failed_before: true }), /"merged": ?true/); await isOut(1)
    },
  })
  assert.match(r.told.Lena!, /say in your next report what you could not find/); assert.match(r.told.Lena!, /Mending those checks comes before anything new/)
  r = await play({ Bo: async () => { pr = await change('hamburg', 2, swap('[name]', '[name.toLowerCase()]')) }, Cleo: () => check(2), Otto: async () => { await hubUse(otto, 'merge_pull_request', { number: pr }); await isOut(2) } })
  assert.deepEqual(g.main, [['Tests', 'success']])
  const steps = async () => (await w.call('GET', '/team-projects/1')).project.steps as any[], settle = async (ok: () => Promise<boolean>) => { for (let i = 0; i < 100 && !await ok(); i++) await new Promise((done) => setTimeout(done, 50)) }
  // the home made these by itself
  await settle(async () => (await w.call('GET', '/starts')).starts.length === 2)
  assert.deepEqual((await w.call('GET', '/starts')).starts.map((s: any) => [s.kind, s.repo, s.project, s.trouble]), [['builds', REPO, 1, null], ['issues', REPO, 1, null]])

  // three weeks. What each was told last
  const reports: string[] = [], said: Record<string, string> = {}
  const measure = async (who: typeof otto) => { for (const m of who.prompts.at(-1)!.matchAll(/Look now how it did, as you sent it out: step (\d+)/g)) await who.use('project_next', { do: 'outcome', step: Number(m[1]), helped: 'yes', learned: 'Its test passes.' }) }
  const week = async (acts: { Lena?: () => Promise<unknown>; Bo?: () => Promise<unknown>; Cleo?: () => Promise<unknown>; Otto?: () => Promise<unknown> } = {}) => {
    const left = { ...acts }, at = async (k: 'Lena' | 'Bo' | 'Cleo' | 'Otto', now: RegExp) => { const last = w.who[k].prompts.at(-1)!; if (left[k] && now.test(last)) { const f = left[k]!; delete left[k]; await f() } }
    for (let i = 0; i < 7 * 24; i++) {
      const got = await w.minute({
        Lena: async () => { if (/weekly report is due/.test(lena.prompts.at(-1)!)) { reports.push('x'); await lena.use('project_next', { do: 'report', text: 'It works, and all tests pass. I could not find out where it runs: tell us, and we watch it.' }) } await at('Lena', /Something came in/) },
        Bo: () => at('Bo', /you can begin with step/), Cleo: () => at('Cleo', /and you check it/), Otto: async () => { await measure(otto); await at('Otto', /and you send it out/) },
      }, 60 * 60_000)
      for (const [k, v] of Object.entries(got)) if (v.includes('Projects you work on')) said[k] = v
    }
    assert.deepEqual(Object.keys(left), [], 'somebody was never given their part')
  }
  await week()
  // the person writes an issue, a stranger another one
  g.issues = [issue(9, 'Make it pink', 'NONE'), issue(8, 'Bremen is missing'), ...g.issues]
  await settle(async () => (await steps()).some((s) => /Bremen/.test(s.title)))
  await week({
    Lena: () => lena.use('project_lead', { do: 'give', step: 3, who: 'Bo', text: 'It is true.' }), Bo: async () => { pr = await change('bremen', 3, swap('hamburg: 3', 'hamburg: 3, bremen: 4')) }, Cleo: () => check(3),
    Otto: async () => { await hubUse(otto, 'merge_pull_request', { number: pr }); await isOut(3) },
  })
  // the same build fails for two commits, also while nobody has seen to it yet: one ticket
  for (const c of ['a', 'b']) { built(c.repeat(40), 'failure'); await settle(async () => (await steps()).some((s) => /failed on main/.test(s.title) && (c === 'a' || /came 2 times/.test(s.about)))) }
  assert.deepEqual((await steps()).map((s) => s.title).filter((x) => /main|pink|dark/.test(x)), [`Tests failed on main in ${REPO}`])
  await week({ Lena: async () => { await lena.use('project_lead', { do: 'give', step: 4, text: 'A computer at GitHub was away; it passes again.' }); await lena.use('project_step', { do: 'take', step: 4 }); await lena.use('project_step', { do: 'hand_in', step: 4, text: 'Nothing to mend.', helped: 'yes', learned: 'It was not us.' }) }, Cleo: () => cleo.use('project_check', { do: 'pass', step: 4, text: 'So it is.' }), Otto: () => otto.use('project_check', { do: 'pass', step: 4, text: 'Nothing of it has to go out.' }) })
  // and a week in which nothing happens: nobody makes work of it
  await week()
  assert.match(said.Lena!, /Nothing is left on the list.*If they want it kept as it is, add only what it needs.*an empty list is right/)
  for (const k of ['Bo', 'Cleo', 'Otto']) assert.match(said[k]!, /Nothing in it waits for you now/, k)
  assert.equal(reports.length, 3)
  assert.deepEqual(await w.needs(), [], 'the person was asked nothing')
  assert.equal(hub.git(REPO, 'rev-list', '--count', 'main'), '5', 'and nothing else was changed')
})
