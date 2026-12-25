/** How a creature's body grows: the rules, and nothing else. They look at what it really did, never at what it says of
 *  itself, and the same nights always give the same body. evolution.ts counts the nights and keeps what grew. */

export const PULLS = ['explorer', 'maker', 'friend', 'finisher', 'nightowl', 'dreamer', 'calm', 'daring'] as const
export type Pull = typeof PULLS[number]
export type Counts = Record<Pull, number>
export const GLOWS = ['sunrise', 'lagoon', 'storm', 'ember'] as const
export type Glow = typeof GLOWS[number]
/** v: how good it feels, -1 to 1. a: how stirred up it is, 0 to 1. */
export type Mood = { v: number; a: number }
/** Each side has two shapes: its own name, and that name with a 2. Which of the two a creature gets, `shapeFor` says. */
export const SHAPES = [...PULLS, ...PULLS.map((k) => `${k}2` as const)] as const
export type Shape = typeof SHAPES[number]
/** The side a shape belongs to. */
export const sideOf = (shape: Shape): Pull => (shape.endsWith('2') ? shape.slice(0, -1) : shape) as Pull
/** The sides that turn inwards. With one of them in second place a creature grows the second shape of its leading side. */
const QUIET: readonly Pull[] = ['finisher', 'nightowl', 'dreamer', 'calm']
/** The shape of the side that leads: the first one when the side behind it turns outwards, the second one when that side is quiet. */
export const shapeFor = (lead: Pull, behind: Pull): Shape => (QUIET.includes(behind) ? `${lead}2` : lead)
export type Body = { sign: Pull | null; shape: Shape | null; second: Pull | null; glow: Glow | null }
export type What = keyof Body
/** A body that somebody could have grown: each part comes after the one before it. Null for anything else, and for none at all. */
export function bodyFrom(v: unknown): Body | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null
  const o = v as Record<string, unknown>, all = STEPS.map((k) => o[k] ?? null), grown = all.filter((x) => x !== null).length
  if (!grown || Object.keys(o).some((k) => !(STEPS as readonly string[]).includes(k)) || !all.every((x, i) => (i < grown ? (STEPS[i] === 'glow' ? GLOWS : STEPS[i] === 'shape' ? SHAPES : PULLS as readonly unknown[]).includes(x) : x === null))) return null
  return Object.fromEntries(STEPS.map((k, i) => [k, all[i]])) as Body
}
/** clear: one side led. close: two were so close that it waited longer, and the higher one won. turn: it lives in another way
 *  now. mood: its mood has changed. */
export type Why = 'clear' | 'close' | 'turn' | 'mood'
export type State = {
  night: number; sum: Counts; /** points towards the next change */ ready: number; /** how many of the four changes it had */ stage: number
  /** the night of the last change */ last: number; lead: Pull | null; /** nights that side has led */ held: number; /** nights that another side was far ahead of its shape */ against: number
  mood: Mood; body: Body
}
export type Change = { what: What; to: Pull | Shape | Glow; why: Why }
export type Day = { counts: Counts; mood: Mood }

const each = <T>(fn: (k: Pull) => T) => Object.fromEntries(PULLS.map((k) => [k, fn(k)])) as Record<Pull, T>
/** An ordinary day of an ordinary creature. */
export const TYPICAL: Counts = { explorer: 6, maker: 4, friend: 5, finisher: 3, nightowl: 2, dreamer: 4, calm: 6, daring: 2 }
const FADE = 0.87 // after five nights a day counts half
export const COST = [5, 12, 22, 34] as const
const STEPS = ['sign', 'shape', 'second', 'glow'] as const
const HOLD = 3, REST = 3 // nights that a side must have led, and nights between two changes
const CLOSE = 0.04
const TURN_NIGHTS = 14, TURN_LEAD = 0.15
const GLOW_NIGHTS = 7

export const start = (): State => ({ night: 0, sum: each(() => 0), ready: 0, stage: 0, last: 0, lead: null, held: 0, against: 0, mood: { v: 0, a: 0.3 }, body: { sign: null, shape: null, second: null, glow: null } })

