import { followZone } from './zone.ts'
import { makePublications } from './publications.ts'
import { Evoflock } from './evoflock.ts'
import { kindsBy } from './wants.ts'
import { readLives } from './lives.ts'
import { leavesAt } from './temporary.ts'
import { tellLate } from './asks.ts'
import { readOnTask, waitsForYou } from './on-task.ts'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Board } from './board.ts'
import { remoteAuthor, remoteName, startBoardServer } from './board-server.ts'
import { Hosts } from './pairing.ts'
import { farDoor } from './far-door.ts'
import { boardServerCert } from './tls.ts'
import { creatureOfToken, PLACES_FILE } from './board-tokens.ts'
import { nameReader, rootsFromEnv } from './names.ts'
import { systemNow } from './clock.ts'
import { Afar, chatFromAfar, withAfar } from './afar.ts'
import { Chat } from './chat.ts'
import { chatForCreature, peopleHere } from './chat-serve.ts'
import { accessGate } from './access-gate.ts'
import { helperClient } from './helper-client.ts'
import { howIs, roleForCreature } from './role-serve.ts'
import { pathsOf } from './creatures.ts'
import { Projects } from './projects.ts'
import { rightsForCreature } from './rights-serve.ts'
import { teamNews } from './team-news.ts'
import { trainingNews } from './training-news.ts'
import { finishHandOvers } from './hand-over.ts'
import { callForSteps, costsFrom, lookAfter, projectForCreature, tellDelivery, useFrom } from './project-serve.ts'
import { faultsAt, online, visit } from './site-visit.ts'
import { isHome, readHome } from './home.ts'
import { whiteboardForCreature } from './whiteboard-serve.ts'
import { Whiteboards } from './whiteboards.ts'
import { Jobs } from './jobs.ts'
import { jobForCreature } from './job-serve.ts'
import { openBrain } from './brain-read.ts'
import { placeForCopies } from './place-serve.ts'
import { readIndex } from './version-list.ts'
import { factsOf, stampOf, steady, type Stamp } from './steady.ts'

