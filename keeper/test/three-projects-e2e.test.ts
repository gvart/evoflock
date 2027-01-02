// Three projects at the same time in one home: an old code project, a service and a channel, that share who leads, builds, checks and sends out. Nobody follows a script: each does the
// first thing it is told to do now, and it takes its time over it. STORY=1 tells it, WEEKS=4 plays all four weeks. Only the models, GitHub's site and Buffer are pretended.
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { gitEnv } from '../../engine/src/connections.ts'
import { AT_WORK_KEY } from '../../engine/src/projects.ts'
import { hasFfmpeg } from '../../engine/src/hardware.ts'
import { buffer } from './fixtures/buffer.ts'
import { github } from './fixtures/github.ts'
import { DAY, MINUTE, teamWorld } from './fixtures/team-world.ts'
import { world as toolsWorld } from './fixtures/tools-world.ts'

const HOUR = 60 * MINUTE, OLD = 'gvart/tide-clock', SERVICE = 'gvart/lend-it', SITE = 'https://lend.example.org/'
const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

async function world(t: TestContext, rests: (name: string) => number) {
  const at = new Date()
  at.setUTCDate(at.getUTCDate() + (1 - at.getUTCDay() + 7) % 7); at.setUTCHours(7, 0, 0, 0)
  const now = { t: at.getTime() }
  t.mock.method(Date, 'now', () => now.t)
  const hub = await github(t), g = hub.g; hub.add(OLD); hub.add(SERVICE)
  g.lives = { main: () => {}, starts: () => {} }
  const x = await toolsWorld(t, 'githubapp', hub.signed, 'alone', {}, { clock: { now: () => now.t, mono: () => performance.now() } }), b = await buffer(t)
  const r = await x.send({ do: 'connection-add', set: { kind: 'buffer', name: 'Instagram', values: { secret: 'SENTINEL-buffer-key' }, may: 'ask' } }), insta = r.connect!.about!.id
  /** what an hour of each costs, and what goes wrong in the service */
  const costs = { film: 0.4 }, faults: { title: string; text: string }[] = []
  let seen = 0
  const w = await teamWorld(t, x, now, { Evo: 3, Lena: 2, Bo: 4, Cleo: 5, Otto: 6, Pia: 7 }, { home: 3, rests, outside: { every: 1e9, askEvery: 0, watch: false } as never,
    price: (of) => ((of.to ?? now.t) - of.from) / HOUR * (of.creature === 7 ? costs.film : 0.1),
    async also({ projects }) {
      for (const l of projects.dueLooks()) projects.looked(l.id, true, '')
      for (const l of projects.dueSites()) projects.siteLooked(l.project, l.url, true, '')
      for (const l of projects.dueFaults()) { const f = faults.splice(0); seen += f.length; projects.faultsRead(l.project, l.url, { ok: true, newest: seen, faults: f.map((y, i) => ({ n: seen - f.length + i + 1, ...y })) as never }) }
    } })
  for (const creature of [4, 5, 6]) await x.send({ do: 'connection-give', id: x.id, creature, give: true })
  for (const c of [2, 4, 5, 6, 7]) await x.send({ do: 'connection-asks', creature: c, asks: false })
  await x.send({ do: 'connection-give', id: insta, creature: 6, give: true })
  return { ...w, x, b, insta, g, now, costs, faults, start: now.t }
}

