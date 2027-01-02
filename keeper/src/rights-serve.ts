import type { IncomingMessage, ServerResponse } from 'node:http'
import { standing, DRAFTS_OF_ITS_OWN, PACKAGES, PREPARE, TRAIN, type AccessAnswer, type AccessAsk, type AccessCommand } from './access.ts'
import { No, type Chat, type People } from './chat.ts'
import type { Result } from './helper.ts'
import type { AnyCommand } from './helper-client.ts'
import { costOf, mostOf, startOf } from './lab-own.ts'
import { tooLittle } from './lab-ask.ts'
import { grantText, wantsTo } from './permits.ts'
import { likeWeek, type Projects } from './projects.ts'
import { BadPublication, readPrepared, type Publications } from './publications.ts'
import { readSmall } from './role-serve.ts'
import type { MyRole } from './roles.ts'
import { BROWSER } from './shared-packages.ts'
import { ANSWERS } from './training-news.ts'
import type { OwnTrials } from './trials.ts'
import { wentWrong } from './full.ts'

/** How an agent asks for a permission it does not have: under /rights on the board's address, with the same token. It can only
 *  ask. The helper keeps the question, and a yes comes from the person's pages, which no agent has a token for. */
export type RightsServe = { people: People; chat: Chat; projects: Projects; ask(c: AnyCommand): Promise<Result>
  /** what agents prepared for the pages of their drafts */ publications?: Publications
  /** what one is good at, in its own words */ can?(id: number): string[]
  /** whether it is the one that looks after the home: it hands projects over to teams when its person asks it to */ home?(id: number): boolean
  /** agents on evoflock.com for these words; it throws when the site cannot be asked */ find?(words: string): Promise<{ ref: string; name: string; about: string; official: boolean; tags: string[] }[]> }

/** What it can ask for, by the words it uses for them; `go` is part of pause. */
const HOUSE = ['born']
/** What its person wrote to it counts as an ask for this long. */
const ASKED_MS = 30 * 60_000
/** Whether one of these texts names this project at GitHub: "ada/tide-clock", its address, or only "the tide clock". */
export function names(said: string[], repo: unknown): boolean {
  const parts = (typeof repo === 'string' ? repo : '').trim().replace(/(\.git)?\/*$/, '').split('/').at(-1)!.split(/[-_.\s]+/).filter(Boolean).map((x) => x.replace(/[^\p{L}\p{N}]/gu, '\\$&'))
  return parts.length > 0 && said.some((t) => new RegExp(`(?<![\\p{L}\\p{N}])${parts.join('[-_.\\s]*')}(?![\\p{L}\\p{N}])`, 'iu').test(t))
}
/** GitHub's own page for a new project, filled in as far as it can be (docs.github.com, "Creating a new repository from a URL query"). */
export function newRepo(name: unknown, about: unknown): string {
  const plain = String(name ?? '').normalize('NFKD').replace(/[^\w\s.-]/g, '').trim().toLowerCase().replace(/[\s_.-]+/g, '-').replace(/^-|-$/g, '').slice(0, 60).replace(/-$/, ''), says = String(about ?? '').replace(/\s+/g, ' ').trim()
  return `https://github.com/new?${new URLSearchParams({ ...(plain ? { name: plain } : {}), ...(says ? { description: says.length > 200 ? `${says.slice(0, 199)}…` : says } : {}), visibility: 'private' })}`
}
const MAX_WHO = 10
/** And for all it looks after, without naming them. */
const MAX_ALL = 40
/** The most a project may cost when it does not say. */
const MOST = 5
/** Of the plan's week, for a project that was handed over without a limit being named: a fifth. */
const HAND_WEEK = 0.2
/** How many new things a team that was handed something without code begins in a week, when nobody said. */
const HANDED_PACE = 3
const send = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)) }

