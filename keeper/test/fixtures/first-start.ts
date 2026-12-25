// A house that was only just installed: nobody lives there and nothing is set. A small free model can be downloaded, from a
// stand-in, and answers.
import { startRelay } from '../../src/relay.ts'
import { keyReader } from '../../src/models.ts'
import { demo, type Demo } from './demo.ts'
import { freeSide } from './free.ts'
import { fakePi, good } from './probe.ts'
import type { openAI } from './openai.ts'
import { untouched } from './spend.ts'

/** `ai`: a stand-in for OpenAI, to sign in at. `site`: the address of one for evoflock.com. */
export async function firstStart(ai?: Awaited<ReturnType<typeof openAI>>, site?: string): Promise<Demo & { side: Awaited<ReturnType<typeof freeSide>> }> {
  const at = { dir: '' }, side = await freeSide(good)
  const relay = await startRelay({ get dir() { return at.dir }, port: 0, spend: untouched, host: '127.0.0.1', ...(ai ? { reach: ai.reach } : {}), keyOf: (id, url) => keyReader(at.dir)(id, url) })
  const house = await demo({ size: 0, ...(site ? { evoflock: { base: site } } : {}), models: (dir) => { at.dir = dir; return { relayPort: relay.port, test: () => ({ bin: fakePi(), timeoutMs: 20_000 }), free: { ...side.options, silentMs: 6000 }, ...(ai ? { plan: ai.at } : {}) } } })
  return { ...house, side, close: async () => { await house.close(); await relay.close(); await side.close() } }
}
