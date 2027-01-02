import type { IncomingMessage, ServerResponse } from 'node:http'
import type { WordView } from './chat.ts'
import { goodAt, type Candidate, type Tested } from './job-fit.ts'
import type { JobView } from './jobs.ts'
import type { ProjectView, StepView } from './projects.ts'
import { lookFor, type Fits, type Looked } from './search.ts'
import type { StartView } from './starts.ts'
import type { PostFound } from './web-society.ts'
import type { BoardFound } from './whiteboards.ts'

/** Search over the whole house for the owner: GET /api/search. Only words are compared, so no model is asked and nothing is spent. */

export type Key = number | string
type Who = { id: Key; name: string | null }
/** An agent of this machine. */
export type Here = Who & { alive: boolean; /** what it works on */ goals: string[] }
export type Memory = { id: number; kind: string; text: string; at: number }
export type SearchContext = {
  /** those who live on this machine, one after another, so that others are answered in between; copies are left out */
  here(): { id: number; read(): Here | null }[]
  /** those on paired computers */
  afar(): (Who & { alive: boolean })[]
  /** what of its memories fits, the strongest first; null when its brain can't be read */
  memories(id: number, l: Looked, most: number): Memory[] | null
  jobs(): JobView[]; /** those too old for that list which have the words */ olderJobs(l: Looked, most: number): JobView[]; projects(): ProjectView[]; starts(): StartView[]
  /** everyone who can be judged by earlier jobs, tests and what they know */
  candidates(tests: Map<number, Tested[]>): Candidate[]
  tests(): Promise<Map<number, Tested[]>>
  /** what was said in private is taken over from their brains first */
  freshTalk(): void
  rooms(): { id: number; kind: 'one' | 'room'; name: string | null; closed: boolean; members: Who[] }[]
  said(l: Looked, most: number): WordView[]
  files(l: Looked, most: number): { word: number; room: number; name: string; at: number; creature: Key | null; by: string | null }[]
  /** a creature as the page names it */
  key(id: number): Key
  posts(l: Looked, most: number): PostFound[]
  whiteboards(l: Looked): BoardFound[]
  now(): number
  json(res: ServerResponse, status: number, body: unknown): void
}

export const PARTS = ['agents', 'work', 'boards', 'talk', 'memories'] as const
export type Part = (typeof PARTS)[number]
/** So many of each part come at first, and so many when one part is asked for. */
const FEW = 4, MANY = 50
/** What is read from every brain is kept so long: somebody who types asks with each letter. */
const KEEP_MS = 15_000
const MAX_Q = 200
/** Memories that one brain gives at most. */
const EACH = 1000

type Hit = { fits: Fits; at: number; item: Record<string, unknown> }
const best = (l: Hit[]) => l.sort((a, b) => a.fits - b.fits || b.at - a.at).map((x) => x.item)
const short = (t: string) => { const s = t.replace(/\s+/g, ' ').trim(); return s.length > 140 ? `${s.slice(0, 139)}…` : s }
/** What is written on a step besides its title: what it is about, what came of it, what was asked and said. */
const wordsOn = (s: StepView) => [s.about, s.result, s.learned, ...s.answers.flatMap((a) => [`${a.question} ${a.answer}`]), ...s.comments.map((x) => x.text)].filter((t): t is string => !!t)
const breath = () => new Promise<void>((r) => { setImmediate(r) })