export function rightsForCreature(o: RightsServe) {
  const nameOf = (id: number) => o.people.name(id) ?? o.people.role?.(id) ?? `number ${id}`
  const said = (r: Result): Result => { if (!r.ok) throw new No(r.status && r.status < 500 ? r.error ?? 'that was refused' : 'that cannot be done right now', r.status ?? 503); return r }
  const access = async (c: AccessCommand): Promise<AccessAnswer> => said(await o.ask(c)).access!
  const roleOf = async (id: number): Promise<MyRole | null> => said(await o.ask({ do: 'role-mine', by: id })).role?.mine ?? null
  /** One it knows, by name or number: of any other it is told the same as of one that is not there. */
  function whom(known: number[], v: unknown): number {
    const n = typeof v === 'number' || (typeof v === 'string' && /^\d{1,9}$/.test(v.trim())) ? Number(v) : null
    if (n !== null && known.includes(n)) return n
    const name = typeof v === 'string' ? v.trim().toLowerCase() : '', found = known.filter((id) => nameOf(id).toLowerCase() === name)
    if (found.length > 1) throw new No(`more than one has that name: say the number, ${found.join(' or ')}`, 409)
    if (!found.length) throw new No('you know nobody like that. If it is only a file so far, nobody lives there yet: ask to wake someone new, with do born', 403)
    return found[0]!
  }
  const lab = async (id: number): Promise<OwnTrials> => said(await o.ask({ do: 'trial-own', by: id })).trial!.own!
  /** The lab, for whoever is tested there. A benchmark is told as what it adds to its model alone: the points by themselves say most about the model. */
  const grades = (l: OwnTrials) => ({
    tests: l.tests, now: l.now && { what: l.now.title, done: l.now.done, of: l.now.total }, ...(l.model ? { with: l.model.name } : { cannot: l.lacks }),
    benchmarks: l.benched.filter((b) => b.method === 2).map((b) => ({ name: b.name, model: b.on?.id ?? b.model, at: new Date(b.at).toISOString(), ...(b.adds === undefined ? {} : { adds: b.adds, from: b.low, to: b.high, means: b.word === 'about the same' ? 'no clear difference to the model alone' : `${b.word} than the model alone` }) })),
    results: l.tested.map((t) => ({ name: t.name, right: t.now.right, of: t.now.of, at: new Date(t.now.at).toISOString(), ...(t.before ? { before: t.before.right, change: t.change?.word } : {}) })),
    ...(l.waits.length ? { practised: `Your person decides in the lab whether you keep what you learned: ${l.waits.join('; ')}` } : {}),
  })
  /** What became of a question, for whoever asked. */
  const told = (a: AccessAsk) => ({ what: wantsTo(a, nameOf), state: a.state === 'done' ? 'yes' : a.state === 'gone' ? 'over' : a.state, say: a.say, askedAt: new Date(a.at).toISOString() })
  const asked = (a: AccessAnswer) => (a.already ? { state: 'already' } : told(a.ask!))

  return async function route(id: number, req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const path = new URL(req.url ?? '/', 'http://board').pathname
    if (path !== '/rights' && !path.startsWith('/rights/')) return false
    try {
      const me = o.chat.me(id), what = `${req.method} ${path}`
      if (!me) throw new No('not found', 404)
      const role = await roleOf(id), over = role?.over ?? [], known = [...new Set([...over, ...o.chat.knownBy(id)])].filter((x) => x !== id && o.people.life(x))
      if (what === 'GET /rights') {
        const { grants, asks } = (await access({ do: 'access-right-mine', creature: id })).mine!
        send(res, 200, {
          others: { over: over.map((x) => ({ id: x, name: nameOf(x) })), may: role?.tools ?? {}, ...(role?.stopped ? { stopped: true } : {}) },
          allowed: grants.map((g) => ({ what: grantText(g, nameOf), until: g.until === null ? 'your person takes it back' : new Date(g.until).toISOString(), ...(g.times === null ? {} : { used: g.did, of: g.times, ...(g.until === null ? { each: 'day' } : {}) }) })),
          asked: asks.map(told),
        })
      } else if (what === 'POST /rights/ask') {
        const b = await readSmall(req), several = Array.isArray(b.do) ? [...new Set((b.do as unknown[]).map((x) => (x === 'go' ? 'pause' : String(x))))] : null, it = several ? several[0] ?? '' : String(b.do)
        let act: string, on: string[], named = ''
        const everyone = () => { if (!over.length) throw new No('you look after nobody yet: say for whom'); if (over.length > MAX_ALL) throw new No(`those are more than ${MAX_ALL}: say for whom`); return over.map((x) => `agent:${x}`) }
        if (several && several.length !== 1) {
          // what its person wants to be asked less about, in one question
          const each = several.filter((x) => !standing(`agent:${x}`))
          if (!several.length || each.length) throw new No(each.length ? `${each.join(', ')}: ask for that by itself, when you need it. The others can go together` : 'say what you want to do')
          act = `agent:${it}`
          const who = b.creature === undefined || b.creature === null || b.creature === 'all' ? null : Array.isArray(b.creature) ? b.creature : [b.creature]
          if (who && (!who.length || who.length > MAX_WHO)) throw new No(`say for whom, by name or number, up to ${MAX_WHO}; or leave it out for all you look after`)
          on = who ? [...new Set(who.map((w) => `agent:${whom(known, w)}`))] : everyone()
        } else if (it === 'own_model') {
          act = 'self:model'; on = ['model:*']
          if (b.what !== undefined) {
            const m = await modelBy(id, b.what)
            on = [`model:${m.id}`]; named = m.name
          }
        } else {
          act = `agent:${it === 'go' ? 'pause' : it}`
          const who = b.creature === undefined || b.creature === null ? [] : Array.isArray(b.creature) ? b.creature : [b.creature]
          if (HOUSE.includes(it)) on = ['agent:*']
          else if (b.creature === 'all' && standing(act)) on = everyone()
          else {
            if (!who.length || who.length > MAX_WHO) throw new No(`say for whom, by name or number, up to ${MAX_WHO}; or "made" for those you make yourself`)
            const ids = who.filter((w) => w !== 'made').map((w) => whom(known, w))
            on = [...new Set(ids.map((x) => `agent:${x}`)), ...(who.includes('made') ? [`maker:${id}`] : [])]
            if (it === 'breed' && (ids.length !== 2 || on.length !== 2)) throw new No('for a child say its two parents')
            if (it === 'end' && (ids.length !== 1 || on.length !== 1)) throw new No('ask for one life at a time')
          }
        }
        send(res, 200, asked(await access({ do: 'access-right-ask', creature: id, act, on, named, why: b.why, ...(several && several.length > 1 ? { also: several.slice(1).map((x) => `agent:${x}`) } : {}), ...(b.times === undefined || (several && several.length > 1) || act === 'self:model' ? {} : { times: b.times }) })))
      } else if (what === 'POST /rights/packages') {
        const b = await readSmall(req, 8 * 1024), want = { ...(b.npm === undefined ? {} : { npm: b.npm }), ...(b.python === undefined ? {} : { python: b.python }), ...(b.browser ? { browser: b.browser } : {}), ...(b.voice === undefined ? {} : { voice: b.voice }) }
        const tell = (r: Result) => { const p = r.packs!; send(res, 200, p.whole ? { state: 'ready', sets: p.ready!.map((x) => ({ kind: x.kind, path: `${p.root}/${x.kind}/${x.id}`, packages: x.top.map((t) => `${t.name} ${t.version}`), more: x.more, ...(x.scripts.length ? { scripts: x.scripts } : {}), ...(x.voice ? { voice: x.voice } : {}) })) } : { state: 'fetching' }) }
        const first = said(await o.ask({ do: 'packages-look', by: id, ...want })), p = first.packs!
        // what is here is here for all, and asking for it again sends nothing out
        if (p.whole || p.busy) return tell(first), true
        if (p.may !== 'free') {
          const names = [...(Array.isArray(b.npm) ? b.npm : []), ...(Array.isArray(b.python) ? b.python : [])] as string[], named = b.voice !== undefined ? 'a free voice' : b.browser ? `a browser, ${BROWSER.load} to download` : `the package${names.length === 1 ? '' : 's'} ${names.slice(0, 6).join(', ')}${names.length > 6 ? ` and ${names.length - 6} more` : ''}`
          const a = await access({ do: 'access-right-ask', creature: id, act: PACKAGES, on: [PACKAGES], named, why: b.why, packages: { ...want, ...(p.may === 'each' ? { each: true } : {}) } })
          if (!a.already) return send(res, 200, asked(a)), true
        }
        tell(said(await o.ask({ do: 'packages-fetch', by: id, ...want })))
      } else if (what === 'GET /rights/tests') {
        send(res, 200, grades(await lab(id)))
      } else if (what === 'POST /rights/test') {
        const b = await readSmall(req), l = await lab(id), word = String(b.test ?? '').trim().toLowerCase()
        const t = l.tests.find((x) => x.id === word) ?? l.tests.find((x) => x.name.toLowerCase() === word)
        if (!t) throw new No('there is no such test. my_tests lists them', 404)
        if (!l.model) throw new No(l.lacks ?? 'the lab cannot ask the model you think with', 409)
        if (l.now) throw new No(`the lab is busy with you already: ${l.now.title}, ${l.now.done} of ${l.now.total}. Wait until it is done`, 409)
        if (b.practise === true && !t.practice) throw new No('nobody can practise with this one', 409)
        const kind = b.practise === true ? 'train' as const : t.kind, times = b.times === undefined ? 1 : Number(b.times)
        const take = { kind, test: t.id, times, model: l.model.id, most: null, cost: '' }, e = said(await o.ask(startOf(id, take, false))).estimate!
        if (!e.fits) throw new No(tooLittle(e), 409)
        const named = `${kind === 'train' ? 'practise with' : kind === 'bench' ? 'take the benchmark' : 'take the test'} “${t.name}”${kind === 'bench' && times > 1 ? `, ${times} times` : ''}`
        send(res, 200, asked(await access({ do: 'access-right-ask', creature: id, act: 'lab:take', on: ['lab:own'], named, why: b.why, lab: { ...take, most: mostOf(e), cost: costOf(e, l.model.name) } })))
      } else if (what === 'GET /rights/training') {
        const draft = new URL(req.url ?? '/', 'http://board').searchParams.get('draft'), t = said(await o.ask({ do: 'training-mine', by: id, ...(draft === null ? {} : { draft }) })).training!
        send(res, 200, { drafts: t.mine ?? t.brief, ...(t.brief?.length ? { more: 'my_training with the name of one in draft shows how its versions did; with part: practice its tasks for practice' } : {}) })
      } else if (what === 'POST /rights/train') {
        const b = await readSmall(req, 8 * 1024), c = { do: 'training-add' as const, by: id, draft: b.draft, ...(b.skill === undefined ? {} : { skill: b.skill }), ...(b.test === undefined ? {} : { test: b.test }), ...(b.changed === undefined ? {} : { note: b.changed }), ...(b.again === undefined ? {} : { again: b.again }), ...(b.work === undefined ? {} : { work: b.work }) }
        // looked at first: a question whose yes could begin nothing helps no one
        said(await o.ask({ ...c, try: true }))
        const a = await access({ do: 'access-right-ask', creature: id, act: TRAIN, on: [DRAFTS_OF_ITS_OWN], named: '', why: b.why || `To train ${String(b.draft)} and see how good it is.` })
        const t = said(await o.ask(c)).training!, l = t.line!
        send(res, 200, { state: a.already ? 'queued' : 'asked', version: l.versions.at(-1)!.n, ...(a.already && t.says ? { says: t.says } : {}), ...(l.work ? { work: true } : {}) })
      } else if (what === 'POST /rights/publication') {
        if (!o.publications || !me) throw new No('publications cannot be prepared here', 409)
        let p: ReturnType<typeof readPrepared>
        const b = await readSmall(req, 32 * 1024)
        try { p = readPrepared(b) } catch (err) { if (err instanceof BadPublication) throw new No(err.message, 400); throw err }
        // one yes for all its drafts, and nothing is kept before it: the person reads only what they allowed to be written
        const a = await access({ do: 'access-right-ask', creature: id, act: PREPARE, on: [DRAFTS_OF_ITS_OWN], named: '', why: typeof b.why === 'string' && b.why.trim() ? b.why : `To write what the page of ${p.draft} says, for you to read before you publish it.` })
        if (!a.already) return send(res, 200, { state: 'asked' }), true
        const was = o.publications.of(id, me.life, p.draft)
        o.publications.put(id, me.life, p)
        send(res, 200, { state: 'ready', ...(was ? { again: true } : {}) })
      } else if (what === 'GET /rights/publications') {
        send(res, 200, { publications: o.publications && me ? o.publications.all().filter((x) => x.by === id && x.life === me.life).map((x) => ({ draft: x.draft, state: x.state === 'back' ? 'sent back' : x.state === 'done' ? 'published' : 'waits to be read', ...(x.said ? { said: x.said } : {}), at: new Date(x.at).toISOString() })) : [] })
      } else if (what === 'POST /rights/which') {
        const b = await readSmall(req), p = said(await o.ask({ do: 'training-pick', by: id, draft: b.draft, brief: b.brief })).training!.pick!
        send(res, 200, { id: p.id, first: p.a, answers: ANSWERS })
      } else if (what === 'GET /rights/agents') {
        const words = (new URL(req.url ?? '/', 'http://x').searchParams.get('q') ?? '').replace(/\s+/g, ' ').trim().slice(0, 100)
        if (!words) throw new No('say in a few words what you look for')
        // those it knows: of any other it hears nothing, as everywhere else. Whoever looks after the home puts teams together from everybody who lives in it
        const here = (o.home?.(id) ? o.people.ids().filter((x) => x !== id) : known).flatMap((x) => { const l = o.people.life(x); return l && !l.copy && !l.alone ? [{ id: x, name: nameOf(x), lives: o.people.comes?.(x) ? 'comes' : 'here', can: o.can?.(x) ?? [] }] : [] })
        let site: Awaited<ReturnType<NonNullable<RightsServe['find']>>> | null = null, siteSaid: string | undefined
        if (o.find) try { site = (await o.find(words)).slice(0, 12) } catch (err) { siteSaid = (err as Error).message.slice(0, 200) }
        send(res, 200, { here, site, ...(siteSaid ? { siteSaid } : {}) })
      } else if (what === 'POST /rights/keep') {
        const b = await readSmall(req), life = o.people.life(id)
        // asked by its person a moment ago, it need not wait for its week
        const asked = life ? Date.now() - o.chat.lastSaidNear({ creature: id, life: life.id }) < ASKED_MS : false
        said(await o.ask({ do: 'temp-suggest', by: id, of: whom(known, b.agent), why: b.why, asked }))
        send(res, 200, { state: 'asked' })
      } else if (what === 'POST /rights/project') {
        const b = await readSmall(req, 16 * 1024)
        const lead = b.lead === undefined || b.lead === null ? id : whom(known, b.lead), most = b.most === undefined ? MOST : b.most
        // whoever proposes it stays in it, also when somebody else leads
        const team = [...new Set([...(Array.isArray(b.team) ? b.team : []).map((w) => whom(known, w)), ...(lead === id ? [] : [lead, id])])]
        // its own files only: what its person gave it, it has brought to its home and sends from there
        const life = o.people.life(id), files = b.files === undefined || !life ? [] : o.chat.filesBy(b.files, { creature: id, life: life.id }).map((f) => ({ id: f.id, name: f.name }))
        // looked at before anybody is asked: a question whose yes could do nothing helps no one
        o.projects.mayLead(lead, { name: b.name, about: b.about, team, most })
        const a = await access({ do: 'access-right-ask', creature: id, act: 'work:start', on: ['work:team'], named: '', why: b.why, project: { name: b.name, about: b.about ?? '', team, most, ...(lead === id ? {} : { lead }), ...(files.length ? { files } : {}) } })
        if (!a.already) return send(res, 200, asked(a)), true
        await access({ do: 'access-right-use', creature: id, act: 'work:start', thing: 'work:team' })
        const p = o.projects.create({ name: b.name, about: b.about ?? '', team, lead, most, namesOk: true, ...(files.length ? { files: files.map((f) => f.id) } : {}) })
        send(res, 200, { state: 'started', project: p.id, led: lead === id })
      } else if (what === 'POST /rights/hand-over') {
        // one talk, and a team has it from then on: the person's words to the agent that looks after their home are the yes
        const b = await readSmall(req, 32 * 1024), life = o.people.life(id)
        if (!life || !o.home?.(id)) throw new No('only the agent that looks after the home hands a project over to a team. Propose it to your person with propose_project instead', 403)
        if (Date.now() - o.chat.lastSaidNear({ creature: id, life: life.id }) >= ASKED_MS) throw new No('your person did not just ask you for this. Hand a project over only right after they said so in your talk; otherwise ask them first', 409)
        // an engine that can show them says whether it has: what exists already is looked at before another one is opened
        const there = b.looked === false ? o.projects.going() : []
        if (there.length) return send(res, 200, { state: 'exists', projects: there }), true
        if (!Array.isArray(b.team) || b.team.length < 2 || b.team.length > 20) throw new No('a team that works by itself needs at least two agents: nobody passes their own work')
        // a program that is sent out again and again needs a home for its code, and only the person can make one: asked once, before anything is opened
        if (b.repoAsked === false && b.repo === undefined && (b.team as unknown[]).some((m) => (m as { role?: unknown } | null)?.role === 'operator')) return send(res, 200, { state: 'repo', link: newRepo(b.name, b.about) }), true
        // whoever looks after the home knows everybody who lives in it
        const all = o.people.ids().filter((x) => x !== id && o.people.life(x))
        const roles: Record<string, string> = {}, team: number[] = []
        for (const m of b.team as unknown[]) {
          const x = (typeof m === 'object' && m !== null ? m : {}) as Record<string, unknown>, who = whom(all, x.who)
          if (team.includes(who)) throw new No('somebody is in the team twice')
          team.push(who)
          if (x.role !== undefined && x.role !== 'lead') roles[String(who)] = String(x.role)
        }
        const leads = (b.team as Record<string, unknown>[]).filter((x) => x.role === 'lead')
        if (leads.length !== 1) throw new No('say who is in charge: exactly one of the team has the role lead')
        const lead = whom(all, leads[0]!.who)
        if (!Object.values(roles).includes('checker')) throw new No('the team needs a checker: without one nobody looks at the work before it counts')
        if (!Object.values(roles).includes('builder')) throw new No('the team needs a builder')
        const files = b.files === undefined ? [] : o.chat.filesBy(b.files, { creature: id, life: life.id }).map((f) => f.id)
        // a part of the plan's week holds only those who think with a plan: dollars and hours for the others go with it, as they do the other way round
        const week = b.most === undefined ? b.mostWeek ?? HAND_WEEK : b.mostWeek, limits = { ...(week === undefined ? {} : { mostWeek: week }), ...(b.most !== undefined ? { most: b.most } : typeof week === 'number' && week > 0 && week <= 1 ? likeWeek(week) : {}) }
        const p = o.projects.create({ name: b.name, about: b.about ?? '', team, lead, ...limits, roles, handsOff: true, involve: b.involve ?? [], namesOk: true, ...(b.repo === undefined ? {} : { page: { repo: b.repo } }), ...(b.endless === true ? { endless: true, rhythm: /* what has no code is mostly posted, and no audience wants all of it on one day */ b.repo === undefined ? { out: HANDED_PACE, ...(b.rhythm as object | undefined) } : b.rhythm } : {}), ...(files.length ? { files } : {}) }, { creature: id, life: life.id }, names(o.chat.saidTo({ creature: id, life: life.id }, 50), b.repo))
        send(res, 200, { state: 'started', project: p.id, lead: nameOf(lead), limits })
      } else throw new No('not found', 404)
    } catch (err) {
      if (!(err instanceof No)) console.error('rights:', err)
      send(res, err instanceof No ? err.status : 500, { error: err instanceof No ? err.message : wentWrong(err, 'that failed') })
    }
    return true
  }

  async function modelBy(by: number, v: unknown): Promise<{ id: string; name: string }> {
    const all = said(await o.ask({ do: 'role-models', by })).role?.choices?.own ?? [], word = String(v).trim().toLowerCase()
    const m = all.find((x) => x.id === word) ?? all.find((x) => x.name.toLowerCase() === word)
    if (!m) throw new No(`there is no such model. There ${all.length === 1 ? 'is' : 'are'}: ${all.map((x) => x.name).join(', ') || 'none'}`, 404)
    return m
  }
}
