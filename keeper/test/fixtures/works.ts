// A lab in which copies do real work: their engine is played here, and the steward, the helper, the relay and its count are real.
import { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathsOf, readRegistry } from '../../src/creatures.ts'
import type { Task } from '../../src/trial-tasks.ts'
import { lab } from './trials-lab.ts'

export const task = (i: number, words = 'blue'): Task => ({ ask: `Work ${i}: which color?`, work: { files: [{ name: 'note.txt', text: `The color is ${words}.` }], result: [] }, look: { words: [[words]] } })
export const WORK = { name: 'Reads a note', about: 'It reads.', tasks: [0, 1, 2].map((i) => task(i)), more: [3, 4, 5].map((i) => task(i)) }
export type Copy = { id: number; told: string; home: string; mind: string[]; act(a: Record<string, unknown>): Promise<{ ok: boolean; error?: string }>; pay(): Promise<number> }

/** `plays`: what a copy does in its wake; 'sleeps on' when it does not even come. */
export async function works(t: TestContext, plays: (c: Copy) => Promise<unknown>, o: { atOnce?: number; room?: () => number; comes?: () => boolean; hook?: Parameters<typeof lab>[1]; claude?: NonNullable<Parameters<typeof lab>[2]>['claude'] } = {}) {
  const w = await lab(t, o.hook, { lab: { room: o.room ?? (() => 9), atOnce: () => o.atOnce ?? 1, step: 5 }, ...(o.claude ? { claude: o.claude } : {}) }), seen: Copy[] = [], at = { ahead: 0, jump: 0, over: false }
  // the relay counts by the real time, so this house has it too, but for the moments that a wake takes
  Object.defineProperty(w.l.now, 't', { get: () => Date.now() + at.ahead + at.jump })
  const done = new Set<string>(), copies = () => readRegistry(w.roots.keeperData).filter((c) => c.copy).map((c) => c.id)
  const engine = (async () => {
    while (!at.over) {
      for (const id of copies()) {
        const p = pathsOf(w.roots, id), genes = existsSync(join(p.data, 'genes.json'))
        if (genes && !existsSync(join(p.data, 'brain.db'))) await w.starts(id)
        if (existsSync(join(p.data, 'control', 'pause')) || !existsSync(join(p.data, 'control', 'wake-now'))) continue
        const key = `${id} ${readFileSync(join(p.data, 'life.json'), 'utf8')}`
        if (done.has(key)) continue
        if (o.comes && !o.comes()) { at.jump += 5 * 60_000; await new Promise((r) => setTimeout(r, 30)); continue }
        done.add(key)
        const come = await w.s.handle({ do: 'village-mine', by: id })
        assert.equal(come.ok, true, come.error)
        const c: Copy = { id, told: come.experiment!.mine!.text, home: join(p.home, 'home'), mind: w.texts(id), act: (act) => w.s.handle({ do: 'village-act', by: id, act }) as never,
          pay: async () => (await fetch(`http://127.0.0.1:${w.relay.port}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${/MIND_TOKEN=(.+)/.exec(w.envOf(id))![1]}` }, body: JSON.stringify({ model: 'z/plain', max_tokens: 500, messages: [{ role: 'system', content: 'You work.' }, { role: 'user', content: 'Go on.' }] }) })).status }
        seen.push(c)
        await plays(c)
        at.ahead = 6000
        for (let i = 0; i < 400 && copies().includes(id) && existsSync(join(p.data, 'control', 'wake-now')) && existsSync(join(p.data, 'brain.db')); i++) await new Promise((r) => setTimeout(r, 5))
        at.ahead = 0
      }
      await new Promise((r) => setTimeout(r, 5))
    }
  })()
  t.after(async () => { at.over = true; await engine })
  const alive = () => copies().filter((id) => w.state.running.has(`creature-${id}`))
  const own = (await w.ok({ do: 'trial-test-add', test: WORK })).trial!.test!.id
  return { ...w, seen, alive, own, jump: (ms: number) => { at.jump += ms }, leftOver: () => { const db = new DatabaseSync(join(w.roots.keeperData, 'trials.db')); try { return db.prepare('SELECT count(*) AS n FROM benches').get()!.n } finally { db.close() } } }
}
