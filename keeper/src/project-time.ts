import type { Day } from './project-hours.ts'
import { openTimes } from './project-hours.ts'

/** How long a project will take, told from what is known here and without a model: how long whoever made the plan thinks
 *  each step takes, how long their steps and jobs took before, who has to wait for whom, and the hours each one works in.
 *  What the owner does is not in it, as nobody knows when they look: it is only said how often it waits for them. */
export type Pace = { creature: number; life: number; ms: number; /** what was thought before, in minutes */ guess: number | null; /** null: not known */ usd: number | null }
export type Task = { n: number; /** null: the owner */ who: { creature: number; life: number } | null; state: string; after: number[]; guess: number | null; /** worked on it already, in ms */ worked: number; /** the owner looks at it before it goes on */ yes: boolean }
/** Where the minutes of a step come from: what was thought when it was planned, earlier work of the same one, or neither. */
export type Basis = 'thought' | 'before' | 'usual'
export type StepTime = { step: number; minutes: number; from: Basis; begins: number | null; ends: number | null }
export type Time = {
  /** when all is done if the owner answers at once; null when that can't be said: somebody is on pause, or it is more than a week */
  ready: { about: number; soonest: number; latest: number | null } | null
  /** work that is left, all together, in minutes */ minutes: number
  /** how often it waits for the owner until then: a result to look at, a question, a step of their own */ waits: number
  /** who can't work now, and nothing says when again */ away: number[]
  /** what the steps that are left will cost in dollars, by what earlier steps of the same ones cost; null when that is not known */ cost: number | null
  steps: StepTime[]
}

const MIN = 60_000, USUAL = 20, ENOUGH = 3, SPREAD = 2
const OVER = new Set(['done', 'dropped'])
const median = (v: number[]): number => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2 }
const round = (min: number) => Math.max(1, Math.round(min))

/** What one step of this one takes. A thought is held against how such thoughts turned out. */
export function minutesOf(t: Pick<Task, 'who' | 'guess'>, paces: Pace[]): { minutes: number; from: Basis } {
  const mine = paces.filter((p) => t.who && p.creature === t.who.creature && p.life === t.who.life)
  if (t.guess !== null) {
    const off = (of: Pace[]) => of.filter((p) => p.guess).map((p) => p.ms / MIN / p.guess!)
    const own = off(mine), all = off(paces), known = own.length >= ENOUGH ? own : all.length >= ENOUGH ? all : null
    return { minutes: round(t.guess * (known ? Math.min(8, Math.max(1 / 8, median(known))) : 1)), from: 'thought' }
  }
  return mine.length >= ENOUGH ? { minutes: round(median(mine.map((p) => p.ms / MIN))), from: 'before' } : { minutes: USUAL, from: 'usual' }
}

/** `day`: the hours one can work in; null when that is not known, and then it is taken to work at any time. */
export function timeOf(tasks: Task[], paces: Pace[], day: (creature: number) => Day | null, now: number): Time {
  const left = tasks.filter((t) => !OVER.has(t.state))
  const takes = new Map(left.map((t) => [t.n, t.who ? minutesOf(t, paces) : { minutes: 0, from: 'thought' as const }]))
  const hours = new Map([...new Set(left.flatMap((t) => (t.who ? [t.who.creature] : [])))].map((id) => [id, openTimes(day(id), now)]))
  // handed in: it only waits for the owner
  const rest = (t: Task, by: number) => (t.state === 'shown' ? 0 : Math.max(MIN, takes.get(t.n)!.minutes * MIN * by - t.worked))

  /** Each one does one step at a time, the one that can begin first; `by`: how many times longer than thought. */
  function run(by: number): Map<number, { begins: number; ends: number } | null> {
    const out = new Map<number, { begins: number; ends: number } | null>(), free = new Map<number, number>()
    const open = new Set(left)
    while (open.size) {
      let next: { t: Task; begins: number; ends: number } | null = null, stands = false
      for (const t of open) {
        const on = t.after.filter((n) => takes.has(n))
        if (on.some((n) => !out.has(n))) continue
        if (on.some((n) => out.get(n) === null)) { out.set(t.n, null); open.delete(t); stands = true; continue }
        const from = Math.max(now, ...on.map((n) => out.get(n)!.ends), t.who ? free.get(t.who.creature) ?? 0 : 0)
        const x = !t.who || t.state === 'shown' ? { begins: from, ends: from } : work(hours.get(t.who.creature)!, from, rest(t, by))
        if (!x) { out.set(t.n, null); open.delete(t); stands = true; continue }
        // what somebody is at already comes before what they have not begun
        const at = (y: Task) => (y.state === 'working' ? 0 : 1)
        if (!next || at(t) < at(next.t) || (at(t) === at(next.t) && x.begins < next.begins)) next = { t, ...x }
      }
      if (next) {
        out.set(next.t.n, { begins: next.begins, ends: next.ends })
        open.delete(next.t)
        if (next.t.who && next.t.state !== 'shown') free.set(next.t.who.creature, next.ends)
      } else if (!stands) break // a circle, which projects.ts does not let in
    }
    return out
  }
  const about = run(1), end = (m: ReturnType<typeof run>) => { const all = left.map((t) => m.get(t.n) ?? null); return all.length && all.every((x) => x !== null) ? Math.max(...all.map((x) => x!.ends)) : null }
  const at = end(about)
  const costs = left.filter((t) => t.who && t.state !== 'shown').map((t) => { const c = paces.filter((p) => p.creature === t.who!.creature && p.life === t.who!.life && p.usd !== null).map((p) => p.usd!); return c.length >= ENOUGH ? median(c) : null })
  return {
    ready: at === null ? null : { about: at, soonest: end(run(1 / SPREAD))!, latest: end(run(SPREAD)) },
    minutes: Math.round(left.reduce((n, t) => n + (t.who ? rest(t, 1) : 0), 0) / MIN),
    waits: left.filter((t) => !t.who || t.yes || t.state === 'asks' || t.state === 'stuck').length,
    away: [...hours].filter(([, h]) => !h.length).map(([id]) => id),
    cost: costs.length && costs.every((c) => c !== null) ? Math.round(costs.reduce((a, b) => a! + b!, 0)! * 100) / 100 : null,
    steps: left.map((t) => ({ step: t.n, ...takes.get(t.n)!, begins: about.get(t.n)?.begins ?? null, ends: about.get(t.n)?.ends ?? null })),
  }
}
/** Work of this length, begun at `from` at the earliest and laid down when its hours are over. */
function work(open: { from: number; to: number }[], from: number, ms: number): { begins: number; ends: number } | null {
  let begins: number | null = null, left = ms
  for (const o of open) {
    const at = Math.max(from, o.from)
    if (at >= o.to) continue
    begins ??= at
    if (at + left <= o.to) return { begins, ends: at + left }
    left -= o.to - at
  }
  return null
}
