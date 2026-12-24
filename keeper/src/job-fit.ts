import { words } from './origins.ts'

/** Who a job fits best, told from what is known here: jobs like it that went well, what each one knows, and who is free.
 *  No model is asked, so it costs nothing and is there at once; and the reason is one the owner can check. */
export type Candidate = { id: number; name: string | null; /** cannot begin now */ paused: boolean; /** jobs it has not handed in */ open: number; /** the words of jobs of its that were good */ did: string[]; /** what it holds to be true, likes, can do, and whom it knows */ knows: string[] }
export type Fit = { id: number; name: string | null; why: { kind: 'did' | 'knows' | 'free' | 'only' | 'any'; text: string } }

/** Words of the same stem count as one: photo and photos. */
const stem = (w: string) => w.replace(/(?<=.{4})(s|es)$/u, '').slice(0, 7)
const stems = (t: string) => new Map([...words(t)].map((w) => [stem(w), w]))
const cut = (s: string, n: number) => { const l = s.replace(/\s+/g, ' ').trim(); return l.length > n ? `${l.slice(0, n - 1)}…` : l }
const LIKE = 0.34 // this much of the job's words were in the earlier one
const PAUSED = 5, BUSY = 0.15, DID = 2

export function bestFit(text: string, all: Candidate[]): Fit | null {
  if (!all.length) return null
  const job = stems(text), n = Math.max(1, job.size)
  const known = new Map(all.map((c) => { const has = stems(c.knows.join(' ')); return [c.id, [...job.keys()].filter((w) => has.has(w))] }))
  // a word that everybody knows tells nobody apart
  const weight = (w: string) => 1 - (all.filter((c) => known.get(c.id)!.includes(w)).length - 1) / all.length
  const rated = all.map((c) => {
    const like = c.did.map((t) => { const s = stems(t); return { t, part: [...job.keys()].filter((w) => s.has(w)).length / n } }).sort((a, b) => b.part - a.part)[0]
    const did = like && like.part >= LIKE ? like : null, knows = known.get(c.id)!.sort((a, b) => weight(b) - weight(a))
    return { c, did, knows, points: DID * (did?.part ?? 0) + knows.reduce((s, w) => s + weight(w), 0) / n - BUSY * c.open - (c.paused ? PAUSED : 0) }
  }).sort((a, b) => b.points - a.points || a.c.open - b.c.open || a.c.id - b.c.id)
  const { c, did, knows } = rated[0]!
  const why = (): Fit['why'] => {
    if (all.length === 1) return { kind: 'only', text: 'There is nobody else.' }
    if (did) return { kind: 'did', text: `It did one like this before, and it was good: “${cut(did.t, 80)}”.` }
    if (knows.length) return { kind: 'knows', text: `It knows something about this: ${knows.slice(0, 3).map((w) => job.get(w)!).join(', ')}.` }
    if (c.open === 0 && all.some((x) => x.open > 0)) return { kind: 'free', text: 'It has no other job now.' }
    return { kind: 'any', text: 'Nobody here did one like this yet, so anyone fits.' }
  }
  return { id: c.id, name: c.name, why: why() }
}
