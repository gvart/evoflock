import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CAP, capFor, cost, FLOOR, most, sizes, usd, type Price, type Rate } from '../src/money.ts'

const sol: Price = { input: 2, cached: 0.1, write: 2.5, output: 10, over: { above: 272_000, input: 4, cached: 0.2, write: 5, output: 15 } }
const flat = (r: number, o: Partial<Price> = {}): Price => ({ input: r, cached: r, write: r, output: r, ...o })

/** the same numbers on every run (mulberry32) */
function dice(seed: number) {
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
  return { next, upTo: (n: number) => Math.floor(next() * (n + 1)) }
}

test('a call is priced at its dearest: cache write, and the long rate for the whole of it', () => {
  assert.equal(usd(most(sol, 60_000, 16_000)), 0.31)
  assert.equal(usd(most(sol, 480_000, 16_000)), 2.64)
  // "above": the long rate begins with the next token
  assert.equal(most(sol, 272_000, 0), 272_000 * 2_500)
  assert.equal(most(sol, 272_001, 0), 272_001 * 5_000)
  assert.equal(most({ ...sol, call: 0.01 }, 0, 0), 10_000_000)
})

test('what it cost: each kind at its own price, the long rate for the whole of a long prompt, and the price of the call', () => {
  assert.equal(cost(sol, { prompt: 60_000, cached: 50_000, write: 6_000, output: 1_000 }), 4_000 * 2_000 + 50_000 * 100 + 6_000 * 2_500 + 1_000 * 10_000)
  assert.equal(cost(sol, { prompt: 272_001, cached: 272_000, write: 0, output: 1 }), 1 * 4_000 + 272_000 * 200 + 15_000)
  assert.equal(cost({ ...sol, call: 0.005 }, { prompt: 0, cached: 0, write: 0, output: 0 }), 5_000_000)
})

test('a usage that contradicts itself is never read as less: more cached and written than the prompt is all paid for', () => {
  assert.equal(cost(sol, { prompt: 10, cached: 100, write: 100, output: 0 }), 100 * 100 + 100 * 2_500)
  assert.equal(cost(sol, { prompt: 10, cached: 272_001, write: 0, output: 0 }), 272_001 * 200)
})

test('what it cost never comes out above what was set aside, for 10,000 random calls within the bound', () => {
  const d = dice(20261223)
  // decimals as people and price lists write them; the kinds in any order, also a long rate below the short one
  const price = () => Number((d.next() * 10 ** d.upTo(2)).toFixed(d.upTo(11)))
  const rate = (): Rate => ({ input: price(), cached: price(), write: price(), output: price() })
  let long = 0
  for (let i = 0; i < 10_000; i++) {
    const above = d.upTo(300_000)
    const p: Price = { ...rate(), ...(d.next() < 0.3 ? { call: price() / 100 } : {}), ...(d.next() < 0.6 ? { over: { ...rate(), above } } : {}) }
    const bound = d.upTo(600_000), cap = d.upTo(CAP)
    const prompt = d.next() < 0.2 ? bound : d.upTo(bound)
    const cached = d.upTo(prompt), write = d.upTo(prompt - cached)
    const u = { prompt, cached, write, output: d.next() < 0.2 ? cap : d.upTo(cap) }
    if (p.over && bound > above && prompt <= above) long++
    assert.ok(cost(p, u) <= most(p, bound, cap), JSON.stringify({ p, u, bound, cap }))
  }
  assert.ok(long > 100, 'calls whose bound is long and whose prompt is not were among them')
})

test('a price of 0.0825 is rounded up, never down', () => {
  assert.equal(most(flat(0.0825), 1, 0), 83)
  assert.equal(most(flat(0.0825), 2, 0), 165) // exact: nothing is added
  assert.equal(cost(flat(0.0825), { prompt: 1, cached: 0, write: 0, output: 0 }), 83)
  assert.equal(most(flat(0.0825), 1, 1), 165) // once for the call, not once for each kind
  assert.equal(most(flat(1e-7), 1, 0), 1)
  assert.equal(most(flat(1e-15), 1, 0), 1) // smaller than what is counted in, and still not free
  assert.equal(most(flat(0), 1e6, CAP), 0)
})

