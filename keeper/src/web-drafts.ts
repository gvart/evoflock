import { readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Category } from './bench-pack.ts'
import type { Chat } from './chat.ts'
import { MAX_GENOME, parseGenome, type Genome, type Needs } from './genes.ts'
import { oddOf, type OddLine } from './genome-check.ts'
import { draftMark, type Shown } from './genomes.ts'
import type { AnyCommand } from './helper-client.ts'
import type { Result } from './helper.ts'
import { isCategory, type Purposes } from './purposes.ts'
import { MOST, type Prepared, type Publications } from './publications.ts'
import { wentWrong } from './full.ts'

/** The agents that were written here and not woken: /api/drafts. They lie in three places, and nobody would look for them there:
 *  in the home of the agent that wrote them, in the messages it sent them with, and with the files of the lab (what a practice
 *  kept, and files the person brought). Here they are one list. Of one name the newest stands for all, with the older ones behind it. */
export type Draft = { /** draftMark: the same wherever a copy lies */ id: string; name: string; at: number
  /** the agent here that wrote it; null: a practice made it, or the person brought it */ by: { id: number; name: string | null } | null
  /** wrote: by an agent here; grown: in a practice here; brought: by the person */ how: 'wrote' | 'grown' | 'brought'; /** what it is for */ category: Category
  about: string | null; /** how many files it brings along */ files?: number; skills: number; needs: Needs | null; /** lines to look at twice */ odd: number
  /** it took a test or a benchmark here */ tested: boolean; /** its file in the lab, once it is there */ genome: string | null; /** the files it was sent with in Talk */ sent?: string[]
  /** the agent that wrote it prepared what its page says, and it waits to be read or was sent back */ prepared?: { state: Prepared['state']; at: number }; older: { id: string; at: number; sent?: string[] }[] }
type One = Omit<Draft, 'older' | 'category'> & { file: Genome; /** what it says of itself */ says?: Category }

/** A file that calls itself one and can't be read as one: `name` is what it says it is called, or its file's name. */
export type Broken = { name: string; at: number; by: string | null; why: string }

/** What is read again only after this long: every look into a home is a process of its own. */
const KEPT_MS = 20_000, MAX_SENT = 400

