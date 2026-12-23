/** What a call to a paid model can cost at most, and what it did cost. Inside, money is whole nano-dollars, always
 *  rounded up. What is not a price or a count is an error: read as a number it would make a call cheap. */
export type Rate = { input: number; cached: number; write: number; output: number } // dollars per million tokens
export type Price = Rate & { call?: number; over?: Rate & { above: number } } // call: dollars per call
export type Used = { prompt: number; cached: number; write: number; output: number } // prompt includes cached and write

/** The longest answer a call may ask for, and the shortest that is still worth asking for. */
export const CAP = 16_000, FLOOR = 2_000
const MILLION = 1_000_000n

/** Dollars in nano-dollars. By way of its decimals: 0.0825 has no exact binary form, and a product of it can come out too
 *  low. Up to a million dollars, nine decimals are exact. */
function nano(dollars: number): bigint {
  if (typeof dollars !== 'number' || !(dollars >= 0 && dollars <= 1e6)) throw new RangeError(`not a price: ${dollars}`)
  const s = dollars.toFixed(9)
  return BigInt(s.replace('.', '')) + (Number(s) < dollars ? 1n : 0n)
}

function tokens(n: number): bigint {
  if (typeof n !== 'number' || !(n >= 0 && n <= Number.MAX_SAFE_INTEGER)) throw new RangeError(`not a number of tokens: ${n}`)
  return BigInt(Math.ceil(n))
}

const nanoRate = (r: Rate) => ({ input: nano(r.input), cached: nano(r.cached), write: nano(r.write), output: nano(r.output) })
const higher = (...all: bigint[]) => all.reduce((a, b) => (a > b ? a : b))

/** `parts`: nano-dollars × a million. Rounded up once, at the end. */
function total(p: Price, parts: bigint): number {
  const n = nano(p.call ?? 0) + (parts + MILLION - 1n) / MILLION
  if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('too much money to count exactly')
  return Number(n)
}

/** Never less than `cost` of the same call: every token of the input at the dearest it can have. Past `above` that is
 *  the higher of the two rates, since the prompt may turn out shorter than its bound. */
export function most(p: Price, inputTokens: number, cap: number): number {
  const input = tokens(inputTokens)
  const rates = [nanoRate(p), ...(p.over && input > tokens(p.over.above) ? [nanoRate(p.over)] : [])]
  return total(p, input * higher(...rates.flatMap((r) => [r.input, r.cached, r.write])) + tokens(cap) * higher(...rates.map((r) => r.output)))
}

export function cost(p: Price, u: Used): number {
  const cached = tokens(u.cached), write = tokens(u.write)
  // a prompt smaller than its parts contradicts itself: the parts are paid for
  const prompt = higher(tokens(u.prompt), cached + write)
  const r = nanoRate(p.over && prompt > tokens(p.over.above) ? p.over : p)
  return total(p, (prompt - cached - write) * r.input + cached * r.cached + write * r.write + tokens(u.output) * r.output)
}

/** The longest answer that fits into `room`: CAP, less, or null when it would be under FLOOR. */
export function capFor(p: Price, inputTokens: number, room: number): number | null {
  const fits = (cap: number) => most(p, inputTokens, cap) <= room
  if (fits(CAP)) return CAP
  if (!fits(FLOOR)) return null
  let yes = FLOOR, no = CAP
  while (no - yes > 1) {
    const mid = Math.floor((yes + no) / 2)
    if (fits(mid)) yes = mid
    else no = mid
  }
  return yes
}

/** What the page suggests and when a wake may start, for a memory of `window` tokens. Measured, not proven: no limit rests on it. */
export function sizes(p: Price, window: number, bytesPerToken = 6): { largest: number; opening: number; goodbye: number; hold: number } {
  const first = 80_000 // the largest first call was 62,265 bytes
  const goodbye = most(p, (window * 21) / 20 + 4_000, FLOOR)
  return { largest: most(p, bytesPerToken * window, CAP), opening: most(p, first, CAP), goodbye, hold: most(p, first, FLOOR) + goodbye }
}

export const usd = (nano: number): number => nano / 1e9