test('no price and count of tokens comes out below the exact product', () => {
  const d = dice(7)
  for (let i = 0; i < 10_000; i++) {
    const digits = d.upTo(9), units = d.upTo(10 ** Math.min(9, digits + 6)), tokens = d.upTo(2_000_000)
    const p = Number(`${units}e-${digits}`)
    // units × 10^-digits dollars per million, exactly, in nano-dollars
    const by = 10n ** BigInt(digits)
    assert.equal(BigInt(most(flat(p), tokens, 0)), (BigInt(units) * BigInt(tokens) * 1000n + by - 1n) / by, `${p} × ${tokens}`)
  }
})

test('what is not a price or a count is an error, not a cheap call', () => {
  for (const bad of [NaN, -1, Infinity, undefined as unknown as number, '2' as unknown as number]) {
    for (const k of ['input', 'cached', 'write', 'output'] as const) {
      assert.throws(() => most({ ...flat(1), [k]: bad }, 1, 1), RangeError, `${k} ${bad}`)
      assert.throws(() => cost({ ...flat(1), [k]: bad }, { prompt: 1, cached: 0, write: 0, output: 1 }), RangeError, `${k} ${bad}`)
    }
    assert.throws(() => most(flat(1), bad, 1), RangeError)
    assert.throws(() => most(flat(1), 1, bad), RangeError)
    for (const k of ['prompt', 'cached', 'write', 'output']) assert.throws(() => cost(flat(1), { prompt: 1, cached: 0, write: 0, output: 1, [k]: bad }), RangeError, `${k} ${bad}`)
  }
  assert.throws(() => most({ ...flat(1), call: NaN }, 1, 1), RangeError)
  assert.throws(() => most(flat(1_000_001), 1, 1), RangeError) // a dollar a token: a typing error
  assert.throws(() => most({ ...sol, over: { ...sol.over!, above: NaN } }, 1, 1), RangeError)
  assert.equal(most(flat(1), 1.2, 0), 2_000) // a part of a token is a token
})

test('an amount too large to be exact is an error, not a rounded number', () => {
  assert.equal(most(flat(1_000_000), 9_007_199, 0), 9_007_199_000_000_000)
  assert.throws(() => most(flat(1_000_000), 9_007_200, 0), RangeError)
})

test('capFor lowers the answer to fit, and says null rather than go under 2,000', () => {
  assert.equal(capFor(sol, 60_000, 310_000_000), CAP)
  assert.equal(capFor(sol, 60_000, 309_999_999), CAP - 1)
  assert.equal(capFor(sol, 60_000, 170_000_000), FLOOR)
  assert.equal(capFor(sol, 60_000, 169_999_999), null)
  for (const none of [0, -1, NaN]) assert.equal(capFor(sol, 60_000, none), null)
  assert.equal(capFor(flat(0), 60_000, 0), CAP)
  const d = dice(3)
  for (let i = 0; i < 1_000; i++) {
    const p = flat(Number((d.next() * 20).toFixed(4))), input = d.upTo(100_000), room = d.upTo(most(p, input, CAP) + 1000)
    const c = capFor(p, input, room)
    if (c === null) assert.ok(most(p, input, FLOOR) > room)
    else assert.ok(most(p, input, c) <= room && (c === CAP || most(p, input, c + 1) > room))
  }
})

test('sizes: the largest call, the first one, a goodbye, and what is held for a last wake', () => {
  const s = sizes(sol, 60_000)
  assert.deepEqual(s, { largest: most(sol, 360_000, CAP), opening: most(sol, 80_000, CAP), goodbye: most(sol, 67_000, FLOOR), hold: most(sol, 80_000, FLOOR) + most(sol, 67_000, FLOOR) })
  assert.equal(usd(s.goodbye), 0.1875)
  assert.equal(sizes(sol, 60_000, 9).largest, most(sol, 540_000, CAP))
  for (const bad of [NaN, -1]) assert.throws(() => sizes(sol, bad), RangeError)
})
