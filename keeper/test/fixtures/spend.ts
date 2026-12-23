import type { Spend } from '../../src/spend.ts'

/** The count of a relay that has no paid model: whoever touches it fails the test. */
export const untouched = new Proxy({} as Spend, { get: (_t, name) => { throw new Error(`the count was touched: ${String(name)}`) } })