// The board the creatures share. Runs as keeper; creatures reach it on their network's gateway, creature 1 on this host.
const keeperData = process.env.KEEPER_DATA
const creatureData = process.env.CREATURE_DATA
if (!keeperData || !creatureData) {
  console.error('KEEPER_DATA and CREATURE_DATA must be set')
  process.exit(1)
}
followZone(keeperData)
const nameOf = nameReader(rootsFromEnv(keeperData), creatureData)
const FED_PORT = Number(process.env.BOARD_FED_PORT ?? 8443)
const board = new Board(join(keeperData, 'board', 'board.db'), systemNow)
// the chat's rooms, on the same address: for the creatures of this host, and further down for those of paired hosts
const roots = rootsFromEnv(keeperData)
const people = peopleHere(roots, creatureData, process.env.BARE_HOST !== 'off', systemNow)
const hosts = new Hosts(keeperData, systemNow, { boardPort: FED_PORT })
const afar = new Afar(keeperData, systemNow, hosts)
const chat = new Chat(join(keeperData, 'board', 'chat.db'), systemNow, withAfar(people, afar.people))
// what a creature with a role can do, on the same address again: the helper says each time whether it has one
const helper = helperClient(process.env.HELPER_SOCKET ?? '/run/keeper/helper.sock')
const how = (id: number) => {
  const dir = id === 1 ? creatureData : pathsOf(roots, id).data, t = id === 1 ? null : readOnTask(pathsOf(roots, id).keeper, people.life(id)?.id)
  // one that comes for tasks is stopped between them, and takes jobs all the same
  return howIs(join(dir, 'brain.db'), t ? t.held === true : existsSync(join(dir, 'control', 'pause')), systemNow(), t?.ready)
}
const role = roleForCreature({ people, chat, board, ask: (c) => helper(c), how, mind: (id) => {
  const at = id === 1 ? { data: creatureData, keeper: keeperData } : pathsOf(roots, id)
  return { brain: join(at.data, 'brain.db'), hidden: readIndex(join(at.keeper, 'backups')).forgotten }
} })
// and the projects it is in with others
const projects = new Projects(join(keeperData, 'board', 'projects.db'), systemNow, people, () => chat)
const delivery = tellDelivery(projects, (c) => helper(c))
/** Whether it is the one that looks after the home. */
const home = (id: number): boolean => { try { return isHome(readHome(keeperData), id, people.life(id)?.id) } catch { return false } }
const project = projectForCreature({ projects, chat, how, home, ask: (c) => helper(c), changed: delivery })
// what the person changed in a team is seen here, and a relay that started anew hears it again
// until it heard it nothing goes out, so after a start this does not wait long
let due = 0
const tell = async () => { if (performance.now() >= due && await delivery()) due = performance.now() + 29_000 }
setInterval(() => { void tell() }, 3000).unref()
void tell()
// a moment after something went out, the places it runs at are looked at
let visiting = false
setInterval(() => {
  if (visiting) return
  visiting = true
  void (async () => {
    // without an internet of its own it says nothing: it is asked again in a moment
    const look = async (url: string) => { const r = await visit(url).catch((err: Error) => ({ ok: false, why: err.message, inside: false })); return r.ok || r.inside || await online() ? r : null }
    for (const l of projects.dueLooks()) { const r = await look(l.url); if (r) projects.looked(l.id, r.ok, r.why) }
    for (const l of projects.dueSites()) { const r = await look(l.url); if (r) projects.siteLooked(l.project, l.url, r.ok, r.why) }
    for (const l of projects.dueFaults()) { const r = await faultsAt(l.ask, l.headers); if (r.ok || await online()) projects.faultsRead(l.project, l.url, r) }
  })().catch((err) => console.error('projects: a look at where it runs failed:', (err as Error).message)).finally(() => { visiting = false })
}, 20_000).unref()
// and how it asks its person for what it may not do yet
/** What one is good at, in its own words: its three strongest skills. */
const canDo = (id: number): string[] => {
  let db
  try { db = openBrain(join(pathsOf(roots, id).data, 'brain.db')); return db.prepare("SELECT text FROM nodes WHERE kind = 'skill' AND archived = 0 ORDER BY strength DESC, id LIMIT 3").all().map((r) => String(r.text).slice(0, 200)) } catch { return [] } finally { db?.close() }
}
// agents ask evoflock.com only for a list by a few words; no account is used for that
const site = new Evoflock({ dir: keeperData, clock: systemNow, log: () => {} })
const rights = rightsForCreature({ people, chat, projects, ask: (c) => helper(c), can: canDo, home, publications: makePublications(join(keeperData, 'board', 'publications.json'), systemNow),
  find: async (words) => (await site.find({ q: words, tag: null, sort: 'downloads', page: null, official: null })).agents.map((a) => ({ ref: `@${a.maker}/${a.agent}`, name: a.name, about: a.tagline, official: a.official, tags: a.tags })) })
