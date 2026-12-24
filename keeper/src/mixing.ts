import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { askModel } from './ai-help.ts'
import { resolveOwner } from './creature-fs.ts'
import { childGenes, parseWhich } from './genes-read.ts'
import { GENES, hadOf } from './genes.ts'
import { getGenome, readBorn, writeBorn, type Parent } from './genomes.ts'
import { refused, type HelperEnv, type Result } from './helper.ts'
import { estimate, moneyOf, type Estimate, type LabSpent } from './lab.ts'
import { mayChange, NEVER } from './lock.ts'
import { isOver, mixedInto, OVER, type Seed } from './lifecycle.ts'
import { readLives } from './lives.ts'
import { Refused } from './minds.ts'
import { answerOf, clashesOf, CLASH_ANSWERS, compose, joinOf, parseAnswer, questionFor, takeAdvice, viewMix, type ClashAnswer, type Mix, type MixView, type Side, type SideName } from './mix.ts'
import { CLAUDE, labLimit, moneyTrouble, readModels, tempToken, type ModelEntry } from './models.ts'
import { plainReason } from './settings.ts'
import { mixInto } from './versions.ts'

/** The mixes that are being made. One is a draft: what the two are made of, as it was read when it began, and what was
 *  chosen so far. It lies only in the memory of the helper, as it holds the thoughts of both: it is gone after a day, or when
 *  the helper starts again, and then it is begun anew. */

const MAX_DRAFTS = 20, KEPT_MS = 86_400_000
/** The longest answer an AI may give, with what it thinks first; and a guess at the usual one. In tokens. */
const AT_MOST = 8000, USUAL = 1500
const HELP_MS = 270_000

type Help = { state: 'running' | 'done' | 'failed'; model: string; /** pairs it named */ found?: number; error?: string }
type Draft = { id: string; at: number; mix: Mix; help: Help | null; stop?: AbortController }
export type MixAnswer = MixView & { id: string; /** when it is gone */ until: number; help: Help | null; /** the ones that could be changed, in place of making someone new */ into: SideName[] }
export type MixCommand = { do: 'mix-start'; a: unknown; b?: unknown } | { do: 'mix-get'; id: string } | { do: 'mix-set'; id: string; genes?: unknown; clashes?: unknown; advice?: unknown } | { do: 'mix-drop'; id: string }
  | { do: 'mix-help'; id: string; model: unknown; start?: unknown } | { do: 'mix-help-stop'; id: string } | { do: 'mix-into'; id: string; side: unknown }

export type Mixing = {
  keeperData: string; clock(): number; gone: ReadonlySet<string>
  envFor(id: number): HelperEnv | null
  inTurn<T>(id: number, fn: () => Promise<T>): Promise<T>
  /** the saved models, and what was spent with one of them and by the lab; not there on a host that keeps none */
  models?: { dir: string; relayPort: number; room(m: ModelEntry): Promise<number>; lab(): Promise<LabSpent> }
}
const FIELDS: Record<MixCommand['do'], string[]> = { 'mix-start': ['a', 'b'], 'mix-get': ['id'], 'mix-set': ['id', 'genes', 'clashes', 'advice'], 'mix-drop': ['id'], 'mix-help': ['id', 'model', 'start'], 'mix-help-stop': ['id'], 'mix-into': ['id', 'side'] }
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

