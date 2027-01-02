import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tellDelivery } from '../src/project-serve.ts'

test('what the teams may send out goes to the relay through the helper, and a relay that is away breaks nothing', async (t) => {
  const got: unknown[] = [], said = t.mock.method(console, 'error', () => {})
  const d = { passes: [{ repo: 'a/b', number: 1, commit: 'c'.repeat(40), creature: 4, life: 1 }], undo: [], operators: [{ creature: 4, life: 1 }], handed: [], paces: [], open: [], teams: [] }
  let answer: () => Promise<{ ok: boolean; error?: string }> = async () => ({ ok: true })
  const tell = tellDelivery({ delivery: () => d }, async (c) => { got.push(c); return answer() })
  await tell()
  assert.deepEqual(got, [{ do: 'project-delivery', set: d }])
  assert.equal(said.mock.callCount(), 0)
  // the relay says no, or nobody answers: whoever works in a project hears nothing of it
  answer = async () => ({ ok: false, error: 'the relay cannot be reached right now' })
  await tell()
  assert.match(said.mock.calls.at(-1)!.arguments.join(' '), /did not take what the teams may send out: the relay cannot be reached/)
  answer = async () => { throw new Error('no helper') }
  assert.equal(await tell(), false)
  assert.match(said.mock.calls.at(-1)!.arguments.join(' '), /did not take.*no helper/)
  // it is tried again every few seconds: the same fault is said once
  await tell()
  assert.equal(said.mock.callCount(), 2)
  answer = async () => ({ ok: true })
  assert.equal(await tell(), true)
})