// and the whiteboards it works on
const whiteboards = new Whiteboards(join(keeperData, 'board', 'whiteboards.db'), systemNow, people, (to, d) => chat.tellBoard(to, d))
const whiteboard = whiteboardForCreature({ whiteboards, chat, access: (id) => access(id), level: async (creature, board, level) => {
  const r = await helper({ do: 'access-wb-set', creature, board, level })
  if (!r.ok) throw new Error(r.error ?? 'what it may do there could not be kept')
  access.forget(creature)
  return r.access?.was ?? null
} })
// and the jobs it does alone; what is due begins here
const jobs = new Jobs(join(keeperData, 'board', 'jobs.db'), systemNow, people, () => chat)
const job = jobForCreature({ jobs, chat, how, called: (by, who, n) => projects.calledAgain(by, who, n), can: canDo })
/** What the one who does a job is at this moment: see steady.ts. */
const stampFor = async (id: number): Promise<Stamp | null> => {
  const at = id === 1 ? { data: creatureData, keeper: keeperData } : pathsOf(roots, id)
  const r = await helper({ do: 'bounds-get' }, id)
  const reach = r.ok && r.bounds ? { internet: r.bounds.internet, commands: r.bounds.commands } : r.status === 409 && /switched off/.test(r.error ?? '') ? { internet: true, commands: true } : null
  const m = await helper({ do: 'creature-model-get' }, id)
  return stampOf(steady(factsOf({ brain: join(at.data, 'brain.db'), data: at.data, backups: join(at.keeper, 'backups'), reach, calm: m.ok && m.mind?.model?.calm === true }), systemNow()))
}
setInterval(() => { try { jobs.settle() } catch (err) { console.error('jobs:', (err as Error).message) } }, 15_000)
setInterval(() => { try { teamNews(chat, people) } catch (err) { console.error('teams:', (err as Error).message) } }, 5000)
let training = false
setInterval(() => {
  if (training) return
  training = true
  trainingNews((c) => helper(c), chat).catch((err) => console.error('training:', (err as Error).message)).finally(() => { training = false })
}, 10_000)
let handing = false
setInterval(() => {
  if (handing) return
  handing = true
  finishHandOvers({ projects, whiteboards, people, ask: helper, now: systemNow, forget: (id) => access.forget(id) }).catch((err) => console.error('handing over:', (err as Error).message)).finally(() => { handing = false })
}, 5000)
// which kinds of connections each one may use, for what a plan says is missing: asked now and then, null until it is known
let kinds: Map<number, Set<string>> | null = null
projects.callCost = (id) => jobs.callCost(id)
projects.has = (id) => (kinds ? kinds.get(id) ?? new Set() : null)
async function lookAtConnections(): Promise<void> {
  if (!people.ids().some((id) => people.wants?.(id))) return
  const r = await helper({ do: 'connection-list' }, 1)
  if (r.ok && r.connect?.connections) kinds = kindsBy(r.connect.connections)
}
// who comes for tasks is called when a job waits for it, and goes when none does (on-task.ts)
const OVER_MS = 2 * 60_000, hurried = new Set<number>()
let calling = false, ticks = 0
const whoWaits = waitsForYou(async () => (await helper({ do: 'ask-list' })).ask, systemNow, (l) => tellLate(l, chat))
async function callForTasks(): Promise<void> {
  jobs.beat()
  const all = ticks++ % 20 === 0
  if (ticks % 5 === 1) lookAtConnections().catch((err) => console.error('connections:', (err as Error).message))
  await Promise.all(people.ids().map(async (id) => {
    const life = people.life(id), t = life && id !== 1 ? readOnTask(pathsOf(roots, id).keeper, life.id) : null
    if (!life || !t || t.held) return
    const me = { creature: id, life: life.id }, longest = t.minutes * 60_000
    // while it rests and waits for a yes, such as for a voice or a film that costs money, its time stands still
    const at = jobs.calls(me).run
    if (at !== null) jobs.hold(at, how(id).state === 'asleep' && (await whoWaits()).has(id))
    const c = jobs.calls(me)
    const cut = c.run !== null && c.ms > longest + OVER_MS
    if (cut) jobs.cut(c.run!, t.minutes)
    const hurry = !cut && c.run !== null && c.ms > longest && !hurried.has(c.run)
    if (hurry) hurried.add(c.run!)
    const { work } = cut ? jobs.calls(me) : c
    // nothing to do for one that is gone; looked at now and then all the same
    if (t.ready && t.gone && !work && !all) return
    const r = await helper({ do: 'task-step', work, ...(hurry ? { hurry } : {}), ...(cut ? { cut } : {}) }, id)
    if (!r.ok) console.error(`creature ${id} could not come or go:`, r.error)
  }))
}
setInterval(() => {
  if (calling) return
  calling = true
  try { callForSteps(projects, jobs) } catch (err) { console.error('steps:', (err as Error).message) }
  callForTasks().catch((err) => console.error('tasks:', (err as Error).message)).finally(() => { calling = false })
}, 3_000)
const use = useFrom((id) => join(id === 1 ? creatureData : pathsOf(roots, id).data, 'brain.db'), systemNow)
let looking = false
setInterval(() => {
  if (looking) return
  looking = true
  Promise.all([
    lookAfter(projects, helper, use, whoWaits).catch((err) => console.error('projects:', (err as Error).message)),
    jobs.count(costsFrom(helper, use)).catch((err) => console.error('jobs:', (err as Error).message)),
    jobs.stamp(stampFor).catch((err) => console.error('jobs:', (err as Error).message)),
    projects.stamp(stampFor).catch((err) => console.error('projects:', (err as Error).message)),
  ]).finally(() => { looking = false })
}, 60_000)
// those that are here only for some work leave when that is done, and are erased some time later (temporary.ts)
async function lookAfterTemporary(): Promise<void> {
  for (const id of people.ids()) {
    const l = id === 1 ? undefined : readLives(pathsOf(roots, id).keeper).find((x) => x.diedAt === null)
    if (!l?.temp) continue
    const me = { creature: id, life: l.lifeId }, a = jobs.seenOf(me), b = projects.seenOf(me)
    const leaves = leavesAt(l.temp, { open: a.open || b.open, took: Math.max(a.took, b.took), last: Math.max(a.last, b.last), said: chat.lastSaidNear(me) })
    if (leaves === (l.temp.leaves ?? null) && (leaves === null || leaves > systemNow())) continue
    const r = await helper({ do: 'temp-step', leaves }, id)
    if (!r.ok) console.error(`creature ${id}, here for some work:`, r.error)
  }
}
let tidying = false, rounds = 0
setInterval(() => {
  if (tidying) return
  tidying = true
  const sweep = rounds++ % 60 === 0
  lookAfterTemporary().then(async () => { if (sweep) { const r = await helper({ do: 'temp-sweep' }); if (!r.ok) console.error('erasing:', r.error) } }).catch((err) => console.error('temporary:', (err as Error).message)).finally(() => { tidying = false })
}, 60_000)
// copies in an experiment reach their place here, and nothing else
const apart = placeForCopies({ creatureOf: creatureOfToken(keeperData, PLACES_FILE), ask: (c) => helper(c) })
// what the policies let each do on the boards and in the rooms: the helper keeps them
const access = accessGate((c, id) => helper({ ...c, creature: id }))
const s = await startBoardServer({ board, apart, access, also: async (id, req, res) => await chatForCreature(chat, id, req, res, access) || await role(id, req, res) || await rights(id, req, res) || await project(id, req, res) || await job(id, req, res) || await whiteboard(id, req, res), port: Number(process.env.BOARD_PORT ?? 8090), host: process.env.BOARD_HOST ?? '0.0.0.0', creatureOf: creatureOfToken(keeperData), nameOf })
console.log(`board listening on ${s.port}`)
// creatures of paired hosts, through their host over mutual TLS
const fed = await startBoardServer({ board, apart: farDoor({ hosts, relay: `http://127.0.0.1:${Number(process.env.RELAY_PORT ?? 8091)}` }), also: chatFromAfar(chat, afar, remoteName), port: FED_PORT, host: '0.0.0.0', creatureOf: () => null, nameOf: () => null,
  tls: boardServerCert(join(keeperData, 'tls')), who: (req) => remoteAuthor(keeperData, hosts, req) })
console.log(`board for paired hosts listening on ${fed.port}`)
process.on('SIGTERM', () => { void Promise.all([s.close(), fed.close()]).then(() => process.exit(0)) })
