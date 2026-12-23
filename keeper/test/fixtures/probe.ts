import { copyFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { startFakeOpenai } from '../../../engine/test/fixtures/fake-openai.mjs'
import { startRelay } from '../../src/relay.ts'
import { untouched } from './spend.ts'
import { keyReader, normalUrl, saveKey, saveModel, type ModelEntry } from '../../src/models.ts'

/** A copy of the stand-in program that does these things too: dump what it was given, leave a child in its group or out of it, crash. */
export function fakePi(how: { dump?: string; child?: string; escape?: string; crash?: true } = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'fake-pi-'))
  const bin = join(dir, 'pi.mjs')
  copyFileSync(join(import.meta.dirname, 'fake-pi.mjs'), bin)
  writeFileSync(join(dir, 'fake-pi.json'), JSON.stringify(how))
  return bin
}

/** The word the tool gave, as the model gets it back. */
export const wordIn = (body: any): string => /is (\w+)/.exec(body.messages.filter((m: any) => m.role === 'tool').at(-1).content)![1]!
type Script = Parameters<typeof startFakeOpenai>[0]
export const call = { tool: { name: 'random_word', args: {} } }
/** A model that uses the tool as it should. */
export const good: Script = [call, (b) => ({ text: `The word is ${wordIn(b)}.` })]

/** A saved model on a scripted server, behind the real relay. */
export async function probeWorld(t: TestContext, script: Script, over: Partial<ModelEntry> = {}, key: string | null = null) {
  const server = await startFakeOpenai(script)
  const dir = mkdtempSync(join(tmpdir(), 'probe-'))
  const m: ModelEntry = { id: 'm1', name: 'Home', provider: 'local', modelId: 'fake-model', deepId: null, baseUrl: normalUrl(server.url), keyEnd: null, contextWindow: null, test: null, ...over }
  saveModel(dir, m)
  if (key) saveKey(dir, m.id, key, m.baseUrl)
  const relay = await startRelay({ dir, port: 0, spend: untouched, host: '127.0.0.1', keyOf: keyReader(dir) })
  t.after(async () => { await relay.close(); await server.close() })
  return { server, dir, m, relay, relayUrl: `http://127.0.0.1:${relay.port}/v1` }
}