export function makeMixing(o: Mixing) {
  const drafts = new Map<string, Draft>()
  const drop = (d: Draft) => { d.stop?.abort(); drafts.delete(d.id) }
  function draft(id: unknown): Draft {
    for (const d of drafts.values()) if (o.clock() - d.at > KEPT_MS) drop(d)
    const d = typeof id === 'string' ? drafts.get(id) : undefined
    if (!d) throw new Refused(404, 'this mix is not there any more; start it again')
    return d
  }
  const lifeNow = (creature: number) => { const env = o.envFor(creature); return env?.life ? readLives(env.life.keeperData).find((l) => l.diedAt === null) : undefined }
  /** Whether a side is somebody who lives, as they are now. */
  const canChange = (m: Mix, s: SideName): boolean => { const p = m[s]?.parent; return m.b !== null && !!p && p.creature !== null && p.version === null && p.lifeId !== null && lifeNow(p.creature)?.lifeId === p.lifeId }
  const answer = (d: Draft): Result => ({ ok: true, mix: { ...viewMix(d.mix, o.gone), id: d.id, until: d.at + KEPT_MS, help: d.help, into: (['a', 'b'] as const).filter((s) => canChange(d.mix, s)) } })

  /** One of the two: a creature here, as it is, was in a version or at the end of a life, or a file that was brought. */
  async function sideFrom(v: unknown): Promise<Side> {
    if (isObj(v) && typeof v.genome === 'string' && Object.keys(v).length === 1) {
      const g = getGenome(o.keeperData, v.genome)
      return { name: g.name, genes: g.genes, parent: { creature: null, lifeId: null, name: g.name, version: null }, generation: g.generation }
    }
    if (!isObj(v) || typeof v.creature !== 'number' || Object.keys(v).some((k) => !['creature', 'version', 'life'].includes(k))) throw new Refused(400, 'a and b must each name a genome, or a creature and maybe its version or life')
    const { creature } = v, env = o.envFor(creature), which = parseWhich(v)
    if (!env) throw new Refused(404, 'no such creature')
    const r = await o.inTurn(creature, () => childGenes(env, env.owner ?? resolveOwner(env.dataDir), which, [...GENES]))
    return { name: r.name ?? 'Unnamed', genes: r.genes, parent: { creature, lifeId: r.life?.lifeId ?? null, name: r.name, version: which.version ?? null }, generation: r.life?.generation ?? 1 }
  }
  async function start(a: unknown, b: unknown): Promise<Result> {
    const one = await sideFrom(a), two = b === undefined || b === null ? null : await sideFrom(b)
    const who = (p: Parent) => JSON.stringify([p.creature, p.lifeId, p.version])
    if (two && one.parent.creature !== null && who(one.parent) === who(two.parent)) throw new Refused(409, 'these are the same creature at the same time; take another one, or an older version of it')
    const d: Draft = { id: randomBytes(8).toString('hex'), at: o.clock(), help: null, mix: { a: one, b: two, answers: {}, clashes: two ? clashesOf(one.genes, two.genes) : [], settled: {} } }
    while (drafts.size >= MAX_DRAFTS) drop(drafts.values().next().value!)
    drafts.set(d.id, d)
    return answer(d)
  }

  function set(d: Draft, c: Record<string, unknown>): Result {
    const { mix } = d, answers = { ...mix.answers }, settled = { ...mix.settled }
    if (c.genes !== undefined) {
      if (!isObj(c.genes)) throw new Refused(400, 'genes must give an answer for some of the genes')
      for (const [gene, v] of Object.entries(c.genes)) {
        const g = GENES.find((x) => x === gene)
        if (!g) throw new Refused(400, `there is no gene ${gene.slice(0, 20)}`)
        // null: as when nobody chose
        if (v === null) delete answers[g]; else answers[g] = parseAnswer(mix, g, v)
      }
    }
    if (c.advice !== undefined && c.advice !== true) throw new Refused(400, 'advice must be true')
    if (c.advice) for (const x of mix.clashes) if (x.advice) settled[x.id] = x.advice.answer
    if (c.clashes !== undefined) {
      if (!isObj(c.clashes)) throw new Refused(400, 'clashes must give an answer for some of them')
      for (const [id, v] of Object.entries(c.clashes)) {
        const x = mix.clashes.find((y) => y.id === id)
        if (!x) throw new Refused(404, 'no such question')
        if (v === null) { delete settled[id]; continue }
        if (!CLASH_ANSWERS.includes(v as ClashAnswer) || (v === 'new' && !x.text)) throw new Refused(400, `the answer must be one of: ${CLASH_ANSWERS.filter((k) => k !== 'new' || x.text).join(', ')}`)
        settled[id] = v as ClashAnswer
      }
    }
    Object.assign(mix, { answers, settled })
    return answer(d)
  }

  /** What help would cost, or the help itself, which goes on by itself: whoever asks sees in the mix how far it is. */
  async function help(d: Draft, model: unknown, go: unknown): Promise<Result> {
    if (go !== undefined && typeof go !== 'boolean') throw new Refused(400, 'start must be true or false')
    if (!o.models) throw new Refused(409, 'models are not kept on this host')
    if (!d.mix.b) throw new Refused(409, 'there is nothing to compare: only one of them gives something')
    if (model === CLAUDE) throw new Refused(409, 'the Claude plan cannot be asked for this; take a model with a key, or one of your own')
    const { dir, relayPort } = o.models, m = readModels(dir).find((x) => x.id === model)
    if (!m) throw new Refused(404, 'no such model')
    const trouble = moneyTrouble(m)
    if (trouble) throw new Refused(409, trouble)
    const q = questionFor(d.mix, o.gone)
    if (!q.a.length || !q.b.length) throw new Refused(409, 'there is nothing to compare: not both of them give something that they believe or like')
    const cost: Estimate = estimate(m, [{ calls: 1, bytes: Buffer.byteLength(q.system + q.prompt), answer: USUAL, atMost: AT_MOST }], moneyOf(labLimit(dir), m.money ? await o.models.lab() : null), m.money ? await o.models.room(m) : 0)
    if (!go) return { ok: true, estimate: cost }
    if (!cost.fits) throw new Refused(409, cost.short === 'lab' ? 'The lab has too little money left for today. More comes at midnight.' : 'This model has too little money left. Raise its limit, or take another one.')
    if (d.help?.state === 'running') throw new Refused(409, 'this is being looked at already')
    const mine: Help = d.help = { state: 'running', model: m.id }, stop = d.stop = new AbortController()
    const { token, end } = tempToken(dir, m.id, true)
    const over = (h: Partial<Help>) => { Object.assign(mine, h); end() }
    void askModel(m, { system: q.system, prompt: q.prompt, atMost: AT_MOST }, { relayUrl: `http://127.0.0.1:${relayPort}/v1`, token, signal: AbortSignal.any([stop.signal, AbortSignal.timeout(HELP_MS)]) })
      .then((said) => { stop.signal.throwIfAborted(); over({ state: 'done', found: takeAdvice(d.mix, q, said) }) })
      .catch((err) => over({ state: 'failed', error: stop.signal.aborted ? 'you stopped it' : (err as Error).name === 'TimeoutError' ? 'the model took too long; try again, or take another one' : plainReason(err) }))
    return { ...answer(d), estimate: cost }
  }

  /** Changes one of the two, in place of making someone new. What it is now is kept as a version first. */
  async function into(d: Draft, side: unknown): Promise<Result> {
    if (side !== 'a' && side !== 'b') throw new Refused(400, 'side must be a or b')
    if (!canChange(d.mix, side)) throw new Refused(409, d.mix.b ? 'only one that lives here can be changed, as it is now' : 'it takes two to change one of them')
    const { creature, lifeId } = d.mix[side]!.parent, from = d.mix[side === 'a' ? 'b' : 'a']!, env = o.envFor(creature!)!
    return o.inTurn(creature!, async () => {
      // it may have died, or been mixed, while this waited
      if (!canChange(d.mix, side)) throw new Refused(409, 'only one that lives here can be changed, as it is now')
      if (isOver({ ...env, ...env.life! })) throw new Refused(409, OVER)
      if (!mayChange(env.backupDir)) throw new Refused(409, NEVER)
      const owner = env.owner ?? resolveOwner(env.dataDir), { keeperData } = env.life!, life = lifeNow(creature!)!
      // it is born with a file, which its engine reads at its first start
      if (existsSync(join(env.dataDir, 'genes.json'))) throw new Refused(409, 'it has not begun to live yet; try again when it has woken once')
      let made: NonNullable<ReturnType<typeof joinOf>>
      const r = await mixInto(env, owner, `Mixed with ${from.name}`, life.lifespanDays, (mind, first, now) => {
        const j = joinOf(d.mix, side, o.gone, mind, first, now)
        if (!j) throw new Refused(409, 'nothing in it would change')
        return made = j
      }, ({ now }) => {
        const parents = [{ ...from.parent, gave: made.gave }], was = readBorn(keeperData), born = was?.lifeId === lifeId ? was : { lifeId: lifeId!, made: life.bornAt, parents: [], marks: [] }
        writeBorn(keeperData, { ...born, later: [...(born.later ?? []), { made: now, parents, marks: made.marks }] })
        mixedInto(keeperData, lifeId!, now, parents)
      })
      drop(d)
      return { ok: true, creatureId: creature!, version: r.version, kept: r.kept, ...(r.note ? { note: r.note } : {}) }
    })
  }

  return {
    async handle(c: Record<string, unknown>): Promise<Result> {
      try {
        const allowed = Object.hasOwn(FIELDS, String(c.do)) ? FIELDS[c.do as MixCommand['do']] : null
        if (!allowed) throw new Refused(400, 'unknown command')
        const extra = Object.keys(c).filter((k) => k !== 'do' && !allowed.includes(k))
        if (extra.length) throw new Refused(400, `unexpected fields: ${extra.join(', ')}`)
        if (c.do === 'mix-start') return await start(c.a, c.b)
        const d = draft(c.id)
        switch (c.do) {
          case 'mix-set': return set(d, c)
          case 'mix-drop': drop(d); return { ok: true }
          case 'mix-help': return await help(d, c.model, c.start)
          case 'mix-help-stop': d.stop?.abort(); return answer(d)
          case 'mix-into': return await into(d, c.side)
          default: return answer(d)
        }
      } catch (err) { return refused(String(c.do), err) }
    },
    /** The genes of somebody, for whoever compares or breeds them. */
    side: sideFrom,
    /** For the birth of someone new. The mix stays: a birth can fail. */
    seed(id: unknown): Seed {
      const { mix } = draft(id), { genes, gave } = compose(mix, o.gone), look = answerOf(mix, 'look')
      if (!Object.keys(genes).length) throw new Refused(409, 'nothing would go along; choose something first')
      const { generation } = viewMix(mix, o.gone).child
      return { genes, parents: [{ ...mix.a.parent, ...(mix.b ? { gave: gave.a } : {}), had: hadOf(mix.a.genes, genes) }, ...(mix.b ? [{ ...mix.b.parent, gave: gave.b, had: hadOf(mix.b.genes, genes) }] : [])], generation, takesAfter: (['a', 'b'] as const).flatMap((s, i) => (mix[s] && (look === s || look === 'both' || (typeof look === 'object' && look[s].length > 0)) ? [i] : [])) }
    },
  }
}