export function searchRoutes(c: SearchContext) {
  let kept: { at: number; agents: Promise<Here[]>; candidates?: Promise<Candidate[]> } | null = null
  async function everyone(): Promise<Here[]> {
    const out: Here[] = []
    for (const x of c.here()) { await breath(); const h = x.read(); if (h) out.push(h) }
    return out
  }
  /** Read anew when it is old; those who ask meanwhile wait for the same answer. */
  function now() {
    const t = c.now()
    if (!kept || t < kept.at || t - kept.at > KEEP_MS) {
      try { c.freshTalk() } catch (err) { console.error('web: search, talk', err) }
      const k = kept = { at: t, agents: everyone() }
      k.agents.catch(() => { if (kept === k) kept = null })
    }
    return kept
  }

  async function agents(q: string, l: Looked, all: () => ProjectView[]): Promise<Record<string, unknown>[]> {
    const k = now(), here = await k.agents, projects = all().filter((p) => !['done', 'ended'].includes(p.state))
    const hits = here.flatMap((a): Hit[] => {
      const named = a.name === null ? null : l.fits(a.name)
      const goal = a.alive ? a.goals.find((g) => l.in(g)) : undefined, leads = a.alive ? projects.find((p) => p.lead?.id === a.id && l.in(p.name)) : undefined
      const why = leads ? { kind: 'leads', text: leads.name } : goal ? { kind: 'goal', text: l.part(goal) } : null
      return named === null && !why ? [] : [{ fits: named ?? 3, at: a.alive ? 1 : 0, item: { id: a.id, name: a.name, alive: a.alive, why } }]
    })
    for (const a of c.afar()) { const f = a.name === null ? null : l.fits(a.name); if (f !== null) hits.push({ fits: f, at: a.alive ? 1 : 0, item: { ...a, why: null } }) }
    const out = best(hits), has = new Set(out.map((x) => x.id))
    // that one is asked with the words as they are, and had nothing to say
    if (l.close) return out
    const good = goodAt(q, await (k.candidates ??= c.tests().then((t) => c.candidates(t)))) ?? []
    // everybody knows a little of many things: that counts only when nobody has more to do with it
    const more = good.flatMap((g) => { const why = g.why.find((w) => w.kind !== 'knows') ?? (out.length ? undefined : g.why[0]); return !has.has(g.id) && why ? [{ id: g.id, name: g.name, alive: true, why }] : [] })
    const proven = more.filter((x) => x.why.kind !== 'knows')
    return [...out, ...(out.length || proven.length ? proven : more)]
  }
  function work(l: Looked, all: () => ProjectView[]): Record<string, unknown>[] {
    const hits: Hit[] = []
    for (const j of [...c.jobs(), ...c.olderJobs(l, MANY * 4)]) {
      const r = j.run?.result, f = l.fits(j.text, [j.came?.name, j.came?.title, r?.title, r?.about, r?.text, ...(r?.files.map((x) => x.name) ?? []), ...(r?.items.map((x) => `${x.title} ${x.about}`) ?? [])].filter(Boolean).join('\n'))
      if (f !== null) hits.push({ fits: f, at: j.run?.since ?? j.createdAt, item: { kind: 'job', id: j.id, title: short(j.text), state: j.state, group: j.group, series: j.series, who: j.who, nextAt: j.nextAt, at: j.run?.since ?? j.createdAt } })
    }
    for (const p of all()) {
      // the step that is called so, else the one on which it was written, the newest first
      const named = p.steps.find((s) => l.in(s.title)), f = l.fits(p.name, [p.about, p.gives, ...p.steps.flatMap((s) => [s.title, ...wordsOn(s)]), ...p.files.map((x) => x.name), ...(p.endless?.reports.map((r) => r.text) ?? [])].filter(Boolean).join('\n'))
      const at = named || l.in([p.about, p.gives].filter(Boolean).join('\n')) ? undefined : p.steps.findLast((s) => wordsOn(s).some((t) => l.in(t))), step = named ?? at, says = at && wordsOn(at).findLast((t) => l.in(t))
      if (f !== null) hits.push({ fits: f, at: p.endedAt ?? p.startedAt ?? p.createdAt, item: { kind: 'project', id: p.id, title: p.name, state: p.state, step: f > 2 && step ? { id: step.id, title: step.title, ...(says ? { /** what was written on it */ text: l.part(says) } : {}) } : null, team: p.team, done: p.done, of: p.of, at: p.endedAt ?? p.startedAt ?? p.createdAt } })
    }
    for (const s of c.starts()) {
      const f = l.fits(s.name, s.text)
      if (f !== null) hits.push({ fits: f, at: s.createdAt, item: { kind: 'start', id: s.id, title: s.name, text: l.part(s.text), on: s.on, at: s.createdAt } })
    }
    return best(hits)
  }
  /** A closed room can't be opened, so nothing from there is shown. */
  const open = () => new Map(c.rooms().filter((r) => !r.closed).map((r) => [r.id, r]))
  function boards(l: Looked): Record<string, unknown>[] {
    const hits = c.whiteboards(l).map((b): Hit => ({ fits: b.fits, at: b.changedAt, item: { kind: 'whiteboard', id: b.id, title: b.title, closed: b.closed, members: b.members, text: b.text, on: b.on, at: b.changedAt } }))
    const rooms = open()
    for (const f of c.files(l, MANY * 4)) {
      if (!rooms.has(f.room)) continue
      const fits = l.fits(f.name)
      if (fits !== null) hits.push({ fits, at: f.at, item: { kind: 'file', id: f.word, room: f.room, title: f.name, who: f.creature === null ? null : { id: f.creature, name: f.by }, at: f.at } })
    }
    return best(hits)
  }
  function talk(l: Looked): Record<string, unknown>[] {
    const rooms = open(), named: Hit[] = [], said: Hit[] = []
    for (const r of rooms.values()) { const f = r.kind === 'room' && r.name ? l.fits(r.name) : null; if (f !== null) named.push({ fits: f, at: 0, item: { kind: 'room', id: r.id, title: r.name, members: r.members } }) }
    for (const w of c.said(l, MANY * 4)) {
      const r = rooms.get(w.room)
      if (!r) continue
      said.push({ fits: 3, at: w.at, item: { kind: 'said', id: w.id, room: w.room, in: r.kind === 'room' ? r.name : null, with: r.kind === 'one' ? r.members[0]?.name ?? null : null, text: l.part(w.text), who: w.creature === null ? null : { id: c.key(w.creature), name: w.name }, at: w.at } })
    }
    for (const p of c.posts(l, MANY + 1)) said.push({ fits: 3, at: p.at, item: { kind: 'post', id: p.thread, board: p.board, in: p.boardName, title: p.title, text: p.text, who: p.who, at: p.at } })
    return [...best(named), ...best(said)]
  }
  async function memories(l: Looked, gone: () => boolean): Promise<{ items: Record<string, unknown>[]; unread: Who[] }> {
    const hits: (Hit & { n: number })[] = [], unread: Who[] = c.afar().filter((a) => a.alive).map(({ id, name }) => ({ id, name }))
    for (const a of await now().agents) {
      if (!a.alive) continue
      await breath()
      if (gone()) break
      const found = c.memories(a.id as number, l, EACH)
      if (!found) { unread.push({ id: a.id, name: a.name }); continue }
      // each one's strongest first, so that nobody's many memories hide those of the others
      let n = 0
      for (const m of found) { const f = l.fits(m.text); if (f !== null) hits.push({ fits: f, n: n++, at: m.at, item: { id: m.id, kind: m.kind, text: l.part(m.text, 200), who: { id: a.id, name: a.name }, at: m.at } }) }
    }
    return { items: hits.sort((a, b) => a.fits - b.fits || a.n - b.n || b.at - a.at).map((x) => x.item), unread }
  }

  async function answer(q: string, only: Part | null, gone: () => boolean) {
    const missing = new Set<Part>()
    let unread: Who[] = [], close = false
    const parts: { part: Part; found: number; more: boolean; items: Record<string, unknown>[] }[] = []
    let asked: ProjectView[] | null = null
    const projects = () => asked ??= c.projects()
    const of: Record<Part, (l: Looked) => Record<string, unknown>[] | Promise<Record<string, unknown>[]>> = { agents: (l) => agents(q, l, projects), work: (l) => work(l, projects), boards, talk, memories: async (l) => { const m = await memories(l, gone); unread = m.unread; return m.items } }
    const look = async (l: Looked) => { for (const part of only ? [only] : PARTS) {
      if (gone()) break
      // one thing that can't be read takes nothing from the others
      try { const all = await of[part](l); if (all.length) parts.push({ part, found: Math.min(all.length, MANY), more: all.length > MANY, items: all.slice(0, only ? MANY : FEW) }) } catch (err) { console.error('web: search', part, err); missing.add(part) }
    } }
    const l = lookFor(q)
    if (l) await look(l)
    // what comes close is an offer for when there is nothing else; what could not be read may have had the words themselves
    if (l && !parts.length && !missing.size && !gone()) { await look(lookFor(q, true)!); close = parts.length > 0 }
    return { q, parts, missing: [...missing], ...(close ? { /** nothing has the words as they were written, and this comes close */ close } : {}), /** those whose memories were not looked through */ unread }
  }

  return async (_req: IncomingMessage, res: ServerResponse, path: string, query: URLSearchParams): Promise<boolean> => {
    if (path !== '/api/search' || _req.method !== 'GET') return false
    const q = (query.get('q') ?? '').trim(), part = query.get('part')
    if (q.length > MAX_Q) { c.json(res, 400, { ok: false, error: `look for up to ${MAX_Q} characters` }); return true }
    if (part !== null && !(PARTS as readonly string[]).includes(part)) { c.json(res, 400, { ok: false, error: `part is one of: ${PARTS.join(', ')}` }); return true }
    // whoever types on has no use for this answer any more
    const a = await answer(q, part as Part | null, () => res.destroyed)
    if (!res.destroyed) c.json(res, 200, a)
    return true
  }
}
