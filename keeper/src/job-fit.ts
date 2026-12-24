/** Who a job fits best, and who is good at something, told from what is known here: jobs like it that went well, tests, what
 *  each one knows, and who is free. No model is asked, so it costs nothing and is there at once; and the reasons are ones
 *  the owner can check. */
export type Tested = { name: string; /** what it is about */ about?: string; right: number; of: number }
export type Candidate = { id: number; name: string | null; /** cannot begin now */ paused: boolean; /** jobs it has not handed in */ open: number; /** the words of jobs of its that were good */ did: string[]; /** what it holds to be true, likes, can do, and whom it knows */ knows: string[]; /** how it did in tests, last */ tests?: Tested[] }
export type Fit = { id: number; name: string | null; why: { kind: 'did' | 'tested' | 'knows' | 'free' | 'only' | 'any'; text: string } }
export type Good = { id: number; name: string | null; /** all that speaks for it, the strongest first */ why: { kind: 'did' | 'tested' | 'knows'; text: string }[] }

// words that say nothing of what a job is about, or of what somebody is good at
const EMPTY = new Set(('about after again all and any anybody anyone are ask asked based because been before being best better but can could did does done each every everybody everyone find first for from ' +
  'get give goes going good great had has have help her him his how into its just know knows least less let like made make makes many may maybe might more most much must need needs never not now ' +
  'off one only other our out over people please really she should since skill skilled some somebody someone something still such than that the their them then there these they thing things think this those ' +
  'today too use very want wants was way well were what when where which while who whom whose why will with would yet you your').split(' '))
/** Words of the same stem count as one: photo and photos, write and writing. */
function stem(w: string): string {
  const cut = (t: string, end: RegExp) => { const s = t.replace(end, ''); return s.length < 3 ? t : s }
  return cut(cut(w, /s$/u), /(?:ing|ie|ed|er|e|y)$/u).replace(/(\p{L})\1$/u, '$1').slice(0, 7)
}
/** The words that count, by their stem. Short ones only in capitals: AI, HR. */
function stems(t: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const w of t.split(/[^\p{L}\p{N}]+/u)) {
    const l = w.toLowerCase()
    if ((w.length > 2 && !EMPTY.has(l)) || /^\p{Lu}[\p{Lu}\p{N}]$/u.test(w)) out.set(stem(l), l)
  }
  return out
}
const cut = (s: string, n: number) => { const l = s.replace(/\s+/g, ' ').trim(); return l.length > n ? `${l.slice(0, n - 1)}…` : l }
const LIKE = 0.34 // this much of the job's words were in the earlier one
const PAUSED = 5, BUSY = 0.15, DID = 2, TESTED = 1.5

type Found<T> = { it: T; part: number }
type Rated = { c: Candidate; did: Found<string> | null; tested: Found<Tested> | null; /** stems of the job that it knows, what few know first */ knows: string[]; /** for what it can do */ skill: number; /** less for one that has other things to do */ points: number }

/** The one rule for both: how well each is suited to these words, and how free it is. */
function rate(job: Map<string, string>, all: Candidate[]): Rated[] {
  const n = Math.max(1, job.size)
  const most = <T>(l: T[], text: (x: T) => string, worth: (x: T) => number = () => 1): Found<T> | null => l.map((it) => { const s = stems(text(it)), part = [...job.keys()].filter((w) => s.has(w)).length / n; return { it, part, worth: part * worth(it) } }).filter((x) => x.part >= LIKE).sort((a, b) => b.worth - a.worth)[0] ?? null
  const known = new Map(all.map((c) => { const has = stems(c.knows.join('\n')); return [c.id, [...job.keys()].filter((w) => has.has(w))] }))
  // a word that everybody knows tells nobody apart
  const weight = (w: string) => 1 - (all.filter((c) => known.get(c.id)!.includes(w)).length - 1) / all.length
  return all.map((c) => {
    const did = most(c.did, (t) => t), tested = most((c.tests ?? []).filter((t) => t.of > 0), (t) => `${t.name}\n${t.about ?? ''}`, (t) => t.right / t.of)
    const knows = known.get(c.id)!.sort((a, b) => weight(b) - weight(a))
    const skill = DID * (did?.part ?? 0) + (tested ? TESTED * tested.part * tested.it.right / tested.it.of : 0) + knows.reduce((s, w) => s + weight(w), 0) / n
    return { c, did, tested, knows, skill, points: skill - BUSY * c.open - (c.paused ? PAUSED : 0) }
  })
}
const didText = (t: string) => `It did one like this before, and it was good: “${cut(t, 80)}”.`
const testText = (t: Tested) => `It was tested in “${cut(t.name, 60)}”: ${t.right} of ${t.of} were right.`

export function bestFit(text: string, all: Candidate[]): Fit | null {
  if (!all.length) return null
  const job = stems(text)
  const { c, did, tested, knows } = rate(job, all).sort((a, b) => b.points - a.points || a.c.open - b.c.open || a.c.id - b.c.id)[0]!
  const why = (): Fit['why'] => {
    if (all.length === 1) return { kind: 'only', text: 'There is nobody else.' }
    if (did) return { kind: 'did', text: didText(did.it) }
    // a test that went badly is no reason to choose it
    if (tested && tested.it.right * 2 >= tested.it.of) return { kind: 'tested', text: testText(tested.it) }
    if (knows.length) return { kind: 'knows', text: `It knows something about this: ${knows.slice(0, 3).map((w) => job.get(w)!).join(', ')}.` }
    if (c.open === 0 && all.some((x) => x.open > 0)) return { kind: 'free', text: 'It has no other job now.' }
    return { kind: 'any', text: 'Nobody here did one like this yet, so anyone fits.' }
  }
  return { id: c.id, name: c.name, why: why() }
}

/** Everyone who has something to do with these words, the best first, with what speaks for each. How busy one is decides only
 *  between equals. null: the words say nothing that can be looked for. */
export function goodAt(text: string, all: Candidate[]): Good[] | null {
  const job = stems(text)
  if (!job.size) return null
  return rate(job, all).filter((r) => r.did || r.tested || r.knows.length).sort((a, b) => b.skill - a.skill || b.points - a.points || a.c.id - b.c.id).map(({ c, did, tested, knows }) => {
    // the very sentence, so that the owner sees what it means: that it can't do something also holds the word
    const said = knows.length ? c.knows.map((t) => { const s = stems(t); return { t, n: knows.filter((w) => s.has(w)).length } }).sort((a, b) => b.n - a.n)[0]! : null
    return { id: c.id, name: c.name, why: [
      ...(did ? [{ kind: 'did' as const, text: didText(did.it) }] : []), ...(tested ? [{ kind: 'tested' as const, text: testText(tested.it) }] : []),
      ...(said ? [{ kind: 'knows' as const, text: `On its mind: “${cut(said.t, 140)}”${/[.!?…]$/u.test(cut(said.t, 140)) ? '' : '.'}` }] : []),
    ] }
  })
}