export function draftRoutes(c: {
  /** who lives in this house, and may have written some */ writers(): { id: number; name: string | null; life: number | null }[]
  ask(cmd: AnyCommand, creature?: number): Promise<Result>; chat(): Chat | null; now(): number
  purposes: Purposes; readBody(req: IncomingMessage): Promise<unknown>
  /** what agents prepared for the pages of their drafts */ publications?: Publications
  json(res: ServerResponse, status: number, v: unknown): void; log(payload: Record<string, unknown>): void
}) {
  const oneOf = (g: Genome, x: Pick<One, 'at' | 'by' | 'how'> & { genome?: string; tested?: boolean; sent?: string[]; says?: Category }): One => ({ id: draftMark(g), name: g.name, about: g.genes.self ?? null, ...(g.files?.length ? { files: g.files.length } : {}), skills: g.genes.skills?.length ?? 0, needs: g.needs ?? null, odd: oddOf(g).length, file: g, genome: null, tested: false, ...x })
  // its category stands beside the genome, which has no place for it
  type Read = { g: Genome; says?: Category } | { name: string | null; why: string }
  const read = (text: string): Read => {
    let v: { category?: unknown; name?: unknown } | null
    try { v = JSON.parse(text) } catch { return { name: null, why: 'it is not whole' } }
    try { return { g: parseGenome(v), ...(isCategory(v?.category) ? { says: v.category } : {}) } }
    catch (err) { return { name: typeof v?.name === 'string' ? v.name.replace(/[\p{C}\p{Z}]+/gu, ' ').trim().slice(0, 80) || null : null, why: (err as Error).message.slice(0, 300) } }
  }
  /** "drafts/Torwend (earlier 2).genome" is Torwend. */
  const called = (file: string) => file.replace(/\.genome$/i, '').replace(/ \(earlier \d+\)$/, '')

  type Found = { all: Map<string, One>; /** agents whose home could not be read */ away: string[]; broken: Broken[] }
  let kept: { at: number; /** the file that was sent last */ last: string | undefined; found: Promise<Found> } | null = null
  // a file that was sent never changes
  const sent = new Map<string, Read>()
  async function look(): Promise<Found> {
    const all = new Map<string, One>(), away: string[] = [], broken: Broken[] = []
    /** The same one in two places was written when it was seen first. */
    const add = (x: One) => { const was = all.get(x.id); all.set(x.id, was ? { ...was, at: Math.min(was.at, x.at), by: was.by ?? x.by, how: was.how === 'brought' ? x.how : was.how, genome: was.genome ?? x.genome, tested: was.tested || x.tested, ...(was.says ?? x.says ? { says: was.says ?? x.says } : {}), ...(was.sent || x.sent ? { sent: [...(was.sent ?? []), ...(x.sent ?? [])] } : {}) } : x) }
    const here = c.writers()
    for (const w of here) {
      const r = await c.ask({ do: 'home-drafts' }, w.id)
      if (!r.ok) { away.push(w.name ?? `Agent ${w.id}`); continue }
      for (const d of r.drafts ?? []) {
        const f = read(d.text)
        if ('g' in f) add(oneOf(f.g, { at: d.at, by: { id: w.id, name: w.name }, how: 'wrote', ...(f.says ? { says: f.says } : {}) }))
        else broken.push({ name: f.name ?? called(d.name), at: d.at, by: w.name ?? `Agent ${w.id}`, why: f.why })
      }
    }
    const chat = c.chat()
    for (const f of chat?.sentAgents(MAX_GENOME, MAX_SENT) ?? []) {
      if (!sent.has(f.file)) try { sent.set(f.file, read(readFileSync(chat!.fileAt(f.file), 'utf8'))) } catch { continue }
      // under the name it has today, as with the drafts in its home; one that lived there before it keeps the name it had
      const s = sent.get(f.file)!, w = here.find((x) => x.id === f.creature && x.life === f.life), by = w ? w.name : f.by
      if (!('g' in s)) broken.push({ name: s.name ?? called(f.name), at: f.at, by: by ?? `Agent ${f.creature}`, why: s.why })
      else add(oneOf(s.g, { ...(s.says ? { says: s.says } : {}), at: f.at, by: { id: f.creature, name: by }, how: 'wrote', sent: [f.file] }))
    }
    // what came from evoflock.com is somebody else's, and stands under Shared agents
    for (const g of (await c.ask({ do: 'genome-list' })).genomes ?? []) {
      if (g.from) continue
      const r = await c.ask({ do: 'genome-get', id: g.id })
      if (r.genome) add(oneOf(r.genome, { at: g.at, by: g.wrote === undefined ? null : { id: g.wrote, name: null }, how: g.wrote !== undefined ? 'wrote' : g.grown ? 'grown' : 'brought', genome: g.id, tested: !!(r.check?.tests.length || r.check?.benchmarks.length) }))
    }
    return { all, away, broken }
  }
  const found = (fresh = false): Promise<Found> => {
    // one that was just sent is there at once
    const last = c.chat()?.sentAgents(MAX_GENOME, 1)[0]?.file
    if (fresh || !kept || kept.last !== last || c.now() - kept.at > KEPT_MS || c.now() < kept.at) { const f = look(); kept = { at: c.now(), last, found: f }; f.catch(() => { if (kept?.found === f) kept = null }) }
    return kept!.found
  }
  const brief = (x: One) => ({ id: x.id, at: x.at, ...(x.sent ? { sent: x.sent } : {}) })
  /** What its writer prepared for its page, while that writer lives the life it wrote it in. */
  const preparedOf = (x: Pick<One, 'name' | 'by' | 'how'>): Prepared | null => {
    if (!c.publications || x.how !== 'wrote' || !x.by) return null
    const w = c.writers().find((y) => y.id === x.by!.id)
    return w ? c.publications.of(w.id, w.life, x.name) : null
  }
  const told = (p: Prepared | null) => (p && p.state !== 'done' ? { prepared: { state: p.state, at: p.at } } : {})
  const key = (name: string) => name.normalize('NFKC').trim().toLowerCase()
  function listed({ all }: Found): Draft[] {
    const by = new Map<string, One[]>()
    for (const x of all.values()) by.set(key(x.name), [...(by.get(key(x.name)) ?? []), x])
    return [...by.values()].map((l): Draft => {
      const [{ file: _, says, ...first }, ...older] = l.sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1)) as [One, ...One[]]
      return { ...first, ...told(preparedOf(first)), category: c.purposes.ofDraft(first.name, first.about, says), older: older.map(brief) }
    }).sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1))
  }
  /** One that was written well since is no news any more, and a copy of one is said once. */
  function unread({ all, broken }: Found): Broken[] {
    const good = new Map<string, number>(), said = new Map<string, Broken>()
    for (const x of all.values()) good.set(key(x.name), Math.max(good.get(key(x.name)) ?? 0, x.at))
    for (const b of broken.sort((x, y) => y.at - x.at)) if (!said.has(key(b.name)) && !((good.get(key(b.name)) ?? -1) >= b.at)) said.set(key(b.name), b)
    return [...said.values()]
  }
  async function one(id: string): Promise<{ draft: Draft; genome: Genome; odd: OddLine[]; prepared?: Prepared } | null> {
    const f = await found(), x = f.all.get(id) ?? (await found(true)).all.get(id)
    if (!x) return null
    const { file: genome, says, ...rest } = x, p = preparedOf(x)
    return { ...(p ? { prepared: p } : {}), draft: { ...rest, ...told(p), category: c.purposes.ofDraft(x.name, x.about, says), older: [...(await found()).all.values()].filter((y) => y.id !== id && key(y.name) === key(x.name)).sort((a, b) => b.at - a.at).map(brief) }, genome, odd: oddOf(genome) }
  }
  /** Lays it with the files of the lab, where it can be woken, measured and given away from. Once, however often it is asked for. */
  async function bring(id: string): Promise<{ status: number; genome?: Shown; error?: string }> {
    const x = await one(id)
    if (!x) return { status: 404, error: 'This draft is not here any more.' }
    const there = (await c.ask({ do: 'genome-list' })).genomes?.find((g) => g.mark === id && !g.from && (x.draft.how !== 'wrote' || g.wrote !== undefined))
    if (there) return { status: 200, genome: there }
    const r = await c.ask({ do: 'genome-add', genome: x.genome, ...(x.draft.how === 'wrote' && x.draft.by ? { wrote: x.draft.by.id } : {}) })
    c.log({ do: 'genome-add', ok: r.ok, ...(r.card ? { id: r.card.id } : {}), ...(r.error ? { error: r.error } : {}) })
    kept = null
    return r.ok && r.card ? { status: 200, genome: r.card } : { status: r.status ?? 400, error: r.error ?? 'the helper failed' }
  }

  /** Whether it was one of these addresses. */
  return async (req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> => {
    const said = /^\/api\/drafts\/([0-9a-f]{16})\/prepared$/.exec(path)
    if (said && req.method === 'POST') {
      if (req.headers.origin === undefined) { c.json(res, 403, { ok: false, error: 'cross-origin request refused' }); return true }
      try {
        const b = await c.readBody(req) as { back?: unknown; done?: unknown } | null, x = await one(said[1]!), p = x?.prepared
        if (!x || !p || !c.publications) { c.json(res, 404, { ok: false, error: 'Nothing was prepared for this draft.' }); return true }
        const note = typeof b?.back === 'string' ? b.back.replace(/\s+/g, ' ').trim().slice(0, MOST.said) : ''
        if (b?.done !== true && !note) { c.json(res, 400, { ok: false, error: 'Say what it should change.' }); return true }
        c.publications.say(p.by, p.draft, b?.done === true ? 'done' : 'back', note)
        // the one that wrote it hears what became of it
        try { c.chat()?.tellAnswer(p.by, b?.done === true ? `Your person published ${p.draft} with what you prepared for its page, changed where they liked.` : `Your person read what you prepared for the page of ${p.draft} and sent it back: “${note}” Change it and hand it in again with prepare_publication.`, b?.done !== true) } catch (err) { console.error('web: telling of a publication', err) }
        c.log({ do: 'publication-said', ok: true, draft: said[1], state: b?.done === true ? 'done' : 'back' })
        c.json(res, 200, { ok: true })
      } catch (err) { console.error('web: drafts', err); c.json(res, 500, { ok: false, error: wentWrong(err, 'it failed; the log has the details') }) }
      return true
    }
    const m = /^\/api\/drafts(?:\/([0-9a-f]{16}))?$/.exec(path), method = req.method ?? 'GET'
    if (!m || !(method === 'GET' || ((method === 'POST' || method === 'PUT') && m[1]))) return false
    if (method !== 'GET' && req.headers.origin === undefined) { c.json(res, 403, { ok: false, error: 'cross-origin request refused' }); return true }
    try {
      if (!m[1]) { const f = await found(); c.json(res, 200, { drafts: listed(f), away: f.away, broken: unread(f) }) }
      else if (method === 'GET') { const x = await one(m[1]); c.json(res, x ? 200 : 404, x ?? { error: 'This draft is not here any more.' }) }
      else if (method === 'PUT') {
        let is: unknown
        try { is = (await c.readBody(req) as { category?: unknown } | null)?.category } catch (err) { c.json(res, 400, { ok: false, error: (err as Error).message }); return true }
        const x = await one(m[1])
        if (!x) { c.json(res, 404, { ok: false, error: 'This draft is not here any more.' }); return true }
        if (!isCategory(is)) { c.json(res, 400, { ok: false, error: 'There is no such category.' }); return true }
        c.purposes.chooseDraft(x.draft.name, is)
        c.log({ do: 'purpose-set', ok: true, draft: m[1], category: is })
        c.json(res, 200, { ok: true })
      }
      else { const { status, ...r } = await bring(m[1]); c.json(res, status, { ok: status === 200, ...r }) }
    } catch (err) { console.error('web: drafts', err); c.json(res, 500, { ok: false, error: wentWrong(err, 'it failed; the log has the details') }) }
    return true
  }
}