/** All the weight that so many nights have by now: a young creature has had fewer to add up. */
const weight = (nights: number) => (1 - FADE ** Math.max(1, nights)) / (1 - FADE)
/** What it does on a day now, on average: the newest days count most. */
export const usual = (st: State): Counts => each((k) => st.sum[k] / weight(st.night))

/** How strongly each side pulls, 0 to 1. 0.5 is ordinary. */
export const pulls = (st: State, typical: Counts = TYPICAL): Counts => { const w = weight(st.night); return each((k) => st.sum[k] / (st.sum[k] + typical[k] * w || 1)) }

export const glowOf = (m: Mood): Glow => (m.v >= 0.1 ? (m.a >= 0.45 ? 'sunrise' : 'lagoon') : m.a >= 0.45 ? 'storm' : 'ember')

/** Short lives go faster. `pace` over 1 is slower. */
export const speedOf = (life: number | null, pace: number): number => pace * (life ? Math.min(1, Math.max(0.1, life / 90)) : 1)
const gain = (pull: number) => 1 + 8 * Math.max(0, pull - 0.5)

/** One night more. `still`: it is counted, and nothing changes. */
export function night(s: State, day: Day, o: { life?: number | null; typical?: Counts; pace?: number; still?: boolean } = {}): { st: State; change: Change | null } {
  const { life = null, typical = TYPICAL, pace = 1, still = false } = o
  const st: State = { ...s, night: s.night + 1, sum: each((k) => s.sum[k] * FADE + day.counts[k]), body: { ...s.body },
    mood: { v: s.mood.v * FADE + day.mood.v * (1 - FADE), a: s.mood.a * FADE + day.mood.a * (1 - FADE) } }
  const p = pulls(st, typical)
  // the second sign comes from another side than the first and the shape
  const [first, next] = PULLS.filter((k) => st.stage !== 2 || (k !== st.body.sign && k !== sideOf(st.body.shape!))).sort((a, b) => p[b] - p[a]) as [Pull, Pull]
  st.held = first === s.lead ? s.held + 1 : 1
  st.lead = first
  st.ready = s.ready + gain(p[first])
  const speed = speedOf(life, pace), change = (c: Change) => { st.last = st.night; st.held = 0; return { st, change: c } }
  if (st.stage < 4) {
    const cost = COST[st.stage]! * speed
    if (still || st.ready < cost || st.night - s.last < Math.max(1, Math.round(REST * speed))) return { st, change: null }
    const close = p[first] - p[next] < CLOSE
    if (st.stage < 3 && st.held < (life && life < 30 ? 1 : HOLD) && !(close && st.ready > cost * 1.5)) return { st, change: null }
    const what = STEPS[st.stage]!
    const to = what === 'glow' ? glowOf(st.mood) : what === 'shape' ? shapeFor(first, next) : first
    st.body = { ...st.body, [what]: to }
    st.stage++
    st.ready = 0
    return change({ what, to, why: what === 'glow' ? 'mood' : close ? 'close' : 'clear' })
  }
  // never finished: the shape follows a new way of living, the glow follows the mood
  const shape = sideOf(st.body.shape!), glow = glowOf(st.mood)
  st.against = first !== shape && p[first] - p[shape] > TURN_LEAD ? s.against + 1 : 0
  if (still) return { st, change: null }
  if (st.against >= TURN_NIGHTS) { const to = shapeFor(first, next); st.body.shape = to; st.against = 0; return change({ what: 'shape', to, why: 'turn' }) }
  if (glow !== st.body.glow && st.night - s.last >= GLOW_NIGHTS) { st.body.glow = glow; return change({ what: 'glow', to: glow, why: 'mood' }) }
  return { st, change: null }
}

/** What comes next and in about how many nights, when it goes on as it does now; null once it had all four. */
export function ahead(st: State, o: { life: number | null; typical: Counts; pace: number }): { what: What; nights: number } | null {
  if (st.stage >= 4) return null
  const speed = speedOf(o.life, o.pace), p = pulls(st, o.typical)
  const points = Math.ceil((COST[st.stage]! * speed - st.ready) / gain(st.lead ? p[st.lead] : 0.5))
  return { what: STEPS[st.stage]!, nights: Math.max(1, points, Math.max(1, Math.round(REST * speed)) - (st.night - st.last)) }
}