type Kind = 'build' | 'check' | 'out'
/** What a wake says of its projects, one by one, as the agent reads it. */
const told = (said: string) => said.split(/\n(?=- Project \d+, ")/).slice(1).map((text) => ({ n: Number(/^- Project (\d+)/.exec(text)![1]), name: /^- Project \d+, "([^"]+)"/.exec(text)![1]!, text }))
const TOOK: Record<Kind, number> = { build: 3 * HOUR, check: HOUR, out: HOUR / 2 }

test('three projects at once: who waits for whom, what each may use, and what a pause or an end does to the others', { timeout: 400_000, skip: process.platform === 'win32' }, async (t) => {
  type At = { kind: Kind; n: number; name: string; step: number; until: number }
  const at = new Map<string, At>()
  const w = await world(t, (name) => { const a = at.get(name); if (a) return Math.max(MINUTE, a.until - w.now.t); return Object.values(w.who).find((c) => c.name === name)!.brain.state(AT_WORK_KEY) === '1' ? 20 * MINUTE : DAY }), { Evo: evo, Lena: lena, Bo: bo, Cleo: cleo, Otto: otto, Pia: pia } = w.who, g = w.g
  type One = typeof bo
  const day = () => ((w.now.t - w.start) / DAY).toFixed(1), note = (s: string) => { if (process.env.STORY) console.info(`day ${day()}: ${s}`) }
  const REPO: Record<string, string> = { 'The tide clock': OLD, 'Lend it': SERVICE }
  const git = (who: One, ...a: string[]) => promisify(execFile)('git', ['-C', who.home, ...a], { env: { PATH: process.env.PATH, HOME: who.home, GIT_CONFIG_GLOBAL: '/dev/null', ...gitEnv(who.dataDir) } as NodeJS.ProcessEnv, encoding: 'utf8' })
  const hub = (who: One, tool: string, project: string, inputs: object) => who.use('connection_tool', { connection: w.x.id, tool, inputs: { project, ...inputs }, why: 'The step asks for it.' })
  /** what each is at, and since when it was theirs */
  const waited: { kind: Kind; name: string; hours: number }[] = [], first = new Map<string, number>(), ends = new Map<string, number>(), longest: Record<string, number> = {}, wakes: Record<string, number> = {}
  const asked: number[] = [], posts = new Map<number, string>()
  let pulls = 0
  const look = async (who: One, n: number) => JSON.parse(await who.use('project_look', { project: n })) as any
  const finish = async (who: One, a: At) => {
    if (a.kind === 'build') {
      const repo = REPO[a.name]
      if (!repo) {
        const file = who.put(`film-${a.step}.mp4`, Buffer.alloc(50_000, a.step))
        if (hasFfmpeg()) await who.use('check_film', { file }).catch(() => {})
        await who.use('project_step', { do: 'hand_in', project: a.n, step: a.step, text: 'One film, upright.', files: [file] })
      }
      else {
        const dir = `w${++pulls}`, other = Object.values(REPO).find((r) => r !== repo)!
        await git(who, 'clone', '-q', `https://github.com/${repo}`, dir); await git(who, '-C', dir, 'switch', '-qc', `bo/${dir}`); appendFileSync(join(who.home, dir, 'README.md'), `${a.name}, step ${a.step}\n`)
        await git(who, '-C', dir, 'commit', '-qam', dir); await git(who, '-C', dir, 'push', '-q', '-u', 'origin', `bo/${dir}`)
        const n = JSON.parse((await hub(who, 'open_pull_request', repo, { branch: `bo/${dir}`, title: dir, description: 'As the step asks' })).match(/\{[\s\S]*\}/)![0]).number
        const no = told(who.prompts.at(-1)!).find((p) => p.n !== a.n)?.n
        if (no) await wrong('the step under the number of the other project', () => who.use('project_step', { do: 'hand_in', project: no, step: a.step, text: `It is pull request ${n}.`, pull_request: `${repo}#${n}` }))
        await wrong('without a number', () => who.use('project_step', { do: 'hand_in', step: 999, text: 'x' }))
        if (mix && !tries.has('repo')) { await wrong('repo', () => who.use('project_step', { do: 'hand_in', project: a.n, step: a.step, text: `It is pull request ${n}.`, pull_request: `${other}#${n}` })); if (/TAKEN/.test(mixed.at(-1)!)) return }
        await who.use('project_step', { do: 'hand_in', project: a.n, step: a.step, text: `It is pull request ${n}.`, pull_request: `${repo}#${n}` })
      }
    } else if (a.kind === 'check') {
      const s = (await look(who, a.n)).steps.find((y: any) => y.step === a.step), n = /#(\d+)$/.exec(s.pullRequest ?? '')?.[1]
      await who.use('project_check', { do: 'pass', project: a.n, step: a.step, text: 'I looked at it and tried it.', ...(n ? { commit: g.pulls[Number(n)]!.sha } : {}) })
    } else {
      const s = (await look(who, a.n)).steps.find((y: any) => y.step === a.step), repo = REPO[a.name]
      if (repo) await hub(who, 'merge_pull_request', repo, { number: Number(/#(\d+)$/.exec(s.pullRequest)![1]) })
      await who.use('project_check', { do: 'pass', project: a.n, step: a.step, text: repo ? 'It is merged and answers.' : 'It is on Instagram.', look_in: 4 })
    }
    note(`${who.name} ${{ build: 'built', check: 'checked', out: 'sent out' }[a.kind]} ${a.name} ${a.step}`)
  }
  /** Tries to hand in what belongs to another project, once each; what the app says to it. */
  let mix = false; const mixed: string[] = [], tries = new Set<string>()
  const wrong = async (what: string, f: () => Promise<unknown>) => { if (!mix || tries.has(what)) return; tries.add(what); mixed.push(`${what}: ${await f().then((r) => `TAKEN, ${String(r).slice(0, 200)}`, (e) => String(e.message).slice(0, 250))}`) }
  /** Does the first thing it can do now, and takes its time over it: one thing at a time. */
  const work = async (who: One) => {
    const said = who.prompts.at(-1)!, mine = told(said)
    if (said.length > (longest[who.name] ?? 0)) longest[who.name] = said.length
    const a = at.get(who.name)
    if (a && w.now.t < a.until) return
    if (a) { at.delete(who.name); if (mine.some((p) => p.n === a.n && p.text.includes(`step ${a.step},`) && !/It is on pause/.test(p.text))) await finish(who, a); return }
    for (const p of mine) for (const m of p.text.matchAll(/Look now how it did, as you sent it out: step (\d+)/g)) await who.use('project_next', { do: 'outcome', project: p.n, step: Number(m[1]), helped: 'yes', learned: `${p.name}: ${m[1]} went well.` })
    const busy = mine.filter((p) => /  You are at: step/.test(p.text))
    for (const p of busy.length ? busy : mine) {
      const m = /(?:Yours to (do|check|send out) now[^:]*|(You are at)): step (\d+), /.exec(p.text); if (!m) continue
      const kind: Kind = m[1] === 'check' ? 'check' : m[1] === 'send out' ? 'out' : 'build', step = Number(m[3]), key = `${kind} ${p.name} ${step}`
      if (kind === 'out' && !REPO[p.name] && !await posted(p.n, step)) continue
      waited.push({ kind, name: p.name, hours: (w.now.t - (first.get(key) ?? w.now.t)) / HOUR }); ends.set(key, w.now.t)
      if (kind === 'build' && !m[2]) await who.use('project_step', { do: 'take', project: p.n, step })
      at.set(who.name, { kind, n: p.n, name: p.name, step, until: w.now.t + TOOK[kind] })
      return
    }
  }
  /** Whether the film of this step is where the person allowed it; asks for it when nobody did. */
  const posted = async (n: number, step: number) => {
    const all = (await w.x.person('')).asks as any[], was = all.find((a) => a.id === posts.get(step))
    if (was && was.state !== 'gone') return was.state === 'done'
    const s = (await look(otto, n)).steps.find((y: any) => y.step === step), known = new Set(all.map((a) => a.id))
    await otto.use('get_file', { id: s.files[0].id })
    await otto.use('connection_tool', { connection: w.insta, tool: 'post', files: [join(otto.home, 'from-talk', s.files[0].name)], inputs: { account: 'ch1', text: s.title, made_with_ai: false, publish_at: new Date(Math.ceil(w.now.t / HOUR) * HOUR + DAY).toISOString() }, project: n, why: 'It was checked.' })
    for (const a of (await w.x.person('')).asks) if (!known.has(a.id)) { posts.set(step, a.id); asked.push(w.now.t); note(`Otto asks for ${s.title}: ${JSON.stringify(a.shown!.lines.map((l: any) => [l.name, l.value]))}`) }
    return false
  }
  const ideas: Record<string, number> = { 'Lend it': 2, 'Tides': 2, 'The tide clock': 2 }, reports: string[] = []
  const lead = async () => {
    const said = lena.prompts.at(-1)!
    if (said.length > (longest.Lena ?? 0)) longest.Lena = said.length
    for (const p of told(said)) {
      if (/It is on pause/.test(p.text)) continue
      if (/It has no end: you look after it/.test(p.text)) {
        await lena.use('project_page', { project: p.n, how: p.name === 'Tides' ? 'Upright films.' : 'node --test tries it.', places: p.name === 'Lend it' ? [{ name: 'production', url: SITE, errors: `${SITE}errors` }] : p.name === 'Tides' ? [{ name: 'Tide on Instagram' }] : [] })
        const who = p.name === 'Tides' ? 'Pia' : 'Bo'
        await lena.use('project_plan', { project: p.n, steps: [1, 2].map((i) => ({ title: `${p.name} ${i}`, who, hope: 'It is better' })) }); note(`Lena plans ${p.name}`); continue
      }
      if (/weekly report is due/.test(p.text)) { await lena.use('project_next', { do: 'report', project: p.n, text: `${p.name} goes well.` }); reports.push(`${day()} ${p.name}`) }
      for (const s of (await look(lena, p.n)).steps.filter((y: any) => y.who === 'you' && /^(ready|on the list)/.test(y.state))) await lena.use('project_lead', { do: 'give', project: p.n, step: s.step, who: p.name === 'Tides' ? 'Pia' : 'Bo', text: 'It is true.' })
      // the old one is kept as it is; the others grow
      if (p.name !== 'The tide clock' && /Nothing is left on the list/.test(p.text)) await lena.use('project_lead', { do: 'add', project: p.n, title: `${p.name} ${++ideas[p.name]!}`, who: p.name === 'Tides' ? 'Pia' : 'Bo', hope: 'It is better' })
    }
  }
  const TEAM = (builder: string) => [{ who: 'Lena', role: 'lead' }, { who: builder, role: 'builder' }, { who: 'Cleo', role: 'checker' }, { who: 'Otto', role: 'operator' }]
  let wants: (() => Promise<unknown>) | null = null
  const acts = { Evo: async () => { const f = wants; wants = null; await f?.() }, Lena: lead, Bo: () => work(bo), Cleo: () => work(cleo), Otto: () => work(otto), Pia: () => work(pia) }
  const list = async () => (await w.call('GET', '/team-projects')).projects as any[]
  /** Since when each thing is whose. */
  const watch = () => { for (const p of w.projects.list()) for (const s of (w.projects as any).get(p.id).steps) if (['ready', 'working'].includes(s.state)) { const k = `${s.station ?? 'build'} ${p.name} ${s.n}`; if (!first.has(k)) first.set(k, w.now.t) } }
  const go = async (days: number, person: () => Promise<unknown>) => {
    for (const end = w.now.t + days * DAY; w.now.t < end;) {
      const woke = Object.keys(await w.minute(acts, 10 * MINUTE)); for (const n of woke) wakes[n] = (wakes[n] ?? 0) + 1
      watch(); await person()
      for (const p of w.projects.list()) if (state.get(p.name) !== p.state) { state.set(p.name, p.state); note(`${p.name}: ${p.state} ${p.why ?? ''}`) }
      if (!woke.length && !at.size) await w.minute(acts, 50 * MINUTE)
    }
  }
  const state = new Map<string, string>()
  // once a day the person looks at what waits for them
  let sees = 0; const inbox: number[] = []
  const daily = async () => { if (w.now.t - sees < DAY) return; sees = w.now.t; const l = await w.needs(); inbox.push(l.length); if (l.length) note(`waits for the person: ${l.map((y: any) => `${y.what} ${String(y.text ?? y.does).slice(0, 80)}`).join(' | ')}`); for (const a of (await w.x.person('')).asks.filter((y) => y.state === 'waiting')) { await w.call('POST', `/needs/${a.id}`, { yes: true }); await until(a.id) } }
  const until = async (id: string) => { for (let i = 0; i < 200; i++) { const a = (await w.x.person('')).asks.find((y) => y.id === id)!; if (a.state !== 'waiting' && a.state !== 'running') return a.state; await new Promise((r) => setTimeout(r, 20)) } }
  const hand = async (name: string, about: string, more: object) => {
    wants = () => evo.use('hand_over_project', { name, about, looked: true, endless: true, team: TEAM(name === 'Tides' ? 'Pia' : 'Bo'), rhythm: { days: name === 'The tide clock' ? ['mon', 'thu'] : WEEK, time: '09:00', zone: 'UTC', report: 'mon' }, ...more })
    await w.call('POST', `/chat/rooms/${w.chat.roomWith(evo.id)}/messages`, { text: `${name}: ${about}` }); await go(0.05, daily); assert.equal(wants, null)
  }
  for (let i = 0; i < 2; i++) await w.minute()
  await hand('The tide clock', 'My old project. Keep it working, nothing new in it.', { repo: OLD })
  await hand('Lend it', 'The service where my neighbours lend each other things. Look after it and make it better.', { repo: SERVICE, ...(process.env.WEEKS === '4' ? {} : { rhythm: { days: WEEK, time: '09:00', zone: 'UTC', report: 'mon', out: 14 } }) })
  await hand('Tides', 'Grow my channel about tides on Instagram.', { without_repo: true })
  const report = async (what: string) => {
    const by = (k: Kind, n: string) => { const l = waited.filter((x) => x.kind === k && x.name === n).map((x) => x.hours); return l.length ? `${l.length}, most ${Math.max(...l).toFixed(1)} h` : 'none' }
    note(`== ${what}`)
    for (const p of await list()) note(`${p.name}: ${p.state} ${p.why ?? ''}, done ${w.projects.get(p.id).steps.filter((s: any) => s.state === 'done').length}, build ${by('build', p.name)}; check ${by('check', p.name)}; out ${by('out', p.name)}`)
    for (const p of await list()) note(`   open in ${p.name}: ${w.projects.get(p.id).steps.filter((s: any) => !['done', 'dropped'].includes(s.state)).map((s: any) => `${s.n} ${s.title} ${s.state} ${s.station ?? ''} ${s.who?.name}`).join('; ')}`)
    note(`wakes ${JSON.stringify(wakes)}, longest told ${JSON.stringify(longest)}, asked ${asked.length}, inbox ${inbox.join()}, reports ${reports.length}`)
  }
  const all = async () => (await w.x.person('')).asks as any[], id = (name: string) => w.projects.list().find((p) => p.name === name)!.id, doneOf = (name: string) => w.projects.get(id(name)).steps.filter((s: any) => s.state === 'done').length
  const nobody = async () => {}, waitsNow = async () => (await all()).filter((a) => a.state === 'waiting')
  const long = process.env.WEEKS === '4', some = (n: number) => (long ? 7 : n)
  await go(some(1.2), daily); await report('so far')
  for (const n of ['The tide clock', 'Lend it', 'Tides']) assert.ok(doneOf(n) >= 1, `${n} got its turn`)
  // films cost much more than they did: the channel has used what it may, and only the channel stands still
  w.costs.film = 4
  w.faults.push({ title: 'TypeError: lend', text: 'POST /things/9/lend' })
  w.projects.ticket(id('The tide clock'), { title: 'Hamburg is not found', text: 'Since today.', link: null, from: 'GitHub' })
  mix = true
  for (let i = 0; i < 30 && state.get('Tides') !== 'paused'; i++) await go(0.25, daily)
  const had = { old: doneOf('The tide clock'), service: doneOf('Lend it') }, tides = () => w.projects.list().find((p) => p.name === 'Tides')!
  assert.deepEqual([tides().state, tides().why], ['paused', 'money'])
  await go(some(1), daily); await report('the channel has used what it may')
  const came = (name: string, title: string) => w.projects.get(id(name)).steps.find((s: any) => s.title === title)?.state
  assert.deepEqual([came('The tide clock', 'Hamburg is not found'), came('Lend it', 'TypeError: lend')], ['done', 'done'], 'what came in from outside was seen to')
  assert.ok(doneOf('Lend it') > had.service, 'the others go on')
  // what belongs to another project was not taken, whatever number or pull request was given
  note(mixed.join(' | ')); assert.equal(mixed.length, 3); assert.ok(mixed.every((m) => !/TAKEN/.test(m)), mixed.join('\n')); assert.match(mixed.find((m) => m.startsWith('repo'))!, /that pull request is in .*, the code of your project/)
  // the person gives it more; then it rests while a post waits for a yes
  w.costs.film = 0.4
  if (tides().state === 'paused') { await w.call('PATCH', `/team-projects/${id('Tides')}`, { most: 100 }); if (tides().state === 'paused') await w.call('POST', `/team-projects/${id('Tides')}/go`, {}) }
  for (let i = 0; i < 60 && !(await waitsNow()).length; i++) await go(0.25, nobody)
  const first1 = async () => (await waitsNow()).map((a) => a.shown.lines[0])
  assert.deepEqual(await first1(), [{ name: 'Project', value: 'Tides' }], 'the card says what it is for')
  await w.call('POST', `/team-projects/${id('Tides')}/pause`, {}); await go(0.5, nobody)
  assert.deepEqual(await first1(), [{ name: 'Project', value: 'Tides, on pause now' }])
  await go(some(0.5), nobody); await w.call('POST', `/team-projects/${id('Tides')}/go`, {}); await report('it goes on')
  // the channel ends while the post still waits, and the old project in the middle of something
  await w.signIn(); w.projects.ticket(id('The tide clock'), { title: 'Bremen is not found', text: 'Since today.', link: null, from: 'GitHub' })
  for (let i = 0; i < 100 && at.get('Bo')?.name !== 'The tide clock'; i++) await go(0.02, nobody)
  assert.equal(at.get('Bo')?.name, 'The tide clock'); assert.equal((await waitsNow()).length, 1)
  for (const n of ['Tides', 'The tide clock']) await w.call('POST', `/team-projects/${id(n)}/end`, {})
  const then = doneOf('Lend it'); await go(some(1), daily); await report('two have ended')
  assert.deepEqual([await w.needs(), (await waitsNow()).length], [[], 0], 'nothing of them waits for the person')
  assert.ok(doneOf('Lend it') > then, 'who was at something in one that ended goes on with the other')
  assert.ok(Math.max(...inbox) <= 2, 'never more than two questions a day')
  const most = (k: Kind) => Math.max(...waited.filter((x) => x.kind === k && x.name !== 'Tides').map((x) => x.hours)); note(`waited at most: ${most('build')}, ${most('check')}, ${most('out')}`)
  assert.ok(most('check') < 12 && most('out') < 12, 'nobody waits half a day for who is shared')
})
